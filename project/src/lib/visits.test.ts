import { describe, expect, it } from 'vitest';
import { distanceM, hospitalAt, parseLatLng, planVisits, timeFromMinutes } from './visits';
import { parseCommand } from './commands';

const t = (hhmm: string, day = '2026-12-24') => Date.parse(`${day}T${hhmm}:00Z`);

describe('entry / exit log', () => {
  it('measures distance', () => {
    expect(Math.round(distanceM({ lat: 11.65, lng: 78.16 }, { lat: 11.651, lng: 78.16 }))).toBe(111);
  });
  it('finds the hospital you are at', () => {
    const hs = [{ id: 'a', name: 'GH', latitude: 11.65, longitude: 78.16, geofence_radius_m: 200 }, { id: 'b', name: 'City', latitude: 11.70, longitude: 78.20, geofence_radius_m: 200 }];
    expect(hospitalAt({ lat: 11.6505, lng: 78.1601 }, hs)).toMatchObject({ hospital: { id: 'a' }, inside: true });
    expect(hospitalAt({ lat: 11.68, lng: 78.18 }, hs)?.inside).toBe(false);
  });
  it('pairs entry and exit into one stay, and joins a short step-out', () => {
    const ops = planVisits([
      { hospitalId: 'a', type: 'enter', time: t('03:30') },
      { hospitalId: 'a', type: 'exit', time: t('07:00') },
      { hospitalId: 'a', type: 'enter', time: t('07:05') }, // back within 10 min
      { hospitalId: 'a', type: 'exit', time: t('11:30') },
    ], []);
    expect(ops.insert).toEqual([{ hospital_id: 'a', entered_at: '2026-12-24T03:30:00.000Z', exited_at: '2026-12-24T11:30:00.000Z' }]);
  });
  it('closes a stay that was already open, and ignores a repeated entry', () => {
    const ops = planVisits([
      { hospitalId: 'a', type: 'enter', time: t('04:00') },
      { hospitalId: 'a', type: 'exit', time: t('12:00') },
      { hospitalId: 'b', type: 'enter', time: t('13:00') },
    ], [{ id: 'v1', hospital_id: 'a', entered_at: '2026-12-24T03:00:00Z', exited_at: null }]);
    expect(ops.close).toEqual([{ id: 'v1', exited_at: '2026-12-24T12:00:00.000Z' }]);
    expect(ops.insert).toEqual([{ hospital_id: 'b', entered_at: '2026-12-24T13:00:00.000Z' }]);
  });
  it('reads a location from text or a maps link', () => {
    expect(parseLatLng('11.6643, 78.1460')).toEqual({ lat: 11.6643, lng: 78.146 });
    expect(parseLatLng('https://www.google.com/maps/place/GH/@11.6643,78.1460,17z')).toEqual({ lat: 11.6643, lng: 78.146 });
    expect(parseLatLng('https://maps.google.com/?q=11.66,78.14')).toEqual({ lat: 11.66, lng: 78.14 });
    expect(parseLatLng('Salem')).toBeNull();
  });
  it('reopens a stay when you come back within 10 minutes of leaving', () => {
    const ops = planVisits([{ hospitalId: 'a', type: 'enter', time: t('12:08') }],
      [{ id: 'v1', hospital_id: 'a', entered_at: '2026-12-24T03:00:00Z', exited_at: '2026-12-24T12:00:00Z' }]);
    expect(ops).toEqual({ insert: [], close: [], reopen: ['v1'] });
  });

  it('understands spoken entry / exit', () => {
    expect(parseCommand('Check in at GH')).toEqual({ kind: 'visit', action: 'in', hospitalHint: 'gh', minutes: undefined });
    expect(parseCommand('reached city care at 9:30 am')).toMatchObject({ kind: 'visit', action: 'in', hospitalHint: 'city care', minutes: 570 });
    expect(parseCommand('checked out at 5 pm')).toMatchObject({ kind: 'visit', action: 'out', minutes: 1020 });
    expect(parseCommand('leaving now')).toMatchObject({ kind: 'visit', action: 'out' });
    expect(parseCommand('12 OP, 2 major')).toMatchObject({ kind: 'daily', op: 12 });
  });
  it('puts a spoken time that is still ahead on the previous day', () => {
    const now = new Date(2026, 11, 24, 1, 0);
    expect(new Date(timeFromMinutes(21 * 60, now)).getDate()).toBe(23);
    expect(new Date(timeFromMinutes(30, now)).getDate()).toBe(24);
  });
});
