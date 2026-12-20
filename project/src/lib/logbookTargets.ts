import type { Surgery } from './types';
import { categorizeSurgery } from './hospitalSummary';

export interface TargetProgress { match: string; target: number; done: number; assisted: number }

/**
 * Cases counting towards a target: the procedure name contains the words
 * (any order, case ignored), or the target is a category name (Major, Minor…).
 */
export function matchesTarget(s: Pick<Surgery, 'procedure_name' | 'procedure_category' | 'surgery_type'>, match: string): boolean {
  const m = match.trim().toLowerCase();
  if (!m) return false;
  if (categorizeSurgery(s).toLowerCase() === m) return true;
  const name = (s.procedure_name || '').toLowerCase();
  // light stemming so "hernias" matches "hernia"
  return m.split(/\s+/).every((w) => name.includes(w.replace(/(es|s)$/, '')));
}

export function targetProgress(surgeries: Pick<Surgery, 'procedure_name' | 'procedure_category' | 'surgery_type' | 'role'>[], targets: { match: string; target: number }[]): TargetProgress[] {
  return targets.map((t) => {
    const hits = surgeries.filter((s) => matchesTarget(s, t.match));
    return { ...t, done: hits.filter((s) => s.role !== 'assisted_by_me').length, assisted: hits.filter((s) => s.role === 'assisted_by_me').length };
  });
}
