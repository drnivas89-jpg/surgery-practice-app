// Pure logic for case photos: time grouping, case naming and the image
// operations (rotation, redaction boxes, label) shared by the review screen
// and the final render. No Supabase here, so it is all testable.

export type Stage = 'pre_op' | 'intra_op' | 'specimen' | 'post_op' | 'follow_up' | 'op_note' | 'hpe_report';

export const STAGES: { value: Stage; label: string }[] = [
  { value: 'pre_op', label: 'Pre-op' },
  { value: 'intra_op', label: 'Intra-op' },
  { value: 'specimen', label: 'Specimen' },
  { value: 'post_op', label: 'Post-op' },
  { value: 'follow_up', label: 'Follow-up' },
  { value: 'op_note', label: 'Operative note' },
  { value: 'hpe_report', label: 'HPE report' },
];

export const stageLabel = (stage: string | null | undefined, detail = '') => {
  const base = STAGES.find((s) => s.value === stage)?.label || '';
  return base && detail.trim() ? `${base} – ${detail.trim()}` : base;
};

/** Redaction box in 0..1 coordinates of the ROTATED image. */
export interface RedactBox { x: number; y: number; w: number; h: number; mode: 'black' | 'blur'; auto?: boolean }
export interface PhotoEdits {
  rotation?: 0 | 90 | 180 | 270;
  boxes?: RedactBox[];
  viewed?: boolean;
  /** On-device detection has run for this photo (Android app). */
  autoDone?: boolean;
  autoFound?: { faces: number; lines: number };
  /** Clarity enhancement; when unset: 'document' for notes/HPE reports, otherwise 'auto'. */
  enhance?: 'auto' | 'document' | 'off';
}

// ---------- Suggest the case from text read off the photos ----------

export interface SuggestableSurgery { id: string; procedure_name: string; patient: { patient_name: string; unique_id: string } | null }

/**
 * Rank surgeries by how well text read from the photos (usually the
 * operative note) matches them: patient name words and hospital ID count
 * most; procedure words help break ties. Returns up to 3 with a reason.
 */
export function suggestCases<T extends SuggestableSurgery>(text: string, surgeries: T[]): { surgery: T; reason: string }[] {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const compact = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const scored = surgeries.map((s) => {
    const nameWords = (s.patient?.patient_name || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
    const nameHits = nameWords.filter((w) => t.includes(` ${w} `));
    const uid = (s.patient?.unique_id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const uidHit = uid.length >= 3 && compact.includes(uid);
    const procWords = (s.procedure_name || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 5);
    const procHits = procWords.filter((w) => t.includes(w)).length;
    const score = nameHits.length * 2 + (uidHit ? 5 : 0) + procHits * 0.5;
    const reason = [uidHit && 'hospital ID', nameHits.length && 'name', procHits && 'procedure'].filter(Boolean).join(' + ');
    return { surgery: s, score, reason, strong: uidHit || nameHits.length > 0 };
  });
  return scored
    .filter((x) => x.strong && x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ surgery, reason }) => ({ surgery, reason: `${reason} found in the photos` }));
}

// ---------- Automatic suggestions from on-device detection ----------

interface Found { x: number; y: number; w: number; h: number }

const LABEL_RE = /\b(name|pt\.?\s*name|patient|uhid|mrn|mr\s*no|ip\s*no|op\s*no|i\.?p\.?\s*no|reg(istration)?\s*no|hosp(ital)?\s*no|id\s*no|age\s*\/\s*sex|mobile|phone|ph\.?|contact|address|s\/o|d\/o|w\/o)\b/i;
const PHONE_RE = /(\+?91[\s-]?)?[6-9]\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/;
const LONG_NUMBER_RE = /\d[\d\s/-]{5,}\d/; // 7+ characters of digits: IDs, phone, IP numbers

const pad = (b: Found, px: number, py: number) => {
  const x = Math.max(0, b.x - b.w * px);
  const y = Math.max(0, b.y - b.h * py);
  return { x, y, w: Math.min(1, b.x + b.w * (1 + px)) - x, h: Math.min(1, b.y + b.h * (1 + py)) - y };
};

/** True when a recognised text line could identify the patient. */
export function isIdentifyingLine(text: string, patient: { name?: string | null; uniqueId?: string | null }): boolean {
  const t = text.toLowerCase();
  const nameParts = (patient.name || '').toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
  if (nameParts.some((w) => t.includes(w))) return true;
  const uid = (patient.uniqueId || '').toLowerCase().replace(/\s+/g, '');
  if (uid.length >= 3 && t.replace(/\s+/g, '').includes(uid)) return true;
  return LABEL_RE.test(text) || PHONE_RE.test(text) || LONG_NUMBER_RE.test(text);
}

/**
 * Boxes to pre-mark on the review screen: faces get a padded blur, text
 * lines that could identify the patient get a black box. The doctor still
 * reviews every photo — detection can miss handwriting.
 */
export function suggestRedactions(
  found: { faces: Found[]; lines: (Found & { text: string })[] },
  patient: { name?: string | null; uniqueId?: string | null },
) {
  const faces = found.faces.map((f) => ({ ...pad(f, 0.2, 0.25), mode: 'blur' as const, auto: true }));
  const textLines = found.lines.filter((l) => isIdentifyingLine(l.text, patient));
  const text = textLines.map((l) => ({ ...pad(l, 0.04, 0.3), mode: 'black' as const, auto: true }));
  return { boxes: [...faces, ...text], faces: faces.length, lines: text.length, looksLikeNote: found.lines.length >= 8 };
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export interface PhotoLabel { text: string; corner: Corner; size: 's' | 'm' | 'l'; color: string; background: 'box' | 'none' }
export const DEFAULT_LABEL: PhotoLabel = { text: '', corner: 'tl', size: 'm', color: '#ffffff', background: 'box' };

// ---------- Presentation copy (editing studio) ----------

/** Teaching annotation, coordinates as fractions (0..1) of the cropped picture. */
export interface Shape {
  kind: 'arrow' | 'circle' | 'text';
  x1: number; y1: number; x2: number; y2: number;
  color: string;
  text?: string;
}
export interface CropRect { x: number; y: number; w: number; h: number }

/** Everything that makes a presentation copy; stored in case_photos.label. */
export interface PresentationSpec {
  label?: PhotoLabel | null;
  crop?: CropRect | null;
  /** Percent, 100 = unchanged. */
  brightness?: number;
  contrast?: number;
  shapes?: Shape[];
}

/** Read what's stored: older rows hold just a PhotoLabel. */
export function toSpec(stored: unknown): PresentationSpec {
  if (!stored || typeof stored !== 'object') return {};
  const o = stored as Record<string, unknown>;
  if ('text' in o && 'corner' in o) return { label: o as unknown as PhotoLabel };
  return o as PresentationSpec;
}

export function isEmptySpec(s: PresentationSpec): boolean {
  const cropped = !!s.crop && (s.crop.w < 0.999 || s.crop.h < 0.999);
  return !s.label?.text?.trim() && !cropped && (s.brightness ?? 100) === 100 && (s.contrast ?? 100) === 100 && !(s.shapes?.length);
}

export interface GroupablePhoto { id: string; taken_at: string | null; group_hint: string; created_at: string }
export interface PhotoGroup<T extends GroupablePhoto> { key: string; photos: T[]; start: Date | null; end: Date | null; manual: boolean }

/**
 * Inbox grouping. Photos the doctor moved by hand share a group_hint and stay
 * together. The rest are ordered by capture time and split wherever the gap
 * between consecutive photos exceeds gapMinutes. Photos with no capture time
 * (e.g. from WhatsApp) form one "choose case" group.
 */
export function groupPhotos<T extends GroupablePhoto>(photos: T[], gapMinutes: number): PhotoGroup<T>[] {
  const time = (p: T) => (p.taken_at ? new Date(p.taken_at).getTime() : null);
  const groups: PhotoGroup<T>[] = [];
  const byHint = new Map<string, T[]>();
  const timed: T[] = [];
  const untimed: T[] = [];
  for (const p of photos) {
    if (p.group_hint) byHint.set(p.group_hint, [...(byHint.get(p.group_hint) || []), p]);
    else if (time(p) !== null) timed.push(p);
    else untimed.push(p);
  }
  const bounds = (list: T[]) => {
    const ts = list.map(time).filter((t): t is number => t !== null);
    return ts.length ? { start: new Date(Math.min(...ts)), end: new Date(Math.max(...ts)) } : { start: null, end: null };
  };
  const sortByTime = (list: T[]) => [...list].sort((a, b) => (time(a) ?? Infinity) - (time(b) ?? Infinity) || a.created_at.localeCompare(b.created_at));

  timed.sort((a, b) => time(a)! - time(b)!);
  let current: T[] = [];
  for (const p of timed) {
    const prev = current[current.length - 1];
    if (prev && time(p)! - time(prev)! > gapMinutes * 60_000) {
      groups.push({ key: `t:${current[0].id}`, photos: current, ...bounds(current), manual: false });
      current = [];
    }
    current.push(p);
  }
  if (current.length) groups.push({ key: `t:${current[0].id}`, photos: current, ...bounds(current), manual: false });
  byHint.forEach((list, hint) => groups.push({ key: hint, photos: sortByTime(list), ...bounds(list), manual: true }));
  groups.sort((a, b) => (a.start?.getTime() ?? Infinity) - (b.start?.getTime() ?? Infinity));
  if (untimed.length) groups.push({ key: 'untimed', photos: sortByTime(untimed), start: null, end: null, manual: false });
  return groups;
}

export interface NamedSurgery { id: string; surgery_date: string | null; created_at: string; procedure_name: string }

/** Case numbers restart each calendar year, in date order: "Case 014". */
export function caseNumbers(surgeries: NamedSurgery[]): Map<string, number> {
  const sorted = [...surgeries].sort((a, b) =>
    (a.surgery_date || a.created_at).localeCompare(b.surgery_date || b.created_at) || a.created_at.localeCompare(b.created_at));
  const perYear = new Map<string, number>();
  const result = new Map<string, number>();
  for (const s of sorted) {
    const y = (s.surgery_date || s.created_at).substring(0, 4);
    const n = (perYear.get(y) || 0) + 1;
    perYear.set(y, n);
    result.set(s.id, n);
  }
  return result;
}

/** Folder-style case name with no patient identity: "2026-11-26 - Case 014 - Laparoscopic Cholecystectomy". */
export function caseFolderName(s: NamedSurgery, caseNo: number | undefined): string {
  const date = (s.surgery_date || s.created_at).substring(0, 10);
  const proc = (s.procedure_name || 'Procedure').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${date} - Case ${String(caseNo ?? 0).padStart(3, '0')} - ${proc}`;
}

export const rotatedSize = (w: number, h: number, rotation = 0) => (rotation % 180 === 0 ? { w, h } : { w: h, h: w });

/** Normalised box from two drag points, clamped to the image and ordered. */
export function boxFromDrag(x1: number, y1: number, x2: number, y2: number, mode: RedactBox['mode']): RedactBox {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const [ax, bx] = [c(Math.min(x1, x2)), c(Math.max(x1, x2))];
  const [ay, by] = [c(Math.min(y1, y2)), c(Math.max(y1, y2))];
  return { x: ax, y: ay, w: bx - ax, h: by - ay, mode };
}

/** Move or resize a box by a drag of (dx, dy), keeping it inside the photo and at least 2% in size. */
export function dragBox(b: RedactBox, kind: 'move' | 'resize', dx: number, dy: number): RedactBox {
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  if (kind === 'move') return { ...b, x: c(b.x + dx, 0, 1 - b.w), y: c(b.y + dy, 0, 1 - b.h) };
  return { ...b, w: c(b.w + dx, 0.02, 1 - b.x), h: c(b.h + dy, 0.02, 1 - b.y) };
}

export const nextRotation =(r: PhotoEdits['rotation'] = 0): 0 | 90 | 180 | 270 => (((r + 90) % 360) as 0 | 90 | 180 | 270);

/** When the original's orientation is rotated, existing boxes rotate with it (90° clockwise). */
export const rotateBoxCW = (b: RedactBox): RedactBox => ({ x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w, mode: b.mode });
