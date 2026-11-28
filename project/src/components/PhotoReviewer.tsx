import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, Eraser, FileText, FlaskConical, Hand, Loader2, RotateCw, Sparkles, Square, Trash2, Undo2, X, AlertTriangle } from 'lucide-react';
import ZoomPan from './ZoomPan';
import { defaultEnhance, EnhanceMode } from '@/lib/enhance';
import { looksLikeHpe, noteMatchesPatient, ParsedHpe, parseHpeReport, parseOperativeNote, Proposal, proposeCaseUpdates } from '@/lib/opNote';
import NoteUpdateSheet from './NoteUpdateSheet';
import { approvePhoto, attachHpeReport, CasePhoto, CaseSurgery, updateCaseFields, updatePhotos } from '@/lib/casePhotos';
import { boxFromDrag, dragBox, nextRotation, PhotoEdits, RedactBox, rotateBoxCW, STAGES, Stage, suggestRedactions } from '@/lib/casePhotoModel';
import { ClinicalPhotos, isNativeApp } from '@/lib/native';
import { drawRotated, enhanceCanvas, loadBitmap } from '@/lib/photoRender';

interface Props {
  surgery: CaseSurgery;
  caseName: string;
  photos: CasePhoto[];
  urls: Record<string, string>;
  onClose: () => void;
  onApproved: () => void;
  /** The case record was changed from an operative note — reload it. */
  onCaseUpdated?: () => void;
}

// Mandatory review before anything is archived. Every photo must be opened;
// the doctor draws black/blur boxes over identifiers, sets the stage, then
// approves the whole case in one tap.
export default function PhotoReviewer({ surgery, caseName, photos: initial, urls, onClose, onApproved, onCaseUpdated }: Props) {
  const [photos, setPhotos] = useState(initial);
  const [index, setIndex] = useState(0);
  /** black / blur = draw that kind of box; move = one finger moves the zoomed photo. */
  const [mode, setMode] = useState<RedactBox['mode'] | 'move'>('black');
  const [preview, setPreview] = useState<{ src: string; w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);
  const [selectedBox, setSelectedBox] = useState<number | null>(null);
  const [boxDrag, setBoxDrag] = useState<{ index: number; kind: 'move' | 'resize'; start: { x: number; y: number }; orig: RedactBox } | null>(null);
  const [movingBox, setMovingBox] = useState<RedactBox | null>(null);
  /** Undo history of each photo's edits (this review only). */
  const history = useRef<Record<string, PhotoEdits[]>>({});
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
  const setEdits = (next: PhotoEdits, remember = true) => {
    if (remember) history.current[photo.id] = [...(history.current[photo.id] || []).slice(-40), edits];
    patch(photo.id, { edits: next });
    window.clearTimeout(saveTimer.current);
    const id = photo.id;
    saveTimer.current = window.setTimeout(() => { updatePhotos([id], { edits: next }); }, 600);
  };

  // Mark as viewed and render the rotated preview whenever the photo or rotation changes.
  const enhanceMode: EnhanceMode = photo.edits?.enhance ?? defaultEnhance(photo.stage);
  const previewFor = useRef<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    // New photo: clear the old one. Same photo (rotation/enhance changed): keep showing it while redrawing.
    if (previewFor.current !== photo.id) { setPreview(null); setSelectedBox(null); previewFor.current = photo.id; }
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
      // Show the photo exactly as it will be saved: enhanced.
      enhanceCanvas(c, enhanceMode);
      if (!cancelled) setPreview({ src: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height });
    }).catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.id, photo.edits?.rotation, enhanceMode]);
  const setEnhance = (m: EnhanceMode) => setEdits({ ...edits, enhance: m });

  // Android app: on-device face/text detection pre-marks likely identifiers
  // once per photo. Runs on the rotated preview so boxes line up exactly.
  const [detecting, setDetecting] = useState(false);
  // Text read from each photo during this review (kept in memory only, never saved).
  const [noteText, setNoteText] = useState<Record<string, string>>({});
  const [showNoteSheet, setShowNoteSheet] = useState(false);
  /** Case fields filled automatically from each operative-note photo. */
  const [autoFilled, setAutoFilled] = useState<Record<string, Proposal['key'][]>>({});
  const autoTried = useRef<Set<string>>(new Set());
  /** HPE details read from each HPE-report photo, as corrected by the doctor. */
  const [hpeEdits, setHpeEdits] = useState<Record<string, ParsedHpe>>({});
  // Note/HPE photos reviewed before (detection already done): read the text again.
  useEffect(() => {
    if (!preview || !isNativeApp() || (photo.stage !== 'op_note' && photo.stage !== 'hpe_report') || !photo.edits?.autoDone || noteText[photo.id] !== undefined) return;
    const id = photo.id;
    ClinicalPhotos.analyzeImage({ data: preview.src.split(',')[1] })
      .then((found) => setNoteText((t) => ({ ...t, [id]: found.lines.map((l) => l.text).join('\n') })))
      .catch(() => setNoteText((t) => ({ ...t, [id]: '' })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, photo.id, photo.stage]);
  useEffect(() => {
    if (!preview || !isNativeApp() || photo.edits?.autoDone) return;
    let cancelled = false;
    const id = photo.id;
    setDetecting(true);
    ClinicalPhotos.analyzeImage({ data: preview.src.split(',')[1] })
      .then((found) => {
        if (cancelled) return;
        const text = found.lines.map((l) => l.text).join('\n');
        setNoteText((t) => ({ ...t, [id]: text }));
        const s = suggestRedactions(found, { name: surgery.patient?.patient_name, uniqueId: surgery.patient?.unique_id });
        // Recognise the document: HPE report, operative note, or a clinical photo.
        const autoStage: Stage | null = looksLikeHpe(text) ? 'hpe_report' : s.looksLikeNote ? 'op_note' : null;
        setPhotos((list) => list.map((p) => {
          if (p.id !== id) return p;
          const next: PhotoEdits = { ...(p.edits || {}), boxes: [...(p.edits?.boxes || []), ...s.boxes], autoDone: true, autoFound: { faces: s.faces, lines: s.lines } };
          const stage = !p.stage && autoStage ? autoStage : p.stage;
          updatePhotos([id], { edits: next, ...(stage !== p.stage ? { stage } : {}) });
          return { ...p, edits: next, stage };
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
  // One finger: draw a new box, or (on a box) move it, or (on its corner) resize it.
  // Two fingers are handled by ZoomPan (pinch / move the picture).
  const onDown = (e: React.PointerEvent) => {
    if (mode === 'move') return;
    const target = e.target as HTMLElement;
    const p = point(e);
    frame.current?.setPointerCapture(e.pointerId);
    const boxes = edits.boxes || [];
    if (target.closest('[data-handle]') && selectedBox !== null) {
      setBoxDrag({ index: selectedBox, kind: 'resize', start: p, orig: boxes[selectedBox] });
      return;
    }
    const boxEl = target.closest('[data-box]') as HTMLElement | null;
    if (boxEl) {
      const i = Number(boxEl.dataset.box);
      setSelectedBox(i);
      setBoxDrag({ index: i, kind: 'move', start: p, orig: boxes[i] });
      return;
    }
    setDrag({ x: p.x, y: p.y, x2: p.x, y2: p.y });
    setSelectedBox(null);
  };
  const onMove = (e: React.PointerEvent) => {
    if (boxDrag) {
      const p = point(e);
      setMovingBox(dragBox(boxDrag.orig, boxDrag.kind, p.x - boxDrag.start.x, p.y - boxDrag.start.y));
      return;
    }
    if (drag) { const p = point(e); setDrag({ ...drag, x2: p.x, y2: p.y }); }
  };
  const onUp = () => {
    if (boxDrag) {
      if (movingBox) setEdits({ ...edits, boxes: (edits.boxes || []).map((b, j) => (j === boxDrag.index ? { ...movingBox, auto: false } : b)) });
      setBoxDrag(null);
      setMovingBox(null);
      return;
    }
    if (!drag) return;
    const box = boxFromDrag(drag.x, drag.y, drag.x2, drag.y2, mode === 'blur' ? 'blur' : 'black');
    setDrag(null);
    if (box.w > 0.01 && box.h > 0.01) setEdits({ ...edits, boxes: [...(edits.boxes || []), box] });
  };
  /** A two-finger zoom started: drop any half-drawn box. */
  const cancelPointer = () => { setDrag(null); setBoxDrag(null); setMovingBox(null); };

  const rotate = () => setEdits({ ...edits, rotation: nextRotation(edits.rotation), boxes: (edits.boxes || []).map(rotateBoxCW) });
  const removeBox = (i: number) => { setEdits({ ...edits, boxes: (edits.boxes || []).filter((_, j) => j !== i) }); setSelectedBox(null); };
  const clearBoxes = () => { if ((edits.boxes || []).length && confirm('Remove all boxes on this photo?')) { setEdits({ ...edits, boxes: [] }); setSelectedBox(null); } };
  const undo = () => {
    const stack = history.current[photo.id] || [];
    const prev = stack.pop();
    if (!prev) return;
    setEdits(prev, false);
    setSelectedBox(null);
  };
  const canUndo = (history.current[photo.id] || []).length > 0;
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
        const cleanPath = await approvePhoto(p, urls[p.original_path!], surgery);
        if (p.stage === 'hpe_report') {
          // File the report in the patient's HPE record (details as read and corrected here).
          const read = hpeEdits[p.id] || parseHpeReport(noteText[p.id] || '');
          const err = await attachHpeReport(surgery.patient_id, cleanPath, read);
          if (err) throw new Error(`Photo saved, but adding it to the HPE record failed: ${err}`);
        }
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
  const liveBox = drag ? boxFromDrag(drag.x, drag.y, drag.x2, drag.y2, mode === 'blur' ? 'blur' : 'black') : null;
  const isNote = photo.stage === 'op_note';

  // Operative note → proposed updates to the surgical case (doctor confirms).
  const noteInfo = useMemo(() => {
    const text = noteText[photo.id];
    if (!isNote || !text) return null;
    const parsed = parseOperativeNote(text);
    const check = noteMatchesPatient(parsed, surgery.patient);
    const proposals = proposeCaseUpdates(parsed, {
      procedure_name: surgery.procedure_name || '', surgery_date: surgery.surgery_date, anaesthesia_type: surgery.anaesthesia_type || '',
      implants: surgery.implants || '', procedure_notes: surgery.procedure_notes || '', diagnosis: surgery.patient?.diagnosis || null,
    }, check);
    return { parsed, check, proposals };
  }, [isNote, noteText, photo.id, surgery]);

  // Automatic: fill the case's EMPTY fields from the note straight away (never
  // when the note names another patient). Everything stays editable.
  useEffect(() => {
    if (!noteInfo || autoTried.current.has(photo.id)) return;
    autoTried.current.add(photo.id);
    const fill = noteInfo.proposals.filter((p) => p.apply);
    if (!fill.length) return;
    const id = photo.id;
    updateCaseFields(surgery, Object.fromEntries(fill.map((p) => [p.key, p.proposed]))).then((err) => {
      if (err) { setError(`Couldn't update the case from the note: ${err}`); return; }
      setAutoFilled((a) => ({ ...a, [id]: fill.map((p) => p.key) }));
      onCaseUpdated?.();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteInfo, photo.id]);

  // HPE report → details for the patient's HPE record (editable before approval).
  const isHpe = photo.stage === 'hpe_report';
  const hpe = isHpe ? (hpeEdits[photo.id] || (noteText[photo.id] ? parseHpeReport(noteText[photo.id]) : null)) : null;
  const hpeCheck = hpe ? noteMatchesPatient({ patientName: hpe.patientName }, surgery.patient) : 'unknown';
  const setHpe = (patchHpe: Partial<ParsedHpe>) => setHpeEdits((h) => ({ ...h, [photo.id]: { ...(hpe || {}), ...patchHpe } }));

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
      {noteInfo && ((autoFilled[photo.id]?.length || 0) > 0 || noteInfo.proposals.length > 0) && (
        <div className={`text-xs px-4 py-2 flex flex-wrap items-center gap-2 ${noteInfo.check === 'mismatch' ? 'bg-rose-600/20 text-rose-100' : 'bg-emerald-500/15 text-emerald-100'}`}>
          <FileText className="w-4 h-4 flex-shrink-0" />
          <span className="flex-1">
            {noteInfo.check === 'mismatch'
              ? `This note names ${noteInfo.parsed.patientName}, not ${surgery.patient?.patient_name || 'this patient'} — nothing was filled in. Check the case.`
              : [
                autoFilled[photo.id]?.length && `Added to the case from the note: ${autoFilled[photo.id].map((k) => FIELD_LABEL[k]).join(', ')}.`,
                noteInfo.proposals.length && `${noteInfo.proposals.length} other detail${noteInfo.proposals.length === 1 ? ' differs' : 's differ'} from the case.`,
              ].filter(Boolean).join(' ')}
          </span>
          <button onClick={() => setShowNoteSheet(true)} className="px-3 py-1.5 rounded-lg bg-white text-slate-900 font-semibold">Check & edit</button>
        </div>
      )}
      {isHpe && (
        <div className={`text-xs px-4 py-2 space-y-2 ${hpeCheck === 'mismatch' ? 'bg-rose-600/20 text-rose-100' : 'bg-violet-500/15 text-violet-100'}`}>
          <p className="flex items-center gap-2"><FlaskConical className="w-4 h-4 flex-shrink-0" />
            {hpeCheck === 'mismatch'
              ? `This report names ${hpe?.patientName}, not ${surgery.patient?.patient_name || 'this patient'} — check the case before approving.`
              : `HPE report — on approval it is added to ${surgery.patient?.patient_name || 'the patient'}'s HPE record${hpe ? '; correct the details below if needed' : ''}.`}
          </p>
          {hpe && (
            <div className="grid grid-cols-[auto,1fr] items-center gap-x-2 gap-y-1.5 max-w-xl">
              <label htmlFor="hpe-no" className="text-violet-200">Report no.</label>
              <input id="hpe-no" value={hpe.reportNumber || ''} onChange={(e) => setHpe({ reportNumber: e.target.value })} className="rounded-md bg-white/10 border border-white/15 px-2 py-1 text-sm" />
              <label htmlFor="hpe-dx" className="text-violet-200">Diagnosis</label>
              <input id="hpe-dx" value={hpe.diagnosis || ''} onChange={(e) => setHpe({ diagnosis: e.target.value })} className="rounded-md bg-white/10 border border-white/15 px-2 py-1 text-sm" />
            </div>
          )}
        </div>
      )}
      {(detecting || edits.autoFound) && (
        <p className="bg-sky-500/15 text-sky-200 text-xs px-4 py-2 flex items-center gap-2">
          {detecting ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Looking for faces, names and ID numbers…</>
            : `Auto-marked ${edits.autoFound!.faces} face${edits.autoFound!.faces === 1 ? '' : 's'} and ${edits.autoFound!.lines} text line${edits.autoFound!.lines === 1 ? '' : 's'} (dashed). Check carefully — detection can miss handwriting. Tap a box to remove it.`}
        </p>
      )}
      {isNote && (
        <p className="bg-amber-500/15 text-amber-200 text-xs px-4 py-2 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" /> Operative note: make sure the patient name, UHID/MRN and phone number are fully covered. Pinch with two fingers (or double-tap) to zoom in and check the handwriting.
        </p>
      )}

      <div ref={stageArea} className="flex-1 min-h-0 flex items-center justify-center p-3 relative overflow-hidden">
        <button onClick={() => go(-1)} disabled={index === 0} className="absolute left-1 top-1/2 -translate-y-1/2 z-30 p-2 rounded-full bg-black/50 disabled:opacity-20" aria-label="Previous photo"><ChevronLeft className="w-6 h-6" /></button>
        {preview ? (() => {
          const s = Math.min((area.w - 24) / preview.w, (area.h - 24) / preview.h);
          const w = s > 0 ? preview.w * s : 300;
          const h = s > 0 ? preview.h * s : 300;
          return (
            <ZoomPan key={photo.id} width={w} height={h} panWithOneFinger={mode === 'move'} onGesture={cancelPointer}>
              <div
                ref={frame}
                className={`relative w-full h-full select-none ${mode === 'move' ? 'cursor-grab' : 'cursor-crosshair'}`}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={cancelPointer}
              >
                <img src={preview.src} alt={`Photo ${index + 1}`} className="w-full h-full pointer-events-none" draggable={false} />
                {(edits.boxes || []).map((orig, i) => {
                  const b = boxDrag?.index === i && movingBox ? movingBox : orig;
                  const sel = i === selectedBox;
                  return (
                    <div
                      key={i}
                      data-box={i}
                      className={`absolute ${b.mode === 'black' ? 'bg-black' : 'backdrop-blur-xl bg-white/10'} ${sel ? 'outline outline-2 outline-amber-400 cursor-move' : b.auto ? 'outline outline-2 outline-dashed outline-sky-300' : 'outline outline-1 outline-sky-400/80'}`}
                      style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
                    >
                      {sel && (
                        <span data-handle className="absolute -right-3 -bottom-3 w-6 h-6 rounded-full bg-amber-400 border-2 border-white shadow cursor-nwse-resize" aria-label="Resize box" />
                      )}
                    </div>
                  );
                })}
                {liveBox && (
                  <div className="absolute border-2 border-dashed border-amber-400 bg-amber-400/10" style={{ left: `${liveBox.x * 100}%`, top: `${liveBox.y * 100}%`, width: `${liveBox.w * 100}%`, height: `${liveBox.h * 100}%` }} />
                )}
              </div>
            </ZoomPan>
          );
        })() : (
          <Loader2 className="w-8 h-8 animate-spin text-slate-500" />
        )}
        <button onClick={() => go(1)} disabled={index === photos.length - 1} className="absolute right-1 top-1/2 -translate-y-1/2 z-30 p-2 rounded-full bg-black/50 disabled:opacity-20" aria-label="Next photo"><ChevronRight className="w-6 h-6" /></button>
      </div>

      <div className="border-t border-white/10 px-3 py-3 space-y-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-white/10 p-1 text-sm font-semibold">
            <button onClick={() => setMode('black')} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg ${mode === 'black' ? 'bg-white text-slate-900' : ''}`}><Square className="w-4 h-4 fill-current" /> Black</button>
            <button onClick={() => setMode('blur')} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg ${mode === 'blur' ? 'bg-white text-slate-900' : ''}`}><Eraser className="w-4 h-4" /> Blur</button>
            <button onClick={() => setMode('move')} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg ${mode === 'move' ? 'bg-white text-slate-900' : ''}`} title="Move around the zoomed photo with one finger"><Hand className="w-4 h-4" /> Move</button>
          </div>
          <button onClick={undo} disabled={!canUndo} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 text-sm font-semibold hover:bg-white/20 disabled:opacity-30"><Undo2 className="w-4 h-4" /> Undo</button>
          {selectedBox !== null && (
            <button onClick={() => removeBox(selectedBox)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 text-sm font-semibold"><Trash2 className="w-4 h-4" /> Remove</button>
          )}
          {selectedBox === null && (edits.boxes || []).length > 1 && (
            <button onClick={clearBoxes} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 text-sm font-semibold hover:bg-white/20">Clear all</button>
          )}
          <button onClick={rotate} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 text-sm font-semibold hover:bg-white/20"><RotateCw className="w-4 h-4" /> Rotate</button>
          <div className="w-full flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-200"><Sparkles className="w-4 h-4" /> Enhance</span>
            <div className="inline-flex rounded-xl bg-white/10 p-1 text-xs font-semibold" role="radiogroup" aria-label="Clarity enhancement">
              {([['auto', 'Auto'], ['document', 'Document'], ['off', 'Off']] as const).map(([m, label]) => (
                <button key={m} role="radio" aria-checked={enhanceMode === m} onClick={() => setEnhance(m)} className={`px-3 py-1.5 rounded-lg ${enhanceMode === m ? 'bg-amber-300 text-slate-900' : ''}`}>{label}</button>
              ))}
            </div>
            <span className="text-[11px] text-slate-400">{enhanceMode === 'off' ? 'Saved as taken.' : enhanceMode === 'document' ? 'Whiter paper, darker text.' : 'Clearer contrast and detail; colours kept true.'}</span>
          </div>
          <p className="w-full text-[11px] text-slate-400">
            {mode === 'move' ? 'Move: drag the zoomed photo with one finger. Pick Black or Blur to draw again.'
              : selectedBox !== null ? 'Drag the box to move it · drag the yellow dot to resize · tap elsewhere to deselect.'
                : 'Drag over a face, name or label to cover it · tap a box to move or resize it · two fingers or double-tap to zoom.'}
          </p>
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
      {showNoteSheet && noteInfo && (
        <NoteUpdateSheet
          surgery={surgery}
          note={noteInfo.parsed}
          suggestions={noteInfo.proposals}
          autoFilled={autoFilled[photo.id] || []}
          patientCheck={noteInfo.check}
          onClose={() => setShowNoteSheet(false)}
          onSaved={() => onCaseUpdated?.()}
        />
      )}
    </div>
  );
}

const FIELD_LABEL: Record<Proposal['key'], string> = {
  procedure_name: 'procedure', surgery_date: 'date of surgery', diagnosis: 'diagnosis',
  anaesthesia_type: 'anaesthesia', implants: 'implants', procedure_notes: 'findings & notes',
};
