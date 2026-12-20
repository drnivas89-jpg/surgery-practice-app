import { describe, expect, it } from 'vitest';
import { countWeekdayInMonth, monthSalary, payFlags, weekStart } from './salary';

const leave = (date: string, type: string) => ({ hospital_id: 'p', attendance_date: date, status: 'leave' as const, leave_type: type, compensated_working_date: null });
const duty = (date: string, status: 'present' | 'extra_duty' = 'present') => ({ hospital_id: 'p', attendance_date: date, status, leave_type: null, compensated_working_date: null });
const priv = { id: 'p', is_government: false, monthly_salary: 31000, pay_salary: true, pay_op_fees: false, pay_procedure_fees: false, weekly_off_day: 0 };

describe('salary', () => {
  it('counts Sundays', () => {
    expect(countWeekdayInMonth('2026-03', 0)).toBe(5); // March 2026 has 5 Sundays
    expect(countWeekdayInMonth('2026-02', 0)).toBe(4);
  });
  it('weeks start on Monday', () => {
    expect(weekStart('2026-03-08')).toBe('2026-03-02'); // Sunday -> Monday before
    expect(weekStart('2026-03-02')).toBe('2026-03-02');
  });
  it('government: full salary whatever the leave', () => {
    const r = monthSalary({ ...priv, is_government: true }, '2026-03', [leave('2026-03-03', 'casual')]);
    expect(r.earned).toBe(31000);
  });
  it('private: day salary = monthly / days in month; non week-off leave is loss of pay', () => {
    const r = monthSalary(priv, '2026-03', [leave('2026-03-03', 'casual'), leave('2026-03-04', 'el')]);
    expect(r.daySalary).toBe(1000);
    expect(r.lossOfPayDays).toBe(2);
    expect(r.earned).toBe(29000);
  });
  it('week offs beyond the number of Sundays are loss of pay', () => {
    const rows = ['01', '08', '15', '22', '29', '10'].map((d) => leave(`2026-03-${d}`, 'week_off'));
    const r = monthSalary(priv, '2026-03', rows); // 6 week offs, 5 Sundays
    expect(r.lossOfPayDays).toBe(1);
    expect(r.earned).toBe(30000);
  });
  it('work on Sunday is extra duty, unless the week off moved to another day that week', () => {
    const r1 = monthSalary(priv, '2026-03', [duty('2026-03-08')]);
    expect(r1.extraDutyDays).toBe(1);
    expect(r1.earned).toBe(32000);
    const r2 = monthSalary(priv, '2026-03', [leave('2026-03-04', 'week_off'), duty('2026-03-08')]);
    expect(r2.extraDutyDays).toBe(0);
    expect(r2.earned).toBe(31000);
  });
  it('marked extra duty and government-holiday work are extra duty', () => {
    const r = monthSalary(priv, '2026-03', [duty('2026-03-03', 'extra_duty'), duty('2026-03-05')], (d) => (d === '2026-03-05' ? 'Holiday' : null));
    expect(r.extraDutyDays).toBe(2);
  });
  it('old hospitals without settings keep counting fees', () => {
    expect(payFlags({ is_government: false })).toEqual({ salary: false, opFees: true, procedureFees: true });
    expect(payFlags({ is_government: true, pay_op_fees: true })).toEqual({ salary: true, opFees: false, procedureFees: false });
  });
});
