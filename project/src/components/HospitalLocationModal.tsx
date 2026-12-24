import { useState } from 'react';
import { MapPin, LocateFixed, X, ExternalLink, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Hospital } from '@/lib/types';
import { currentPosition, DEFAULT_RADIUS_M, parseLatLng, LatLng } from '@/lib/visits';
import { syncGeofences } from '@/lib/geofenceSync';

const RADII = [100, 150, 200, 300, 500, 1000];

/** Set where a hospital is, once — used for Check in and automatic entry / exit times. */
export default function HospitalLocationModal({ hospital, userId, onClose, onSaved }: {
  hospital: Hospital; userId: string; onClose: () => void; onSaved: () => void;
}) {
  const [point, setPoint] = useState<LatLng | null>(
    hospital.latitude != null && hospital.longitude != null ? { lat: hospital.latitude, lng: hospital.longitude } : null,
  );
  const [radius, setRadius] = useState(hospital.geofence_radius_m || DEFAULT_RADIUS_M);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const useHere = async () => {
    setBusy(true); setError(null);
    try {
      const p = await currentPosition();
      setPoint({ lat: p.lat, lng: p.lng });
      setAccuracy(p.accuracy);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  const fromText = (v: string) => {
    setText(v);
    const p = parseLatLng(v);
    if (p) { setPoint(p); setAccuracy(null); setError(null); }
  };

  const save = async (clear = false) => {
    setBusy(true); setError(null);
    const payload = clear
      ? { latitude: null, longitude: null }
      : { latitude: point!.lat, longitude: point!.lng, geofence_radius_m: radius };
    const { error: err } = await supabase.from('hospitals').update(payload).eq('id', hospital.id);
    setBusy(false);
    if (err) {
      setError(/latitude|longitude|geofence/.test(err.message) ? 'Hospital locations need the latest database update.' : err.message);
      return;
    }
    syncGeofences(userId);
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl p-6 w-full sm:max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2"><MapPin className="w-5 h-5 text-rose-500" /> Location — {hospital.name}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-4">
          <p className="text-sm text-slate-500">Set this once. The app then knows when you are at this hospital, for one-tap Check in and automatic entry / exit times. Only the times are saved — never where you go.</p>

          <button onClick={useHere} disabled={busy} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700 disabled:opacity-60 transition">
            <LocateFixed className="w-5 h-5" /> {busy ? 'Finding you…' : "I'm at this hospital now — use my location"}
          </button>

          <div>
            <label htmlFor="loc-text" className="block text-sm font-medium text-slate-600 mb-1.5">…or paste a Google Maps link or "latitude, longitude"</label>
            <input id="loc-text" value={text} onChange={(e) => fromText(e.target.value)} className="form-input" placeholder="e.g. 11.6643, 78.1460" />
          </div>

          {point && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
              <p className="font-semibold">Location set</p>
              <p className="text-xs mt-0.5">{point.lat.toFixed(5)}, {point.lng.toFixed(5)}{accuracy != null && ` · accurate to about ${accuracy} m`}</p>
              {accuracy != null && accuracy > 100 && <p className="text-xs mt-1 text-amber-700">Accuracy is low — try again near a window or outside the building.</p>}
              <a href={`https://www.google.com/maps?q=${point.lat},${point.lng}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 mt-1.5">
                Check on map <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          <div>
            <label htmlFor="loc-radius" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital area (radius)</label>
            <select id="loc-radius" value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="form-input">
              {RADII.map((r) => <option key={r} value={r}>{r >= 1000 ? `${r / 1000} km` : `${r} m`}{r === DEFAULT_RADIUS_M ? ' (usual)' : ''}</option>)}
            </select>
            <p className="text-xs text-slate-400 mt-1">Big campus or quarters nearby? Use a larger area. Two hospitals close together? Use a smaller one.</p>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button onClick={() => save()} disabled={!point || busy} className="w-full py-2.5 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 disabled:opacity-50 transition">Save location</button>
          {hospital.latitude != null && (
            <button onClick={() => save(true)} disabled={busy} className="w-full flex items-center justify-center gap-1.5 py-2 text-sm text-slate-500 hover:text-red-600 transition">
              <Trash2 className="w-4 h-4" /> Remove location
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
