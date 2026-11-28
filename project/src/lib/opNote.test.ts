import { describe, expect, it } from 'vitest';
import { noteMatchesPatient, parseNoteDate, parseOperativeNote, proposeCaseUpdates } from './opNote';

// Text as on-device recognition returns it: one line per printed line.
const printed = `GOVT. HEAD QUARTERS HOSPITAL
OPERATIVE NOTE
Name: Suresh Babu 54/M UHID: 0042-7781
Date of Surgery: 26/11/2026
Diagnosis: Right indirect inguinal hernia
Procedure: Lichtenstein mesh hernioplasty (R)
Anaesthesia: Spinal
Surgeon: Dr. A. Kumar
Assistant: Dr. P. Devi
Findings:
Indirect sac 4 cm, contents omentum
Cord structures normal
Procedure details:
Inguinal incision, sac dissected and reduced
Prolene mesh 15x7.5 cm fixed
Implants: Prolene mesh 15 x 7.5 cm
Post-op orders:
Inj ceftriaxone 1 g IV BD`;

describe('reading an operative note', () => {
  it('reads a typical printed note', () => {
    const n = parseOperativeNote(printed);
    expect(n.patientName).toBe('Suresh Babu');
    expect(n.uhid).toBe('0042-7781');
    expect(n.date).toBe('2026-11-26');
    expect(n.diagnosis).toBe('Right indirect inguinal hernia');
    expect(n.procedure).toBe('Lichtenstein mesh hernioplasty (R)');
    expect(n.anaesthesia).toBe('Spinal');
    expect(n.implants).toBe('Prolene mesh 15 x 7.5 cm');
    expect(n.findings).toBe('Indirect sac 4 cm, contents omentum\nCord structures normal');
    expect(n.steps).toBe('Inguinal incision, sac dissected and reduced\nProlene mesh 15x7.5 cm fixed');
  });

  it('handles values on the line after the label, and other spellings', () => {
    const n = parseOperativeNote('Pt name\nMeena Devi\nDOS - 3rd Dec 2026\nPost-op diagnosis :\nAcute appendicitis\nOperation done:\nLaparoscopic appendectomy\nType of anesthesia GA\nIntra-op findings\nInflamed appendix, no perforation');
    expect(n.date).toBe('2026-12-03');
    expect(n.diagnosis).toBe('Acute appendicitis');
    expect(n.procedure).toBe('Laparoscopic appendectomy');
    expect(n.anaesthesia).toBe('GA');
    expect(n.findings).toBe('Inflamed appendix, no perforation');
  });

  it('parses Indian date formats', () => {
    expect(parseNoteDate('26-11-26')).toBe('2026-11-26');
    expect(parseNoteDate('26.11.2026')).toBe('2026-11-26');
    expect(parseNoteDate('26th November, 2026')).toBe('2026-11-26');
    expect(parseNoteDate('2026-11-26')).toBe('2026-11-26');
    expect(parseNoteDate('45/13/2026')).toBeNull();
    expect(parseNoteDate('Mesh 15x7.5')).toBeNull();
  });
});

describe('checking the note belongs to the case', () => {
  const patient = { patient_name: 'Suresh Babu', unique_id: '0042-7781' };
  it('matches by name or hospital ID', () => {
    expect(noteMatchesPatient({ patientName: 'S. Babu' }, patient)).toBe('match');
    expect(noteMatchesPatient({ uhid: '00427781' }, patient)).toBe('match');
    expect(noteMatchesPatient({ patientName: 'Meena Devi' }, patient)).toBe('mismatch');
    expect(noteMatchesPatient({}, patient)).toBe('unknown');
  });
});

describe('proposing case updates', () => {
  const note = parseOperativeNote(printed);
  const empty = { procedure_name: '', surgery_date: null, anaesthesia_type: '', implants: '', procedure_notes: '', diagnosis: null };

  it('pre-ticks only empty fields, and nothing when the patient does not match', () => {
    const p = proposeCaseUpdates(note, { ...empty, procedure_name: 'Hernioplasty' }, 'match');
    const byKey = Object.fromEntries(p.map((x) => [x.key, x]));
    expect(byKey.procedure_name).toMatchObject({ current: 'Hernioplasty', apply: false });
    expect(byKey.surgery_date).toMatchObject({ proposed: '2026-11-26', apply: true });
    expect(byKey.procedure_notes.proposed).toMatch(/^Findings: Indirect sac/);
    expect(byKey.procedure_notes.proposed).toMatch(/Procedure: Inguinal incision/);
    expect(proposeCaseUpdates(note, empty, 'mismatch').every((x) => !x.apply)).toBe(true);
  });

  it('leaves out fields that already say the same thing', () => {
    const same = proposeCaseUpdates(note, { ...empty, anaesthesia_type: 'spinal', surgery_date: '2026-11-26T00:00:00Z' }, 'match');
    expect(same.map((x) => x.key)).not.toContain('anaesthesia_type');
    expect(same.map((x) => x.key)).not.toContain('surgery_date');
  });
});

describe('reading an HPE report', () => {
  const report = `DEPARTMENT OF PATHOLOGY
HISTOPATHOLOGY REPORT
Name: Suresh Babu  Age/Sex: 54/M
HPE No: H-1234/26        Date: 02/12/2026
Specimen: Hernial sac
Gross: Received a grey white tissue bit measuring 3x2 cm
Microscopy: Sections show fibrocollagenous tissue
Impression:
Hernial sac - no evidence of malignancy
Pathologist`;

  it('recognises a histopathology report', async () => {
    const { looksLikeHpe } = await import('./opNote');
    expect(looksLikeHpe(report)).toBe(true);
    expect(looksLikeHpe(printed)).toBe(false);
  });

  it('reads report number, date and impression', async () => {
    const { parseHpeReport } = await import('./opNote');
    const r = parseHpeReport(report);
    expect(r.reportNumber).toBe('H-1234/26');
    expect(r.date).toBe('2026-12-02');
    expect(r.diagnosis).toBe('Hernial sac - no evidence of malignancy');
    expect(r.patientName).toBe('Suresh Babu');
  });

  it('handles "Biopsy No." and a final diagnosis on the same line', async () => {
    const { parseHpeReport } = await import('./opNote');
    const r = parseHpeReport('Biopsy No. B/2026/1102\nFinal diagnosis: Infiltrating ductal carcinoma, grade 2\nMargins free of tumour\nAdvice: IHC');
    expect(r.reportNumber).toBe('B/2026/1102');
    expect(r.diagnosis).toBe('Infiltrating ductal carcinoma, grade 2 Margins free of tumour');
  });
});
