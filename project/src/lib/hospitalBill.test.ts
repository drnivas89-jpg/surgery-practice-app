import { describe, expect, it } from 'vitest';
import { ageFlag, billNumber, daysOutstanding, monthRange, unpaidMonths } from './hospitalBill';

describe('hospital bill', () => {
  it('month range covers the whole month', () => {
    expect(monthRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('counts days from the month end and flags at 30 and 60 days', () => {
    expect(daysOutstanding('2026-11', '2026-11-20')).toBe(0);
    expect(daysOutstanding('2026-10', '2026-12-01')).toBe(31);
    expect(ageFlag(29)).toBeNull();
    expect(ageFlag(30)).toBe('30');
    expect(ageFlag(61)).toBe('60');
  });

  it('lists unpaid months oldest first for one hospital', () => {
    const tally = [
      { hospitalId: 'a', month: '2026-11', generated: 100, received: 0, pending: 100, excess: 0 },
      { hospitalId: 'a', month: '2026-09', generated: 50, received: 20, pending: 30, excess: 0 },
      { hospitalId: 'a', month: '2026-10', generated: 10, received: 10, pending: 0, excess: 0 },
      { hospitalId: 'b', month: '2026-08', generated: 10, received: 0, pending: 10, excess: 0 },
    ];
    const rows = unpaidMonths(tally, '2026-12-01', 'a');
    expect(rows.map((r) => [r.month, r.flag])).toEqual([['2026-09', '60'], ['2026-11', null]]);
  });

  it('bill number uses hospital initials and month', () => {
    expect(billNumber('Government Medical College Hospital', '2026-11')).toBe('GMCH-202611');
  });
});
