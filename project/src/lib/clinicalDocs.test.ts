import { describe, expect, it } from 'vitest';
import { dischargeHtml, medicinesTable, prescriptionHtml, translateDosing } from './clinicalDocs';

const rx = {
  columns: [{ key: 'drug_name', label: 'Drug Name' }, { key: 'frequency', label: 'Dosage / Frequency' }, { key: 'days', label: 'No. of Days' }],
  rows: [{ drug_name: 'Tab. Paracetamol 650 mg', frequency: '1-1-1 after food', days: '5 days' }, { drug_name: '', frequency: '', days: '' }],
};

describe('clinical documents', () => {
  it('translates common dosing words into Tamil, leaving English alone', () => {
    expect(translateDosing('1-0-1 after food', 'ta')).toBe('1-0-1 உணவுக்குப் பின்');
    expect(translateDosing('BD x 5 days', 'ta')).toBe('நாளுக்கு இரண்டு முறை x 5 நாட்கள்');
    expect(translateDosing('after food', 'en')).toBe('after food');
  });

  it('prints medicines, skipping empty rows, and never translates the drug name', () => {
    const html = medicinesTable(rx, 'ta');
    expect(html).toContain('மருந்தின் பெயர்');
    expect(html).toContain('Tab. Paracetamol 650 mg');
    expect(html.match(/<tr>/g)?.length).toBe(2); // header + one medicine
  });

  it('escapes what the doctor typed', () => {
    const html = prescriptionHtml({ lang: 'en', patient: { patient_name: 'A <b>B</b>', age: 40, sex: 'male' }, date: '2026-12-01', rx });
    expect(html).toContain('A &lt;b&gt;B&lt;/b&gt;');
    expect(html).toContain('01-12-2026');
  });

  it('discharge summary in Tamil has Tamil headings and the warning signs', () => {
    const html = dischargeHtml({
      lang: 'ta', patient: { patient_name: 'X', age: 50, sex: 'female', diagnosis: 'Gallstones' }, admissionDate: '2026-11-20', dischargeDate: '2026-11-23',
      treatmentType: 'surgical', procedures: [{ name: 'Lap cholecystectomy', date: '2026-11-21' }], rx, advice: 'Walk daily',
    });
    expect(html).toContain('டிஸ்சார்ஜ் சுருக்கம்');
    expect(html).toContain('Lap cholecystectomy');
    expect(html).toContain('காய்ச்சல்');
  });
});
