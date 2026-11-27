import { assignedCount, PROCEDURE_COUNT_FIELDS, ProcedureCountsForm } from '@/lib/procedureCounts';

interface Props {
  value: ProcedureCountsForm;
  onChange: (v: ProcedureCountsForm) => void;
  idPrefix: string;
}

// "Number of procedures" box; once a number is entered, the Major / Minor /
// Bedside / Endoscopy boxes open to split it.
export default function ProcedureCountsInput({ value, onChange, idPrefix }: Props) {
  const total = parseInt(value.total, 10) || 0;
  const assigned = assignedCount(value);
  const open = total > 0 || assigned > 0;

  const setTotal = (t: string) => {
    const n = parseInt(t, 10) || 0;
    // A single procedure type is the common case: if exactly one box is
    // filled, keep it in step with the total.
    const filled = PROCEDURE_COUNT_FIELDS.filter(({ key }) => value.split[key].trim() !== '');
    const split = filled.length === 1 && n > 0 ? { ...value.split, [filled[0].key]: String(n) } : value.split;
    onChange({ total: t, split });
  };

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-3">
      <div>
        <label htmlFor={`${idPrefix}-proc-total`} className="block text-sm font-medium text-slate-600 mb-1.5">Number of procedures</label>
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
    </div>
  );
}
