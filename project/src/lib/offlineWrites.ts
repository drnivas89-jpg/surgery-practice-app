// Saving without internet, for every entry (not only photos).
//
// The database client sends its writes through offlineFetch(). When the phone
// is offline (or the connection drops), the write is kept on the phone in
// order and the screen carries on as if it had been saved. When the
// connection returns, the writes are sent in the same order.
//
// New rows get their id and created_at on the phone, so later entries can
// refer to them (e.g. a surgery for a patient added offline) and the date is
// the day it was entered, not the day it uploaded. A row that already reached
// the server is recognised by its id and never added twice.

export interface QueuedWrite {
  seq?: number;
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
  label: string;
  queuedAt: number;
}

/** Tables whose rows have a uuid "id" and a "created_at" column. */
const ROW_TABLES = new Set([
  'patients', 'surgeries', 'follow_ups', 'follow_up_visits', 'investigations', 'vitals', 'payments', 'monthly_entries',
  'revenue_transactions', 'attendance', 'classes', 'publications', 'expenses', 'tds_entries', 'planned_surgeries',
  'consent_proformas', 'note_templates', 'gov_holidays', 'hospitals', 'surgery_types', 'case_photos', 'recycle_bin', 'hospital_visits',
]);
/** Tables whose user_id is the signed-in doctor (so offline screens see their own rows). */
const USER_TABLES = new Set(['patients', 'surgeries', 'follow_ups', 'follow_up_visits', 'investigations', 'vitals', 'payments', 'monthly_entries',
  'revenue_transactions', 'attendance', 'classes', 'publications', 'expenses', 'tds_entries', 'planned_surgeries', 'gov_holidays', 'surgery_types', 'hospitals', 'hospital_visits']);
const LABELS: Record<string, string> = {
  patients: 'patient', surgeries: 'surgery', follow_ups: 'pathology report', follow_up_visits: 'follow-up visit', investigations: 'investigation',
  vitals: 'vitals', payments: 'payment', monthly_entries: 'daily entry', revenue_transactions: 'transaction', attendance: 'attendance',
  classes: 'class', publications: 'publication', expenses: 'expense', tds_entries: 'TDS entry', planned_surgeries: 'planned surgery',
  hospitals: 'hospital', hospital_visits: 'entry / exit time', recycle_bin: 'delete', user_settings: 'settings',
};

export const OFFLINE_WRITES_EVENT = 'offline-writes-changed';

const DB = 'offline-writes';
const STORE = 'ops';
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'seq', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}
export const listWrites = async () => ((await run<QueuedWrite[]>('readonly', (s) => s.getAll())) || []).sort((a, b) => (a.seq || 0) - (b.seq || 0));
const addWrite = (w: QueuedWrite) => run('readwrite', (s) => s.add(w));
export const removeWrite = (seq: number) => run('readwrite', (s) => s.delete(seq));
const changed = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(OFFLINE_WRITES_EVENT)); };

export function tableOf(url: string): string | null {
  const m = url.match(/\/rest\/v1\/([a-z_]+)/);
  return m && m[1] !== 'rpc' ? m[1] : null;
}

const headerObj = (h: HeadersInit | undefined): Record<string, string> => {
  const out: Record<string, string> = {};
  new Headers(h || {}).forEach((v, k) => { out[k] = v; });
  return out;
};

/** Give new rows an id, created_at and user_id (pure, tested). Upserts are left alone. */
export function prepareInsert(url: string, body: string | null, userId: string | null, now: string, uuid: () => string): string | null {
  const table = tableOf(url);
  if (!table || !ROW_TABLES.has(table) || !body || /[?&]on_conflict=/.test(url)) return body;
  try {
    const parsed = JSON.parse(body);
    const fill = (r: Record<string, unknown>) => ({
      ...r,
      id: r.id ?? uuid(),
      ...(table === 'recycle_bin' ? {} : { created_at: r.created_at ?? now }),
      // user_id is filled in by the database from the sign-in, also when sent later.
      ...(userId && !('user_id' in r) && USER_TABLES.has(table) ? { user_id: userId } : {}),
    });
    return JSON.stringify(Array.isArray(parsed) ? parsed.map(fill) : fill(parsed));
  } catch {
    return body;
  }
}

/** What the screen gets back for a write kept on the phone. */
export function syntheticResponse(method: string, headers: Record<string, string>, body: string | null): Response {
  const wantsObject = (headers.accept || '').includes('vnd.pgrst.object');
  const wantsRows = (headers.prefer || '').includes('return=representation');
  let rows: unknown[] = [];
  if (method === 'POST' && body) { try { const p = JSON.parse(body); rows = Array.isArray(p) ? p : [p]; } catch { rows = []; } }
  if (!wantsRows && !wantsObject) return new Response(null, { status: method === 'POST' ? 201 : 204 });
  if (wantsObject) return new Response(JSON.stringify(rows[0] ?? {}), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new Response(JSON.stringify(rows), { status: method === 'POST' ? 201 : 200, headers: { 'Content-Type': 'application/json' } });
}

let currentUserId: string | null = null;
export const setOfflineUser = (id: string | null) => { currentUserId = id; };

const isWrite = (method: string, url: string) => ['POST', 'PATCH', 'DELETE', 'PUT'].includes(method) && !!tableOf(url);

/** fetch() for the database client: writes that can't reach the server are kept on the phone. */
export async function offlineFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (!isWrite(method, url) || typeof indexedDB === 'undefined') return fetch(input, init);

  const headers = headerObj(init?.headers);
  let body = typeof init?.body === 'string' ? init.body : null;
  if (method === 'POST') body = prepareInsert(url, body, currentUserId, new Date().toISOString(), () => crypto.randomUUID());

  const queue = async () => {
    const table = tableOf(url)!;
    await addWrite({ url, method, headers, body, label: `${method === 'DELETE' ? 'delete ' : ''}${LABELS[table] || table}`, queuedAt: Date.now() });
    changed();
    return syntheticResponse(method, headers, body);
  };

  // Keep order: while earlier writes are waiting, new ones wait behind them.
  const waiting = (await listWrites().catch(() => [])).length > 0;
  if (waiting || (typeof navigator !== 'undefined' && !navigator.onLine)) return queue();
  try {
    return await fetch(url, { ...init, headers, body });
  } catch (e) {
    if (e instanceof TypeError) return queue(); // network failure
    throw e;
  }
}

export interface FlushResult { sent: number; failed: { label: string; error: string }[]; waiting: number }
let flushing: Promise<FlushResult> | null = null;

/** Send waiting writes in order, with the current sign-in token. Stops at the first network failure. */
export function flushWrites(accessToken: string | null): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    const result: FlushResult = { sent: 0, failed: [], waiting: 0 };
    const list = await listWrites().catch(() => [] as QueuedWrite[]);
    for (const w of list) {
      const headers = { ...w.headers, ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) };
      let r: Response;
      try {
        r = await fetch(w.url, { method: w.method, headers, body: w.body });
      } catch {
        break; // still offline — try again later
      }
      let errMsg: string | null = null;
      if (!r.ok) { try { const j = await r.clone().json(); errMsg = j.message || null; } catch { /* no body */ } }
      if (r.ok || (r.status === 409 && /_pkey/.test(errMsg || ''))) { // same id already saved earlier
        result.sent++;
      } else if (r.status === 401) {
        break; // signed out / token expired — retry after sign-in
      } else {
        result.failed.push({ label: w.label, error: errMsg || `error ${r.status}` });
      }
      await removeWrite(w.seq!);
    }
    result.waiting = (await listWrites().catch(() => [])).length;
    changed();
    return result;
  })().finally(() => { flushing = null; });
  return flushing;
}
