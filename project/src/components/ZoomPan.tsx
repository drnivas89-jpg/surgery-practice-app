import { ReactNode, useCallback, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';

interface Props {
  /** Size the content is shown at when not zoomed (it should fit the screen). */
  width: number;
  height: number;
  children: ReactNode;
  /** Let ONE finger move the zoomed picture (for "move" mode). Two fingers always pinch/move. */
  panWithOneFinger?: boolean;
  /** Called when a two-finger gesture starts, so the screen can cancel a half-drawn box. */
  onGesture?: () => void;
  /** Hide the +/−/fit buttons. */
  hideControls?: boolean;
}

interface T { s: number; x: number; y: number }
const MAX = 6;

/**
 * Two-finger pinch to zoom and move, double-tap to zoom in/out, mouse wheel,
 * and +/−/fit buttons. One finger is left to the content (drawing boxes,
 * arrows…) unless panWithOneFinger is set. Child coordinates stay correct
 * because they use getBoundingClientRect(), which includes the zoom.
 */
export default function ZoomPan({ width, height, children, panWithOneFinger, onGesture, hideControls }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [t, setT] = useState<T>({ s: 1, x: 0, y: 0 });
  const tRef = useRef(t);
  tRef.current = t;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<null | { kind: 'pinch' | 'pan'; startDist: number; startMid: { x: number; y: number }; start: T }>(null);
  const tap = useRef<{ time: number; x: number; y: number } | null>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);

  const clamp = useCallback((n: T): T => {
    const s = Math.min(MAX, Math.max(1, n.s));
    return { s, x: Math.min(0, Math.max(width * (1 - s), n.x)), y: Math.min(0, Math.max(height * (1 - s), n.y)) };
  }, [width, height]);

  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const zoomAt = (p: { x: number; y: number }, s: number) => {
    const cur = tRef.current;
    const cx = (p.x - cur.x) / cur.s;
    const cy = (p.y - cur.y) / cur.s;
    setT(clamp({ s, x: p.x - cx * s, y: p.y - cy * s }));
  };

  const pts = () => [...pointers.current.values()];
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-zoom-controls]')) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 1) { downAt.current = p; moved.current = false; }
    if (pointers.current.size === 2) {
      const [a, b] = pts();
      gesture.current = { kind: 'pinch', startDist: Math.max(1, dist(a, b)), startMid: mid(a, b), start: tRef.current };
      onGesture?.();
      e.stopPropagation();
      box.current?.setPointerCapture(e.pointerId);
    } else if (pointers.current.size === 1 && panWithOneFinger && tRef.current.s > 1) {
      gesture.current = { kind: 'pan', startDist: 1, startMid: p, start: tRef.current };
      e.stopPropagation();
      box.current?.setPointerCapture(e.pointerId);
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (downAt.current && dist(p, downAt.current) > 8) moved.current = true;
    const g = gesture.current;
    if (!g) return;
    e.stopPropagation();
    if (g.kind === 'pinch' && pointers.current.size >= 2) {
      const [a, b] = pts();
      const s = g.start.s * (dist(a, b) / g.startDist);
      const m = mid(a, b);
      // Keep the point under the fingers where it was when the pinch began.
      const cx = (g.startMid.x - g.start.x) / g.start.s;
      const cy = (g.startMid.y - g.start.y) / g.start.s;
      setT(clamp({ s, x: m.x - cx * Math.min(MAX, Math.max(1, s)), y: m.y - cy * Math.min(MAX, Math.max(1, s)) }));
    } else if (g.kind === 'pan') {
      setT(clamp({ ...g.start, x: g.start.x + p.x - g.startMid.x, y: g.start.y + p.y - g.startMid.y }));
    }
  };

  const onUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const wasGesture = !!gesture.current;
    const p = pointers.current.get(e.pointerId) || local(e);
    pointers.current.delete(e.pointerId);
    if (wasGesture) e.stopPropagation();
    if (pointers.current.size < 2 && gesture.current?.kind === 'pinch') gesture.current = null;
    if (pointers.current.size === 0) {
      if (gesture.current?.kind === 'pan') gesture.current = null;
      // Double-tap: zoom in where tapped, or back to the whole photo.
      if (!wasGesture && !moved.current) {
        const now = Date.now();
        if (tap.current && now - tap.current.time < 320 && dist(p, tap.current) < 30) {
          if (tRef.current.s > 1.05) setT({ s: 1, x: 0, y: 0 });
          else zoomAt(p, 2.5);
          tap.current = null;
        } else {
          tap.current = { time: now, x: p.x, y: p.y };
        }
      }
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    const p = local(e);
    zoomAt(p, tRef.current.s * (1 - e.deltaY * 0.0015));
  };

  const center = { x: width / 2, y: height / 2 };
  const btn = 'w-9 h-9 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 backdrop-blur-sm';

  return (
    <div
      ref={box}
      className="relative"
      style={{ width, height, touchAction: 'none' }}
      onPointerDownCapture={onDown}
      onPointerMoveCapture={onMove}
      onPointerUpCapture={onUp}
      onPointerCancelCapture={onUp}
      onWheel={onWheel}
    >
      <div style={{ width, height, transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`, transformOrigin: '0 0', willChange: 'transform' }}>
        {children}
      </div>
      {!hideControls && (
        <div data-zoom-controls className="absolute right-2 bottom-2 z-20 flex flex-col gap-1.5" onPointerDownCapture={(e) => e.stopPropagation()}>
          <button type="button" onClick={() => zoomAt(center, tRef.current.s * 1.5)} className={btn} aria-label="Zoom in"><Plus className="w-4 h-4" /></button>
          <button type="button" onClick={() => zoomAt(center, tRef.current.s / 1.5)} className={btn} aria-label="Zoom out"><Minus className="w-4 h-4" /></button>
          {t.s > 1.01 && <button type="button" onClick={() => setT({ s: 1, x: 0, y: 0 })} className={btn} aria-label="Fit to screen"><Maximize2 className="w-4 h-4" /></button>}
        </div>
      )}
      {t.s > 1.01 && <span className="absolute left-2 top-2 z-20 rounded-full bg-black/55 text-white text-[11px] px-2 py-0.5 pointer-events-none">{Math.round(t.s * 100)}%</span>}
    </div>
  );
}
