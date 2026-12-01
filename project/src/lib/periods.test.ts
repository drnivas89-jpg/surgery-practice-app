import { describe, expect, it } from 'vitest';
import { matchPreset, presetLabel, presetRange } from './periods';

describe('report periods', () => {
  it('computes each period up to today', () => {
    const today = '2026-12-01';
    expect(presetRange('month', today)).toEqual({ start: '2026-12-01', end: today });
    expect(presetRange('last6', today)).toEqual({ start: '2026-07-01', end: today });
    expect(presetRange('year', today)).toEqual({ start: '2026-01-01', end: today });
    expect(presetRange('fy', today)).toEqual({ start: '2026-04-01', end: today });
    expect(presetRange('all', today)).toEqual({ start: '', end: '' });
  });

  it('uses the previous April before the financial year turns, and crosses years for last 6 months', () => {
    expect(presetRange('fy', '2027-02-10').start).toBe('2026-04-01');
    expect(presetRange('last6', '2027-02-10').start).toBe('2026-09-01');
    expect(presetLabel('fy', '2027-02-10')).toBe('FY 2026–27 (Apr–Mar)');
  });

  it('recognises a chosen preset, and treats other dates as custom', () => {
    expect(matchPreset('2026-04-01', '2026-12-01', '2026-12-01')).toBe('fy');
    expect(matchPreset('', '', '2026-12-01')).toBe('all');
    expect(matchPreset('2026-03-05', '2026-11-20', '2026-12-01')).toBeNull();
  });
});
