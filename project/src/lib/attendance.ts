import { Attendance, LeaveTypeSlug } from './types';
import { supabase } from './supabase';

// Status is Duty or Leave. A duty is chosen in two steps:
//   1. base:  Regular duty or 24-hour duty  -> stored in duty_type ('normal' | 'duty')
//   2. extra: None, Extra duty or COL duty  -> status 'present' | 'extra_duty'
//      (extra_duty_type 'col' = COL duty; anything else = extra duty details)
// So "24-hour duty + COL" fits in one row. COL is offered only at government
// hospitals. The DB shape is unchanged, so existing rows keep working.
export type AttendanceChoice = 'duty' | 'leave';
export type DutyBase = 'regular' | 'duty24';
export type DutyExtra = 'none' | 'extra' | 'col';
/** Dominant kind of a saved row (for labels and colours). */
export type DutyKind = 'regular' | 'duty24' | 'extra' | 'col';

export interface AttendanceChoiceState {
  choice: AttendanceChoice;
  dutyBase: DutyBase;
  dutyExtra: DutyExtra;
  dutySubtype: string;
  extraDutyDetails: string;
  colReason: string;
  leaveType: LeaveTypeSlug | '';
  compensatedWorkingDate: string;
}

export const DUTY_BASE_OPTIONS: { value: DutyBase; label: string; hint: string }[] = [
  { value: 'regular', label: 'Regular duty', hint: 'Normal working day' },
  { value: 'duty24', label: '24-hour duty', hint: 'Round-the-clock duty' },
];

export const DUTY_EXTRA_OPTIONS: { value: DutyExtra; label: string; hint: string; governmentOnly?: boolean }[] = [
  { value: 'none', label: 'None', hint: 'No extra duty' },
  { value: 'extra', label: 'Extra duty', hint: 'Extra shift, no COL' },
  { value: 'col', label: 'COL duty', hint: 'Earns 1 COL credit (government hospitals only)', governmentOnly: true },
];

// Leave rules (22 Dec 2026):
//   Government: Casual (12 a year), Week off (1 a week), COL (earned on holiday duty,
//   valid 6 months), Permitted leave (a government holiday not worked), EL, Medical,
//   Loss of pay. All are paid except Loss of pay. PDO follows a 24-hour duty.
//   Private with a monthly salary: only Week off (1 a week) is paid; any other day
//   off is Loss of pay.
export const LEAVE_TYPE_OPTIONS: { value: LeaveTypeSlug; label: string; governmentOnly?: boolean }[] = [
  { value: 'casual', label: 'Casual', governmentOnly: true },
  { value: 'week_off', label: 'Week Off' },
  { value: 'col', label: 'COL', governmentOnly: true },
  { value: 'permitted', label: 'Permitted (govt holiday)', governmentOnly: true },
  { value: 'el', label: 'EL (earned leave)', governmentOnly: true },
  { value: 'medical', label: 'Medical', governmentOnly: true },
  { value: 'pdo', label: 'PDO', governmentOnly: true },
  { value: 'lop', label: 'Loss of pay' },
];

export function defaultAttendanceChoiceState(): AttendanceChoiceState {
  return {
    choice: 'duty',
    dutyBase: 'regular',
    dutyExtra: 'none',
    dutySubtype: '',
    extraDutyDetails: '',
    colReason: '',
    leaveType: '',
    compensatedWorkingDate: '',
  };
}

// Reverse mapping — builds the picker's initial state from an existing
// Attendance row for edit flows. Legacy free-text extra_duty_type values
// (anything but 'col'/'extra') are kept as the extra duty details.
export function attendanceToChoiceState(a: Attendance | null): AttendanceChoiceState {
  const base = defaultAttendanceChoiceState();
  if (!a) return base;
  const dutyBase: DutyBase = a.duty_type === 'duty' ? 'duty24' : 'regular';
  const dutySubtype = a.duty_type === 'duty' ? a.duty_subtype || '' : '';

  if (a.status === 'present') return { ...base, dutyBase, dutySubtype };

  if (a.status === 'extra_duty') {
    const raw = (a.extra_duty_type || '').trim();
    if (raw.toLowerCase() === 'col') return { ...base, dutyBase, dutySubtype, dutyExtra: 'col', colReason: a.col_reason || '' };
    return { ...base, dutyBase, dutySubtype, dutyExtra: 'extra', extraDutyDetails: raw.toLowerCase() === 'extra' ? '' : raw };
  }

  const slugs: LeaveTypeSlug[] = ['casual', 'week_off', 'medical', 'el', 'pdo', 'col'];
  const leaveType = (slugs as string[]).includes(a.leave_type || '') ? (a.leave_type as LeaveTypeSlug) : '';
  return {
    ...base,
    choice: 'leave',
    leaveType: a.compensated_working_date ? 'col' : leaveType,
    compensatedWorkingDate: a.compensated_working_date || '',
  };
}

/** isGovernment: COL duty / COL leave are allowed only at government hospitals. */
export function validateAttendanceChoice(state: AttendanceChoiceState, isGovernment = true): string | null {
  if (state.choice === 'leave' && !state.leaveType) return 'Please select a type of leave.';
  if (state.choice === 'leave' && state.leaveType === 'col') {
    if (!isGovernment) return 'COL leave is only available at government hospitals.';
    if (!state.compensatedWorkingDate) return 'Please select which COL credit this leave uses.';
  }
  if (state.choice === 'duty' && state.dutyExtra === 'col' && !isGovernment) return 'COL duty is only available at government hospitals — choose Extra duty instead.';
  return null;
}

type AttendanceFields = Pick<
  Attendance,
  'status' | 'duty_type' | 'duty_subtype' | 'leave_type' | 'extra_duty_type' | 'compensated_working_date' | 'col_reason'
>;

const EMPTY_FIELDS: AttendanceFields = {
  status: 'present',
  duty_type: null,
  duty_subtype: null,
  leave_type: null,
  extra_duty_type: null,
  compensated_working_date: null,
  col_reason: null,
};

// Single source of truth for turning a picker choice into attendance row
// fields — every entry point calls this, so they can never disagree.
export function buildAttendanceFields(state: AttendanceChoiceState): AttendanceFields {
  if (state.choice === 'leave') {
    return {
      ...EMPTY_FIELDS,
      status: 'leave',
      leave_type: state.leaveType || null,
      compensated_working_date: state.leaveType === 'col' ? state.compensatedWorkingDate : null,
    };
  }
  const base: AttendanceFields = state.dutyBase === 'duty24'
    ? { ...EMPTY_FIELDS, duty_type: 'duty', duty_subtype: state.dutySubtype.trim() || null }
    : { ...EMPTY_FIELDS, duty_type: 'normal' };
  switch (state.dutyExtra) {
    case 'extra': {
      // Details are free text, but must never read as the 'col' slug.
      const details = state.extraDutyDetails.trim();
      return { ...base, status: 'extra_duty', extra_duty_type: details && details.toLowerCase() !== 'col' ? details : 'extra' };
    }
    case 'col':
      return { ...base, status: 'extra_duty', extra_duty_type: 'col', col_reason: state.colReason.trim() || null };
    default:
      return { ...base, status: 'present' };
  }
}

export const is24HourDuty = (a: Pick<Attendance, 'status' | 'duty_type'>) => a.status !== 'leave' && a.duty_type === 'duty';

// Dominant duty kind of a saved row: COL / extra first, then 24-hour, else regular.
export function dutyKindOf(a: Attendance): DutyKind | null {
  if (a.status === 'leave') return null;
  if (a.status === 'extra_duty') return (a.extra_duty_type || '').toLowerCase() === 'col' ? 'col' : 'extra';
  return a.duty_type === 'duty' ? 'duty24' : 'regular';
}

/** "24-hour duty + COL", "24-hour duty + Extra duty", "24-hour duty", "COL duty", "Extra duty", "Duty". */
export function dutyLabel(a: Pick<Attendance, 'status' | 'duty_type' | 'extra_duty_type'>): string {
  const isCol = (a.extra_duty_type || '').toLowerCase() === 'col';
  if (a.duty_type === 'duty') return a.status === 'extra_duty' ? `24-hour duty + ${isCol ? 'COL' : 'Extra duty'}` : '24-hour duty';
  if (a.status === 'extra_duty') return isCol ? 'COL duty' : 'Extra duty';
  return 'Duty';
}

// ---------- Automatic PDO after a 24-hour duty (government hospitals) ----------

export const AUTO_PDO_NOTE = 'Auto PDO after 24-hour duty';

export function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const n = new Date(y, m - 1, d + 1);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
}

/**
 * Keep the automatic next-day PDO in step with a saved attendance day:
 *  - 24-hour duty at a government hospital → next day becomes PDO, unless
 *    the doctor already has an entry for the next day (that entry is kept).
 *  - Anything else → an automatic PDO left from an earlier 24-hour duty on
 *    that date is removed (only if it is still untouched).
 * Returns 'added' | 'removed' | null.
 */
export async function syncAutoPdo(userId: string, hospitalId: string, date: string, saved: Pick<Attendance, 'status' | 'duty_type'>, isGovernment: boolean) {
  const next = nextDay(date);
  const { data: existing } = await supabase.from('attendance')
    .select('id, status, leave_type, notes')
    .eq('hospital_id', hospitalId).eq('attendance_date', next).maybeSingle();
  if (isGovernment && is24HourDuty(saved)) {
    if (existing) return null; // the doctor's own entry for the next day wins
    const { error } = await supabase.from('attendance').insert({
      user_id: userId, hospital_id: hospitalId, attendance_date: next, status: 'leave', leave_type: 'pdo', notes: AUTO_PDO_NOTE,
    });
    return error ? null : 'added';
  }
  if (existing && existing.status === 'leave' && existing.leave_type === 'pdo' && existing.notes === AUTO_PDO_NOTE) {
    await supabase.from('attendance').delete().eq('id', existing.id);
    return 'removed';
  }
  return null;
}
