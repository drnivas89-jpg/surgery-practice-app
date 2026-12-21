import { useMemo, useState } from 'react';
import { CalendarDays, CheckSquare, ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Attendance, Hospital, MonthlyEntry } from '@/lib/types';
import type { ColContext } from '@/lib/holidays';
import { todayLocalDateStr } from '@/lib/helpers';
import { classifyLeave } from '@/lib/hospitalSummary';
import { is24HourDuty } from '@/lib/attendance';
import { weeklyOffDay } from '@/lib/salary';
import QuickLogModal from './QuickLogModal';

interface Props {
  hospital: Hospital;
  hospitals: Hospital[];
  attendance: Attendance[];
  entries: MonthlyEntry[];
  colContext: ColContext;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}

const LEAVE_SHORT: Record<string, string> = { cl: 'CL', weekOff: 'WO', medical: 'ML', el: 'EL', pdo: 'PDO', col: 'COL', other: 'L' };
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// One hospital's month: tap a day to enter it, or select several days and
// enter them together (e.g. a week of duty, or leave across a holiday).
export default function HospitalCalendar({ hospital, hospitals, attendance, entries, colContext, userId, onClose, onSaved }: Props) {
  const today = todayLocalDateStr();
  const [month, setMonth] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [logDates, setLogDates] = useState<string[] | null>(null);

  const isGov = !!hospital.is_government;
  const offDay = weeklyOffDay(hospital);
  const att = useMemo(() => new Map(attendance.filter((a) => a.hospital_id === hospital.id).map((a) => [a.attendance_date, a])), [attendance, hospital.id]);
  const ent = useMemo(() => new Map(entries.filter((e) => e.hospital_id === hospital.id).map((e) => [(e.entry_date || '').substring(0, 10), e])), [entries, hospital.id]);

  const first = new Date(month.y, month.m, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(month.y, month.m + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => iso(month.y, month.m, i + 1))];
  const label = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const shift = (n: number) => setMonth(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  const tap = (d: string) => {
    if (selecting) setPicked((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d].sort()));
    else setLogDates([d]);
  };
  const pickMissing = () => setPicked(cells.filter((d): d is string => !!d && d <= today && !att.has(d)
    && !(isGov ? colContext.holidayNameOn(d) : new Date(`${d}T00:00:00`).getDay() === offDay)));

  const dayCell = (d: string) => {
    const a = att.get(d);
    const e = ent.get(d);
    const dow = new Date(`${d}T00:00:00`).getDay();
    const holiday = isGov ? colContext.holidayNameOn(d) : dow === offDay ? 'Weekly off' : null;
    const sel = picked.includes(d);
    let tone = 'bg-white border-slate-200 text-slate-700';
    let tag = '';
    if (a?.status === 'leave') { tone = 'bg-rose-50 border-rose-200 text-rose-700'; tag = LEAVE_SHORT[classifyLeave(a)] || 'L'; }
    else if (a && is24HourDuty(a)) { tone = 'bg-violet-50 border-violet-200 text-violet-700'; tag = '24h'; }
    else if (a) { tone = 'bg-emerald-50 border-emerald-200 text-emerald-700'; tag = a.status === 'extra_duty' || a.extra_duty_type ? 'Extra' : 'Duty'; }
    else if (holiday) { tone = 'bg-slate-50 border-slate-100 text-slate-400'; tag = 'Off'; }
    else if (d < today) { tone = 'bg-amber-50 border-amber-200 text-amber-700'; tag = '—'; }
    return (
      <button key={d} type="button" onClick={() => tap(d)} title={holiday || undefined}
        className={`relative aspect-square sm:aspect-auto sm:h-16 rounded-xl border p-1 text-left transition active:scale-95 ${tone} ${sel ? 'ring-2 ring-sky-500 ring-offset-1' : ''} ${d === today ? 'outline outline-2 outline-sky-400' : ''}`}>
        <span className="block text-xs font-bold leading-none">{Number(d.slice(8))}</span>
        {tag && <span className="block text-[9px] font-semibold mt-0.5 leading-none">{tag}</span>}
        {e && (e.op_patients || 0) > 0 && <span className="absolute top-1 right-1 text-[9px] font-semibold text-slate-500" title={`${e.op_patients} OP`}>{e.op_patients}</span>}
        {sel && <CheckSquare className="absolute bottom-0.5 right-0.5 w-3 h-3 text-sky-600" />}
      </button>
    );
  };

  return (
    <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[94vh] overflow-y-auto p-4 sm:p-5 space-y-3" onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1rem)' }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center"><CalendarDays className="w-5 h-5" /></div>
          <div className="flex-1 min-w-0">
            <h2 className="font-semibold text-slate-800 truncate">{hospital.name}</h2>
            <p className="text-xs text-slate-500">{selecting ? 'Tap the days to enter together' : 'Tap a day to enter or change it'}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex items-center justify-between">
          <button onClick={() => shift(-1)} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Previous month"><ChevronLeft className="w-5 h-5" /></button>
          <p className="font-semibold text-slate-700">{label}</p>
          <button onClick={() => shift(1)} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Next month"><ChevronRight className="w-5 h-5" /></button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400">{WEEK.map((w, i) => <span key={i}>{w}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">{cells.map((d, i) => (d ? dayCell(d) : <span key={`b${i}`} />))}</div>

        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-500">
          <span><span className="inline-block w-2 h-2 rounded-sm bg-emerald-300 mr-1" />Duty</span>
          <span><span className="inline-block w-2 h-2 rounded-sm bg-violet-300 mr-1" />24 h</span>
          <span><span className="inline-block w-2 h-2 rounded-sm bg-rose-300 mr-1" />Leave</span>
          <span><span className="inline-block w-2 h-2 rounded-sm bg-amber-300 mr-1" />Not entered</span>
          <span><span className="inline-block w-2 h-2 rounded-sm bg-slate-200 mr-1" />Holiday / weekly off</span>
        </div>

        {!selecting ? (
          <button onClick={() => { setSelecting(true); setPicked([]); }} className="w-full py-2.5 rounded-xl border-2 border-dashed border-sky-300 text-sky-700 text-sm font-semibold hover:bg-sky-50">
            Select several days
          </button>
        ) : (
          <div className="sticky bottom-0 bg-white pt-2 space-y-2">
            <div className="flex gap-2">
              <button onClick={pickMissing} className="flex-1 py-2 rounded-lg bg-amber-50 text-amber-800 text-xs font-semibold">Select all not entered</button>
              <button onClick={() => setPicked([])} className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">Clear</button>
              <button onClick={() => { setSelecting(false); setPicked([]); }} className="flex-1 py-2 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">Cancel</button>
            </div>
            <button disabled={!picked.length} onClick={() => setLogDates(picked)} className="w-full py-3 rounded-xl bg-sky-600 text-white font-semibold disabled:opacity-40">
              Enter for {picked.length || 0} day{picked.length === 1 ? '' : 's'}
            </button>
          </div>
        )}
      </div>

      {logDates && (
        <div onClick={(e) => e.stopPropagation()}>
          <QuickLogModal hospitals={hospitals.filter((h) => h.id === hospital.id)} attendance={attendance} colContext={colContext} userId={userId}
            dates={logDates}
            onClose={() => setLogDates(null)}
            onSaved={() => { setLogDates(null); setPicked([]); setSelecting(false); onSaved(); }} />
        </div>
      )}
    </div>
  );
}
