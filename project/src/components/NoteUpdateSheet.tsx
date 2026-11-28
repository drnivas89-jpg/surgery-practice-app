import { useState } from 'react';
import { AlertTriangle, FileText, Loader2, Sparkles, X } from 'lucide-react';
import { CaseSurgery, updateCaseFields } from '@/lib/casePhotos';
import { ParsedNote, Proposal } from '@/lib/opNote';

type Key = Proposal['key'];
const FIELDS: { key: Key; label: string; multiline?: boolean; date?: boolean }[] = [
  { key: 'procedure_name', label: 'Procedure' },
  { key: 'surgery_date', label: 'Date of surgery', date: true },
  { key: 'diagnosis', label: 'Diagnosis' },
  { key: 'anaesthesia_type', label: 'Anaesthesia' },
  { key: 'implants', label: 'Implants' },
  { key: 'procedure_notes', label: 'Findings & procedure notes', multiline: true },
];

interface Props {
  surgery: CaseSurgery;
  note: ParsedNote;
  /** Values the note would set but that were NOT filled automatically (the case already had something). */
  suggestions: Proposal[];
  /** Fields filled automatically from the note in this review. */
  autoFilled: Key[];
  patientCheck: 'match' | 'mismatch' | 'unknown';
  onClose: () => void;
  onSaved: () => void;
}

const currentOf = (s: CaseSurgery, k: Key) =>
  k === 'diagnosis' ? s.patient?.diagnosis || '' : k === 'surgery_date' ? (s.surgery_date || '').substring(0, 10) : ((s as unknown as Record<string, string>)[k] || '');

// Case details after reading the operative note: filled fields are marked,
// every field can be corrected, and differing note values can be used with one tap.
export default function NoteUpdateSheet({ surgery, note, suggestions, autoFilled, patientCheck, onClose, onSaved }: Props) {
  const [values, setValues] = useState<Record<Key, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, currentOf(surgery, f.key)])) as Record<Key, string>);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = FIELDS.filter((f) => values[f.key].trim() !== currentOf(surgery, f.key).trim());

  const save = async () => {
    setBusy(true);
    setError(null);
    const err = await updateCaseFields(surgery, Object.fromEntries(changed.map((f) => [f.key, values[f.key].trim()])));
    setBusy(false);
    if (err) { setError(err); return; }
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center sm:p-4" onClick={() => !busy && onClose()}>
      <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl p-5 max-h-[92vh] overflow-y-auto space-y-4 text-slate-800" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold inline-flex items-center gap-2"><FileText className="w-5 h-5 text-sky-600" /> Case details from operative note</h2>
            <p className="text-xs text-slate-500 mt-1">Read on this phone. Correct anything misread — handwriting is often read wrongly — then save.</p>
          </div>
          <button onClick={onClose} disabled={busy} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        {patientCheck !== 'match' && (
          <div className={`rounded-xl px-3 py-2 text-sm inline-flex items-start gap-2 ${patientCheck === 'mismatch' ? 'bg-rose-50 border border-rose-200 text-rose-800' : 'bg-amber-50 text-amber-800'}`}>
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            {patientCheck === 'mismatch'
              ? <span>The note seems to be for <strong>{note.patientName}</strong>, but this case is <strong>{surgery.patient?.patient_name}</strong>. Nothing was filled in automatically.</span>
              : <span>No patient name could be read on the note — check it belongs to <strong>{surgery.patient?.patient_name}</strong>.</span>}
          </div>
        )}

        <div className="space-y-3">
          {FIELDS.map((f) => {
            const sug = suggestions.find((s) => s.key === f.key);
            const auto = autoFilled.includes(f.key);
            return (
              <div key={f.key}>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  {f.label}
                  {auto && <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5"><Sparkles className="w-3 h-3" /> filled from note</span>}
                </label>
                {f.multiline ? (
                  <textarea rows={5} value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="form-input mt-1 text-sm resize-y" />
                ) : (
                  <input type={f.date ? 'date' : 'text'} value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="form-input mt-1 py-2 text-sm" />
                )}
                {sug && sug.proposed !== values[f.key] && (
                  <p className="text-xs text-sky-800 bg-sky-50 rounded-lg px-2.5 py-1.5 mt-1 flex items-start gap-2">
                    <span className="flex-1 line-clamp-3"><span className="font-semibold">Note says:</span> {sug.proposed}</span>
                    <button type="button" onClick={() => setValues({ ...values, [f.key]: sug.proposed })} className="font-semibold text-sky-700 whitespace-nowrap">Use this</button>
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex gap-2">
          <button onClick={save} disabled={busy || changed.length === 0} className="btn-primary flex-1 justify-center">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'No changes'}
          </button>
          <button onClick={onClose} disabled={busy} className="btn-secondary">Close</button>
        </div>
        <p className="text-[11px] text-slate-400">The note's text itself is never stored — only these case details.</p>
      </div>
    </div>
  );
}
