import { HospitalGeofence, geofenceAvailable } from './native';
import { supabase } from './supabase';
import { applyGeofenceEvents, geofenceList } from './visits';
import type { Hospital } from './types';

/** Fired on window after phone entry / exit events were saved, so screens can reload. */
export const VISITS_EVENT = 'hospital-visits-changed';

let running = false;

/**
 * Android app: hand the hospitals' locations to the phone (when automatic
 * logging is on) and save any entry / exit times it noted while the app was closed.
 */
export async function syncGeofences(userId: string) {
  if (running || !(await geofenceAvailable())) return;
  running = true;
  try {
    const { data } = await supabase.from('hospitals').select('*');
    const hospitals = (data || []) as Hospital[];
    const st = await HospitalGeofence.status();
    if (st.enabled) {
      await HospitalGeofence.setHospitals({ hospitals: geofenceList(hospitals) }).catch(() => undefined);
    }
    const { events } = await HospitalGeofence.takeEvents();
    const known = new Set(hospitals.map((h) => h.id));
    const mine = [...takePending(), ...events].filter((e) => known.has(e.hospitalId));
    if (mine.length) {
      try {
        await applyGeofenceEvents(userId, mine);
        window.dispatchEvent(new Event(VISITS_EVENT));
      } catch {
        // Not saved (offline / database not updated): give them back to the phone for next time.
        requeue(mine);
      }
    }
  } catch {
    /* plugin missing or location off — the Check in button still works */
  } finally {
    running = false;
  }
}

// Events that failed to save wait in localStorage and are retried next time.
const PENDING_KEY = 'geofencePendingEvents';
function requeue(events: { hospitalId: string; type: 'enter' | 'exit'; time: number }[]) {
  try {
    const old = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    localStorage.setItem(PENDING_KEY, JSON.stringify([...old, ...events].slice(-500)));
  } catch { /* storage unavailable */ }
}
export function takePending(): { hospitalId: string; type: 'enter' | 'exit'; time: number }[] {
  try {
    const v = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]');
    localStorage.removeItem(PENDING_KEY);
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
