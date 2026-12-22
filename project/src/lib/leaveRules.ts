import type { Attendance, Hospital } from './types';
import { classifyLeave } from './hospitalSummary';
import { weekStart } from './salary';

/**
 * Weeks (Mon–Sun) with more than one week off at a hospital, since `since`.
 * Government: flagged for correction (1 week off a week). Private: the extra
 * one is loss of pay (see salary.ts), so it is flagged too.
 */
export function extraWeekOffs(attendance: Pick<Attendance, 'hospital_id' | 'attendance_date' | 'status' | 'leave_type' | 'compensated_working_date'>[], hospitals: Pick<Hospital, 'id' | 'name'>[], since: string) {
  const count = new Map<string, number>();
  attendance
    .filter((a) => a.status === 'leave' && a.attendance_date >= since && classifyLeave(a as Attendance) === 'weekOff')
    .forEach((a) => { const k = `${a.hospital_id}|${weekStart(a.attendance_date)}`; count.set(k, (count.get(k) || 0) + 1); });
  return [...count.entries()].filter(([, n]) => n > 1).map(([k, n]) => {
    const [hospitalId, week] = k.split('|');
    return { hospitalId, hospital: hospitals.find((h) => h.id === hospitalId)?.name || '', week, count: n };
  }).sort((a, b) => b.week.localeCompare(a.week));
}
