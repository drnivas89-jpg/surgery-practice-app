import { useCallback, useEffect, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import { X, ChevronLeft, ChevronRight, Download, Columns2, Images } from 'lucide-react';
import ZoomPan from './ZoomPan';

export interface GalleryImage {
  url: string;
  caption: string;
  fileName: string;
}

async function download(img: GalleryImage) {
  try {
    const blob = await (await fetch(img.url)).blob();
    saveAs(blob, img.fileName);
  } catch {
    window.open(img.url, '_blank', 'noopener');
  }
}

// Full-screen viewer for case photos: step through, compare any photo
// side by side with the first one (e.g. pre-op vs post-op), download.
export interface GalleryAction { label: string; icon: typeof X; onClick: (index: number) => void }

export default function ImageGallery({ images, startIndex = 0, onClose, actions }: { images: GalleryImage[]; startIndex?: number; onClose: () => void; actions?: GalleryAction[] }) {
  const [menu, setMenu] = useState(false);
  const [index, setIndex] = useState(startIndex);
  const [compare, setCompare] = useState(false);
  const [compareWith, setCompareWith] = useState(0);
  const [busy, setBusy] = useState(false);

  const prev = useCallback(() => setIndex((i) => (i - 1 + images.length) % images.length), [images.length]);
  const next = useCallback(() => setIndex((i) => (i + 1) % images.length), [images.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, prev, next]);

  const downloadAll = async () => {
    setBusy(true);
    for (const img of images) await download(img);
    setBusy(false);
  };

  const current = images[index];
  const other = images[compareWith];

  // Fit the photo to the space, then pinch / double-tap to zoom.
  const area = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [loaded, setNatural] = useState<{ url: string; w: number; h: number } | null>(null);
  const natural = loaded?.url === current.url ? loaded : null;
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [compare]);
  const fitted = natural && size.w > 0 ? (() => {
    const s = Math.min((size.w - 8) / natural.w, (size.h - 40) / natural.h, 1.5);
    return s > 0 ? { w: natural.w * s, h: natural.h * s } : null;
  })() : null;
  // Labelled buttons (label under the icon on phones), so Edit / Label are easy to find.
  const btn = 'inline-flex flex-col sm:flex-row items-center gap-0.5 sm:gap-1.5 rounded-lg px-2 sm:px-3 py-1.5 sm:py-2 text-[10px] sm:text-sm font-medium text-white/90 hover:bg-white/10 transition disabled:opacity-40 min-w-[44px]';

  // Swipe left / right to change photo (when not zoomed in).
  const swipe = useRef<{ x: number; y: number; id: number; multi: boolean } | null>(null);
  const onSwipeDown = (e: React.PointerEvent) => {
    if (swipe.current) { swipe.current.multi = true; return; }
    swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId, multi: false };
  };
  const onSwipeUp = (e: React.PointerEvent) => {
    const sw = swipe.current;
    swipe.current = null;
    if (!sw || sw.id !== e.pointerId) return;
    if (sw.multi || images.length < 2) return;
    const dx = e.clientX - sw.x;
    if (Math.abs(dx) > 70 && Math.abs(e.clientY - sw.y) < 60) (dx < 0 ? next : prev)();
  };
  const [hint, setHint] = useState(true);
  useEffect(() => { const t = window.setTimeout(() => setHint(false), 3500); return () => window.clearTimeout(t); }, []);

  return (
    <div className="keep-dark fixed inset-0 z-[70] bg-slate-950/95 flex flex-col" role="dialog" aria-label="Photo viewer">
      {menu && actions && (
        <div className="fixed inset-0 z-[80] bg-black/50 flex items-end sm:items-center justify-center" onClick={() => setMenu(false)}>
          <div className="w-full sm:max-w-xs bg-slate-900 rounded-t-3xl sm:rounded-2xl p-3 space-y-1" onClick={(e) => e.stopPropagation()}>
            {actions.map((a) => (
              <button key={a.label} onClick={() => { setMenu(false); a.onClick(index); }} className="w-full flex items-center gap-3 rounded-xl px-4 py-3 text-left text-white hover:bg-white/10">
                <a.icon className="w-5 h-5" /> {a.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex items-center gap-1 px-3 py-2 text-white" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.5rem)' }}>
        <p className="text-sm text-white/70 px-1 sm:px-2 flex-1 truncate">{index + 1}/{images.length}</p>
        {images.length > 1 && (
          <button onClick={() => setCompare(!compare)} className={`${btn} ${compare ? 'bg-white/15' : ''}`} aria-pressed={compare}>
            <Columns2 className="w-4 h-4" /> <span>Compare</span>
          </button>
        )}
        {actions?.map((a) => (
          <button key={a.label} onClick={() => a.onClick(index)} className={btn}><a.icon className="w-4 h-4" /> <span>{a.label}</span></button>
        ))}
        <button onClick={() => download(current)} className={btn}><Download className="w-4 h-4" /> <span>Save</span></button>
        {images.length > 1 && (
          <button onClick={downloadAll} disabled={busy} className={btn}><Images className="w-4 h-4" /> <span>{busy ? 'Saving…' : 'Save all'}</span></button>
        )}
        <button onClick={onClose} className={btn} aria-label="Close"><X className="w-5 h-5" /></button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center gap-3 px-3 relative">
        {images.length > 1 && (
          <button onClick={prev} className="absolute left-2 z-30 p-2 rounded-full bg-black/40 text-white hover:bg-white/20" aria-label="Previous"><ChevronLeft className="w-6 h-6" /></button>
        )}
        {compare ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full h-full py-2">
            {[{ img: other, label: 'Left' }, { img: current, label: 'Right' }].map(({ img, label }) => (
              <figure key={label} className="flex flex-col items-center justify-center min-h-0">
                <img src={img.url} alt={img.caption} className="max-h-[38vh] sm:max-h-[72vh] max-w-full object-contain rounded-lg" />
                <figcaption className="text-xs text-white/70 mt-2 text-center">{img.caption}</figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <figure ref={area} onPointerDown={onSwipeDown} onPointerUp={onSwipeUp} onPointerCancel={() => { swipe.current = null; }}
            className="relative flex flex-col items-center justify-center w-full h-full min-h-0 overflow-hidden py-2"
            onContextMenu={actions?.length ? (e) => { e.preventDefault(); setMenu(true); } : undefined}>
            {natural && fitted ? (
              <ZoomPan key={current.url} width={fitted.w} height={fitted.h} panWithOneFinger>
                <img src={current.url} alt={current.caption} className="w-full h-full rounded-lg select-none" draggable={false} />
              </ZoomPan>
            ) : (
              <img src={current.url} alt="" className="max-h-[70vh] max-w-full object-contain opacity-0 absolute" onLoad={(e) => setNatural({ url: current.url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
            )}
            <figcaption className="text-sm text-white/80 mt-3 text-center">{current.caption}</figcaption>
            {hint && natural && <p className="pointer-events-none absolute top-3 inset-x-0 mx-auto w-fit rounded-full bg-black/60 px-3 py-1 text-[11px] text-white/90">Pinch with two fingers to zoom · double-tap · swipe for next</p>}
          </figure>
        )}
        {images.length > 1 && (
          <button onClick={next} className="absolute right-2 z-30 p-2 rounded-full bg-black/40 text-white hover:bg-white/20" aria-label="Next"><ChevronRight className="w-6 h-6" /></button>
        )}
      </div>

      {images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto px-3 py-3 justify-center" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}>
          {images.map((img, i) => (
            <button
              key={img.url}
              onClick={() => (compare ? setCompareWith(i) : setIndex(i))}
              className={`flex-shrink-0 rounded-lg overflow-hidden ring-2 transition ${i === index ? 'ring-sky-400' : compare && i === compareWith ? 'ring-amber-400' : 'ring-transparent opacity-60 hover:opacity-100'}`}
              aria-label={compare ? `Compare with photo ${i + 1}` : `Show photo ${i + 1}`}
            >
              <img src={img.url} alt="" className="w-14 h-14 object-cover" />
            </button>
          ))}
        </div>
      )}
      {compare && <p className="text-center text-[11px] text-white/50 pb-2">Tap a thumbnail to choose the left photo · arrows change the right photo</p>}
    </div>
  );
}
