import { MonthFeeTally, formatMonth } from './fees';
import { HospitalSummary, SURGERY_CATEGORIES } from './hospitalSummary';
import { Letterhead } from './leaveBalance';
import { esc, footerHtml, letterheadHtml } from './printDoc';

// Monthly bill for one hospital, built from what was logged that month:
// OP, IP, opinions, procedures (case entries + extra procedures) and fees.
// Unpaid months are flagged once they are 30 and 60 days past the bill date
// (the last day of the month).

export const FLAG_DAYS = [30, 60] as const;

export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

/** Days from the bill date (month end) to today; 0 while the month is still running. */
export function daysOutstanding(month: string, today: string): number {
  const end = monthRange(month).end;
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${end}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86400000));
}

export type AgeFlag = '60' | '30' | null;
export const ageFlag = (days: number): AgeFlag => (days >= 60 ? '60' : days >= 30 ? '30' : null);
export const ageFlagLabel = (f: AgeFlag) => (f === '60' ? 'Unpaid 60+ days' : f === '30' ? 'Unpaid 30+ days' : '');

export interface UnpaidMonth { hospitalId: string; month: string; pending: number; days: number; flag: AgeFlag }

/** Months with an unpaid balance, oldest first. */
export function unpaidMonths(tally: MonthFeeTally[], today: string, hospitalId?: string): UnpaidMonth[] {
  return tally
    .filter((t) => t.pending > 0 && (!hospitalId || t.hospitalId === hospitalId))
    .map((t) => {
      const days = daysOutstanding(t.month, today);
      return { hospitalId: t.hospitalId, month: t.month, pending: t.pending, days, flag: ageFlag(days) };
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

export interface BillCase { date: string; patient: string; procedure: string; category: string }

export interface BillInput {
  letterhead?: Letterhead;
  hospitalName: string;
  month: string; // yyyy-mm
  today: string;
  summary: HospitalSummary; // built for exactly this month
  cases: BillCase[];
  unpaid: UnpaidMonth[]; // this hospital, all months
  showPatientNames: boolean;
}

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const dmy = (d: string) => { const [y, m, dd] = d.split('-'); return `${dd}-${m}-${y}`; };

export function billNumber(hospitalName: string, month: string) {
  const initials = hospitalName.split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase()).join('').substring(0, 4) || 'H';
  return `${initials}-${month.replace('-', '')}`;
}

export function billHtml(b: BillInput): string {
  const s = b.summary;
  const balance = Math.max(0, s.feesGenerated - s.feesReceived);
  const earlier = b.unpaid.filter((u) => u.month < b.month);
  const earlierTotal = earlier.reduce((t, u) => t + u.pending, 0);
  const activeDays = s.days.filter((d) => d.opCount || d.ipCount || d.opinionCount || d.surgeriesCount || d.feesGenerated || d.feesReceived).sort((a, c) => a.date.localeCompare(c.date));
  const services: [string, number][] = [
    ['OP consultations', s.opCount],
    ['IP patients', s.ipCount],
    ['Opinions', s.opinionCount],
    ...SURGERY_CATEGORIES.filter((c) => s.surgeryCategories[c] > 0).map((c) => [`${c} procedures`, s.surgeryCategories[c]] as [string, number]),
  ];

  return `
    ${letterheadHtml(b.letterhead)}
    <div class="title">Professional fee bill · ${esc(formatMonth(b.month))}</div>
    <div class="grid blk">
      <div><span class="muted">To:</span> <strong>${esc(b.hospitalName)}</strong></div>
      <div style="text-align:right"><span class="muted">Bill no:</span> ${esc(billNumber(b.hospitalName, b.month))}</div>
      <div><span class="muted">Period:</span> ${dmy(monthRange(b.month).start)} to ${dmy(monthRange(b.month).end)}</div>
      <div style="text-align:right"><span class="muted">Date:</span> ${dmy(b.today)}</div>
    </div>

    <h2>Services this month</h2>
    <table><thead><tr><th>Service</th><th class="num">Count</th></tr></thead><tbody>
      ${services.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('')}
    </tbody></table>

    ${activeDays.length ? `
    <h2>Day by day</h2>
    <table><thead><tr><th>Date</th><th class="num">OP</th><th class="num">IP</th><th class="num">Opinion</th><th>Procedures</th><th class="num">Fees</th><th class="num">Received</th></tr></thead><tbody>
      ${activeDays.map((d) => `<tr><td>${dmy(d.date)}</td><td class="num">${d.opCount || ''}</td><td class="num">${d.ipCount || ''}</td><td class="num">${d.opinionCount || ''}</td><td>${esc(d.procedures)}</td><td class="num">${d.feesGenerated ? rupees(d.feesGenerated) : ''}</td><td class="num">${d.feesReceived ? rupees(d.feesReceived) : ''}</td></tr>`).join('')}
    </tbody></table>` : ''}

    ${b.cases.length ? `
    <h2>Surgical cases</h2>
    <table><thead><tr><th>Date</th>${b.showPatientNames ? '<th>Patient</th>' : ''}<th>Procedure</th><th>Type</th></tr></thead><tbody>
      ${b.cases.map((c) => `<tr><td>${dmy(c.date)}</td>${b.showPatientNames ? `<td>${esc(c.patient)}</td>` : ''}<td>${esc(c.procedure)}</td><td>${esc(c.category)}</td></tr>`).join('')}
    </tbody></table>` : ''}

    <h2>Fees</h2>
    <table><tbody>
      <tr><td>Fees for ${esc(formatMonth(b.month))}</td><td class="num">${rupees(s.feesGenerated)}</td></tr>
      <tr><td>Received</td><td class="num">${rupees(s.feesReceived)}</td></tr>
      <tr class="total"><td>Balance for this month</td><td class="num">${rupees(balance)}</td></tr>
    </tbody></table>

    ${earlier.length ? `
    <h2>Earlier unpaid months</h2>
    <table><thead><tr><th>Month</th><th class="num">Unpaid</th><th class="num">Days outstanding</th><th>Status</th></tr></thead><tbody>
      ${earlier.map((u) => `<tr><td>${esc(formatMonth(u.month))}</td><td class="num">${rupees(u.pending)}</td><td class="num">${u.days}</td><td class="${u.flag ? `flag${u.flag}` : ''}">${esc(ageFlagLabel(u.flag) || 'Due')}</td></tr>`).join('')}
      <tr class="total"><td>Total outstanding (incl. this month)</td><td class="num">${rupees(earlierTotal + balance)}</td><td></td><td></td></tr>
    </tbody></table>` : ''}

    <div class="sign"><div>${esc(b.letterhead?.doctorName || 'Signature')}</div></div>
    ${footerHtml(b.letterhead)}
  `;
}
