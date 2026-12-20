import { useRef } from 'react';

// Long press (phone) or right-click (computer) on an element. A short tap
// still runs onTap; moving the finger cancels (so scrolling never triggers it).
export function useLongPress<T>(onLongPress: (item: T) => void, onTap?: (item: T) => void, ms = 500) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const clear = () => { if (timer.current) window.clearTimeout(timer.current); timer.current = null; };

  return (item: T) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      fired.current = false;
      start.current = { x: e.clientX, y: e.clientY };
      clear();
      timer.current = window.setTimeout(() => {
        fired.current = true;
        if (navigator.vibrate) try { navigator.vibrate(15); } catch { /* not supported */ }
        onLongPress(item);
      }, ms);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 10) clear();
    },
    onPointerUp: clear,
    onPointerLeave: clear,
    onPointerCancel: clear,
    onClick: (e: React.MouseEvent) => {
      if (fired.current) { e.preventDefault(); e.stopPropagation(); fired.current = false; return; }
      onTap?.(item);
    },
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); clear(); fired.current = false; onLongPress(item); },
  });
}
