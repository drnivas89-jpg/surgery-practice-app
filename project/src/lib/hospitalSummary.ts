import { Attendance, Hospital, MonthlyEntry, Patient, Payment, RevenueTransaction, Surgery } from './types';
import { getColSummary } from './col';
import { ColContext, EMPTY_COL_CONTEXT } from './holidays';
import { dutyKindOf, dutyLabel, is24HourDuty } from './attendance';
import { buildMonthlyFeeTally, isProcedurePatient, sumFeeTally } from './fees';
import { monthSalary, payFlags, PayFlags, weeklyOffDay } from './salary';
import { combinedSummary, combineProcedures } from './procedureCounts';

export const SURGERY_CATEGORIES = ['Major', 'Minor', 'Bedside', 'Endoscopy', 'Others'] as const;
export type SurgeryCategory = typeof SURGERY_CATEGORIES[number];

// Prefers the explicit procedure_category column; falls back to matching
// the legacy free-text surgery_type against the category names, for
// surgery rows saved before procedure_category existed.
export function categorizeSurgery(surgery: { procedure_category?: string | null; surgery_type: string | null | undefined }): SurgeryCategory {
  if (surgery.procedure_category && (SURGERY_CATEGORIES as readonly string[]).includes(surgery.procedure_category)) {
    return surgery.procedure_category as SurgeryCategory;
  }
  const t = (surgery.surgery_type || '').trim().toLowerCase();
  const match = SURGERY_CATEGORIES.find((c) => c.toLowerCase() === t);
  return match || 'Others';
}

function emptyCategoryCounts(): Record<SurgeryCategory, number> {
  return SURGERY_CATEGORIES.reduce((acc, c) => ({ ...acc, [c]: 0 }), {} as Record<SurgeryCategory, number>);
}

export interface LeaveBreakdown { cl: number; weekOff: number; medical: number; el: number; pdo: number; col: number; permitted: number; lop: number; other: number; }

export const LEAVE_BREAKDOWN_KEYS: { key: keyof LeaveBreakdown; label: string }[] = [
  { key: 'cl', label: 'CL' },
  { key: 'weekOff', label: 'Week Off' },
  { key: 'medical', label: 'Medical' },
  { key: 'el', label: 'EL' },
  { key: 'pdo', label: 'PDO' },
  { key: 'col', label: 'COL' },
  { key: 'permitted', label: 'Permitted' },
  { key: 'lop', label: 'Loss of pay' },
  { key: 'other', label: 'Other' },
];

// A leave row is COL if it redeemed a compensated_working_date or its
// leave_type is the 'col' slug; otherwise matched against the fixed
// leave-type slugs written going forward (casual/week_off/medical/pdo),
// with substring fallbacks so legacy free text (e.g. "Sick", "Casual")
// still lands in a sensible bucket instead of always falling to Other.
export function classifyLeave(a: Attendance): keyof LeaveBreakdown {
  if (a.compensated_working_date) return 'col';
  const t = (a.leave_type || '').toLowerCase();
  if (t === 'col') return 'col';
  if (t === 'casual' || t.includes('casual')) return 'cl';
  if (t === 'week_off' || t.includes('week off') || t.includes('weekoff') || t.includes('week-off')) return 'weekOff';
  if (t === 'medical' || t.includes('medical') || t.includes('sick')) return 'medical';
  if (t === 'el' || t.includes('earned')) return 'el';
  if (t === 'pdo') return 'pdo';
  if (t === 'permitted' || t.includes('permitted')) return 'permitted';
  if (t === 'lop' || t.includes('loss of pay')) return 'lop';
  return 'other';
}

// Date-wise log label: 'Duty' (regular), '24-hour duty', '24-hour duty + COL',
// 'Extra duty', 'COL duty', or 'Leave (<type>)'.
export function attendanceLabel(a: Attendance): string {
  if (a.status === 'leave') return `Leave (${LEAVE_BREAKDOWN_KEYS.find((k) => k.key === classifyLeave(a))?.label || 'Other'})`;
  return dutyLabel(a);
}

export interface DailyRow {
  date: string;
  hospitalName: string;
  attendanceStatusLabel: string | null;
  colReason: string | null;
  // Government holiday name (government hospitals only).
  holidayName: string | null;
  opCount: number;
  ipCount: number;
  opinionCount: number;
  /** All procedures that day: surgical case entries + extra procedures from the daily entry, each counted once. */
  surgeriesCount: number;
  /** e.g. "4 (Major 2, Minor 2) · 2 from cases"; '' when none. */
  procedures: string;
  feesGenerated: number;
  feesReceived: number;
  pendingFees: number;
  isMissing: boolean;
  isZeroActivity: boolean;
  hasAnyRecord: boolean;
}

export interface HospitalSummary {
  hospital: Hospital;
  opCount: number; ipCount: number; opinionCount: number;
  surgeriesCount: number;
  surgeryCategories: Record<SurgeryCategory, number>;
  feesGenerated: number; feesReceived: number;
  /** Salary earned for the months in the range (0 when the hospital doesn't pay a salary). */
  salary: number;
  /** salary + fees generated */
  revenue: number;
  payFlags: PayFlags;
  // Tallied per calendar month, all months up to today: month shortfalls
  // add to pending, month overpayments add to excess — never netted.
  overallPending: number; overallExcess: number;
  // Days on duty of any kind (regular, 24 hrs, extra, COL).
  present: number;
  dutyCount: number;
  dutyDates: string[];
  leaveBreakdown: LeaveBreakdown;
  leaveDates: { date: string; type: keyof LeaveBreakdown }[];
  colAccrued: number;
  colRedeemed: number;
  colAvailable: number;
  colWasted: number;
  missingEntryDates: string[];
  days: DailyRow[];
  hasActivity: boolean;
}

// Every calendar date from `start` to `end` (inclusive), capped so an
// unbounded "all time" range can't blow up into thousands of enumerated
// rows — beyond the cap, only dates that actually have a record are
// included (no exhaustive gap-filling, so no red "missing" rows for very
// wide ranges, which is an acceptable trade-off for practicality).
const MAX_ENUMERATED_DAYS = 400;

function enumerateDates(start: string, end: string): string[] | null {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  const dayCount = Math.round((endMs - startMs) / 86400000) + 1;
  if (dayCount <= 0 || dayCount > MAX_ENUMERATED_DAYS) return null;
  const dates: string[] = [];
  for (let i = 0; i < dayCount; i++) {
    const d = new Date(startMs + i * 86400000);
    dates.push(d.toISOString().substring(0, 10));
  }
  return dates;
}

export interface BuildHospitalSummariesParams {
  hospitals: Hospital[];
  patients: Patient[];
  payments: Payment[];
  surgeries: Surgery[];
  monthlyEntries: MonthlyEntry[];
  /** Optional — multiple discrete fee entries per hospital+day, summed alongside monthly_entries/patients/payments. */
  revenueTransactions?: RevenueTransaction[];
  attendance: Attendance[];
  rangeStart: string; // yyyy-mm-dd, inclusive
  rangeEnd: string;   // yyyy-mm-dd, inclusive
  /** All-time-to-date fields (pending fees, COL) ignore the range and use these full datasets directly. */
  todayStr: string;
  /** Government holidays + government hospitals, for COL auto-credits and holiday labels. */
  colContext?: ColContext;
}

// Single source of truth for per-hospital, per-date aggregation — powers
// the Hospitals page card grid + date-wise drill-down, and the Reports
// page's hierarchy. Every date in [rangeStart, rangeEnd] gets a row (when
// under MAX_ENUMERATED_DAYS), even with zero activity, so red "missing"
// rows are possible in the date-wise table.
export function buildHospitalSummaries(params: BuildHospitalSummariesParams): HospitalSummary[] {
  const { hospitals, patients, payments, surgeries, monthlyEntries, attendance, rangeStart, rangeEnd, todayStr } = params;
  const revenueTransactions = params.revenueTransactions || [];
  const colContext = params.colContext || EMPTY_COL_CONTEXT;
  const payFlagsById = new Map(hospitals.map((h) => [h.id, payFlags(h)]));
  const feeTally = buildMonthlyFeeTally({ patients, payments, monthlyEntries, revenueTransactions, upTo: todayStr, payFlagsById });
  // Months touched by the range, for salary (each month counted whole).
  const rangeMonths: string[] = [];
  {
    const last = (rangeEnd < todayStr ? rangeEnd : todayStr).substring(0, 7);
    let [y, m] = rangeStart.substring(0, 7).split('-').map(Number);
    const [ly, lm] = last.split('-').map(Number);
    while ((y < ly || (y === ly && m <= lm)) && rangeMonths.length < 240) {
      rangeMonths.push(`${y}-${String(m).padStart(2, '0')}`);
      m++; if (m > 12) { m = 1; y++; }
    }
  }

  const patientById = new Map(patients.map((p) => [p.id, p]));

  const rangePatients = patients.filter((p) => {
    const dates = [p.admission_date, p.surgery_date, p.follow_up_date, p.created_at].filter(Boolean) as string[];
    return dates.some((d) => d.substring(0, 10) >= rangeStart && d.substring(0, 10) <= rangeEnd);
  });
  const rangeSurgeries = surgeries.filter((s) => {
    if (!s.surgery_date) return false;
    const d = s.surgery_date.substring(0, 10);
    return d >= rangeStart && d <= rangeEnd;
  });
  const rangePayments = payments.filter((pay) => {
    if (!pay.payment_date) return false;
    const d = pay.payment_date.substring(0, 10);
    return d >= rangeStart && d <= rangeEnd;
  });
  const rangeEntries = monthlyEntries.filter((me) => {
    const d = (me.entry_date || me.month).substring(0, 10);
    return d >= rangeStart && d <= rangeEnd;
  });
  const rangeRevenueTxns = revenueTransactions.filter((rt) => rt.entry_date >= rangeStart && rt.entry_date <= rangeEnd);
  const rangeAttendance = attendance.filter((a) => a.attendance_date >= rangeStart && a.attendance_date <= rangeEnd);

  const elapsedDates = enumerateDates(rangeStart, rangeEnd < todayStr ? rangeEnd : todayStr);

  return hospitals.map((h) => {
    const hospEntries = rangeEntries.filter((me) => me.hospital_id === h.id);
    const hospPatients = rangePatients.filter((p) => p.hospital_id === h.id);
    const hospPayments = rangePayments.filter((pay) => pay.hospital_id === h.id);
    const hospRevenueTxns = rangeRevenueTxns.filter((rt) => rt.hospital_id === h.id);
    const hospSurgeries = rangeSurgeries.filter((s) => patientById.get(s.patient_id)?.hospital_id === h.id);

    const opCount = hospEntries.reduce((s, me) => s + me.op_patients, 0)
      + hospRevenueTxns.reduce((s, rt) => s + rt.op_count, 0);
    const ipCount = hospPatients.filter((p) => p.patient_type === 'ip').length
      + hospRevenueTxns.reduce((s, rt) => s + rt.ip_count, 0);
    const opinionCount = hospEntries.reduce((s, me) => s + me.opinion_patients, 0)
      + hospRevenueTxns.reduce((s, rt) => s + rt.opinion_count, 0);

    // Procedures = surgical case entries + extra procedures typed in daily entries (each counted once).
    const surgeryCategories = emptyCategoryCounts();
    hospSurgeries.forEach((s) => { surgeryCategories[categorizeSurgery(s)]++; });
    hospEntries.forEach((me) => {
      const extra = combineProcedures({}, me).byCategory;
      (Object.keys(extra) as SurgeryCategory[]).forEach((k) => { surgeryCategories[k] += extra[k]; });
    });
    const procedureTotal = Object.values(surgeryCategories).reduce((s, v) => s + v, 0);

    // Only the fee types this hospital pays count (government: salary only).
    const flags = payFlagsById.get(h.id)!;
    const opF = (v: number) => (flags.opFees ? v : 0);
    const procF = (v: number) => (flags.procedureFees ? v : 0);
    const recF = (v: number) => (flags.opFees || flags.procedureFees ? v : 0);
    const patientFee = (p: Patient) => (isProcedurePatient(p) ? procF(p.fees || 0) : opF(p.fees || 0));
    const entryGenerated = (me: MonthlyEntry | null) => (me ? opF(me.fees_generated || 0) + procF(me.procedure_fees || 0) : 0);
    const feesGenerated =
      hospPatients.reduce((s, p) => s + patientFee(p), 0) +
      hospEntries.reduce((s, me) => s + entryGenerated(me), 0) +
      hospRevenueTxns.reduce((s, rt) => s + opF(rt.amount_generated), 0);
    const feesReceived = recF(
      hospPayments.reduce((s, p) => s + p.amount, 0) +
      hospEntries.reduce((s, me) => s + me.fees_received, 0) +
      hospRevenueTxns.reduce((s, rt) => s + rt.amount_received, 0));
    const salary = flags.salary
      ? rangeMonths.reduce((s, mo) => s + monthSalary(h, mo, attendance).earned, 0)
      : 0;

    // Pending/excess are all-time-to-date, not limited to the selected range
    // — an outstanding balance doesn't reset when you change the filter.
    const { pending: overallPending, excess: overallExcess } = sumFeeTally(
      feeTally.filter((t) => t.hospitalId === h.id)
    );

    const hospAtt = rangeAttendance.filter((a) => a.hospital_id === h.id);
    const present = hospAtt.filter((a) => a.status !== 'leave').length;
    const duties = hospAtt.filter(is24HourDuty); // incl. 24-hour duty + extra/COL
    const leaves = hospAtt.filter((a) => a.status === 'leave');
    const extraDuties = hospAtt.filter((a) => a.status === 'extra_duty');

    const leaveBreakdown: LeaveBreakdown = { cl: 0, weekOff: 0, medical: 0, el: 0, pdo: 0, col: 0, permitted: 0, lop: 0, other: 0 };
    leaves.forEach((l) => { leaveBreakdown[classifyLeave(l)]++; });

    // COL is a running balance, not reset by the range filter — scoped to
    // this hospital only, since COL is hospital-strict.
    const hospColSummary = getColSummary(attendance, h.id, { context: colContext, asOf: todayStr });
    const isGovernment = colContext.governmentHospitalIds.has(h.id);

    const dayMap = new Map<string, { date: string; attendance: Attendance[]; patients: Patient[]; surgeries: Surgery[]; payments: Payment[]; revenueTxns: RevenueTransaction[]; entry: MonthlyEntry | null }>();
    const ensureDay = (date: string) => {
      if (!dayMap.has(date)) dayMap.set(date, { date, attendance: [], patients: [], surgeries: [], payments: [], revenueTxns: [], entry: null });
      return dayMap.get(date)!;
    };
    (elapsedDates || []).forEach((d) => ensureDay(d));
    hospAtt.forEach((a) => ensureDay(a.attendance_date).attendance.push(a));
    hospEntries.forEach((me) => { ensureDay((me.entry_date || me.month).substring(0, 10)).entry = me; });
    hospPatients.forEach((p) => {
      const d = [p.admission_date, p.surgery_date, p.follow_up_date, p.created_at].find(Boolean);
      if (d) ensureDay(d.substring(0, 10)).patients.push(p);
    });
    hospSurgeries.forEach((s) => { if (s.surgery_date) ensureDay(s.surgery_date.substring(0, 10)).surgeries.push(s); });
    hospPayments.forEach((pay) => { if (pay.payment_date) ensureDay(pay.payment_date.substring(0, 10)).payments.push(pay); });
    hospRevenueTxns.forEach((rt) => { ensureDay(rt.entry_date).revenueTxns.push(rt); });

    const days: DailyRow[] = Array.from(dayMap.values())
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((d) => {
        const attRow = d.attendance[0] || null;
        const attendanceStatusLabel = attRow ? attendanceLabel(attRow) : null;
        const colReason = attRow && dutyKindOf(attRow) === 'col' ? attRow.col_reason : null;
        const holidayName = isGovernment
          ? colContext.holidayNameOn(d.date)
          : new Date(`${d.date}T00:00:00Z`).getUTCDay() === weeklyOffDay(h) ? 'Weekly off' : null;
        const dayOp = (d.entry?.op_patients || 0) + d.revenueTxns.reduce((s, rt) => s + rt.op_count, 0);
        const dayIp = d.patients.filter((p) => p.patient_type === 'ip').length + d.revenueTxns.reduce((s, rt) => s + rt.ip_count, 0);
        const dayOpinion = (d.entry?.opinion_patients || 0) + d.revenueTxns.reduce((s, rt) => s + rt.opinion_count, 0);
        const caseCats: Partial<Record<SurgeryCategory, number>> = {};
        d.surgeries.forEach((s) => { const c = categorizeSurgery(s); caseCats[c] = (caseCats[c] || 0) + 1; });
        const dayProcedures = combineProcedures(caseCats, d.entry);
        const daySurgeries = dayProcedures.total;
        const dayFeesGenerated = entryGenerated(d.entry) + d.patients.reduce((s, p) => s + patientFee(p), 0)
          + d.revenueTxns.reduce((s, rt) => s + opF(rt.amount_generated), 0);
        const dayFeesReceived = recF((d.entry?.fees_received || 0) + d.payments.reduce((s, p) => s + p.amount, 0)
          + d.revenueTxns.reduce((s, rt) => s + rt.amount_received, 0));
        const hasAnyRecord = d.attendance.length > 0 || !!d.entry || d.patients.length > 0 || d.surgeries.length > 0 || d.payments.length > 0 || d.revenueTxns.length > 0;
        const isZeroActivity = attendanceStatusLabel === 'Duty' && dayOp === 0 && dayIp === 0 && dayOpinion === 0 && daySurgeries === 0;
        return {
          date: d.date,
          hospitalName: h.name,
          attendanceStatusLabel,
          colReason,
          holidayName,
          opCount: dayOp,
          ipCount: dayIp,
          opinionCount: dayOpinion,
          surgeriesCount: daySurgeries,
          procedures: combinedSummary(dayProcedures),
          feesGenerated: dayFeesGenerated,
          feesReceived: dayFeesReceived,
          pendingFees: dayFeesGenerated - dayFeesReceived,
          isMissing: !hasAnyRecord && !holidayName,
          isZeroActivity,
          hasAnyRecord,
        };
      });

    const missingEntryDates = days.filter((d) => d.isMissing).map((d) => d.date);

    return {
      hospital: h,
      opCount, ipCount, opinionCount,
      surgeriesCount: procedureTotal,
      surgeryCategories,
      feesGenerated, feesReceived, salary, revenue: salary + feesGenerated, payFlags: flags, overallPending, overallExcess,
      present,
      dutyCount: duties.length,
      dutyDates: duties.map((d) => d.attendance_date),
      leaveBreakdown,
      leaveDates: leaves.map((l) => ({ date: l.attendance_date, type: classifyLeave(l) })),
      colAccrued: hospColSummary.accrued,
      colRedeemed: hospColSummary.redeemed,
      colAvailable: hospColSummary.available,
      colWasted: hospColSummary.wasted,
      missingEntryDates,
      days,
      hasActivity:
        opCount > 0 || ipCount > 0 || opinionCount > 0 || procedureTotal > 0 || feesGenerated > 0 || salary > 0 ||
        present > 0 || leaves.length > 0 || extraDuties.length > 0 || overallPending > 0 || overallExcess > 0,
    };
  });
}
