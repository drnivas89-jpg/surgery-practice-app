import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Camera, CheckSquare, Copy, LayoutGrid, List, MoreVertical, Check, Clock, Cloud, FolderOpen, ImagePlus, Inbox, Loader2, MoveDown, Search, Share2, ShieldCheck, Tag, Pencil, Trash2, Undo2, UserRoundCog, X, ZoomIn } from 'lucide-react';
import { startAssistantMode } from '@/lib/assistantMode';
import { drawRotated, loadBitmap } from '@/lib/photoRender';
import CloudStorage from './CloudStorage';
import { caseCloudStatus, syncToClouds } from '@/lib/cloud/sync';
import { providerInfo } from '@/lib/cloud/providers';
import { CLOUD_EVENT, loadConnections, ProviderKind } from '@/lib/cloud/store';
import { useAuth } from '@/lib/auth';
import {
  addPhotos, CasePhoto, CaseSurgery, clearDeviceUris, discardPhotos, findDuplicates, removeApprovedCopies, readDismissed, rememberDismissed, flushQueue, listQueued, loadCasePhotos, QUEUE_EVENT, shareDeidentified, signedUrls, updatePhotos,
} from '@/lib/casePhotos';
import { ClinicalPhotos, GALLERY_FOLDER, isNativeApp, nativeFile, scheduleReviewReminder, SHARED_EVENT } from '@/lib/native';
import { caseFolderName, caseNumbers, groupPhotos, stageLabel, suggestCases } from '@/lib/casePhotoModel';
import { formatDate } from '@/lib/helpers';
import PhotoReviewer from './PhotoReviewer';
import LabelEditor from './LabelEditor';
import PhotoStudio from './PhotoStudio';
import ImageGallery, { GalleryAction, GalleryImage } from './ImageGallery';
import { useLongPress } from '@/lib/useLongPress';

type Tab = 'inbox' | 'review' | 'archive';
const GAP_KEY = 'casePhotoGap';
const LAYOUT_KEY = 'casePhotoLayout';
type SheetItem = { label: string; icon: typeof Camera; onClick: () => void; danger?: boolean };
const GAPS = [30, 60, 90, 120];
const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const timeOf = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// Surgical image manager inside the practice app: capture -> auto-group by
// time -> assign to a surgery -> mandatory de-identification review ->
// clean copies archived on the case (originals deleted).
export default function CasePhotos() {
  const { user } = useAuth();
  const [photos, setPhotos] = useState<CasePhoto[]>([]);
  const [surgeries, setSurgeries] = useState<CaseSurgery[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('inbox');
  const [gap, setGap] = useState(() => { try { return Number(localStorage.getItem(GAP_KEY)) || 60; } catch { return 60; } });
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [queued, setQueued] = useState(0);
  const refreshQueued = useCallback(() => { if (user) listQueued(user.id).then((q) => setQueued(q.length)); }, [user]);
  const reportQueue = (r: { waiting: number; error: string | null; skipped?: number }) => {
    if (r.waiting > 0 && r.error && r.error !== 'offline' && !/fetch|network/i.test(r.error)) setError(r.error);
    if (r.skipped) setNotice(`Skipped ${r.skipped} photo${r.skipped === 1 ? '' : 's'} already in the app — the same picture is never added twice.`);
    refreshQueued();
  };
  // Upload anything captured while offline as soon as the connection returns.
  useEffect(() => {
    if (!user) return;
    const retry = () => { flushQueue(user.id).then((r) => { if (r.uploaded) load(); refreshQueued(); }); };
    retry();
    window.addEventListener('online', retry);
    window.addEventListener(QUEUE_EVENT, refreshQueued);
    return () => { window.removeEventListener('online', retry); window.removeEventListener(QUEUE_EVENT, refreshQueued); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [picker, setPicker] = useState<{ ids: string[]; dateHint: string | null } | null>(null);
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [labelling, setLabelling] = useState<CasePhoto[] | null>(null);
  const [editing, setEditing] = useState<CasePhoto | null>(null);
  const [gallery, setGallery] = useState<{ images: GalleryImage[]; start: number; actions?: GalleryAction[] } | null>(null);
  // Phone-gallery style: folders (one per group / case) or the full list.
  const [layout, setLayout] = useState<'folders' | 'list'>(() => { try { return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'folders'; } catch { return 'folders'; } });
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ title: string; items: SheetItem[] } | null>(null);
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await loadCasePhotos();
    setPhotos(res.photos);
    setSurgeries(res.surgeries);
    setError(res.error);
    setUrls(await signedUrls(res.photos.flatMap((p) => [p.original_path, p.clean_path, p.presentation_path].filter((x): x is string => !!x))));
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  // ---------- Android app: gallery folder, share-in, deleting originals ----------
  const native = isNativeApp();
  const [notice, setNotice] = useState<string | null>(null);
  const importing = useRef(false);
  const justApproved = useRef(false);

  const importNative = useCallback(async (items: { uri: string; name: string }[], keepUri: boolean) => {
    if (!user || items.length === 0) return 0;
    setUploading({ done: 0, total: items.length });
    const files: File[] = [];
    const uris: (string | null)[] = [];
    for (const it of items) {
      try { files.push(await nativeFile(it.uri, it.name)); uris.push(keepUri ? it.uri : null); } catch { /* unreadable: skip */ }
    }
    try {
      const r = await addPhotos(user.id, files, { source: 'upload', deviceUris: uris, onProgress: (done, total) => setUploading({ done, total }) });
      reportQueue(r);
      setUploading(null);
      return r.added;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setUploading(null);
    return 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const importFolder = useCallback(async (manual: boolean) => {
    if (!native || importing.current) return;
    importing.current = true;
    try {
      const { items } = await ClinicalPhotos.listFolder({ folder: GALLERY_FOLDER });
      const { photos: current } = await loadCasePhotos();
      const queuedNow = user ? await listQueued(user.id) : [];
      const dismissed = user ? readDismissed(user.id).uris : new Set<string>();
      const known = new Set([...current.map((p) => p.device_uri), ...queuedNow.map((q) => q.deviceUri), ...dismissed].filter(Boolean));
      const fresh = items.filter((it) => !known.has(it.uri));
      if (fresh.length) {
        const n = await importNative(fresh, true);
        if (n) setNotice(`Imported ${n} photo${n === 1 ? '' : 's'} from “${GALLERY_FOLDER}”. Gallery photos may already be backed up to Google Photos — the in-app Camera avoids that.`);
        setTab('inbox');
        await load();
      } else if (manual) {
        setNotice(`No new photos in the “${GALLERY_FOLDER}” folder.`);
      }
    } catch (e) {
      if (manual) setError((e as Error).message?.includes('not allowed') ? 'Allow photo access in Android settings to import the gallery folder.' : (e as Error).message);
    } finally {
      importing.current = false;
    }
  }, [native, importNative, load, user]);

  const sharing = useRef(false);
  const importShared = useCallback(async () => {
    // One at a time: a second call while the first runs would add the same shared photos again.
    if (!native || sharing.current) return;
    sharing.current = true;
    try {
    const { items } = await ClinicalPhotos.getSharedImages();
    if (!items.length) return;
    await ClinicalPhotos.clearShared().catch(() => {});
    // Shared copies are temporary files, not gallery items: nothing to delete later.
    const n = await importNative(items, false);
    if (n) setNotice(`Added ${n} shared photo${n === 1 ? '' : 's'}${n < items.length ? ` (${items.length - n} already in the app, skipped)` : ''}. WhatsApp removes the capture time, so choose the case for them below.`);
    setTab('inbox');
    await load();
    } finally {
      sharing.current = false;
    }
  }, [native, importNative, load]);

  useEffect(() => {
    if (!native || !user) return;
    importShared().then(() => importFolder(false));
    const onShared = () => { importShared(); };
    window.addEventListener(SHARED_EVENT, onShared);
    return () => window.removeEventListener(SHARED_EVENT, onShared);
  }, [native, user, importShared, importFolder]);

  /** After approval: ask Android to delete the gallery originals (one confirmation per batch). */
  const deleteOriginals = useCallback(async () => {
    if (!native) return;
    const { photos: current } = await loadCasePhotos();
    const done = current.filter((p) => p.status === 'approved' && p.device_uri);
    if (!done.length) return;
    try {
      const { deleted } = await ClinicalPhotos.deleteImages({ uris: done.map((p) => p.device_uri!) });
      if (deleted) {
        await clearDeviceUris(done.map((p) => p.id));
        setNotice(`Deleted ${done.length} original${done.length === 1 ? '' : 's'} from the gallery — the de-identified copies are safely saved.`);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    load();
  }, [native, load]);

  const caseNos = useMemo(() => caseNumbers(surgeries), [surgeries]);
  const surgeryById = useMemo(() => new Map(surgeries.map((s) => [s.id, s])), [surgeries]);
  const caseName = (s: CaseSurgery) => caseFolderName(s, caseNos.get(s.id));
  // Patient details from the linked surgical case entry.
  const patientLine = (s: CaseSurgery) => {
    const p = s.patient;
    const ageSex = [p?.age ? `y` : '', p?.sex || ''].filter(Boolean).join('/');
    return [p?.patient_name || '—', ageSex, p?.unique_id ? `UHID ` : '', p?.hospital?.name || ''].filter(Boolean).join(' · ');
  };
  const caseLine = (s: CaseSurgery) => [s.patient?.diagnosis || '', s.procedure_name || '', s.surgery_date ? formatDate(s.surgery_date) : ''].filter(Boolean).join(' · ');

  // ---------- Each doctor's own cloud storage ----------
  const [showCloud, setShowCloud] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [cloudKinds, setCloudKinds] = useState<ProviderKind[]>(() => (user ? loadConnections(user.id).map((c) => c.kind) : []));
  useEffect(() => {
    if (!user) return;
    const sync = () => setCloudKinds(loadConnections(user.id).map((c) => c.kind));
    window.addEventListener(CLOUD_EVENT, sync);
    return () => window.removeEventListener(CLOUD_EVENT, sync);
  }, [user]);

  /** Copy approved photos to the doctor's connected clouds (fresh data, so it can run after any change). */
  const backup = useCallback(async (interactive: boolean) => {
    if (!user || loadConnections(user.id).length === 0 || backingUp.current) return;
    backingUp.current = true;
    try {
      const res = await loadCasePhotos();
      const approved = res.photos.filter((p) => p.status === 'approved');
      if (!approved.length) return;
      const nos = caseNumbers(res.surgeries);
      const fresh = await signedUrls(approved.flatMap((p) => [p.clean_path, p.presentation_path].filter((x): x is string => !!x)));
      const report = await syncToClouds(user.id, approved, new Map(res.surgeries.map((s) => [s.id, s])), (s) => caseFolderName(s, nos.get(s.id)), fresh, {
        interactive, onProgress: (t) => setSyncing(`Backing up — ${t}`),
      });
      if (report.uploaded) setNotice(`Backed up ${report.uploaded} photo${report.uploaded === 1 ? '' : 's'} to your cloud storage.`);
      if (report.needsReconnect.length) setError(`Cloud backup paused: sign in again to ${report.needsReconnect.map((k) => providerInfo(k).label).join(', ')} (Cloud storage button).`);
      else if (report.errors.length) setError(`Cloud backup: ${report.errors[0]}`);
      if (report.uploaded) load();
    } catch (e) {
      setError(`Cloud backup: ${(e as Error).message}`);
    } finally {
      backingUp.current = false;
      setSyncing(null);
    }
  }, [user, load]);
  const backingUp = useRef(false);
  // Catch up whenever the page opens (e.g. after an approval made offline).
  useEffect(() => { if (!loading) backup(false); }, [loading, backup]);

  const inbox = photos.filter((p) => p.status === 'pending' && !p.surgery_id);
  const groups = useMemo(() => groupPhotos(inbox, gap), [inbox, gap]);
  const byCase = (status: CasePhoto['status']) => {
    const map = new Map<string, CasePhoto[]>();
    photos.filter((p) => p.status === status && p.surgery_id && surgeryById.has(p.surgery_id))
      .forEach((p) => map.set(p.surgery_id!, [...(map.get(p.surgery_id!) || []), p]));
    return [...map.entries()].map(([id, list]) => ({ surgery: surgeryById.get(id)!, photos: list }));
  };
  const reviewCases = byCase('pending');
  const leftoverOriginals = photos.filter((p) => p.status === 'approved' && p.device_uri).length;
  useEffect(() => {
    if (!loading) scheduleReviewReminder(reviewCases.length, inbox.length);
  }, [loading, reviewCases.length, inbox.length]);
  const archiveCases = byCase('approved')
    .filter(({ surgery: s }) => {
      const date = (s.surgery_date || s.created_at).substring(0, 10);
      if (from && date < from) return false;
      if (to && date > to) return false;
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return [s.patient?.patient_name, s.patient?.diagnosis, s.patient?.unique_id, s.procedure_name, caseName(s)]
        .some((v) => (v || '').toLowerCase().includes(q));
    })
    .sort((a, b) => (b.surgery.surgery_date || '').localeCompare(a.surgery.surgery_date || ''));

  const onFiles = async (list: FileList | null, source: 'camera' | 'upload') => {
    const files = Array.from(list || []).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
    if (cameraInput.current) cameraInput.current.value = '';
    if (uploadInput.current) uploadInput.current.value = '';
    if (!user || files.length === 0) return;
    setError(null);
    setUploading({ done: 0, total: files.length });
    try {
      reportQueue(await addPhotos(user.id, files, { source, onProgress: (done, total) => setUploading({ done, total }) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setUploading(null);
    setTab('inbox');
    load();
  };

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async (p: Promise<string | null>) => { const err = await p; if (err) setError(err); setSelected(new Set()); load(); };

  // Android app: read the group's photos (usually incl. the operative note)
  // on the phone and suggest the matching case from the OT list.
  const [suggestions, setSuggestions] = useState<{ surgery: CaseSurgery; reason: string }[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  useEffect(() => {
    setSuggestions([]);
    if (!picker || !native) return;
    let cancelled = false;
    setSuggesting(true);
    (async () => {
      const texts: string[] = [];
      for (const p of photos.filter((x) => picker.ids.includes(x.id)).slice(0, 4)) {
        const url = p.original_path ? urls[p.original_path] : null;
        if (!url) continue;
        try {
          const bmp = await loadBitmap(url);
          const c = drawRotated(bmp, 0, 1600);
          bmp.close();
          const found = await ClinicalPhotos.analyzeImage({ data: c.toDataURL('image/jpeg', 0.85).split(',')[1] });
          texts.push(found.lines.map((l) => l.text).join('\n'));
        } catch { /* skip unreadable photo */ }
      }
      if (!cancelled) setSuggestions(suggestCases(texts.join('\n'), surgeries));
    })().finally(() => { if (!cancelled) setSuggesting(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picker]);

  const [assistantPicker, setAssistantPicker] = useState(false);
  const beginAssistant = (s: CaseSurgery | null) => {
    setAssistantPicker(false);
    // Label carries no patient identity — the assistant only sees the case number and procedure.
    startAssistantMode({ surgeryId: s?.id || null, label: s ? caseName(s) : 'New photos (case to be chosen by the surgeon)' });
  };

  const assign = (surgeryId: string) => {
    if (!picker) return;
    const ids = picker.ids;
    setPicker(null);
    run(updatePhotos(ids, { surgery_id: surgeryId, group_hint: '' })).then(() => setTab('review'));
  };
  /** Group key for photos added/moved into a group: groups built from capture time get a fixed key first. */
  const keyFor = (targetKey: string) => (targetKey.startsWith('m:') ? targetKey : `m:${crypto.randomUUID()}`);
  const moveIds = (ids: string[], targetKey: string) => {
    const target = groups.find((g) => g.key === targetKey);
    const hint = keyFor(targetKey);
    const all = [...ids, ...(target && targetKey !== 'new' ? target.photos.map((p) => p.id) : [])];
    return run(updatePhotos([...new Set(all)], { group_hint: hint }));
  };
  const moveTo = (targetKey: string) => moveIds([...selected], targetKey);
  /** Delete Inbox photos without using them — also from the phone gallery (Android asks to confirm), and never re-import them. */
  const discardList = async (list: CasePhoto[]) => {
    if (!list.length || !user) return;
    const onPhone = native ? list.filter((p) => p.device_uri) : [];
    const msg = `Delete ${list.length} photo${list.length === 1 ? '' : 's'}?${onPhone.length ? ` ${onPhone.length === list.length ? 'They are' : `${onPhone.length} are`} also deleted from your phone gallery — Android will ask you to allow it.` : ''}`;
    if (!confirm(msg)) return;
    rememberDismissed(user.id, list);
    if (onPhone.length) {
      try { await ClinicalPhotos.deleteImages({ uris: onPhone.map((p) => p.device_uri!) }); } catch { /* declined: kept on the phone, but not re-imported */ }
    }
    await run(discardPhotos(list));
    if (openFolder && !groups.find((g) => g.key === openFolder)?.photos.some((p) => !list.includes(p))) setOpenFolder(null);
  };
  const discard = () => discardList(inbox.filter((p) => selected.has(p.id)));
  const removeOne = (p: CasePhoto) => discardList([p]);

  // Clean up copies of the same picture uploaded more than once.
  const [dupBusy, setDupBusy] = useState<string | null>(null);
  const removeDuplicates = async () => {
    setDupBusy('Checking…');
    try {
      const extra = await findDuplicates(photos, urls, (d, t) => setDupBusy(`Checking ${d}/${t}…`));
      setDupBusy(null);
      if (!extra.length) { setNotice('No duplicate photos found.'); return; }
      if (!confirm(`Found ${extra.length} extra cop${extra.length === 1 ? 'y' : 'ies'} of the same picture. Delete the extra copies? One of each is kept.`)) return;
      const err = await removeApprovedCopies(extra.filter((p) => p.status === 'approved'));
      if (err) setError(err);
      await run(discardPhotos(extra.filter((p) => p.status !== 'approved')));
      setNotice(`Removed ${extra.length} duplicate photo${extra.length === 1 ? '' : 's'}.`);
    } finally {
      setDupBusy(null);
    }
  };

  // "Move to another group" for one or several photos.
  const [moveMenu, setMoveMenu] = useState<{ ids: string[] } | null>(null);

  // "Add photos" straight into an Inbox group, or into a case.
  const addInput = useRef<HTMLInputElement>(null);
  const addTarget = useRef<{ groupKey?: string; surgeryId?: string } | null>(null);
  const openAdd = (target: { groupKey?: string; surgeryId?: string }) => { addTarget.current = target; addInput.current?.click(); };
  const onAddFiles = async (list: FileList | null) => {
    const files = Array.from(list || []);
    if (addInput.current) addInput.current.value = '';
    const target = addTarget.current;
    if (!user || !files.length || !target) return;
    setError(null);
    setUploading({ done: 0, total: files.length });
    try {
      let groupHint: string | undefined;
      if (target.groupKey) {
        groupHint = keyFor(target.groupKey);
        const g = groups.find((x) => x.key === target.groupKey);
        // Pin the existing photos of a time-based group to the same key so they stay together.
        if (g && !target.groupKey.startsWith('m:')) await updatePhotos(g.photos.map((p) => p.id), { group_hint: groupHint });
      }
      reportQueue(await addPhotos(user.id, files, { source: 'upload', surgeryId: target.surgeryId, groupHint, onProgress: (done, total) => setUploading({ done, total }) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setUploading(null);
    load();
  };

  const selectedApproved = photos.filter((p) => p.status === 'approved' && selected.has(p.id));
  const shareSelected = async (list: CasePhoto[] = selectedApproved) => {
    try {
      await shareDeidentified(list.map((p, i) => {
        const s = surgeryById.get(p.surgery_id!);
        const n = String(caseNos.get(p.surgery_id!) ?? 0).padStart(3, '0');
        return { url: urls[p.presentation_path || p.clean_path!], name: `Case-${n}-${s ? (s.surgery_date || '').substring(0, 4) : ''}-${i + 1}.jpg` };
      }));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    }
  };

  const reviewCase = reviewing ? reviewCases.find((c) => c.surgery.id === reviewing) : null;

  // Big thumbnails: tap to select/deselect (clear tick), magnifier to view full-screen with zoom.
  const thumb = (p: CasePhoto, path: string | null, opts: { selectable: boolean; onOpen?: () => void; caption?: string; onZoom?: () => void; inboxTools?: boolean }) => {
    const sel = selected.has(p.id);
    return (
      <div key={p.id} className={`relative w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden flex-shrink-0 bg-slate-100 transition ${sel ? 'ring-4 ring-sky-500' : ''}`}>
        <button
          type="button"
          onClick={() => (opts.selectable ? toggle(p.id) : opts.onOpen?.())}
          className="absolute inset-0"
          aria-pressed={opts.selectable ? sel : undefined}
          aria-label={opts.selectable ? (sel ? 'Deselect photo' : 'Select photo') : 'Open photo'}
        >
          {path && urls[path] ? <img src={urls[path]} alt="" loading="lazy" className={`w-full h-full object-cover transition ${sel ? 'scale-95 rounded-lg' : ''}`} /> : <Loader2 className="w-4 h-4 m-auto animate-spin text-slate-400" />}
        </button>
        {opts.selectable && (
          <span className={`pointer-events-none absolute top-1.5 right-1.5 w-6 h-6 rounded-full border-2 flex items-center justify-center shadow ${sel ? 'bg-sky-500 border-white' : 'bg-black/25 border-white/90'}`}>
            {sel && <Check className="w-4 h-4 text-white" strokeWidth={3} />}
          </span>
        )}
        {opts.onZoom && (
          <button type="button" onClick={opts.onZoom} className="absolute top-1.5 left-1.5 w-7 h-7 rounded-full bg-black/45 text-white flex items-center justify-center hover:bg-black/65" aria-label="View larger">
            <ZoomIn className="w-4 h-4" />
          </button>
        )}
        {opts.caption && <span className="pointer-events-none absolute bottom-0 inset-x-0 bg-black/60 text-white text-[10px] px-1.5 py-0.5 truncate">{opts.caption}</span>}
        {opts.inboxTools && (
          <div className="absolute bottom-1.5 inset-x-1.5 flex justify-between">
            <button type="button" onClick={() => setMoveMenu({ ids: [p.id] })} className="w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75" aria-label="Move to another group" title="Move to another group">
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>
            <button type="button" onClick={() => removeOne(p)} className="w-7 h-7 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-rose-600" aria-label="Remove photo" title="Remove photo">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    );
  };
  const viewPhotos = (list: CasePhoto[], start: number, pathOf: (p: CasePhoto) => string | null) =>
    setGallery({ images: list.map((p, i) => ({ url: urls[pathOf(p) || ''] || '', caption: stageLabel(p.stage, p.stage_detail) || `Photo ${i + 1}`, fileName: `photo-${i + 1}.jpg` })).filter((x) => x.url), start });

  // ---------- Folder (gallery) view ----------
  const press = useLongPress<() => void>((fn) => fn());
  const setLayoutSaved = (l: 'folders' | 'list') => { setLayout(l); setOpenFolder(null); try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* storage unavailable */ } };
  const groupTitle = (g: (typeof groups)[number], gi: number) => g.key === 'untimed'
    ? 'No capture time'
    : g.start ? `${formatDate(localDate(g.start))} · ${timeOf(g.start)}` : `Group ${gi + 1}`;
  const approvedPath = (p: CasePhoto) => p.presentation_path || p.clean_path;

  const folderTile = (key: string, title: string, sub: string, cover: string[], onOpen: () => void, onMenu: () => void) => {
    const handlers = press(onMenu);
    return (
      <div key={key} className="group relative">
        <button type="button" {...handlers} onClick={(e) => { handlers.onClick(e); if (!e.defaultPrevented) onOpen(); }}
          className="w-full text-left select-none" style={{ WebkitTouchCallout: 'none' }}>
          <div className="aspect-square rounded-2xl overflow-hidden bg-slate-100 grid grid-cols-2 grid-rows-2 gap-0.5 shadow-sm group-hover:shadow-md transition">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`bg-slate-200 overflow-hidden ${cover.length === 1 ? 'col-span-2 row-span-2' : ''} ${cover.length === 1 && i > 0 ? 'hidden' : ''}`}>
                {cover[i] && urls[cover[i]] ? <img src={urls[cover[i]]} alt="" loading="lazy" draggable={false} className="w-full h-full object-cover" /> : null}
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-sm font-semibold text-slate-700 truncate">{title}</p>
          <p className="text-xs text-slate-400 truncate">{sub}</p>
        </button>
        <button type="button" onClick={onMenu} className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/45 text-white flex items-center justify-center opacity-90 hover:bg-black/65" aria-label={`Options for ${title}`}>
          <MoreVertical className="w-4 h-4" />
        </button>
      </div>
    );
  };

  const photoTile = (p: CasePhoto, path: string | null, onOpen: () => void, onMenu: () => void, caption?: string, isSelected = false) => {
    const handlers = press(onMenu);
    return (
      <button key={p.id} type="button" {...handlers} onClick={(e) => { handlers.onClick(e); if (!e.defaultPrevented) onOpen(); }}
        className="relative aspect-square rounded-lg overflow-hidden bg-slate-100 select-none" style={{ WebkitTouchCallout: 'none' }} aria-label="Open photo (long-press for options)">
        {path && urls[path] ? <img src={urls[path]} alt="" loading="lazy" draggable={false} className="w-full h-full object-cover" /> : <Loader2 className="w-4 h-4 m-auto animate-spin text-slate-400" />}
        {caption && <span className="pointer-events-none absolute bottom-0 inset-x-0 bg-black/55 text-white text-[10px] px-1.5 py-0.5 truncate">{caption}</span>}
        {selected.size > 0 && (
          <span className={`pointer-events-none absolute top-1.5 right-1.5 w-6 h-6 rounded-full border-2 flex items-center justify-center ${isSelected ? 'bg-sky-600 border-white text-white' : 'bg-black/25 border-white/90'}`}>
            {isSelected && <Check className="w-4 h-4" />}
          </span>
        )}
        {isSelected && <span className="pointer-events-none absolute inset-0 ring-4 ring-inset ring-sky-500 rounded-lg" />}
      </button>
    );
  };

  const inboxFolderMenu = (g: (typeof groups)[number], gi: number) => setSheet({
    title: groupTitle(g, gi),
    items: [
      { label: 'Assign to patient', icon: UserRoundCog, onClick: () => setPicker({ ids: g.photos.map((p) => p.id), dateHint: g.start ? localDate(g.start) : null }) },
      { label: 'Open', icon: FolderOpen, onClick: () => setOpenFolder(g.key) },
      { label: 'Add photos', icon: ImagePlus, onClick: () => openAdd({ groupKey: g.key }) },
      { label: 'Select photos', icon: CheckSquare, onClick: () => { setOpenFolder(g.key); setSelected(new Set()); } },
      { label: 'Delete folder', icon: Trash2, onClick: () => discardList(g.photos), danger: true },
    ],
  });
  const approvedActions = (list: CasePhoto[]): GalleryAction[] => [
    { label: 'Label', icon: Tag, onClick: (i) => { setGallery(null); setLabelling([list[i]]); } },
    { label: 'Edit', icon: Pencil, onClick: (i) => { setGallery(null); setEditing(list[i]); } },
  ];
  const caseImages = (surgery: CaseSurgery, ordered: CasePhoto[]): GalleryImage[] => ordered.map((p, i) => ({
    url: urls[approvedPath(p) || ''] || '', caption: stageLabel(p.stage, p.stage_detail) || `Photo ${i + 1}`, fileName: `${caseName(surgery)} - ${i + 1}.jpg`,
  }));
  const archivePhotoMenu = (p: CasePhoto) => setSheet({
    title: stageLabel(p.stage, p.stage_detail) || 'Photo',
    items: [
      { label: 'Label', icon: Tag, onClick: () => setLabelling([p]) },
      { label: 'Edit', icon: Pencil, onClick: () => setEditing(p) },
      { label: 'Share de-identified', icon: Share2, onClick: () => shareSelected([p]) },
    ],
  });

  const renderInboxFolders = () => {
    const open = openFolder ? groups.find((g) => g.key === openFolder) : null;
    if (open) {
      const gi = groups.indexOf(open);
      return (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button onClick={() => setOpenFolder(null)} className="p-2 -ml-2 rounded-lg hover:bg-slate-100" aria-label="Back to folders"><ArrowLeft className="w-5 h-5 text-slate-600" /></button>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-800 truncate">{groupTitle(open, gi)}</p>
              <p className="text-xs text-slate-400">{open.photos.length} photo{open.photos.length === 1 ? '' : 's'} · {selected.size ? 'tap to select more' : 'long-press to select'}</p>
            </div>
            {selected.size ? (
              <button onClick={() => setSelected(new Set())} className="btn-secondary py-1.5 text-xs">Done</button>
            ) : (
              <>
                <button onClick={() => setSelected(new Set(open.photos.map((p) => p.id)))} className="btn-secondary py-1.5 text-xs"><CheckSquare className="w-3.5 h-3.5" /> Select</button>
                <button onClick={() => setPicker({ ids: open.photos.map((p) => p.id), dateHint: open.start ? localDate(open.start) : null })} className="btn-primary py-1.5 text-xs">Assign</button>
              </>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1.5">
            {open.photos.map((p, i) => photoTile(p, p.original_path,
              () => (selected.size ? toggle(p.id) : viewPhotos(open.photos, i, (x) => x.original_path)),
              () => toggle(p.id), undefined, selected.has(p.id)))}
            <button type="button" onClick={() => openAdd({ groupKey: open.key })} className="aspect-square rounded-lg border-2 border-dashed border-slate-300 text-slate-500 hover:border-sky-400 hover:text-sky-600 flex flex-col items-center justify-center gap-1 text-xs font-semibold">
              <ImagePlus className="w-5 h-5" /> Add
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <p className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" /> New folder when photos are more than
          <select value={gap} onChange={(e) => { const v = Number(e.target.value); setGap(v); try { localStorage.setItem(GAP_KEY, String(v)); } catch { /* storage unavailable */ } }} className="form-input w-auto py-1 text-xs">
            {GAPS.map((g) => <option key={g} value={g}>{g} min</option>)}
          </select>
          apart. Tap to open · long-press to assign to a patient.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {groups.map((g, gi) => folderTile(g.key, groupTitle(g, gi), `${g.photos.length} photo${g.photos.length === 1 ? '' : 's'}`,
            g.photos.slice(0, 4).map((p) => p.original_path || ''), () => setOpenFolder(g.key), () => inboxFolderMenu(g, gi)))}
        </div>
      </div>
    );
  };

  const renderArchiveFolders = () => {
    const sortedPhotos = (list: CasePhoto[]) => [...list].sort((a, b) => (a.taken_at || a.created_at).localeCompare(b.taken_at || b.created_at));
    const open = openFolder ? archiveCases.find((c) => `case:${c.surgery.id}` === openFolder) : null;
    if (open) {
      const ordered = sortedPhotos(open.photos);
      const images = caseImages(open.surgery, ordered);
      return (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <button onClick={() => setOpenFolder(null)} className="p-2 -ml-2 rounded-lg hover:bg-slate-100" aria-label="Back to folders"><ArrowLeft className="w-5 h-5 text-slate-600" /></button>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-800 truncate">{caseName(open.surgery)}</p>
              <p className="text-xs text-slate-500 truncate">{patientLine(open.surgery)}</p>
              <p className="text-xs text-slate-400 truncate">{caseLine(open.surgery)}</p>
            </div>
            <button onClick={() => openAdd({ surgeryId: open.surgery.id })} disabled={!!uploading} className="btn-secondary py-1.5 text-xs"><ImagePlus className="w-4 h-4" /> Add</button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1.5">
            {ordered.map((p, i) => photoTile(p, approvedPath(p), () => setGallery({ images, start: i, actions: approvedActions(ordered) }), () => archivePhotoMenu(p), stageLabel(p.stage, p.stage_detail) || undefined))}
          </div>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        {archiveCases.map(({ surgery, photos: list }) => {
          const ordered = sortedPhotos(list);
          return folderTile(`case:${surgery.id}`, caseName(surgery), `${surgery.patient?.patient_name || ''} · ${list.length} photo${list.length === 1 ? '' : 's'}`,
            ordered.slice(0, 4).map((p) => approvedPath(p) || ''), () => setOpenFolder(`case:${surgery.id}`),
            () => setSheet({ title: caseName(surgery), items: [
              { label: 'Open', icon: FolderOpen, onClick: () => setOpenFolder(`case:${surgery.id}`) },
              { label: 'View full screen', icon: ZoomIn, onClick: () => setGallery({ images: caseImages(surgery, ordered), start: 0, actions: approvedActions(ordered) }) },
              { label: 'Add photos', icon: ImagePlus, onClick: () => openAdd({ surgeryId: surgery.id }) },
            ] }));
        })}
      </div>
    );
  };

  const tabBtn = (t: Tab, label: string, count: number, Icon: typeof Inbox) => (
    <button onClick={() => { setTab(t); setSelected(new Set()); setOpenFolder(null); }} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold transition ${tab === t ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
      <Icon className="w-4 h-4" /> {label}{count ? <span className="text-xs rounded-full bg-sky-100 text-sky-700 px-1.5">{count}</span> : null}
    </button>
  );

  return (
    <div className="space-y-5 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Case Photos</h1>
          <p className="page-subtitle">Capture, de-identify and file clinical photos by case. Nothing is archived until you approve it.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => cameraInput.current?.click()} disabled={!!uploading} className="btn-primary"><Camera className="w-4 h-4" /> Camera</button>
          <button onClick={() => setShowCloud(true)} className="btn-secondary" title="Copy approved photos to your own Google Drive, OneDrive, Dropbox, S3 or NAS">
            {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Cloud className="w-4 h-4" />} Cloud storage{cloudKinds.length ? ` (${cloudKinds.length})` : ''}
          </button>
          <button onClick={() => setAssistantPicker(true)} className="btn-secondary" title="Hand the phone to an assistant: camera only, no patient records">
            <UserRoundCog className="w-4 h-4" /> Assistant mode
          </button>
          <button onClick={() => uploadInput.current?.click()} disabled={!!uploading} className="btn-secondary"><ImagePlus className="w-4 h-4" /> Add from gallery / WhatsApp</button>
          {native && (
            <button onClick={() => importFolder(true)} disabled={!!uploading} className="btn-secondary" title={`Import photos you moved into the “${GALLERY_FOLDER}” folder`}>
              <FolderOpen className="w-4 h-4" /> Import folder
            </button>
          )}
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => onFiles(e.target.files, 'camera')} />
          <input ref={uploadInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files, 'upload')} />
          <input ref={addInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => onAddFiles(e.target.files)} />
        </div>
      </div>

      {queued > 0 && !uploading && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center gap-2">
          <span className="flex-1">{queued} photo{queued === 1 ? ' is' : 's are'} saved on this device, waiting to upload. {typeof navigator !== 'undefined' && !navigator.onLine ? 'They will upload when you are back online.' : ''}</span>
          <button onClick={() => user && flushQueue(user.id).then((r) => { reportQueue(r); load(); })} className="btn-secondary py-1.5">Upload now</button>
        </div>
      )}
      {uploading && (
        <div className="card p-3 flex items-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" /> Saving photos privately… {uploading.done}/{uploading.total}
        </div>
      )}
      {notice && <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800 flex items-start gap-2"><span className="flex-1">{notice}</span><button onClick={() => setNotice(null)} aria-label="Dismiss"><X className="w-4 h-4" /></button></div>}
      {native && leftoverOriginals > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 flex flex-wrap items-center gap-2">
          <span className="flex-1">{leftoverOriginals} approved photo{leftoverOriginals === 1 ? ' is' : 's are'} still in your phone gallery.</span>
          <button onClick={deleteOriginals} className="btn-secondary py-1.5"><Trash2 className="w-4 h-4" /> Delete gallery originals</button>
        </div>
      )}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 flex items-start gap-2"><span className="flex-1">{error}</span><button onClick={() => setError(null)} aria-label="Dismiss"><X className="w-4 h-4" /></button></div>}

      <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 gap-1">
        {tabBtn('inbox', 'Inbox', inbox.length, Inbox)}
        {tabBtn('review', 'Pending review', reviewCases.length, ShieldCheck)}
        {tabBtn('archive', 'Archive', 0, FolderOpen)}
      </div>
      {tab !== 'review' && (
        <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1 ml-2 align-top">
          <button onClick={() => setLayoutSaved('folders')} className={`p-2 rounded-lg ${layout === 'folders' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500'}`} aria-label="Folder view" aria-pressed={layout === 'folders'}><LayoutGrid className="w-4 h-4" /></button>
          <button onClick={() => setLayoutSaved('list')} className={`p-2 rounded-lg ${layout === 'list' ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500'}`} aria-label="List view" aria-pressed={layout === 'list'}><List className="w-4 h-4" /></button>
        </div>
      )}

      {tab !== 'review' && photos.length > 1 && (
        <div className="flex justify-end -mb-2">
          <button onClick={removeDuplicates} disabled={!!dupBusy} className="text-xs font-semibold text-slate-500 hover:text-sky-700 inline-flex items-center gap-1">
            {dupBusy ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> {dupBusy}</> : <><Copy className="w-3.5 h-3.5" /> Remove duplicate photos</>}
          </button>
        </div>
      )}
      {loading ? (
        <div className="card p-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>
      ) : tab === 'inbox' ? (
        <div className="space-y-3">
          {inbox.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">
              No new photos. Use <strong>Camera</strong> in theatre — photos taken here stay private and never go to your phone gallery.
            </div>
          ) : layout === 'folders' ? renderInboxFolders() : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Clock className="w-3.5 h-3.5" /> New case when photos are more than
                <select value={gap} onChange={(e) => { const v = Number(e.target.value); setGap(v); try { localStorage.setItem(GAP_KEY, String(v)); } catch { /* storage unavailable */ } }} className="form-input w-auto py-1 text-xs">
                  {GAPS.map((g) => <option key={g} value={g}>{g} min</option>)}
                </select>
                apart. Tap photos to select them.
              </div>
              {groups.map((g, gi) => {
                const inThis = g.photos.filter((p) => selected.has(p.id)).length;
                const allSel = inThis === g.photos.length;
                // Offer "Move here" when some selected photos are in other groups.
                const movable = selected.size - inThis;
                return (
                  <div key={g.key} className={`card p-4 transition ${movable > 0 && g.key !== 'untimed' ? 'ring-2 ring-sky-200' : ''}`}>
                    <div className="flex flex-wrap items-center gap-2 mb-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-700 text-sm">
                          {g.key === 'untimed' ? 'No capture time (WhatsApp / forwarded)' : g.start
                            ? `Group ${gi + 1} · ${formatDate(localDate(g.start))} · ${timeOf(g.start)}${g.end && g.end.getTime() !== g.start.getTime() ? `–${timeOf(g.end)}` : ''}`
                            : `Group ${gi + 1}`}
                        </p>
                        <span className="text-xs text-slate-400">{g.photos.length} photo{g.photos.length === 1 ? '' : 's'}{g.manual ? ' · arranged by you' : ''}{inThis ? ` · ${inThis} selected` : ''}</span>
                      </div>
                      <div className="ml-auto flex flex-wrap gap-2">
                        <button
                          onClick={() => setSelected((s) => { const n = new Set(s); g.photos.forEach((p) => (allSel ? n.delete(p.id) : n.add(p.id))); return n; })}
                          className="btn-secondary py-1.5 text-xs"
                        >
                          {allSel ? 'Select none' : 'Select all'}
                        </button>
                        {movable > 0 && g.key !== 'untimed' ? (
                          <button onClick={() => moveTo(g.key)} className="btn-primary py-1.5 text-xs"><MoveDown className="w-4 h-4" /> Move {movable} here</button>
                        ) : (
                          <button
                            onClick={() => setPicker({ ids: g.photos.map((p) => p.id), dateHint: g.start ? localDate(g.start) : null })}
                            className="btn-primary py-1.5 text-xs"
                          >
                            Assign to case
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {g.photos.map((p, i) => thumb(p, p.original_path, { selectable: true, inboxTools: true, onZoom: () => viewPhotos(g.photos, i, (x) => x.original_path) }))}
                      <button type="button" onClick={() => openAdd({ groupKey: g.key })} className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl border-2 border-dashed border-slate-300 text-slate-500 hover:border-sky-400 hover:text-sky-600 flex flex-col items-center justify-center gap-1 text-xs font-semibold" aria-label="Add photos to this group">
                        <ImagePlus className="w-5 h-5" /> Add photos
                      </button>
                    </div>
                  </div>
                );
              })}
              {selected.size > 0 && (
                <button onClick={() => moveTo('new')} className="w-full rounded-xl border-2 border-dashed border-sky-300 text-sky-700 font-semibold text-sm py-4 hover:bg-sky-50">
                  + Move {selected.size} selected photo{selected.size === 1 ? '' : 's'} into a new group
                </button>
              )}
            </>
          )}
        </div>
      ) : tab === 'review' ? (
        <div className="space-y-3">
          {reviewCases.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">No cases waiting for review.</div>
          ) : reviewCases.map(({ surgery, photos: list }) => (
            <div key={surgery.id} className="card p-4">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-700 text-sm truncate">{caseName(surgery)}</p>
                  <p className="text-xs text-slate-600 truncate">{patientLine(surgery)}</p>
                  <p className="text-xs text-slate-400 truncate">{list.length} photo{list.length === 1 ? '' : 's'} · viewed {list.filter((p) => p.edits?.viewed).length}/{list.length}</p>
                </div>
                <button onClick={() => openAdd({ surgeryId: surgery.id })} disabled={!!uploading} className="ml-auto btn-secondary py-1.5" title="Add more photos to this case"><ImagePlus className="w-4 h-4" /> Add photos</button>
                <button onClick={() => run(updatePhotos(list.map((p) => p.id), { surgery_id: null }))} className="btn-secondary py-1.5" title="Send back to Inbox"><Undo2 className="w-4 h-4" /> Unassign</button>
                <button onClick={() => setReviewing(surgery.id)} className="btn-primary py-1.5"><ShieldCheck className="w-4 h-4" /> Review</button>
              </div>
              <div className="flex flex-wrap gap-2">{list.map((p) => thumb(p, p.original_path, { selectable: false, onOpen: () => setReviewing(surgery.id), caption: stageLabel(p.stage, p.stage_detail) }))}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="card p-3 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Patient, diagnosis, procedure or case number…" className="form-input pl-9" />
            </div>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="form-input w-auto" aria-label="From date" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="form-input w-auto" aria-label="To date" />
          </div>
          {archiveCases.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">{photos.some((p) => p.status === 'approved') ? 'No cases match.' : 'Approved cases appear here.'}</div>
          ) : layout === 'folders' ? renderArchiveFolders() : archiveCases.map(({ surgery, photos: list }) => {
            const ordered = [...list].sort((a, b) => (a.taken_at || a.created_at).localeCompare(b.taken_at || b.created_at));
            const images: GalleryImage[] = ordered.map((p, i) => ({
              url: urls[p.presentation_path || p.clean_path!], caption: stageLabel(p.stage, p.stage_detail) || `Photo ${i + 1}`, fileName: `${caseName(surgery)} - ${i + 1}.jpg`,
            }));
            const allSel = ordered.every((p) => selected.has(p.id));
            return (
              <div key={surgery.id} className="card p-4">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <FolderOpen className="w-4 h-4 text-amber-500" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-700 text-sm truncate">{caseName(surgery)}</p>
                    <p className="text-xs text-slate-600 truncate">{patientLine(surgery)}</p>
                    <p className="text-xs text-slate-400 truncate">{caseLine(surgery)}</p>
                  </div>
                  {cloudKinds.length > 0 && (() => {
                    const st = caseCloudStatus(ordered, cloudKinds);
                    return (
                      <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 inline-flex items-center gap-1 ${st.saved === st.total ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`} title="Copies in your own cloud storage">
                        <Cloud className="w-3 h-3" /> Saved to {st.saved} of {st.total}
                      </span>
                    );
                  })()}
                  <button
                    onClick={() => setSelected((s) => { const n = new Set(s); ordered.forEach((p) => (allSel ? n.delete(p.id) : n.add(p.id))); return n; })}
                    className="ml-auto text-xs font-semibold text-sky-600"
                  >
                    {allSel ? 'Clear' : 'Select all'}
                  </button>
                  <button onClick={() => setGallery({ images, start: 0 })} className="text-xs font-semibold text-slate-500 hover:text-slate-700">View</button>
                  <button onClick={() => openAdd({ surgeryId: surgery.id })} disabled={!!uploading} className="text-xs font-semibold text-sky-600 inline-flex items-center gap-1" title="New photos go to Pending review first"><ImagePlus className="w-3.5 h-3.5" /> Add photos</button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ordered.map((p, i) => thumb(p, p.presentation_path || p.clean_path, { selectable: true, caption: stageLabel(p.stage, p.stage_detail), onZoom: () => setGallery({ images, start: i }) }))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selection action bar */}
      {selected.size > 0 && (
        <div className="fixed bottom-20 lg:bottom-4 inset-x-4 lg:left-auto lg:right-36 lg:w-auto z-40 flex justify-center">
          <div className="card px-3 py-2 flex flex-wrap items-center gap-2 shadow-xl">
            <span className="text-sm font-semibold text-slate-700 px-1">{selected.size} selected</span>
            {tab === 'inbox' ? (
              <>
                <button onClick={() => setPicker({ ids: [...selected], dateHint: null })} className="btn-primary py-1.5">Assign to case</button>
                <button onClick={() => setMoveMenu({ ids: [...selected] })} className="btn-secondary py-1.5"><ArrowLeftRight className="w-4 h-4" /> Move to group</button>
                <button onClick={() => moveTo('new')} className="btn-secondary py-1.5">New group</button>
                <button onClick={discard} className="btn-secondary py-1.5 text-rose-600"><Trash2 className="w-4 h-4" /> Delete</button>
              </>
            ) : (
              <>
                {selectedApproved.length === 1 && (
                  <button onClick={() => setEditing(selectedApproved[0])} className="btn-secondary py-1.5"><Pencil className="w-4 h-4" /> Edit</button>
                )}
                <button onClick={() => setLabelling(selectedApproved)} disabled={!selectedApproved.length} className="btn-secondary py-1.5"><Tag className="w-4 h-4" /> Label</button>
                <button onClick={() => shareSelected()} disabled={!selectedApproved.length} className="btn-primary py-1.5"><Share2 className="w-4 h-4" /> Share de-identified</button>
              </>
            )}
            <button onClick={() => setSelected(new Set())} className="p-1.5 text-slate-400 hover:text-slate-600" aria-label="Clear selection"><X className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {picker && <CasePicker surgeries={surgeries} caseName={caseName} dateHint={picker.dateHint} onPick={assign} onClose={() => setPicker(null)} suggestions={suggestions} suggesting={suggesting} />}
      {assistantPicker && (
        <CasePicker
          title="Assistant mode — which case?"
          surgeries={surgeries}
          caseName={caseName}
          dateHint={localDate(new Date())}
          onPick={(id) => beginAssistant(surgeryById.get(id) || null)}
          onNone={() => beginAssistant(null)}
          onClose={() => setAssistantPicker(false)}
        />
      )}
      {reviewCase && (
        <PhotoReviewer
          surgery={reviewCase.surgery}
          caseName={caseName(reviewCase.surgery)}
          photos={[...reviewCase.photos].sort((a, b) => (a.taken_at || a.created_at).localeCompare(b.taken_at || b.created_at))}
          urls={urls}
          onClose={() => { setReviewing(null); if (justApproved.current) { justApproved.current = false; deleteOriginals(); } }}
          onApproved={() => { justApproved.current = true; load().then(() => backup(false)); }}
          onCaseUpdated={load}
        />
      )}
      {labelling && <LabelEditor photos={labelling} urls={urls} onClose={() => setLabelling(null)} onSaved={() => { setSelected(new Set()); load().then(() => backup(false)); }} />}
      {showCloud && user && (
        <CloudStorage userId={user.id} onClose={() => setShowCloud(false)} onSyncNow={() => backup(true)} syncing={syncing} />
      )}
      {editing && editing.clean_path && urls[editing.clean_path] && (
        <PhotoStudio photo={editing} cleanUrl={urls[editing.clean_path]} onClose={() => setEditing(null)} onSaved={() => { setSelected(new Set()); load().then(() => backup(false)); }} />
      )}
      {gallery && <ImageGallery images={gallery.images} startIndex={gallery.start} actions={gallery.actions} onClose={() => setGallery(null)} />}
      {sheet && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setSheet(null)}>
          <div className="bg-white rounded-t-3xl sm:rounded-2xl p-3 w-full sm:max-w-sm shadow-2xl" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }} onClick={(e) => e.stopPropagation()}>
            <p className="px-3 pt-1 pb-2 text-sm font-semibold text-slate-800 truncate">{sheet.title}</p>
            {sheet.items.map((it) => (
              <button key={it.label} onClick={() => { setSheet(null); it.onClick(); }} className={`w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium hover:bg-slate-50 ${it.danger ? 'text-rose-600' : 'text-slate-700'}`}>
                <it.icon className="w-5 h-5" /> {it.label}
              </button>
            ))}
          </div>
        </div>
      )}
      {moveMenu && (
        <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={() => setMoveMenu(null)}>
          <div className="bg-white rounded-t-3xl sm:rounded-2xl p-5 w-full sm:max-w-sm shadow-2xl max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-semibold text-slate-800">Move {moveMenu.ids.length === 1 ? 'photo' : `${moveMenu.ids.length} photos`} to…</h2>
              <button onClick={() => setMoveMenu(null)} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-1.5">
              {groups.map((g, gi) => {
                const here = g.photos.every((p) => moveMenu.ids.includes(p.id));
                if (here || g.key === 'untimed') return null;
                return (
                  <button key={g.key} onClick={() => { moveIds(moveMenu.ids, g.key); setMoveMenu(null); }} className="w-full text-left rounded-xl border border-slate-200 px-3 py-2.5 hover:bg-sky-50 hover:border-sky-300">
                    <span className="block text-sm font-semibold text-slate-700">Group {gi + 1}{g.start ? ` · ${formatDate(localDate(g.start))} ${timeOf(g.start)}` : ''}</span>
                    <span className="text-xs text-slate-400">{g.photos.length} photo{g.photos.length === 1 ? '' : 's'}</span>
                  </button>
                );
              })}
              <button onClick={() => { moveIds(moveMenu.ids, 'new'); setMoveMenu(null); }} className="w-full rounded-xl border-2 border-dashed border-sky-300 text-sky-700 font-semibold text-sm py-2.5 hover:bg-sky-50">+ New group</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CasePicker({ surgeries, caseName, dateHint, onPick, onClose, title = 'Choose case', suggestions, suggesting, onNone }: {
  surgeries: CaseSurgery[];
  caseName: (s: CaseSurgery) => string;
  dateHint: string | null;
  onPick: (surgeryId: string) => void;
  onClose: () => void;
  title?: string;
  /** Cases matched from text read off the photos (Android app). */
  suggestions?: { surgery: CaseSurgery; reason: string }[];
  suggesting?: boolean;
  /** Offer "No case yet" (Assistant mode). */
  onNone?: () => void;
}) {
  const [q, setQ] = useState('');
  const day = (s: CaseSurgery) => (s.surgery_date || '').substring(0, 10);
  const onDay = dateHint ? surgeries.filter((s) => day(s) === dateHint) : [];
  const query = q.trim().toLowerCase();
  const others = surgeries
    .filter((s) => !onDay.includes(s))
    .filter((s) => !query || [s.patient?.patient_name, s.patient?.unique_id, s.procedure_name, s.patient?.diagnosis, caseName(s)].some((v) => (v || '').toLowerCase().includes(query)))
    .slice(0, 40);
  const row = (s: CaseSurgery) => (
    <button key={s.id} onClick={() => onPick(s.id)} className="w-full text-left rounded-lg px-3 py-2.5 hover:bg-sky-50 border border-transparent hover:border-sky-200">
      <p className="text-sm font-medium text-slate-800">{s.patient?.patient_name || 'Unknown patient'} — {s.procedure_name || 'Procedure'}</p>
      <p className="text-xs text-slate-400">{caseName(s)}</p>
    </button>
  );
  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-[70] sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl p-5 max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient, procedure, case number…" className="form-input mb-3" />
        <div className="overflow-y-auto space-y-3 min-h-0">
          {onNone && !query && (
            <button onClick={onNone} className="w-full text-left rounded-lg px-3 py-2.5 border border-dashed border-slate-300 hover:bg-slate-50">
              <p className="text-sm font-medium text-slate-700">No case yet</p>
              <p className="text-xs text-slate-400">Photos go to the Inbox; you assign them later.</p>
            </button>
          )}
          {(suggesting || (suggestions && suggestions.length > 0)) && !query && (
            <div className="rounded-xl bg-sky-50 border border-sky-200 p-1.5">
              <p className="text-[11px] font-semibold uppercase text-sky-700 px-1.5 py-1">Suggested from the photos</p>
              {suggesting ? (
                <p className="text-xs text-sky-700 px-1.5 pb-1.5 inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the operative note on this phone…</p>
              ) : suggestions!.map(({ surgery: s, reason }) => (
                <div key={s.id}>
                  {row(s)}
                  <p className="text-[11px] text-sky-700 px-3 -mt-1.5 pb-1.5">{reason}</p>
                </div>
              ))}
            </div>
          )}
          {onDay.length > 0 && !query && (
            <div>
              <p className="text-[11px] font-semibold uppercase text-slate-400 mb-1">OT list · {formatDate(dateHint)}</p>
              {onDay.map(row)}
            </div>
          )}
          <div>
            <p className="text-[11px] font-semibold uppercase text-slate-400 mb-1">{query ? 'Matches' : 'Recent cases'}</p>
            {others.length ? others.map(row) : <p className="text-sm text-slate-400 px-3 py-2">No matching surgery.</p>}
          </div>
        </div>
        <p className="text-xs text-slate-400 mt-3">Case not listed? Add the surgery to the patient under Surgical Cases first, then assign these photos.</p>
      </div>
    </div>
  );
}
