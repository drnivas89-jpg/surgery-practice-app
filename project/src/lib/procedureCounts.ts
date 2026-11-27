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
export type ProcedureCountRow = Partial<Record<ProcedureCountKey, number | null>>;

/** Form state: everything as typed text so empty boxes stay empty. */
export interface ProcedureCountsForm {
  total: string;
  split: Record<ProcedureCountKey, string>;
}

const num = (s: string) => {
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function emptyProcedureCounts(): ProcedureCountsForm {
  return { total: '', split: { procedures_major: '', procedures_minor: '', procedures_bedside: '', procedures_endoscopy: '' } };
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
  if (num(f.total) === 0 && assignedCount(f) === 0 && !hadCounts) return {};
  return Object.fromEntries(PROCEDURE_COUNT_FIELDS.map(({ key }) => [key, num(f.split[key])])) as ProcedureCountRow;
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
  message.includes('procedures_')
    ? 'Procedure numbers need the latest database update (20261127 migration). Clear the procedure numbers or run the update.'
    : message;
