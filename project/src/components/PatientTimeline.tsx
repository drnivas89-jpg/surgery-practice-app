import { useEffect, useMemo, useState } from 'react';
import { Activity, BedDouble, CalendarClock, ChevronDown, FlaskConical, History, IndianRupee, Image as ImageIcon, LogOut, MessageSquare, TestTube, UserPlus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatDate, todayLocalDateStr } from '@/lib/helpers';
import { buildTimeline, TimelineKind, TimelineSources } from '@/lib/timeline';
import type { Patient } from '@/lib/types';

const ICON: Record<TimelineKind, { icon: typeof Activity; tone: string }> = {
  registered: { icon: UserPlus, tone: 'bg-sky-100 text-sky-600' },
  admitted: { icon: BedDouble, tone: 'bg-violet-100 text-violet-600' },
  surgery: { icon: Activity, tone: 'bg-rose-100 text-rose-600' },
  investigation: { icon: TestTube, tone: 'bg-teal-100 text-teal-600' },
  pathology: { icon: FlaskConical, tone: 'bg-fuchsia-100 text-fuchsia-600' },
  visit: { icon: MessageSquare, tone: 'bg-sky-100 text-sky-600' },
  discharged: { icon: LogOut, tone: 'bg-emerald-100 text-emerald-600' },
  payment: { icon: IndianRupee, tone: 'bg-emerald-100 text-emerald-600' },
  follow_up_due: { icon: CalendarClock, tone: 'bg-amber-100 text-amber-600' },
};

type Props = Omit<TimelineSources, 'today' | 'otherEpisodes'> & { patient: Patient; hideMoney?: boolean };

// The whole patient history in one scrolling list, newest first.
export default function PatientTimeline({ hideMoney, ...src }: Props) {
  const [open, setOpen] = useState(true);
  const [episodes, setEpisodes] = useState<TimelineSources['otherEpisodes']>([]);
  const { patient } = src;

  useEffect(() => {
    if (!patient.unique_id) return;
    supabase.from('patients').select('id, created_at, diagnosis, patient_type')
      .eq('unique_id', patient.unique_id).eq('hospital_id', patient.hospital_id)
      .then(({ data }) => setEpisodes(data || []));
  }, [patient.unique_id, patient.hospital_id]);

  const events = useMemo(
    () => buildTimeline({ ...src, otherEpisodes: episodes, today: todayLocalDateStr() }).filter((e) => !hideMoney || e.kind !== 'payment'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src.patient, src.surgeries, src.investigations, src.pathology, src.visits, src.payments, episodes, hideMoney],
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between" aria-expanded={open}>
        <span className="flex items-center gap-2">
          <History className="w-4 h-4 text-sky-500" />
          <span className="font-semibold text-slate-700">Timeline</span>
          <span className="text-xs text-slate-400">{events.length} event{events.length === 1 ? '' : 's'}</span>
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ol className="mt-4 relative border-l-2 border-slate-100 ml-4 space-y-4">
          {events.map((e, i) => {
            const { icon: Icon, tone } = ICON[e.kind];
            return (
              <li key={`${e.kind}-${e.date}-${i}`} className="ml-6">
                <span className={`absolute -left-[15px] w-7 h-7 rounded-full flex items-center justify-center ring-4 ring-white ${tone}`}><Icon className="w-3.5 h-3.5" /></span>
                <p className="text-[11px] font-medium text-slate-400">{formatDate(e.date)}</p>
                <p className="text-sm font-semibold text-slate-800">{e.title}</p>
                {e.detail && <p className="text-xs text-slate-500 line-clamp-2">{e.detail}</p>}
                {e.photos ? <p className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5"><ImageIcon className="w-3 h-3" /> {e.photos} image{e.photos === 1 ? '' : 's'}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
