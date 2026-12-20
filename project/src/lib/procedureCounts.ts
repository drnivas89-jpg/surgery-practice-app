// Procedure numbers on a daily entry: the doctor types how many procedures
// were done that day, then splits that number into Major / Minor / Bedside /
// Endoscopy. Stored as four integer columns on monthly_entries.

export const PROCEDURE_COUNT_FIELDS = [
  { key: 'procedures_major', label: 'Major' },
  { key: 'procedures_minor', label: 'Minor' },
  { key: 'procedures_bedside', label: 'Bedside' },
  { key: 'procedures_endoscopy', label: 'Endoscopy' },
] as const;

export type ProcedureCountKey = (typeof PROCEDURE_COUNT_FIELDS)[number]['key'];
export type ProcedureCountRow = Partial<Record<ProcedureCountKey, number | null>> & { procedure_fees?: number | null };

/** Form state: everything as typed text so empty boxes stay empty. */
export interface ProcedureCountsForm {
  total: string;
  split: Record<ProcedureCountKey, string>;
  /** Fees for the day's procedures (INR), kept apart from OP fees. */
  fees: string;
  /** The saved entry already had procedure fees (so clearing the box saves 0). */
  hadFees?: boolean;
}

const num = (s: string) => {
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function emptyProcedureCounts(): ProcedureCountsForm {
  return { total: '', split: { procedures_major: '', procedures_minor: '', procedures_bedside: '', procedures_endoscopy: '' }, fees: '' };
}

/** Pre-fill the form from a saved entry (total = sum of the split). */
export function procedureCountsFromEntry(entry: ProcedureCountRow | null | undefined): ProcedureCountsForm {
  const form = emptyProcedureCounts();
  if (!entry) return form;
  let total = 0;
  for (const { key } of PROCEDURE_COUNT_FIELDS) {
    const v = entry[key] || 0;
    if (v > 0) form.split[key] = String(v);
    total += v;
  }
  if (total > 0) form.total = String(total);
  if ((entry.procedure_fees || 0) > 0) { form.fees = String(entry.procedure_fees); form.hadFees = true; }
  return form;
}

export const assignedCount = (f: ProcedureCountsForm) => PROCEDURE_COUNT_FIELDS.reduce((s, { key }) => s + num(f.split[key]), 0);

/** Error message when the split doesn't add up to the number of procedures, else null. */
export function validateProcedureCounts(f: ProcedureCountsForm): string | null {
  const total = num(f.total);
  const assigned = assignedCount(f);
  if (total === 0 && assigned === 0) return null;
  if (assigned !== total) {
    return `Number of procedures is ${total}, but Major + Minor + Bedside + Endoscopy = ${assigned}. Please make them match.`;
  }
  return null;
}

/**
 * Columns to save. Returns {} when nothing was entered and the entry never
 * had counts, so saving still works on a database without the new columns.
 */
export function procedureCountsPayload(f: ProcedureCountsForm, hadCounts: boolean): ProcedureCountRow {
  const fees = parseFloat(f.fees) || 0;
  const row: ProcedureCountRow = {};
  if (num(f.total) > 0 || assignedCount(f) > 0 || hadCounts) {
    Object.assign(row, Object.fromEntries(PROCEDURE_COUNT_FIELDS.map(({ key }) => [key, num(f.split[key])])));
  }
  // Only sent when used, so saving still works before the 20261220 migration.
  if (fees > 0 || f.hadFees) row.procedure_fees = Math.max(0, fees);
  return row;
}

export const entryHasCountColumns = (entry: object | null | undefined) => !!entry && 'procedures_major' in entry;

export const totalProcedures = (entry: ProcedureCountRow | null | undefined) =>
  PROCEDURE_COUNT_FIELDS.reduce((s, { key }) => s + (entry?.[key] || 0), 0);

/** e.g. "5 (Major 2, Minor 1, Bedside 1, Endoscopy 1)" for tables; empty when none. */
export function procedureSummary(entry: ProcedureCountRow | null | undefined): string {
  const total = totalProcedures(entry);
  if (!total) return '';
  const parts = PROCEDURE_COUNT_FIELDS.filter(({ key }) => (entry?.[key] || 0) > 0).map(({ key, label }) => `${label} ${entry![key]}`);
  return `${total} (${parts.join(', ')})`;
}

/** Turn the "column does not exist" error into an instruction. */
export const friendlyCountError = (message: string) =>
  message.includes('procedure_fees')
    ? 'Procedure fees need the latest database update (20261220 migration). Clear the procedure fees or run the update.'
    : message.includes('procedures_')
    ? 'Procedure numbers need the latest database update (20261127 migration). Clear the procedure numbers or run the update.'
    : message;

// ---------- Case entries + extra procedures (counted once) ----------

export type ProcedureCategoryName = 'Major' | 'Minor' | 'Bedside' | 'Endoscopy' | 'Others';
const KEY_CATEGORY: Record<ProcedureCountKey, ProcedureCategoryName> = {
  procedures_major: 'Major', procedures_minor: 'Minor', procedures_bedside: 'Bedside', procedures_endoscopy: 'Endoscopy',
};

/**
 * A day's procedures: surgical case entries (each counted once, by its
 * category) plus the extra procedures typed in the daily entry for work that
 * wasn't entered as a separate case. Nothing is copied between the two, so a
 * case edited or deleted later is never double-counted.
 */
export function combineProcedures(caseCategories: Partial<Record<ProcedureCategoryName, number>>, entry: ProcedureCountRow | null | undefined) {
  const byCategory: Record<ProcedureCategoryName, number> = { Major: 0, Minor: 0, Bedside: 0, Endoscopy: 0, Others: 0 };
  let fromCases = 0;
  for (const [k, v] of Object.entries(caseCategories)) { byCategory[k as ProcedureCategoryName] += v || 0; fromCases += v || 0; }
  for (const { key } of PROCEDURE_COUNT_FIELDS) byCategory[KEY_CATEGORY[key]] += entry?.[key] || 0;
  const total = Object.values(byCategory).reduce((s, v) => s + v, 0);
  return { byCategory, fromCases, extra: total - fromCases, total };
}

/** "4 (Major 2, Minor 2) · 2 from cases" for tables; '' when none. */
export function combinedSummary(c: ReturnType<typeof combineProcedures>): string {
  if (!c.total) return '';
  const parts = (Object.entries(c.byCategory) as [ProcedureCategoryName, number][]).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`);
  return `${c.total} (${parts.join(', ')})${c.fromCases ? ` · ${c.fromCases} from case${c.fromCases === 1 ? '' : 's'}` : ''}`;
}
