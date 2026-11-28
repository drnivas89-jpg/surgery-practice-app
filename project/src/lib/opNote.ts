// Reading an operative note (text recognised on the phone) into case fields.
// Pure functions: the doctor always confirms before anything is saved.

export interface ParsedNote {
  patientName?: string;
  uhid?: string;
  date?: string; // yyyy-mm-dd
  diagnosis?: string;
  procedure?: string;
  anaesthesia?: string;
  implants?: string;
  findings?: string;
  steps?: string;
}

type Field = keyof ParsedNote;

// Label words for each field. Order matters: longer/more specific first.
const LABELS: { field: Field; re: RegExp }[] = [
  { field: 'patientName', re: /^(patient'?s?\s*name|name\s*of\s*(the\s*)?patient|pt\.?\s*name|name)\b/i },
  { field: 'uhid', re: /^(uhid|mrn|mr\s*no|i\.?\s*p\.?\s*no|op\s*no|reg(istration)?\s*no|hosp(ital)?\s*(id|no))\b\.?/i },
  { field: 'date', re: /^(date\s*of\s*(surgery|operation|procedure)|d\.?o\.?s\.?|operated\s*on|surgery\s*date|date)\b/i },
  { field: 'diagnosis', re: /^((post[\s-]*op(erative)?|pre[\s-]*op(erative)?|final|provisional)\s*)?(diagnosis|dx)\b/i },
  // Before 'procedure', so "Procedure details:" is read as the steps, not the procedure name.
  { field: 'steps', re: /^(procedure\s*(details|in\s*detail|notes)|operative\s*(details|steps|technique)|steps|technique|description)\b/i },
  { field: 'procedure', re: /^(name\s*of\s*(the\s*)?(surgery|operation|procedure)|operation\s*(done|performed)|procedure\s*(done|performed)|surgery\s*(done|performed)|procedure|operation|surgery)\b/i },
  { field: 'anaesthesia', re: /^(type\s*of\s*)?(anaesthesia|anesthesia|anaes\.?|anes\.?)\b/i },
  { field: 'implants', re: /^(implants?|prosthesis|mesh\s*used|mesh)\b/i },
  { field: 'findings', re: /^(intra[\s-]*op(erative)?\s*findings|operative\s*findings|op\.?\s*findings|findings)\b/i },
];
// Headings that end a multi-line section without being a field we keep.
const OTHER_HEADING = /^(surgeon|operating\s*surgeon|assistant|asst|anaesthetist|anesthetist|scrub\s*nurse|post[\s-]*op(erative)?\s*(orders|instructions|plan)|plan|advice|complications?|blood\s*loss|ebl|drain|closure|specimen|hpe|signature|sign)\b/i;
const MULTILINE: Field[] = ['findings', 'steps', 'diagnosis', 'procedure'];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100;

/** Indian-style dates: 26/11/2026, 26-11-26, 26.11.2026, 26 Nov 2026, 26th November 2026, 2026-11-26. */
export function parseNoteDate(s: string): string | null {
  let m = s.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})(?!\d)/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (valid(y, +m[2], +m[1])) return `${y}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s.-]*([a-z]{3,9})[\s.,-]*(\d{4}|\d{2})(?!\d)/i);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (mi >= 0 && valid(y, mi + 1, +m[1])) return `${y}-${pad(mi + 1)}-${pad(+m[1])}`;
  }
  return null;
}

const clean = (s: string) => s.replace(/^[\s:.\-–—=]+/, '').replace(/\s+/g, ' ').trim();

/** Turn recognised note text into fields. Handles "Label: value", "Label value" and headed multi-line sections. */
export function parseOperativeNote(text: string): ParsedNote {
  const out: ParsedNote = {};
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let section: Field | null = null;
  const sectionText: Partial<Record<Field, string[]>> = {};

  for (const line of lines) {
    const label = LABELS.find((l) => l.re.test(line));
    if (label) {
      const value = clean(line.replace(label.re, ''));
      section = MULTILINE.includes(label.field) ? label.field : null;
      if (label.field === 'date') { const d = parseNoteDate(value || line); if (d && !out.date) out.date = d; section = null; continue; }
      if (label.field === 'patientName') {
        // "Name: Suresh Babu 54/M UHID 0042" — stop at age/sex or another label.
        const v = value.split(/\s+(\d{1,3}\s*[yY]?\s*\/\s*[mMfF]|age\b|uhid|ip\s*no|mrn|sex\b)/i)[0].replace(/[,;]+$/, '').trim();
        if (v && !out.patientName) out.patientName = v;
        const id = line.match(/\b(?:uhid|mrn|ip\s*no|reg\s*no)\.?\s*[:-]?\s*([A-Za-z0-9/-]{3,})/i);
        if (id && !out.uhid) out.uhid = id[1];
        continue;
      }
      if (label.field === 'uhid') { const v = value.match(/[A-Za-z0-9/-]{3,}/); if (v && !out.uhid) out.uhid = v[0]; continue; }
      if (section) {
        sectionText[section] = [...(sectionText[section] || []), ...(value ? [value] : [])];
        continue;
      }
      if (value && !out[label.field]) out[label.field] = value;
      continue;
    }
    if (OTHER_HEADING.test(line)) { section = null; continue; }
    if (section) sectionText[section] = [...(sectionText[section] || []), line];
    else if (!out.date) { const d = parseNoteDate(line); if (d) out.date = d; }
  }

  for (const f of MULTILINE) {
    const parts = sectionText[f];
    if (!parts?.length) continue;
    // Short fields keep their first line; findings / steps keep the whole section.
    const joined = f === 'findings' || f === 'steps' ? parts.join('\n') : parts[0];
    if (joined.trim()) out[f] = joined.trim();
  }
  return out;
}

// ---------- HPE (histopathology) reports ----------

export interface ParsedHpe { reportNumber?: string; date?: string; diagnosis?: string; patientName?: string }

const HPE_HINTS = [/histo\s*path/i, /\bh\.?\s*p\.?\s*e\b/i, /microscop/i, /gross\s*(exam|desc|appear)/i, /\bspecimen\b/i, /\bbiopsy\b/i, /\bimpression\b/i, /sections?\s*(show|studied|reveal)/i, /pathologist/i];

/** A histopathology report rather than an operative note? */
export const looksLikeHpe = (text: string) => HPE_HINTS.filter((re) => re.test(text)).length >= 2;

const HPE_NO = /\b(?:hpe|h\.p\.e|histo(?:path(?:ology)?)?|biopsy|lab|path(?:ology)?|report|specimen|accession|sl)\.?\s*(?:no|number|#)\.?\s*[:-]?\s*([A-Za-z]{0,4}[-/ ]?\d[A-Za-z0-9/-]{1,})/i;
const HPE_DX = /^(final\s*|histo\s*path(ological|ology)?\s*|pathological\s*)?(impression|diagnosis|opinion|conclusion|interpretation)\b/i;
const HPE_END = /^(gross|macroscop|microscop|clinical|specimen|note|advice|comment|pathologist|signature|dr\.?\s|consultant|reported\s*by|verified|end\s*of\s*report)/i;

/** Report number, date and the impression/diagnosis from a histopathology report. */
export function parseHpeReport(text: string): ParsedHpe {
  const out: ParsedHpe = {};
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const dx: string[] = [];
  let inDx = false;
  for (const line of lines) {
    if (!out.reportNumber) { const m = line.match(HPE_NO); if (m) out.reportNumber = m[1].replace(/\s+/g, ''); }
    if (/^(patient'?s?\s*name|pt\.?\s*name|name)\b/i.test(line) && !out.patientName) {
      out.patientName = clean(line.replace(/^(patient'?s?\s*name|pt\.?\s*name|name)\b/i, '')).split(/\s+(\d{1,3}\s*[yY]?\s*\/\s*[mMfF]|age\b|sex\b)/i)[0] || undefined;
    }
    if (/(report(ed)?\s*(on|date)|date\s*of\s*report|date)/i.test(line) && !out.date) { const d = parseNoteDate(line); if (d) out.date = d; }
    if (HPE_DX.test(line)) {
      inDx = true;
      const v = clean(line.replace(HPE_DX, ''));
      if (v) dx.push(v);
      continue;
    }
    if (inDx) {
      if (HPE_END.test(line) || dx.length >= 4) { inDx = false; continue; }
      dx.push(line);
    }
  }
  if (dx.length) out.diagnosis = dx.join(' ').replace(/\s+/g, ' ').trim();
  return out;
}

const words = (s: string) => s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);

/**
 * Does the name on the note belong to this case's patient? 'match' when a name
 * word or the hospital ID matches, 'mismatch' when the note clearly names
 * someone else, 'unknown' when the note has no readable name.
 */
export function noteMatchesPatient(note: ParsedNote, patient: { patient_name: string; unique_id?: string | null } | null): 'match' | 'mismatch' | 'unknown' {
  if (!patient) return 'unknown';
  const uid = (patient.unique_id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (uid.length >= 3 && note.uhid && note.uhid.toLowerCase().replace(/[^a-z0-9]/g, '') === uid) return 'match';
  if (!note.patientName) return 'unknown';
  const have = new Set(words(patient.patient_name));
  return words(note.patientName).some((w) => have.has(w)) ? 'match' : 'mismatch';
}

export interface CaseFields {
  procedure_name: string;
  surgery_date: string | null;
  anaesthesia_type: string;
  implants: string;
  procedure_notes: string;
  diagnosis: string | null;
}

export interface Proposal {
  key: keyof CaseFields;
  label: string;
  current: string;
  proposed: string;
  /** Pre-ticked: only when the case field is empty and the note matches the patient. */
  apply: boolean;
}

/** What the note would change in the case, field by field. */
export function proposeCaseUpdates(note: ParsedNote, c: CaseFields, patientCheck: 'match' | 'mismatch' | 'unknown'): Proposal[] {
  const steps = [note.findings && `Findings: ${note.findings}`, note.steps && `Procedure: ${note.steps}`].filter(Boolean).join('\n\n');
  const rows: [keyof CaseFields, string, string | undefined][] = [
    ['procedure_name', 'Procedure', note.procedure],
    ['surgery_date', 'Date of surgery', note.date],
    ['diagnosis', 'Diagnosis', note.diagnosis],
    ['anaesthesia_type', 'Anaesthesia', note.anaesthesia],
    ['implants', 'Implants', note.implants],
    ['procedure_notes', 'Findings & procedure notes', steps || undefined],
  ];
  return rows
    .filter(([, , v]) => !!v && v.trim())
    .map(([key, label, v]) => {
      const current = ((key === 'surgery_date' ? (c.surgery_date || '').substring(0, 10) : c[key]) || '').trim();
      return { key, label, current, proposed: v!.trim(), apply: patientCheck !== 'mismatch' && !current };
    })
    .filter((p) => p.proposed.toLowerCase() !== p.current.toLowerCase());
}
