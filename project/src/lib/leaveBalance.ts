import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';
import { classifyLeave, LeaveBreakdown } from './hospitalSummary';
import type { Attendance } from './types';

// Leave types that have a yearly entitlement. EL and PDO (the day after a 24-hour
// duty) never counts against the allowance. Week offs are a roster
// pattern and COL is its own earned balance, so neither has a quota.
export const QUOTA_KEYS: { key: keyof LeaveBreakdown; label: string }[] = [
  { key: 'cl', label: 'CL' },
  { key: 'medical', label: 'Medical' },
];

export type HospitalQuota = Partial<Record<keyof LeaveBreakdown, number>>;

/** Government hospitals: Casual leave is 12 a year unless the doctor set another number. */
export const GOV_CL_PER_YEAR = 12;
export function effectiveQuota(isGovernment: boolean | undefined, quota: HospitalQuota | undefined): HospitalQuota | undefined {
  if (!isGovernment) return quota;
  return { cl: GOV_CL_PER_YEAR, ...(quota || {}) };
}
/** hospital id -> yearly quota per leave type */
export type LeaveQuotas = Record<string, HospitalQuota>;

export interface BalanceRow { key: keyof LeaveBreakdown; label: string; quota: number; used: number; left: number }

/** Leave used vs quota for one hospital in a calendar year (Jan–Dec). */
export function leaveBalance(attendance: Pick<Attendance, 'hospital_id' | 'status' | 'attendance_date' | 'leave_type' | 'compensated_working_date'>[], hospitalId: string, year: number, quota: HospitalQuota | undefined): BalanceRow[] {
  const used: Partial<Record<keyof LeaveBreakdown, number>> = {};
  attendance
    .filter((a) => a.hospital_id === hospitalId && a.status === 'leave' && a.attendance_date.startsWith(String(year)))
    .forEach((a) => {
      const k = classifyLeave(a as Attendance);
      used[k] = (used[k] || 0) + 1;
    });
  return QUOTA_KEYS
    .filter(({ key }) => (quota?.[key] ?? 0) > 0)
    .map(({ key, label }) => {
      const q = quota![key]!;
      const u = used[key] || 0;
      return { key, label, quota: q, used: u, left: q - u };
    });
}

export interface Letterhead {
  doctorName?: string;
  qualifications?: string;
  designation?: string;
  registration?: string;
  clinicName?: string;
  address?: string;
  phone?: string;
  email?: string;
  footer?: string;
}

export interface UserSettings {
  leaveQuotas?: LeaveQuotas;
  letterhead?: Letterhead;
  /** Post-operative instructions saved per procedure (lower-case name) for operative notes. */
  postOpTemplates?: Record<string, string>;
  /** Logbook targets: cases whose procedure name (or category) matches `match`. */
  logbookTargets?: { match: string; target: number }[];
}

/**
 * Per-doctor settings stored in user_settings (one JSON row), so they follow
 * the doctor across devices. `available` is false until the 20261118
 * migration has been run.
 */
export function useUserSettings() {
  const [settings, setSettings] = useState<UserSettings>({});
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    supabase.from('user_settings').select('settings').maybeSingle().then(({ data, error }) => {
      if (error) { setAvailable(false); return; }
      setSettings((data?.settings as UserSettings) || {});
    });
  }, []);

  const save = useCallback(async (next: UserSettings) => {
    const { error } = await supabase.from('user_settings').upsert({ settings: next, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (!error) setSettings(next);
    return error?.message || null;
  }, []);

  /** Change some settings, keeping whatever another screen saved meanwhile. */
  const patch = useCallback(async (part: Partial<UserSettings>) => {
    const { data } = await supabase.from('user_settings').select('settings').maybeSingle();
    return save({ ...((data?.settings as UserSettings) || {}), ...part });
  }, [save]);

  return { settings, available, save, patch };
}
