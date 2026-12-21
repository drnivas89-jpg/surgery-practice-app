import { useEffect, useMemo, useRef, useState } from 'react';
import { usualHospital } from '@/lib/commands';
import { supabase } from '@/lib/supabase';
import { Attendance, Hospital } from '@/lib/types';
import { todayLocalDateStr } from '@/lib/helpers';
import { ColContext } from '@/lib/holidays';
import { getColSummary, redeemableOn } from '@/lib/col';
import { AttendanceChoiceState, attendanceToChoiceState, buildAttendanceFields, syncAutoPdo, validateAttendanceChoice } from '@/lib/attendance';
import AttendanceStatusPicker from './AttendanceStatusPicker';
import { X, Zap, AlertCircle } from 'lucide-react';
import ProcedureCountsInput from './ProcedureCountsInput';
import { emptyProcedureCounts, procedureCountsFromEntry, procedureCountsPayload, validateProcedureCounts, entryHasCountColumns, friendlyCountError } from '@/lib/procedureCounts';

const LAST_HOSPITAL_KEY = 'quickLogHospital';

interface Props {
  hospitals: Hospital[];
  attendance: Attendance[];
  colContext: ColContext;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
  /** Values from a spoken / typed command, shown for checking before saving. */
  preset?: QuickLogPreset;
  /** Several days at once (from the calendar): the same entry is saved for each. */
  dates?: string[];
}

export interface QuickLogPreset {
  hospitalId?: string;
  date?: string;
  op?: number; opinion?: number; opFees?: number; received?: number;
  major?: number; minor?: number; bedside?: number; endoscopy?: number; procedureFees?: number;
  attendance?: Partial<AttendanceChoiceState>;
}

const readLastHospital = () => { try { return localStorage.getItem(LAST_HOSPITAL_KEY); } catch { return null; } };

// One screen for the whole day: attendance + OP/opinion counts + fees.
// Pre-fills whatever is already recorded for that hospital+date, so saving
// again simply updates it.
export default function QuickLogModal({ hospitals, attendance, colContext, userId, onClose, onSaved, preset, dates }: Props) {
  const multi = (dates?.length || 0) > 1;
  const last = readLastHospital();
  // Spoken hospital, else the usual hospital for this weekday, else the last one used.
  const usual = usualHospital(attendance, preset?.date || todayLocalDateStr());
  const [hospitalId, setHospitalId] = useState(
    preset?.hospitalId || (usual && hospitals.some((h) => h.id === usual) ? usual : hospitals.some((h) => h.id === last) ? last! : hospitals[0]?.id || ''));
  const [date, setDate] = useState(preset?.date || dates?.[0] || todayLocalDateStr());
  const presetPending = useRef(!!preset);
  const existingAtt = attendance.find((a) => a.hospital_id === hospitalId && a.attendance_date === date) || null;
  const [attState, setAttState] = useState<AttendanceChoiceState>(attendanceToChoiceState(existingAtt));
  const [op, setOp] = useState('');
  const [opinion, setOpinion] = useState('');
  const [feesGen, setFeesGen] = useState('');
  const [feesRec, setFeesRec] = useState('');
  const [notes, setNotes] = useState('');
  const [procs, setProcs] = useState(emptyProcedureCounts());
  const [hadCounts, setHadCounts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Re-prefill whenever the hospital or date changes.
  useEffect(() => {
    if (multi) return; // several days: start blank
    setAttState(attendanceToChoiceState(attendance.find((a) => a.hospital_id === hospitalId && a.attendance_date === date) || null));
    supabase.from('monthly_entries').select('*').eq('hospital_id', hospitalId).eq('entry_date', date).maybeSingle().then(({ data }) => {
      setOp(data?.op_patients ? String(data.op_patients) : '');
      setOpinion(data?.opinion_patients ? String(data.opinion_patients) : '');
      setFeesGen(data?.fees_generated ? String(data.fees_generated) : '');
      setFeesRec(data?.fees_received ? String(data.fees_received) : '');
      setNotes(data?.notes || '');
      const saved = procedureCountsFromEntry(data);
      setHadCounts(entryHasCountColumns(data));
      if (presetPending.current && preset) {
        // Spoken values go on top of what is saved, for checking before Save.
        presetPending.current = false;
        const str = (v: number | undefined, cur: string) => (v !== undefined ? String(v) : cur);
        setOp((c) => str(preset.op, c)); setOpinion((c) => str(preset.opinion, c));
        setFeesGen((c) => str(preset.opFees, c)); setFeesRec((c) => str(preset.received, c));
        const split = { ...saved.split };
        if (preset.major !== undefined) split.procedures_major = String(preset.major);
        if (preset.minor !== undefined) split.procedures_minor = String(preset.minor);
        if (preset.bedside !== undefined) split.procedures_bedside = String(preset.bedside);
        if (preset.endoscopy !== undefined) split.procedures_endoscopy = String(preset.endoscopy);
        const total = Object.values(split).reduce((t, v) => t + (parseInt(v, 10) || 0), 0);
        setProcs({ ...saved, split, total: total ? String(total) : saved.total, fees: preset.procedureFees !== undefined ? String(preset.procedureFees) : saved.fees });
        if (preset.attendance) setAttState((a) => ({ ...a, ...preset.attendance }));
      } else {
        setProcs(saved);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- preset is applied once
  }, [hospitalId, date, attendance]);

  // "Same as yesterday": copy yesterday's attendance and numbers at this hospital as a starting point.
  const sameAsYesterday = async () => {
    const y = new Date(`${date}T00:00:00`); y.setDate(y.getDate() - 1);
    const yStr = todayLocalDateStr(y);
    setAttState(attendanceToChoiceState(attendance.find((a) => a.hospital_id === hospitalId && a.attendance_date === yStr) || null));
    const { data } = await supabase.from('monthly_entries').select('*').eq('hospital_id', hospitalId).eq('entry_date', yStr).maybeSingle();
    if (!data) { setError('Nothing logged yesterday at this hospital.'); return; }
    setError(null);
    setOp(data.op_patients ? String(data.op_patients) : ''); setOpinion(data.opinion_patients ? String(data.opinion_patients) : '');
    setFeesGen(data.fees_generated ? String(data.fees_generated) : ''); setFeesRec(data.fees_received ? String(data.fees_received) : '');
    const copied = procedureCountsFromEntry(data);
    setProcs({ ...copied, hadFees: procs.hadFees });
  };

  const colSummary = useMemo(() => getColSummary(attendance, hospitalId, { context: colContext, asOf: date }), [attendance, hospitalId, colContext, date]);
  const isGov = colContext.governmentHospitalIds.has(hospitalId);
  const holidayName = isGov ? colContext.holidayNameOn(date) : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const invalid = validateAttendanceChoice(attState, isGov) || validateProcedureCounts(procs);
    if (invalid) { setError(invalid); return; }
    if (multi) { await saveMany(); return; }
    setSaving(true);
    const fields = buildAttendanceFields(attState);
    const { error: attErr } = await supabase.from('attendance').upsert(
      { user_id: userId, hospital_id: hospitalId, attendance_date: date, ...fields, notes: existingAtt?.notes || '' },
      { onConflict: 'user_id,hospital_id,attendance_date' }
    );
    if (attErr) {
      setSaving(false);
      setError(attErr.code === '23505' ? 'That COL credit is already used by another leave.' : attErr.message);
      return;
    }
    await syncAutoPdo(userId, hospitalId, date, fields, isGov);
    const hasNumbers = [op, opinion, feesGen, feesRec, procs.total, procs.fees].some((v) => v.trim() !== '') || notes.trim() !== '';
    if (hasNumbers) {
      const { error: entryErr } = await supabase.from('monthly_entries').upsert({
        user_id: userId,
        hospital_id: hospitalId,
        entry_date: date,
        month: `${date.substring(0, 7)}-01`,
        op_patients: parseInt(op) || 0,
        opinion_patients: parseInt(opinion) || 0,
        fees_generated: parseFloat(feesGen) || 0,
        fees_received: parseFloat(feesRec) || 0,
        notes,
        ...procedureCountsPayload(procs, hadCounts),
      }, { onConflict: 'hospital_id,entry_date' });
      if (entryErr) { setSaving(false); setError(friendlyCountError(entryErr.message)); return; }
    }
    try { localStorage.setItem(LAST_HOSPITAL_KEY, hospitalId); } catch { /* storage unavailable */ }
    setSaving(false);
    onSaved();
  };

  // Several days: same attendance for each; only the numbers filled in are written (blanks keep what is there).
  const saveMany = async () => {
    if (attState.choice === 'leave' && attState.leaveType === 'col') { setError('COL leave uses one earned credit per day — enter COL leave one day at a time.'); return; }
    setSaving(true);
    const fields = buildAttendanceFields(attState);
    const numbers: Record<string, number> = {};
    if (attState.choice === 'duty') {
      if (op.trim()) numbers.op_patients = parseInt(op) || 0;
      if (opinion.trim()) numbers.opinion_patients = parseInt(opinion) || 0;
      if (feesGen.trim()) numbers.fees_generated = parseFloat(feesGen) || 0;
      if (feesRec.trim()) numbers.fees_received = parseFloat(feesRec) || 0;
    }
    const counts = attState.choice === 'duty' ? procedureCountsPayload(procs, false) : {};
    for (const d of dates!) {
      const prev = attendance.find((a) => a.hospital_id === hospitalId && a.attendance_date === d);
      const { error: attErr } = await supabase.from('attendance').upsert(
        { user_id: userId, hospital_id: hospitalId, attendance_date: d, ...fields, notes: prev?.notes || '' },
        { onConflict: 'user_id,hospital_id,attendance_date' });
      if (attErr) { setSaving(false); setError(`${d}: ${attErr.message}`); return; }
      await syncAutoPdo(userId, hospitalId, d, fields, isGov);
      if (Object.keys(numbers).length || Object.keys(counts).length) {
        const { error: entryErr } = await supabase.from('monthly_entries').upsert(
          { user_id: userId, hospital_id: hospitalId, entry_date: d, month: `${d.substring(0, 7)}-01`, ...numbers, ...counts },
          { onConflict: 'hospital_id,entry_date' });
        if (entryErr) { setSaving(false); setError(`${d}: ${friendlyCountError(entryErr.message)}`); return; }
      }
    }
    try { localStorage.setItem(LAST_HOSPITAL_KEY, hospitalId); } catch { /* storage unavailable */ }
    setSaving(false);
    onSaved();
  };

  const num = (id: string, label: string, value: string, set: (v: string) => void, step = '1') => (
    <div>
      <label htmlFor={id} className="form-label text-xs">{label}</label>
      <input id={id} type="number" inputMode="decimal" min="0" step={step} value={value} onChange={(e) => set(e.target.value)} className="form-input" placeholder="0" />
    </div>
  );

  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <form onSubmit={save} className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[94vh] overflow-y-auto p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center"><Zap className="w-5 h-5" /></div>
          <div className="flex-1">
            <h2 className="font-semibold text-slate-800">Log the day</h2>
            <p className="text-xs text-slate-500">Attendance, patients and fees in one go</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="grid grid-cols-[1fr_auto] gap-2">
          <select aria-label="Hospital" value={hospitalId} onChange={(e) => setHospitalId(e.target.value)} className="form-input">
            {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
          </select>
          {multi ? <span className="form-input w-40 text-sm text-slate-600 flex items-center">{dates!.length} days</span> : <input aria-label="Date" type="date" value={date} max={attState.choice === 'leave' ? undefined : todayLocalDateStr()} onChange={(e) => setDate(e.target.value || todayLocalDateStr())} className="form-input w-40" />}
        </div>
        {multi && (
          <p className="text-xs text-sky-800 bg-sky-50 rounded-lg px-3 py-2">
            Saving for: {dates!.map((d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })).join(', ')}.
            Numbers you fill are saved for each day; blanks keep what is already there.
          </p>
        )}
        {multi ? null : existingAtt ? <p className="text-xs text-sky-700 bg-sky-50 rounded-lg px-3 py-2">Already logged for this day — saving updates it.</p>
          : <button type="button" onClick={sameAsYesterday} className="text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 rounded-lg px-3 py-2">↺ Same as yesterday</button>}
        {preset && <p className="text-xs text-violet-700 bg-violet-50 rounded-lg px-3 py-2">Filled from what you said — check, then Save.</p>}

        <AttendanceStatusPicker value={attState} onChange={setAttState} colAvailableDates={redeemableOn(colSummary, date)} holidayName={holidayName} isGovernment={isGov} size="compact" />

        {attState.choice === 'duty' && (
          <div className="grid grid-cols-2 gap-3">
            {num('ql-op', 'OP patients', op, setOp)}
            {num('ql-opinion', 'Opinions', opinion, setOpinion)}
            {num('ql-fees-gen', 'OP fees billed (₹)', feesGen, setFeesGen, '0.01')}
            {num('ql-fees-rec', 'Fees received (₹)', feesRec, setFeesRec, '0.01')}
          </div>
        )}
        {attState.choice === 'duty' && <ProcedureCountsInput idPrefix="ql" value={procs} onChange={setProcs} hospitalId={hospitalId} date={date} />}

        {error && <p className="text-sm text-red-600 flex items-center gap-1.5"><AlertCircle className="w-4 h-4" /> {error}</p>}
        <button type="submit" disabled={saving || !hospitalId} className="w-full py-3 rounded-xl bg-sky-600 text-white font-semibold hover:bg-sky-700 transition disabled:opacity-50">
          {saving ? 'Saving…' : 'Save day'}
        </button>
      </form>
    </div>
  );
}
