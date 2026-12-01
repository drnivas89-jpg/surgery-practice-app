import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { FollowUp, FollowUpVisit, Patient, Surgery } from '@/lib/types';
import { DocLang, dischargeHtml, opNoteHtml, prescriptionHtml, DocPatient } from '@/lib/clinicalDocs';
import { safeFileName } from '@/lib/printDoc';
import { useUserSettings } from '@/lib/leaveBalance';
import { todayLocalDateStr } from '@/lib/helpers';
import DocumentModal from './DocumentModal';
import NoteTemplates from './NoteTemplates';

export type PatientDocKind =
  | { kind: 'rx'; visit?: FollowUpVisit }
  | { kind: 'discharge' }
  | { kind: 'opnote'; surgery: Surgery };

interface Props {
  doc: PatientDocKind;
  patient: Patient;
  surgeries: Surgery[];
  followUps: FollowUp[];
  onClose: () => void;
  /** After the operative note is attached to the case. */
  onSaved?: () => void;
}

const LANG_KEY = 'docLanguage';

export default function PatientDocModal({ doc, patient, surgeries, followUps, onClose, onSaved }: Props) {
  const { user } = useAuth();
  const [lang, setLang] = useState<DocLang>(() => { try { return localStorage.getItem(LANG_KEY) === 'ta' ? 'ta' : 'en'; } catch { return 'en'; } });
  const chooseLang = (l: DocLang) => { setLang(l); try { localStorage.setItem(LANG_KEY, l); } catch { /* storage unavailable */ } };

  const p: DocPatient = {
    patient_name: patient.patient_name, age: patient.age, sex: patient.sex, unique_id: patient.unique_id,
    mobile_number: patient.mobile_number, diagnosis: patient.diagnosis, hospitalName: patient.hospital?.name,
  };
  const base = safeFileName(patient.patient_name);
  const langToggle = (
    <span className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {([['en', 'English'], ['ta', 'தமிழ்']] as const).map(([v, l]) => (
        <button key={v} type="button" onClick={() => chooseLang(v)} className={`px-3 py-1 rounded-md text-xs font-semibold ${lang === v ? 'bg-white text-sky-700 shadow-sm' : 'text-slate-500'}`}>{l}</button>
      ))}
    </span>
  );

  if (doc.kind === 'rx') {
    const v = doc.visit;
    return (
      <DocumentModal
        title={`Prescription · ${patient.patient_name}`}
        fileName={`${base}-prescription-${v?.visit_date || todayLocalDateStr()}.pdf`}
        phone={patient.mobile_number}
        whatsappText={lang === 'ta' ? 'உங்கள் மருந்துச் சீட்டு இணைக்கப்பட்டுள்ளது.' : 'Your prescription is attached.'}
        controls={langToggle}
        render={(letterhead) => prescriptionHtml({
          letterhead, lang, patient: p, date: v?.visit_date || todayLocalDateStr(),
          rx: v ? v.prescription_items : patient.prescription_items,
          notes: v ? v.notes : patient.prescription,
          reviewDate: v ? null : patient.follow_up_date,
        })}
        onClose={onClose}
      />
    );
  }

  if (doc.kind === 'discharge') {
    const ops = surgeries
      .filter((s) => s.surgery_date && (!patient.admission_date || s.surgery_date >= patient.admission_date) && (!patient.discharge_date || s.surgery_date <= patient.discharge_date))
      .map((s) => ({ name: s.procedure_name, date: s.surgery_date }));
    const hpe = followUps.filter((f) => f.findings?.trim()).map((f) => `${f.type ? f.type.toUpperCase() : 'HPE'}${f.report_number ? ` ${f.report_number}` : ''}: ${f.findings}`).join('\n');
    return (
      <DocumentModal
        title={`Discharge summary · ${patient.patient_name}`}
        fileName={`${base}-discharge-summary.pdf`}
        phone={patient.mobile_number}
        whatsappText={lang === 'ta' ? 'உங்கள் டிஸ்சார்ஜ் சுருக்கம் இணைக்கப்பட்டுள்ளது.' : 'Your discharge summary is attached.'}
        controls={langToggle}
        render={(letterhead) => dischargeHtml({
          letterhead, lang, patient: p, admissionDate: patient.admission_date, dischargeDate: patient.discharge_date,
          treatmentType: patient.treatment_type, procedures: ops, hpe, rx: patient.prescription_items,
          advice: patient.discharge_advice, reviewDate: patient.follow_up_date,
        })}
        onClose={onClose}
      />
    );
  }

  return <OpNoteModal surgery={doc.surgery} patient={patient} p={p} userId={user?.id} onClose={onClose} onSaved={onSaved} />;
}

function OpNoteModal({ surgery: s, patient, p, userId, onClose, onSaved }: { surgery: Surgery; patient: Patient; p: DocPatient; userId?: string; onClose: () => void; onSaved?: () => void }) {
  const { settings, patch } = useUserSettings();
  const procKey = (s.procedure_name || '').trim().toLowerCase();
  const [findings, setFindings] = useState(s.operative_findings || '');
  const [steps, setSteps] = useState(s.procedure_notes || '');
  const [implants, setImplants] = useState(s.implants || '');
  const [indication, setIndication] = useState('');
  const [team, setTeam] = useState('');
  const [postOp, setPostOp] = useState('');
  const [postOpTouched, setPostOpTouched] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Fill the saved post-op instructions for this procedure once settings load.
  useEffect(() => {
    if (!postOpTouched) setPostOp(settings.postOpTemplates?.[procKey] || '');
  }, [settings, procKey, postOpTouched]);

  const savePostOp = async () => {
    const err = await patch({ postOpTemplates: { ...(settings.postOpTemplates || {}), [procKey]: postOp } });
    setNote(err || `Saved as the post-op instructions for “${s.procedure_name}”.`);
  };

  const field = (label: string, value: string, set: (v: string) => void, rows = 3, extra?: React.ReactNode) => (
    <label className="block w-full">
      <span className="flex items-center justify-between text-xs font-medium text-slate-600 mb-0.5">{label}{extra}</span>
      <textarea rows={rows} value={value} onChange={(e) => set(e.target.value)} className="form-input text-sm resize-y" />
    </label>
  );

  const attach = async (pdf: Blob): Promise<string | null> => {
    if (!userId) return 'Not signed in.';
    const path = `${userId}/op-notes/${s.id}.pdf`;
    const { error: upErr } = await supabase.storage.from('surgery-images').upload(path, pdf, { upsert: true, contentType: 'application/pdf' });
    if (upErr) return upErr.message;
    const { error } = await supabase.from('surgeries').update({ op_note_path: path, operative_findings: findings, procedure_notes: steps, implants }).eq('id', s.id);
    if (error) return error.message.includes('op_note_path') || error.message.includes('operative_findings') ? 'Run the 20261202 database update first.' : error.message;
    onSaved?.();
    return null;
  };

  return (
    <DocumentModal
      title={`Operative note · ${s.procedure_name}`}
      fileName={`${safeFileName(patient.patient_name)}-operative-note-${s.surgery_date || 'undated'}.pdf`}
      whatsappText={`Operative note — ${s.procedure_name}`}
      extraAction={{ label: s.op_note_path ? 'Update note on case' : 'Attach to case', run: attach }}
      controls={
        <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[34vh] overflow-y-auto pr-1">
          {field('Indication', indication, setIndication, 2)}
          {field('Team (surgeon, assistant, anaesthetist)', team, setTeam, 2)}
          {field('Findings', findings, setFindings)}
          {field('Implants / materials', implants, setImplants, 3)}
          <div className="sm:col-span-2">
            {field('Procedure details', steps, setSteps, 5,
              <NoteTemplates procedureName={s.procedure_name} notes={steps} onInsert={(c) => setSteps((x) => (x.trim() ? `${x.trimEnd()}\n\n${c}` : c))} />)}
          </div>
          <div className="sm:col-span-2">
            {field('Post-operative instructions', postOp, (v) => { setPostOpTouched(true); setPostOp(v); }, 3,
              <button type="button" onClick={savePostOp} disabled={!postOp.trim() || !procKey} className="text-xs font-semibold text-sky-600 disabled:opacity-40">Save for this procedure</button>)}
          </div>
          {note && <p className="sm:col-span-2 text-xs text-emerald-700">{note}</p>}
        </div>
      }
      render={(letterhead) => opNoteHtml({
        letterhead, patient: p, date: s.surgery_date, procedure: s.procedure_name,
        role: s.role === 'assisted_by_me' ? 'Assisted' : 'Operating surgeon',
        anaesthesia: s.anaesthesia_type, indication, findings, steps, implants, postOp, team,
      })}
      onClose={onClose}
    />
  );
}
