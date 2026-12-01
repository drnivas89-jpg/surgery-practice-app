import { Letterhead } from './leaveBalance';
import { esc, footerHtml, letterheadHtml, multiline } from './printDoc';
import { PrescriptionTableData } from './types';

// Prescription, discharge summary and operative note, printed on the
// doctor's letterhead. Prescription and discharge summary come in English
// or Tamil (headings, and common dosing words in the medicine table); what
// the doctor typed is printed as written.

export type DocLang = 'en' | 'ta';

const T = {
  en: {
    prescription: 'Prescription', discharge: 'Discharge summary', opnote: 'Operative note',
    name: 'Name', ageSex: 'Age / Sex', id: 'ID', date: 'Date', hospital: 'Hospital', mobile: 'Mobile',
    diagnosis: 'Diagnosis', medicines: 'Medicines', advice: 'Advice', review: 'Next review',
    admitted: 'Date of admission', dischargedOn: 'Date of discharge', procedure: 'Procedure done', procDate: 'Date of surgery',
    hpe: 'Histopathology', treatment: 'Treatment given', surgical: 'Surgical', nonSurgical: 'Conservative (non-surgical)',
    dischargeMeds: 'Medicines to take at home', dischargeAdvice: 'Advice on discharge',
    warning: 'Come back at once if there is fever, bleeding or discharge from the wound, severe pain, vomiting, or difficulty passing urine or motion.',
    signature: 'Signature', years: 'y', male: 'Male', female: 'Female', other: 'Other', notes: 'Notes',
  },
  ta: {
    prescription: 'மருந்துச் சீட்டு', discharge: 'டிஸ்சார்ஜ் சுருக்கம்', opnote: 'அறுவை சிகிச்சைக் குறிப்பு',
    name: 'பெயர்', ageSex: 'வயது / பாலினம்', id: 'அடையாள எண்', date: 'தேதி', hospital: 'மருத்துவமனை', mobile: 'கைப்பேசி',
    diagnosis: 'நோய் கண்டறிதல்', medicines: 'மருந்துகள்', advice: 'அறிவுரை', review: 'அடுத்த பரிசோதனை',
    admitted: 'அனுமதிக்கப்பட்ட தேதி', dischargedOn: 'டிஸ்சார்ஜ் தேதி', procedure: 'செய்யப்பட்ட அறுவை சிகிச்சை', procDate: 'அறுவை சிகிச்சை தேதி',
    hpe: 'திசு பரிசோதனை முடிவு', treatment: 'அளிக்கப்பட்ட சிகிச்சை', surgical: 'அறுவை சிகிச்சை', nonSurgical: 'மருந்து சிகிச்சை (அறுவை இல்லாமல்)',
    dischargeMeds: 'வீட்டில் எடுத்துக்கொள்ள வேண்டிய மருந்துகள்', dischargeAdvice: 'டிஸ்சார்ஜ் அறிவுரைகள்',
    warning: 'காய்ச்சல், காயத்தில் இரத்தம் அல்லது சீழ் கசிவு, கடுமையான வலி, வாந்தி, சிறுநீர் அல்லது மலம் கழிப்பதில் சிரமம் இருந்தால் உடனே மருத்துவமனைக்கு வரவும்.',
    signature: 'கையொப்பம்', years: ' வயது', male: 'ஆண்', female: 'பெண்', other: 'மற்றவை', notes: 'குறிப்புகள்',
  },
} as const;

const COLUMN_TA: Record<string, string> = {
  drug_name: 'மருந்தின் பெயர்', dose: 'அளவு', frequency: 'எப்போது / எத்தனை முறை', days: 'நாட்கள்', instructions: 'குறிப்பு',
};

// Common dosing words → Tamil (whole words only; drug names are left alone).
const PHRASES_TA: [RegExp, string][] = [
  [/\bbefore food\b/gi, 'உணவுக்கு முன்'],
  [/\bafter food\b/gi, 'உணவுக்குப் பின்'],
  [/\bempty stomach\b/gi, 'வெறும் வயிற்றில்'],
  [/\bat bed ?time\b/gi, 'இரவு தூங்கும் முன்'],
  [/\bonce daily\b|\bonce a day\b|\bOD\b/g, 'நாளுக்கு ஒரு முறை'],
  [/\btwice daily\b|\btwice a day\b|\bBD\b/g, 'நாளுக்கு இரண்டு முறை'],
  [/\bthrice daily\b|\bthree times a day\b|\bTDS\b/g, 'நாளுக்கு மூன்று முறை'],
  [/\bwhen required\b|\bif needed\b|\bSOS\b/g, 'தேவைப்பட்டால் மட்டும்'],
  [/\bmorning\b/gi, 'காலை'],
  [/\bafternoon\b/gi, 'மதியம்'],
  [/\bnight\b/gi, 'இரவு'],
  [/\bdays\b/gi, 'நாட்கள்'],
  [/\bweeks\b/gi, 'வாரங்கள்'],
  [/\bcontinue\b/gi, 'தொடர்ந்து'],
];

export function translateDosing(text: string, lang: DocLang): string {
  if (lang !== 'ta' || !text) return text;
  return PHRASES_TA.reduce((s, [re, ta]) => s.replace(re, ta), text);
}

export interface DocPatient {
  patient_name: string;
  age: number | null;
  sex: string | null;
  unique_id?: string | null;
  mobile_number?: string | null;
  diagnosis?: string | null;
  hospitalName?: string | null;
}

const dmy = (d: string | null | undefined) => {
  if (!d) return '';
  const [y, m, dd] = d.substring(0, 10).split('-');
  return `${dd}-${m}-${y}`;
};

function patientBlock(p: DocPatient, lang: DocLang, date: string): string {
  const t = T[lang];
  const sex = p.sex === 'male' ? t.male : p.sex === 'female' ? t.female : p.sex ? t.other : '';
  const ageSex = [p.age != null ? `${p.age}${t.years}` : '', sex].filter(Boolean).join(' / ');
  return `<div class="grid blk">
    <div><span class="muted">${t.name}:</span> <strong>${esc(p.patient_name)}</strong></div>
    <div style="text-align:right"><span class="muted">${t.date}:</span> ${dmy(date)}</div>
    <div><span class="muted">${t.ageSex}:</span> ${esc(ageSex || '—')}</div>
    <div style="text-align:right">${p.unique_id ? `<span class="muted">${t.id}:</span> ${esc(p.unique_id)}` : ''}</div>
    ${p.hospitalName ? `<div><span class="muted">${t.hospital}:</span> ${esc(p.hospitalName)}</div>` : '<div></div>'}
    <div style="text-align:right">${p.mobile_number ? `<span class="muted">${t.mobile}:</span> ${esc(p.mobile_number)}` : ''}</div>
  </div>`;
}

export function medicinesTable(rx: PrescriptionTableData | null | undefined, lang: DocLang): string {
  const rows = (rx?.rows || []).filter((r) => Object.values(r).some((v) => String(v || '').trim()));
  if (!rx || rows.length === 0) return '';
  const cols = rx.columns || [];
  const label = (c: { key: string; label: string }) => (lang === 'ta' && COLUMN_TA[c.key] ? COLUMN_TA[c.key] : c.label);
  return `<table><thead><tr><th style="width:28px">#</th>${cols.map((c) => `<th>${esc(label(c))}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map((c) => `<td>${esc(c.key === 'drug_name' ? r[c.key] || '' : translateDosing(r[c.key] || '', lang))}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`;
}

const signature = (lh: Letterhead | undefined, lang: DocLang) =>
  `<div class="sign"><div>${esc(lh?.doctorName || T[lang].signature)}${lh?.qualifications ? `<br><span class="muted">${esc(lh.qualifications)}</span>` : ''}</div></div>`;

export interface PrescriptionInput {
  letterhead?: Letterhead;
  lang: DocLang;
  patient: DocPatient;
  date: string;
  rx: PrescriptionTableData | null | undefined;
  notes?: string | null;
  advice?: string | null;
  reviewDate?: string | null;
}

export function prescriptionHtml(d: PrescriptionInput): string {
  const t = T[d.lang];
  return `${letterheadHtml(d.letterhead)}
    <div class="title">${t.prescription}</div>
    ${patientBlock(d.patient, d.lang, d.date)}
    ${d.patient.diagnosis ? `<h2>${t.diagnosis}</h2><p>${multiline(d.patient.diagnosis)}</p>` : ''}
    ${d.notes ? `<h2>${t.notes}</h2><p>${multiline(d.notes)}</p>` : ''}
    <h2>℞ ${t.medicines}</h2>
    ${medicinesTable(d.rx, d.lang) || '<p class="muted">—</p>'}
    ${d.advice ? `<h2>${t.advice}</h2><p>${multiline(d.advice)}</p>` : ''}
    ${d.reviewDate ? `<p style="margin-top:10px"><strong>${t.review}:</strong> ${dmy(d.reviewDate)}</p>` : ''}
    ${signature(d.letterhead, d.lang)}
    ${footerHtml(d.letterhead)}`;
}

export interface DischargeInput {
  letterhead?: Letterhead;
  lang: DocLang;
  patient: DocPatient;
  admissionDate: string | null;
  dischargeDate: string | null;
  treatmentType: 'surgical' | 'non_surgical' | null;
  procedures: { name: string; date: string | null; notes?: string | null }[];
  hpe?: string | null;
  rx: PrescriptionTableData | null | undefined;
  advice?: string | null;
  reviewDate?: string | null;
}

export function dischargeHtml(d: DischargeInput): string {
  const t = T[d.lang];
  const treatment = d.treatmentType === 'surgical' ? t.surgical : d.treatmentType === 'non_surgical' ? t.nonSurgical : '';
  return `${letterheadHtml(d.letterhead)}
    <div class="title">${t.discharge}</div>
    ${patientBlock(d.patient, d.lang, d.dischargeDate || d.admissionDate || '')}
    <div class="grid blk" style="margin-top:6px">
      <div><span class="muted">${t.admitted}:</span> ${dmy(d.admissionDate) || '—'}</div>
      <div style="text-align:right"><span class="muted">${t.dischargedOn}:</span> ${dmy(d.dischargeDate) || '—'}</div>
    </div>
    ${d.patient.diagnosis ? `<h2>${t.diagnosis}</h2><p>${multiline(d.patient.diagnosis)}</p>` : ''}
    ${treatment ? `<h2>${t.treatment}</h2><p>${esc(treatment)}</p>` : ''}
    ${d.procedures.length ? `<h2>${t.procedure}</h2>${d.procedures.map((p) => `<p class="blk"><strong>${esc(p.name)}</strong>${p.date ? ` — ${dmy(p.date)}` : ''}</p>`).join('')}` : ''}
    ${d.hpe ? `<h2>${t.hpe}</h2><p>${multiline(d.hpe)}</p>` : ''}
    <h2>${t.dischargeMeds}</h2>
    ${medicinesTable(d.rx, d.lang) || '<p class="muted">—</p>'}
    ${d.advice ? `<h2>${t.dischargeAdvice}</h2><p>${multiline(d.advice)}</p>` : ''}
    <p class="blk" style="margin-top:10px;padding:8px 10px;border:1px solid #fecaca;background:#fef2f2;border-radius:6px">${esc(t.warning)}</p>
    ${d.reviewDate ? `<p style="margin-top:10px"><strong>${t.review}:</strong> ${dmy(d.reviewDate)}</p>` : ''}
    ${signature(d.letterhead, d.lang)}
    ${footerHtml(d.letterhead)}`;
}

export interface OpNoteInput {
  letterhead?: Letterhead;
  patient: DocPatient;
  date: string | null;
  procedure: string;
  role?: string | null;
  anaesthesia?: string | null;
  indication?: string | null;
  findings?: string | null;
  steps?: string | null;
  implants?: string | null;
  postOp?: string | null;
  team?: string | null;
}

export function opNoteHtml(d: OpNoteInput): string {
  const row = (k: string, v: string | null | undefined) => (v && v.trim() ? `<h2>${esc(k)}</h2><p>${multiline(v)}</p>` : '');
  return `${letterheadHtml(d.letterhead)}
    <div class="title">${T.en.opnote}</div>
    ${patientBlock(d.patient, 'en', d.date || '')}
    <table style="margin-top:10px"><tbody>
      <tr><th style="width:30%">Procedure</th><td><strong>${esc(d.procedure)}</strong></td></tr>
      ${d.date ? `<tr><th>Date of surgery</th><td>${dmy(d.date)}</td></tr>` : ''}
      ${d.anaesthesia ? `<tr><th>Anaesthesia</th><td>${esc(d.anaesthesia)}</td></tr>` : ''}
      ${d.role ? `<tr><th>Surgeon's role</th><td>${esc(d.role)}</td></tr>` : ''}
      ${d.team ? `<tr><th>Team</th><td>${esc(d.team)}</td></tr>` : ''}
    </tbody></table>
    ${row('Diagnosis', d.patient.diagnosis)}
    ${row('Indication', d.indication)}
    ${row('Findings', d.findings)}
    ${row('Procedure details', d.steps)}
    ${row('Implants / materials', d.implants)}
    ${row('Post-operative instructions', d.postOp)}
    ${signature(d.letterhead, 'en')}
    ${footerHtml(d.letterhead)}`;
}
