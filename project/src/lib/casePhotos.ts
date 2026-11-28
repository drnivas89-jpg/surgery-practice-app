import { supabase } from './supabase';
import { readCaptureTime } from './exif';
import type { PhotoEdits, PhotoLabel, Stage } from './casePhotoModel';
import { renderClean, renderLabelled } from './photoRender';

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
  label: PhotoLabel | null;
  reviewed_at: string | null;
  device_uri: string | null;
  created_at: string;
}

export interface CaseSurgery {
  id: string;
  patient_id: string;
  procedure_name: string;
  surgery_date: string | null;
  created_at: string;
  image_paths: string[] | null;
  patient: { id: string; patient_name: string; diagnosis: string | null; unique_id: string } | null;
}

export const friendlyPhotoError = (m: string) =>
  m.includes('case_photos') ? 'Case Photos needs the latest database update (20261127010000 migration).' : m;

export async function loadCasePhotos() {
  const [photos, surgeries] = await Promise.all([
    supabase.from('case_photos').select('*').order('created_at', { ascending: true }),
    supabase.from('surgeries')
      .select('id, patient_id, procedure_name, surgery_date, created_at, image_paths, patient:patients(id, patient_name, diagnosis, unique_id)')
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
/** deviceUris (Android app): gallery originals, remembered so they can be deleted after approval. */
export async function addPhotos(userId: string, files: File[], source: 'camera' | 'upload', onProgress?: (done: number) => void, deviceUris?: (string | null)[]) {
  let failed = 0;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const id = crypto.randomUUID();
    // Camera shots have a reliable capture time even if EXIF is missing;
    // uploads without EXIF (WhatsApp) stay untimed and are assigned by hand.
    const taken = (await readCaptureTime(file)) || (source === 'camera' ? new Date(file.lastModified || Date.now()) : null);
    const path = `${userId}/case-photos/originals/${id}.${ext(file)}`;
    const up = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || 'image/jpeg' });
    if (up.error) { failed++; onProgress?.(i + 1); continue; }
    const { error } = await supabase.from('case_photos').insert({
      id, source, taken_at: taken ? taken.toISOString() : null, original_path: path,
      ...(deviceUris?.[i] ? { device_uri: deviceUris[i] } : {}),
    });
    if (error) {
      await supabase.storage.from(BUCKET).remove([path]);
      throw new Error(friendlyPhotoError(error.message));
    }
    onProgress?.(i + 1);
  }
  return failed;
}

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
export async function approvePhoto(photo: CasePhoto, originalUrl: string, surgery: CaseSurgery) {
  const blob = await renderClean(originalUrl, photo.edits || {});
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

/** Save (or remove, when label is null) the labelled presentation copy. */
export async function savePresentationCopy(photo: CasePhoto, cleanUrl: string, label: PhotoLabel | null) {
  const path = `${photo.user_id}/case-photos/${photo.surgery_id}/${photo.id}-presentation.jpg`;
  if (!label || !label.text.trim()) {
    if (photo.presentation_path) await supabase.storage.from(BUCKET).remove([photo.presentation_path]);
    const { error } = await supabase.from('case_photos').update({ label: null, presentation_path: null }).eq('id', photo.id);
    return error?.message || null;
  }
  const blob = await renderLabelled(cleanUrl, label);
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
  if (up.error) return up.error.message;
  const { error } = await supabase.from('case_photos').update({ label, presentation_path: path }).eq('id', photo.id);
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
