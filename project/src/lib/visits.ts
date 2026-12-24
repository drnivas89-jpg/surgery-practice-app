import { supabase } from './supabase';
import type { Hospital, HospitalVisit } from './types';
import { syncAutoPdo } from './attendance';
import { ensurePresentAttendance, todayLocalDateStr } from './helpers';

// Hospital entry / exit log. Times only — the phone's location is used to
// tell which hospital you are at, and is never stored.

export interface LatLng { lat: number; lng: number }
export const DEFAULT_RADIUS_M = 200;
/** An exit followed by an entry this soon is one stay (GPS jitter, stepping out to the car). */
export const REJOIN_MINUTES = 10;
/** A stay this long suggests a 24-hour duty. */
export const LONG_STAY_HOURS = 20;

export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

type Located = Pick<Hospital, 'id' | 'name' | 'latitude' | 'longitude' | 'geofence_radius_m'>;
export const hasLocation = (h: Located) => h.latitude != null && h.longitude != null;

/** Hospitals for the phone to watch, in a fixed order (so an unchanged list is recognised). */
export const geofenceList = (hospitals: Located[]) => hospitals.filter(hasLocation)
  .map((h) => ({ id: h.id, name: h.name, lat: h.latitude!, lng: h.longitude!, radius: h.geofence_radius_m || DEFAULT_RADIUS_M }))
  .sort((a, b) => a.id.localeCompare(b.id));

/** Which hospital you are at (within its radius, allowing for GPS accuracy), else the nearest one. */
export function hospitalAt<T extends Located>(pos: LatLng & { accuracy?: number }, hospitals: T[]): { hospital: T; distance: number; inside: boolean } | null {
  let best: { hospital: T; distance: number; inside: boolean } | null = null;
  for (const h of hospitals.filter(hasLocation)) {
    const distance = distanceM(pos, { lat: h.latitude!, lng: h.longitude! });
    const inside = distance <= (h.geofence_radius_m || DEFAULT_RADIUS_M) + Math.min(pos.accuracy || 0, 150);
    if (!best || (inside && !best.inside) || (inside === best.inside && distance < best.distance)) best = { hospital: h, distance, inside };
  }
  return best;
}

export interface GeofenceEvent { hospitalId: string; type: 'enter' | 'exit'; time: number }
export interface VisitOps {
  insert: { hospital_id: string; entered_at: string }[];
  close: { id: string; exited_at: string }[];
  reopen: string[];
}

/** Turn the phone's enter / exit events into visit changes (pure, tested). */
export function planVisits(events: GeofenceEvent[], lastVisits: Pick<HospitalVisit, 'id' | 'hospital_id' | 'entered_at' | 'exited_at'>[]): VisitOps {
  const ops: VisitOps = { insert: [], close: [], reopen: [] };
  // Latest visit per hospital, as it changes while we go through the events.
  const state = new Map<string, { id: string | null; enteredAt: number; exitedAt: number | null; insertIndex?: number }>();
  lastVisits.forEach((v) => {
    const cur = state.get(v.hospital_id);
    const t = Date.parse(v.entered_at);
    if (!cur || t > cur.enteredAt) state.set(v.hospital_id, { id: v.id, enteredAt: t, exitedAt: v.exited_at ? Date.parse(v.exited_at) : null });
  });
  for (const e of [...events].sort((a, b) => a.time - b.time)) {
    const cur = state.get(e.hospitalId);
    if (e.type === 'enter') {
      if (cur && cur.exitedAt === null) continue; // already inside
      if (cur && cur.exitedAt !== null && e.time - cur.exitedAt <= REJOIN_MINUTES * 60_000 && e.time >= cur.exitedAt) {
        if (cur.id) { ops.close = ops.close.filter((c) => c.id !== cur.id); if (!ops.reopen.includes(cur.id)) ops.reopen.push(cur.id); }
        cur.exitedAt = null;
        continue;
      }
      ops.insert.push({ hospital_id: e.hospitalId, entered_at: new Date(e.time).toISOString() });
      state.set(e.hospitalId, { id: null, enteredAt: e.time, exitedAt: null, insertIndex: ops.insert.length - 1 });
    } else {
      if (!cur || cur.exitedAt !== null || e.time < cur.enteredAt) continue; // not inside
      cur.exitedAt = e.time;
      if (cur.id) {
        ops.reopen = ops.reopen.filter((id) => id !== cur.id);
        ops.close = [...ops.close.filter((c) => c.id !== cur.id), { id: cur.id, exited_at: new Date(e.time).toISOString() }];
      } else if (cur.insertIndex !== undefined) {
        (ops.insert[cur.insertIndex] as { exited_at?: string }).exited_at = new Date(e.time).toISOString();
      }
    }
  }
  return ops;
}

export const stayMinutes = (v: Pick<HospitalVisit, 'entered_at' | 'exited_at'>, now = Date.now()) =>
  Math.max(0, Math.round(((v.exited_at ? Date.parse(v.exited_at) : now) - Date.parse(v.entered_at)) / 60_000));
export const formatStay = (min: number) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
export const isLongStay = (v: Pick<HospitalVisit, 'entered_at' | 'exited_at'>) => stayMinutes(v) >= LONG_STAY_HOURS * 60;

// ---------- Database ----------

/** Mark Regular duty for the day of an entry, unless that day already has attendance at this hospital. */
export async function markDutyOn(userId: string, hospitalId: string, enteredAt: string) {
  await ensurePresentAttendance(userId, hospitalId, todayLocalDateStr(new Date(enteredAt)));
}

/** A long stay confirmed as 24-hour duty: the entry day becomes 24-hour duty (and PDO next day at government hospitals). */
export async function confirm24HourDuty(userId: string, hospital: Pick<Hospital, 'id' | 'is_government'>, visit: Pick<HospitalVisit, 'entered_at'>) {
  const date = todayLocalDateStr(new Date(visit.entered_at));
  const { id } = await ensurePresentAttendance(userId, hospital.id, date);
  if (!id) return 'Could not save attendance for that day.';
  const { data: row, error } = await supabase.from('attendance').select('status, duty_type').eq('id', id).maybeSingle();
  if (error || !row) return error?.message || 'Could not read that day.';
  if (row.status === 'leave') return 'That day is marked as leave — change it in the calendar first.';
  const { error: upErr } = await supabase.from('attendance').update({ duty_type: 'duty' }).eq('id', id);
  if (upErr) return upErr.message;
  await syncAutoPdo(userId, hospital.id, date, { status: row.status, duty_type: 'duty' }, !!hospital.is_government);
  return null;
}

/** "11.6643, 78.1460" or a Google Maps link (…/@11.66,78.14,17z or ?q=11.66,78.14). */
export function parseLatLng(text: string): LatLng | null {
  const m = text.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || text.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = Number(m[1]); const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Current position (one reading, high accuracy). Works in the browser and in the Android app. */
export function currentPosition(timeoutMs = 20000): Promise<LatLng & { accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) { reject(new Error('Location is not available on this device.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      (e) => reject(new Error(e.code === 1 ? 'Location permission was not given. Allow location for this app and try again.' : e.code === 3 ? 'Location took too long — step near a window and try again.' : 'Could not get your location.')),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}

export async function openVisit(): Promise<HospitalVisit | null> {
  const { data } = await supabase.from('hospital_visits').select('*').is('exited_at', null).order('entered_at', { ascending: false }).limit(1);
  return (data?.[0] as HospitalVisit) || null;
}

export async function checkIn(userId: string, hospitalId: string, verified: boolean, at?: string) {
  const entered_at = at || new Date().toISOString();
  const { error } = await supabase.from('hospital_visits').insert({ hospital_id: hospitalId, entered_at, source: 'manual', verified });
  if (error) return error.message.includes('hospital_visits') ? 'Entry log needs the latest database update.' : error.message;
  await markDutyOn(userId, hospitalId, entered_at);
  return null;
}

export async function checkOut(visit: Pick<HospitalVisit, 'id' | 'entered_at'>, at?: string) {
  const exited_at = at && at > visit.entered_at ? at : new Date().toISOString();
  const { error } = await supabase.from('hospital_visits').update({ exited_at }).eq('id', visit.id);
  return error ? error.message : null;
}

/** Android app: turn the phone's enter / exit events into visits, and mark duty for new entries. */
export async function applyGeofenceEvents(userId: string, events: GeofenceEvent[]) {
  if (!events.length) return { added: 0 };
  const since = new Date(Math.min(...events.map((e) => e.time)) - 3 * 86_400_000).toISOString();
  const { data } = await supabase.from('hospital_visits').select('id, hospital_id, entered_at, exited_at').gte('entered_at', since);
  const { data: open } = await supabase.from('hospital_visits').select('id, hospital_id, entered_at, exited_at').is('exited_at', null);
  const ops = planVisits(events, [...(data || []), ...(open || [])]);
  if (ops.insert.length) {
    const { error } = await supabase.from('hospital_visits').insert(ops.insert.map((r) => ({ ...r, source: 'auto', verified: true })));
    if (error) throw new Error(error.message);
    for (const r of ops.insert) await markDutyOn(userId, r.hospital_id, r.entered_at);
  }
  for (const c of ops.close) await supabase.from('hospital_visits').update({ exited_at: c.exited_at }).eq('id', c.id);
  for (const id of ops.reopen) await supabase.from('hospital_visits').update({ exited_at: null }).eq('id', id);
  return { added: ops.insert.length };
}

/** A spoken time ("at 9 am") as a moment: today, or yesterday if that is still ahead of now. */
export function timeFromMinutes(minutes: number, now = new Date()): string {
  const d = new Date(now); d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  if (d.getTime() > now.getTime() + 5 * 60_000) d.setDate(d.getDate() - 1);
  return d.toISOString();
}
