import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import PatientTimeline from './PatientTimeline';
import { moveToBin, binParts } from '@/lib/recycleBin';
import { addPhotos, signedUrls } from '@/lib/casePhotos';
import { stageLabel } from '@/lib/casePhotoModel';
import TopicTagInput from './TopicTagInput';
import PatientDocModal, { PatientDocKind } from './PatientDocModal';
import { useAuth } from '@/lib/auth';
import { Patient, Surgery, FollowUp, FollowUpVisit, Payment, SurgeryType, Investigation, Vitals, ProcedureCategory } from '@/lib/types';
import { formatDate, formatCurrency, uploadImage, getImageUrl, ensurePresentAttendance, todayLocalDateStr, isSurgicalCase } from '@/lib/helpers';
import PrescriptionTable, { DEFAULT_PRESCRIPTION } from './PrescriptionTable';
import PresentDutyPrompt from './PresentDutyPrompt';
import ImageGallery, { GalleryImage } from './ImageGallery';
import VoiceButton from './VoiceButton';
import NoteTemplates from './NoteTemplates';
import { CLAVIEN_DINDO, clavienLabel, isMajorComplication } from '@/lib/complications';
import {
  ArrowLeft, Pencil, Activity, UserRound, FlaskConical, IndianRupee, Plus, X,
  Trash2, Settings, TestTube, HeartPulse, ClipboardCheck, MessageSquare, Paperclip, Wrench, Presentation, Printer, FileText,
} from 'lucide-react';

const PRESENTER_KEY = 'slidesPresenter';
const PROCEDURE_CATEGORIES: ProcedureCategory[] = ['Major', 'Minor', 'Bedside', 'Endoscopy', 'Others'];
// Major surgeries are reserved for IP patients — OP/Opinion consults can
// only log day-care/minor interventions (Minor, Bedside, Endoscopy, Others).
const DAY_CARE_CATEGORIES: ProcedureCategory[] = ['Minor', 'Bedside', 'Endoscopy', 'Others'];

interface PatientDetailProps {
  patientId: string;
  onBack: () => void;
  onEdit: (p: Patient) => void;
  onNewVisit?: (p: Patient) => void;
}

const TABS = [
  { id: 'basic', label: 'Basic Details', icon: UserRound },
  { id: 'investigations', label: 'Investigations', icon: TestTube },
  { id: 'surgery', label: 'Surgery / Procedure', icon: Activity },
  { id: 'discharge', label: 'Discharge Summary', icon: ClipboardCheck },
  { id: 'followups', label: 'Follow-ups', icon: FlaskConical },
  { id: 'payments', label: 'Payments', icon: IndianRupee },
] as const;
type TabId = typeof TABS[number]['id'];

const PATIENT_NUMBER_LABEL: Record<string, string> = {
  op: 'OP No.',
  ip: 'IP No.',
  opinion: 'Opinion No.',
};

export default function PatientDetail({ patientId, onBack, onEdit, onNewVisit }: PatientDetailProps) {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<TabId>('basic');
  const [patient, setPatient] = useState<Patient | null>(null);
  const [surgeries, setSurgeries] = useState<Surgery[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [followUpVisits, setFollowUpVisits] = useState<FollowUpVisit[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [vitals, setVitals] = useState<Vitals[]>([]);
  const [loading, setLoading] = useState(true);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [surgeryTypes, setSurgeryTypes] = useState<SurgeryType[]>([]);
  const [showTypeManager, setShowTypeManager] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [newAttendanceId, setNewAttendanceId] = useState<string | null>(null);
  const [gallery, setGallery] = useState<{ images: GalleryImage[]; start: number } | null>(null);
  // Approved Case Photos for each surgery (+ how many still wait for review).
  const [casePhotos, setCasePhotos] = useState<Record<string, { approved: { url: string; caption: string }[]; pending: number }>>({});

  // Surgery form
  const [showSurgeryForm, setShowSurgeryForm] = useState(false);
  const [editingSurgeryId, setEditingSurgeryId] = useState<string | null>(null);
  const [procName, setProcName] = useState('');
  const [surgeryType, setSurgeryType] = useState('');
  const [procedureCategory, setProcedureCategory] = useState<ProcedureCategory | ''>('');
  const [implants, setImplants] = useState('');
  // Optional implant details for recalls (20261221 migration).
  const [implantBrand, setImplantBrand] = useState('');
  const [implantSize, setImplantSize] = useState('');
  const [implantBatch, setImplantBatch] = useState('');
  const [hadImplantDetails, setHadImplantDetails] = useState(false);
  const [surgeryRole, setSurgeryRole] = useState<'done_by_me' | 'assisted_by_me'>('done_by_me');
  const [anaesthesia, setAnaesthesia] = useState('');
  const [procNotes, setProcNotes] = useState('');
  const [outcome, setOutcome] = useState('');
  const [clavien, setClavien] = useState('');
  // Whether the loaded row already has the clavien_dindo column (migration
  // applied); lets us avoid sending an unknown column to an older database.
  const [hasClavienCol, setHasClavienCol] = useState(false);
  // Outcome audit, exam topics and operative findings (20261202 migration).
  const [hasOutcomeCols, setHasOutcomeCols] = useState(false);
  const [woundInfection, setWoundInfection] = useState<'' | 'yes' | 'no'>('');
  const [readmission, setReadmission] = useState<'' | 'yes' | 'no'>('');
  const [stayDays, setStayDays] = useState('');
  const [topics, setTopics] = useState<string[]>([]);
  const [opFindings, setOpFindings] = useState('');
  const [doc, setDoc] = useState<PatientDocKind | null>(null);
  const [surgeryDate, setSurgeryDate] = useState('');
  const [surgeryImages, setSurgeryImages] = useState<File[]>([]);
  const [existingSurgeryImages, setExistingSurgeryImages] = useState<string[]>([]);
  const [consentImages, setConsentImages] = useState<File[]>([]);
  const [existingConsentImages, setExistingConsentImages] = useState<string[]>([]);

  // Follow-up visit form (notes + prescription, dated visit history)
  const [showVisitForm, setShowVisitForm] = useState(false);
  const [editingVisitId, setEditingVisitId] = useState<string | null>(null);
  const [visitDate, setVisitDate] = useState(new Date().toISOString().split('T')[0]);
  const [visitNotes, setVisitNotes] = useState('');
  const [visitPrescription, setVisitPrescription] = useState(DEFAULT_PRESCRIPTION);

  // Follow-up (pathology: FNAC/biopsy) form
  const [showFollowUpForm, setShowFollowUpForm] = useState(false);
  const [editingFollowUpId, setEditingFollowUpId] = useState<string | null>(null);
  const [fuType, setFuType] = useState<'fnac' | 'biopsy'>('fnac');
  const [reportNum, setReportNum] = useState('');
  const [lab, setLab] = useState('');
  const [fuYear, setFuYear] = useState('');
  const [findings, setFindings] = useState('');
  const [reportImages, setReportImages] = useState<File[]>([]);
  const [existingReportImages, setExistingReportImages] = useState<string[]>([]);

  // Payment form
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);
  const [payNotes, setPayNotes] = useState('');

  // Investigation form
  const [showInvestigationForm, setShowInvestigationForm] = useState(false);
  const [editingInvestigationId, setEditingInvestigationId] = useState<string | null>(null);
  const [invName, setInvName] = useState('');
  const [invDate, setInvDate] = useState('');
  const [invValue, setInvValue] = useState('');
  const [invNotes, setInvNotes] = useState('');
  const [invAttachments, setInvAttachments] = useState<File[]>([]);
  const [existingInvAttachments, setExistingInvAttachments] = useState<string[]>([]);

  // Vitals form
  const [showVitalsForm, setShowVitalsForm] = useState(false);
  const [editingVitalsId, setEditingVitalsId] = useState<string | null>(null);
  const [vDate, setVDate] = useState(new Date().toISOString().split('T')[0]);
  const [vBpSys, setVBpSys] = useState('');
  const [vBpDia, setVBpDia] = useState('');
  const [vPulse, setVPulse] = useState('');
  const [vTemp, setVTemp] = useState('');
  const [vSpo2, setVSpo2] = useState('');
  const [vRR, setVRR] = useState('');
  const [vNotes, setVNotes] = useState('');

  const load = useCallback(async () => {
    const [{ data: p }, { data: s }, { data: f }, { data: fv }, { data: pay }, { data: st }, { data: inv }, { data: vit }] = await Promise.all([
      supabase.from('patients').select('*, hospital:hospitals(*)').eq('id', patientId).maybeSingle(),
      supabase.from('surgeries').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }),
      supabase.from('follow_ups').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }),
      supabase.from('follow_up_visits').select('*').eq('patient_id', patientId).order('visit_date', { ascending: false }),
      supabase.from('payments').select('*').eq('patient_id', patientId).order('payment_date', { ascending: false }),
      supabase.from('surgery_types').select('*').order('name'),
      supabase.from('investigations').select('*').eq('patient_id', patientId).order('investigation_date', { ascending: false }),
      supabase.from('vitals').select('*').eq('patient_id', patientId).order('recorded_at', { ascending: false }),
    ]);
    setSurgeryTypes(st || []);
    setPatient(p);
    setSurgeries(s || []);
    if (s && s.length > 0) setHasClavienCol('clavien_dindo' in s[0]);
    else supabase.from('surgeries').select('clavien_dindo').limit(1).then(({ error }) => setHasClavienCol(!error));
    if (s && s.length > 0) setHasOutcomeCols('topic_tags' in s[0]);
    else supabase.from('surgeries').select('topic_tags').limit(1).then(({ error }) => setHasOutcomeCols(!error));
    setFollowUps(f || []);
    setFollowUpVisits(fv || []);
    setPayments(pay || []);
    setInvestigations(inv || []);
    setVitals(vit || []);
    setLoading(false);

    const allPaths = [
      ...(s || []).flatMap((s) => [...(s.image_paths || []), ...(s.consent_image_paths || [])]),
      ...(f || []).flatMap((f) => f.report_image_paths || []),
      ...(inv || []).flatMap((i) => i.attachment_paths || []),
    ];
    const urlMap: Record<string, string> = {};
    for (const path of allPaths) {
      const url = await getImageUrl(path);
      if (url) urlMap[path] = url;
    }
    setImageUrls(urlMap);

    const ids = (s || []).map((x) => x.id);
    if (ids.length) {
      const { data: cp } = await supabase
        .from('case_photos')
        .select('id, surgery_id, status, clean_path, presentation_path, stage, stage_detail, taken_at, created_at')
        .in('surgery_id', ids);
      const rows = (cp || []).sort((a, b) => (a.taken_at || a.created_at).localeCompare(b.taken_at || b.created_at));
      const approved = rows.filter((r) => r.status === 'approved' && (r.presentation_path || r.clean_path));
      const urls = await signedUrls(approved.map((r) => r.presentation_path || r.clean_path));
      const map: Record<string, { approved: { url: string; caption: string }[]; pending: number }> = {};
      for (const r of rows) {
        const m = (map[r.surgery_id] ||= { approved: [], pending: 0 });
        if (r.status === 'approved') {
          const url = urls[r.presentation_path || r.clean_path];
          if (url) m.approved.push({ url, caption: stageLabel(r.stage, r.stage_detail) });
        } else if (r.status !== 'discarded') m.pending++;
      }
      setCasePhotos(map);
    } else setCasePhotos({});
  }, [patientId]);

  useEffect(() => { load(); }, [load]);

  // Records a Present day for the patient's hospital, on the given date
  // (falling back to today if blank), and offers the duty-type prompt if
  // this was a brand new attendance row rather than an already-existing one.
  const markPresentFor = async (date: string | null | undefined) => {
    if (!user || !patient) return;
    const { created, id } = await ensurePresentAttendance(user.id, patient.hospital_id, date || todayLocalDateStr());
    if (created && id) setNewAttendanceId(id);
  };

  // --- Surgery handlers ---
  const resetSurgeryForm = () => {
    setEditingSurgeryId(null);
    setProcName(''); setSurgeryType(''); setProcedureCategory(''); setImplants(''); setImplantBrand(''); setImplantSize(''); setImplantBatch(''); setHadImplantDetails(false);
    setSurgeryRole('done_by_me'); setAnaesthesia(''); setProcNotes(''); setOutcome(''); setClavien('');
    setWoundInfection(''); setReadmission(''); setStayDays(''); setTopics([]); setOpFindings('');
    setSurgeryDate(''); setSurgeryImages([]); setExistingSurgeryImages([]);
    setConsentImages([]); setExistingConsentImages([]);
  };

  // Auto-fills operative notes from the most recent identical procedure
  // name (across all this doctor's patients, per RLS). Never overwrites
  // notes already typed, and the result stays a normal editable textarea.
  const handleProcNameBlur = async () => {
    const name = procName.trim();
    if (!name || procNotes.trim()) return;
    const { data } = await supabase
      .from('surgeries')
      .select('procedure_notes')
      .ilike('procedure_name', name)
      .not('procedure_notes', 'is', null)
      .order('surgery_date', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (data?.procedure_notes) setProcNotes(data.procedure_notes);
  };

  const openEditSurgery = (s: Surgery) => {
    setEditingSurgeryId(s.id);
    setProcName(s.procedure_name || '');
    setSurgeryType(s.surgery_type || '');
    setProcedureCategory(s.procedure_category || '');
    setImplants(s.implants || '');
    setImplantBrand(s.implant_brand || ''); setImplantSize(s.implant_size || ''); setImplantBatch(s.implant_batch || '');
    setHadImplantDetails(!!(s.implant_brand || s.implant_size || s.implant_batch));
    setSurgeryRole(s.role === 'assisted_by_me' ? 'assisted_by_me' : 'done_by_me');
    setAnaesthesia(s.anaesthesia_type || '');
    setProcNotes(s.procedure_notes || '');
    setOutcome(s.outcome || '');
    setClavien(s.clavien_dindo || '');
    setWoundInfection(s.wound_infection == null ? '' : s.wound_infection ? 'yes' : 'no');
    setReadmission(s.readmission_30d == null ? '' : s.readmission_30d ? 'yes' : 'no');
    setStayDays(s.length_of_stay == null ? '' : String(s.length_of_stay));
    setTopics(s.topic_tags || []);
    setOpFindings(s.operative_findings || '');
    setSurgeryDate(s.surgery_date ? s.surgery_date.substring(0, 10) : '');
    setExistingSurgeryImages(s.image_paths || []);
    setSurgeryImages([]);
    setExistingConsentImages(s.consent_image_paths || []);
    setConsentImages([]);
    setShowSurgeryForm(true);
  };

  const handleSaveSurgery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    // New clinical photos go to Case Photos for the "remove patient details"
    // review (linked to this surgery); approved copies are added to it.
    const imagePaths = [...existingSurgeryImages];
    const consentPaths = [...existingConsentImages];
    for (const file of consentImages) {
      const path = await uploadImage(file, user.id, 'consent');
      if (path) consentPaths.push(path);
    }
    const payload = {
      procedure_name: procName, surgery_type: surgeryType, role: surgeryRole,
      procedure_category: procedureCategory || null, implants,
      anaesthesia_type: anaesthesia, procedure_notes: procNotes, outcome: outcome || null,
      surgery_date: surgeryDate || null, image_paths: imagePaths,
      consent_image_paths: consentPaths,
      ...(clavien || hasClavienCol ? { clavien_dindo: clavien || null } : {}),
      // Sent only when used, so saving works before the 20261221 migration.
      ...(implantBrand.trim() || implantSize.trim() || implantBatch.trim() || hadImplantDetails ? {
        implant_brand: implantBrand.trim() || null, implant_size: implantSize.trim() || null, implant_batch: implantBatch.trim() || null,
      } : {}),
      ...(hasOutcomeCols ? {
        wound_infection: woundInfection === '' ? null : woundInfection === 'yes',
        readmission_30d: readmission === '' ? null : readmission === 'yes',
        length_of_stay: stayDays.trim() === '' ? null : Math.max(0, Math.min(365, parseInt(stayDays) || 0)),
        topic_tags: topics,
        operative_findings: opFindings,
      } : {}),
    };
    const { data: saved, error } = editingSurgeryId
      ? await supabase.from('surgeries').update(payload).eq('id', editingSurgeryId).select('id').maybeSingle()
      : await supabase.from('surgeries').insert({ ...payload, patient_id: patientId }).select('id').single();
    if (error) {
      alert(error.message.includes('clavien_dindo')
        ? 'Complication grade needs the latest database update. Ask for the 20261118 migration to be run, or clear the grade and save again.'
        : error.message);
      return;
    }
    const surgeryId = editingSurgeryId || saved?.id;
    if (surgeryImages.length && surgeryId) {
      const r = await addPhotos(user.id, surgeryImages, { source: 'upload', surgeryId });
      if (r.error && r.error !== 'offline' && !/fetch|network/i.test(r.error)) alert(`Surgery saved, but sending photos to Case Photos failed: ${r.error}`);
      else alert(`${surgeryImages.length} photo${surgeryImages.length === 1 ? '' : 's'} sent to Case Photos → Pending review. They are added here after you approve them.`);
    }
    if (!editingSurgeryId) await markPresentFor(surgeryDate);
    setShowSurgeryForm(false);
    resetSurgeryForm();
    load();
  };

  const [slidesFor, setSlidesFor] = useState<string | null>(null);
  const makeSlides = async (s: Surgery) => {
    if (!patient) return;
    let presenter = '';
    try { presenter = localStorage.getItem(PRESENTER_KEY) || ''; } catch { /* storage unavailable */ }
    if (!presenter) {
      presenter = (prompt('Presenter name for the title slide (e.g. Dr. A. Kumar, MS)', '') || '').trim();
      try { if (presenter) localStorage.setItem(PRESENTER_KEY, presenter); } catch { /* storage unavailable */ }
    }
    setSlidesFor(s.id);
    try {
      const { downloadCaseSlides } = await import('@/lib/caseSlides');
      await downloadCaseSlides({
        patient, surgery: s, investigations, visits: followUpVisits, presenter,
        hpe: followUps.find((f) => f.type === 'biopsy' && (f.findings || '').trim()),
      });
    } catch (err) {
      alert(`Couldn't make the slides: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSlidesFor(null);
    }
  };

  const handleDeleteSurgery = async (id: string) => {
    if (!confirm('Delete this surgery record?')) return;
    const { error: binErr } = await moveToBin('surgery', `Surgery — ${patient?.patient_name || ''}`, binParts.row('surgeries', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  // --- Follow-up visit handlers (dated notes + repeat prescription) ---
  const resetVisitForm = () => {
    setEditingVisitId(null);
    setVisitDate(new Date().toISOString().split('T')[0]);
    setVisitNotes(''); setVisitPrescription(DEFAULT_PRESCRIPTION);
  };

  const openEditVisit = (v: FollowUpVisit) => {
    setEditingVisitId(v.id);
    setVisitDate(v.visit_date ? v.visit_date.substring(0, 10) : new Date().toISOString().split('T')[0]);
    setVisitNotes(v.notes || '');
    setVisitPrescription(v.prescription_items || DEFAULT_PRESCRIPTION);
    setShowVisitForm(true);
  };

  const handleSaveVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const payload = {
      visit_date: visitDate || new Date().toISOString().split('T')[0],
      notes: visitNotes,
      prescription_items: visitPrescription,
    };
    if (editingVisitId) {
      await supabase.from('follow_up_visits').update(payload).eq('id', editingVisitId);
    } else {
      await supabase.from('follow_up_visits').insert({ ...payload, patient_id: patientId });
      await markPresentFor(visitDate);
    }
    setShowVisitForm(false);
    resetVisitForm();
    load();
  };

  const handleDeleteVisit = async (id: string) => {
    if (!confirm('Delete this follow-up visit?')) return;
    const { error: binErr } = await moveToBin('visit', `Follow-up visit — ${patient?.patient_name || ''}`, binParts.row('follow_up_visits', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  // --- Follow-up (pathology: FNAC/biopsy) handlers ---
  const resetFollowUpForm = () => {
    setEditingFollowUpId(null);
    setFuType('fnac'); setReportNum(''); setLab(''); setFuYear('');
    setFindings(''); setReportImages([]); setExistingReportImages([]);
  };

  const openEditFollowUp = (f: FollowUp) => {
    setEditingFollowUpId(f.id);
    setFuType(f.type || 'fnac');
    setReportNum(f.report_number || '');
    setLab(f.lab || '');
    setFuYear(f.year?.toString() || '');
    setFindings(f.findings || '');
    setExistingReportImages(f.report_image_paths || []);
    setReportImages([]);
    setShowFollowUpForm(true);
  };

  const handleSaveFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const imagePaths = [...existingReportImages];
    for (const file of reportImages) {
      const path = await uploadImage(file, user.id, 'followup');
      if (path) imagePaths.push(path);
    }
    const payload = {
      type: fuType, report_number: reportNum, lab,
      year: fuYear ? parseInt(fuYear) : null, findings,
      report_image_paths: imagePaths,
    };
    if (editingFollowUpId) {
      await supabase.from('follow_ups').update(payload).eq('id', editingFollowUpId);
    } else {
      await supabase.from('follow_ups').insert({ ...payload, patient_id: patientId });
      await markPresentFor(null);
    }
    setShowFollowUpForm(false);
    resetFollowUpForm();
    load();
  };

  const handleDeleteFollowUp = async (id: string) => {
    if (!confirm('Delete this follow-up record?')) return;
    const { error: binErr } = await moveToBin('pathology', `Pathology report — ${patient?.patient_name || ''}`, binParts.row('follow_ups', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  // --- Payment handlers ---
  const resetPaymentForm = () => {
    setEditingPaymentId(null);
    setPayAmount(''); setPayDate(new Date().toISOString().split('T')[0]); setPayNotes('');
  };

  const openEditPayment = (p: Payment) => {
    setEditingPaymentId(p.id);
    setPayAmount(p.amount.toString());
    setPayDate(p.payment_date ? p.payment_date.substring(0, 10) : '');
    setPayNotes(p.notes || '');
    setShowPaymentForm(true);
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient) return;
    const payload = {
      amount: parseFloat(payAmount), payment_date: payDate, notes: payNotes,
    };
    if (editingPaymentId) {
      await supabase.from('payments').update(payload).eq('id', editingPaymentId);
    } else {
      await supabase.from('payments').insert({ ...payload, patient_id: patientId, hospital_id: patient.hospital_id });
    }
    setShowPaymentForm(false);
    resetPaymentForm();
    load();
  };

  const handleDeletePayment = async (id: string) => {
    if (!confirm('Delete this payment record?')) return;
    const { error: binErr } = await moveToBin('payment', `Payment — ${patient?.patient_name || ''}`, binParts.row('payments', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  // --- Investigation handlers ---
  const resetInvestigationForm = () => {
    setEditingInvestigationId(null);
    setInvName(''); setInvDate(''); setInvValue(''); setInvNotes('');
    setInvAttachments([]); setExistingInvAttachments([]);
  };

  const openEditInvestigation = (inv: Investigation) => {
    setEditingInvestigationId(inv.id);
    setInvName(inv.investigation_name);
    setInvDate(inv.investigation_date ? inv.investigation_date.substring(0, 10) : '');
    setInvValue(inv.value);
    setInvNotes(inv.notes || '');
    setExistingInvAttachments(inv.attachment_paths || []);
    setInvAttachments([]);
    setShowInvestigationForm(true);
  };

  const handleSaveInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const attachmentPaths = [...existingInvAttachments];
    for (const file of invAttachments) {
      const path = await uploadImage(file, user.id, 'investigation');
      if (path) attachmentPaths.push(path);
    }
    const payload = {
      investigation_name: invName,
      investigation_date: invDate || null,
      value: invValue,
      notes: invNotes,
      attachment_paths: attachmentPaths,
    };
    if (editingInvestigationId) {
      await supabase.from('investigations').update(payload).eq('id', editingInvestigationId);
    } else {
      await supabase.from('investigations').insert({ ...payload, patient_id: patientId });
      await markPresentFor(invDate);
    }
    setShowInvestigationForm(false);
    resetInvestigationForm();
    load();
  };

  const handleDeleteInvestigation = async (id: string) => {
    if (!confirm('Delete this investigation record?')) return;
    const { error: binErr } = await moveToBin('investigation', `Investigation — ${patient?.patient_name || ''}`, binParts.row('investigations', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  // --- Vitals handlers ---
  const resetVitalsForm = () => {
    setEditingVitalsId(null);
    setVDate(new Date().toISOString().split('T')[0]);
    setVBpSys(''); setVBpDia(''); setVPulse(''); setVTemp(''); setVSpo2(''); setVRR(''); setVNotes('');
  };

  const openEditVitals = (v: Vitals) => {
    setEditingVitalsId(v.id);
    setVDate(v.recorded_at ? v.recorded_at.substring(0, 10) : new Date().toISOString().split('T')[0]);
    setVBpSys(v.bp_systolic?.toString() || '');
    setVBpDia(v.bp_diastolic?.toString() || '');
    setVPulse(v.pulse?.toString() || '');
    setVTemp(v.temperature?.toString() || '');
    setVSpo2(v.spo2?.toString() || '');
    setVRR(v.respiratory_rate?.toString() || '');
    setVNotes(v.notes || '');
    setShowVitalsForm(true);
  };

  const handleSaveVitals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const payload = {
      recorded_at: vDate,
      bp_systolic: vBpSys ? parseInt(vBpSys) : null,
      bp_diastolic: vBpDia ? parseInt(vBpDia) : null,
      pulse: vPulse ? parseInt(vPulse) : null,
      temperature: vTemp ? parseFloat(vTemp) : null,
      spo2: vSpo2 ? parseInt(vSpo2) : null,
      respiratory_rate: vRR ? parseInt(vRR) : null,
      notes: vNotes,
    };
    if (editingVitalsId) {
      await supabase.from('vitals').update(payload).eq('id', editingVitalsId);
    } else {
      await supabase.from('vitals').insert({ ...payload, patient_id: patientId, user_id: user.id });
    }
    setShowVitalsForm(false);
    resetVitalsForm();
    load();
  };

  const handleDeleteVitals = async (id: string) => {
    if (!confirm('Delete this vitals reading?')) return;
    const { error: binErr } = await moveToBin('vitals', `Vitals — ${patient?.patient_name || ''}`, binParts.row('vitals', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  // --- Surgery type handlers ---
  const handleAddSurgeryType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeName.trim()) return;
    await supabase.from('surgery_types').insert({ name: newTypeName.trim() });
    setNewTypeName('');
    const { data } = await supabase.from('surgery_types').select('*').order('name');
    setSurgeryTypes(data || []);
  };

  const handleDeleteSurgeryType = async (id: string) => {
    await supabase.from('surgery_types').delete().eq('id', id);
    const { data } = await supabase.from('surgery_types').select('*').order('name');
    setSurgeryTypes(data || []);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (!patient) return <p className="text-slate-500">Patient not found.</p>;

  const totalReceived = payments.reduce((s, p) => s + p.amount, 0);
  const pending = (patient.fees || 0) - totalReceived;
  const numberLabel = patient.patient_type ? PATIENT_NUMBER_LABEL[patient.patient_type] : null;
  // Study-purpose surgical cases carry no fees and no admission/discharge.
  const studyCase = isSurgicalCase(patient);
  const tabs = studyCase ? TABS.filter((t) => t.id !== 'payments' && t.id !== 'discharge') : TABS;
  const dayCareOnly = patient.patient_type === 'op' || patient.patient_type === 'opinion';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-lg hover:bg-slate-100 transition">
            <ArrowLeft className="w-5 h-5 text-slate-500" />
          </button>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-800">{patient.patient_name}</h1>
              <span className="text-xs font-mono bg-sky-50 text-sky-600 px-2 py-0.5 rounded">
                {numberLabel ? `${numberLabel} ` : ''}{patient.unique_id}
              </span>
            </div>
            <p className="text-slate-500 text-sm mt-0.5">{patient.hospital?.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {onNewVisit && !studyCase && (
            <button onClick={() => onNewVisit(patient)} className="flex items-center gap-2 px-4 py-2 bg-sky-50 text-sky-600 rounded-lg text-sm font-medium hover:bg-sky-100 transition">
              <Plus className="w-4 h-4" /> Add Follow-up Visit
            </button>
          )}
          {!studyCase && (
            <button onClick={() => setDoc({ kind: 'rx' })} className="flex items-center gap-2 px-4 py-2 text-slate-600 rounded-lg text-sm font-medium hover:bg-slate-100 transition" title="Print or WhatsApp the prescription on your letterhead (English / Tamil)">
              <Printer className="w-4 h-4" /> Prescription
            </button>
          )}
          <button onClick={() => onEdit(patient)} className="flex items-center gap-2 px-4 py-2 text-slate-600 rounded-lg text-sm font-medium hover:bg-slate-100 transition">
            <Pencil className="w-4 h-4" /> Edit
          </button>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition ${
              activeTab === t.id ? 'border-sky-600 text-sky-700' : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <t.icon className="w-4 h-4" /> {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'basic' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div><p className="text-xs text-slate-400 uppercase">Age / Sex</p><p className="text-sm font-medium text-slate-700 mt-1">{patient.age ? `${patient.age}y` : '—'} {patient.sex ? `/ ${patient.sex}` : ''}</p></div>
              {studyCase && (
                <div><p className="text-xs text-slate-400 uppercase">Date of Surgery</p><p className="text-sm font-medium text-slate-700 mt-1">{formatDate(patient.surgery_date)}</p></div>
              )}
              {patient.patient_type === 'ip' && (
                <div><p className="text-xs text-slate-400 uppercase">Admission</p><p className="text-sm font-medium text-slate-700 mt-1">{formatDate(patient.admission_date)}</p></div>
              )}
              <div><p className="text-xs text-slate-400 uppercase">Follow-up</p><p className="text-sm font-medium text-slate-700 mt-1">{formatDate(patient.follow_up_date)}</p></div>
              {patient.mobile_number && (
                <div><p className="text-xs text-slate-400 uppercase">Mobile</p><p className="text-sm font-medium text-slate-700 mt-1">{patient.mobile_number}</p></div>
              )}
            </div>
            {patient.diagnosis && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <p className="text-xs text-slate-400 uppercase mb-1">Diagnosis</p>
                <p className="text-sm text-slate-600">{patient.diagnosis}</p>
              </div>
            )}
            {patient.minor_procedure_done && (
              <div className="mt-4 pt-4 border-t border-slate-100">
                <p className="text-xs text-slate-400 uppercase mb-1">Minor Procedure</p>
                <p className="text-sm text-sky-600 font-medium">A minor procedure was performed — see Surgery / Procedure tab.</p>
              </div>
            )}
            {!studyCase && (
            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-4">
              <div><p className="text-xs text-slate-400 uppercase">Total Fees</p><p className="text-lg font-bold text-slate-700">{formatCurrency(patient.fees || 0)}</p></div>
              <div><p className="text-xs text-slate-400 uppercase">Received</p><p className="text-lg font-bold text-emerald-600">{formatCurrency(totalReceived)}</p></div>
              <div><p className="text-xs text-slate-400 uppercase">Pending</p><p className={`text-lg font-bold ${pending > 0 ? 'text-red-600' : 'text-slate-500'}`}>{formatCurrency(pending)}</p></div>
            </div>
            )}
          </div>

          <PatientTimeline patient={patient} surgeries={surgeries} investigations={investigations} pathology={followUps} visits={followUpVisits} payments={payments} hideMoney={studyCase} />

          <SectionCard icon={HeartPulse} iconColor="text-rose-500" title="Vitals" onAdd={() => { resetVitalsForm(); setShowVitalsForm(true); }} addLabel="Add Reading">
            {vitals.length === 0 ? (
              <p className="text-sm text-slate-400 py-4 text-center">No vitals recorded yet (optional).</p>
            ) : (
              <div className="space-y-2">
                {vitals.map((v) => (
                  <div key={v.id} className="flex items-center justify-between border border-slate-100 rounded-lg p-3 group">
                    <div className="flex-1">
                      <p className="text-xs text-slate-400">{formatDate(v.recorded_at)}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-sm text-slate-600">
                        {(v.bp_systolic || v.bp_diastolic) && <span>BP: {v.bp_systolic ?? '—'}/{v.bp_diastolic ?? '—'}</span>}
                        {v.pulse != null && <span>Pulse: {v.pulse}/min</span>}
                        {v.temperature != null && <span>Temp: {v.temperature}°F</span>}
                        {v.spo2 != null && <span>SpO2: {v.spo2}%</span>}
                        {v.respiratory_rate != null && <span>RR: {v.respiratory_rate}/min</span>}
                      </div>
                      {v.notes && <p className="text-xs text-slate-500 mt-1">{v.notes}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEditVitals(v)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-500 transition p-1"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDeleteVitals(v.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {activeTab === 'investigations' && (
        <SectionCard icon={TestTube} iconColor="text-teal-500" title="Investigations" onAdd={() => { resetInvestigationForm(); setShowInvestigationForm(true); }} addLabel="Add Investigation">
          {investigations.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No investigations recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {investigations.map((inv) => (
                <div key={inv.id} className="border border-slate-100 rounded-lg p-3 group">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-700">{inv.investigation_name}</span>
                        {inv.investigation_date && <span className="text-xs text-slate-400">{formatDate(inv.investigation_date)}</span>}
                      </div>
                      {inv.value && <p className="text-sm text-teal-600 font-medium mt-0.5">Value: {inv.value}</p>}
                      {inv.notes && <p className="text-xs text-slate-500 mt-0.5">{inv.notes}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => openEditInvestigation(inv)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-500 transition p-1"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDeleteInvestigation(inv.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                  {inv.attachment_paths && inv.attachment_paths.length > 0 && (
                    <div className="flex gap-2 flex-wrap mt-2.5">
                      {inv.attachment_paths.map((path, i) => imageUrls[path] ? (
                        <a key={i} href={imageUrls[path]} target="_blank" rel="noopener noreferrer">
                          <img src={imageUrls[path]} alt={`Attachment ${i + 1}`} className="w-16 h-16 object-cover rounded-lg border border-slate-200 hover:opacity-80 transition" />
                        </a>
                      ) : null)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {activeTab === 'surgery' && (
        <SectionCard icon={Activity} iconColor="text-sky-500" title="Surgery Details"
          onAdd={() => { resetSurgeryForm(); setShowSurgeryForm(true); }} addLabel="Add Surgery"
          extraButton={<button onClick={() => setShowTypeManager(true)} className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-700 font-medium"><Settings className="w-4 h-4" /> Manage Types</button>}>
          {surgeries.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No surgery records yet.</p>
          ) : (
            <div className="space-y-3">
              {surgeries.map((s) => (
                <div key={s.id} className="border border-slate-100 rounded-lg p-4 group">
                  <div className="flex items-center gap-2 mb-2 flex-wrap">
                    <span className="text-sm font-medium text-slate-700">{s.procedure_name || 'Untitled procedure'}</span>
                    {s.procedure_category && <span className="text-xs font-medium bg-violet-50 text-violet-600 px-2 py-0.5 rounded">{s.procedure_category}</span>}
                    {s.surgery_type && <span className="text-xs font-medium bg-sky-50 text-sky-600 px-2 py-0.5 rounded">{s.surgery_type}</span>}
                    <span className={`text-xs font-medium px-2 py-0.5 rounded ${s.role === 'assisted_by_me' ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>{s.role === 'assisted_by_me' ? 'Assisted' : 'Done by me'}</span>
                    <div className="ml-auto flex items-center gap-1">
                      <button onClick={() => setDoc({ kind: 'opnote', surgery: s })} className="text-slate-400 hover:text-sky-600 transition p-1" title="Operative note — print, WhatsApp or attach to the case" aria-label="Operative note"><FileText className="w-3.5 h-3.5" /></button>
                      <button onClick={() => makeSlides(s)} disabled={slidesFor === s.id} className="text-slate-400 hover:text-teal-600 transition p-1 disabled:opacity-50" title="Download case presentation slides (no name or case ID)" aria-label="Case slides"><Presentation className="w-3.5 h-3.5" /></button>
                      <button onClick={() => openEditSurgery(s)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-500 transition p-1"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDeleteSurgery(s.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
                    <div><span className="text-slate-400">Type:</span> {s.surgery_type || '—'}</div>
                    <div><span className="text-slate-400">Role:</span> {s.role === 'assisted_by_me' ? 'Assisted by me' : 'Done by me'}</div>
                    <div><span className="text-slate-400">Anaesthesia:</span> {s.anaesthesia_type || '—'}</div>
                    <div><span className="text-slate-400">Date:</span> {formatDate(s.surgery_date)}</div>
                  </div>
                  {s.implants && (
                    <p className="text-xs text-slate-500 mt-2 flex items-start gap-1.5"><Wrench className="w-3.5 h-3.5 text-slate-400 flex-shrink-0 mt-0.5" /> <span><span className="text-slate-400">Implants:</span> {s.implants}{[s.implant_brand, s.implant_size, s.implant_batch && `batch ${s.implant_batch}`].filter(Boolean).length ? ` (${[s.implant_brand, s.implant_size, s.implant_batch && `batch ${s.implant_batch}`].filter(Boolean).join(', ')})` : ''}</span></p>
                  )}
                  {s.operative_findings && <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap"><span className="text-xs text-slate-400">Findings: </span>{s.operative_findings}</p>}
                  {s.procedure_notes && <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{s.procedure_notes}</p>}
                  {(s.topic_tags?.length || s.wound_infection != null || s.readmission_30d != null || s.length_of_stay != null || s.op_note_path) ? (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {s.topic_tags?.map((t) => <span key={t} className="text-[11px] font-semibold rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5">{t}</span>)}
                      {s.wound_infection != null && <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${s.wound_infection ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{s.wound_infection ? 'Wound infection' : 'No wound infection'}</span>}
                      {s.readmission_30d != null && <span className={`text-[11px] font-semibold rounded-full px-2 py-0.5 ${s.readmission_30d ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'}`}>{s.readmission_30d ? 'Readmitted ≤30 days' : 'No readmission'}</span>}
                      {s.length_of_stay != null && <span className="text-[11px] font-semibold rounded-full bg-slate-100 text-slate-600 px-2 py-0.5">Stay {s.length_of_stay} day{s.length_of_stay === 1 ? '' : 's'}</span>}
                      {s.op_note_path && (
                        <button type="button" onClick={async () => { const u = await getImageUrl(s.op_note_path!); if (u) window.open(u, '_blank', 'noopener'); }} className="text-[11px] font-semibold rounded-full bg-sky-50 text-sky-700 px-2 py-0.5 inline-flex items-center gap-1">
                          <FileText className="w-3 h-3" /> Operative note PDF
                        </button>
                      )}
                    </div>
                  ) : null}
                  {s.outcome && <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-2.5 py-1.5 mt-2 inline-block">Outcome: {s.outcome}</p>}
                  {s.clavien_dindo && (
                    <p className={`text-xs rounded-lg px-2.5 py-1.5 mt-2 ml-1.5 inline-block ${isMajorComplication(s.clavien_dindo) ? 'text-rose-700 bg-rose-50' : s.clavien_dindo === 'none' ? 'text-emerald-700 bg-emerald-50' : 'text-amber-700 bg-amber-50'}`}>
                      {s.clavien_dindo === 'none' ? 'No complication' : `Clavien–Dindo ${clavienLabel(s.clavien_dindo)}`}
                    </p>
                  )}
                  {s.image_paths && s.image_paths.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs text-slate-400 mb-1.5">Surgery Images</p>
                      <div className="flex gap-2 flex-wrap">
                        {s.image_paths.map((path, i) => imageUrls[path] ? (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              const paths = s.image_paths.filter((p) => imageUrls[p]);
                              const label = [patient.patient_name, s.procedure_name, s.surgery_date ? formatDate(s.surgery_date) : ''].filter(Boolean).join(' · ');
                              setGallery({
                                images: paths.map((p, n) => ({
                                  url: imageUrls[p],
                                  caption: `Photo ${n + 1} — ${label}`,
                                  fileName: `${(s.procedure_name || 'case').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${n + 1}.${p.split('.').pop() || 'jpg'}`,
                                })),
                                start: Math.max(0, paths.indexOf(path)),
                              });
                            }}
                            aria-label={`Open photo ${i + 1}`}
                          >
                            <img src={imageUrls[path]} alt={`Surgery ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border border-slate-200 hover:opacity-80 transition" />
                          </button>
                        ) : null)}
                      </div>
                    </div>
                  )}
                  {casePhotos[s.id] && (casePhotos[s.id].approved.length > 0 || casePhotos[s.id].pending > 0) && (
                    <div className="mt-3">
                      <p className="text-xs text-slate-400 mb-1.5">
                        Case Photos{casePhotos[s.id].approved.length ? ` · ${casePhotos[s.id].approved.length} approved` : ''}
                        {casePhotos[s.id].pending > 0 && <span className="ml-1 text-amber-600 font-medium">· {casePhotos[s.id].pending} waiting for review in Case Photos</span>}
                      </p>
                      <div className="flex gap-2 flex-wrap">
                        {casePhotos[s.id].approved.map((ph, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              const label = [patient.patient_name, s.procedure_name, s.surgery_date ? formatDate(s.surgery_date) : ''].filter(Boolean).join(' · ');
                              setGallery({
                                images: casePhotos[s.id].approved.map((x, n) => ({ url: x.url, caption: `${x.caption || `Photo ${n + 1}`} — ${label}`, fileName: `case-photo-${n + 1}.jpg` })),
                                start: i,
                              });
                            }}
                            aria-label={`Open case photo ${i + 1}`}
                          >
                            <img src={ph.url} alt={`Case photo ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border border-sky-200 hover:opacity-80 transition" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {s.consent_image_paths && s.consent_image_paths.length > 0 && (
                    <div className="mt-2">
                      <p className="text-xs text-slate-400 mb-1.5">Patient Consent Page</p>
                      <div className="flex gap-2 flex-wrap">
                        {s.consent_image_paths.map((path, i) => imageUrls[path] ? (
                          <a key={i} href={imageUrls[path]} target="_blank" rel="noopener noreferrer">
                            <img src={imageUrls[path]} alt={`Consent ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border border-emerald-200 hover:opacity-80 transition" />
                          </a>
                        ) : null)}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {activeTab === 'discharge' && (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-emerald-500" />
              <h2 className="font-semibold text-slate-700">Discharge Summary</h2>
            </div>
            <div className="flex items-center gap-3">
              {patient.patient_type === 'ip' && (
                <button onClick={() => setDoc({ kind: 'discharge' })} className="flex items-center gap-1.5 text-sm font-medium text-sky-600 hover:text-sky-700">
                  <Printer className="w-4 h-4" /> Print / WhatsApp
                </button>
              )}
              <button onClick={() => onEdit(patient)} className="flex items-center gap-1.5 text-sm font-medium text-emerald-600 hover:text-emerald-700">
                <Pencil className="w-4 h-4" /> Edit
              </button>
            </div>
          </div>
          {patient.patient_type !== 'ip' ? (
            <p className="text-sm text-slate-400 py-4 text-center">Discharge summary applies to IP patients.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div><p className="text-xs text-slate-400 uppercase">Admission</p><p className="text-sm font-medium text-slate-700 mt-1">{formatDate(patient.admission_date)}</p></div>
                <div><p className="text-xs text-slate-400 uppercase">Discharge</p><p className="text-sm font-medium text-slate-700 mt-1">{formatDate(patient.discharge_date)}</p></div>
                <div><p className="text-xs text-slate-400 uppercase">Treatment Type</p><p className="text-sm font-medium text-slate-700 mt-1 capitalize">{patient.treatment_type?.replace('_', '-') || '—'}</p></div>
              </div>
              {patient.discharge_advice && (
                <div className="pt-4 border-t border-slate-100">
                  <p className="text-xs text-slate-400 uppercase mb-1">Discharge Advice</p>
                  <p className="text-sm text-slate-600 whitespace-pre-wrap">{patient.discharge_advice}</p>
                </div>
              )}
              <div className="pt-4 border-t border-slate-100">
                <p className="text-xs text-slate-400 uppercase mb-2">Prescription</p>
                <PrescriptionTable value={patient.prescription_items} onChange={() => { /* read-only here; edit via the Edit button above */ }} />
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'followups' && (
        <div className="space-y-6">
        <SectionCard icon={MessageSquare} iconColor="text-sky-500" title="Follow-up Visits" onAdd={() => { resetVisitForm(); setShowVisitForm(true); }} addLabel="Add Visit">
          {followUpVisits.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No follow-up visits recorded yet — consultation notes and repeat prescriptions from each visit will appear here.</p>
          ) : (
            <div className="space-y-4">
              {followUpVisits.map((v) => (
                <div key={v.id} className="border border-slate-100 rounded-lg p-4 group">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-sm font-medium text-slate-700">{formatDate(v.visit_date)}</span>
                    <div className="ml-auto flex items-center gap-1">
                      {v.prescription_items?.rows?.length > 0 && (
                        <button onClick={() => setDoc({ kind: 'rx', visit: v })} className="text-slate-400 hover:text-sky-600 transition p-1" title="Print or WhatsApp this prescription" aria-label="Print prescription"><Printer className="w-3.5 h-3.5" /></button>
                      )}
                      <button onClick={() => openEditVisit(v)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-500 transition p-1"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDeleteVisit(v.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                  {v.notes && <p className="text-sm text-slate-600 whitespace-pre-wrap mb-3">{v.notes}</p>}
                  {v.prescription_items?.rows?.length > 0 && (
                    <div>
                      <p className="text-xs text-slate-400 uppercase mb-1.5">Prescription</p>
                      <PrescriptionTable value={v.prescription_items} onChange={() => { /* read-only in history; edit via the pencil icon above */ }} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard icon={FlaskConical} iconColor="text-violet-500" title="Pathology (FNAC / Biopsy)" onAdd={() => { resetFollowUpForm(); setShowFollowUpForm(true); }} addLabel="Add Report">
          {followUps.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No follow-up records yet.</p>
          ) : (
            <div className="space-y-3">
              {followUps.map((f) => (
                <div key={f.id} className="border border-slate-100 rounded-lg p-4 group">
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`text-xs font-medium px-2 py-0.5 rounded uppercase ${f.type === 'fnac' ? 'bg-violet-100 text-violet-700' : 'bg-teal-100 text-teal-700'}`}>{f.type || 'N/A'}</span>
                    {f.report_number && <span className="text-sm font-medium text-slate-700">{f.report_number}</span>}
                    <div className="ml-auto flex items-center gap-1">
                      <button onClick={() => openEditFollowUp(f)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-500 transition p-1"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => handleDeleteFollowUp(f.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-500">
                    <div><span className="text-slate-400">Lab:</span> {f.lab || '—'}</div>
                    <div><span className="text-slate-400">Year:</span> {f.year || '—'}</div>
                  </div>
                  {f.findings && <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{f.findings}</p>}
                  {f.report_image_paths && f.report_image_paths.length > 0 && (
                    <div className="flex gap-2 mt-3 flex-wrap">
                      {f.report_image_paths.map((path, i) => imageUrls[path] ? (
                        <a key={i} href={imageUrls[path]} target="_blank" rel="noopener noreferrer">
                          <img src={imageUrls[path]} alt={`Report ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border border-slate-200 hover:opacity-80 transition" />
                        </a>
                      ) : null)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </SectionCard>
        </div>
      )}

      {activeTab === 'payments' && (
        <SectionCard icon={IndianRupee} iconColor="text-emerald-500" title="Payment History" onAdd={() => { resetPaymentForm(); setShowPaymentForm(true); }} addLabel="Add Payment">
          {payments.length === 0 ? (
            <p className="text-sm text-slate-400 py-4 text-center">No payments recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {payments.map((p) => (
                <div key={p.id} className="flex items-center justify-between border border-slate-100 rounded-lg p-3 group">
                  <div>
                    <span className="text-sm font-medium text-emerald-600">{formatCurrency(p.amount)}</span>
                    <span className="text-xs text-slate-400 ml-2">{formatDate(p.payment_date)}</span>
                    {p.notes && <p className="text-xs text-slate-500 mt-1">{p.notes}</p>}
                  </div>
                  <div className="flex items-center gap-1">
                    <button onClick={() => openEditPayment(p)} className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-sky-500 transition p-1"><Pencil className="w-3.5 h-3.5" /></button>
                    <button onClick={() => handleDeletePayment(p.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* Surgery Form Modal */}
      {showSurgeryForm && (
        <Modal title={editingSurgeryId ? 'Edit Surgery Details' : 'Add Surgery Details'} onClose={() => { setShowSurgeryForm(false); resetSurgeryForm(); }}>
          <form onSubmit={handleSaveSurgery} className="space-y-4">
            <div>
              <label htmlFor="pd-proc-name" className="block text-sm font-medium text-slate-600 mb-1.5">Procedure Name</label>
              <input id="pd-proc-name" name="procName" type="text" required value={procName} onChange={(e) => setProcName(e.target.value)} onBlur={handleProcNameBlur} className="form-input" placeholder="e.g. Laparoscopic Cholecystectomy" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="pd-procedure-category" className="block text-sm font-medium text-slate-600 mb-1.5">Procedure Classification</label>
                <select id="pd-procedure-category" name="procedureCategory" value={procedureCategory} onChange={(e) => setProcedureCategory(e.target.value as ProcedureCategory | '')} className="form-input bg-white">
                  <option value="">Select classification...</option>
                  {(dayCareOnly ? DAY_CARE_CATEGORIES : PROCEDURE_CATEGORIES).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                {dayCareOnly && (
                  <p className="text-xs text-slate-400 mt-1">Major surgeries are logged under IP patients only — OP/Opinion consults are limited to day-care procedures.</p>
                )}
              </div>
              <div>
                <label htmlFor="pd-surgery-type" className="block text-sm font-medium text-slate-600 mb-1.5">Surgery Type / Technique</label>
                <select id="pd-surgery-type" name="surgeryType" value={surgeryType} onChange={(e) => setSurgeryType(e.target.value)} className="form-input bg-white">
                  <option value="">Select type...</option>
                  {surgeryTypes.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Role</label>
              <div className="flex gap-2">
                {([['done_by_me','Done by me'],['assisted_by_me','Assisted by me']] as const).map(([val,label]) => (
                  <button key={val} type="button" onClick={() => setSurgeryRole(val)} className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition ${surgeryRole === val ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{label}</button>
                ))}
              </div>
            </div>
            <div>
              <label htmlFor="pd-anaesthesia" className="block text-sm font-medium text-slate-600 mb-1.5">Type of Anaesthesia</label>
              <input id="pd-anaesthesia" name="anaesthesia" type="text" value={anaesthesia} onChange={(e) => setAnaesthesia(e.target.value)} className="form-input" placeholder="e.g. General, Spinal..." />
            </div>
            <div>
              <label htmlFor="pd-surgery-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date of Surgery</label>
              <input id="pd-surgery-date" name="surgeryDate" type="date" value={surgeryDate} onChange={(e) => setSurgeryDate(e.target.value)} className="form-input" />
            </div>
            {hasOutcomeCols && (
              <div>
                <label htmlFor="pd-findings" className="block text-sm font-medium text-slate-600 mb-1.5">Operative findings</label>
                <textarea id="pd-findings" name="findings" value={opFindings} onChange={(e) => setOpFindings(e.target.value)} rows={3} className="form-input resize-none" placeholder="e.g. Distended gall bladder with multiple calculi, Calot's triangle dense adhesions…" />
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label htmlFor="pd-proc-notes" className="block text-sm font-medium text-slate-600">{hasOutcomeCols ? 'Procedure details (steps)' : 'Procedure Notes / Intra-op Findings'}</label>
                <span className="flex flex-wrap items-center gap-1">
                  <VoiceButton onText={(t) => setProcNotes((p) => (p.trim() ? `${p.trimEnd()} ${t}` : t))} />
                  <NoteTemplates procedureName={procName} notes={procNotes} onInsert={(c) => setProcNotes((p) => (p.trim() ? `${p.trimEnd()}

${c}` : c))} />
                </span>
              </div>
              <textarea id="pd-proc-notes" name="procNotes" value={procNotes} onChange={(e) => setProcNotes(e.target.value)} rows={4} className="form-input resize-none" />
            </div>
            <div>
              <label htmlFor="pd-outcome" className="block text-sm font-medium text-slate-600 mb-1.5">Clinical Outcome</label>
              <textarea id="pd-outcome" name="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} rows={2} className="form-input resize-none" placeholder="e.g. Uneventful recovery, Wound infection, Readmitted..." />
            </div>
            <div>
              <label htmlFor="pd-clavien" className="block text-sm font-medium text-slate-600 mb-1.5">Complication grade (Clavien–Dindo)</label>
              <select id="pd-clavien" name="clavien" value={clavien} onChange={(e) => setClavien(e.target.value)} className="form-input">
                <option value="">Not recorded yet</option>
                {CLAVIEN_DINDO.map((c) => <option key={c.value} value={c.value}>{c.label}{c.value !== 'none' ? ` — ${c.hint}` : ''}</option>)}
              </select>
            </div>
            {hasOutcomeCols && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {([['Wound infection', woundInfection, setWoundInfection], ['Readmitted within 30 days', readmission, setReadmission]] as const).map(([label, val, set]) => (
                  <div key={label}>
                    <span className="block text-sm font-medium text-slate-600 mb-1.5">{label}</span>
                    <div className="flex gap-1.5">
                      {([['', 'Not recorded'], ['no', 'No'], ['yes', 'Yes']] as const).map(([v, l]) => (
                        <button key={v} type="button" onClick={() => set(v)} className={`flex-1 py-2 rounded-lg text-xs font-semibold transition ${val === v ? (v === 'yes' ? 'bg-rose-600 text-white' : v === 'no' ? 'bg-emerald-600 text-white' : 'bg-slate-600 text-white') : 'bg-slate-100 text-slate-500'}`}>{l}</button>
                      ))}
                    </div>
                  </div>
                ))}
                <div>
                  <label htmlFor="pd-los" className="block text-sm font-medium text-slate-600 mb-1.5">Length of stay (days)</label>
                  <input id="pd-los" name="los" type="number" min={0} max={365} value={stayDays} onChange={(e) => setStayDays(e.target.value)} className="form-input" placeholder="e.g. 3" />
                </div>
              </div>
            )}
            <div>
              <label htmlFor="pd-implants" className="block text-sm font-medium text-slate-600 mb-1.5 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-slate-400" /> Implants
              </label>
              <input id="pd-implants" name="implants" type="text" value={implants} onChange={(e) => setImplants(e.target.value)} className="form-input" placeholder="e.g. Mesh, plate & screws, prosthesis..." />
              {implants.trim() && (
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <input aria-label="Implant brand" value={implantBrand} onChange={(e) => setImplantBrand(e.target.value)} className="form-input py-2 text-sm" placeholder="Brand (optional)" />
                  <input aria-label="Implant size" value={implantSize} onChange={(e) => setImplantSize(e.target.value)} className="form-input py-2 text-sm" placeholder="Size" />
                  <input aria-label="Implant batch / lot number" value={implantBatch} onChange={(e) => setImplantBatch(e.target.value)} className="form-input py-2 text-sm" placeholder="Batch / lot no." />
                </div>
              )}
            </div>
            {hasOutcomeCols && (
              <div>
                <span className="block text-sm font-medium text-slate-600 mb-1.5">Exam topics (for revision)</span>
                <TopicTagInput value={topics} onChange={setTopics} hintText={[procName, patient.diagnosis]} />
              </div>
            )}
            {editingSurgeryId && existingSurgeryImages.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1.5">Existing Surgery Images</label>
                <div className="flex gap-2 flex-wrap mb-2">
                  {existingSurgeryImages.map((path, i) => imageUrls[path] ? (
                    <img key={i} src={imageUrls[path]} alt={`Existing ${i}`} className="w-16 h-16 object-cover rounded-lg border border-slate-200" />
                  ) : null)}
                </div>
              </div>
            )}
            <div>
              <label htmlFor="pd-field-5" className="block text-sm font-medium text-slate-600 mb-1.5">{editingSurgeryId ? 'Add More Surgery Images' : 'Surgery Images'}</label>
              <input id="pd-field-5" name="field-5" type="file" multiple accept="image/*" onChange={(e) => setSurgeryImages(Array.from(e.target.files || []))} className="w-full text-sm text-slate-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-sky-50 file:text-sky-600 hover:file:bg-sky-100" />
            </div>
            {editingSurgeryId && existingConsentImages.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1.5">Existing Consent Page Images</label>
                <div className="flex gap-2 flex-wrap mb-2">
                  {existingConsentImages.map((path, i) => imageUrls[path] ? (
                    <img key={i} src={imageUrls[path]} alt={`Existing consent ${i}`} className="w-16 h-16 object-cover rounded-lg border border-emerald-200" />
                  ) : null)}
                </div>
              </div>
            )}
            <div>
              <label htmlFor="pd-field-6" className="block text-sm font-medium text-slate-600 mb-1.5">{editingSurgeryId ? 'Add More Consent Page Images' : 'Patient Consent Page'}</label>
              <input id="pd-field-6" name="field-6" type="file" multiple accept="image/*" onChange={(e) => setConsentImages(Array.from(e.target.files || []))} className="w-full text-sm text-slate-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-emerald-50 file:text-emerald-600 hover:file:bg-emerald-100" />
              <p className="text-xs text-slate-400 mt-1">Upload the signed patient consent page for this surgery.</p>
            </div>
            <button type="submit" className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition">
              {editingSurgeryId ? 'Update Surgery Details' : 'Save Surgery Details'}
            </button>
          </form>
        </Modal>
      )}

      {/* Surgery Type Manager */}
      {showTypeManager && (
        <Modal title="Manage Surgery Types" onClose={() => setShowTypeManager(false)}>
          <div className="space-y-4">
            <form onSubmit={handleAddSurgeryType} className="flex gap-2">
              <input type="text" value={newTypeName} onChange={(e) => setNewTypeName(e.target.value)} className="form-input flex-1" placeholder="e.g. Major, Minor, Bedside, Endoscopy..." />
              <button type="submit" className="px-4 py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition">Add</button>
            </form>
            <div className="space-y-2">
              {surgeryTypes.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-4">No custom types yet. Add your first one above.</p>
              ) : surgeryTypes.map((t) => (
                <div key={t.id} className="flex items-center justify-between border border-slate-100 rounded-lg p-2.5 group">
                  <span className="text-sm font-medium text-slate-700">{t.name}</span>
                  <button onClick={() => handleDeleteSurgeryType(t.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
            <p className="text-xs text-slate-400">These types appear in the surgery type dropdown.</p>
          </div>
        </Modal>
      )}

      {/* Follow-up Visit Form Modal */}
      {showVisitForm && (
        <Modal title={editingVisitId ? 'Edit Follow-up Visit' : 'Add Follow-up Visit'} onClose={() => { setShowVisitForm(false); resetVisitForm(); }}>
          <form onSubmit={handleSaveVisit} className="space-y-4">
            <div>
              <label htmlFor="pd-visit-date" className="block text-sm font-medium text-slate-600 mb-1.5">Visit Date *</label>
              <input id="pd-visit-date" name="visitDate" type="date" required value={visitDate} onChange={(e) => setVisitDate(e.target.value)} className="form-input" />
            </div>
            <div>
              <label htmlFor="pd-visit-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Clinical Notes / Recovery Progress / Observations</label>
              <textarea id="pd-visit-notes" name="visitNotes" value={visitNotes} onChange={(e) => setVisitNotes(e.target.value)} rows={4} className="form-input resize-none" placeholder="Wound healing, symptoms, examination findings..." />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Prescription</label>
              <PrescriptionTable value={visitPrescription} onChange={setVisitPrescription} />
            </div>
            <button type="submit" className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition">
              {editingVisitId ? 'Update Visit' : 'Save Visit'}
            </button>
          </form>
        </Modal>
      )}

      {/* Follow-up (Pathology) Form Modal */}
      {showFollowUpForm && (
        <Modal title={editingFollowUpId ? 'Edit Follow-up / Pathology' : 'Add Follow-up / Pathology'} onClose={() => { setShowFollowUpForm(false); resetFollowUpForm(); }}>
          <form onSubmit={handleSaveFollowUp} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-600 mb-1.5">Type</label>
              <div className="flex gap-2">
                {(['fnac', 'biopsy'] as const).map((t) => (
                  <button key={t} type="button" onClick={() => setFuType(t)} className={`flex-1 py-2.5 rounded-lg text-sm font-medium transition ${fuType === t ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{t.toUpperCase()}</button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="pd-report-num" className="block text-sm font-medium text-slate-600 mb-1.5">{fuType === 'fnac' ? 'FNAC Number' : 'HPE Number'}</label>
                <input id="pd-report-num" name="reportNum" type="text" value={reportNum} onChange={(e) => setReportNum(e.target.value)} className="form-input" />
              </div>
              <div>
                <label htmlFor="pd-lab" className="block text-sm font-medium text-slate-600 mb-1.5">Lab</label>
                <input id="pd-lab" name="lab" type="text" value={lab} onChange={(e) => setLab(e.target.value)} className="form-input" />
              </div>
            </div>
            <div>
              <label htmlFor="pd-fu-year" className="block text-sm font-medium text-slate-600 mb-1.5">Year</label>
              <input id="pd-fu-year" name="fuYear" type="number" value={fuYear} onChange={(e) => setFuYear(e.target.value)} className="form-input" placeholder="e.g. 2025" />
            </div>
            <div>
              <label htmlFor="pd-findings" className="block text-sm font-medium text-slate-600 mb-1.5">Findings</label>
              <textarea id="pd-findings" name="findings" value={findings} onChange={(e) => setFindings(e.target.value)} rows={4} className="form-input resize-none" />
            </div>
            {editingFollowUpId && existingReportImages.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1.5">Existing Report Images</label>
                <div className="flex gap-2 flex-wrap mb-2">
                  {existingReportImages.map((path, i) => imageUrls[path] ? (
                    <img key={i} src={imageUrls[path]} alt={`Existing ${i}`} className="w-16 h-16 object-cover rounded-lg border border-slate-200" />
                  ) : null)}
                </div>
              </div>
            )}
            <div>
              <label htmlFor="pd-field-11" className="block text-sm font-medium text-slate-600 mb-1.5">{editingFollowUpId ? 'Add More Report Images' : 'Report Images'}</label>
              <input id="pd-field-11" name="field-11" type="file" multiple accept="image/*" onChange={(e) => setReportImages(Array.from(e.target.files || []))} className="w-full text-sm text-slate-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-violet-50 file:text-violet-600 hover:file:bg-violet-100" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition">
              {editingFollowUpId ? 'Update Follow-up' : 'Save Follow-up'}
            </button>
          </form>
        </Modal>
      )}

      {/* Payment Form Modal */}
      {showPaymentForm && (
        <Modal title={editingPaymentId ? 'Edit Payment' : 'Add Payment Received'} onClose={() => { setShowPaymentForm(false); resetPaymentForm(); }}>
          <form onSubmit={handleSavePayment} className="space-y-4">
            <div>
              <label htmlFor="pd-pay-amount" className="block text-sm font-medium text-slate-600 mb-1.5">Amount Received (INR) *</label>
              <input id="pd-pay-amount" name="payAmount" type="number" step="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className="form-input" />
            </div>
            <div>
              <label htmlFor="pd-pay-date" className="block text-sm font-medium text-slate-600 mb-1.5">Payment Date *</label>
              <input id="pd-pay-date" name="payDate" type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} className="form-input" />
            </div>
            <div>
              <label htmlFor="pd-pay-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <input id="pd-pay-notes" name="payNotes" type="text" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} className="form-input" placeholder="Optional notes..." />
            </div>
            <button type="submit" className="w-full py-2.5 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition">
              {editingPaymentId ? 'Update Payment' : 'Save Payment'}
            </button>
          </form>
        </Modal>
      )}

      {/* Investigation Form Modal */}
      {showInvestigationForm && (
        <Modal title={editingInvestigationId ? 'Edit Investigation' : 'Add Investigation'} onClose={() => { setShowInvestigationForm(false); resetInvestigationForm(); }}>
          <form onSubmit={handleSaveInvestigation} className="space-y-4">
            <div>
              <label htmlFor="pd-inv-name" className="block text-sm font-medium text-slate-600 mb-1.5">Investigation Name *</label>
              <input id="pd-inv-name" name="invName" type="text" required value={invName} onChange={(e) => setInvName(e.target.value)} className="form-input" placeholder="e.g. Hemoglobin, Blood Sugar, Creatinine, Ultrasound..." />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="pd-inv-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date</label>
                <input id="pd-inv-date" name="invDate" type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} className="form-input" />
              </div>
              <div>
                <label htmlFor="pd-inv-value" className="block text-sm font-medium text-slate-600 mb-1.5">Value / Result</label>
                <input id="pd-inv-value" name="invValue" type="text" value={invValue} onChange={(e) => setInvValue(e.target.value)} className="form-input" placeholder="e.g. 14.2 g/dL, Positive, 120 mg/dL..." />
              </div>
            </div>
            <div>
              <label htmlFor="pd-inv-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <input id="pd-inv-notes" name="invNotes" type="text" value={invNotes} onChange={(e) => setInvNotes(e.target.value)} className="form-input" placeholder="Optional notes..." />
            </div>
            {editingInvestigationId && existingInvAttachments.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1.5">Existing Attachments</label>
                <div className="flex gap-2 flex-wrap mb-2">
                  {existingInvAttachments.map((path, i) => imageUrls[path] ? (
                    <img key={i} src={imageUrls[path]} alt={`Existing ${i}`} className="w-16 h-16 object-cover rounded-lg border border-slate-200" />
                  ) : null)}
                </div>
              </div>
            )}
            <div>
              <label htmlFor="pd-inv-attachments" className="block text-sm font-medium text-slate-600 mb-1.5 flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-slate-400" /> {editingInvestigationId ? 'Add More Attachments' : 'Attachments (lab panels, USG/CT/MRI/X-ray, histology scans...)'}
              </label>
              <input id="pd-inv-attachments" name="invAttachments" type="file" multiple accept="image/*" onChange={(e) => setInvAttachments(Array.from(e.target.files || []))} className="w-full text-sm text-slate-500 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-teal-50 file:text-teal-600 hover:file:bg-teal-100" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-teal-600 text-white rounded-lg font-medium hover:bg-teal-700 transition">
              {editingInvestigationId ? 'Update Investigation' : 'Save Investigation'}
            </button>
          </form>
        </Modal>
      )}

      {/* Vitals Form Modal */}
      {showVitalsForm && (
        <Modal title={editingVitalsId ? 'Edit Vitals Reading' : 'Add Vitals Reading'} onClose={() => { setShowVitalsForm(false); resetVitalsForm(); }}>
          <form onSubmit={handleSaveVitals} className="space-y-4">
            <div>
              <label htmlFor="pd-v-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date *</label>
              <input id="pd-v-date" name="vDate" type="date" required value={vDate} onChange={(e) => setVDate(e.target.value)} className="form-input" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="pd-v-bp-sys" className="block text-sm font-medium text-slate-600 mb-1.5">BP Systolic</label>
                <input id="pd-v-bp-sys" name="vBpSys" type="number" value={vBpSys} onChange={(e) => setVBpSys(e.target.value)} className="form-input" placeholder="e.g. 120" />
              </div>
              <div>
                <label htmlFor="pd-v-bp-dia" className="block text-sm font-medium text-slate-600 mb-1.5">BP Diastolic</label>
                <input id="pd-v-bp-dia" name="vBpDia" type="number" value={vBpDia} onChange={(e) => setVBpDia(e.target.value)} className="form-input" placeholder="e.g. 80" />
              </div>
              <div>
                <label htmlFor="pd-v-pulse" className="block text-sm font-medium text-slate-600 mb-1.5">Pulse (/min)</label>
                <input id="pd-v-pulse" name="vPulse" type="number" value={vPulse} onChange={(e) => setVPulse(e.target.value)} className="form-input" />
              </div>
              <div>
                <label htmlFor="pd-v-temp" className="block text-sm font-medium text-slate-600 mb-1.5">Temperature (°F)</label>
                <input id="pd-v-temp" name="vTemp" type="number" step="0.1" value={vTemp} onChange={(e) => setVTemp(e.target.value)} className="form-input" />
              </div>
              <div>
                <label htmlFor="pd-v-spo2" className="block text-sm font-medium text-slate-600 mb-1.5">SpO2 (%)</label>
                <input id="pd-v-spo2" name="vSpo2" type="number" value={vSpo2} onChange={(e) => setVSpo2(e.target.value)} className="form-input" />
              </div>
              <div>
                <label htmlFor="pd-v-rr" className="block text-sm font-medium text-slate-600 mb-1.5">Respiratory Rate (/min)</label>
                <input id="pd-v-rr" name="vRR" type="number" value={vRR} onChange={(e) => setVRR(e.target.value)} className="form-input" />
              </div>
            </div>
            <div>
              <label htmlFor="pd-v-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <input id="pd-v-notes" name="vNotes" type="text" value={vNotes} onChange={(e) => setVNotes(e.target.value)} className="form-input" placeholder="Optional notes..." />
            </div>
            <p className="text-xs text-slate-400">All fields optional — record only what you've measured.</p>
            <button type="submit" className="w-full py-2.5 bg-rose-600 text-white rounded-lg font-medium hover:bg-rose-700 transition">
              {editingVitalsId ? 'Update Vitals' : 'Save Vitals'}
            </button>
          </form>
        </Modal>
      )}

      {gallery && <ImageGallery images={gallery.images} startIndex={gallery.start} onClose={() => setGallery(null)} />}
      {doc && <PatientDocModal doc={doc} patient={patient} surgeries={surgeries} followUps={followUps} onClose={() => setDoc(null)} onSaved={load} />}

      {newAttendanceId && (
        <PresentDutyPrompt
          attendanceId={newAttendanceId}
          hospitalId={patient.hospital_id}
          hospitalName={patient.hospital?.name}
          onClose={() => setNewAttendanceId(null)}
        />
      )}
    </div>
  );
}

function SectionCard({ icon: Icon, iconColor, title, onAdd, addLabel, extraButton, children }: {
  icon: typeof Activity; iconColor: string; title: string;
  onAdd: () => void; addLabel: string; extraButton?: React.ReactNode; children: React.ReactNode;
}) {
  const btnColor = iconColor.includes('sky') ? 'text-sky-600 hover:text-sky-700'
    : iconColor.includes('violet') ? 'text-violet-600 hover:text-violet-700'
    : iconColor.includes('emerald') ? 'text-emerald-600 hover:text-emerald-700'
    : iconColor.includes('teal') ? 'text-teal-600 hover:text-teal-700'
    : iconColor.includes('rose') ? 'text-rose-600 hover:text-rose-700'
    : 'text-slate-600 hover:text-slate-700';
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Icon className={`w-4 h-4 ${iconColor}`} />
          <h2 className="font-semibold text-slate-700">{title}</h2>
        </div>
        <div className="flex items-center gap-3">
          {extraButton}
          <button onClick={onAdd} className={`flex items-center gap-1.5 text-sm font-medium ${btnColor}`}>
            <Plus className="w-4 h-4" /> {addLabel}
          </button>
        </div>
      </div>
      {children}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
