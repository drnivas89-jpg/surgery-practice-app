import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, MessageSquareText, Send, Sparkles, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Attendance, Hospital } from '@/lib/types';
import { formatCurrency, todayLocalDateStr } from '@/lib/helpers';
import { Command, DailyCommand, matchHospital, parseCommand, PatientCommand, VisitCommand } from '@/lib/commands';
import { checkIn, checkOut, currentPosition, hospitalAt, openVisit, timeFromMinutes } from '@/lib/visits';
import { VISITS_EVENT } from '@/lib/geofenceSync';
import { aiReady, AI_EVENT, askJson, loadAi } from '@/lib/ai';
import { interpretWithAi, readSlipText, readSlipWithAi } from '@/lib/interpret';
import { Answer, answerQuery, DataQuery, queryPrompt } from '@/lib/askData';
import { ColContext, fetchColContext, EMPTY_COL_CONTEXT } from '@/lib/holidays';
import { NAV_EVENT, NEW_PATIENT_PRESET_KEY, putNavPayload } from '@/lib/navigation';
import { ClinicalPhotos, isNativeApp } from '@/lib/native';
import { drawRotated, loadBitmap } from '@/lib/photoRender';
import VoiceButton from './VoiceButton';
import QuickLogModal, { QuickLogPreset } from './QuickLogModal';
import AiSettingsModal from './AiSettingsModal';
import type { View } from './Layout';

const EXAMPLES = [
  '12 OP, 2 major, 1 endoscopy, fees 5000',
  '24 hour duty at GH',
  'Casual leave tomorrow',
  'Check in at GH',
  'Check out at 5 pm',
  'OP Ramesh 45 male right inguinal hernia fees 300 review in 2 weeks',
  'Open Ramesh',
  'How many hernias did I do this year?',
];

interface Props { userId: string; onClose: () => void; onNavigate: (v: View) => void; onSearch: (q: string) => void }

// "Speak or type" assistant: one box for the day's log, leave, a new patient,
// finding a patient, or a question about your own numbers.
export default function AssistantSheet({ userId, onClose, onNavigate, onSearch }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [ai, setAi] = useState(() => loadAi(userId));
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [colContext, setColContext] = useState<ColContext>(EMPTY_COL_CONTEXT);
  const [quickLog, setQuickLog] = useState<QuickLogPreset | null>(null);
  const scanInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sync = () => setAi(loadAi(userId));
    window.addEventListener(AI_EVENT, sync);
    (async () => {
      const since = new Date(); since.setDate(since.getDate() - 70);
      const [{ data: h }, { data: att }] = await Promise.all([
        supabase.from('hospitals').select('*').order('name'),
        supabase.from('attendance').select('*').gte('attendance_date', todayLocalDateStr(since)),
      ]);
      setHospitals(h || []);
      setAttendance(att || []);
      fetchColContext(h || []).then(setColContext).catch(() => {});
    })();
    return () => window.removeEventListener(AI_EVENT, sync);
  }, [userId]);

  const dateFor = (offset: number) => { const d = new Date(); d.setDate(d.getDate() + offset); return todayLocalDateStr(d); };

  const openDaily = (c: DailyCommand) => {
    const attendancePreset: QuickLogPreset['attendance'] = c.leave
      ? { choice: 'leave', leaveType: c.leave }
      : c.duty24 || c.extraDuty ? { choice: 'duty', ...(c.duty24 ? { dutyBase: 'duty24' as const } : {}), ...(c.extraDuty ? { dutyExtra: 'extra' as const } : {}) }
      : undefined;
    setQuickLog({
      hospitalId: matchHospital(c.hospitalHint, hospitals)?.id, date: dateFor(c.dayOffset),
      op: c.op, opinion: c.opinion, opFees: c.opFees, received: c.received,
      major: c.major, minor: c.minor, bedside: c.bedside, endoscopy: c.endoscopy, procedureFees: c.procedureFees,
      attendance: attendancePreset,
    });
  };

  const openPatient = (c: PatientCommand) => {
    putNavPayload(NEW_PATIENT_PRESET_KEY, {
      hospitalId: matchHospital(c.hospitalHint, hospitals)?.id, name: c.name, age: c.age, sex: c.sex, mobile: c.mobile,
      diagnosis: c.diagnosis, patientType: c.patientType, fees: c.fees, followUpDays: c.followUpDays,
    });
    onNavigate('hospitals');
    window.dispatchEvent(new Event(NAV_EVENT));
    onClose();
  };

  const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

  // "Check in at GH" / "reached GH at 9 am" / "check out"
  const doVisit = async (c: VisitCommand) => {
    const at = c.minutes != null ? timeFromMinutes(c.minutes) : undefined;
    const open = await openVisit();
    const nameOf = (id: string) => hospitals.find((h) => h.id === id)?.name || 'hospital';
    if (c.action === 'out') {
      if (!open) { setError('You are not checked in anywhere.'); return; }
      const err = await checkOut(open, at);
      if (err) { setError(err); return; }
      setDone(`Checked out of ${nameOf(open.hospital_id)} at ${clock(at && at > open.entered_at ? at : new Date().toISOString())}.`);
      window.dispatchEvent(new Event(VISITS_EVENT));
      return;
    }
    const named = matchHospital(c.hospitalHint, hospitals);
    let hospital = named; let verified = false;
    if (!at) {
      setBusy('Finding you…');
      try {
        const where = hospitalAt(await currentPosition(), hospitals);
        if (where?.inside && (!named || named.id === where.hospital.id)) { hospital = where.hospital; verified = true; }
      } catch { /* no location: use the hospital that was said */ }
    }
    if (!hospital) { setError(c.hospitalHint ? `No hospital matches "${c.hospitalHint}".` : 'Which hospital? Say for example "check in at GH".'); return; }
    if (open && open.hospital_id === hospital.id) { setDone(`Already checked in at ${hospital.name} since ${clock(open.entered_at)}.`); return; }
    const when = at || new Date().toISOString();
    if (open) await checkOut(open, when);
    const err = await checkIn(userId, hospital.id, verified, at);
    if (err) { setError(err); return; }
    setDone(`Checked in at ${hospital.name} · ${clock(when)}${verified ? '' : ' (location not checked)'} — duty marked for the day.`);
    window.dispatchEvent(new Event(VISITS_EVENT));
    window.dispatchEvent(new Event(NAV_EVENT));
  };

  const ask = async (question: string) => {
    if (!aiReady(ai)) { setError('Questions about your numbers need AI — tap “AI settings” to add your Gemini or Claude key.'); return; }
    setBusy('Working it out…');
    const q = await askJson<DataQuery>(ai, queryPrompt(todayLocalDateStr(), hospitals.map((h) => h.name)), question);
    const [p, s, pay, me, rt, att, ex] = await Promise.all([
      supabase.from('patients').select('*'), supabase.from('surgeries').select('*'), supabase.from('payments').select('*'),
      supabase.from('monthly_entries').select('*'), supabase.from('revenue_transactions').select('*'), supabase.from('attendance').select('*'),
      supabase.from('expenses').select('*'),
    ]);
    setAnswer(answerQuery({ ...q, title: q.title || question }, {
      hospitals, patients: p.data || [], surgeries: s.data || [], payments: pay.data || [], monthlyEntries: me.data || [],
      revenueTransactions: rt.data || [], attendance: att.data || [], expenses: ex.data || [], today: todayLocalDateStr(), colContext,
    }));
  };

  const act = async (c: Command, original: string) => {
    if (c.kind === 'daily') return openDaily(c);
    if (c.kind === 'patient') return openPatient(c);
    if (c.kind === 'visit') return doVisit(c);
    if (c.kind === 'search') { onSearch(c.query); onClose(); return; }
    if (c.kind === 'question') return ask(c.text || original);
    setError('Not understood. Try one of the examples below' + (aiReady(ai) ? '.' : ', or turn on AI for free-form and Tamil sentences.'));
  };

  const run = async (input = text) => {
    const t = input.trim();
    if (!t) return;
    setError(null); setAnswer(null); setDone(null);
    try {
      let c = parseCommand(t);
      if (c.kind === 'unknown' && aiReady(ai)) { setBusy('Reading…'); c = await interpretWithAi(ai, t); }
      await act(c, t);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const scan = async (file: File | undefined) => {
    if (scanInput.current) scanInput.current.value = '';
    if (!file) return;
    setError(null); setAnswer(null);
    try {
      setBusy('Reading the slip…');
      const url = URL.createObjectURL(file);
      const bmp = await loadBitmap(url);
      const canvas = drawRotated(bmp, 0, 1600);
      bmp.close(); URL.revokeObjectURL(url);
      const base64 = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
      let result: PatientCommand;
      if (isNativeApp()) {
        const found = await ClinicalPhotos.analyzeImage({ data: base64 });
        const slipText = found.lines.map((l) => l.text).join('\n');
        result = aiReady(ai) ? await readSlipWithAi(ai, { text: slipText }) : readSlipText(slipText);
      } else if (aiReady(ai)) {
        result = await readSlipWithAi(ai, { image: { mime: 'image/jpeg', base64 } });
      } else {
        setError('On a computer, scanning needs AI (AI settings). In the Android app it works without AI.');
        return;
      }
      if (!result.name && !result.age && !result.diagnosis) { setError('Could not read patient details from that photo. Try a clearer, straight photo.'); return; }
      openPatient(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const fmt = (v: number) => (answer?.unit === 'inr' ? formatCurrency(v) : v.toLocaleString('en-IN'));

  return (
    <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl p-5 w-full sm:max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.25rem)' }}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-violet-500 text-white flex items-center justify-center"><MessageSquareText className="w-5 h-5" /></div>
          <div className="flex-1">
            <h2 className="font-semibold text-slate-800">Speak or type</h2>
            <p className="text-xs text-slate-500">Log the day, add a patient, find a patient, or ask about your numbers</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); run(); }} className="space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} autoFocus
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); run(); } }}
            className="form-input resize-none text-base" placeholder="e.g. 12 OP, 2 major, fees 5000 — or tap the mic on your keyboard" aria-label="Command" />
          <div className="flex flex-wrap items-center gap-2">
            <VoiceButton onText={(t) => { setText(t); run(t); }} />
            <button type="button" onClick={() => scanInput.current?.click()} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200">
              <Camera className="w-3.5 h-3.5" /> Scan slip
            </button>
            <input ref={scanInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => scan(e.target.files?.[0])} />
            <button type="submit" disabled={!!busy || !text.trim()} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold bg-sky-600 text-white disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {busy || 'Go'}
            </button>
          </div>
        </form>

        {error && <p className="text-sm text-rose-600 bg-rose-50 rounded-lg p-3">{error}</p>}
        {done && <p className="text-sm text-emerald-800 bg-emerald-50 rounded-lg p-3">{done}</p>}

        {answer && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
            <p className="text-xs font-semibold text-sky-800 uppercase tracking-wide">{answer.title}</p>
            <p className="text-3xl font-bold text-slate-900 tabular-nums mt-1">{fmt(answer.total)}</p>
            {answer.rows.length > 0 && (
              <ul className="mt-3 space-y-1">
                {answer.rows.slice(0, 12).map((r) => (
                  <li key={r.label} className="flex justify-between text-sm"><span className="text-slate-600 truncate pr-3">{r.label}</span><span className="font-semibold tabular-nums">{fmt(r.value)}</span></li>
                ))}
              </ul>
            )}
            {answer.note && <p className="text-[11px] text-slate-500 mt-2">{answer.note}</p>}
          </div>
        )}

        {!answer && (
          <div>
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide mb-2">Try</p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" onClick={() => setText(ex)} className="text-xs text-left rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 px-3 py-1.5">{ex}</button>
              ))}
            </div>
          </div>
        )}

        <button type="button" onClick={() => setShowAiSettings(true)} className="w-full flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50">
          <span className="flex items-center gap-2 text-slate-700"><Sparkles className="w-4 h-4 text-violet-500" /> AI settings</span>
          <span className={`text-xs font-semibold ${aiReady(ai) ? 'text-emerald-600' : 'text-slate-400'}`}>{aiReady(ai) ? (ai.provider === 'gemini' ? 'Gemini on' : 'Claude on') : 'Off — fixed commands only'}</span>
        </button>
      </div>

      {quickLog && hospitals.length > 0 && (
        <div onClick={(e) => e.stopPropagation()}>
          <QuickLogModal hospitals={hospitals} attendance={attendance} colContext={colContext} userId={userId} preset={quickLog}
            onClose={() => setQuickLog(null)} onSaved={() => { setQuickLog(null); onClose(); window.dispatchEvent(new Event(NAV_EVENT)); }} />
        </div>
      )}
      {showAiSettings && <div onClick={(e) => e.stopPropagation()}><AiSettingsModal userId={userId} onClose={() => setShowAiSettings(false)} /></div>}
    </div>
  );
}
