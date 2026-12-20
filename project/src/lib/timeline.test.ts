import { describe, expect, it } from 'vitest';
import { buildTimeline } from './timeline';
import type { Patient } from './types';

const patient = {
  id: 'p1', created_at: '2026-03-01T10:00:00Z', patient_type: 'ip', diagnosis: 'Gallstones',
  admission_date: '2026-03-02', discharge_date: '2026-03-05', discharge_advice: 'Rest', follow_up_date: '2026-04-01',
} as unknown as Patient;

describe('patient timeline', () => {
  it('orders events newest first, with care order on the same day', () => {
    const t = buildTimeline({
      patient, surgeries: [{ surgery_date: '2026-03-03', procedure_name: 'Lap chole', image_paths: ['a', 'b'] }] as never,
      investigations: [{ investigation_date: '2026-03-02', investigation_name: 'USG', value: 'GB calculi', attachment_paths: [] }] as never,
      pathology: [], visits: [{ visit_date: '2026-03-12', notes: 'Wound healed' }] as never,
      payments: [{ payment_date: '2026-03-05', amount: 25000, notes: '' }] as never, today: '2026-03-20',
    });
    expect(t.map((e) => e.kind)).toEqual(['follow_up_due', 'visit', 'payment', 'discharged', 'surgery', 'investigation', 'admitted', 'registered']);
    expect(t.find((e) => e.kind === 'surgery')?.photos).toBe(2);
  });
  it('drops a follow-up date already in the past', () => {
    const t = buildTimeline({ patient, surgeries: [], investigations: [], pathology: [], visits: [], payments: [], today: '2026-05-01' });
    expect(t.some((e) => e.kind === 'follow_up_due')).toBe(false);
  });
});
