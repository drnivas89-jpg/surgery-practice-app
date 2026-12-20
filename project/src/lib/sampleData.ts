import { supabase } from './supabase';
import { todayLocalDateStr } from './helpers';
import { isTestCopy } from './appEnv';

// Sample records for the TEST COPY only, so every screen has something to
// try changes on. Refuses to run on the live app.

const shift = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return todayLocalDateStr(d);
};

export async function loadSampleData(): Promise<string> {
  if (!isTestCopy()) throw new Error('Sample data can only be added in the test copy.');
  const today = todayLocalDateStr();
  const must = <T,>(r: { data: T | null; error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
    return r.data as T;
  };

  const hospitals = must(await supabase.from('hospitals').insert([
    { name: 'Government District Hospital (TEST)', is_government: true, pay_salary: true, monthly_salary: 90000 },
    { name: 'City Care Private Hospital (TEST)', pay_salary: true, pay_op_fees: true, pay_procedure_fees: true, monthly_salary: 60000, weekly_off_day: 0 },
  ]).select('id, name')) as { id: string; name: string }[];
  const [gov, pvt] = hospitals;

  const people = [
    { n: 'Test Patient Arun', age: 45, sex: 'male', h: gov.id, dx: 'Right inguinal hernia', proc: 'Lichtenstein hernioplasty', cat: 'Major', d: -20, ci: 'none', wi: false, re: false, los: 2, tags: ['Hernia'] },
    { n: 'Test Patient Meena', age: 38, sex: 'female', h: gov.id, dx: 'Symptomatic gallstones', proc: 'Lap cholecystectomy', cat: 'Major', d: -12, ci: 'II', wi: true, re: false, los: 4, tags: ['Hepatobiliary', 'Laparoscopy'] },
    { n: 'Test Patient Kavitha', age: 32, sex: 'female', h: pvt.id, dx: 'Fibroadenoma left breast', proc: 'Excision of fibroadenoma', cat: 'Minor', d: -8, ci: 'none', wi: false, re: false, los: 1, tags: ['Breast'] },
    { n: 'Test Patient Ravi', age: 56, sex: 'male', h: pvt.id, dx: 'Multinodular goitre', proc: 'Total thyroidectomy', cat: 'Major', d: -40, ci: 'IIIb', wi: false, re: true, los: 6, tags: ['Thyroid'] },
    { n: 'Test Patient Selvi', age: 60, sex: 'female', h: gov.id, dx: 'Dyspepsia', proc: 'Upper GI endoscopy', cat: 'Endoscopy', d: -3, ci: 'none', wi: null, re: null, los: null, tags: ['Endoscopy', 'Upper GI'] },
  ];

  let n = 0;
  for (const p of people) {
    n++;
    const date = shift(today, p.d);
    const patient = must(await supabase.from('patients').insert({
      hospital_id: p.h, unique_id: `TEST-${String(n).padStart(3, '0')}`, patient_name: p.n, age: p.age, sex: p.sex,
      mobile_number: '9000000000', diagnosis: p.dx, patient_type: p.cat === 'Major' ? 'ip' : 'op', treatment_type: 'surgical',
      surgery_date: date, admission_date: p.cat === 'Major' ? shift(date, -1) : null, discharge_date: p.los ? shift(date, p.los) : null,
      fees: p.cat === 'Major' ? 15000 : 3000, discharge_advice: 'Wound care daily. Review after 7 days.',
      prescription_items: { columns: [{ key: 'drug_name', label: 'Drug Name' }, { key: 'dose', label: 'Dose' }, { key: 'frequency', label: 'Dosage / Frequency' }, { key: 'days', label: 'No. of Days' }, { key: 'instructions', label: 'Instructions' }], rows: [{ drug_name: 'Tab. Paracetamol', dose: '650 mg', frequency: '1-1-1', days: '5 days', instructions: 'after food' }, { drug_name: 'Tab. Pantoprazole', dose: '40 mg', frequency: '1-0-0', days: '5 days', instructions: 'before food' }] },
    }).select('id').single()) as { id: string };
    await supabase.from('surgeries').insert({
      patient_id: patient.id, procedure_name: p.proc, procedure_category: p.cat, surgery_type: '', role: 'done_by_me', surgery_date: date,
      anaesthesia_type: p.cat === 'Endoscopy' ? 'Local' : 'General', implants: p.tags.includes('Hernia') ? 'Polypropylene mesh 15 x 7.5 cm' : '',
      procedure_notes: 'Sample operative notes for testing.', clavien_dindo: p.ci,
      wound_infection: p.wi, readmission_30d: p.re, length_of_stay: p.los, topic_tags: p.tags, operative_findings: 'Sample findings.',
    });
  }

  // Daily entries for the last 2 weeks, with fees partly unpaid.
  const entries = [];
  for (let i = 1; i <= 14; i++) {
    const date = shift(today, -i);
    for (const h of hospitals) {
      entries.push({ hospital_id: h.id, entry_date: date, month: `${date.substring(0, 7)}-01`, op_patients: 10 + (i % 5), opinion_patients: i % 3, ip_patients: 0, fees_generated: h.id === pvt.id ? 2000 : 0, fees_received: h.id === pvt.id && i % 2 ? 2000 : 0, notes: '' });
    }
  }
  await supabase.from('monthly_entries').insert(entries);
  // A 24-hour duty at the government hospital (the next day becomes PDO when saved through the app).
  await supabase.from('attendance').insert([
    { hospital_id: gov.id, attendance_date: shift(today, -6), status: 'present', duty_type: 'duty', notes: '' },
    { hospital_id: gov.id, attendance_date: shift(today, -5), status: 'leave', leave_type: 'pdo', notes: 'Auto PDO after 24-hour duty' },
  ]);
  return `Added 2 test hospitals, ${people.length} patients with surgeries, 2 weeks of daily entries and a 24-hour duty.`;
}
