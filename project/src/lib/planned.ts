import { PlannedSurgery, PREOP_CHECKLIST, PreopKey } from './types';

/** Checklist items still needed (false). Items left out of the checklist are not needed for this case. */
export function missingPreop(p: Pick<PlannedSurgery, 'checklist'>): { key: PreopKey; label: string }[] {
  return PREOP_CHECKLIST.filter(({ key }) => p.checklist?.[key] === false);
}

/** A new case starts with every item needed. */
export const defaultChecklist = (): PlannedSurgery['checklist'] =>
  Object.fromEntries(PREOP_CHECKLIST.map(({ key }) => [key, false])) as PlannedSurgery['checklist'];

/** Tap cycle for one item: needed → done → not needed → needed. */
export function cycleItem(v: boolean | undefined): boolean | undefined {
  if (v === false) return true;
  if (v === true) return undefined;
  return false;
}
