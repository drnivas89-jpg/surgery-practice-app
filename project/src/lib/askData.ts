import type { Attendance, Expense, Hospital, MonthlyEntry, Patient, Payment, RevenueTransaction, Surgery } from './types';
import { buildHospitalSummaries, categorizeSurgery, classifyLeave, HospitalSummary } from './hospitalSummary';
import { matchesTarget } from './logbookTargets';
import { ColContext, EMPTY_COL_CONTEXT } from './holidays';

// "Ask your data": the AI only turns the question into this small query
// (no patient records are sent); the answer is worked out here, on the phone.

export const MEASURES = ['surgeries', 'op', 'ip', 'opinion', 'revenue', 'salary', 'fees_billed', 'fees_received', 'pending', 'leave', 'expenses'] as const;
export type Measure = (typeof MEASURES)[number];

export interface DataQuery {
  measure: Measure;
  from?: string | null; // yyyy-mm-dd
  to?: string | null;
  hospital?: string | null; // hospital name as listed
  procedure?: string | null; // words in the procedure name
  category?: 'Major' | 'Minor' | 'Bedside' | 'Endoscopy' | 'Others' | null;
  role?: 'done' | 'assisted' | null;
  leaveType?: 'cl' | 'medical' | 'el' | 'weekOff' | 'pdo' | 'col' | null;
  groupBy?: 'hospital' | 'month' | 'procedure' | null;
  title?: string;
}

export interface Answer { title: string; unit: 'count' | 'inr'; total: number; rows: { label: string; value: number }[]; note?: string }

export function queryPrompt(today: string, hospitals: string[]): string {
  return [
    `You turn a surgeon's question about their own practice records into a JSON query. Today is ${today}. Indian financial year runs April–March.`,
    `Hospitals: ${hospitals.map((h) => JSON.stringify(h)).join(', ') || 'none'}.`,
    `Return {"measure", "from", "to", "hospital", "procedure", "category", "role", "leaveType", "groupBy", "title"}.`,
    `measure: one of ${MEASURES.join(', ')}. surgeries = operations/procedures/cases; op/ip/opinion = patient counts; revenue = salary + fees billed; pending = unpaid fees; leave = leave days.`,
    'from/to: yyyy-mm-dd or null for all time ("this year" = Jan 1 to today; "this month" = 1st to today; "last month" = whole previous month).',
    'hospital: exactly one listed name, or null. procedure: key words like "hernia" or "lap chole", or null. category: Major/Minor/Bedside/Endoscopy/Others or null.',
    'role: "done" or "assisted" or null. leaveType: cl/medical/el/weekOff/pdo/col or null. groupBy: hospital/month/procedure or null ("which hospital…" → hospital).',
    'title: the question restated in a few words.',
  ].join('\n');
}

const inRange = (d: string | null | undefined, q: DataQuery) => !!d && (!q.from || d.substring(0, 10) >= q.from) && (!q.to || d.substring(0, 10) <= q.to);
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

export interface AskSources {
  hospitals: Hospital[]; patients: Patient[]; surgeries: Surgery[]; payments: Payment[];
  monthlyEntries: MonthlyEntry[]; revenueTransactions: RevenueTransaction[]; attendance: Attendance[];
  expenses: Expense[]; today: string; colContext?: ColContext;
}

export function answerQuery(q: DataQuery, src: AskSources): Answer {
  const title = q.title || q.measure;
  const hospital = q.hospital ? src.hospitals.find((h) => h.name.toLowerCase() === q.hospital!.toLowerCase()) : null;
  const hospitals = hospital ? [hospital] : src.hospitals;
  const group = (pairs: { key: string; value: number }[], label: (k: string) => string = (k) => k) => {
    const m = new Map<string, number>();
    pairs.forEach((p) => m.set(p.key, (m.get(p.key) || 0) + p.value));
    return [...m.entries()].map(([k, v]) => ({ label: label(k), value: v })).sort((a, b) => (q.groupBy === 'month' ? a.label.localeCompare(b.label) : b.value - a.value));
  };

  if (q.measure === 'surgeries') {
    const patientById = new Map(src.patients.map((p) => [p.id, p]));
    const list = src.surgeries.filter((s) => {
      if (!inRange(s.surgery_date, q)) return false;
      const p = patientById.get(s.patient_id);
      if (hospital && p?.hospital_id !== hospital.id) return false;
      if (q.procedure && !matchesTarget(s, q.procedure)) return false;
      if (q.category && categorizeSurgery(s) !== q.category) return false;
      if (q.role === 'assisted' && s.role !== 'assisted_by_me') return false;
      if (q.role === 'done' && s.role === 'assisted_by_me') return false;
      return true;
    });
    const hName = (s: Surgery) => src.hospitals.find((h) => h.id === patientById.get(s.patient_id)?.hospital_id)?.name || '—';
    const rows = q.groupBy === 'hospital' ? group(list.map((s) => ({ key: hName(s), value: 1 })))
      : q.groupBy === 'month' ? group(list.map((s) => ({ key: s.surgery_date!.substring(0, 7), value: 1 }))).map((r) => ({ ...r, label: monthLabel(r.label) }))
      : q.groupBy === 'procedure' ? group(list.map((s) => ({ key: s.procedure_name || '—', value: 1 })))
      : [];
    return { title, unit: 'count', total: list.length, rows };
  }

  if (q.measure === 'expenses') {
    const list = src.expenses.filter((e) => inRange(e.expense_date, q));
    return { title, unit: 'inr', total: list.reduce((s, e) => s + Number(e.amount), 0), rows: group(list.map((e) => ({ key: e.category, value: Number(e.amount) }))) };
  }

  if (q.measure === 'leave') {
    const list = src.attendance.filter((a) => a.status === 'leave' && inRange(a.attendance_date, q) && (!hospital || a.hospital_id === hospital.id)
      && (!q.leaveType || classifyLeave(a) === q.leaveType));
    const rows = q.groupBy === 'hospital' ? group(list.map((a) => ({ key: src.hospitals.find((h) => h.id === a.hospital_id)?.name || '—', value: 1 })))
      : group(list.map((a) => ({ key: classifyLeave(a), value: 1 })));
    return { title, unit: 'count', total: list.length, rows };
  }

  // Per-hospital figures from the same summaries the app shows elsewhere.
  const from = q.from || '2000-01-01';
  const to = q.to || src.today;
  const months: string[] = [];
  if (q.groupBy === 'month') {
    let [y, m] = from.substring(0, 7).split('-').map(Number);
    const [ty, tm] = to.substring(0, 7).split('-').map(Number);
    while ((y < ty || (y === ty && m <= tm)) && months.length < 60) { months.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } }
  }
  const summarise = (start: string, end: string): HospitalSummary[] => buildHospitalSummaries({
    hospitals, patients: src.patients, payments: src.payments, surgeries: src.surgeries, monthlyEntries: src.monthlyEntries,
    revenueTransactions: src.revenueTransactions, attendance: src.attendance, rangeStart: start, rangeEnd: end, todayStr: src.today,
    colContext: src.colContext || EMPTY_COL_CONTEXT,
  });
  const pick = (h: HospitalSummary): number => ({
    op: h.opCount, ip: h.ipCount, opinion: h.opinionCount, revenue: h.revenue, salary: h.salary,
    fees_billed: h.feesGenerated, fees_received: h.feesReceived, pending: h.overallPending,
  } as Record<string, number>)[q.measure] || 0;
  const unit: Answer['unit'] = ['op', 'ip', 'opinion'].includes(q.measure) ? 'count' : 'inr';

  if (q.groupBy === 'month' && q.measure !== 'pending') {
    const rows = months.map((mo) => {
      const [y, m] = mo.split('-').map(Number);
      const last = new Date(y, m, 0).getDate();
      return { label: monthLabel(mo), value: summarise(`${mo}-01`, `${mo}-${String(last).padStart(2, '0')}`).reduce((s, h) => s + pick(h), 0) };
    });
    return { title, unit, total: rows.reduce((s, r) => s + r.value, 0), rows };
  }
  const per = summarise(from, to).map((h) => ({ label: h.hospital.name, value: pick(h) })).filter((r) => r.value !== 0).sort((a, b) => b.value - a.value);
  return {
    title, unit, total: per.reduce((s, r) => s + r.value, 0), rows: q.groupBy === 'hospital' || !hospital ? per : [],
    note: q.measure === 'pending' ? 'Pending is all unpaid fees up to today.' : q.measure === 'salary' || q.measure === 'revenue' ? 'Salary is counted for whole months.' : undefined,
  };
}
