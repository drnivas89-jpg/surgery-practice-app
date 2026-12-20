import { useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Attendance, MonthlyEntry } from '@/lib/types';
import { formatDate } from '@/lib/helpers';
import { getColSummary, redeemableOn } from '@/lib/col';
import { ColContext } from '@/lib/holidays';
import { AttendanceChoiceState, attendanceToChoiceState, validateAttendanceChoice, buildAttendanceFields, syncAutoPdo } from '@/lib/attendance';
import AttendanceStatusPicker from './AttendanceStatusPicker';
import ProcedureCountsInput from './ProcedureCountsInput';
import { procedureCountsFromEntry, procedureCountsPayload, validateProcedureCounts, entryHasCountColumns, friendlyCountError } from '@/lib/procedureCounts';
import { X } from 'lucide-react';

interface Props {
  hospitalId: string;
  hospitalName: string;
  date: string;
  existingEntry: MonthlyEntry | null;
  existingAttendance: Attendance | null;
  attendance: Attendance[];
  colContext: ColContext;
  userId: string;
  onClose: () => void;
  onSaved: () => void;
}

// Shared quick-edit modal for a single hospital+date row — used by the
// Hospitals page and Reports page date-wise drill-down tables (and
// previously the Dashboard's, before that view was simplified). Upserts
// both monthly_entries and attendance for the date in one save.
export default function EditDayModal({ hospitalId, hospitalName, date, existingEntry, existingAttendance, attendance, colContext, userId, onClose, onSaved }: Props) {
  const [op, setOp] = useState(existingEntry?.op_patients?.toString() || '');
  const [opinion, setOpinion] = useState(existingEntry?.opinion_patients?.toString() || '');
  const [feesGen, setFeesGen] = useState(existingEntry?.fees_generated?.toString() || '');
  const [feesRec, setFeesRec] = useState(existingEntry?.fees_received?.toString() || '');
  const [procs, setProcs] = useState(() => procedureCountsFromEntry(existingEntry));
  const [recordAttendance, setRecordAttendance] = useState(!!existingAttendance);
  const [attState, setAttState] = useState<AttendanceChoiceState>(attendanceToChoiceState(existingAttendance));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const colSummary = useMemo(() => getColSummary(attendance, hospitalId, { context: colContext, asOf: date }), [attendance, hospitalId, colContext, date]);
  const isGov = colContext.governmentHospitalIds.has(hospitalId);
  const holidayName = isGov ? colContext.holidayNameOn(date) : null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const procErr = validateProcedureCounts(procs);
    if (procErr) { setError(procErr); return; }
    setSaving(true);

    const entryPayload = {
      user_id: userId,
      hospital_id: hospitalId,
      entry_date: date,
      month: date.substring(0, 7) + '-01',
      op_patients: parseInt(op) || 0,
      opinion_patients: parseInt(opinion) || 0,
      fees_generated: parseFloat(feesGen) || 0,
      fees_received: parseFloat(feesRec) || 0,
      notes: existingEntry?.notes || '',
      ...procedureCountsPayload(procs, entryHasCountColumns(existingEntry)),
    };
    const { error: entryError } = await supabase.from('monthly_entries').upsert(entryPayload, { onConflict: 'hospital_id,entry_date' });
    if (entryError) { setError(friendlyCountError(entryError.message)); setSaving(false); return; }

    if (recordAttendance) {
      const validationError = validateAttendanceChoice(attState, isGov);
      if (validationError) { setError(validationError); setSaving(false); return; }
      const fields = buildAttendanceFields(attState);
      const attPayload = {
        user_id: userId,
        hospital_id: hospitalId,
        attendance_date: date,
        ...fields,
        notes: existingAttendance?.notes || '',
      };
      const { error: attError } = await supabase.from('attendance').upsert(attPayload, { onConflict: 'user_id,hospital_id,attendance_date' });
      if (attError) { setError(attError.message); setSaving(false); return; }
      await syncAutoPdo(userId, hospitalId, date, fields, isGov);
    } else if (existingAttendance) {
      await supabase.from('attendance').delete().eq('id', existingAttendance.id);
      await syncAutoPdo(userId, hospitalId, date, { status: 'leave', duty_type: null }, isGov);
    }

    setSaving(false);
    onSaved();
  };

  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl p-6 w-full sm:max-w-md shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-800">Edit {formatDate(date)}</h2>
            <p className="text-xs text-slate-400">{hospitalName}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">OP Patients</label>
              <input type="number" value={op} onChange={(e) => setOp(e.target.value)} className="form-input" placeholder="0" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Opinion Entries</label>
              <input type="number" value={opinion} onChange={(e) => setOpinion(e.target.value)} className="form-input" placeholder="0" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">OP Fees Generated</label>
              <input type="number" step="0.01" value={feesGen} onChange={(e) => setFeesGen(e.target.value)} className="form-input" placeholder="0" />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Fees Received</label>
              <input type="number" step="0.01" value={feesRec} onChange={(e) => setFeesRec(e.target.value)} className="form-input" placeholder="0" />
            </div>
          </div>
          <ProcedureCountsInput idPrefix="edit-day" value={procs} onChange={setProcs} hospitalId={hospitalId} date={date} />
          <p className="text-xs text-slate-400">IP count isn't editable here — it's derived from individually tracked IP patient records (see Patient Details).</p>

          <div className="pt-3 border-t border-slate-100">
            <label className="flex items-center gap-2 cursor-pointer mb-2">
              <input type="checkbox" checked={recordAttendance} onChange={(e) => setRecordAttendance(e.target.checked)} className="w-4 h-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500" />
              <span className="text-sm font-medium text-slate-600">Record attendance for this date</span>
            </label>
            {recordAttendance && (
              <AttendanceStatusPicker value={attState} onChange={setAttState} colAvailableDates={redeemableOn(colSummary, date)} holidayName={holidayName} isGovernment={isGov} size="compact" />
            )}
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="submit" disabled={saving} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition disabled:opacity-60">
            {saving ? 'Saving...' : 'Save'}
          </button>
        </form>
      </div>
    </div>
  );
}
