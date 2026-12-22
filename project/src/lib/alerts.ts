import { ColCreditDate } from './col';
import { ColContext } from './holidays';
import { formatDate } from './helpers';
import { Patient, PlannedSurgery } from './types';
import { missingPreop } from './planned';

export const COL_EXPIRY_WARNING_DAYS = 30;
export const HOLIDAY_LOOKAHEAD_DAYS = 7;
export const HPE_OVERDUE_DAYS = 21;
export const BACKUP_REMINDER_DAYS = 30;
// Ask for a complication grade once a case is this old, but only for
// recent cases — older history is not nagged about.
export const GRADE_DUE_DAYS = 30;
export const GRADE_LOOKBACK_DAYS = 90;

export type AlertKind = 'col_expiring' | 'followup_overdue' | 'followup_today' | 'holiday' | 'hpe_awaiting' | 'grade_due' | 'photos_pending' | 'backup' | 'preop_missing' | 'weekoff_extra';
export type AlertTone = 'rose' | 'amber' | 'sky';

export interface DashboardAlert {
  id: string;
  kind: AlertKind;
  tone: AlertTone;
  title: string;
  detail: string;
}

function parseLocal(date: string): Date {
  const [y, m, d] = date.substring(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseLocal(to).getTime() - parseLocal(from).getTime()) / 86400000);
}

function addDays(date: string, days: number): string {
  const d = parseLocal(date);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const inDays = (n: number) => (n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
const names = (list: Patient[]) => {
  const shown = list.slice(0, 3).map((p) => p.patient_name).join(', ');
  return list.length > 3 ? `${shown} +${list.length - 3} more` : shown;
};

export interface AlertSources {
  today: string; // yyyy-mm-dd
  availableCredits: ColCreditDate[];
  patients: Pick<Patient, 'patient_name' | 'follow_up_date'>[];
  colContext: ColContext;
  /** Cases whose HPE specimen was sent but no report is entered yet. */
  hpeAwaiting?: { patientName: string; surgeryDate: string | null }[];
  /** Surgeries with no Clavien–Dindo grade yet (pass [] when the column doesn't exist). */
  ungraded?: { patientName: string; surgeryDate: string | null }[];
  /** Case photos not yet approved: unassigned (inbox) and assigned cases awaiting review. */
  photosPending?: { inbox: number; reviewCases: number };
  /** Booked cases (optional pre-op checklist). */
  planned?: Pick<PlannedSurgery, 'patient_name' | 'procedure_name' | 'planned_date' | 'checklist' | 'status'>[];
  /** Weeks with more than one week off (1 a week is allowed). */
  extraWeekOffs?: { hospital: string; week: string; count: number }[];
  /** yyyy-mm-dd of the last backup taken on this device, or null. */
  lastBackup?: string | null;
  /** Automatic weekly cloud backup on this device (only when a cloud is connected). */
  autoBackup?: { lastSuccess?: string | null; lastError?: string | null } | null;
}

export const AUTO_BACKUP_WARN_DAYS = 10;

// Computed fresh on every Dashboard load — nothing is stored, so alerts
// always reflect the current data and disappear once the cause is fixed.
export function buildDashboardAlerts({ today, availableCredits, patients, colContext, hpeAwaiting = [], ungraded = [], photosPending, lastBackup, autoBackup, planned = [], extraWeekOffs = [] }: AlertSources): DashboardAlert[] {
  const alerts: DashboardAlert[] = [];

  // COL credits about to be wasted, soonest first.
  const expiring = availableCredits
    .map((c) => ({ c, left: daysBetween(today, c.expiryDate) }))
    .filter(({ left }) => left >= 0 && left <= COL_EXPIRY_WARNING_DAYS)
    .sort((a, b) => a.left - b.left);
  if (expiring.length > 0) {
    const first = expiring[0];
    alerts.push({
      id: 'col_expiring',
      kind: 'col_expiring',
      tone: first.left <= 7 ? 'rose' : 'amber',
      title: `${plural(expiring.length, 'COL credit')} expiring soon`,
      detail: `${first.c.hospitalName} credit from ${formatDate(first.c.date)}${first.c.reason ? ` (${first.c.reason})` : ''} expires ${inDays(first.left)} — take COL leave before ${formatDate(first.c.expiryDate)}`
        + (expiring.length > 1 ? `; ${expiring.length - 1} more within ${COL_EXPIRY_WARNING_DAYS} days` : ''),
    });
  }

  const withFollowUp = patients.filter((p) => !!p.follow_up_date) as Patient[];
  const overdue = withFollowUp.filter((p) => p.follow_up_date!.substring(0, 10) < today);
  const dueToday = withFollowUp.filter((p) => p.follow_up_date!.substring(0, 10) === today);
  if (overdue.length > 0) {
    alerts.push({
      id: 'followup_overdue',
      kind: 'followup_overdue',
      tone: 'rose',
      title: `${plural(overdue.length, 'follow-up')} overdue`,
      detail: names(overdue),
    });
  }
  if (dueToday.length > 0) {
    alerts.push({
      id: 'followup_today',
      kind: 'followup_today',
      tone: 'amber',
      title: `${plural(dueToday.length, 'follow-up')} due today`,
      detail: names(dueToday),
    });
  }

  // Government holidays in the coming week — only meaningful when at
  // least one hospital is a government hospital.
  if (colContext.governmentHospitalIds.size > 0) {
    const upcoming: string[] = [];
    for (let i = 0; i <= HOLIDAY_LOOKAHEAD_DAYS; i++) {
      const d = addDays(today, i);
      const name = colContext.holidayNameOn(d);
      if (name) {
        const weekday = parseLocal(d).toLocaleDateString('en-GB', { weekday: 'short' });
        upcoming.push(`${name} — ${weekday} ${formatDate(d)} (${inDays(i)})`);
      }
    }
    if (upcoming.length > 0) {
      alerts.push({
        id: 'holiday',
        kind: 'holiday',
        tone: 'sky',
        title: upcoming.length === 1 ? 'Government holiday this week' : `${upcoming.length} government holidays this week`,
        detail: `${upcoming.join(' · ')}. Duty at a government hospital on a holiday earns COL automatically.`,
      });
    }
  }

  if (hpeAwaiting.length > 0) {
    const ages = hpeAwaiting.map((h) => (h.surgeryDate ? daysBetween(h.surgeryDate.substring(0, 10), today) : 0));
    const oldest = Math.max(...ages);
    const shown = hpeAwaiting.slice(0, 3).map((h) => h.patientName).join(', ');
    alerts.push({
      id: 'hpe_awaiting',
      kind: 'hpe_awaiting',
      tone: oldest > HPE_OVERDUE_DAYS ? 'rose' : 'amber',
      title: `${plural(hpeAwaiting.length, 'HPE report')} awaited`,
      detail: `${shown}${hpeAwaiting.length > 3 ? ` +${hpeAwaiting.length - 3} more` : ''}${oldest > 0 ? ` — oldest sent ${oldest} days ago` : ''}`,
    });
  }

  const gradeDue = ungraded.filter((u) => {
    if (!u.surgeryDate) return false;
    const age = daysBetween(u.surgeryDate.substring(0, 10), today);
    return age >= GRADE_DUE_DAYS && age <= GRADE_LOOKBACK_DAYS;
  });
  if (gradeDue.length > 0) {
    const shown = gradeDue.slice(0, 3).map((u) => u.patientName).join(', ');
    alerts.push({
      id: 'grade_due',
      kind: 'grade_due',
      tone: 'sky',
      title: `${plural(gradeDue.length, 'case')} due for 30-day outcome`,
      detail: `${shown}${gradeDue.length > 3 ? ` +${gradeDue.length - 3} more` : ''} — record the complication grade (Clavien–Dindo) when you edit the surgery.`,
    });
  }

  // Pre-op checklist: cases today or tomorrow with items still needed.
  const notReady = planned.filter((p) => {
    if (p.status !== 'planned' || !p.planned_date) return false;
    const d = daysBetween(today, p.planned_date);
    return d >= 0 && d <= 1 && missingPreop(p).length > 0;
  });
  if (notReady.length > 0) {
    alerts.push({
      id: 'preop_missing',
      kind: 'preop_missing',
      tone: 'rose',
      title: `${notReady.length} planned ${notReady.length === 1 ? 'surgery' : 'surgeries'} not ready`,
      detail: notReady.slice(0, 3).map((p) => `${p.patient_name || p.procedure_name} (${inDays(daysBetween(today, p.planned_date!))}): ${missingPreop(p).map((m) => m.label.toLowerCase()).join(', ')}`).join(' · '),
    });
  }

  if (extraWeekOffs.length > 0) {
    alerts.push({
      id: `weekoff_extra:${extraWeekOffs.map((w) => w.week).join(',')}`,
      kind: 'weekoff_extra',
      tone: 'amber',
      title: `More than 1 week off in a week`,
      detail: extraWeekOffs.slice(0, 3).map((w) => `${w.hospital}: ${w.count} in week of ${w.week.substring(8, 10)}/${w.week.substring(5, 7)}`).join(' · ') + ' — only 1 a week is allowed; at a private hospital the extra one is loss of pay.',
    });
  }

  if (photosPending && (photosPending.inbox > 0 || photosPending.reviewCases > 0)) {
    const parts = [
      photosPending.reviewCases > 0 && `${plural(photosPending.reviewCases, 'case')} waiting for review`,
      photosPending.inbox > 0 && `${plural(photosPending.inbox, 'photo')} not yet assigned to a case`,
    ].filter(Boolean);
    alerts.push({
      id: 'photos_pending',
      kind: 'photos_pending',
      tone: 'amber',
      title: photosPending.reviewCases > 0 ? `${plural(photosPending.reviewCases, 'photo case')} waiting for review` : 'New case photos to sort',
      detail: `${parts.join(' · ')}. Nothing is archived until you approve it.`,
    });
  }

  if (autoBackup) {
    // Automatic weekly backup replaces the manual reminder; warn only when it fails or stops.
    const age = autoBackup.lastSuccess ? daysBetween(autoBackup.lastSuccess, today) : null;
    if (autoBackup.lastError) {
      alerts.push({ id: 'backup', kind: 'backup', tone: 'rose', title: 'Automatic backup failed', detail: autoBackup.lastError });
    } else if (age !== null && age >= AUTO_BACKUP_WARN_DAYS) {
      alerts.push({ id: 'backup', kind: 'backup', tone: 'amber', title: 'Automatic backup is overdue', detail: `Last cloud backup was ${age} days ago.` });
    }
    return alerts;
  }

  const backupAge = lastBackup ? daysBetween(lastBackup, today) : null;
  if (backupAge === null || backupAge >= BACKUP_REMINDER_DAYS) {
    alerts.push({
      id: 'backup',
      kind: 'backup',
      tone: 'sky',
      title: 'Time to back up your data',
      detail: backupAge === null ? 'No backup taken on this device yet — it takes one tap.' : `Last backup was ${backupAge} days ago.`,
    });
  }

  return alerts;
}
