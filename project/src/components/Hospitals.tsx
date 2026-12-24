import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { moveToBin, binParts } from '@/lib/recycleBin';
import { useAuth } from '@/lib/auth';
import { Hospital, MonthlyEntry, Attendance, Patient, ClassEntry, Payment, RevenueTransaction, Surgery, GovHoliday } from '@/lib/types';
import { formatDate, uploadImage, getImageUrl, ensurePresentAttendance, todayLocalDateStr, monthRangeLocal, isSurgicalCase } from '@/lib/helpers';
import { getColSummary, redeemableOn } from '@/lib/col';
import { buildColContext, fetchGovHolidays } from '@/lib/holidays';
import { buildHospitalSummaries, LEAVE_BREAKDOWN_KEYS } from '@/lib/hospitalSummary';
import { AttendanceChoiceState, defaultAttendanceChoiceState, validateAttendanceChoice, buildAttendanceFields, syncAutoPdo } from '@/lib/attendance';
import {
  Building2, Plus, Trash2, X, Calendar, Pencil, Clock, Search,
  UserRound, Stethoscope, ArrowRight, GraduationCap, Upload, Download, ArrowLeft, ChevronLeft, ChevronRight, Award, Landmark, CalendarCheck2,
} from 'lucide-react';
import PatientForm from './PatientForm';
import PatientRegistrationWizard from './PatientRegistrationWizard';
import SurgicalCaseForm from './SurgicalCaseForm';
import HospitalDailyTable from './HospitalDailyTable';
import EditDayModal from './EditDayModal';
import AttendanceStatusPicker from './AttendanceStatusPicker';
import PresentDutyPrompt from './PresentDutyPrompt';
import GovHolidays from './GovHolidays';
import MissingDaysModal from './MissingDaysModal';
import LeaveBalance from './LeaveBalance';
import ClassCalendar from './ClassCalendar';
import ProcedureCountsInput from './ProcedureCountsInput';
import HospitalPayFields from './HospitalPayFields';
import HospitalCalendar from './HospitalCalendar';
import HospitalLocationModal from './HospitalLocationModal';
import { NAV_EVENT, NEW_PATIENT_PRESET_KEY, OPEN_NEW_PATIENT_KEY, takeNavPayload, takeNavRequest } from '@/lib/navigation';
import type { WizardPreset } from './PatientRegistrationWizard';
import { earlierPptsForTopic } from '@/lib/pptMatch';
import { DEFAULT_PAY_FORM, PayForm, payError, payFormFromHospital, payFormPayload } from '@/lib/payForm';
import { emptyProcedureCounts, procedureCountsPayload, validateProcedureCounts, friendlyCountError } from '@/lib/procedureCounts';
import { useUserSettings } from '@/lib/leaveBalance';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function Hospitals() {
  const { user } = useAuth();
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [entries, setEntries] = useState<MonthlyEntry[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const userSettings = useUserSettings();
  const [classView, setClassView] = useState<'list' | 'calendar'>('list');
  const [patients, setPatients] = useState<Patient[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [revenueTransactions, setRevenueTransactions] = useState<RevenueTransaction[]>([]);
  const [surgeries, setSurgeries] = useState<Surgery[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [showEntry, setShowEntry] = useState(false);
  const [showAttendance, setShowAttendance] = useState(false);
  const [name, setName] = useState('');
  const [isGovernment, setIsGovernment] = useState(false);
  const [payForm, setPayForm] = useState<PayForm>(DEFAULT_PAY_FORM);
  const [locationHospital, setLocationHospital] = useState<Hospital | null>(null);
  const [wizardPreset, setWizardPreset] = useState<WizardPreset | null>(null);
  const [calendarHospital, setCalendarHospital] = useState<Hospital | null>(null);
  const [payEdit, setPayEdit] = useState<{ hospital: Hospital; form: PayForm; error: string | null } | null>(null);
  const [showMissing, setShowMissing] = useState(false);
  const [holidays, setHolidays] = useState<GovHoliday[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Layer 1 (hospital metric cards) / Layer 2 (date-wise drill-down)
  const [level, setLevel] = useState<'cards' | 'detail'>('cards');
  const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(null);
  const [editDayModal, setEditDayModal] = useState<{ hospitalId: string; hospitalName: string; date: string } | null>(null);
  const [newAttendance, setNewAttendance] = useState<{ id: string; hospitalId: string } | null>(null);
  const now = new Date();
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());

  // OP/IP patient entry
  const [patientSearch, setPatientSearch] = useState('');
  const [showPatientForm, setShowPatientForm] = useState(false);
  const [entryPatientType, setEntryPatientType] = useState<'op' | 'ip'>('op');
  const [entryHospitalId, setEntryHospitalId] = useState('');
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);

  // Classes / Teaching — academic scheduler + presentation repository
  const [classes, setClasses] = useState<ClassEntry[]>([]);
  const [classSearch, setClassSearch] = useState('');
  const [classPptUrls, setClassPptUrls] = useState<Record<string, string>>({});
  const [showClassForm, setShowClassForm] = useState(false);
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [cHospital, setCHospital] = useState('');
  const [cDate, setCDate] = useState(new Date().toISOString().split('T')[0]);
  const [cTime, setCTime] = useState('');
  const [cType, setCType] = useState('');
  const [cAudience, setCAudience] = useState('');
  const [cTopic, setCTopic] = useState('');
  const [cLocation, setCLocation] = useState('');
  const [cPresenter, setCPresenter] = useState('');
  const [cCategory, setCCategory] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cPptFiles, setCPptFiles] = useState<File[]>([]);
  const [cExistingPptPaths, setCExistingPptPaths] = useState<string[]>([]);
  const [cSaving, setCSaving] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  // Attendance form
  const [attHospital, setAttHospital] = useState('');
  const [attDate, setAttDate] = useState(new Date().toISOString().split('T')[0]);
  const [attState, setAttState] = useState<AttendanceChoiceState>(defaultAttendanceChoiceState());
  const [attNotes, setAttNotes] = useState('');
  const [attError, setAttError] = useState<string | null>(null);

  const colContext = useMemo(() => buildColContext(holidays, hospitals), [holidays, hospitals]);

  // COL credits are hospital-strict: a credit earned at hospital A can only
  // be redeemed at hospital A, so this is scoped to whichever hospital is
  // currently selected in the attendance form, judged as of the form's date.
  const colSummary = useMemo(
    () => getColSummary(attendance, attHospital || undefined, { context: colContext, asOf: attDate }),
    [attendance, attHospital, colContext, attDate]
  );
  const attHolidayName = attHospital && colContext.governmentHospitalIds.has(attHospital) ? colContext.holidayNameOn(attDate) : null;

  // Entry form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [eHospital, setEHospital] = useState('');
  const [eDate, setEDate] = useState(new Date().toISOString().split('T')[0]);
  const [eOp, setEOp] = useState('');
  const [eOpinion, setEOpinion] = useState('');
  const [eFeesGen, setEFeesGen] = useState('');
  const [eFeesRec, setEFeesRec] = useState('');
  const [eNotes, setENotes] = useState('');
  const [eProcs, setEProcs] = useState(emptyProcedureCounts());

  const load = async () => {
    const [{ data: h }, { data: me }, { data: att }, { data: pts }, { data: cls }, { data: pay }, { data: sur }, { data: rt }, hol] = await Promise.all([
      supabase.from('hospitals').select('*').order('name'),
      supabase.from('monthly_entries').select('*, hospital:hospitals(*)').order('entry_date', { ascending: false }),
      supabase.from('attendance').select('*, hospital:hospitals(*)').order('attendance_date', { ascending: false }),
      supabase.from('patients').select('*, hospital:hospitals(*)').order('created_at', { ascending: false }),
      supabase.from('classes').select('*, hospital:hospitals(*)').order('class_date', { ascending: false }),
      supabase.from('payments').select('*, patient:patients(*)'),
      supabase.from('surgeries').select('*'),
      supabase.from('revenue_transactions').select('*, hospital:hospitals(*)'),
      fetchGovHolidays(),
    ]);
    setHospitals(h || []);
    setHolidays(hol);
    setEntries(me || []);
    setAttendance(att || []);
    setPatients(pts || []);
    setClasses(cls || []);
    setPayments(pay || []);
    setSurgeries(sur || []);
    setRevenueTransactions(rt || []);
    setLoading(false);

    const pptPaths = new Set<string>();
    (cls || []).forEach((c) => {
      (c.ppt_paths || []).forEach((p: string) => pptPaths.add(p));
      if (c.ppt_path) pptPaths.add(c.ppt_path);
    });
    const urlMap: Record<string, string> = {};
    for (const path of pptPaths) {
      const url = await getImageUrl(path);
      if (url) urlMap[path] = url;
    }
    setClassPptUrls(urlMap);
  };

  useEffect(() => { load(); }, []);
  // Dashboard "New patient" opens the registration form straight away.
  useEffect(() => {
    const check = () => {
      const preset = takeNavPayload<WizardPreset>(NEW_PATIENT_PRESET_KEY);
      if (preset) { setWizardPreset(preset); setEditingPatient(null); setEntryHospitalId(''); setShowPatientForm(true); return; }
      if (takeNavRequest(OPEN_NEW_PATIENT_KEY)) { setWizardPreset(null); setEditingPatient(null); setEntryHospitalId(''); setShowPatientForm(true); }
    };
    check();
    window.addEventListener(NAV_EVENT, check);
    return () => window.removeEventListener(NAV_EVENT, check);
  }, []);

  const resetEntryForm = () => {
    setEditingId(null);
    setEHospital(''); setEDate(new Date().toISOString().split('T')[0]);
    setEOp(''); setEOpinion(''); setEFeesGen(''); setEFeesRec(''); setENotes(''); setEProcs(emptyProcedureCounts());
    setError(null);
  };


  const handleAddHospital = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return;
    const base = isGovernment ? { name: name.trim(), is_government: true } : { name: name.trim() };
    const payChanged = isGovernment || JSON.stringify(payForm) !== JSON.stringify(DEFAULT_PAY_FORM);
    const { error } = await supabase.from('hospitals').insert(payChanged ? { ...base, ...payFormPayload(payForm, isGovernment) } : base);
    if (error) { setError(error.message.includes('is_government') ? 'Government hospitals need the database update first — see the setup instructions.' : payError(error.message)); return; }
    setName('');
    setIsGovernment(false);
    setPayForm(DEFAULT_PAY_FORM);
    setShowAdd(false);
    load();
  };

  const toggleGovernment = async (h: Hospital) => {
    const { error } = await supabase.from('hospitals').update({ is_government: !h.is_government }).eq('id', h.id);
    if (error) { alert(error.message.includes('is_government') ? 'Run the database update in Supabase first to enable government hospitals.' : error.message); return; }
    load();
  };

  const savePay = async () => {
    if (!payEdit) return;
    const h = payEdit.hospital;
    const { error } = await supabase.from('hospitals').update(payFormPayload(payEdit.form, !!h.is_government)).eq('id', h.id);
    if (error) { setPayEdit({ ...payEdit, error: payError(error.message) }); return; }
    setPayEdit(null);
    load();
  };

  const handleDeleteHospital = async (id: string) => {
    if (!confirm('Delete this hospital? All records under it will also be removed.')) return;
    await supabase.from('hospitals').delete().eq('id', id);
    load();
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!eHospital) { setError('Please select a hospital.'); return; }
    const procErr = validateProcedureCounts(eProcs);
    if (procErr) { setError(procErr); return; }
    const payload = {
      hospital_id: eHospital,
      entry_date: eDate,
      month: eDate.substring(0, 7) + '-01',
      op_patients: parseInt(eOp) || 0,
      opinion_patients: parseInt(eOpinion) || 0,
      fees_generated: parseFloat(eFeesGen) || 0,
      fees_received: parseFloat(eFeesRec) || 0,
      notes: eNotes,
      ...procedureCountsPayload(eProcs, false),
    };
    if (editingId) {
      const { error } = await supabase.from('monthly_entries').update(payload).eq('id', editingId);
      if (error) { setError(friendlyCountError(error.message)); return; }
    } else {
      const { error } = await supabase.from('monthly_entries').upsert(payload, {
        onConflict: 'hospital_id,entry_date',
      });
      if (error) { setError(friendlyCountError(error.message)); return; }
    }
    if (user) {
      const { created, id } = await ensurePresentAttendance(user.id, eHospital, eDate);
      if (created && id) setNewAttendance({ id, hospitalId: eHospital });
    }
    setShowEntry(false);
    resetEntryForm();
    load();
  };


  const resetAttendanceForm = () => {
    setAttHospital(''); setAttDate(new Date().toISOString().split('T')[0]);
    setAttState(defaultAttendanceChoiceState()); setAttNotes('');
    setAttError(null);
  };

  const handleSaveAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttError(null);
    if (!attHospital) { setAttError('Please select a hospital.'); return; }
    const attIsGov = colContext.governmentHospitalIds.has(attHospital);
    const validationError = validateAttendanceChoice(attState, attIsGov);
    if (validationError) { setAttError(validationError); return; }
    if (!user) { setAttError('You must be signed in to add attendance.'); return; }

    // Only one attendance record per hospital+date is allowed — if one
    // already exists (e.g. auto-marked Present from logging a patient
    // visit earlier that day), confirm before this save overwrites it.
    const { data: existing } = await supabase
      .from('attendance')
      .select('id')
      .eq('hospital_id', attHospital)
      .eq('attendance_date', attDate)
      .maybeSingle();
    if (existing && !confirm('A record already exists for this hospital on this date. Replace it with this entry?')) return;

    const attFields = buildAttendanceFields(attState);
    const payload = {
      user_id: user.id,
      hospital_id: attHospital,
      attendance_date: attDate,
      ...attFields,
      notes: attNotes,
    };
    const { error } = await supabase.from('attendance').upsert(payload, { onConflict: 'user_id,hospital_id,attendance_date' });
    if (error) {
      setAttError(error.code === '23505'
        ? 'That COL credit date is already redeemed by another leave entry.'
        : error.message);
      return;
    }
    await syncAutoPdo(user.id, attHospital, attDate, attFields, attIsGov);
    setShowAttendance(false);
    resetAttendanceForm();
    load();
  };


  const handleDeleteDay = async (hospitalId: string, date: string) => {
    if (!confirm(`Delete all daily-entry and attendance records for ${formatDate(date)}? You can undo this, or restore it from the Recycle bin for 30 days.`)) return;
    const { error: binErr } = await moveToBin('day', `${hospitals.find((h) => h.id === hospitalId)?.name || 'Hospital'} — ${formatDate(date)}`, binParts.day(hospitalId, date));
    if (binErr) { alert(binErr); return; }
    load();
  };

  const openHospitalDetail = (hospitalId: string) => { setSelectedHospitalId(hospitalId); setLevel('detail'); };

  const goToPrevMonth = () => {
    if (selectedMonth === 0) { setSelectedMonth(11); setSelectedYear(selectedYear - 1); } else { setSelectedMonth(selectedMonth - 1); }
  };
  const goToNextMonth = () => {
    if (selectedMonth === 11) { setSelectedMonth(0); setSelectedYear(selectedYear + 1); } else { setSelectedMonth(selectedMonth + 1); }
  };
  const isCurrentMonth = selectedYear === now.getFullYear() && selectedMonth === now.getMonth();
  const goToCurrentMonth = () => { setSelectedMonth(now.getMonth()); setSelectedYear(now.getFullYear()); };

  const resetClassForm = () => {
    setEditingClassId(null);
    setCHospital(''); setCDate(new Date().toISOString().split('T')[0]); setCTime('');
    setCType(''); setCAudience(''); setCTopic(''); setCLocation(''); setCPresenter(''); setCCategory(''); setCNotes('');
    setCPptFiles([]); setCExistingPptPaths([]); setCError(null);
  };

  const openEditClass = (c: ClassEntry) => {
    setEditingClassId(c.id);
    setCHospital(c.hospital_id || '');
    setCDate(c.class_date ? c.class_date.substring(0, 10) : new Date().toISOString().split('T')[0]);
    setCTime(c.class_time || '');
    setCType(c.class_type || '');
    setCAudience(c.audience || '');
    setCTopic(c.topic || '');
    setCLocation(c.location || '');
    setCPresenter(c.presenter || '');
    setCCategory(c.category || '');
    setCNotes(c.notes || '');
    setCPptFiles([]);
    setCExistingPptPaths(c.ppt_paths && c.ppt_paths.length > 0 ? c.ppt_paths : (c.ppt_path ? [c.ppt_path] : []));
    setCError(null);
    setShowClassForm(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCSaving(true);
    setCError(null);

    const pptPaths = [...cExistingPptPaths];
    for (const file of cPptFiles) {
      const path = await uploadImage(file, user.id, 'class-ppt');
      if (path) pptPaths.push(path);
    }

    const payload: Record<string, unknown> = {
      hospital_id: cHospital || null,
      class_date: cDate || null,
      class_time: cTime,
      class_type: cType,
      audience: cAudience,
      topic: cTopic,
      location: cLocation,
      presenter: cPresenter,
      category: cCategory,
      notes: cNotes,
      ppt_paths: pptPaths,
      ppt_path: pptPaths[0] || null,
    };

    if (editingClassId) {
      const { error } = await supabase.from('classes').update(payload).eq('id', editingClassId);
      if (error) { setCError(error.message); setCSaving(false); return; }
    } else {
      const { error } = await supabase.from('classes').insert({ ...payload, user_id: user.id });
      if (error) { setCError(error.message); setCSaving(false); return; }
    }
    setCSaving(false);
    setShowClassForm(false);
    resetClassForm();
    load();
  };

  const handleDeleteClass = async (id: string) => {
    const { error: binErr } = await moveToBin('class', 'Class entry', binParts.row('classes', id));
    if (binErr) { alert(binErr); return; }
    load();
  };

  const { start: monthStart, end: monthEnd } = monthRangeLocal(selectedYear, selectedMonth);
  const todayStr = todayLocalDateStr(now);

  const hospitalSummary = buildHospitalSummaries({
    hospitals, patients, payments, surgeries, monthlyEntries: entries, revenueTransactions, attendance,
    rangeStart: monthStart, rangeEnd: monthEnd, todayStr, colContext,
  });
  const selectedHospitalSummary = hospitalSummary.find((hs) => hs.hospital.id === selectedHospitalId) || null;

  const matchedPatients = patientSearch.trim().length >= 2
    ? patients.filter((p) => {
        const q = patientSearch.toLowerCase();
        return (
          p.patient_name.toLowerCase().includes(q) ||
          p.unique_id.toLowerCase().includes(q) ||
          (p.mobile_number || '').toLowerCase().includes(q)
        );
      }).slice(0, 8)
    : [];

  const filteredClasses = classSearch.trim().length === 0
    ? classes
    : classes.filter((c) => {
        const q = classSearch.toLowerCase();
        return (
          (c.topic || '').toLowerCase().includes(q) ||
          (c.class_type || '').toLowerCase().includes(q) ||
          (c.category || '').toLowerCase().includes(q) ||
          (c.presenter || '').toLowerCase().includes(q) ||
          (c.audience || '').toLowerCase().includes(q) ||
          (c.hospital?.name || '').toLowerCase().includes(q)
        );
      });

  const openNewEntry = (type: 'op' | 'ip') => {
    setEntryPatientType(type);
    setEntryHospitalId('');
    setEditingPatient(null);
    setShowPatientForm(true);
  };

  const openFollowUp = (p: Patient) => {
    setEditingPatient(p);
    setShowPatientForm(true);
  };

  if (showPatientForm) {
    if (!editingPatient) {
      return (
        <PatientRegistrationWizard
          hospitals={hospitals}
          defaultHospitalId={entryHospitalId || undefined}
          onDone={() => {
            setShowPatientForm(false); setWizardPreset(null);
            setPatientSearch('');
            load();
          }}
          onCancel={() => { setShowPatientForm(false); setWizardPreset(null); }}
          onFollowUp={(p) => setEditingPatient(p)}
          preset={wizardPreset}
        />
      );
    }
    if (isSurgicalCase(editingPatient)) {
      return (
        <SurgicalCaseForm
          hospitals={hospitals}
          editPatient={editingPatient}
          onDone={() => {
            setShowPatientForm(false);
            setEditingPatient(null);
            setPatientSearch('');
            load();
          }}
          onCancel={() => {
            setShowPatientForm(false);
            setEditingPatient(null);
          }}
        />
      );
    }
    return (
      <PatientForm
        hospitals={hospitals}
        editPatient={editingPatient}
        defaultHospitalId={entryHospitalId || undefined}
        defaultPatientType={entryPatientType}
        onDone={() => {
          setShowPatientForm(false);
          setEditingPatient(null);
          setPatientSearch('');
          load();
        }}
        onCancel={() => {
          setShowPatientForm(false);
          setEditingPatient(null);
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="page-title">Hospitals</h1>
          <p className="page-subtitle">Attendance, daily entries, government holidays and COL</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={() => { resetAttendanceForm(); setShowAttendance(true); }}
            disabled={hospitals.length === 0}
            className="btn-primary bg-emerald-600 hover:bg-emerald-700"
          >
            <Clock className="w-4 h-4" />
            Add Attendance
          </button>
          <button onClick={() => setShowMissing(true)} disabled={hospitals.length === 0} className="btn-secondary">
            <CalendarCheck2 className="w-4 h-4" />
            Fill missing days
          </button>
          <button
            onClick={() => { resetEntryForm(); setShowEntry(true); }}
            disabled={hospitals.length === 0}
            className="btn-secondary"
          >
            <Calendar className="w-4 h-4" />
            Daily Entry
          </button>
          <button onClick={() => setShowAdd(true)} className="btn-secondary">
            <Plus className="w-4 h-4" />
            Hospital
          </button>
        </div>
      </div>

      {/* OP / IP Patient Entry */}
      <div className="card p-5">
        <div className="flex items-center gap-2 mb-1">
          <Search className="w-4 h-4 text-sky-500" />
          <h2 className="font-semibold text-slate-700">OP / IP Patient Entry</h2>
        </div>
        <p className="text-xs text-slate-400 mb-4">
          Search first to avoid duplicate records — if the patient already exists, add their follow-up under the same unique ID instead of creating a new one.
        </p>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            id="hosp-patient-search"
            name="patientSearch"
            aria-label="Search existing patient by name, phone, or unique ID"
            type="text"
            value={patientSearch}
            onChange={(e) => setPatientSearch(e.target.value)}
            placeholder="Search existing patient by name, phone, or unique ID..."
            className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        {patientSearch.trim().length >= 2 && (
          <div className="mb-4">
            {matchedPatients.length === 0 ? (
              <p className="text-sm text-slate-400 py-2">No existing patient matches — use the buttons below to create a new entry.</p>
            ) : (
              <div className="space-y-2">
                {matchedPatients.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => openFollowUp(p)}
                    className="w-full flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-100 bg-slate-50 hover:border-sky-300 hover:bg-sky-50 transition text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${p.patient_type === 'ip' ? 'bg-violet-100 text-violet-600' : 'bg-sky-100 text-sky-600'}`}>
                        {p.patient_type === 'ip' ? <Stethoscope className="w-4 h-4" /> : <UserRound className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-700 truncate">{p.patient_name} <span className="text-xs font-mono text-slate-400">({p.unique_id})</span></p>
                        <p className="text-xs text-slate-400 truncate">{p.hospital?.name || '—'} {p.mobile_number ? `· ${p.mobile_number}` : ''}</p>
                      </div>
                    </div>
                    <span className="flex items-center gap-1 text-xs font-medium text-sky-600 flex-shrink-0">
                      Add follow-up <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => openNewEntry('op')}
            disabled={hospitals.length === 0}
            className="flex items-center gap-3 p-4 rounded-xl border-2 border-sky-200 hover:border-sky-400 hover:bg-sky-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="w-10 h-10 rounded-lg bg-sky-100 text-sky-600 flex items-center justify-center"><UserRound className="w-5 h-5" /></div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-700">New OP Entry</p>
              <p className="text-xs text-slate-400">Demographics, ID, prescription, investigations</p>
            </div>
          </button>
          <button
            onClick={() => openNewEntry('ip')}
            disabled={hospitals.length === 0}
            className="flex items-center gap-3 p-4 rounded-xl border-2 border-violet-200 hover:border-violet-400 hover:bg-violet-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <div className="w-10 h-10 rounded-lg bg-violet-100 text-violet-600 flex items-center justify-center"><Stethoscope className="w-5 h-5" /></div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-700">New IP Entry</p>
              <p className="text-xs text-slate-400">All OP fields, plus admission &amp; discharge dates</p>
            </div>
          </button>
        </div>
        {hospitals.length === 0 && (
          <p className="text-xs text-amber-600 mt-3">Add a hospital first to enable patient entry.</p>
        )}
      </div>

      {/* Classes / Teaching — academic scheduler + presentation repository */}
      <div className="card p-5">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-violet-500" />
            <h2 className="font-semibold text-slate-700">Classes / Teaching</h2>
          </div>
          <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="tablist" aria-label="Class view">
            {(['list', 'calendar'] as const).map((v) => (
              <button key={v} role="tab" aria-selected={classView === v} onClick={() => setClassView(v)} className={`px-2.5 py-1 rounded-md capitalize transition ${classView === v ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{v}</button>
            ))}
          </div>
          <button
            onClick={() => { resetClassForm(); setShowClassForm(true); }}
            className="flex items-center gap-1.5 text-xs font-medium text-violet-600 bg-violet-50 hover:bg-violet-100 px-3 py-1.5 rounded-lg transition"
          >
            <Plus className="w-3.5 h-3.5" /> Add Class
          </button>
          </div>
        </div>
        {classView === 'calendar' && user ? (
          <ClassCalendar classes={classes} userId={user.id} onEdit={openEditClass} onChanged={load} />
        ) : (<>
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={classSearch}
            onChange={(e) => setClassSearch(e.target.value)}
            placeholder="Search by topic, type, category, presenter, audience..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-500"
          />
        </div>
        {filteredClasses.length === 0 ? (
          <p className="text-sm text-slate-400 py-4 text-center">{classes.length === 0 ? 'No classes logged yet.' : 'No classes match your search.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs text-slate-500 uppercase tracking-wide">
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Hospital</th>
                  <th className="px-3 py-2 font-medium">Type</th>
                  <th className="px-3 py-2 font-medium">Topic</th>
                  <th className="px-3 py-2 font-medium">Presenter</th>
                  <th className="px-3 py-2 font-medium">Location</th>
                  <th className="px-3 py-2 font-medium">Files</th>
                  <th className="px-3 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {filteredClasses.map((c) => {
                  const files = c.ppt_paths && c.ppt_paths.length > 0 ? c.ppt_paths : (c.ppt_path ? [c.ppt_path] : []);
                  return (
                    <tr key={c.id} className="border-b border-slate-50 hover:bg-slate-50 transition group">
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{formatDate(c.class_date)}{c.class_time ? ` · ${c.class_time}` : ''}</td>
                      <td className="px-3 py-2.5 text-slate-600">{c.hospital?.name || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{c.class_type || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-700 font-medium">{c.topic || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{c.presenter || '—'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{c.location || '—'}</td>
                      <td className="px-3 py-2.5">
                        {files.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-col gap-1">
                            {files.map((path, i) => classPptUrls[path] ? (
                              <a key={path} href={classPptUrls[path]} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-violet-600 hover:text-violet-700 transition text-xs">
                                <Download className="w-3 h-3" /> File {i + 1}
                              </a>
                            ) : null)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition">
                          <button onClick={() => openEditClass(c)} className="text-slate-300 hover:text-sky-500 transition p-1">
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => handleDeleteClass(c.id)} className="text-slate-300 hover:text-red-500 transition p-1">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        </>)}
      </div>

      {/* Layer 1 / Layer 2: Hospital-wise attendance & activity */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          {level === 'detail' && (
            <button onClick={() => { setLevel('cards'); setSelectedHospitalId(null); }} className="p-2 rounded-lg hover:bg-slate-100 transition">
              <ArrowLeft className="w-5 h-5 text-slate-500" />
            </button>
          )}
          <div>
            <h2 className="font-semibold text-slate-800">
              {level === 'cards' ? 'Hospital-wise Attendance' : selectedHospitalSummary?.hospital.name || 'Hospital'}
            </h2>
            <p className="text-slate-400 text-xs mt-0.5">
              {level === 'cards' ? 'Duty days, 24-hour duties, leaves and COL — click a hospital for the date-wise log' : `Date-wise log — ${MONTHS[selectedMonth]} ${selectedYear}`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2">
          <button onClick={goToPrevMonth} className="p-1 rounded-lg hover:bg-slate-100 transition"><ChevronLeft className="w-4 h-4 text-slate-500" /></button>
          <select value={selectedMonth} onChange={(e) => setSelectedMonth(parseInt(e.target.value))} className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer">
            {MONTHS.map((m, i) => <option key={m} value={i}>{m}</option>)}
          </select>
          <select value={selectedYear} onChange={(e) => setSelectedYear(parseInt(e.target.value))} className="text-sm font-medium text-slate-700 bg-transparent focus:outline-none cursor-pointer">
            {[selectedYear - 1, selectedYear, selectedYear + 1].filter((y) => y <= now.getFullYear() + 1).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={goToNextMonth} className="p-1 rounded-lg hover:bg-slate-100 transition"><ChevronRight className="w-4 h-4 text-slate-500" /></button>
          {!isCurrentMonth && (
            <button onClick={goToCurrentMonth} className="ml-1 text-xs font-medium text-sky-600 hover:text-sky-700 px-2 py-1 rounded-lg hover:bg-sky-50 transition">Today</button>
          )}
        </div>
      </div>

      {level === 'cards' && (
        loading ? (
          <div className="flex items-center justify-center h-40">
            <div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
          </div>
        ) : hospitals.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center">
            <Building2 className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="text-slate-500">No hospitals added yet. Add one to get started.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {hospitalSummary.map((hs) => (
              <div key={hs.hospital.id} className="card card-hover p-5 group">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <button onClick={() => openHospitalDetail(hs.hospital.id)} className="flex items-center gap-2.5 text-left min-w-0">
                    <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${hs.hospital.is_government ? 'bg-amber-100 text-amber-600' : 'bg-emerald-100 text-emerald-600'}`}>
                      {hs.hospital.is_government ? <Landmark className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
                    </div>
                    <h3 className="font-semibold text-slate-800 truncate">{hs.hospital.name}</h3>
                  </button>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => toggleGovernment(hs.hospital)}
                      className={`text-[11px] font-semibold px-2 py-1 rounded-full transition ${hs.hospital.is_government ? 'bg-amber-100 text-amber-700 hover:bg-amber-200' : 'bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600'}`}
                      title={hs.hospital.is_government ? 'Government hospital — duty on government holidays earns COL. Click to unmark.' : 'Mark as government hospital'}
                    >
                      {hs.hospital.is_government ? 'Govt' : 'Private'}
                    </button>
                    <button
                      onClick={() => setCalendarHospital(hs.hospital)}
                      className="text-[11px] font-semibold px-2 py-1 rounded-full bg-violet-50 text-violet-700 hover:bg-violet-100 transition"
                      title="Calendar — enter one or several days"
                    >
                      Calendar
                    </button>
                    <button
                      onClick={() => setLocationHospital(hs.hospital)}
                      className={`text-[11px] font-semibold px-2 py-1 rounded-full transition ${hs.hospital.latitude != null ? 'bg-rose-50 text-rose-700 hover:bg-rose-100' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                      title={hs.hospital.latitude != null ? 'Location set — for Check in and entry / exit times' : 'Set location for Check in and entry / exit times'}
                    >
                      {hs.hospital.latitude != null ? 'Located' : 'Location'}
                    </button>
                    <button
                      onClick={() => setPayEdit({ hospital: hs.hospital, form: payFormFromHospital(hs.hospital), error: null })}
                      className="text-[11px] font-semibold px-2 py-1 rounded-full bg-sky-50 text-sky-700 hover:bg-sky-100 transition"
                      title="How this hospital pays you"
                    >
                      Pay
                    </button>
                    <button
                      onClick={() => handleDeleteHospital(hs.hospital.id)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-300 hover:text-red-500 transition"
                      title="Delete hospital"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <button onClick={() => openHospitalDetail(hs.hospital.id)} className="w-full text-left space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-2.5 rounded-lg bg-slate-50">
                      <p className="text-lg font-bold text-emerald-700">{hs.present}</p>
                      <p className="text-[10px] text-slate-400 uppercase">Duty Days</p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50">
                      <p className="text-lg font-bold text-sky-700">{hs.dutyCount}</p>
                      <p className="text-[10px] text-slate-400 uppercase">24-Hour Duties</p>
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium text-slate-400 uppercase mb-1.5">
                      Total Leaves ({LEAVE_BREAKDOWN_KEYS.reduce((s, k) => s + hs.leaveBreakdown[k.key], 0)})
                    </p>
                    <div className="grid grid-cols-6 gap-1 text-center">
                      {LEAVE_BREAKDOWN_KEYS.map((k) => (
                        <div key={k.key}>
                          <p className={`text-sm font-bold ${k.key === 'col' ? 'text-amber-700' : k.key === 'other' ? 'text-slate-600' : 'text-red-700'}`}>{hs.leaveBreakdown[k.key]}</p>
                          <p className="text-[9px] text-slate-400">{k.label}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700">
                      <Award className="w-3.5 h-3.5" /> COL: {hs.colAvailable} available{hs.colWasted > 0 ? ` · ${hs.colWasted} wasted` : ''}
                    </span>
                    {hs.missingEntryDates.length > 0 && (
                      <span className="text-xs text-red-600 font-medium">{hs.missingEntryDates.length} missing</span>
                    )}
                  </div>
                </button>
                <LeaveBalance
                  hospitalId={hs.hospital.id}
                  attendance={attendance}
                  quota={userSettings.settings.leaveQuotas?.[hs.hospital.id]}
                  isGovernment={!!hs.hospital.is_government}
                  available={userSettings.available}
                  onSave={(q) => userSettings.save({ ...userSettings.settings, leaveQuotas: { ...userSettings.settings.leaveQuotas, [hs.hospital.id]: q } })}
                />
              </div>
            ))}
          </div>
        )
      )}

      {level === 'cards' && user && (
        <GovHolidays holidays={holidays} userId={user.id} onChanged={load} />
      )}

      {level === 'detail' && selectedHospitalSummary && (
        <div className="space-y-4">
          {selectedHospitalSummary.colAvailable > 0 && (
            <span className="text-xs font-medium text-amber-700 bg-amber-50 px-3 py-1.5 rounded-full inline-flex items-center gap-1">
              <Award className="w-3.5 h-3.5" /> {selectedHospitalSummary.colAvailable} COL credit{selectedHospitalSummary.colAvailable !== 1 ? 's' : ''} available
            </span>
          )}
          <HospitalDailyTable
            rows={selectedHospitalSummary.days}
            onEditDate={(date) => setEditDayModal({ hospitalId: selectedHospitalSummary.hospital.id, hospitalName: selectedHospitalSummary.hospital.name, date })}
            onDeleteDate={(date) => handleDeleteDay(selectedHospitalSummary.hospital.id, date)}
          />
        </div>
      )}

      {showMissing && user && (
        <MissingDaysModal
          hospitals={hospitals}
          attendance={attendance}
          colContext={colContext}
          userId={user.id}
          onClose={() => setShowMissing(false)}
          onSaved={load}
        />
      )}

      {newAttendance && (
        <PresentDutyPrompt
          attendanceId={newAttendance.id}
          hospitalId={newAttendance.hospitalId}
          hospitalName={hospitals.find((h) => h.id === newAttendance.hospitalId)?.name}
          onClose={() => { setNewAttendance(null); load(); }}
        />
      )}

      {editDayModal && (
        <EditDayModal
          hospitalId={editDayModal.hospitalId}
          hospitalName={editDayModal.hospitalName}
          date={editDayModal.date}
          existingEntry={entries.find((me) => me.hospital_id === editDayModal.hospitalId && (me.entry_date || me.month).substring(0, 10) === editDayModal.date) || null}
          existingAttendance={attendance.find((a) => a.hospital_id === editDayModal.hospitalId && a.attendance_date === editDayModal.date) || null}
          attendance={attendance}
          colContext={colContext}
          userId={user!.id}
          onClose={() => setEditDayModal(null)}
          onSaved={() => { setEditDayModal(null); load(); }}
        />
      )}

      {/* Add Hospital Modal */}
      {showAdd && (
        <Modal title="Add Hospital" onClose={() => setShowAdd(false)}>
          <form onSubmit={handleAddHospital} className="space-y-4">
            <div>
              <label htmlFor="hosp-name" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital Name</label>
              <input
                id="hosp-name"
                name="hospitalName"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="form-input"
                placeholder="e.g. City Medical Center"
                autoFocus
              />
            </div>
            <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50 transition">
              <input type="checkbox" checked={isGovernment} onChange={(e) => setIsGovernment(e.target.checked)} className="mt-0.5 w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500" />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-medium text-slate-700"><Landmark className="w-4 h-4 text-amber-500" /> Government hospital</span>
                <span className="block text-xs text-slate-400 mt-0.5">Duty here on a government holiday (incl. second Saturdays) earns COL automatically.</span>
              </span>
            </label>
            <HospitalPayFields idPrefix="add-hosp" value={payForm} onChange={setPayForm} isGovernment={isGovernment} />
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition">
              Add Hospital
            </button>
          </form>
        </Modal>
      )}

      {calendarHospital && user && (
        <HospitalCalendar hospital={calendarHospital} hospitals={hospitals} attendance={attendance} entries={entries} colContext={colContext}
          userId={user.id} onClose={() => setCalendarHospital(null)} onSaved={load} />
      )}

      {locationHospital && user && (
        <HospitalLocationModal hospital={locationHospital} userId={user.id} onClose={() => setLocationHospital(null)} onSaved={load} />
      )}

      {payEdit && (
        <Modal title={`Pay — ${payEdit.hospital.name}`} onClose={() => setPayEdit(null)}>
          <div className="space-y-4">
            <HospitalPayFields idPrefix="edit-hosp" value={payEdit.form} onChange={(form) => setPayEdit({ ...payEdit, form })} isGovernment={!!payEdit.hospital.is_government} />
            {payEdit.error && <p className="text-sm text-red-600">{payEdit.error}</p>}
            <button onClick={savePay} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition">Save</button>
          </div>
        </Modal>
      )}

      {/* Add/Edit Daily Entry Modal */}
      {showEntry && (
        <Modal title={editingId ? 'Edit Daily Entry' : 'Add Daily Entry'} onClose={() => { setShowEntry(false); resetEntryForm(); }}>
          <form onSubmit={handleSaveEntry} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="entry-hospital" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital *</label>
                <select
                  id="entry-hospital"
                  name="hospital"
                  required
                  value={eHospital}
                  onChange={(e) => setEHospital(e.target.value)}
                  className="form-input bg-white"
                >
                  <option value="">Select...</option>
                  {hospitals.map((h) => (
                    <option key={h.id} value={h.id}>{h.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="entry-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date *</label>
                <input
                  id="entry-date"
                  name="entryDate"
                  type="date"
                  required
                  value={eDate}
                  onChange={(e) => setEDate(e.target.value)}
                  className="form-input"
                />
              </div>
              <div>
                <label htmlFor="entry-op" className="block text-sm font-medium text-slate-600 mb-1.5">OP Patients</label>
                <input id="entry-op" name="opPatients" type="number" value={eOp} onChange={(e) => setEOp(e.target.value)} className="form-input" placeholder="0" />
              </div>
              <div>
                <label htmlFor="entry-opinion" className="block text-sm font-medium text-slate-600 mb-1.5">Opinion Entry</label>
                <input id="entry-opinion" name="opinionPatients" type="number" value={eOpinion} onChange={(e) => setEOpinion(e.target.value)} className="form-input" placeholder="0" />
                <p className="text-xs text-slate-400 mt-1">Opinion / consult-only visits. IP admissions are now tracked via structured OP/IP Patient Entry above.</p>
              </div>
              <div>
                <label htmlFor="entry-fees-gen" className="block text-sm font-medium text-slate-600 mb-1.5">OP Fees Generated (INR)</label>
                <input id="entry-fees-gen" name="feesGenerated" type="number" step="0.01" value={eFeesGen} onChange={(e) => setEFeesGen(e.target.value)} className="form-input" placeholder="0" />
              </div>
              <div>
                <label htmlFor="entry-fees-rec" className="block text-sm font-medium text-slate-600 mb-1.5">Fees Received (INR)</label>
                <input id="entry-fees-rec" name="feesReceived" type="number" step="0.01" value={eFeesRec} onChange={(e) => setEFeesRec(e.target.value)} className="form-input" placeholder="0" />
              </div>
            </div>
            <ProcedureCountsInput idPrefix="entry" value={eProcs} onChange={setEProcs} hospitalId={eHospital} date={eDate} />
            <div>
              <label htmlFor="entry-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <input id="entry-notes" name="notes" type="text" value={eNotes} onChange={(e) => setENotes(e.target.value)} className="form-input" placeholder="Optional..." />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button type="submit" className="w-full py-2.5 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 transition">
              {editingId ? 'Update Daily Entry' : 'Save Daily Entry'}
            </button>
            {!editingId && (
              <p className="text-xs text-slate-400 text-center">If an entry already exists for this hospital and date, it will be updated.</p>
            )}
          </form>
        </Modal>
      )}

      {/* Attendance Form Modal */}
      {showAttendance && (
        <Modal title="Add Attendance" onClose={() => setShowAttendance(false)}>
          <form onSubmit={handleSaveAttendance} className="space-y-4">
            <div>
              <label htmlFor="att-hospital" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital *</label>
              <select id="att-hospital" name="hospital" required value={attHospital} onChange={(e) => setAttHospital(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none bg-white">
                <option value="">Select hospital...</option>
                {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="att-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date *</label>
              <input id="att-date" name="attendanceDate" type="date" required value={attDate} onChange={(e) => setAttDate(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" />
            </div>
            <AttendanceStatusPicker
              value={attState}
              onChange={setAttState}
              colAvailableDates={redeemableOn(colSummary, attDate)}
              holidayName={attHolidayName}
              isGovernment={!!attHospital && colContext.governmentHospitalIds.has(attHospital)}
              size="full"
            />
            <div>
              <label htmlFor="att-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <input id="att-notes" name="notes" type="text" value={attNotes} onChange={(e) => setAttNotes(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="Optional..." />
            </div>
            {attError && <p className="text-sm text-red-600">{attError}</p>}
            <button type="submit" className="w-full py-2.5 bg-emerald-600 text-white rounded-lg font-semibold hover:bg-emerald-700 transition">Save Attendance</button>
          </form>
        </Modal>
      )}

      {/* Add/Edit Class Modal */}
      {showClassForm && (
        <Modal title={editingClassId ? 'Edit Class' : 'Add Class'} onClose={() => { setShowClassForm(false); resetClassForm(); }}>
          <form onSubmit={handleSaveClass} className="space-y-4">
            <div>
              <label htmlFor="c-hospital" className="block text-sm font-medium text-slate-600 mb-1.5">Hospital</label>
              <select id="c-hospital" name="hospital" value={cHospital} onChange={(e) => setCHospital(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-white focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none">
                <option value="">Not hospital-specific</option>
                {hospitals.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="c-date" className="block text-sm font-medium text-slate-600 mb-1.5">Date</label>
                <input id="c-date" name="classDate" type="date" value={cDate} onChange={(e) => setCDate(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" />
              </div>
              <div>
                <label htmlFor="c-time" className="block text-sm font-medium text-slate-600 mb-1.5">Time</label>
                <input id="c-time" name="classTime" type="text" value={cTime} onChange={(e) => setCTime(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="e.g. 5:00 PM" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="c-type" className="block text-sm font-medium text-slate-600 mb-1.5">Type of Class</label>
                <input id="c-type" name="classType" type="text" value={cType} onChange={(e) => setCType(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="e.g. CME, Lecture, Workshop, Journal Club" />
              </div>
              <div>
                <label htmlFor="c-audience" className="block text-sm font-medium text-slate-600 mb-1.5">Target Batch / Audience</label>
                <input id="c-audience" name="audience" type="text" value={cAudience} onChange={(e) => setCAudience(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="e.g. MBBS students" />
              </div>
            </div>
            <div>
              <label htmlFor="c-topic" className="block text-sm font-medium text-slate-600 mb-1.5">Topic</label>
              <input id="c-topic" name="topic" type="text" value={cTopic} onChange={(e) => setCTopic(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" />
              {(() => {
                // Same topic taught before: offer last time's slides.
                const earlier = earlierPptsForTopic(cTopic, classes, editingClassId).filter((e) => !cExistingPptPaths.includes(e.path)).slice(0, 3);
                if (!earlier.length) return null;
                return (
                  <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-2.5 space-y-1.5">
                    <p className="text-xs font-semibold text-violet-800">Slides from an earlier class on this topic</p>
                    {earlier.map((e) => (
                      <div key={e.path} className="flex items-center gap-2 text-xs">
                        <span className="flex-1 min-w-0 truncate text-violet-900">{e.path.split('/').pop()} <span className="text-violet-600/70">· {e.topic}{e.date ? `, ${formatDate(e.date)}` : ''}</span></span>
                        {classPptUrls[e.path] && <a href={classPptUrls[e.path]} target="_blank" rel="noopener noreferrer" className="font-semibold text-violet-700">Open</a>}
                        <button type="button" onClick={() => setCExistingPptPaths([...cExistingPptPaths, e.path])} className="font-semibold text-white bg-violet-600 rounded-md px-2 py-1">Use</button>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="c-location" className="block text-sm font-medium text-slate-600 mb-1.5">Location / Platform</label>
                <input id="c-location" name="location" type="text" value={cLocation} onChange={(e) => setCLocation(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="e.g. Seminar Hall 2, Zoom" />
              </div>
              <div>
                <label htmlFor="c-presenter" className="block text-sm font-medium text-slate-600 mb-1.5">Presenter</label>
                <input id="c-presenter" name="presenter" type="text" value={cPresenter} onChange={(e) => setCPresenter(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" />
              </div>
            </div>
            <div>
              <label htmlFor="c-category" className="block text-sm font-medium text-slate-600 mb-1.5">Subspecialty / Category</label>
              <input id="c-category" name="category" type="text" value={cCategory} onChange={(e) => setCCategory(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="e.g. General Surgery" />
            </div>
            {cExistingPptPaths.length > 0 && (
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1.5">Attached Files</label>
                <div className="space-y-1.5">
                  {cExistingPptPaths.map((path, i) => (
                    <div key={path} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 text-sm">
                      <span className="text-slate-600 truncate">{path.split('/').pop()}</span>
                      <button type="button" onClick={() => setCExistingPptPaths(cExistingPptPaths.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-500 transition flex-shrink-0 ml-2">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label htmlFor="c-ppt" className="block text-sm font-medium text-slate-600 mb-1.5">Add Files (PPT / PDF, optional)</label>
              <label htmlFor="c-ppt" className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 text-sm text-slate-500 cursor-pointer hover:border-sky-400 hover:text-sky-600 transition">
                <Upload className="w-4 h-4" />
                {cPptFiles.length > 0 ? `${cPptFiles.length} file(s) selected` : 'Upload slides and/or a lecture PDF'}
              </label>
              <input id="c-ppt" name="ppt" type="file" accept=".ppt,.pptx,.pdf" multiple className="hidden" onChange={(e) => setCPptFiles(Array.from(e.target.files || []))} />
            </div>
            <div>
              <label htmlFor="c-notes" className="block text-sm font-medium text-slate-600 mb-1.5">Notes</label>
              <input id="c-notes" name="notes" type="text" value={cNotes} onChange={(e) => setCNotes(e.target.value)} className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none" placeholder="Optional..." />
            </div>
            {cError && (
              <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg">{cError}</div>
            )}
            <button type="submit" disabled={cSaving} className="w-full py-2.5 bg-violet-600 text-white rounded-lg font-medium hover:bg-violet-700 transition disabled:opacity-60">
              {cSaving ? 'Saving...' : editingClassId ? 'Save Changes' : 'Add Class'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl p-6 w-full sm:max-w-lg shadow-2xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
