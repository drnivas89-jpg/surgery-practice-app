import { CLAVIEN_DINDO, isMajorComplication } from './complications';

// Outcome audit: per procedure, how many cases, Clavien–Dindo grades,
// major complications (grade III or worse), wound infection, readmission
// within 30 days and length of stay. Rates use only cases where the item
// was recorded, and say how many that was.

export interface AuditCase {
  procedure: string;
  hospitalId: string | null;
  date: string | null;
  clavien: string | null;
  woundInfection: boolean | null;
  readmission: boolean | null;
  stay: number | null;
}

export interface Rate { yes: number; recorded: number; pct: number | null }

export interface AuditRow {
  procedure: string;
  cases: number;
  grades: Record<string, number>; // 'none' | 'I' … 'V' | 'unrecorded'
  major: Rate;
  anyComplication: Rate;
  woundInfection: Rate;
  readmission: Rate;
  mortality: Rate;
  stayMean: number | null;
  stayMedian: number | null;
  stayRecorded: number;
}

export const GRADE_KEYS = [...CLAVIEN_DINDO.map((c) => c.value as string), 'unrecorded'];

const rate = (yes: number, recorded: number): Rate => ({ yes, recorded, pct: recorded ? Math.round((yes / recorded) * 1000) / 10 : null });

/** Same procedure written differently ("Lap chole", "lap  chole ") is one row. */
export const procedureKey = (p: string) => p.trim().replace(/\s+/g, ' ').toLowerCase();

function summarise(procedure: string, list: AuditCase[]): AuditRow {
  const grades: Record<string, number> = Object.fromEntries(GRADE_KEYS.map((g) => [g, 0]));
  list.forEach((c) => { grades[c.clavien && c.clavien in grades ? c.clavien : 'unrecorded']++; });
  const graded = list.filter((c) => c.clavien);
  const wi = list.filter((c) => c.woundInfection != null);
  const re = list.filter((c) => c.readmission != null);
  const stays = list.map((c) => c.stay).filter((s): s is number => s != null).sort((a, b) => a - b);
  const mid = Math.floor(stays.length / 2);
  return {
    procedure,
    cases: list.length,
    grades,
    major: rate(graded.filter((c) => isMajorComplication(c.clavien)).length, graded.length),
    anyComplication: rate(graded.filter((c) => c.clavien !== 'none').length, graded.length),
    woundInfection: rate(wi.filter((c) => c.woundInfection).length, wi.length),
    readmission: rate(re.filter((c) => c.readmission).length, re.length),
    mortality: rate(graded.filter((c) => c.clavien === 'V').length, graded.length),
    stayMean: stays.length ? Math.round((stays.reduce((s, v) => s + v, 0) / stays.length) * 10) / 10 : null,
    stayMedian: stays.length ? (stays.length % 2 ? stays[mid] : (stays[mid - 1] + stays[mid]) / 2) : null,
    stayRecorded: stays.length,
  };
}

export interface AuditFilter { procedure?: string; hospitalId?: string; start?: string; end?: string }

export function filterCases(cases: AuditCase[], f: AuditFilter): AuditCase[] {
  return cases.filter((c) => {
    if (f.procedure && procedureKey(c.procedure) !== procedureKey(f.procedure)) return false;
    if (f.hospitalId && c.hospitalId !== f.hospitalId) return false;
    const d = c.date?.substring(0, 10);
    if (f.start && (!d || d < f.start)) return false;
    if (f.end && (!d || d > f.end)) return false;
    return true;
  });
}

/** One row per procedure (most cases first) plus an "All procedures" total. */
export function buildAudit(cases: AuditCase[]): { rows: AuditRow[]; total: AuditRow } {
  const groups = new Map<string, { name: string; list: AuditCase[] }>();
  cases.forEach((c) => {
    const k = procedureKey(c.procedure || 'Unnamed procedure');
    if (!groups.has(k)) groups.set(k, { name: c.procedure.trim() || 'Unnamed procedure', list: [] });
    groups.get(k)!.list.push(c);
  });
  const rows = [...groups.values()].map((g) => summarise(g.name, g.list)).sort((a, b) => b.cases - a.cases || a.procedure.localeCompare(b.procedure));
  return { rows, total: summarise('All procedures', cases) };
}

export const fmtRate = (r: Rate) => (r.pct == null ? '—' : `${r.pct}% (${r.yes}/${r.recorded})`);
