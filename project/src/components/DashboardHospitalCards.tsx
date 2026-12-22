import { Building2, CalendarDays, IndianRupee } from 'lucide-react';
import type { HospitalSummary } from '@/lib/hospitalSummary';
import { formatCurrency } from '@/lib/helpers';
import { effectiveQuota, LeaveQuotas } from '@/lib/leaveBalance';

interface Props {
  month: HospitalSummary[]; // this month, per hospital
  year: HospitalSummary[]; // this calendar year, per hospital
  quotas: LeaveQuotas | undefined;
  monthLabel: string;
  yearLabel: string;
  onOpen: (view: 'revenue' | 'hospitals' | 'reports') => void;
}

const th = 'px-2 py-2 font-medium text-right first:text-left';
const td = 'px-2 py-2 text-right tabular-nums first:text-left';

function Card({ icon: Icon, tone, title, sub, onClick, children }: { icon: typeof Building2; tone: string; title: string; sub: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${tone}`}><Icon className="w-4 h-4" /></div>
          <div>
            <h2 className="font-semibold text-slate-800 leading-tight">{title}</h2>
            <p className="text-[11px] text-slate-400">{sub}</p>
          </div>
        </div>
        <button onClick={onClick} className="text-xs font-semibold text-sky-700 hover:text-sky-800">Details →</button>
      </div>
      <div className="overflow-x-auto -mx-2">{children}</div>
    </div>
  );
}

// Hospital-wise cards on the Dashboard: this month's work and revenue, and this year's leave.
export default function DashboardHospitalCards({ month, year, quotas, monthLabel, yearLabel, onOpen }: Props) {
  if (month.length === 0 && year.length === 0) return null;
  const totals = month.reduce((a, h) => ({
    op: a.op + h.opCount, major: a.major + h.surgeryCategories.Major, minor: a.minor + h.surgeryCategories.Minor,
    bedside: a.bedside + h.surgeryCategories.Bedside, endo: a.endo + h.surgeryCategories.Endoscopy,
    revenue: a.revenue + h.revenue, pending: a.pending + h.overallPending,
  }), { op: 0, major: 0, minor: 0, bedside: 0, endo: 0, revenue: 0, pending: 0 });
  const multi = month.length > 1;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card icon={Building2} tone="bg-violet-100 text-violet-600" title="Work by hospital" sub={monthLabel} onClick={() => onOpen('reports')}>
        <table className="w-full text-sm">
          <thead><tr className="text-[11px] text-slate-400 uppercase tracking-wide border-b border-slate-100">
            <th className={th}>Hospital</th><th className={th}>OP</th><th className={th}>Major</th><th className={th}>Minor</th><th className={th}>Bedside</th><th className={th}>Endo</th>
          </tr></thead>
          <tbody>
            {month.map((h) => (
              <tr key={h.hospital.id} className="border-b border-slate-50">
                <td className={`${td} font-medium text-slate-700 max-w-[9rem] truncate`}>{h.hospital.name}</td>
                <td className={td}>{h.opCount}</td>
                <td className={td}>{h.surgeryCategories.Major}</td>
                <td className={td}>{h.surgeryCategories.Minor}</td>
                <td className={td}>{h.surgeryCategories.Bedside}</td>
                <td className={td}>{h.surgeryCategories.Endoscopy}</td>
              </tr>
            ))}
            {multi && (
              <tr className="font-semibold text-slate-800">
                <td className={td}>Total</td><td className={td}>{totals.op}</td><td className={td}>{totals.major}</td><td className={td}>{totals.minor}</td><td className={td}>{totals.bedside}</td><td className={td}>{totals.endo}</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card icon={IndianRupee} tone="bg-emerald-100 text-emerald-600" title="Revenue by hospital" sub={`${monthLabel} · salary + fees`} onClick={() => onOpen('revenue')}>
        <table className="w-full text-sm">
          <thead><tr className="text-[11px] text-slate-400 uppercase tracking-wide border-b border-slate-100">
            <th className={th}>Hospital</th><th className={th}>Generated</th><th className={th}>Pending</th>
          </tr></thead>
          <tbody>
            {month.map((h) => (
              <tr key={h.hospital.id} className="border-b border-slate-50">
                <td className={`${td} font-medium text-slate-700 max-w-[10rem] truncate`}>
                  {h.hospital.name}
                  <span className="block text-[10px] font-normal text-slate-400">
                    {[h.payFlags.salary && 'Salary', h.payFlags.opFees && 'OP fees', h.payFlags.procedureFees && 'Procedure fees'].filter(Boolean).join(' + ')}
                  </span>
                </td>
                <td className={`${td} text-emerald-700 font-semibold`}>{formatCurrency(h.revenue)}</td>
                <td className={`${td} ${h.overallPending > 0 ? 'text-rose-600 font-semibold' : 'text-slate-300'}`}>{h.overallPending > 0 ? formatCurrency(h.overallPending) : '—'}</td>
              </tr>
            ))}
            {multi && (
              <tr className="font-semibold text-slate-800">
                <td className={td}>Total</td><td className={td}>{formatCurrency(totals.revenue)}</td><td className={td}>{formatCurrency(totals.pending)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className="text-[11px] text-slate-400 mt-2 px-2">Pending = unpaid fees of all months up to today.</p>
      </Card>

      <div className="lg:col-span-2">
        <Card icon={CalendarDays} tone="bg-rose-100 text-rose-600" title="Leave by hospital" sub={yearLabel} onClick={() => onOpen('hospitals')}>
          <table className="w-full text-sm">
            <thead><tr className="text-[11px] text-slate-400 uppercase tracking-wide border-b border-slate-100">
              <th className={th}>Hospital</th><th className={th}>CL taken</th><th className={th}>CL left</th><th className={th}>COL taken</th><th className={th}>COL left</th><th className={th}>Other leave</th>
            </tr></thead>
            <tbody>
              {year.map((h) => {
                const clQuota = effectiveQuota(h.hospital.is_government, quotas?.[h.hospital.id])?.cl;
                const gov = !!h.hospital.is_government;
                const other = h.leaveBreakdown.medical + h.leaveBreakdown.el + h.leaveBreakdown.pdo + h.leaveBreakdown.weekOff + h.leaveBreakdown.permitted + h.leaveBreakdown.lop + h.leaveBreakdown.other;
                return (
                  <tr key={h.hospital.id} className="border-b border-slate-50">
                    <td className={`${td} font-medium text-slate-700 max-w-[9rem] truncate`}>{h.hospital.name}</td>
                    <td className={td}>{h.leaveBreakdown.cl}</td>
                    <td className={`${td} ${clQuota != null && clQuota - h.leaveBreakdown.cl < 0 ? 'text-rose-600' : ''}`}>{clQuota != null ? clQuota - h.leaveBreakdown.cl : <span className="text-slate-300" title="Set a yearly CL quota on the Hospitals page">—</span>}</td>
                    <td className={td}>{gov ? h.leaveBreakdown.col : <span className="text-slate-300">—</span>}</td>
                    <td className={`${td} ${gov && h.colAvailable > 0 ? 'text-emerald-700 font-semibold' : ''}`}>{gov ? h.colAvailable : <span className="text-slate-300">—</span>}</td>
                    <td className={td} title={`Medical ${h.leaveBreakdown.medical} · EL ${h.leaveBreakdown.el} · PDO ${h.leaveBreakdown.pdo} · Week off ${h.leaveBreakdown.weekOff} · Permitted ${h.leaveBreakdown.permitted} · Loss of pay ${h.leaveBreakdown.lop} · Other ${h.leaveBreakdown.other}`}>{other}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-[11px] text-slate-400 mt-2 px-2">Other leave = medical, EL, PDO, week offs, permitted, loss of pay and other leave. COL applies to government hospitals only.</p>
        </Card>
      </div>
    </div>
  );
}
