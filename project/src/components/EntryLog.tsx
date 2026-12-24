import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, LogIn, LogOut, X, ChevronLeft, ChevronRight, Pencil, Trash2, Plus, Smartphone, Moon } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Hospital, HospitalVisit } from '@/lib/types';
import {
  checkIn, checkOut, confirm24HourDuty, currentPosition, formatStay, geofenceList, hasLocation, hospitalAt, isLongStay, markDutyOn, stayMinutes,
} from '@/lib/visits';
import { HospitalGeofence, geofenceAvailable, isNativeApp } from '@/lib/native';
import { syncGeofences, VISITS_EVENT } from '@/lib/geofenceSync';
import { todayLocalDateStr } from '@/lib/helpers';

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dateLabel = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** ISO → value for <input type="datetime-local"> in local time. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => new Date(v).toISOString();

/** Dashboard card: where you are now, one-tap Check in / Check out, today's times. */
export default function EntryLogCard({ hospitals, userId, onChanged, onSetLocations }: {
  hospitals: Hospital[]; userId: string; onChanged: () => void; onSetLocations: () => void;
}) {
  const [visits, setVisits] = useState<HospitalVisit[]>([]);
  const [missingTable, setMissingTable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [choose, setChoose] = useState<string | null>(null); // why we ask which hospital
  const [showLog, setShowLog] = useState(false);
  const [, tick] = useState(0);

  const located = hospitals.filter(hasLocation);
  const nameOf = useCallback((id: string) => hospitals.find((h) => h.id === id)?.name || 'Hospital', [hospitals]);

  const load = useCallback(async () => {
    const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - 1);
    const [{ data, error }, { data: open }] = await Promise.all([
      supabase.from('hospital_visits').select('*').gte('entered_at', since.toISOString()).order('entered_at', { ascending: false }),
      supabase.from('hospital_visits').select('*').is('exited_at', null).order('entered_at', { ascending: false }).limit(1),
    ]);
    if (error) { setMissingTable(/hospital_visits/.test(error.message)); return; }
    const all = [...(open || []), ...(data || [])] as HospitalVisit[];
    setVisits(all.filter((v, i) => all.findIndex((w) => w.id === v.id) === i));
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(VISITS_EVENT, load);
    const t = window.setInterval(() => tick((n) => n + 1), 60_000);
    return () => { window.removeEventListener(VISITS_EVENT, load); window.clearInterval(t); };
  }, [load]);

  const openVisit = visits.find((v) => !v.exited_at) || null;
  const today = todayLocalDateStr();
  const todays = visits.filter((v) => todayLocalDateStr(new Date(v.entered_at)) === today || !v.exited_at);

  const doCheckIn = async (hospitalId: string, verified: boolean) => {
    setBusy(true); setChoose(null);
    const err = await checkIn(userId, hospitalId, verified);
    setBusy(false);
    if (err) { setMessage({ tone: 'err', text: err }); return; }
    setMessage({ tone: verified ? 'ok' : 'warn', text: `Checked in at ${nameOf(hospitalId)} · ${time(new Date().toISOString())}${verified ? '' : ' (location not matched)'} — duty marked for today.` });
    await load(); onChanged();
  };

  const startCheckIn = async () => {
    setMessage(null); setBusy(true);
    try {
      const pos = await currentPosition();
      const at = hospitalAt(pos, hospitals);
      setBusy(false);
      if (at?.inside) { await doCheckIn(at.hospital.id, true); return; }
      setChoose(at ? `You are about ${at.distance >= 1000 ? `${(at.distance / 1000).toFixed(1)} km` : `${Math.round(at.distance)} m`} from ${at.hospital.name}. Check in anyway at:` : 'No hospital location is set yet. Check in at:');
    } catch (e) {
      setBusy(false);
      setChoose(`${(e as Error).message} Check in without location at:`);
    }
  };

  const doCheckOut = async () => {
    if (!openVisit) return;
    setBusy(true);
    const err = await checkOut(openVisit);
    setBusy(false);
    if (err) { setMessage({ tone: 'err', text: err }); return; }
    setMessage({ tone: 'ok', text: `Checked out of ${nameOf(openVisit.hospital_id)} · stayed ${formatStay(stayMinutes(openVisit))}.` });
    load();
  };

  if (hospitals.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-800 flex items-center gap-2"><MapPin className="w-5 h-5 text-rose-500" /> Entry &amp; exit</h2>
        {!missingTable && <button onClick={() => setShowLog(true)} className="text-sm font-semibold text-sky-700 hover:text-sky-800">Full log →</button>}
      </div>

      {missingTable ? (
        <p className="text-sm text-slate-500 mt-2">Entry &amp; exit times need the latest database update.</p>
      ) : (
        <>
          {openVisit ? (
            <div className="mt-3 flex items-center gap-3 flex-wrap">
              <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" /><span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500" /></span>
              <p className="text-sm text-slate-700">At <span className="font-semibold">{nameOf(openVisit.hospital_id)}</span> since {time(openVisit.entered_at)} · {formatStay(stayMinutes(openVisit))}</p>
              <button onClick={doCheckOut} disabled={busy} className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-900 disabled:opacity-60">
                <LogOut className="w-4 h-4" /> Check out
              </button>
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-3 flex-wrap">
              <p className="text-sm text-slate-500">Not checked in.</p>
              <button onClick={startCheckIn} disabled={busy} className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
                <LogIn className="w-4 h-4" /> {busy ? 'Finding you…' : 'Check in'}
              </button>
            </div>
          )}

          {choose && (
            <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3">
              <p className="text-sm text-amber-900">{choose}</p>
              <div className="flex flex-wrap gap-2 mt-2">
                {hospitals.map((h) => (
                  <button key={h.id} onClick={() => doCheckIn(h.id, false)} className="rounded-lg bg-white border border-amber-300 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100">{h.name}</button>
                ))}
                <button onClick={() => setChoose(null)} className="px-3 py-1.5 text-sm text-slate-500">Cancel</button>
              </div>
            </div>
          )}

          {message && (
            <p className={`mt-3 text-sm ${message.tone === 'ok' ? 'text-emerald-700' : message.tone === 'warn' ? 'text-amber-700' : 'text-red-600'}`}>{message.text}</p>
          )}

          {todays.filter((v) => v.exited_at).length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
              {todays.filter((v) => v.exited_at).map((v) => (
                <li key={v.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span className="text-slate-700 truncate">{nameOf(v.hospital_id)}</span>
                  <span className="text-slate-500 whitespace-nowrap">{time(v.entered_at)} – {time(v.exited_at!)} · {formatStay(stayMinutes(v))}</span>
                </li>
              ))}
            </ul>
          )}

          {located.length === 0 && (
            <button onClick={onSetLocations} className="mt-3 w-full text-left rounded-xl bg-sky-50 border border-sky-200 p-3 text-sm text-sky-900 hover:bg-sky-100">
              Set each hospital's location once (Hospitals → <span className="font-semibold">Location</span>) so Check in knows where you are →
            </button>
          )}

          {isNativeApp() && <AutoPanel located={located} />}
        </>
      )}

      {showLog && <EntryLogModal hospitals={hospitals} userId={userId} onClose={() => { setShowLog(false); load(); }} onChanged={onChanged} />}
    </div>
  );
}

/** Android app only: turn automatic entry / exit on or off. */
function AutoPanel({ located }: { located: Hospital[] }) {
  const [state, setState] = useState<{ available: boolean; enabled: boolean; foreground: boolean; background: boolean; count: number; playServices: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!(await geofenceAvailable())) { setState({ available: false, enabled: false, foreground: false, background: false, count: 0, playServices: true }); return; }
    setState({ available: true, ...(await HospitalGeofence.status()) });
  }, []);
  useEffect(() => {
    refresh();
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [refresh]);

  if (!state) return null;
  if (!state.available) {
    return <p className="mt-3 text-xs text-slate-400 flex items-center gap-1.5"><Smartphone className="w-4 h-4" /> Automatic entry / exit needs the new Android app version (2.3).</p>;
  }

  const turnOn = async () => {
    setBusy(true); setNote(null);
    try {
      if (!state.foreground && !(await HospitalGeofence.requestForeground()).granted) { setNote('Location permission is needed. Allow it and try again.'); return; }
      if (!(await HospitalGeofence.requestBackground()).granted) {
        setNote('On the next screen choose "Allow all the time" for Location, then come back — automatic times work only with that.');
        return;
      }
      const userId = (await supabase.auth.getUser()).data.user?.id;
      const { registered } = await HospitalGeofence.setHospitals({ hospitals: geofenceList(located) });
      if (userId) syncGeofences(userId);
      setNote(registered ? null : 'Set a hospital location first.');
    } catch (e) {
      setNote((e as Error).message || 'Could not turn on automatic times.');
    } finally {
      setBusy(false);
      refresh();
    }
  };
  const turnOff = async () => { setBusy(true); await HospitalGeofence.disable().catch(() => undefined); setBusy(false); refresh(); };

  const on = state.enabled && state.background;
  return (
    <div className="mt-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
      <div className="flex items-center gap-2">
        <Smartphone className="w-4 h-4 text-slate-500" />
        <p className="text-sm font-medium text-slate-700 flex-1">Automatic times (this phone)</p>
        <button onClick={on ? turnOff : turnOn} disabled={busy || (!on && located.length === 0)}
          className={`rounded-full px-3 py-1 text-xs font-semibold ${on ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-300 text-slate-600'} disabled:opacity-50`}>
          {on ? 'On' : 'Off'}
        </button>
      </div>
      <p className="text-xs text-slate-500 mt-1">
        {!state.playServices ? 'This phone has no Google Play services, so automatic times cannot work. Use Check in.'
          : on ? `Watching ${state.count} hospital${state.count === 1 ? '' : 's'}. Entry and exit are noted even when the app is closed, and saved next time you open it.`
          : state.enabled && !state.background ? 'Needs Location → "Allow all the time". Tap Off, then On to fix.'
          : located.length === 0 ? 'Set hospital locations first.'
          : 'Notes when you arrive at and leave each hospital, by itself. Uses a little battery.'}
      </p>
      {note && <p className="text-xs text-amber-700 mt-1">{note}</p>}
    </div>
  );
}

/** Month list of stays, with fixes: edit times, add a missed one, delete, mark 24-hour duty. */
function EntryLogModal({ hospitals, userId, onClose, onChanged }: { hospitals: Hospital[]; userId: string; onClose: () => void; onChanged: () => void }) {
  const [month, setMonth] = useState(() => todayLocalDateStr().slice(0, 7));
  const [visits, setVisits] = useState<HospitalVisit[]>([]);
  const [edit, setEdit] = useState<{ id: string | null; hospitalId: string; enteredAt: string; exitedAt: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done24, setDone24] = useState<Set<string>>(new Set());

  const nameOf = (id: string) => hospitals.find((h) => h.id === id)?.name || 'Hospital';

  const load = useCallback(async () => {
    const [y, m] = month.split('-').map(Number);
    const from = new Date(y, m - 1, 1); const to = new Date(y, m, 1);
    const { data } = await supabase.from('hospital_visits').select('*')
      .gte('entered_at', from.toISOString()).lt('entered_at', to.toISOString()).order('entered_at', { ascending: false });
    setVisits((data || []) as HospitalVisit[]);
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const shift = (d: number) => {
    const [y, m] = month.split('-').map(Number);
    const n = new Date(y, m - 1 + d, 1);
    setMonth(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`);
  };

  const totals = useMemo(() => {
    const t = new Map<string, { minutes: number; days: Set<string> }>();
    visits.forEach((v) => {
      const cur = t.get(v.hospital_id) || { minutes: 0, days: new Set<string>() };
      cur.minutes += stayMinutes(v); cur.days.add(todayLocalDateStr(new Date(v.entered_at)));
      t.set(v.hospital_id, cur);
    });
    return [...t.entries()];
  }, [visits]);

  const save = async () => {
    if (!edit) return;
    setError(null);
    if (edit.exitedAt && edit.exitedAt < edit.enteredAt) { setError('Exit must be after entry.'); return; }
    const row = { hospital_id: edit.hospitalId, entered_at: fromLocalInput(edit.enteredAt), exited_at: edit.exitedAt ? fromLocalInput(edit.exitedAt) : null };
    const { error: err } = edit.id
      ? await supabase.from('hospital_visits').update(row).eq('id', edit.id)
      : await supabase.from('hospital_visits').insert({ ...row, source: 'manual', verified: false, notes: 'Added later' });
    if (err) { setError(err.message); return; }
    if (!edit.id) { await markDutyOn(userId, row.hospital_id, row.entered_at); onChanged(); }
    setEdit(null); load();
  };

  const remove = async (v: HospitalVisit) => {
    if (!confirm(`Delete ${nameOf(v.hospital_id)} ${dateLabel(v.entered_at)} ${time(v.entered_at)}? Attendance for that day is not changed.`)) return;
    await supabase.from('hospital_visits').delete().eq('id', v.id);
    load();
  };

  const mark24 = async (v: HospitalVisit) => {
    const h = hospitals.find((x) => x.id === v.hospital_id);
    if (!h) return;
    const err = await confirm24HourDuty(userId, h, v);
    if (err) { setError(err); return; }
    setDone24(new Set([...done24, v.id])); onChanged();
  };

  const monthLabel = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl p-5 w-full sm:max-w-xl shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-slate-800">Entry &amp; exit log</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex items-center justify-between gap-2 mb-3">
          <button onClick={() => shift(-1)} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Previous month"><ChevronLeft className="w-5 h-5" /></button>
          <p className="font-semibold text-slate-700">{monthLabel}</p>
          <button onClick={() => shift(1)} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Next month"><ChevronRight className="w-5 h-5" /></button>
        </div>

        {totals.length > 0 && (
          <div className="grid grid-cols-2 gap-2 mb-3">
            {totals.map(([id, t]) => (
              <div key={id} className="rounded-xl bg-slate-50 p-2.5">
                <p className="text-xs text-slate-500 truncate">{nameOf(id)}</p>
                <p className="text-sm font-bold text-slate-800">{formatStay(t.minutes)}</p>
                <p className="text-[11px] text-slate-400">{t.days.size} day{t.days.size === 1 ? '' : 's'}</p>
              </div>
            ))}
          </div>
        )}

        <button onClick={() => { const n = toLocalInput(new Date().toISOString()); setEdit({ id: null, hospitalId: hospitals[0].id, enteredAt: n, exitedAt: '' }); }}
          className="w-full mb-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">
          <Plus className="w-4 h-4" /> Add a missed entry
        </button>

        {edit && (
          <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-2">
            <select value={edit.hospitalId} onChange={(e) => setEdit({ ...edit, hospitalId: e.target.value })} className="form-input bg-white" aria-label="Hospital">
              {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-600">Entry<input type="datetime-local" value={edit.enteredAt} onChange={(e) => setEdit({ ...edit, enteredAt: e.target.value })} className="form-input bg-white mt-1" /></label>
              <label className="text-xs text-slate-600">Exit<input type="datetime-local" value={edit.exitedAt} onChange={(e) => setEdit({ ...edit, exitedAt: e.target.value })} className="form-input bg-white mt-1" /></label>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex gap-2">
              <button onClick={save} className="flex-1 py-2 rounded-lg bg-sky-600 text-white text-sm font-semibold">Save</button>
              <button onClick={() => { setEdit(null); setError(null); }} className="px-4 py-2 text-sm text-slate-500">Cancel</button>
            </div>
          </div>
        )}
        {!edit && error && <p className="text-sm text-red-600 mb-2">{error}</p>}

        {visits.length === 0 ? (
          <p className="text-sm text-slate-400 text-center py-6">No entries in {monthLabel}.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visits.map((v) => (
              <li key={v.id} className="py-2.5">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-slate-800 truncate">{nameOf(v.hospital_id)} <span className="text-slate-400 font-normal">· {dateLabel(v.entered_at)}</span></p>
                    <p className="text-sm text-slate-600">
                      {time(v.entered_at)} – {v.exited_at ? `${time(v.exited_at)}${todayLocalDateStr(new Date(v.exited_at)) !== todayLocalDateStr(new Date(v.entered_at)) ? ` (${dateLabel(v.exited_at)})` : ''}` : 'still there'}
                      <span className="text-slate-400"> · {formatStay(stayMinutes(v))}</span>
                    </p>
                    <div className="flex flex-wrap gap-1 mt-1">
                      <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${v.source === 'auto' ? 'bg-violet-100 text-violet-700' : 'bg-slate-100 text-slate-600'}`}>{v.source === 'auto' ? 'Automatic' : 'Check in'}</span>
                      {!v.verified && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Location not matched</span>}
                    </div>
                    {isLongStay(v) && (
                      done24.has(v.id)
                        ? <p className="text-xs text-emerald-700 mt-1">Marked as 24-hour duty.</p>
                        : <button onClick={() => mark24(v)} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-800"><Moon className="w-3.5 h-3.5" /> Long stay — mark as 24-hour duty?</button>
                    )}
                  </div>
                  <button onClick={() => setEdit({ id: v.id, hospitalId: v.hospital_id, enteredAt: toLocalInput(v.entered_at), exitedAt: v.exited_at ? toLocalInput(v.exited_at) : '' })} className="p-1.5 text-slate-400 hover:text-sky-600" aria-label="Edit times"><Pencil className="w-4 h-4" /></button>
                  <button onClick={() => remove(v)} className="p-1.5 text-slate-400 hover:text-red-600" aria-label="Delete"><Trash2 className="w-4 h-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-slate-400 mt-3">Only arrival and leaving times are kept — not where you went. A stay is joined if you step out for under 10 minutes.</p>
      </div>
    </div>
  );
}
