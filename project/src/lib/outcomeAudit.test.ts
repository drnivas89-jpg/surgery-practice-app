import { describe, expect, it } from 'vitest';
import { AuditCase, buildAudit, filterCases, fmtRate } from './outcomeAudit';

const c = (o: Partial<AuditCase>): AuditCase => ({ procedure: 'Lap chole', hospitalId: 'h1', date: '2026-10-10', clavien: null, woundInfection: null, readmission: null, stay: null, ...o });

describe('outcome audit', () => {
  const cases = [
    c({ clavien: 'none', woundInfection: false, readmission: false, stay: 2 }),
    c({ procedure: 'lap  Chole ', clavien: 'IIIb', woundInfection: true, readmission: true, stay: 6 }),
    c({ clavien: 'I', stay: 3 }),
    c({ procedure: 'Hernioplasty', hospitalId: 'h2', date: '2026-05-01', clavien: 'none', stay: 1 }),
  ];

  it('groups the same procedure however it was typed', () => {
    const { rows, total } = buildAudit(cases);
    expect(rows.map((r) => [r.procedure, r.cases])).toEqual([['Lap chole', 3], ['Hernioplasty', 1]]);
    expect(total.cases).toBe(4);
  });

  it('computes rates only over recorded cases', () => {
    const lap = buildAudit(cases).rows[0];
    expect(lap.major).toEqual({ yes: 1, recorded: 3, pct: 33.3 });
    expect(lap.anyComplication.yes).toBe(2);
    expect(fmtRate(lap.woundInfection)).toBe('50% (1/2)');
    expect(lap.stayMedian).toBe(3);
    expect(lap.stayMean).toBe(3.7);
    expect(lap.grades.IIIb).toBe(1);
  });

  it('filters by procedure, hospital and period', () => {
    expect(filterCases(cases, { procedure: 'LAP CHOLE' })).toHaveLength(3);
    expect(filterCases(cases, { hospitalId: 'h2' })).toHaveLength(1);
    expect(filterCases(cases, { start: '2026-06-01', end: '2026-12-31' })).toHaveLength(3);
  });
});
