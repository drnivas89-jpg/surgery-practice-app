import { describe, expect, it } from 'vitest';
import { countWeekdayInMonth, monthSalary, payFlags, weekStart, weeksOfMonth } from './salary';

const leave = (date: string, type: string) => ({ hospital_id: 'p', attendance_date: date, status: 'leave' as const, leave_type: type, compensated_working_date: null });
const duty = (date: string, status: 'present' | 'extra_duty' = 'present') => ({ hospital_id: 'p', attendance_date: date, status, leave_type: null, compensated_working_date: null });
const priv = { id: 'p', is_government: false, monthly_salary: 31000, pay_salary: true, pay_op_fees: false, pay_procedure_fees: false, weekly_off_day: 0 };
const gov = { ...priv, is_government: true };
/** Duty every day from..to except the given dates. */
const dutyRange = (from: number, to: number, except: number[] = []) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((d) => !except.includes(d)).map((d) => duty(`2026-03-${String(d).padStart(2, '0')}`));

describe('salary', () => {
  it('counts Sundays and weeks', () => {
    expect(countWeekdayInMonth('2026-03', 0)).toBe(5); // March 2026 has 5 Sundays
    expect(weekStart('2026-03-08')).toBe('2026-03-02');
    expect(weeksOfMonth('2026-03', 0)).toHaveLength(5);
    expect(weeksOfMonth('2026-03', 0)[0]).toEqual(['2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28', '2026-03-01']);
  });

  it('government: all leave is paid except loss of pay', () => {
    const r = monthSalary(gov, '2026-03', [leave('2026-03-03', 'casual'), leave('2026-03-04', 'el'), leave('2026-03-05', 'medical'), leave('2026-03-06', 'permitted'), leave('2026-03-09', 'lop')]);
    expect(r.daySalary).toBe(1000);
    expect(r.lossOfPayDays).toBe(1);
    expect(r.earned).toBe(30000);
  });

  it('private: Sunday week offs, full month worked otherwise = full salary', () => {
    const r = monthSalary(priv, '2026-03', [...dutyRange(2, 31, [8, 15, 22, 29]), ...['08', '15', '22', '29'].map((d) => leave(`2026-03-${d}`, 'week_off')),
      ...['2026-02-23', '2026-02-24', '2026-02-25', '2026-02-26', '2026-02-27', '2026-02-28'].map((d) => duty(d)), leave('2026-03-01', 'week_off')]);
    expect(r).toMatchObject({ lossOfPayDays: 0, extraDutyDays: 0, weekOffsTaken: 5, weekOffsAllowed: 5, earned: 31000 });
  });

  it('private: a week off on another day is fine; a second one in the same week is loss of pay', () => {
    const r1 = monthSalary(priv, '2026-03', [leave('2026-03-11', 'week_off'), duty('2026-03-15')]);
    expect(r1.lossOfPayDays).toBe(0);
    const r2 = monthSalary(priv, '2026-03', [leave('2026-03-11', 'week_off'), leave('2026-03-15', 'week_off')]);
    expect(r2.lossOfPayDays).toBe(1);
  });

  it('private: a week worked all 7 days without a week off earns 1 extra day', () => {
    const r = monthSalary(priv, '2026-03', dutyRange(9, 15)); // Mon 9 – Sun 15
    expect(r.extraDutyDays).toBe(1);
    expect(r.earned).toBe(32000);
  });

  it('private: any other leave is loss of pay', () => {
    const r = monthSalary(priv, '2026-03', [leave('2026-03-03', 'casual'), leave('2026-03-04', 'lop')]);
    expect(r.lossOfPayDays).toBe(2);
    expect(r.earned).toBe(29000);
  });

  it('old hospitals without settings keep counting fees', () => {
    expect(payFlags({ is_government: false })).toEqual({ salary: false, opFees: true, procedureFees: true });
    expect(payFlags({ is_government: true, pay_op_fees: true })).toEqual({ salary: true, opFees: false, procedureFees: false });
  });
});
