import { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Landmark, Plus, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { moveToBin, binParts } from '@/lib/recycleBin';
import type { Expense, Hospital, TdsEntry } from '@/lib/types';
import { formatCurrency, formatDate, todayLocalDateStr } from '@/lib/helpers';
import { fyLabel, fyStartYear, MonthFeeTally } from '@/lib/fees';
import type { MonthSalary } from '@/lib/salary';
import { buildIncomeStatement } from '@/lib/incomeStatement';

interface Props {
  hospitals: Hospital[];
  feeTally: MonthFeeTally[];
  salaries: MonthSalary[];
  expenses: Expense[];
  tds: TdsEntry[];
  available: boolean;
  onChanged: () => void;
}

const inr = (n: number) => `Rs ${Math.round(n).toLocaleString('en-IN')}`;

// Year-end income statement (April–March) for the tax return: salary and fees
// per hospital, TDS deducted by each hospital, expenses and net income.
export default function IncomeStatementPanel({ hospitals, feeTally, salaries, expenses, tds, available, onChanged }: Props) {
  const current = fyStartYear(todayLocalDateStr());
  const [fy, setFy] = useState(current);
  const [showTds, setShowTds] = useState(false);
  const [tdsHospital, setTdsHospital] = useState('');
  const [tdsDate, setTdsDate] = useState(todayLocalDateStr());
  const [tdsAmount, setTdsAmount] = useState('');
  const [tdsNotes, setTdsNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const st = useMemo(() => buildIncomeStatement({ fyStart: fy, hospitalIds: hospitals.map((h) => h.id), feeTally, salaries, expenses, tds }), [fy, hospitals, feeTally, salaries, expenses, tds]);
  const name = (id: string) => hospitals.find((h) => h.id === id)?.name || '—';
  const fyTds = tds.filter((t) => fyStartYear(t.entry_date) === fy);
  const years = [current, current - 1, current - 2];

  const addTds = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!tdsHospital || !(parseFloat(tdsAmount) > 0)) { setError('Choose the hospital and enter the amount.'); return; }
    const { error } = await supabase.from('tds_entries').insert({ hospital_id: tdsHospital, entry_date: tdsDate, amount: parseFloat(tdsAmount), notes: tdsNotes.trim() });
    if (error) { setError(error.message); return; }
    setShowTds(false); setTdsAmount(''); setTdsNotes('');
    onChanged();
  };
  const removeTds = async (t: TdsEntry) => {
    if (!confirm('Delete this TDS entry?')) return;
    const { error } = await moveToBin('tds', `TDS ${formatCurrency(t.amount)}`, binParts.row('tds_entries', t.id));
    if (error) { alert(error); return; }
    onChanged();
  };

  const rows: (string | number)[][] = [
    ...st.hospitals.map((h) => [name(h.hospitalId), h.salary, h.feesBilled, h.feesReceived, h.feesPending, h.tds]),
    ['Total', st.totals.salary, st.totals.feesBilled, st.totals.feesReceived, st.totals.feesPending, st.totals.tds],
  ];
  const head = ['Hospital', 'Salary', 'Fees billed', 'Fees received', 'Fees pending', 'TDS'];

  const exportExcel = async () => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[`Income statement ${fyLabel(fy)}`], [], head, ...rows]), 'Income');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Expense type', 'Amount'], ...st.expensesByCategory.map((e) => [e.category, e.amount]), ['Total', st.totals.expenses]]), 'Expenses');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['Salary', st.totals.salary], ['Fees received', st.totals.feesReceived], ['Gross income (salary + fees received)', st.totals.grossIncome],
      ['Expenses', st.totals.expenses], ['Net income', st.totals.netIncome], ['TDS deducted', st.totals.tds],
    ]), 'Summary');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Date', 'Hospital', 'TDS', 'Notes'], ...fyTds.map((t) => [t.entry_date, name(t.hospital_id), Number(t.amount), t.notes])]), 'TDS entries');
    XLSX.writeFile(wb, `income-statement-${fyLabel(fy).replace(/\s|–/g, '-')}.xlsx`);
  };

  const exportPdf = async () => {
    const { default: jsPDF } = await import('jspdf');
    const doc = new jsPDF({ unit: 'pt' });
    let y = 50;
    doc.setFontSize(16); doc.text(`Income statement — ${fyLabel(fy)}`, 40, y); y += 16;
    doc.setFontSize(9); doc.setTextColor(120); doc.text('April to March. Summary for your records and tax consultant; not tax advice.', 40, y); doc.setTextColor(0); y += 24;
    const cols = [40, 200, 280, 360, 440, 510];
    doc.setFontSize(9); doc.setFont('helvetica', 'bold');
    head.forEach((h, i) => doc.text(h, cols[i], y)); y += 14; doc.setFont('helvetica', 'normal');
    rows.forEach((r, ri) => {
      if (ri === rows.length - 1) doc.setFont('helvetica', 'bold');
      r.forEach((v, i) => doc.text(i === 0 ? String(v).slice(0, 28) : inr(Number(v)), cols[i], y));
      y += 14;
    });
    doc.setFont('helvetica', 'normal'); y += 14;
    doc.setFontSize(11); doc.text('Expenses', 40, y); y += 14; doc.setFontSize(9);
    st.expensesByCategory.forEach((e) => { doc.text(e.category, 40, y); doc.text(inr(e.amount), 200, y); y += 13; });
    doc.setFont('helvetica', 'bold'); doc.text('Total', 40, y); doc.text(inr(st.totals.expenses), 200, y); y += 24;
    doc.setFontSize(11);
    [['Gross income (salary + fees received)', st.totals.grossIncome], ['Less expenses', st.totals.expenses], ['Net income', st.totals.netIncome], ['TDS deducted by hospitals', st.totals.tds]]
      .forEach(([l, v]) => { doc.text(String(l), 40, y); doc.text(inr(Number(v)), 300, y); y += 16; });
    doc.save(`income-statement-${fyLabel(fy).replace(/\s|–/g, '-')}.pdf`);
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
        <div className="flex items-center gap-2"><Landmark className="w-4 h-4 text-slate-500" /><h2 className="font-semibold text-slate-700">Year-end income statement</h2></div>
        <div className="flex items-center gap-2">
          <select aria-label="Financial year" value={fy} onChange={(e) => setFy(Number(e.target.value))} className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-sm">
            {years.map((y) => <option key={y} value={y}>{fyLabel(y)}</option>)}
          </select>
          <button onClick={exportExcel} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
          <button onClick={exportPdf} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"><FileText className="w-3.5 h-3.5" /> PDF</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500 uppercase tracking-wide">
            {head.map((h, i) => <th key={h} className={`px-3 py-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri} className={ri === rows.length - 1 ? 'font-semibold text-slate-800' : 'border-b border-slate-50'}>
                {r.map((v, i) => <td key={i} className={`px-3 py-2 ${i ? 'text-right tabular-nums' : 'text-slate-700'}`}>{i ? formatCurrency(Number(v)) : v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        {[['Gross income', st.totals.grossIncome, 'text-slate-800'], ['Expenses', st.totals.expenses, 'text-rose-600'], ['Net income', st.totals.netIncome, 'text-emerald-700'], ['TDS deducted', st.totals.tds, 'text-amber-700']].map(([l, v, c]) => (
          <div key={String(l)} className="rounded-xl bg-slate-50 p-3">
            <p className={`text-lg font-bold tabular-nums ${c}`}>{formatCurrency(Number(v))}</p>
            <p className="text-[11px] text-slate-500">{l}</p>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-400 mt-2">Gross income = salary + fees received. For your records and your tax consultant — not tax advice.</p>

      <div className="mt-5 pt-4 border-t border-slate-100">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-semibold text-slate-700">TDS deducted by hospitals · {fyLabel(fy)}</p>
          <button onClick={() => setShowTds(true)} disabled={!available} className="flex items-center gap-1 text-sm font-medium text-sky-600 disabled:opacity-40"><Plus className="w-4 h-4" /> Add TDS</button>
        </div>
        {!available ? <p className="text-xs text-slate-400">TDS needs the latest database update (20261221 migration).</p>
          : fyTds.length === 0 ? <p className="text-xs text-slate-400">No TDS entered for this year. Copy it from Form 16 / 16A or your Form 26AS.</p>
          : (
            <ul className="divide-y divide-slate-100">
              {fyTds.map((t) => (
                <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="flex-1 min-w-0 truncate text-slate-700">{name(t.hospital_id)} <span className="text-xs text-slate-400">· {formatDate(t.entry_date)}{t.notes ? ` · ${t.notes}` : ''}</span></span>
                  <span className="font-semibold tabular-nums">{formatCurrency(t.amount)}</span>
                  <button onClick={() => removeTds(t)} className="p-1 text-slate-300 hover:text-red-500" aria-label="Delete TDS entry"><Trash2 className="w-4 h-4" /></button>
                </li>
              ))}
            </ul>
          )}
      </div>

      {showTds && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4" onClick={() => setShowTds(false)}>
          <form onSubmit={addTds} className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between"><h2 className="text-lg font-semibold text-slate-800">Add TDS</h2><button type="button" onClick={() => setShowTds(false)} className="text-slate-400"><X className="w-5 h-5" /></button></div>
            <div>
              <label htmlFor="tds-hosp" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital</label>
              <select id="tds-hosp" value={tdsHospital} onChange={(e) => setTdsHospital(e.target.value)} className="form-input" required>
                <option value="">Select hospital…</option>
                {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="tds-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date</label>
                <input id="tds-date" type="date" value={tdsDate} onChange={(e) => setTdsDate(e.target.value)} className="form-input" required />
              </div>
              <div>
                <label htmlFor="tds-amt" className="block text-sm font-medium text-slate-600 mb-1.5">TDS (INR)</label>
                <input id="tds-amt" type="number" inputMode="decimal" min="0" step="0.01" value={tdsAmount} onChange={(e) => setTdsAmount(e.target.value)} className="form-input" required />
              </div>
            </div>
            <div>
              <label htmlFor="tds-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes (optional)</label>
              <input id="tds-notes" value={tdsNotes} onChange={(e) => setTdsNotes(e.target.value)} className="form-input" placeholder="e.g. Q3, Form 16A" />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700">Save</button>
          </form>
        </div>
      )}
    </div>
  );
}
