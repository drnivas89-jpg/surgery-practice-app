import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Circle, Crop, Loader2, RotateCcw, SlidersHorizontal, Tag, Trash2, Type, Undo2, X } from 'lucide-react';
import { CasePhoto, savePresentationCopy } from '@/lib/casePhotos';
import { boxFromDrag, CropRect, DEFAULT_LABEL, PresentationSpec, Shape, stageLabel, toSpec } from '@/lib/casePhotoModel';
import { composePresentation, loadBitmap } from '@/lib/photoRender';
import ZoomPan from './ZoomPan';

type Tool = 'crop' | 'arrow' | 'circle' | 'text' | 'adjust' | 'label';
const COLORS = ['#facc15', '#ffffff', '#ef4444', '#38bdf8', '#22c55e'];

interface Props { photo: CasePhoto; cleanUrl: string; onClose: () => void; onSaved: () => void }

// Editing studio for one photo's presentation copy: crop, brightness and
// contrast, arrows / circles / text for teaching, and the corner label.
// Works on the clean (de-identified) image; that image is never changed.
export default function PhotoStudio({ photo, cleanUrl, onClose, onSaved }: Props) {
  const [spec, setSpec] = useState<PresentationSpec>(() => toSpec(photo.label));
  const [history, setHistory] = useState<PresentationSpec[]>([]);
  const [tool, setTool] = useState<Tool>('arrow');
  const [color, setColor] = useState(COLORS[0]);
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [preview, setPreview] = useState<{ src: string; w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number; x2: number; y2: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [areaSize, setAreaSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    let b: ImageBitmap | null = null;
    loadBitmap(cleanUrl).then((x) => { b = x; setBmp(x); }).catch((e) => setError(e.message));
    return () => b?.close();
  }, [cleanUrl]);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAreaSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // In crop mode show the whole photo (with the crop box on top); otherwise the finished copy.
  useEffect(() => {
    if (!bmp) return;
    const shown = tool === 'crop' ? { ...spec, crop: null, shapes: [], label: null } : spec;
    const c = composePresentation(bmp, shown, 1400);
    setPreview({ src: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height });
  }, [bmp, spec, tool]);

  const change = (next: PresentationSpec) => { setHistory((h) => [...h.slice(-30), spec]); setSpec(next); };
  const undo = () => setHistory((h) => { if (h.length) setSpec(h[h.length - 1]); return h.slice(0, -1); });

  const point = (e: React.PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const drawing = tool === 'crop' || tool === 'arrow' || tool === 'circle' || tool === 'text';
  const onDown = (e: React.PointerEvent) => {
    if (!drawing) return;
    const p = point(e);
    if (tool === 'text') {
      const text = window.prompt('Text to place on the photo (e.g. "Hernial sac")');
      if (text?.trim()) change({ ...spec, shapes: [...(spec.shapes || []), { kind: 'text', x1: p.x, y1: p.y, x2: p.x, y2: p.y, color, text: text.trim() }] });
      return;
    }
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ x: p.x, y: p.y, x2: p.x, y2: p.y });
  };
  const onMove = (e: React.PointerEvent) => { if (drag) { const p = point(e); setDrag({ ...drag, x2: p.x, y2: p.y }); } };
  const onUp = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (Math.hypot(d.x2 - d.x, d.y2 - d.y) < 0.02) return;
    if (tool === 'crop') {
      const b = boxFromDrag(d.x, d.y, d.x2, d.y2, 'black');
      const crop: CropRect = { x: b.x, y: b.y, w: b.w, h: b.h };
      // Annotations are placed on the cropped picture, so a new crop clears them.
      change({ ...spec, crop, shapes: [] });
      setTool('arrow');
    } else {
      const s: Shape = { kind: tool as 'arrow' | 'circle', x1: d.x, y1: d.y, x2: d.x2, y2: d.y2, color };
      change({ ...spec, shapes: [...(spec.shapes || []), s] });
    }
  };

  const save = async (removeAll = false) => {
    setBusy(true);
    setError(null);
    const err = await savePresentationCopy(photo, cleanUrl, removeAll ? null : spec);
    setBusy(false);
    if (err) setError(err);
    else { onSaved(); onClose(); }
  };

  const fit = preview && areaSize.w ? Math.min((areaSize.w - 16) / preview.w, (areaSize.h - 16) / preview.h) : 0;
  const label = spec.label || { ...DEFAULT_LABEL, text: '' };
  const toolBtn = (t: Tool, Icon: typeof Crop, text: string) => (
    <button type="button" onClick={() => setTool(t)} className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${tool === t ? 'bg-white text-slate-900' : 'bg-white/10 hover:bg-white/20'}`}>
      <Icon className="w-3.5 h-3.5" /> {text}
    </button>
  );
  const liveBox = drag ? boxFromDrag(drag.x, drag.y, drag.x2, drag.y2, 'black') : null;

  return (
    <div className="keep-dark fixed inset-0 z-[80] bg-slate-950 text-white flex flex-col" role="dialog" aria-label="Edit presentation copy">
      <header className="flex items-center gap-2 px-4 py-3 border-b border-white/10" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}>
        <button onClick={onClose} disabled={busy} className="p-1.5 rounded-lg hover:bg-white/10" aria-label="Close"><X className="w-5 h-5" /></button>
        <p className="font-semibold flex-1 truncate">Presentation copy</p>
        <button onClick={undo} disabled={!history.length} className="p-2 rounded-lg hover:bg-white/10 disabled:opacity-30" aria-label="Undo"><Undo2 className="w-4 h-4" /></button>
        {photo.presentation_path && <button onClick={() => save(true)} disabled={busy} className="px-3 py-2 rounded-lg bg-white/10 text-sm font-semibold hover:bg-white/20">Remove edits</button>}
        <button onClick={() => save(false)} disabled={busy} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 text-sm font-semibold hover:bg-sky-500 disabled:opacity-50">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save
        </button>
      </header>
      {error && <p className="bg-rose-600/20 text-rose-200 text-sm px-4 py-2">{error}</p>}

      <div ref={area} className="flex-1 min-h-0 flex items-center justify-center p-2 overflow-hidden">
        {preview && fit > 0 ? (
          <ZoomPan key={tool === 'crop' ? 'crop' : 'edit'} width={preview.w * fit} height={preview.h * fit} panWithOneFinger={!drawing} onGesture={() => setDrag(null)}>
          <div
            ref={frame}
            className={`relative w-full h-full select-none ${drawing ? 'cursor-crosshair' : 'cursor-grab'}`}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)}
          >
            <img src={preview.src} alt="Presentation preview" className="w-full h-full pointer-events-none" draggable={false} />
            {tool === 'crop' && spec.crop && !drag && (
              <div className="absolute border-2 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.5)] pointer-events-none"
                style={{ left: `${spec.crop.x * 100}%`, top: `${spec.crop.y * 100}%`, width: `${spec.crop.w * 100}%`, height: `${spec.crop.h * 100}%` }} />
            )}
            {liveBox && (
              tool === 'arrow' ? (
                <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <line x1={drag!.x * 100} y1={drag!.y * 100} x2={drag!.x2 * 100} y2={drag!.y2 * 100} stroke={color} strokeWidth="0.8" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 3 }} />
                </svg>
              ) : (
                <div className={`absolute border-2 border-dashed pointer-events-none ${tool === 'circle' ? 'rounded-full' : ''}`}
                  style={{ borderColor: tool === 'crop' ? '#fff' : color, left: `${liveBox.x * 100}%`, top: `${liveBox.y * 100}%`, width: `${liveBox.w * 100}%`, height: `${liveBox.h * 100}%` }} />
              )
            )}
          </div>
          </ZoomPan>
        ) : <Loader2 className="w-8 h-8 animate-spin text-slate-500" />}
      </div>

      <div className="border-t border-white/10 px-3 py-3 space-y-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
        <div className="flex flex-wrap gap-1.5">
          {toolBtn('arrow', ArrowUpRight, 'Arrow')}
          {toolBtn('circle', Circle, 'Circle')}
          {toolBtn('text', Type, 'Text')}
          {toolBtn('crop', Crop, 'Crop')}
          {toolBtn('adjust', SlidersHorizontal, 'Brightness')}
          {toolBtn('label', Tag, 'Label')}
        </div>

        {(tool === 'arrow' || tool === 'circle' || tool === 'text') && (
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={`w-7 h-7 rounded-full border-2 ${color === c ? 'border-sky-400' : 'border-white/20'}`} style={{ backgroundColor: c }} aria-label={`Colour ${c}`} />)}
            <span className="text-[11px] text-slate-400">{tool === 'text' ? 'Tap where the text should go.' : `Drag on the photo to draw ${tool === 'arrow' ? 'an arrow (ends at the pointed tip)' : 'a circle'}.`}</span>
            {!!spec.shapes?.length && (
              <button onClick={() => change({ ...spec, shapes: spec.shapes!.slice(0, -1) })} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-rose-300"><Trash2 className="w-3.5 h-3.5" /> Remove last mark</button>
            )}
          </div>
        )}
        {tool === 'crop' && (
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            Drag a box around the part to keep.
            {spec.crop && <button onClick={() => change({ ...spec, crop: null })} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-sky-300"><RotateCcw className="w-3.5 h-3.5" /> Full photo</button>}
          </div>
        )}
        {tool === 'adjust' && (
          <div className="grid gap-2 text-xs">
            {(['brightness', 'contrast'] as const).map((k) => (
              <label key={k} className="flex items-center gap-3">
                <span className="w-20 capitalize text-slate-300">{k}</span>
                <input type="range" min={50} max={160} value={spec[k] ?? 100} onChange={(e) => setSpec({ ...spec, [k]: Number(e.target.value) })}
                  onPointerUp={() => setHistory((h) => [...h, spec])} className="flex-1 accent-sky-500" />
                <span className="w-10 text-right tabular-nums">{spec[k] ?? 100}%</span>
              </label>
            ))}
            <button onClick={() => change({ ...spec, brightness: 100, contrast: 100 })} className="justify-self-start text-sky-300 font-semibold">Reset</button>
          </div>
        )}
        {tool === 'label' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input value={label.text} onChange={(e) => setSpec({ ...spec, label: { ...label, text: e.target.value } })} placeholder="e.g. Follow-up – 6 weeks"
              className="flex-1 min-w-[160px] rounded-lg bg-white/10 border border-white/10 px-2.5 py-1.5 text-sm" />
            <button onClick={() => setSpec({ ...spec, label: { ...label, text: stageLabel(photo.stage, photo.stage_detail) } })} className="text-sky-300 font-semibold">From stage tag</button>
            <select value={label.corner} onChange={(e) => setSpec({ ...spec, label: { ...label, corner: e.target.value as typeof label.corner } })} className="rounded-lg bg-white/10 border border-white/10 px-2 py-1.5" aria-label="Label corner">
              <option value="tl" className="text-slate-900">Top left</option><option value="tr" className="text-slate-900">Top right</option>
              <option value="bl" className="text-slate-900">Bottom left</option><option value="br" className="text-slate-900">Bottom right</option>
            </select>
            <select value={label.size} onChange={(e) => setSpec({ ...spec, label: { ...label, size: e.target.value as typeof label.size } })} className="rounded-lg bg-white/10 border border-white/10 px-2 py-1.5" aria-label="Label size">
              <option value="s" className="text-slate-900">Small</option><option value="m" className="text-slate-900">Medium</option><option value="l" className="text-slate-900">Large</option>
            </select>
            <select value={label.background} onChange={(e) => setSpec({ ...spec, label: { ...label, background: e.target.value as typeof label.background } })} className="rounded-lg bg-white/10 border border-white/10 px-2 py-1.5" aria-label="Label background">
              <option value="box" className="text-slate-900">Box</option><option value="none" className="text-slate-900">No box</option>
            </select>
          </div>
        )}
      </div>
    </div>
  );
}
