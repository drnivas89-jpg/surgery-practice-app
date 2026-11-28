import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { CasePhoto, savePresentationCopy } from '@/lib/casePhotos';
import { Corner, DEFAULT_LABEL, PhotoLabel, stageLabel, toSpec } from '@/lib/casePhotoModel';
import { composePresentation, loadBitmap } from '@/lib/photoRender';

interface Props {
  photos: CasePhoto[];
  urls: Record<string, string>;
  onClose: () => void;
  onSaved: () => void;
}

const COLORS = ['#ffffff', '#000000', '#facc15', '#38bdf8'];
const CORNERS: { v: Corner; label: string }[] = [{ v: 'tl', label: '↖' }, { v: 'tr', label: '↗' }, { v: 'bl', label: '↙' }, { v: 'br', label: '↘' }];

// Text label on one or many photos. Saved as a separate presentation copy;
// the clean archive image is never changed.
export default function LabelEditor({ photos, urls, onClose, onSaved }: Props) {
  const first = photos[0];
  const firstLabel = toSpec(first.label).label;
  const [label, setLabel] = useState<PhotoLabel>(firstLabel || { ...DEFAULT_LABEL, text: stageLabel(first.stage, first.stage_detail) });
  const [fromStage, setFromStage] = useState(!firstLabel && photos.length > 1);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const textFor = (p: CasePhoto) => (fromStage ? stageLabel(p.stage, p.stage_detail) : label.text);

  useEffect(() => {
    let cancelled = false;
    const url = first.clean_path ? urls[first.clean_path] : null;
    if (!url) return;
    loadBitmap(url).then((bmp) => {
      const c = composePresentation(bmp, { ...toSpec(first.label), label: { ...label, text: textFor(first) } }, 900);
      bmp.close();
      if (!cancelled) setPreview(c.toDataURL('image/jpeg', 0.85));
    }).catch(() => {});
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label, fromStage]);

  const save = async (remove = false) => {
    setError(null);
    for (let i = 0; i < photos.length; i++) {
      setBusy(`${remove ? 'Removing' : 'Saving'} ${i + 1} of ${photos.length}…`);
      const p = photos[i];
      const text = textFor(p);
      // Only the label changes; each photo keeps its own crop, adjustments and annotations.
      const spec = { ...toSpec(p.label), label: remove || !text.trim() ? null : { ...label, text } };
      const err = await savePresentationCopy(p, urls[p.clean_path!], spec);
      if (err) { setBusy(null); setError(err); return; }
    }
    setBusy(null);
    onSaved();
    onClose();
  };

  const seg = (active: boolean) => `px-2.5 py-1.5 rounded-md text-xs font-semibold ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-[80] sm:p-4" onClick={() => !busy && onClose()}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl p-5 max-h-[94vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800">Label {photos.length > 1 ? `${photos.length} photos` : 'photo'}</h2>
          <button onClick={onClose} disabled={!!busy} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        {preview && <img src={preview} alt="Label preview" className="w-full rounded-xl border border-slate-200" />}

        {photos.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={fromStage} onChange={(e) => setFromStage(e.target.checked)} className="w-4 h-4 rounded" />
            Use each photo's own stage tag as its label
          </label>
        )}
        {!fromStage && (
          <div>
            <label htmlFor="label-text" className="form-label">Label text</label>
            <input id="label-text" value={label.text} onChange={(e) => setLabel({ ...label, text: e.target.value })} className="form-input" placeholder="e.g. Follow-up – 6 weeks" />
            <button type="button" onClick={() => setLabel({ ...label, text: stageLabel(first.stage, first.stage_detail) })} className="text-xs font-semibold text-sky-600 mt-1">Fill from stage tag</button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <p className="form-label">Position</p>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">{CORNERS.map((c) => <button key={c.v} type="button" onClick={() => setLabel({ ...label, corner: c.v })} className={seg(label.corner === c.v)} aria-label={`Corner ${c.v}`}>{c.label}</button>)}</div>
          </div>
          <div>
            <p className="form-label">Size</p>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">{(['s', 'm', 'l'] as const).map((s) => <button key={s} type="button" onClick={() => setLabel({ ...label, size: s })} className={seg(label.size === s)}>{s.toUpperCase()}</button>)}</div>
          </div>
          <div>
            <p className="form-label">Colour</p>
            <div className="flex gap-2">{COLORS.map((c) => <button key={c} type="button" onClick={() => setLabel({ ...label, color: c })} className={`w-7 h-7 rounded-full border-2 ${label.color === c ? 'border-sky-500' : 'border-slate-200'}`} style={{ backgroundColor: c }} aria-label={`Colour ${c}`} />)}</div>
          </div>
          <div>
            <p className="form-label">Background</p>
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
              <button type="button" onClick={() => setLabel({ ...label, background: 'box' })} className={seg(label.background === 'box')}>Box</button>
              <button type="button" onClick={() => setLabel({ ...label, background: 'none' })} className={seg(label.background === 'none')}>None</button>
            </div>
          </div>
        </div>

        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex gap-2">
          <button onClick={() => save(false)} disabled={!!busy} className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-sky-600 text-white font-semibold hover:bg-sky-700 disabled:opacity-60">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {busy || 'Save presentation copy'}
          </button>
          {photos.some((p) => p.presentation_path) && (
            <button onClick={() => save(true)} disabled={!!busy} className="btn-secondary">Remove label</button>
          )}
        </div>
        <p className="text-xs text-slate-400">The archived clean photo is not changed — the label goes on a separate presentation copy.</p>
      </div>
    </div>
  );
}
