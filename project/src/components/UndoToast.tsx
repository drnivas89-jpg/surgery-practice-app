import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2, X } from 'lucide-react';
import { BinEntry, BINNED_EVENT, restoreFromBin } from '@/lib/recycleBin';

// "Deleted … — Undo" for 8 seconds after anything goes to the recycle bin.
export default function UndoToast({ onRestored }: { onRestored: () => void }) {
  const [entry, setEntry] = useState<BinEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const on = (e: Event) => {
      setEntry((e as CustomEvent<BinEntry>).detail);
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setEntry(null), 8000);
    };
    window.addEventListener(BINNED_EVENT, on);
    return () => { window.removeEventListener(BINNED_EVENT, on); if (timer.current) window.clearTimeout(timer.current); };
  }, []);

  if (!entry) return null;
  const undo = async () => {
    setBusy(true);
    const { error } = await restoreFromBin(entry);
    setBusy(false);
    setEntry(null);
    if (error) alert(`Could not undo: ${error}. It is still in the Recycle bin.`);
    else onRestored();
  };

  return (
    <div className="fixed bottom-24 lg:bottom-24 inset-x-4 lg:left-auto lg:right-6 lg:w-96 z-[60] flex justify-center" role="status">
      <div className="keep-dark flex items-center gap-3 rounded-2xl bg-slate-900 text-white px-4 py-3 shadow-2xl w-full">
        <Trash2 className="w-4 h-4 text-slate-400 flex-shrink-0" />
        <p className="flex-1 min-w-0 text-sm truncate">Deleted {entry.label}</p>
        <button onClick={undo} disabled={busy} className="inline-flex items-center gap-1 text-sm font-semibold text-sky-300 hover:text-sky-200"><RotateCcw className="w-4 h-4" /> Undo</button>
        <button onClick={() => setEntry(null)} className="p-1 text-slate-400 hover:text-white" aria-label="Dismiss"><X className="w-4 h-4" /></button>
      </div>
    </div>
  );
}
