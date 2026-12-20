import { fetchAllData, recordBackupDone } from './backup';
import { todayLocalDateStr } from './helpers';
import { loadConnections } from './cloud/store';
import { ensureToken, providerInfo, uploadFile, NeedsReconnect } from './cloud/providers';
import { syncDocuments } from './cloud/docSync';

// Automatic weekly backup to the cloud storage the doctor connected on this
// device (Case Photos → Cloud storage). Cloud sign-ins live on the device,
// so the backup runs when the app is opened and a week has passed — the
// manual Backup button keeps working as before.

export const AUTO_BACKUP_DAYS = 7;
/** Warn on the Dashboard when no automatic backup has succeeded for this long. */
export const AUTO_BACKUP_OVERDUE_DAYS = 10;
export const AUTO_BACKUP_EVENT = 'auto-backup-changed';
export const BACKUP_FOLDER = 'Backups';

export interface AutoBackupState {
  lastSuccess?: string | null; // yyyy-mm-dd
  lastAttempt?: string | null; // yyyy-mm-dd
  lastError?: string | null;
  savedTo?: string[];
}

const key = (userId: string) => `autoCloudBackup:${userId}`;

export function readAutoBackup(userId: string): AutoBackupState {
  try { return JSON.parse(localStorage.getItem(key(userId)) || '{}') as AutoBackupState; } catch { return {}; }
}

function writeAutoBackup(userId: string, s: AutoBackupState) {
  try { localStorage.setItem(key(userId), JSON.stringify(s)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(AUTO_BACKUP_EVENT));
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Due when a cloud is connected and the last attempt was a week or more ago (a failed attempt retries the next day). */
export function autoBackupDue(s: AutoBackupState, today: string, hasCloud: boolean): boolean {
  if (!hasCloud) return false;
  if (s.lastError && s.lastAttempt) return daysBetween(s.lastAttempt, today) >= 1;
  if (!s.lastSuccess) return true;
  return daysBetween(s.lastSuccess, today) >= AUTO_BACKUP_DAYS;
}

export const connectedClouds = (userId: string) => loadConnections(userId).filter((c) => providerInfo(c.kind).ready());

let running: Promise<AutoBackupState> | null = null;

/** Back up every record as one JSON file to each connected cloud. */
export function runCloudBackup(userId: string, opts: { interactive?: boolean } = {}): Promise<AutoBackupState> {
  if (running) return running;
  running = (async () => {
    const today = todayLocalDateStr();
    const prev = readAutoBackup(userId);
    const clouds = connectedClouds(userId);
    if (clouds.length === 0) return prev;
    const errors: string[] = [];
    const savedTo: string[] = [];
    try {
      const tables = await fetchAllData();
      const payload = { app: 'surgery-practice', version: 1, exportedAt: new Date().toISOString(), tables };
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      for (const original of clouds) {
        const label = providerInfo(original.kind).label;
        try {
          const c = await ensureToken(userId, original, !!opts.interactive);
          await uploadFile(userId, c, [BACKUP_FOLDER], `surgery-practice-backup-${today}.json`, blob);
          savedTo.push(label);
        } catch (e) {
          errors.push(e instanceof NeedsReconnect ? `${label}: sign in again (Case Photos → Cloud storage)` : `${label}: ${(e as Error).message}`);
        }
      }
    } catch (e) {
      errors.push((e as Error).message);
    }
    const next: AutoBackupState = {
      lastAttempt: today,
      lastSuccess: savedTo.length ? today : prev.lastSuccess || null,
      lastError: errors.length ? errors.join(' · ') : null,
      savedTo: savedTo.length ? savedTo : prev.savedTo,
    };
    if (savedTo.length) recordBackupDone();
    writeAutoBackup(userId, next);
    return next;
  })().finally(() => { running = null; });
  return running;
}

/** Called once the app has opened: runs the weekly backup quietly when due. */
export async function maybeRunAutoBackup(userId: string) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  // Document copies (PPTs, discharge summaries, HPE reports): once a day, quietly.
  syncDocuments(userId, { interactive: false }).catch(() => { /* retried tomorrow */ });
  const hasCloud = connectedClouds(userId).length > 0;
  if (!autoBackupDue(readAutoBackup(userId), todayLocalDateStr(), hasCloud)) return;
  await runCloudBackup(userId, { interactive: false });
}
