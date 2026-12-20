import { describe, expect, it } from 'vitest';
import { buildIncomeStatement } from './incomeStatement';

describe('income statement', () => {
  it('keeps to the financial year and nets expenses off salary + fees received', () => {
    const s = buildIncomeStatement({
      fyStart: 2026,
      hospitalIds: ['a', 'b'],
      feeTally: [
        { hospitalId: 'a', month: '2026-04', generated: 10000, received: 8000, pending: 2000, excess: 0 },
        { hospitalId: 'a', month: '2026-03', generated: 99999, received: 99999, pending: 0, excess: 0 }, // previous FY
      ],
      salaries: [{ hospitalId: 'b', month: '2027-03', monthlySalary: 50000, daySalary: 0, lossOfPayDays: 0, extraDutyDays: 0, weekOffsTaken: 0, weekOffsAllowed: 0, earned: 50000 }],
      expenses: [{ expense_date: '2026-06-01', category: 'Conference', amount: 3000 }, { expense_date: '2027-04-01', category: 'Travel', amount: 500 }],
      tds: [{ hospital_id: 'a', entry_date: '2027-01-10', amount: 800 }],
    });
    expect(s.hospitals.map((h) => h.hospitalId)).toEqual(['a', 'b']);
    expect(s.totals).toMatchObject({ salary: 50000, feesBilled: 10000, feesReceived: 8000, tds: 800, grossIncome: 58000, expenses: 3000, netIncome: 55000 });
  });
});
