import { supabase } from './supabase';
import { readCaptureTime } from './exif';
import { isEmptySpec } from './casePhotoModel';
import type { PhotoEdits, PresentationSpec, Stage } from './casePhotoModel';
import { renderClean, renderPresentation } from './photoRender';
import { enqueue, listQueued, notifyQueue, QueuedPhoto, removeQueued } from './photoQueue';

export const BUCKET = 'surgery-images';

export interface CasePhoto {
  id: string;
  user_id: string;
  surgery_id: string | null;
  status: 'pending' | 'approved';
  source: 'camera' | 'upload';
  taken_at: string | null;
  group_hint: string;
  stage: Stage | null;
  stage_detail: string;
  edits: PhotoEdits;
  original_path: string | null;
  clean_path: string | null;
  presentation_path: string | null;
  /** Presentation spec (older rows: a bare label) — read it with toSpec(). */
  label: unknown;
  reviewed_at: string | null;
  device_uri: string | null;
  /** Which of the doctor's own clouds already hold this photo (optional until the 20261128 update). */
  /** SHA-256 of the original file (optional until the 20261221 update). */
  content_hash?: string | null;
  cloud_copies?: Partial<Record<'gdrive' | 'onedrive' | 'dropbox' | 's3' | 'webdav', { clean?: boolean; presentation?: string; at?: string }>>;
  created_at: string;
}

export interface CaseSurgery {
  id: string;
  patient_id: string;
  procedure_name: string;
  surgery_date: string | null;
  created_at: string;
  image_paths: string[] | null;
  anaesthesia_type: string;
  implants: string;
  procedure_notes: string;
  patient: { id: string; patient_name: string; diagnosis: string | null; unique_id: string; age?: number | null; sex?: string | null; hospital?: { name: string } | null } | null;
}

export const friendlyPhotoError = (m: string) =>
  m.includes('case_photos') ? 'Case Photos needs the latest database update (20261127010000 migration).' : m;

export async function loadCasePhotos() {
  const [photos, surgeries] = await Promise.all([
    supabase.from('case_photos').select('*').order('created_at', { ascending: true }),
    supabase.from('surgeries')
      .select('id, patient_id, procedure_name, surgery_date, created_at, image_paths, anaesthesia_type, implants, procedure_notes, patient:patients(id, patient_name, diagnosis, unique_id, age, sex, hospital:hospitals(name))')
      .order('surgery_date', { ascending: false, nullsFirst: false }),
  ]);
  return {
    photos: (photos.data || []) as CasePhoto[],
    surgeries: (surgeries.data || []) as unknown as CaseSurgery[],
    error: photos.error ? friendlyPhotoError(photos.error.message) : surgeries.error?.message || null,
  };
}

/** Signed URLs for many storage paths at once (1 hour). */
export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(unique, 3600);
  const map: Record<string, string> = {};
  (data || []).forEach((d) => { if (d.path && d.signedUrl) map[d.path] = d.signedUrl; });
  return map;
}

const ext = (f: File) => (f.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';

/** Store originals privately and create pending rows. Returns how many failed. */
/** Upload one queued photo. Safe to repeat: fixed id, storage upsert, insert-if-absent. */
async function uploadQueued(q: QueuedPhoto) {
  // Camera shots have a reliable capture time even if EXIF is missing;
  // uploads without EXIF (WhatsApp) stay untimed and are assigned by hand.
  const taken = (await readCaptureTime(q.file)) || (q.source === 'camera' ? new Date(q.file.lastModified || q.addedAt) : null);
  const path = `${q.userId}/case-photos/originals/${q.id}.${ext(q.file)}`;
  const up = await supabase.storage.from(BUCKET).upload(path, q.file, { upsert: true, contentType: q.file.type || 'image/jpeg' });
  if (up.error) throw new Error(up.error.message);
  const { error } = await supabase.from('case_photos').upsert({
    id: q.id, source: q.source, taken_at: taken ? taken.toISOString() : null, original_path: path,
    ...(q.deviceUri ? { device_uri: q.deviceUri } : {}),
    ...(q.surgeryId ? { surgery_id: q.surgeryId } : {}),
    ...(q.groupHint ? { group_hint: q.groupHint } : {}),
    ...(q.hash ? { content_hash: q.hash } : {}),
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (error) throw new Error(friendlyPhotoError(error.message));
}

let flushing: Promise<{ uploaded: number; waiting: number; error: string | null }> | null = null;

/** Upload everything waiting in the on-device queue, oldest first; stops at the first failure. */
export function flushQueue(userId: string, onProgress?: (done: number, total: number) => void) {
  if (flushing) return flushing;
  flushing = (async () => {
    const items = await listQueued(userId);
    let uploaded = 0;
    let error: string | null = null;
    for (const q of items) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { error = 'offline'; break; }
      try {
        await uploadQueued(q);
        await removeQueued(q.id);
        uploaded++;
        onProgress?.(uploaded, items.length);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        break;
      }
    }
    notifyQueue();
    return { uploaded, waiting: items.length - uploaded, error };
  })().finally(() => { flushing = null; });
  return flushing;
}

/** SHA-256 of a file, as hex. */
export async function fileHash(file: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Photos the doctor deleted from the Inbox without using them: remembered on
// this device so a gallery import never brings them back.
const dismissedKey = (userId: string) => `casePhotoDismissed:${userId}`;
export function readDismissed(userId: string): { hashes: Set<string>; uris: Set<string> } {
  try {
    const j = JSON.parse(localStorage.getItem(dismissedKey(userId)) || '{}');
    return { hashes: new Set(j.hashes || []), uris: new Set(j.uris || []) };
  } catch {
    return { hashes: new Set(), uris: new Set() };
  }
}
export function rememberDismissed(userId: string, photos: Pick<CasePhoto, 'content_hash' | 'device_uri'>[]) {
  const d = readDismissed(userId);
  photos.forEach((p) => { if (p.content_hash) d.hashes.add(p.content_hash); if (p.device_uri) d.uris.add(p.device_uri); });
  try {
    // Keep the newest few thousand.
    localStorage.setItem(dismissedKey(userId), JSON.stringify({ hashes: [...d.hashes].slice(-3000), uris: [...d.uris].slice(-3000) }));
  } catch { /* storage full */ }
}

/** Keep only files not already in the app (queue, saved photos, or deleted by the doctor), nor repeated in this batch. */
export async function newFilesOnly(userId: string, files: File[], deviceUris?: (string | null)[]) {
  const hashes = await Promise.all(files.map((f) => fileHash(f).catch(() => '')));
  const queued = await listQueued(userId);
  const dismissed = readDismissed(userId);
  const known = new Set<string>([...queued.map((q) => q.hash || ''), ...dismissed.hashes].filter(Boolean));
  const wanted = hashes.filter(Boolean);
  for (let i = 0; i < wanted.length; i += 100) {
    const { data } = await supabase.from('case_photos').select('content_hash').in('content_hash', wanted.slice(i, i + 100));
    (data || []).forEach((r: { content_hash: string | null }) => { if (r.content_hash) known.add(r.content_hash); });
  }
  const keep: { file: File; hash: string; uri: string | null }[] = [];
  files.forEach((file, i) => {
    const h = hashes[i];
    const uri = deviceUris?.[i] || null;
    if ((h && known.has(h)) || (uri && dismissed.uris.has(uri))) return;
    if (h) known.add(h);
    keep.push({ file, hash: h, uri });
  });
  return { keep, skipped: files.length - keep.length };
}

let addLock: Promise<unknown> = Promise.resolve();

/**
 * Save photos to the on-device queue, then try to upload them.
 * deviceUris (Android app): gallery originals, remembered so they can be deleted after approval.
 * surgeryId: file straight into a case (Assistant mode).
 */
export async function addPhotos(
  userId: string,
  files: File[],
  opts: { source: 'camera' | 'upload'; deviceUris?: (string | null)[]; surgeryId?: string | null; groupHint?: string; onProgress?: (done: number, total: number) => void },
) {
  // One batch at a time, so two imports starting together can't both add the same picture.
  const job = addLock.then(async () => {
    const now = Date.now();
    // The same picture is never added twice (re-import, shared again, double tap).
    const r = await newFilesOnly(userId, files, opts.deviceUris);
    if (r.keep.length) {
      await enqueue(r.keep.map(({ file, hash, uri }, i) => ({
        id: crypto.randomUUID(), userId, file, source: opts.source, hash: hash || undefined,
        deviceUri: uri, surgeryId: opts.surgeryId || null, groupHint: opts.groupHint, addedAt: now + i,
      })));
      notifyQueue();
    }
    return r;
  });
  addLock = job.catch(() => undefined);
  const { keep, skipped } = await job;
  const r = await flushQueue(userId, opts.onProgress);
  return { ...r, added: keep.length, skipped };
}

export { listQueued, QUEUE_EVENT } from './photoQueue';

export async function updatePhotos(ids: string[], patch: Partial<Pick<CasePhoto, 'surgery_id' | 'group_hint' | 'stage' | 'stage_detail' | 'edits'>>) {
  if (ids.length === 0) return null;
  const { error } = await supabase.from('case_photos').update(patch).in('id', ids);
  return error ? friendlyPhotoError(error.message) : null;
}

/** Discard pending photos completely (original file + row). */
export async function discardPhotos(photos: CasePhoto[]) {
  const paths = photos.map((p) => p.original_path).filter((p): p is string => !!p);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
  const { error } = await supabase.from('case_photos').delete().in('id', photos.map((p) => p.id));
  return error ? friendlyPhotoError(error.message) : null;
}

/**
 * Approve one photo: render the de-identified copy, store it, mark the row
 * approved, add it to the surgery's images, and only then delete the
 * original — so nothing is lost if a step fails part-way.
 */
/** Save case details (from an operative note, or corrections). Diagnosis lives on the patient. */
export async function updateCaseFields(surgery: Pick<CaseSurgery, 'id' | 'patient_id'>, fields: Partial<Record<'procedure_name' | 'surgery_date' | 'anaesthesia_type' | 'implants' | 'procedure_notes' | 'diagnosis', string>>) {
  const { diagnosis, ...rest } = fields;
  const patch = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined).map(([k, v]) => [k, k === 'surgery_date' ? (v || null) : v]));
  if (Object.keys(patch).length) {
    const { error } = await supabase.from('surgeries').update(patch).eq('id', surgery.id);
    if (error) return error.message;
  }
  if (diagnosis !== undefined) {
    const { error } = await supabase.from('patients').update({ diagnosis }).eq('id', surgery.patient_id);
    if (error) return error.message;
  }
  return null;
}

/**
 * Attach an approved HPE-report photo to the patient's HPE record: the record
 * still awaiting a report (or the latest one, or a new one), filling report
 * number, year and diagnosis only where they are empty.
 */
export async function attachHpeReport(patientId: string, imagePath: string, read: { reportNumber?: string; date?: string; diagnosis?: string }) {
  const { data: existing, error: readErr } = await supabase.from('follow_ups')
    .select('id, report_number, findings, year, report_image_paths')
    .eq('patient_id', patientId).eq('type', 'biopsy')
    .order('created_at', { ascending: false });
  if (readErr) return readErr.message;
  const awaiting = (existing || []).find((f) => !(f.findings || '').trim() && !(f.report_image_paths || []).length);
  const target = awaiting || (existing || [])[0];
  const year = read.date ? Number(read.date.slice(0, 4)) : new Date().getFullYear();
  if (target) {
    const paths: string[] = target.report_image_paths || [];
    const { error } = await supabase.from('follow_ups').update({
      report_image_paths: paths.includes(imagePath) ? paths : [...paths, imagePath],
      ...(!(target.report_number || '').trim() && read.reportNumber ? { report_number: read.reportNumber } : {}),
      ...(!(target.findings || '').trim() && read.diagnosis ? { findings: read.diagnosis } : {}),
      ...(!target.year ? { year } : {}),
    }).eq('id', target.id);
    return error?.message || null;
  }
  const { error } = await supabase.from('follow_ups').insert({
    patient_id: patientId, type: 'biopsy', report_number: read.reportNumber || '', findings: read.diagnosis || '', year,
    report_image_paths: [imagePath],
  });
  return error?.message || null;
}

export async function approvePhoto(photo: CasePhoto, originalUrl: string, surgery: CaseSurgery) {
  const blob = await renderClean(originalUrl, photo.edits || {}, photo.stage);
  const cleanPath = `${photo.user_id}/case-photos/${surgery.id}/${photo.id}.jpg`;
  const up = await supabase.storage.from(BUCKET).upload(cleanPath, blob, { upsert: true, contentType: 'image/jpeg' });
  if (up.error) throw new Error(`Upload failed: ${up.error.message}`);

  const { error } = await supabase.from('case_photos').update({
    status: 'approved', clean_path: cleanPath, original_path: null, reviewed_at: new Date().toISOString(),
    edits: {}, group_hint: '',
  }).eq('id', photo.id);
  if (error) throw new Error(friendlyPhotoError(error.message));

  // Re-read the surgery's image list so photos approved earlier in this batch aren't overwritten.
  const { data } = await supabase.from('surgeries').select('image_paths').eq('id', surgery.id).maybeSingle();
  const paths: string[] = data?.image_paths || [];
  if (!paths.includes(cleanPath)) {
    await supabase.from('surgeries').update({ image_paths: [...paths, cleanPath] }).eq('id', surgery.id);
  }
  if (photo.original_path) await supabase.storage.from(BUCKET).remove([photo.original_path]);
  return cleanPath;
}

/**
 * Save the presentation copy (crop, adjustments, annotations, label) built
 * from the clean image; an empty spec removes it. The clean archive image is
 * never modified.
 */
export async function savePresentationCopy(photo: CasePhoto, cleanUrl: string, spec: PresentationSpec | null) {
  const path = `${photo.user_id}/case-photos/${photo.surgery_id}/${photo.id}-presentation.jpg`;
  if (!spec || isEmptySpec(spec)) {
    if (photo.presentation_path) await supabase.storage.from(BUCKET).remove([photo.presentation_path]);
    const { error } = await supabase.from('case_photos').update({ label: null, presentation_path: null }).eq('id', photo.id);
    return error?.message || null;
  }
  const blob = await renderPresentation(cleanUrl, spec);
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
  if (up.error) return up.error.message;
  const { error } = await supabase.from('case_photos').update({ label: spec, presentation_path: path }).eq('id', photo.id);
  return error?.message || null;
}

/** Hand de-identified copies to the phone's share sheet, or download them. */
export async function shareDeidentified(items: { url: string; name: string }[]) {
  const files = await Promise.all(items.map(async (it) => new File([await (await fetch(it.url)).blob()], it.name, { type: 'image/jpeg' })));
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files })) {
    await nav.share({ files, title: 'De-identified case photos' });
    return;
  }
  const { saveAs } = await import('file-saver');
  files.forEach((f) => saveAs(f, f.name));
}

/** Forget gallery originals once Android confirms they were deleted. */
export async function clearDeviceUris(ids: string[]) {
  if (ids.length === 0) return null;
  const { error } = await supabase.from('case_photos').update({ device_uri: null }).in('id', ids);
  return error ? friendlyPhotoError(error.message) : null;
}

/**
 * Extra copies of the same picture: same gallery item or same file contents
 * (photos not yet approved), or the same shot filed twice into one case
 * (approved: same case and the same capture time, or the same clean file).
 * Keeps the copy already filed into a case, else the oldest. Fills in
 * missing fingerprints of unapproved photos on the way.
 */
export async function findDuplicates(photos: CasePhoto[], urls: Record<string, string>, onProgress?: (done: number, total: number) => void): Promise<CasePhoto[]> {
  const pending = photos.filter((p) => p.status === 'pending' && p.original_path);
  const approved = photos.filter((p) => p.status === 'approved' && p.surgery_id);
  const needHash = pending.filter((p) => !p.content_hash).slice(0, 300);
  const approvedNoTime = approved.filter((p) => !p.taken_at && p.clean_path).slice(0, 300);
  const total = needHash.length + approvedNoTime.length;
  let done = 0;
  for (const p of needHash) {
    try {
      const url = urls[p.original_path!];
      if (url) {
        const h = await fileHash(await (await fetch(url)).blob());
        p.content_hash = h;
        await supabase.from('case_photos').update({ content_hash: h }).eq('id', p.id);
      }
    } catch { /* skip unreadable */ }
    onProgress?.(++done, total);
  }
  const cleanHash = new Map<string, string>();
  for (const p of approvedNoTime) {
    try { const url = urls[p.clean_path!]; if (url) cleanHash.set(p.id, await fileHash(await (await fetch(url)).blob())); } catch { /* skip */ }
    onProgress?.(++done, total);
  }
  const better = (a: CasePhoto, b: CasePhoto) => (!!a.surgery_id !== !!b.surgery_id ? (a.surgery_id ? a : b) : a.created_at <= b.created_at ? a : b);
  const keepers = new Map<string, CasePhoto>();
  const extras = new Set<CasePhoto>();
  const consider = (p: CasePhoto, keys: string[]) => {
    for (const key of keys.filter(Boolean)) {
      const k = keepers.get(key);
      if (!k) { keepers.set(key, p); continue; }
      const keep = better(k, p);
      extras.add(keep === k ? p : k);
      keepers.set(key, keep);
    }
  };
  pending.forEach((p) => consider(p, [p.device_uri ? `u:${p.device_uri}` : '', p.content_hash ? `h:${p.content_hash}` : '']));
  approved.forEach((p) => consider(p, [p.taken_at ? `t:${p.surgery_id}|${p.taken_at}` : '', cleanHash.has(p.id) ? `c:${p.surgery_id}|${cleanHash.get(p.id)}` : '']));
  const kept = new Set(keepers.values());
  return [...extras].filter((p) => !kept.has(p));
}

/** Delete approved extra copies: the row, its files, and its place in the case's images. */
export async function removeApprovedCopies(photos: CasePhoto[]) {
  for (const p of photos) {
    if (p.surgery_id && p.clean_path) {
      const { data } = await supabase.from('surgeries').select('image_paths').eq('id', p.surgery_id).maybeSingle();
      const paths: string[] = data?.image_paths || [];
      if (paths.includes(p.clean_path)) {
        const { error } = await supabase.from('surgeries').update({ image_paths: paths.filter((x) => x !== p.clean_path) }).eq('id', p.surgery_id);
        if (error) return error.message;
      }
    }
    const files = [p.clean_path, p.presentation_path, p.original_path].filter((x): x is string => !!x);
    if (files.length) await supabase.storage.from(BUCKET).remove(files);
    const { error } = await supabase.from('case_photos').delete().eq('id', p.id);
    if (error) return friendlyPhotoError(error.message);
  }
  return null;
}
