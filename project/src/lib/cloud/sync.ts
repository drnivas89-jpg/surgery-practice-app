import { supabase } from '../supabase';
import type { CasePhoto, CaseSurgery } from '../casePhotos';
import { stageLabel } from '../casePhotoModel';
import { ensureToken, NeedsReconnect, providerInfo, uploadFile } from './providers';
import { Connection, loadConnections, patchConnection, ProviderKind } from './store';

export interface CloudCopy { clean?: boolean; presentation?: string; at?: string }
export type CloudCopies = Partial<Record<ProviderKind, CloudCopy>>;

/** Small stable hash, used to notice when a presentation copy has changed. */
export function hashOf(value: unknown): string {
  const s = JSON.stringify(value ?? null);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

/** Stable, identity-free file name: "2026-11-26 0914 Intra-op 3f2a1b.jpg". */
export function cloudFileName(p: Pick<CasePhoto, 'id' | 'taken_at' | 'created_at' | 'stage' | 'stage_detail'>, presentation = false): string {
  const d = new Date(p.taken_at || p.created_at);
  const pad = (n: number) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}`;
  const stage = (stageLabel(p.stage, p.stage_detail) || 'Photo').replace(/[\\/:*?"<>|]+/g, ' ');
  return `${when} ${stage} ${p.id.slice(0, 6)}${presentation ? ' (presentation)' : ''}.jpg`;
}

/** What still has to go to one provider for one photo. */
export function pendingFor(p: CasePhoto & { cloud_copies?: CloudCopies }, kind: ProviderKind) {
  const done = p.cloud_copies?.[kind] || {};
  return {
    clean: !!p.clean_path && !done.clean,
    presentation: p.presentation_path ? done.presentation !== hashOf(p.label) : false,
  };
}

export interface SyncReport { uploaded: number; failed: number; needsReconnect: ProviderKind[]; errors: string[] }

/**
 * Copy approved photos (and presentation copies) to every cloud this doctor
 * connected on this device. Safe to run often: finished copies are recorded
 * in case_photos.cloud_copies and skipped next time.
 */
export async function syncToClouds(
  userId: string,
  photos: (CasePhoto & { cloud_copies?: CloudCopies })[],
  surgeries: Map<string, CaseSurgery>,
  folderName: (s: CaseSurgery) => string,
  urls: Record<string, string>,
  opts: { interactive?: boolean; onProgress?: (text: string) => void } = {},
): Promise<SyncReport> {
  const report: SyncReport = { uploaded: 0, failed: 0, needsReconnect: [], errors: [] };
  const connections = loadConnections(userId).filter((c) => providerInfo(c.kind).ready());
  const approved = photos.filter((p) => p.status === 'approved' && p.surgery_id && surgeries.has(p.surgery_id) && p.clean_path);
  for (const original of connections) {
    let c: Connection = original;
    const todo = approved.filter((p) => { const t = pendingFor(p, c.kind); return t.clean || t.presentation; });
    if (todo.length === 0) continue;
    try {
      c = await ensureToken(userId, c, !!opts.interactive);
    } catch (e) {
      if (e instanceof NeedsReconnect) report.needsReconnect.push(c.kind);
      else report.errors.push((e as Error).message);
      patchConnection(userId, c.kind, { lastError: (e as Error).message });
      continue;
    }
    let lastError: string | null = null;
    for (let i = 0; i < todo.length; i++) {
      const p = todo[i];
      const s = surgeries.get(p.surgery_id!)!;
      const need = pendingFor(p, c.kind);
      opts.onProgress?.(`${providerInfo(c.kind).label}: ${i + 1} of ${todo.length}`);
      try {
        const copy: CloudCopy = { ...(p.cloud_copies?.[c.kind] || {}) };
        if (need.clean) {
          const blob = await (await fetch(urls[p.clean_path!])).blob();
          await uploadFile(userId, c, [folderName(s)], cloudFileName(p), blob);
          copy.clean = true;
        }
        if (need.presentation && urls[p.presentation_path!]) {
          const blob = await (await fetch(urls[p.presentation_path!])).blob();
          await uploadFile(userId, c, [folderName(s)], cloudFileName(p, true), blob);
          copy.presentation = hashOf(p.label);
        }
        copy.at = new Date().toISOString();
        const copies = { ...(p.cloud_copies || {}), [c.kind]: copy };
        const { error } = await supabase.from('case_photos').update({ cloud_copies: copies }).eq('id', p.id);
        if (error) throw new Error(error.message.includes('cloud_copies') ? 'Run the 20261128 database update to enable cloud backup.' : error.message);
        p.cloud_copies = copies;
        report.uploaded++;
      } catch (e) {
        report.failed++;
        lastError = (e as Error).message;
        if (e instanceof NeedsReconnect) { report.needsReconnect.push(c.kind); break; }
        if (/database update/.test(lastError)) { report.errors.push(lastError); break; }
      }
    }
    if (lastError && !report.errors.includes(lastError)) report.errors.push(lastError);
    patchConnection(userId, c.kind, { lastError, lastSyncAt: new Date().toISOString() });
  }
  return report;
}

/** "Saved to 2 of 2" for one case. */
export function caseCloudStatus(photos: (CasePhoto & { cloud_copies?: CloudCopies })[], kinds: ProviderKind[]) {
  const saved = kinds.filter((k) => photos.every((p) => !pendingFor(p, k).clean && !pendingFor(p, k).presentation)).length;
  return { saved, total: kinds.length };
}
