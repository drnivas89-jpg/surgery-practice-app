import { describe, expect, it } from 'vitest';
import { previousMonth, showMonthlySummary } from './monthlySummary';

describe('monthly summary', () => {
  it('picks last month, across the new year', () => {
    expect(previousMonth('2027-01-01')).toBe('2026-12');
    expect(previousMonth('2026-12-03')).toBe('2026-11');
  });
  it('shows in the first week only', () => {
    expect(showMonthlySummary('2026-12-07')).toBe(true);
    expect(showMonthlySummary('2026-12-08')).toBe(false);
  });
});
