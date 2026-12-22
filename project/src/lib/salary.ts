import type { Attendance, Hospital } from './types';
import { classifyLeave } from './hospitalSummary';

// Monthly salary rules (updated 22 Dec 2026).
//
// Government hospital: monthly salary. Every leave is paid except Loss of pay;
// each Loss-of-pay day is deducted at the day salary (salary ÷ days in the
// month). Work on holidays earns COL, not pay.
//
// Private hospital with a monthly salary:
//   day salary  = monthly salary ÷ number of days in that month
//   week off    = 1 paid day off a week (Mon–Sun), usually the hospital's weekly
//                 off day (Sunday by default) but any day of that week is fine
//   extra duty  = a week worked on all 7 days without a week off earns 1 extra
//                 day's pay (days marked Extra duty count too)
//   loss of pay = every other day off, and a second week off in the same week
// Each week belongs to the month its weekly off day falls in.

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

const isoDate = (d: Date) => d.toISOString().substring(0, 10);
const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return isoDate(d); };

/** The Mon–Sun weeks whose weekly off day falls in this month. */
export function weeksOfMonth(month: string, offDay: number): string[][] {
  const weeks: string[][] = [];
  for (let i = 1; i <= daysInMonth(month); i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`;
    if (weekday(d) !== offDay) continue;
    const mon = weekStart(d);
    weeks.push(Array.from({ length: 7 }, (_, k) => addDays(mon, k)));
  }
  return weeks;
}

export function monthSalary(
  hospital: PayRule & { id: string },
  month: string,
  attendance: AttRow[],
): MonthSalary {
  const monthlySalary = Number(hospital.monthly_salary) || 0;
  const days = daysInMonth(month);
  const daySalary = monthlySalary / days;
  const base = { hospitalId: hospital.id, month, monthlySalary, daySalary, lossOfPayDays: 0, extraDutyDays: 0, weekOffsTaken: 0, weekOffsAllowed: 0, earned: monthlySalary };
  const mine = attendance.filter((a) => a.hospital_id === hospital.id);
  const inMonth = mine.filter((a) => a.attendance_date.startsWith(month));
  const kind = (a: AttRow) => classifyLeave(a as Attendance);

  if (hospital.is_government) {
    const lossOfPayDays = inMonth.filter((a) => a.status === 'leave' && kind(a) === 'lop').length;
    return { ...base, lossOfPayDays, earned: Math.round(Math.max(0, monthlySalary - lossOfPayDays * daySalary)) };
  }
  if (!payFlags(hospital).salary) return base;

  const byDate = new Map(mine.map((a) => [a.attendance_date, a]));
  let lossOfPayDays = inMonth.filter((a) => a.status === 'leave' && kind(a) !== 'weekOff').length;
  let extraDutyDays = 0;
  let weekOffsTaken = 0;
  const weeks = weeksOfMonth(month, weeklyOffDay(hospital));
  for (const week of weeks) {
    const rows = week.map((d) => byDate.get(d));
    const offs = rows.filter((a) => a?.status === 'leave' && kind(a) === 'weekOff').length;
    weekOffsTaken += offs;
    lossOfPayDays += Math.max(0, offs - 1);
    const marked = rows.filter((a) => a?.status === 'extra_duty').length;
    const workedAll = rows.every((a) => a && a.status !== 'leave');
    extraDutyDays += offs === 0 && workedAll ? Math.max(1, marked) : marked;
  }
  const earned = Math.max(0, monthlySalary - lossOfPayDays * daySalary + extraDutyDays * daySalary);
  return { ...base, lossOfPayDays, extraDutyDays, weekOffsTaken, weekOffsAllowed: weeks.length, earned: Math.round(earned) };
}

/** Salary for every hospital that pays one, for each month from `from` to `to` (yyyy-mm, inclusive). */
export function salaryByMonth(
  hospitals: (PayRule & { id: string })[],
  attendance: AttRow[],
  from: string,
  to: string,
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
    .flatMap((h) => months.map((mo) => monthSalary(h, mo, attendance)));
}
