import { useState } from 'react';
import { Plus, Receipt, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { moveToBin, binParts } from '@/lib/recycleBin';
import { EXPENSE_CATEGORIES, Expense, Hospital } from '@/lib/types';
import { formatCurrency, formatDate, todayLocalDateStr } from '@/lib/helpers';

interface Props {
  expenses: Expense[];
  hospitals: Hospital[];
  available: boolean; // table exists (migration applied)
  selectedMonth: string; // 'all' or yyyy-mm
  onChanged: () => void;
}

// Professional expenses: conferences, CME, instruments, travel, indemnity
// insurance… so net income can be worked out.
export default function ExpensesPanel({ expenses, hospitals, available, selectedMonth, onChanged }: Props) {
  const [show, setShow] = useState(false);
  const [date, setDate] = useState(todayLocalDateStr());
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [hospitalId, setHospitalId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const rows = expenses.filter((e) => selectedMonth === 'all' || e.expense_date.startsWith(selectedMonth));
  const total = rows.reduce((s, e) => s + Number(e.amount || 0), 0);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amt = parseFloat(amount);
    if (!(amt > 0)) { setError('Enter the amount.'); return; }
    const { error } = await supabase.from('expenses').insert({ expense_date: date, category, description: description.trim(), amount: amt, hospital_id: hospitalId || null });
    if (error) { setError(error.message); return; }
    setShow(false); setDescription(''); setAmount(''); setHospitalId('');
    onChanged();
  };

  const remove = async (x: Expense) => {
    if (!confirm(`Delete this expense (${formatCurrency(x.amount)})? It goes to the recycle bin for 30 days.`)) return;
    const { error } = await moveToBin('expense', `Expense: ${x.category} ${formatCurrency(x.amount)}`, binParts.row('expenses', x.id));
    if (error) { alert(error); return; }
    onChanged();
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2"><Receipt className="w-4 h-4 text-slate-500" /><h2 className="font-semibold text-slate-700">Expenses</h2>
          {rows.length > 0 && <span className="text-xs text-slate-400">{formatCurrency(total)}</span>}
        </div>
        <button onClick={() => setShow(true)} disabled={!available} className="flex items-center gap-1.5 text-sm font-medium text-sky-600 hover:text-sky-700 disabled:opacity-40"><Plus className="w-4 h-4" /> Add expense</button>
      </div>
      {!available ? (
        <p className="text-sm text-slate-400 py-3 text-center">Expenses need the latest database update (20261221 migration).</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-400 py-3 text-center">No expenses recorded{selectedMonth !== 'all' ? ' for this month' : ''}.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-700">{x.category}{x.description ? <span className="font-normal text-slate-500"> · {x.description}</span> : null}</p>
                <p className="text-xs text-slate-400">{formatDate(x.expense_date)}{x.hospital_id ? ` · ${hospitals.find((h) => h.id === x.hospital_id)?.name || ''}` : ''}</p>
              </div>
              <span className="text-sm font-semibold tabular-nums text-slate-800">{formatCurrency(x.amount)}</span>
              <button onClick={() => remove(x)} className="p-1 text-slate-300 hover:text-red-500" aria-label="Delete expense"><Trash2 className="w-4 h-4" /></button>
            </li>
          ))}
        </ul>
      )}

      {show && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4" onClick={() => setShow(false)}>
          <form onSubmit={save} className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-slate-800">Add expense</h2><button type="button" onClick={() => setShow(false)} className="text-slate-400"><X className="w-5 h-5" /></button></div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="exp-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date</label>
                <input id="exp-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="form-input" required />
              </div>
              <div>
                <label htmlFor="exp-amount" className="block text-sm font-medium text-slate-600 mb-1.5">Amount (INR)</label>
                <input id="exp-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="form-input" required autoFocus />
              </div>
            </div>
            <div>
              <label htmlFor="exp-cat" className="block text-sm font-medium text-slate-600 mb-1.5">Type</label>
              <select id="exp-cat" value={category} onChange={(e) => setCategory(e.target.value)} className="form-input">
                {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="exp-desc" className="block text-sm font-medium text-slate-600 mb-1.5">Details (optional)</label>
              <input id="exp-desc" value={description} onChange={(e) => setDescription(e.target.value)} className="form-input" placeholder="e.g. ASICON registration" />
            </div>
            <div>
              <label htmlFor="exp-hosp" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital (optional)</label>
              <select id="exp-hosp" value={hospitalId} onChange={(e) => setHospitalId(e.target.value)} className="form-input">
                <option value="">Not hospital-specific</option>
                {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700">Save</button>
          </form>
        </div>
      )}
    </div>
  );
}
