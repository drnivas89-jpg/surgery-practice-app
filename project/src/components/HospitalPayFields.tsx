import { Wallet } from 'lucide-react';
import type { PayForm } from '@/lib/payForm';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "How does this hospital pay you?" — used when adding and when editing a hospital. */
export default function HospitalPayFields({ value, onChange, isGovernment, idPrefix }: { value: PayForm; onChange: (v: PayForm) => void; isGovernment: boolean; idPrefix: string }) {
  const toggle = (key: 'salary' | 'opFees' | 'procedureFees', label: string, hint: string) => (
    <label className="flex items-start gap-3 py-2 cursor-pointer">
      <input type="checkbox" checked={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.checked })} className="mt-0.5 w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500" />
      <span>
        <span className="block text-sm font-medium text-slate-700">{label}</span>
        <span className="block text-xs text-slate-400">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="rounded-xl border border-slate-200 p-3 space-y-2">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><Wallet className="w-4 h-4 text-sky-500" /> How does this hospital pay you?</p>
      {isGovernment ? (
        <p className="text-xs text-slate-500">Government hospital: monthly salary only. All leave is paid except Loss of pay; holiday duty earns COL.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {toggle('salary', 'Monthly salary', 'Day salary = salary ÷ days in the month. 1 week off a week is paid; any other day off is loss of pay. A week worked all 7 days adds a day\'s pay.')}
          {toggle('opFees', 'OP fees', 'Fees entered for OP / opinion patients and daily OP fees.')}
          {toggle('procedureFees', 'Procedure fees', 'Fees for surgeries and procedures.')}
        </div>
      )}
      {(isGovernment || value.salary) && (
        <div>
          <label htmlFor={`${idPrefix}-salary`} className="block text-sm font-medium text-slate-600 mb-1.5">Monthly salary (INR)</label>
          <input id={`${idPrefix}-salary`} type="number" inputMode="decimal" min="0" step="1" value={value.monthlySalary}
            onChange={(e) => onChange({ ...value, monthlySalary: e.target.value })} className="form-input" placeholder="e.g. 60000" />
        </div>
      )}
      {!isGovernment && (
        <div>
          <label htmlFor={`${idPrefix}-weekoff`} className="block text-sm font-medium text-slate-600 mb-1.5">Weekly off day</label>
          <select id={`${idPrefix}-weekoff`} value={value.weeklyOffDay} onChange={(e) => onChange({ ...value, weeklyOffDay: Number(e.target.value) })} className="form-input">
            {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
          <p className="text-xs text-slate-400 mt-1">Shown as a holiday, not a missing day. Work on this day counts as extra duty.</p>
        </div>
      )}
    </div>
  );
}
