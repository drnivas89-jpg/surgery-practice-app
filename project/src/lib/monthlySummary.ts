import type { HospitalSummary } from './hospitalSummary';

// Last month's summary, sent by the doctor to themself on WhatsApp.
// Never sent to patients.

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export function monthlySummaryText(monthLabel: string, rows: HospitalSummary[]): string {
  const lines = [`*Practice summary — ${monthLabel}*`, ''];
  let cases = 0, op = 0, revenue = 0, pending = 0;
  rows.forEach((h) => {
    const c = h.surgeryCategories;
    lines.push(`*${h.hospital.name}*`);
    lines.push(`OP ${h.opCount} · IP ${h.ipCount} · Opinion ${h.opinionCount}`);
    lines.push(`Procedures ${h.surgeriesCount} (Major ${c.Major}, Minor ${c.Minor}, Bedside ${c.Bedside}, Endo ${c.Endoscopy})`);
    lines.push(`Revenue ${inr(h.revenue)}${h.salary ? ` (salary ${inr(h.salary)})` : ''} · Pending ${inr(h.overallPending)}`);
    lines.push('');
    cases += h.surgeriesCount; op += h.opCount; revenue += h.revenue; pending += h.overallPending;
  });
  if (rows.length > 1) lines.push(`*Total:* ${cases} procedures · OP ${op} · Revenue ${inr(revenue)} · Pending ${inr(pending)}`);
  if (rows.length === 0) lines.push('No activity recorded.');
  return lines.join('\n').trim();
}

/** yyyy-mm of the month before `today` (yyyy-mm-dd). */
export function previousMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** The summary card shows during the first 7 days of each month. */
export const showMonthlySummary = (today: string) => Number(today.substring(8, 10)) <= 7;
