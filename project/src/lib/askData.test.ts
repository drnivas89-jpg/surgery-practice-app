import { describe, expect, it } from 'vitest';
import { answerQuery, AskSources } from './askData';

const src = {
  hospitals: [{ id: 'h1', name: 'GH' }, { id: 'h2', name: 'City' }],
  patients: [{ id: 'p1', hospital_id: 'h1' }, { id: 'p2', hospital_id: 'h2' }],
  surgeries: [
    { id: 's1', patient_id: 'p1', procedure_name: 'Inguinal hernia repair', surgery_date: '2026-03-02', role: 'done_by_me', procedure_category: 'Major', surgery_type: '' },
    { id: 's2', patient_id: 'p2', procedure_name: 'Lap hernia TEP', surgery_date: '2026-05-02', role: 'assisted_by_me', procedure_category: 'Major', surgery_type: '' },
    { id: 's3', patient_id: 'p2', procedure_name: 'Thyroidectomy', surgery_date: '2025-05-02', role: 'done_by_me', procedure_category: 'Major', surgery_type: '' },
  ],
  payments: [], monthlyEntries: [], revenueTransactions: [], attendance: [], expenses: [], today: '2026-12-20',
} as unknown as AskSources;

describe('ask your data', () => {
  it('counts matching surgeries in a period, by hospital', () => {
    const a = answerQuery({ measure: 'surgeries', procedure: 'hernia', from: '2026-01-01', to: '2026-12-20', groupBy: 'hospital', title: 'Hernias this year' }, src);
    expect(a.total).toBe(2);
    expect(a.rows).toEqual([{ label: 'GH', value: 1 }, { label: 'City', value: 1 }]);
  });
  it('filters by role', () => {
    expect(answerQuery({ measure: 'surgeries', role: 'done' }, src).total).toBe(2);
  });
});
