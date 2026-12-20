import { describe, expect, it } from 'vitest';
import { documentFiles } from './docSync';

describe('document copies', () => {
  it('puts PPTs under Classes/<topic> and patient files under Patients/<ID name>, each once', () => {
    const files = documentFiles({
      classes: [{ topic: 'Inguinal hernia', class_date: '2026-12-23', ppt_paths: ['u/class-ppt/abc.pptx'] }, { topic: 'Again', class_date: null, ppt_paths: ['u/class-ppt/abc.pptx'] }],
      patients: [{ id: 'p', unique_id: '07/12/2026', patient_name: 'Ravi', discharge_summary_path: 'u/discharge/d.pdf' }],
      followUps: [{ patient_id: 'p', type: 'biopsy', report_number: 'H-12', report_image_paths: ['u/hpe/1.jpg'] }],
      investigations: [],
    });
    expect(files).toEqual([
      { path: 'u/class-ppt/abc.pptx', folder: ['Classes', 'Inguinal hernia'], name: '2026-12-23 abc.pptx' },
      { path: 'u/discharge/d.pdf', folder: ['Patients', '07-12-2026 Ravi'], name: 'Discharge summary d.pdf' },
      { path: 'u/hpe/1.jpg', folder: ['Patients', '07-12-2026 Ravi'], name: 'HPE H-12 1 1.jpg' },
    ]);
  });
});
