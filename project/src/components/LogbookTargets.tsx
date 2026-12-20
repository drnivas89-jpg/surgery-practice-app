import { useMemo, useState } from 'react';
import { Plus, Target, Trash2 } from 'lucide-react';
import type { Surgery } from '@/lib/types';
import { useUserSettings } from '@/lib/leaveBalance';
import { targetProgress } from '@/lib/logbookTargets';

// Optional: target numbers per procedure type, with progress bars.
export default function LogbookTargets({ surgeries }: { surgeries: Surgery[] }) {
  const { settings, patch, available } = useUserSettings();
  const targets = useMemo(() => settings.logbookTargets || [], [settings.logbookTargets]);
  const progress = useMemo(() => targetProgress(surgeries, targets), [surgeries, targets]);
  const [match, setMatch] = useState('');
  const [target, setTarget] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseInt(target, 10);
    if (!match.trim() || !(n > 0)) { setError('Enter the procedure and a target number.'); return; }
    const err = await patch({ logbookTargets: [...targets, { match: match.trim(), target: n }] });
    if (err) { setError(err); return; }
    setMatch(''); setTarget(''); setAdding(false); setError(null);
  };
  const remove = (i: number) => patch({ logbookTargets: targets.filter((_, j) => j !== i) });

  if (!available) return null;
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-medium text-slate-600 flex items-center gap-1.5"><Target className="w-4 h-4 text-violet-500" /> Logbook targets <span className="text-xs text-slate-400 font-normal">(optional)</span></p>
        {!adding && <button onClick={() => setAdding(true)} className="flex items-center gap-1 text-sm font-medium text-violet-600"><Plus className="w-4 h-4" /> Add target</button>}
      </div>
      {progress.length === 0 && !adding && <p className="text-xs text-slate-400">Set a number to aim for, e.g. 50 hernias or 100 Major cases. Progress counts every case in the logbook.</p>}
      <div className="space-y-3">
        {progress.map((p, i) => {
          const total = p.done + p.assisted;
          const pct = Math.min(100, Math.round((total / p.target) * 100));
          return (
            <div key={`${p.match}-${i}`}>
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700 capitalize">{p.match}</span>
                <span className="flex items-center gap-2 text-slate-500 tabular-nums">
                  {total} / {p.target}{p.assisted ? <span className="text-xs text-slate-400">({p.done} done, {p.assisted} assisted)</span> : null}
                  <button onClick={() => remove(i)} className="p-0.5 text-slate-300 hover:text-red-500" aria-label={`Remove target ${p.match}`}><Trash2 className="w-3.5 h-3.5" /></button>
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <div className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-500' : 'bg-violet-500'}`} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      {adding && (
        <form onSubmit={add} className="flex flex-wrap gap-2 mt-3">
          <input aria-label="Procedure or category" value={match} onChange={(e) => setMatch(e.target.value)} placeholder="e.g. hernia, thyroidectomy, Major" className="form-input py-2 text-sm flex-1 min-w-[10rem]" autoFocus />
          <input aria-label="Target number" type="number" min="1" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target" className="form-input py-2 text-sm w-24" />
          <button type="submit" className="px-3 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold">Save</button>
          <button type="button" onClick={() => { setAdding(false); setError(null); }} className="px-3 py-2 rounded-lg text-sm text-slate-500">Cancel</button>
          {error && <p className="w-full text-xs text-red-600">{error}</p>}
        </form>
      )}
    </div>
  );
}
