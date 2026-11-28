// Each doctor's cloud connections, kept ONLY on this device (never in the
// database): sign-in tokens, storage keys and the folder ids already made.

export type ProviderKind = 'gdrive' | 'onedrive' | 'dropbox' | 's3' | 'webdav';

export interface Connection {
  kind: ProviderKind;
  /** Shown to the doctor, e.g. account email or bucket name. */
  account: string;
  connectedAt: string;
  // OAuth providers
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  // S3-compatible
  endpoint?: string;
  region?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  // WebDAV / NAS
  url?: string;
  username?: string;
  password?: string;
  /** Folder path -> provider folder id (Google Drive). */
  folders?: Record<string, string>;
  lastError?: string | null;
  lastSyncAt?: string | null;
}

const KEY = 'cloudConnections';
export const CLOUD_EVENT = 'cloud-connections-changed';

export function loadConnections(userId: string): Connection[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Connection[]>;
    return all[userId] || [];
  } catch {
    return [];
  }
}

export function saveConnections(userId: string, list: Connection[]) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Connection[]>;
    all[userId] = list;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(CLOUD_EVENT));
}

export function upsertConnection(userId: string, c: Connection) {
  saveConnections(userId, [...loadConnections(userId).filter((x) => x.kind !== c.kind), c]);
}

export function patchConnection(userId: string, kind: ProviderKind, patch: Partial<Connection>) {
  saveConnections(userId, loadConnections(userId).map((c) => (c.kind === kind ? { ...c, ...patch } : c)));
}

export function removeConnection(userId: string, kind: ProviderKind) {
  saveConnections(userId, loadConnections(userId).filter((c) => c.kind !== kind));
}
