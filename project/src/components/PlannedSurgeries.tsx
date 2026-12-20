import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, Check, CheckCircle2, Minus, Pencil, Plus, Trash2, X, XCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { moveToBin, binParts } from '@/lib/recycleBin';
import { Hospital, PlannedSurgery, PREOP_CHECKLIST } from '@/lib/types';
import { formatDate, todayLocalDateStr } from '@/lib/helpers';
import { cycleItem, defaultChecklist, missingPreop } from '@/lib/planned';
import { daysBetween } from '@/lib/alerts';

type Draft = Omit<PlannedSurgery, 'id' | 'user_id' | 'created_at'> & { id?: string };
const emptyDraft = (): Draft => ({ hospital_id: null, patient_id: null, patient_name: '', procedure_name: '', planned_date: todayLocalDateStr(), checklist: defaultChecklist(), notes: '', status: 'planned' });

function ChecklistChips({ value, onChange }: { value: PlannedSurgery['checklist']; onChange?: (v: PlannedSurgery['checklist']) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PREOP_CHECKLIST.map(({ key, label }) => {
        const v = value?.[key];
        const style = v === true ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : v === false ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-slate-50 text-slate-400 ring-slate-200 line-through';
        const Icon = v === true ? Check : v === false ? XCircle : Minus;
        const chip = <span className="flex items-center gap-1"><Icon className="w-3 h-3" />{label}</span>;
        return onChange ? (
          <button key={key} type="button" onClick={() => onChange({ ...value, [key]: cycleItem(v) })}
            className={`text-xs font-medium px-2.5 py-1.5 rounded-full ring-1 ring-inset transition ${style}`}
            title="Tap: needed → done → not needed">{chip}</button>
        ) : <span key={key} className={`text-[11px] font-medium px-2 py-1 rounded-full ring-1 ring-inset ${style}`}>{chip}</span>;
      })}
    </div>
  );
}

// Booked cases with an optional pre-op checklist. The Dashboard warns the day
// before (and on the day) if anything is still missing.
export default function PlannedSurgeries() {
  const [rows, setRows] = useState<PlannedSurgery[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayLocalDateStr();

  const load = async () => {
    const [{ data, error }, { data: h }] = await Promise.all([
      supabase.from('planned_surgeries').select('*').order('planned_date', { ascending: true }),
      supabase.from('hospitals').select('*').order('name'),
    ]);
    setAvailable(!error);
    setRows((data || []) as PlannedSurgery[]);
    setHospitals(h || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const upcoming = useMemo(() => rows.filter((r) => r.status === 'planned' && (!r.planned_date || r.planned_date >= today)), [rows, today]);
  const past = useMemo(() => rows.filter((r) => !upcoming.includes(r)).reverse(), [rows, upcoming]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    if (!draft.patient_name.trim() && !draft.procedure_name.trim()) { setError('Enter the patient or the procedure.'); return; }
    const { id, ...rest } = draft;
    const payload = { ...rest, patient_name: rest.patient_name.trim(), procedure_name: rest.procedure_name.trim(), planned_date: rest.planned_date || null };
    const { error } = id ? await supabase.from('planned_surgeries').update(payload).eq('id', id) : await supabase.from('planned_surgeries').insert(payload);
    if (error) { setError(error.message); return; }
    setDraft(null); setError(null);
    load();
  };

  const setStatus = async (r: PlannedSurgery, status: PlannedSurgery['status']) => {
    await supabase.from('planned_surgeries').update({ status }).eq('id', r.id);
    load();
  };
  const toggleItem = async (r: PlannedSurgery, checklist: PlannedSurgery['checklist']) => {
    setRows((all) => all.map((x) => (x.id === r.id ? { ...x, checklist } : x)));
    await supabase.from('planned_surgeries').update({ checklist }).eq('id', r.id);
  };
  const remove = async (r: PlannedSurgery) => {
    if (!confirm('Delete this planned surgery?')) return;
    const { error } = await moveToBin('planned_surgery', `Planned: ${r.patient_name || r.procedure_name}`, binParts.row('planned_surgeries', r.id));
    if (error) { alert(error); return; }
    load();
  };

  const card = (r: PlannedSurgery) => {
    const missing = missingPreop(r);
    const d = r.planned_date ? daysBetween(today, r.planned_date) : null;
    const when = d === null ? 'No date' : d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d > 1 ? `in ${d} days` : formatDate(r.planned_date);
    return (
      <div key={r.id} className={`card p-4 ${r.status === 'planned' && missing.length && d !== null && d <= 1 ? 'ring-2 ring-rose-200' : ''}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-slate-800 truncate">{r.patient_name || 'Patient not named'}</p>
            <p className="text-sm text-slate-600 truncate">{r.procedure_name || '—'}</p>
            <p className="text-xs text-slate-400 mt-0.5">
              {r.planned_date ? formatDate(r.planned_date) : ''} · {when}{r.hospital_id ? ` · ${hospitals.find((h) => h.id === r.hospital_id)?.name || ''}` : ''}
              {r.status !== 'planned' && <span className={`ml-1 font-semibold ${r.status === 'done' ? 'text-emerald-600' : 'text-slate-500'}`}>· {r.status === 'done' ? 'Done' : 'Cancelled'}</span>}
            </p>
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <button onClick={() => { setError(null); setDraft({ ...r }); }} className="p-1.5 text-slate-400 hover:text-sky-600" aria-label="Edit"><Pencil className="w-4 h-4" /></button>
            <button onClick={() => remove(r)} className="p-1.5 text-slate-300 hover:text-red-500" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="mt-3"><ChecklistChips value={r.checklist} onChange={r.status === 'planned' ? (v) => toggleItem(r, v) : undefined} /></div>
        {r.notes && <p className="text-xs text-slate-500 mt-2">{r.notes}</p>}
        {r.status === 'planned' && (
          <div className="flex gap-2 mt-3">
            <button onClick={() => setStatus(r, 'done')} className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-lg bg-emerald-600 text-white"><CheckCircle2 className="w-3.5 h-3.5" /> Done</button>
            <button onClick={() => setStatus(r, 'cancelled')} className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-600">Cancel</button>
          </div>
        )}
      </div>
    );
  };

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" /></div>;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Planned surgeries</h1>
          <p className="text-slate-500 text-sm mt-0.5">Booked cases and an optional pre-op checklist</p>
        </div>
        <button onClick={() => { setError(null); setDraft(emptyDraft()); }} disabled={!available} className="btn-primary flex items-center gap-1.5 disabled:opacity-50"><Plus className="w-4 h-4" /> Plan surgery</button>
      </div>

      {!available ? (
        <div className="card p-6 text-center text-sm text-slate-500">Planned surgeries need the latest database update (20261221 migration).</div>
      ) : upcoming.length === 0 ? (
        <div className="card p-8 text-center">
          <CalendarClock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <p className="text-slate-500 text-sm">No surgeries planned. Tap “Plan surgery” to book one.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">{upcoming.map(card)}</div>
      )}
      <p className="text-xs text-slate-400">Checklist: tap an item to cycle needed (red) → done (green) → not needed (grey). The Dashboard warns the day before if anything is still red.</p>

      {past.length > 0 && (
        <div>
          <button onClick={() => setShowPast(!showPast)} className="text-sm font-semibold text-slate-600">{showPast ? 'Hide' : 'Show'} past and closed ({past.length})</button>
          {showPast && <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">{past.map(card)}</div>}
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4" onClick={() => setDraft(null)}>
          <form onSubmit={save} className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-xl space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-slate-800">{draft.id ? 'Edit planned surgery' : 'Plan surgery'}</h2><button type="button" onClick={() => setDraft(null)} className="text-slate-400"><X className="w-5 h-5" /></button></div>
            <div>
              <label htmlFor="pl-name" className="block text-sm font-medium text-slate-600 mb-1.5">Patient name</label>
              <input id="pl-name" value={draft.patient_name} onChange={(e) => setDraft({ ...draft, patient_name: e.target.value })} className="form-input" autoFocus />
            </div>
            <div>
              <label htmlFor="pl-proc" className="block text-sm font-medium text-slate-600 mb-1.5">Procedure</label>
              <input id="pl-proc" value={draft.procedure_name} onChange={(e) => setDraft({ ...draft, procedure_name: e.target.value })} className="form-input" placeholder="e.g. Laparoscopic cholecystectomy" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pl-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date</label>
                <input id="pl-date" type="date" value={draft.planned_date || ''} onChange={(e) => setDraft({ ...draft, planned_date: e.target.value })} className="form-input" />
              </div>
              <div>
                <label htmlFor="pl-hosp" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital</label>
                <select id="pl-hosp" value={draft.hospital_id || ''} onChange={(e) => setDraft({ ...draft, hospital_id: e.target.value || null })} className="form-input">
                  <option value="">—</option>
                  {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
              </div>
            </div>
            <div>
              <p className="block text-sm font-medium text-slate-600 mb-1.5">Pre-op checklist (optional)</p>
              <ChecklistChips value={draft.checklist} onChange={(checklist) => setDraft({ ...draft, checklist })} />
              <p className="text-[11px] text-slate-400 mt-1.5">Tap to cycle: needed → done → not needed.</p>
            </div>
            <div>
              <label htmlFor="pl-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <textarea id="pl-notes" rows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} className="form-input resize-none" />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700">Save</button>
          </form>
        </div>
      )}
    </div>
  );
}
