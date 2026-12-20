import { useMemo } from 'react';
import { Wallet } from 'lucide-react';
import type { Attendance, Hospital } from '@/lib/types';
import { formatCurrency, todayLocalDateStr } from '@/lib/helpers';
import { formatMonth } from '@/lib/fees';
import { salaryByMonth } from '@/lib/salary';

interface Props {
  hospitals: Hospital[];
  attendance: Attendance[];
  holidayNameOn: (date: string) => string | null;
  selectedHospital: string; // 'all' or id
  selectedMonth: string; // 'all' or yyyy-mm
}

// Salary earned per hospital per month, from the hospital's pay settings and
// the attendance log (loss of pay and extra duty worked out automatically).
export default function SalaryTable({ hospitals, attendance, holidayNameOn, selectedHospital, selectedMonth }: Props) {
  const rows = useMemo(() => {
    const thisMonth = todayLocalDateStr().substring(0, 7);
    const first = attendance.reduce((m, a) => (a.attendance_date.substring(0, 7) < m ? a.attendance_date.substring(0, 7) : m), thisMonth);
    // At most the last 24 months, newest first.
    const [y, m] = thisMonth.split('-').map(Number);
    const floor = `${y - 2}-${String(m).padStart(2, '0')}`;
    return salaryByMonth(hospitals, attendance, first < floor ? floor : first, thisMonth, holidayNameOn)
      .filter((r) => (selectedHospital === 'all' || r.hospitalId === selectedHospital) && (selectedMonth === 'all' || r.month === selectedMonth))
      .sort((a, b) => b.month.localeCompare(a.month));
  }, [hospitals, attendance, holidayNameOn, selectedHospital, selectedMonth]);

  if (!hospitals.some((h) => h.is_government || h.pay_salary)) return null;
  const name = (id: string) => hospitals.find((h) => h.id === id)?.name || '—';
  const isGov = (id: string) => !!hospitals.find((h) => h.id === id)?.is_government;
  const total = rows.reduce((s, r) => s + r.earned, 0);

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2 mb-1">
        <Wallet className="w-4 h-4 text-slate-500" />
        <h2 className="font-semibold text-slate-700">Salary</h2>
      </div>
      <p className="text-xs text-slate-400 mb-4">
        Private hospitals: day salary = monthly salary ÷ days in the month. Leave other than week off is loss of pay; extra duty adds a day's salary.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-slate-400 py-4 text-center">Add a monthly salary to a hospital (Hospitals → edit pay) to see it here.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs text-slate-500 uppercase tracking-wide">
                <th className="px-3 py-2 font-medium">Month</th>
                <th className="px-3 py-2 font-medium">Hospital</th>
                <th className="px-3 py-2 font-medium text-right">Salary</th>
                <th className="px-3 py-2 font-medium text-right">Loss of pay</th>
                <th className="px-3 py-2 font-medium text-right">Extra duty</th>
                <th className="px-3 py-2 font-medium text-right">Earned</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.hospitalId}-${r.month}`} className="border-b border-slate-50">
                  <td className="px-3 py-2.5 font-medium text-slate-700 whitespace-nowrap">{formatMonth(r.month)}</td>
                  <td className="px-3 py-2.5 text-slate-500">{name(r.hospitalId)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{formatCurrency(r.monthlySalary)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-rose-600">
                    {isGov(r.hospitalId) ? <span className="text-slate-300">—</span> : r.lossOfPayDays ? `${r.lossOfPayDays} d (−${formatCurrency(Math.round(r.lossOfPayDays * r.daySalary))})` : <span className="text-slate-300">0</span>}
                    {!isGov(r.hospitalId) && r.weekOffsTaken > r.weekOffsAllowed && (
                      <span className="block text-[10px] text-amber-600">{r.weekOffsTaken} week offs, {r.weekOffsAllowed} allowed</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600">
                    {isGov(r.hospitalId) ? <span className="text-slate-300">—</span> : r.extraDutyDays ? `${r.extraDutyDays} d (+${formatCurrency(Math.round(r.extraDutyDays * r.daySalary))})` : <span className="text-slate-300">0</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-800">{formatCurrency(r.earned)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={5} className="px-3 pt-3 text-right text-xs font-semibold text-slate-500 uppercase">Total</td>
                <td className="px-3 pt-3 text-right font-bold tabular-nums text-slate-900">{formatCurrency(total)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
