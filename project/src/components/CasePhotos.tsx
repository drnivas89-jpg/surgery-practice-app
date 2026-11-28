import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckSquare, Clock, FolderOpen, ImagePlus, Inbox, Loader2, Search, Share2, ShieldCheck, Tag, Pencil, Trash2, Undo2, UserRoundCog, X } from 'lucide-react';
import { startAssistantMode } from '@/lib/assistantMode';
import { drawRotated, loadBitmap } from '@/lib/photoRender';
import { useAuth } from '@/lib/auth';
import {
  addPhotos, CasePhoto, CaseSurgery, clearDeviceUris, discardPhotos, flushQueue, listQueued, loadCasePhotos, QUEUE_EVENT, shareDeidentified, signedUrls, updatePhotos,
} from '@/lib/casePhotos';
import { ClinicalPhotos, GALLERY_FOLDER, isNativeApp, nativeFile, scheduleReviewReminder, SHARED_EVENT } from '@/lib/native';
import { caseFolderName, caseNumbers, groupPhotos, stageLabel, suggestCases } from '@/lib/casePhotoModel';
import { formatDate } from '@/lib/helpers';
import PhotoReviewer from './PhotoReviewer';
import LabelEditor from './LabelEditor';
import PhotoStudio from './PhotoStudio';
import ImageGallery, { GalleryImage } from './ImageGallery';

type Tab = 'inbox' | 'review' | 'archive';
const GAP_KEY = 'casePhotoGap';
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
  const reportQueue = (r: { waiting: number; error: string | null }) => {
    if (r.waiting > 0 && r.error && r.error !== 'offline' && !/fetch|network/i.test(r.error)) setError(r.error);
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
  const [gallery, setGallery] = useState<{ images: GalleryImage[]; start: number } | null>(null);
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
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setUploading(null);
    return files.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const importFolder = useCallback(async (manual: boolean) => {
    if (!native || importing.current) return;
    importing.current = true;
    try {
      const { items } = await ClinicalPhotos.listFolder({ folder: GALLERY_FOLDER });
      const { photos: current } = await loadCasePhotos();
      const known = new Set(current.map((p) => p.device_uri).filter(Boolean));
      const fresh = items.filter((it) => !known.has(it.uri));
      if (fresh.length) {
        const n = await importNative(fresh, true);
        setNotice(`Imported ${n} photo${n === 1 ? '' : 's'} from â€œ${GALLERY_FOLDER}â€. Gallery photos may already be backed up to Google Photos â€” the in-app Camera avoids that.`);
        setTab('inbox');
        await load();
      } else if (manual) {
        setNotice(`No new photos in the â€œ${GALLERY_FOLDER}â€ folder.`);
      }
    } catch (e) {
      if (manual) setError((e as Error).message?.includes('not allowed') ? 'Allow photo access in Android settings to import the gallery folder.' : (e as Error).message);
    } finally {
      importing.current = false;
    }
  }, [native, importNative, load]);

  const importShared = useCallback(async () => {
    if (!native) return;
    const { items } = await ClinicalPhotos.getSharedImages();
    if (!items.length) return;
    await ClinicalPhotos.clearShared().catch(() => {});
    // Shared copies are temporary files, not gallery items: nothing to delete later.
    const n = await importNative(items, false);
    setNotice(`Added ${n} shared photo${n === 1 ? '' : 's'}. WhatsApp removes the capture time, so choose the case for them below.`);
    setTab('inbox');
    await load();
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
        setNotice(`Deleted ${done.length} original${done.length === 1 ? '' : 's'} from the gallery â€” the de-identified copies are safely saved.`);
      }
    } catch (e) {
      setError((e as Error).message);
    }
    load();
  }, [native, load]);

  const caseNos = useMemo(() => caseNumbers(surgeries), [surgeries]);
  const surgeryById = useMemo(() => new Map(surgeries.map((s) => [s.id, s])), [surgeries]);
  const caseName = (s: CaseSurgery) => caseFolderName(s, caseNos.get(s.id));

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
    // Label carries no patient identity â€” the assistant only sees the case number and procedure.
    startAssistantMode({ surgeryId: s?.id || null, label: s ? caseName(s) : 'New photos (case to be chosen by the surgeon)' });
  };

  const assign = (surgeryId: string) => {
    if (!picker) return;
    const ids = picker.ids;
    setPicker(null);
    run(updatePhotos(ids, { surgery_id: surgeryId, group_hint: '' })).then(() => setTab('review'));
  };
  const moveTo = (targetKey: string) => {
    const target = groups.find((g) => g.key === targetKey);
    const hint = targetKey.startsWith('m:') ? targetKey : `m:${crypto.randomUUID()}`;
    const ids = [...selected, ...(target && targetKey !== 'new' ? target.photos.map((p) => p.id) : [])];
    run(updatePhotos([...new Set(ids)], { group_hint: hint }));
  };
  const discard = () => {
    const list = inbox.filter((p) => selected.has(p.id));
    if (list.length && confirm(`Delete ${list.length} photo(s) permanently?`)) run(discardPhotos(list));
  };

  const selectedApproved = photos.filter((p) => p.status === 'approved' && selected.has(p.id));
  const shareSelected = async () => {
    try {
      await shareDeidentified(selectedApproved.map((p, i) => {
        const s = surgeryById.get(p.surgery_id!);
        const n = String(caseNos.get(p.surgery_id!) ?? 0).padStart(3, '0');
        return { url: urls[p.presentation_path || p.clean_path!], name: `Case-${n}-${s ? (s.surgery_date || '').substring(0, 4) : ''}-${i + 1}.jpg` };
      }));
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    }
  };

  const reviewCase = reviewing ? reviewCases.find((c) => c.surgery.id === reviewing) : null;

  const thumb = (p: CasePhoto, path: string | null, opts: { selectable: boolean; onOpen?: () => void; caption?: string }) => (
    <button
      key={p.id}
      type="button"
      onClick={() => (opts.selectable ? toggle(p.id) : opts.onOpen?.())}
      className={`relative w-20 h-20 rounded-lg overflow-hidden flex-shrink-0 bg-slate-100 ${selected.has(p.id) ? 'ring-[3px] ring-sky-500' : ''}`}
      aria-pressed={opts.selectable ? selected.has(p.id) : undefined}
    >
      {path && urls[path] ? <img src={urls[path]} alt="" loading="lazy" className="w-full h-full object-cover" /> : <Loader2 className="w-4 h-4 m-auto animate-spin text-slate-400" />}
      {opts.caption && <span className="absolute bottom-0 inset-x-0 bg-black/60 text-white text-[9px] px-1 py-0.5 truncate">{opts.caption}</span>}
      {selected.has(p.id) && <CheckSquare className="absolute top-1 right-1 w-4 h-4 text-white drop-shadow" />}
    </button>
  );

  const tabBtn = (t: Tab, label: string, count: number, Icon: typeof Inbox) => (
    <button onClick={() => { setTab(t); setSelected(new Set()); }} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-semibold transition ${tab === t ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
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
          <button onClick={() => setAssistantPicker(true)} className="btn-secondary" title="Hand the phone to an assistant: camera only, no patient records">
            <UserRoundCog className="w-4 h-4" /> Assistant mode
          </button>
          <button onClick={() => uploadInput.current?.click()} disabled={!!uploading} className="btn-secondary"><ImagePlus className="w-4 h-4" /> Add from gallery / WhatsApp</button>
          {native && (
            <button onClick={() => importFolder(true)} disabled={!!uploading} className="btn-secondary" title={`Import photos you moved into the â€œ${GALLERY_FOLDER}â€ folder`}>
              <FolderOpen className="w-4 h-4" /> Import folder
            </button>
          )}
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => onFiles(e.target.files, 'camera')} />
          <input ref={uploadInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => onFiles(e.target.files, 'upload')} />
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
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" /> Saving photos privatelyâ€¦ {uploading.done}/{uploading.total}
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

      {loading ? (
        <div className="card p-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-slate-400" /></div>
      ) : tab === 'inbox' ? (
        <div className="space-y-3">
          {inbox.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">
              No new photos. Use <strong>Camera</strong> in theatre â€” photos taken here stay private and never go to your phone gallery.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <Clock className="w-3.5 h-3.5" /> New case when photos are more than
                <select value={gap} onChange={(e) => { const v = Number(e.target.value); setGap(v); try { localStorage.setItem(GAP_KEY, String(v)); } catch { /* storage unavailable */ } }} className="form-input w-auto py-1 text-xs">
                  {GAPS.map((g) => <option key={g} value={g}>{g} min</option>)}
                </select>
                apart. Tap photos to select them.
              </div>
              {groups.map((g, gi) => (
                <div key={g.key} className="card p-4">
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <p className="font-semibold text-slate-700 text-sm">
                      {g.key === 'untimed' ? 'No capture time (WhatsApp / forwarded)' : g.start
                        ? `Group ${gi + 1} Â· ${formatDate(localDate(g.start))} Â· ${timeOf(g.start)}${g.end && g.end.getTime() !== g.start.getTime() ? `â€“${timeOf(g.end)}` : ''}`
                        : `Group ${gi + 1}`}
                    </p>
                    <span className="text-xs text-slate-400">{g.photos.length} photo{g.photos.length === 1 ? '' : 's'}{g.manual ? ' Â· arranged by you' : ''}</span>
                    <button
                      onClick={() => setPicker({ ids: g.photos.map((p) => p.id), dateHint: g.start ? localDate(g.start) : null })}
                      className="ml-auto btn-primary py-1.5"
                    >
                      Assign to case
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">{g.photos.map((p) => thumb(p, p.original_path, { selectable: true }))}</div>
                </div>
              ))}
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
                  <p className="text-xs text-slate-500 truncate">{surgery.patient?.patient_name || 'â€”'} Â· {list.length} photo{list.length === 1 ? '' : 's'} Â· viewed {list.filter((p) => p.edits?.viewed).length}/{list.length}</p>
                </div>
                <button onClick={() => run(updatePhotos(list.map((p) => p.id), { surgery_id: null }))} className="ml-auto btn-secondary py-1.5" title="Send back to Inbox"><Undo2 className="w-4 h-4" /> Unassign</button>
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
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Patient, diagnosis, procedure or case numberâ€¦" className="form-input pl-9" />
            </div>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="form-input w-auto" aria-label="From date" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="form-input w-auto" aria-label="To date" />
          </div>
          {archiveCases.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">{photos.some((p) => p.status === 'approved') ? 'No cases match.' : 'Approved cases appear here.'}</div>
          ) : archiveCases.map(({ surgery, photos: list }) => {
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
                    <p className="text-xs text-slate-500 truncate">{surgery.patient?.patient_name || 'â€”'}{surgery.patient?.diagnosis ? ` Â· ${surgery.patient.diagnosis}` : ''}</p>
                  </div>
                  <button
                    onClick={() => setSelected((s) => { const n = new Set(s); ordered.forEach((p) => (allSel ? n.delete(p.id) : n.add(p.id))); return n; })}
                    className="ml-auto text-xs font-semibold text-sky-600"
                  >
                    {allSel ? 'Clear' : 'Select all'}
                  </button>
                  <button onClick={() => setGallery({ images, start: 0 })} className="text-xs font-semibold text-slate-500 hover:text-slate-700">View</button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {ordered.map((p) => thumb(p, p.presentation_path || p.clean_path, { selectable: true, caption: stageLabel(p.stage, p.stage_detail) }))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selection action bar */}
      {selected.size > 0 && (
        <div className="fixed bottom-4 inset-x-4 lg:left-auto lg:right-8 lg:w-auto z-40 flex justify-center">
          <div className="card px-3 py-2 flex flex-wrap items-center gap-2 shadow-xl">
            <span className="text-sm font-semibold text-slate-700 px-1">{selected.size} selected</span>
            {tab === 'inbox' ? (
              <>
                <button onClick={() => setPicker({ ids: [...selected], dateHint: null })} className="btn-primary py-1.5">Assign to case</button>
                <select value="" onChange={(e) => e.target.value && moveTo(e.target.value)} className="form-input w-auto py-1.5 text-sm" aria-label="Move to group">
                  <option value="">Move to groupâ€¦</option>
                  <option value="new">New group</option>
                  {groups.filter((g) => g.key !== 'untimed').map((g, i) => <option key={g.key} value={g.key}>Group {i + 1}{g.start ? ` Â· ${timeOf(g.start)}` : ''}</option>)}
                </select>
                <button onClick={discard} className="btn-secondary py-1.5 text-rose-600"><Trash2 className="w-4 h-4" /> Delete</button>
              </>
            ) : (
              <>
                {selectedApproved.length === 1 && (
                  <button onClick={() => setEditing(selectedApproved[0])} className="btn-secondary py-1.5"><Pencil className="w-4 h-4" /> Edit</button>
                )}
                <button onClick={() => setLabelling(selectedApproved)} disabled={!selectedApproved.length} className="btn-secondary py-1.5"><Tag className="w-4 h-4" /> Label</button>
                <button onClick={shareSelected} disabled={!selectedApproved.length} className="btn-primary py-1.5"><Share2 className="w-4 h-4" /> Share de-identified</button>
              </>
            )}
            <button onClick={() => setSelected(new Set())} className="p-1.5 text-slate-400 hover:text-slate-600" aria-label="Clear selection"><X className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {picker && <CasePicker surgeries={surgeries} caseName={caseName} dateHint={picker.dateHint} onPick={assign} onClose={() => setPicker(null)} suggestions={suggestions} suggesting={suggesting} />}
      {assistantPicker && (
        <CasePicker
          title="Assistant mode â€” which case?"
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
          onApproved={() => { justApproved.current = true; load(); }}
        />
      )}
      {labelling && <LabelEditor photos={labelling} urls={urls} onClose={() => setLabelling(null)} onSaved={() => { setSelected(new Set()); load(); }} />}
      {editing && editing.clean_path && urls[editing.clean_path] && (
        <PhotoStudio photo={editing} cleanUrl={urls[editing.clean_path]} onClose={() => setEditing(null)} onSaved={() => { setSelected(new Set()); load(); }} />
      )}
      {gallery && <ImageGallery images={gallery.images} startIndex={gallery.start} onClose={() => setGallery(null)} />}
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
      <p className="text-sm font-medium text-slate-800">{s.patient?.patient_name || 'Unknown patient'} â€” {s.procedure_name || 'Procedure'}</p>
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
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search patient, procedure, case numberâ€¦" className="form-input mb-3" />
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
                <p className="text-xs text-sky-700 px-1.5 pb-1.5 inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the operative note on this phoneâ€¦</p>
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
              <p className="text-[11px] font-semibold uppercase text-slate-400 mb-1">OT list Â· {formatDate(dateHint)}</p>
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
