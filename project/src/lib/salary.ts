import type { Attendance, Hospital } from './types';
import { classifyLeave } from './hospitalSummary';

// Monthly salary rules (decided 20 Dec 2026).
//
// Government hospital: the full monthly salary, every month. Leave never
// cuts pay; work on holidays earns COL instead of pay.
//
// Private hospital:
//   day salary   = monthly salary ÷ number of days in that month
//   week offs    = paid. Normally on the hospital's weekly off day (Sunday
//                  by default). A week off taken on another day is paid too,
//                  and that week's weekly off day becomes a normal working day.
//   week-off cap = paid week offs in a month = number of weekly off days in
//                  that month (4 or 5); each extra week off is loss of pay.
//   loss of pay  = every other leave type (CL, medical, EL, …).
//   extra duty   = paid one day salary each: a day marked Extra duty, or work
//                  on the weekly off day (unless a week off was taken on
//                  another day that week), or work on a government holiday.

export type PayRule = Pick<Hospital, 'is_government' | 'monthly_salary' | 'pay_salary' | 'pay_op_fees' | 'pay_procedure_fees' | 'weekly_off_day'>;

export interface PayFlags { salary: boolean; opFees: boolean; procedureFees: boolean }

/** What counts as revenue at this hospital. Old hospitals (no settings yet) keep counting fees, as before. */
export function payFlags(h: PayRule): PayFlags {
  if (h.is_government) return { salary: true, opFees: false, procedureFees: false };
  const anySet = h.pay_salary != null || h.pay_op_fees != null || h.pay_procedure_fees != null;
  if (!anySet) return { salary: false, opFees: true, procedureFees: true };
  return { salary: !!h.pay_salary, opFees: !!h.pay_op_fees, procedureFees: !!h.pay_procedure_fees };
}

export const weeklyOffDay = (h: PayRule) => (h.weekly_off_day ?? 0);

export const daysInMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** Monday of the week the date falls in (weeks run Monday–Sunday). */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const shift = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - shift);
  return d.toISOString().substring(0, 10);
}

export function countWeekdayInMonth(month: string, day: number): number {
  let n = 0;
  for (let i = 1; i <= daysInMonth(month); i++) {
    if (weekday(`${month}-${String(i).padStart(2, '0')}`) === day) n++;
  }
  return n;
}

export interface MonthSalary {
  hospitalId: string;
  month: string; // yyyy-mm
  monthlySalary: number;
  daySalary: number;
  lossOfPayDays: number;
  extraDutyDays: number;
  /** Paid week offs used / allowed this month (private only). */
  weekOffsTaken: number;
  weekOffsAllowed: number;
  earned: number;
}

type AttRow = Pick<Attendance, 'hospital_id' | 'attendance_date' | 'status' | 'leave_type' | 'compensated_working_date'>;

export function monthSalary(
  hospital: PayRule & { id: string },
  month: string,
  attendance: AttRow[],
  holidayNameOn: (date: string) => string | null = () => null,
): MonthSalary {
  const monthlySalary = Number(hospital.monthly_salary) || 0;
  const days = daysInMonth(month);
  const daySalary = monthlySalary / days;
  const base = { hospitalId: hospital.id, month, monthlySalary, daySalary, lossOfPayDays: 0, extraDutyDays: 0, weekOffsTaken: 0, weekOffsAllowed: 0, earned: monthlySalary };
  if (hospital.is_government || !payFlags(hospital).salary) return base;

  const offDay = weeklyOffDay(hospital);
  const rows = attendance.filter((a) => a.hospital_id === hospital.id && a.attendance_date.startsWith(month));
  const leaves = rows.filter((a) => a.status === 'leave');
  const isWeekOff = (a: AttRow) => classifyLeave(a as Attendance) === 'weekOff';

  const weekOffs = leaves.filter(isWeekOff);
  const allowed = countWeekdayInMonth(month, offDay);
  const otherLeave = leaves.length - weekOffs.length;
  const lossOfPayDays = otherLeave + Math.max(0, weekOffs.length - allowed);

  // Weeks where the week off was moved to another day: the usual off day is then a working day.
  const movedWeeks = new Set(weekOffs.filter((a) => weekday(a.attendance_date) !== offDay).map((a) => weekStart(a.attendance_date)));
  const extraDutyDays = rows.filter((a) => {
    if (a.status === 'leave') return false;
    if (a.status === 'extra_duty') return true;
    const d = a.attendance_date;
    if (holidayNameOn(d)) return true;
    return weekday(d) === offDay && !movedWeeks.has(weekStart(d));
  }).length;

  const earned = Math.max(0, monthlySalary - lossOfPayDays * daySalary + extraDutyDays * daySalary);
  return { ...base, lossOfPayDays, extraDutyDays, weekOffsTaken: weekOffs.length, weekOffsAllowed: allowed, earned: Math.round(earned) };
}

/** Salary for every hospital that pays one, for each month from `from` to `to` (yyyy-mm, inclusive). */
export function salaryByMonth(
  hospitals: (PayRule & { id: string })[],
  attendance: AttRow[],
  from: string,
  to: string,
  holidayNameOn?: (date: string) => string | null,
): MonthSalary[] {
  const months: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m++; if (m > 12) { m = 1; y++; }
    if (months.length > 240) break;
  }
  return hospitals
    .filter((h) => payFlags(h).salary && (Number(h.monthly_salary) || 0) > 0)
    .flatMap((h) => months.map((mo) => monthSalary(h, mo, attendance, holidayNameOn)));
}
