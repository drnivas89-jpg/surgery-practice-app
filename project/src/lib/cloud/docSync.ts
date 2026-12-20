import { supabase } from '../supabase';
import { getImageUrl, todayLocalDateStr } from '../helpers';
import { ensureToken, NeedsReconnect, providerInfo, uploadFile } from './providers';
import { loadConnections, ProviderKind } from './store';

// Copies of the doctor's documents in their own cloud (Google Drive etc.):
// class PPTs, discharge summaries, HPE / FNAC report images and investigation
// attachments. The originals stay in the app; finished copies are remembered
// on this device so each file is sent once.

export interface DocFile { path: string; folder: string[]; name: string }

const safe = (s: string) => (s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const baseName = (p: string) => p.split('/').pop() || p;

/** Every file to copy, with the cloud folder it goes into. Pure, so it can be tested. */
export function documentFiles(data: {
  classes: { topic: string; class_date: string | null; ppt_paths?: string[] | null; ppt_path?: string | null }[];
  patients: { id: string; unique_id: string; patient_name: string; discharge_summary_path: string | null }[];
  followUps: { patient_id: string; type: string | null; report_number: string; report_image_paths: string[] | null }[];
  investigations: { patient_id: string; investigation_name: string; attachment_paths: string[] | null }[];
}): DocFile[] {
  const out: DocFile[] = [];
  const seen = new Set<string>();
  const add = (path: string | null | undefined, folder: string[], name: string) => {
    if (!path || seen.has(path)) return;
    seen.add(path);
    out.push({ path, folder, name });
  };
  const who = new Map(data.patients.map((p) => [p.id, safe(`${p.unique_id.replace(/\//g, '-')} ${p.patient_name}`)]));
  data.classes.forEach((c) => {
    const files = c.ppt_paths && c.ppt_paths.length ? c.ppt_paths : c.ppt_path ? [c.ppt_path] : [];
    files.forEach((path) => add(path, ['Classes', safe(c.topic || 'Untitled')], safe(`${c.class_date || ''} ${baseName(path)}`)));
  });
  data.patients.forEach((p) => add(p.discharge_summary_path, ['Patients', who.get(p.id) || 'Patient'], `Discharge summary ${baseName(p.discharge_summary_path || '')}`));
  data.followUps.forEach((f) => (f.report_image_paths || []).forEach((path, i) =>
    add(path, ['Patients', who.get(f.patient_id) || 'Patient'], safe(`${f.type === 'fnac' ? 'FNAC' : 'HPE'} ${f.report_number || ''} ${i + 1} ${baseName(path)}`))));
  data.investigations.forEach((inv) => (inv.attachment_paths || []).forEach((path) =>
    add(path, ['Patients', who.get(inv.patient_id) || 'Patient'], safe(`${inv.investigation_name} ${baseName(path)}`))));
  return out;
}

const doneKey = (userId: string, kind: ProviderKind) => `docSync:${userId}:${kind}`;
function readDone(userId: string, kind: ProviderKind): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(doneKey(userId, kind)) || '[]')); } catch { return new Set(); }
}
function writeDone(userId: string, kind: ProviderKind, done: Set<string>) {
  try { localStorage.setItem(doneKey(userId, kind), JSON.stringify([...done])); } catch { /* storage full */ }
}
const LAST_KEY = (userId: string) => `docSync:last:${userId}`;

export interface DocSyncReport { uploaded: number; errors: string[] }

/** Copy any documents not yet copied to each connected cloud. Runs at most once a day unless forced. */
export async function syncDocuments(userId: string, opts: { interactive?: boolean; force?: boolean } = {}): Promise<DocSyncReport> {
  const report: DocSyncReport = { uploaded: 0, errors: [] };
  const today = todayLocalDateStr();
  try { if (!opts.force && localStorage.getItem(LAST_KEY(userId)) === today) return report; } catch { /* storage unavailable */ }
  const clouds = loadConnections(userId).filter((c) => providerInfo(c.kind).ready());
  if (!clouds.length) return report;

  const [{ data: classes }, { data: patients }, { data: followUps }, { data: investigations }] = await Promise.all([
    supabase.from('classes').select('topic, class_date, ppt_paths, ppt_path'),
    supabase.from('patients').select('id, unique_id, patient_name, discharge_summary_path'),
    supabase.from('follow_ups').select('patient_id, type, report_number, report_image_paths'),
    supabase.from('investigations').select('patient_id, investigation_name, attachment_paths'),
  ]);
  const files = documentFiles({ classes: classes || [], patients: patients || [], followUps: followUps || [], investigations: investigations || [] });

  for (const original of clouds) {
    const label = providerInfo(original.kind).label;
    const done = readDone(userId, original.kind);
    const todo = files.filter((f) => !done.has(f.path));
    if (!todo.length) continue;
    try {
      const c = await ensureToken(userId, original, !!opts.interactive);
      for (const f of todo) {
        const url = await getImageUrl(f.path);
        if (!url) continue;
        const blob = await (await fetch(url)).blob();
        await uploadFile(userId, c, ['Documents', ...f.folder], f.name, blob);
        done.add(f.path);
        writeDone(userId, original.kind, done);
        report.uploaded++;
      }
    } catch (e) {
      report.errors.push(e instanceof NeedsReconnect ? `${label}: sign in again (Case Photos → Cloud storage)` : `${label}: ${(e as Error).message}`);
    }
  }
  try { if (!report.errors.length) localStorage.setItem(LAST_KEY(userId), today); } catch { /* storage unavailable */ }
  return report;
}
