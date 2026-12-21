// On-device queue for captured photos. Every photo is saved here first (in
// the app's private IndexedDB — not the phone gallery), then uploaded. If
// the OT has no signal, photos simply wait and upload when the phone is
// back online. Uploads are idempotent (fixed id), so a retry after a dropped
// connection never creates duplicates.

export interface QueuedPhoto {
  id: string;
  userId: string;
  file: File;
  source: 'camera' | 'upload';
  deviceUri: string | null;
  surgeryId: string | null;
  /** Put the photo straight into this Inbox group. */
  groupHint?: string;
  /** SHA-256 of the file, so the same picture is never added twice. */
  hash?: string;
  addedAt: number;
}

const DB = 'case-photo-queue';
const STORE = 'photos';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function enqueue(items: QueuedPhoto[]) {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    items.forEach((it) => t.objectStore(STORE).put(it));
    t.oncomplete = () => { db.close(); resolve(); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export async function listQueued(userId: string): Promise<QueuedPhoto[]> {
  try {
    const all = (await tx<QueuedPhoto[]>('readonly', (s) => s.getAll())) || [];
    return all.filter((q) => q.userId === userId).sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

export const removeQueued = (id: string) => tx('readwrite', (s) => s.delete(id));

/** Fired on window whenever the queue changes, so badges can refresh. */
export const QUEUE_EVENT = 'case-photo-queue-changed';
export const notifyQueue = () => window.dispatchEvent(new Event(QUEUE_EVENT));
