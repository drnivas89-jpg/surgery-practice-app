import { describe, expect, it } from 'vitest';
import { matchHospital, parseCommand, usualHospital } from './commands';

describe('voice / typed commands', () => {
  it('reads a daily log', () => {
    expect(parseCommand('12 OP, 2 major, one endoscopy, fees 5,000, procedure fees 12000, received 3000 at GH')).toMatchObject({
      kind: 'daily', op: 12, major: 2, endoscopy: 1, opFees: 5000, procedureFees: 12000, received: 3000, hospitalHint: 'gh', dayOffset: 0,
    });
  });
  it('reads duty and leave', () => {
    expect(parseCommand('yesterday 24 hour duty at government hospital')).toMatchObject({ kind: 'daily', dayOffset: -1, duty24: true, hospitalHint: 'government hospital' });
    expect(parseCommand('casual leave tomorrow')).toMatchObject({ kind: 'daily', dayOffset: 1, leave: 'casual' });
    expect(parseCommand('EL leave')).toMatchObject({ leave: 'el' });
  });
  it('reads a new patient', () => {
    expect(parseCommand('OP Ramesh Kumar 45 male right inguinal hernia fees 300 review in 2 weeks')).toEqual({
      kind: 'patient', patientType: 'op', name: 'Ramesh Kumar', age: 45, sex: 'male', mobile: undefined,
      diagnosis: 'Right inguinal hernia', fees: 300, followUpDays: 14, hospitalHint: undefined,
    });
    expect(parseCommand('Lakshmi 52 years female thyroid swelling')).toMatchObject({ name: 'Lakshmi', age: 52, sex: 'female', diagnosis: 'Thyroid swelling' });
  });
  it('reads search and questions', () => {
    expect(parseCommand('open Ramesh')).toEqual({ kind: 'search', query: 'Ramesh' });
    expect(parseCommand('How many hernias did I do this year')).toMatchObject({ kind: 'question' });
    expect(parseCommand('blah blah')).toMatchObject({ kind: 'unknown' });
  });
  it('matches spoken hospital names', () => {
    const hs = [{ id: '1', name: 'Government Hospital Salem' }, { id: '2', name: 'City Care Hospital' }];
    expect(matchHospital('gh', hs)?.id).toBe('1');
    expect(matchHospital('city care', hs)?.id).toBe('2');
    expect(matchHospital('nowhere', hs)).toBeNull();
  });
  it('knows the usual hospital for a weekday', () => {
    const att = [
      { hospital_id: 'a', attendance_date: '2026-12-07', status: 'present' }, // Monday
      { hospital_id: 'a', attendance_date: '2026-12-14', status: 'present' },
      { hospital_id: 'b', attendance_date: '2026-12-15', status: 'present' }, // Tuesday
    ];
    expect(usualHospital(att, '2026-12-21')).toBe('a'); // Monday
  });
});

describe('AI reply reading', () => {
  it('finds the JSON object inside a reply', async () => {
    const { extractJson } = await import('./ai');
    expect(extractJson<{ a: number }>('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
});

describe('reading an OP slip without AI', () => {
  it('finds name, age/sex, mobile and diagnosis', async () => {
    const { readSlipText } = await import('./interpret');
    const slip = 'GOVT HOSPITAL SALEM\nOP No: 2231\nName: ramesh kumar   Age: 45  Sex: M\nMobile: 98765 43210\nDiagnosis: Right inguinal hernia\n';
    expect(readSlipText(slip)).toEqual({ kind: 'patient', name: 'Ramesh Kumar', age: 45, sex: 'male', mobile: '9876543210', diagnosis: 'Right inguinal hernia' });
  });
});
