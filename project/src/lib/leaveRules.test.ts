import { describe, expect, it } from 'vitest';
import { extraWeekOffs } from './leaveRules';

describe('one week off a week', () => {
  it('flags a week with two week offs', () => {
    const wo = (d: string) => ({ hospital_id: 'h', attendance_date: d, status: 'leave' as const, leave_type: 'week_off', compensated_working_date: null });
    expect(extraWeekOffs([wo('2026-12-09'), wo('2026-12-13'), wo('2026-12-20')], [{ id: 'h', name: 'GH' }], '2026-12-01'))
      .toEqual([{ hospitalId: 'h', hospital: 'GH', week: '2026-12-07', count: 2 }]);
  });
});
