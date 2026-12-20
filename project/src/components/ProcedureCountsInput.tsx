import { useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { assignedCount, PROCEDURE_COUNT_FIELDS, ProcedureCountsForm } from '@/lib/procedureCounts';
import { categorizeSurgery, SurgeryCategory } from '@/lib/hospitalSummary';

interface Props {
  value: ProcedureCountsForm;
  onChange: (v: ProcedureCountsForm) => void;
  idPrefix: string;
  /** When given, shows how many procedures that day are already counted from surgical case entries. */
  hospitalId?: string;
  date?: string;
}

/** Surgical case entries at one hospital on one date, by category. */
function useCaseCounts(hospitalId?: string, date?: string) {
  const [counts, setCounts] = useState<Partial<Record<SurgeryCategory, number>> | null>(null);
  useEffect(() => {
    setCounts(null);
    if (!hospitalId || !date) return;
    let cancelled = false;
    supabase.from('surgeries').select('procedure_category, surgery_type, patient:patients(hospital_id)').eq('surgery_date', date)
      .then(({ data }) => {
        if (cancelled) return;
        const c: Partial<Record<SurgeryCategory, number>> = {};
        (data || []).forEach((s) => {
          const p = (s as unknown as { patient: { hospital_id: string } | null }).patient;
          if (p?.hospital_id !== hospitalId) return;
          const cat = categorizeSurgery(s as { procedure_category: string | null; surgery_type: string | null });
          c[cat] = (c[cat] || 0) + 1;
        });
        setCounts(c);
      });
    return () => { cancelled = true; };
  }, [hospitalId, date]);
  return counts;
}

// Extra procedures for the day (not entered as separate surgical cases).
// Case entries are counted automatically and shown above, so nothing is
// counted twice: type only what isn't a case entry.
export default function ProcedureCountsInput({ value, onChange, idPrefix, hospitalId, date }: Props) {
  const total = parseInt(value.total, 10) || 0;
  const assigned = assignedCount(value);
  const open = total > 0 || assigned > 0;
  const fromCases = useCaseCounts(hospitalId, date);
  const caseTotal = fromCases ? Object.values(fromCases).reduce((s, v) => s + (v || 0), 0) : 0;

  const setTotal = (t: string) => {
    const n = parseInt(t, 10) || 0;
    // A single procedure type is the common case: if exactly one box is
    // filled, keep it in step with the total.
    const filled = PROCEDURE_COUNT_FIELDS.filter(({ key }) => value.split[key].trim() !== '');
    const split = filled.length === 1 && n > 0 ? { ...value.split, [filled[0].key]: String(n) } : value.split;
    onChange({ ...value, total: t, split });
  };

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-3">
      {caseTotal > 0 && (
        <p className="text-xs rounded-lg bg-violet-50 text-violet-800 px-2.5 py-2 flex items-start gap-1.5">
          <ClipboardCheck className="w-4 h-4 flex-shrink-0" />
          <span>
            <strong>{caseTotal} from case entries</strong> ({(Object.entries(fromCases!) as [string, number][]).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(', ')}) — already counted.
            Add below only procedures you didn't enter as surgical cases.
          </span>
        </p>
      )}
      <div>
        <label htmlFor={`${idPrefix}-proc-total`} className="block text-sm font-medium text-slate-600 mb-1.5">
          {caseTotal > 0 ? 'Other procedures (not entered as cases)' : 'Number of procedures'}
        </label>
        <input
          id={`${idPrefix}-proc-total`} type="number" inputMode="numeric" min="0" step="1"
          value={value.total} onChange={(e) => setTotal(e.target.value)}
          className="form-input" placeholder="0"
        />
      </div>
      {open && (
        <div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PROCEDURE_COUNT_FIELDS.map(({ key, label }) => (
              <div key={key}>
                <label htmlFor={`${idPrefix}-${key}`} className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
                <input
                  id={`${idPrefix}-${key}`} type="number" inputMode="numeric" min="0" step="1"
                  value={value.split[key]}
                  onChange={(e) => onChange({ ...value, split: { ...value.split, [key]: e.target.value } })}
                  className="form-input py-2" placeholder="0"
                />
              </div>
            ))}
          </div>
          <p className={`text-xs mt-1.5 ${assigned === total ? 'text-emerald-600' : 'text-amber-600'}`}>
            {assigned === total ? `All ${total} procedure${total === 1 ? '' : 's'} assigned.` : `${assigned} of ${total} assigned — split the total across the boxes.`}
          </p>
        </div>
      )}
      {(caseTotal > 0 || total > 0 || value.fees) && (
        <div>
          <label htmlFor={`${idPrefix}-proc-fees`} className="block text-sm font-medium text-slate-600 mb-1.5">Procedure fees (INR)</label>
          <input
            id={`${idPrefix}-proc-fees`} type="number" inputMode="decimal" min="0" step="0.01"
            value={value.fees} onChange={(e) => onChange({ ...value, fees: e.target.value })}
            className="form-input" placeholder="0"
          />
          <p className="text-xs text-slate-400 mt-1">Kept apart from OP fees, so each hospital's pay type is counted correctly.</p>
        </div>
      )}
      {(caseTotal > 0 || total > 0) && (
        <p className="text-xs text-slate-500">Day's total: <strong className="text-slate-700">{caseTotal + total}</strong> procedure{caseTotal + total === 1 ? '' : 's'}</p>
      )}
    </div>
  );
}
