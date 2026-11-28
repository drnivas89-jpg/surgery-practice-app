import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Eraser, Loader2, RotateCw, Square, Trash2, X, AlertTriangle } from 'lucide-react';
import { approvePhoto, CasePhoto, CaseSurgery, updatePhotos } from '@/lib/casePhotos';
import { boxFromDrag, nextRotation, PhotoEdits, RedactBox, rotateBoxCW, STAGES, Stage, suggestRedactions } from '@/lib/casePhotoModel';
import { ClinicalPhotos, isNativeApp } from '@/lib/native';
import { drawRotated, loadBitmap } from '@/lib/photoRender';

interface Props {
  surgery: CaseSurgery;
  caseName: string;
  photos: CasePhoto[];
  urls: Record<string, string>;
  onClose: () => void;
  onApproved: () => void;
}

// Mandatory review before anything is archived. Every photo must be opened;
// the doctor draws black/blur boxes over identifiers, sets the stage, then
// approves the whole case in one tap.
export default function PhotoReviewer({ surgery, caseName, photos: initial, urls, onClose, onApproved }: Props) {
  const [photos, setPhotos] = useState(initial);
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<RedactBox['mode']>('black');
  const [preview, setPreview] = useState<{ src: string; w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);
  const [selectedBox, setSelectedBox] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const stageArea = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  const saveTimer = useRef<number>();

  // Fit the photo inside the available space without stretching it.
  useEffect(() => {
    const el = stageArea.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setArea({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const photo = photos[index];
  const edits: PhotoEdits = photo.edits || {};
  const viewedCount = photos.filter((p) => p.edits?.viewed).length;
  const allViewed = viewedCount === photos.length;

  const patch = (id: string, change: Partial<CasePhoto>) => setPhotos((list) => list.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const setEdits = (next: PhotoEdits) => {
    patch(photo.id, { edits: next });
    window.clearTimeout(saveTimer.current);
    const id = photo.id;
    saveTimer.current = window.setTimeout(() => { updatePhotos([id], { edits: next }); }, 600);
  };

  // Mark as viewed and render the rotated preview whenever the photo or rotation changes.
  useEffect(() => {
    let cancelled = false;
    setPreview(null);
    setSelectedBox(null);
    const url = photo.original_path ? urls[photo.original_path] : null;
    if (!photo.edits?.viewed) {
      const next = { ...(photo.edits || {}), viewed: true };
      patch(photo.id, { edits: next });
      updatePhotos([photo.id], { edits: next });
    }
    if (!url) { setError('Photo file not found.'); return; }
    loadBitmap(url).then((bmp) => {
      const c = drawRotated(bmp, photo.edits?.rotation, 1600);
      bmp.close();
      if (!cancelled) setPreview({ src: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height });
    }).catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id, photo.edits?.rotation]);

  // Android app: on-device face/text detection pre-marks likely identifiers
  // once per photo. Runs on the rotated preview so boxes line up exactly.
  const [detecting, setDetecting] = useState(false);
  useEffect(() => {
    if (!preview || !isNativeApp() || photo.edits?.autoDone) return;
    let cancelled = false;
    const id = photo.id;
    setDetecting(true);
    ClinicalPhotos.analyzeImage({ data: preview.src.split(',')[1] })
      .then((found) => {
        if (cancelled) return;
        const s = suggestRedactions(found, { name: surgery.patient?.patient_name, uniqueId: surgery.patient?.unique_id });
        setPhotos((list) => list.map((p) => {
          if (p.id !== id) return p;
          const next: PhotoEdits = { ...(p.edits || {}), boxes: [...(p.edits?.boxes || []), ...s.boxes], autoDone: true, autoFound: { faces: s.faces, lines: s.lines } };
          updatePhotos([id], { edits: next, ...(s.looksLikeNote && !p.stage ? { stage: 'op_note' as const } : {}) });
          return { ...p, edits: next, stage: s.looksLikeNote && !p.stage ? 'op_note' : p.stage };
        }));
      })
      .catch(() => { /* detection unavailable: manual boxes still work */ })
      .finally(() => !cancelled && setDetecting(false));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, photo.id]);

  const point = (e: React.PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).dataset.box) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = point(e);
    setDrag({ x: p.x, y: p.y, x2: p.x, y2: p.y });
    setSelectedBox(null);
  };
  const onMove = (e: React.PointerEvent) => { if (drag) { const p = point(e); setDrag({ ...drag, x2: p.x, y2: p.y }); } };
  const onUp = () => {
    if (!drag) return;
    const box = boxFromDrag(drag.x, drag.y, drag.x2, drag.y2, mode);
    setDrag(null);
    if (box.w > 0.01 && box.h > 0.01) setEdits({ ...edits, boxes: [...(edits.boxes || []), box] });
  };

  const rotate = () => setEdits({ ...edits, rotation: nextRotation(edits.rotation), boxes: (edits.boxes || []).map(rotateBoxCW) });
  const removeBox = (i: number) => { setEdits({ ...edits, boxes: (edits.boxes || []).filter((_, j) => j !== i) }); setSelectedBox(null); };
  const setStage = (stage: Stage | null, detail = photo.stage_detail) => {
    patch(photo.id, { stage, stage_detail: detail });
    updatePhotos([photo.id], { stage, stage_detail: detail });
  };

  const approve = async () => {
    setError(null);
    window.clearTimeout(saveTimer.current);
    for (let i = 0; i < photos.length; i++) {
      const p = photos[i];
      setBusy(`Saving ${i + 1} of ${photos.length}…`);
      try {
        await updatePhotos([p.id], { edits: p.edits, stage: p.stage, stage_detail: p.stage_detail });
        await approvePhoto(p, urls[p.original_path!], surgery);
      } catch (e) {
        setBusy(null);
        setError(`${e instanceof Error ? e.message : String(e)} — ${i} of ${photos.length} saved. Fix the problem and approve again; saved photos won't be repeated.`);
        setPhotos(photos.slice(i));
        setIndex(0);
        onApproved();
        return;
      }
    }
    setBusy(null);
    onApproved();
    onClose();
  };

  const go = (d: number) => setIndex((i) => Math.min(photos.length - 1, Math.max(0, i + d)));
  const liveBox = drag ? boxFromDrag(drag.x, drag.y, drag.x2, drag.y2, mode) : null;
  const isNote = photo.stage === 'op_note';

  return (
    <div className="keep-dark fixed inset-0 z-[80] bg-slate-950 text-white flex flex-col" role="dialog" aria-label="Review case photos">
      <header className="flex items-center gap-3 px-4 py-3 border-b border-white/10" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
        <button onClick={onClose} disabled={!!busy} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Close"><X className="w-5 h-5" /></button>
        <div className="min-w-0 flex-1">
          <p className="font-semibold truncate">{caseName}</p>
          <p className="text-xs text-slate-400 truncate">{surgery.patient?.patient_name || '—'} · photo {index + 1} of {photos.length} · viewed {viewedCount}/{photos.length}</p>
        </div>
        <button
          onClick={approve}
          disabled={!allViewed || !!busy}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-sm font-semibold hover:bg-emerald-500 disabled:opacity-40"
          title={allViewed ? 'Save de-identified copies to the case' : 'Open every photo first'}
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} {busy || 'Approve & save case'}
        </button>
      </header>

      {error && <p className="bg-rose-600/20 text-rose-200 text-sm px-4 py-2">{error}</p>}
      {(detecting || edits.autoFound) && (
        <p className="bg-sky-500/15 text-sky-200 text-xs px-4 py-2 flex items-center gap-2">
          {detecting ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Looking for faces, names and ID numbers…</>
            : `Auto-marked ${edits.autoFound!.faces} face${edits.autoFound!.faces === 1 ? '' : 's'} and ${edits.autoFound!.lines} text line${edits.autoFound!.lines === 1 ? '' : 's'} (dashed). Check carefully — detection can miss handwriting. Tap a box to remove it.`}
        </p>
      )}
      {isNote && (
        <p className="bg-amber-500/15 text-amber-200 text-xs px-4 py-2 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" /> Operative note: make sure the patient name, UHID/MRN and phone number are fully covered. Check handwriting carefully; rotate the phone to landscape for a larger view.
        </p>
      )}

      <div ref={stageArea} className="flex-1 min-h-0 flex items-center justify-center p-3 relative">
        <button onClick={() => go(-1)} disabled={index === 0} className="absolute left-1 z-10 p-2 rounded-full bg-black/40 disabled:opacity-20" aria-label="Previous photo"><ChevronLeft className="w-6 h-6" /></button>
        {preview ? (
          <div
            ref={frame}
            className="relative touch-none select-none cursor-crosshair"
            style={(() => {
              const s = Math.min((area.w - 24) / preview.w, (area.h - 24) / preview.h);
              return s > 0 ? { width: preview.w * s, height: preview.h * s } : { width: '100%' };
            })()}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          >
            <img src={preview.src} alt={`Photo ${index + 1}`} className="w-full h-full pointer-events-none" draggable={false} />
            {(edits.boxes || []).map((b, i) => (
              <div
                key={i}
                data-box="1"
                onClick={() => setSelectedBox(i === selectedBox ? null : i)}
                className={`absolute ${b.mode === 'black' ? 'bg-black' : 'backdrop-blur-xl bg-white/10'} ${i === selectedBox ? 'outline outline-2 outline-amber-400' : b.auto ? 'outline outline-2 outline-dashed outline-sky-300' : 'outline outline-1 outline-sky-400/80'}`}
                style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              />
            ))}
            {liveBox && (
              <div className="absolute border-2 border-dashed border-amber-400 bg-amber-400/10" style={{ left: `${liveBox.x * 100}%`, top: `${liveBox.y * 100}%`, width: `${liveBox.w * 100}%`, height: `${liveBox.h * 100}%` }} />
            )}
          </div>
        ) : (
          <Loader2 className="w-8 h-8 animate-spin text-slate-500" />
        )}
        <button onClick={() => go(1)} disabled={index === photos.length - 1} className="absolute right-1 z-10 p-2 rounded-full bg-black/40 disabled:opacity-20" aria-label="Next photo"><ChevronRight className="w-6 h-6" /></button>
      </div>

      <div className="border-t border-white/10 px-3 py-3 space-y-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-white/10 p-0.5 text-xs font-semibold">
            <button onClick={() => setMode('black')} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md ${mode === 'black' ? 'bg-white text-slate-900' : ''}`}><Square className="w-3.5 h-3.5 fill-current" /> Black box</button>
            <button onClick={() => setMode('blur')} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md ${mode === 'blur' ? 'bg-white text-slate-900' : ''}`}><Eraser className="w-3.5 h-3.5" /> Blur</button>
          </div>
          <span className="text-[11px] text-slate-400">Drag over a face, name, wristband or label.</span>
          {selectedBox !== null && (
            <button onClick={() => removeBox(selectedBox)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 text-xs font-semibold"><Trash2 className="w-3.5 h-3.5" /> Remove box</button>
          )}
          <button onClick={rotate} className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/10 text-xs font-semibold hover:bg-white/20"><RotateCw className="w-3.5 h-3.5" /> Rotate</button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={photo.stage || ''}
            onChange={(e) => setStage((e.target.value || null) as Stage | null)}
            className="rounded-lg bg-white/10 border border-white/10 px-2.5 py-1.5 text-sm"
            aria-label="Stage"
          >
            <option value="" className="text-slate-900">Stage…</option>
            {STAGES.map((s) => <option key={s.value} value={s.value} className="text-slate-900">{s.label}</option>)}
          </select>
          {photo.stage === 'follow_up' && (
            <input
              value={photo.stage_detail}
              onChange={(e) => patch(photo.id, { stage_detail: e.target.value })}
              onBlur={(e) => setStage('follow_up', e.target.value)}
              placeholder="e.g. POD 7, 6 weeks"
              className="rounded-lg bg-white/10 border border-white/10 px-2.5 py-1.5 text-sm w-40"
            />
          )}
          <div className="flex gap-1.5 overflow-x-auto ml-auto max-w-full">
            {photos.map((p, i) => (
              <button key={p.id} onClick={() => setIndex(i)} className={`relative w-11 h-11 rounded-md overflow-hidden flex-shrink-0 ${i === index ? 'ring-2 ring-sky-400' : 'opacity-70'}`} aria-label={`Photo ${i + 1}`}>
                {p.original_path && urls[p.original_path] && <img src={urls[p.original_path]} alt="" className="w-full h-full object-cover" />}
                {p.edits?.viewed && <CheckCircle2 className="absolute bottom-0.5 right-0.5 w-3.5 h-3.5 text-emerald-400 drop-shadow" />}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
