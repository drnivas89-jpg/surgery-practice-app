import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { PlannedSurgery, Patient, Hospital, Payment, Surgery, MonthlyEntry, Attendance, RevenueTransaction, ClassEntry, GovHoliday } from '@/lib/types';
import { formatDate, formatCurrency, daysUntil, todayLocalDateStr, monthRangeLocal, isHpeAwaiting } from '@/lib/helpers';
import { lastBackupDate } from '@/lib/backup';
import { AUTO_BACKUP_EVENT, connectedClouds, readAutoBackup } from '@/lib/autoBackup';
import BackupModal from './BackupModal';
import QuickLogModal from './QuickLogModal';
import { getColSummary, ColCreditDate } from '@/lib/col';
import { buildColContext, fetchGovHolidays } from '@/lib/holidays';
import { buildDashboardAlerts, DashboardAlert } from '@/lib/alerts';
import { buildHospitalSummaries, SURGERY_CATEGORIES, LEAVE_BREAKDOWN_KEYS, LeaveBreakdown } from '@/lib/hospitalSummary';
import { View } from './Layout';
import ColDetailsModal, { ColDetailKind, ColDetailItem } from './ColDetailsModal';
import { scheduleClassReminders, scheduleReviewReminder } from '@/lib/native';
import { useUserSettings } from '@/lib/leaveBalance';
import { useT } from '@/lib/i18n';
import { extraWeekOffs } from '@/lib/leaveRules';
import { OPEN_NEW_PATIENT_KEY } from '@/lib/navigation';
import DashboardHospitalCards from './DashboardHospitalCards';
import MonthlySummaryCard from './MonthlySummaryCard';
import EntryLogCard from './EntryLog';
import { previousMonth, showMonthlySummary } from '@/lib/monthlySummary';
import {
  UserPlus, CalendarClock, CalendarDays,
  Calendar, AlertTriangle, Zap, IndianRupee, Users, Activity, GraduationCap, ChevronLeft, ChevronRight, ArrowRight, Plane,
  PartyPopper, X, FlaskConical, DatabaseBackup, ClipboardCheck, Camera, PenLine,
} from 'lucide-react';

interface DashboardProps {
  onNavigate: (view: View) => void;
}

const DISMISSED_KEY = 'dashboardAlertsDismissed';

// Dismissals last for the current day only, and are keyed on the alert's
// text so a changed alert (e.g. a new overdue patient) shows again.
const alertKey = (a: DashboardAlert) => `${a.id}::${a.title}::${a.detail}`;
function readDismissed(today: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(DISMISSED_KEY) || 'null');
    return raw && raw.date === today && Array.isArray(raw.keys) ? raw.keys : [];
  } catch {
    return [];
  }
}

const ALERT_STYLE: Record<DashboardAlert['tone'], string> = {
  rose: 'bg-rose-50 border-rose-200 text-rose-900',
  amber: 'bg-amber-50 border-amber-200 text-amber-900',
  sky: 'bg-sky-50 border-sky-200 text-sky-900',
};
const ALERT_ICON: Record<DashboardAlert['kind'], typeof Zap> = {
  col_expiring: Zap,
  followup_overdue: Calendar,
  followup_today: Calendar,
  holiday: PartyPopper,
  hpe_awaiting: FlaskConical,
  grade_due: ClipboardCheck,
  photos_pending: Camera,
  backup: DatabaseBackup,
  preop_missing: CalendarClock,
  weekoff_extra: CalendarDays,
};

const CLASS_WINDOW_DAYS = 30;

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

// Level 1 summary only — drill-downs live on the Hospitals, COL and
// Reports pages.
export default function Dashboard({ onNavigate }: DashboardProps) {
  const { user } = useAuth();
  const { settings: userSettings } = useUserSettings();
  const { t } = useT();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [surgeries, setSurgeries] = useState<Surgery[]>([]);
  const [photosPending, setPhotosPending] = useState<{ inbox: number; reviewCases: number } | undefined>();
  const [monthlyEntries, setMonthlyEntries] = useState<MonthlyEntry[]>([]);
  const [revenueTransactions, setRevenueTransactions] = useState<RevenueTransaction[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [classes, setClasses] = useState<ClassEntry[]>([]);
  const [holidays, setHolidays] = useState<GovHoliday[]>([]);
  const [planned, setPlanned] = useState<PlannedSurgery[]>([]);
  const [hpeRecords, setHpeRecords] = useState<{ patient_id: string; findings: string | null; report_image_paths: string[] | null }[]>([]);
  const [showBackup, setShowBackup] = useState(false);
  const [showQuickLog, setShowQuickLog] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [lastBackup, setLastBackup] = useState(() => lastBackupDate());
  const readAuto = () => (user && connectedClouds(user.id).length ? readAutoBackup(user.id) : null);
  const [autoBackup, setAutoBackup] = useState(readAuto);
  useEffect(() => {
    const sync = () => { setAutoBackup(readAuto()); setLastBackup(lastBackupDate()); };
    sync();
    window.addEventListener(AUTO_BACKUP_EVENT, sync);
    return () => window.removeEventListener(AUTO_BACKUP_EVENT, sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  const [loading, setLoading] = useState(true);
  const [colYear, setColYear] = useState(new Date().getFullYear());
  const [colDetail, setColDetail] = useState<ColDetailKind | null>(null);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed(todayLocalDateStr()));

  useEffect(() => {
    if (!user) return;
    (async () => {
      const [{ data: p }, { data: h }, { data: pay }, { data: sur }, { data: me }, { data: att }, { data: rt }, { data: cls }, hol, { data: hpe }] = await Promise.all([
        supabase.from('patients').select('*, hospital:hospitals(*)').order('created_at', { ascending: false }),
        supabase.from('hospitals').select('*').order('name'),
        supabase.from('payments').select('*, patient:patients(*)'),
        supabase.from('surgeries').select('*').order('surgery_date', { ascending: false }),
        supabase.from('monthly_entries').select('*, hospital:hospitals(*)').order('month', { ascending: false }),
        supabase.from('attendance').select('*, hospital:hospitals(*)').order('attendance_date', { ascending: false }),
        supabase.from('revenue_transactions').select('*, hospital:hospitals(*)'),
        supabase.from('classes').select('*, hospital:hospitals(*)').order('class_date', { ascending: true }),
        fetchGovHolidays(),
        supabase.from('follow_ups').select('patient_id, findings, report_image_paths').eq('type', 'biopsy'),
      ]);
      setHpeRecords(hpe || []);
      // Works before the 20261221 migration too: an error just means no alert.
      supabase.from('planned_surgeries').select('*').eq('status', 'planned').then(({ data, error }) => { if (!error) setPlanned((data || []) as PlannedSurgery[]); });
      // Works before the case_photos migration too: an error just means no alert.
      supabase.from('case_photos').select('surgery_id').eq('status', 'pending').then(({ data, error }) => {
        if (error || !data) return;
        const pending = { inbox: data.filter((r) => !r.surgery_id).length, reviewCases: new Set(data.filter((r) => r.surgery_id).map((r) => r.surgery_id)).size };
        setPhotosPending(pending);
        scheduleReviewReminder(pending.reviewCases, pending.inbox);
      });
      setPatients(p || []);
      setHospitals(h || []);
      setPayments(pay || []);
      setSurgeries(sur || []);
      setMonthlyEntries(me || []);
      setAttendance(att || []);
      setRevenueTransactions(rt || []);
      setClasses(cls || []);
      scheduleClassReminders((cls || []).map((c: ClassEntry) => ({
        id: c.id, topic: c.topic, class_type: c.class_type, class_date: c.class_date, class_time: c.class_time, location: c.location,
        hasSlides: (c.ppt_paths && c.ppt_paths.length > 0) || !!c.ppt_path,
      })));
      setHolidays(hol);
      setLoading(false);
    })();
  }, [user, reloadKey]);

  const now = new Date();
  const todayStr = todayLocalDateStr(now);
  const { start: monthStart, end: monthEnd } = monthRangeLocal(now.getFullYear(), now.getMonth());
  const colContext = useMemo(() => buildColContext(holidays, hospitals), [holidays, hospitals]);

  const hospitalSummary = buildHospitalSummaries({
    hospitals, patients, payments, surgeries, monthlyEntries, revenueTransactions, attendance,
    rangeStart: monthStart, rangeEnd: monthEnd, todayStr, colContext,
  }).filter((hs) => hs.hasActivity);

  // First week of the month: last month's summary (to send to the doctor's own WhatsApp).
  const lastMonth = previousMonth(todayStr);
  const lastMonthSummary = useMemo(() => {
    if (!showMonthlySummary(todayStr)) return null;
    const [ly, lm] = lastMonth.split('-').map(Number);
    const { start, end } = monthRangeLocal(ly, lm - 1);
    return buildHospitalSummaries({ hospitals, patients, payments, surgeries, monthlyEntries, revenueTransactions, attendance, rangeStart: start, rangeEnd: end, todayStr, colContext })
      .filter((hs) => hs.hasActivity);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hospitals, patients, payments, surgeries, monthlyEntries, revenueTransactions, attendance, todayStr, colContext]);

  const yearSummary = useMemo(() => buildHospitalSummaries({
    hospitals, patients, payments, surgeries, monthlyEntries, revenueTransactions, attendance,
    rangeStart: `${now.getFullYear()}-01-01`, rangeEnd: `${now.getFullYear()}-12-31`, todayStr, colContext,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }).filter((hs) => hs.hasActivity), [hospitals, patients, payments, surgeries, monthlyEntries, revenueTransactions, attendance, todayStr, colContext]);

  const globalCensus = hospitalSummary.reduce((acc, hs) => ({
    op: acc.op + hs.opCount, ip: acc.ip + hs.ipCount, opinion: acc.opinion + hs.opinionCount,
  }), { op: 0, ip: 0, opinion: 0 });

  const globalSurgeryCategories = SURGERY_CATEGORIES.reduce((acc, c) => ({ ...acc, [c]: 0 }), {} as Record<typeof SURGERY_CATEGORIES[number], number>);
  hospitalSummary.forEach((hs) => SURGERY_CATEGORIES.forEach((c) => { globalSurgeryCategories[c] += hs.surgeryCategories[c]; }));

  const globalLeave: LeaveBreakdown = hospitalSummary.reduce((acc, hs) => {
    LEAVE_BREAKDOWN_KEYS.forEach((k) => { acc[k.key] += hs.leaveBreakdown[k.key]; });
    return acc;
  }, { cl: 0, weekOff: 0, medical: 0, el: 0, pdo: 0, col: 0, permitted: 0, lop: 0, other: 0 } as LeaveBreakdown);
  const totalLeave = LEAVE_BREAKDOWN_KEYS.reduce((s, k) => s + globalLeave[k.key], 0);

  const globalFees = hospitalSummary.reduce((acc, hs) => ({
    pending: acc.pending + hs.overallPending, excess: acc.excess + hs.overallExcess,
  }), { pending: 0, excess: 0 });

  // COL: government hospitals only (private hospitals don't earn COL);
  // all-time balance, with used and wasted shown per calendar year.
  const col = useMemo(
    () => getColSummary(attendance.filter((a) => colContext.governmentHospitalIds.has(a.hospital_id)), undefined, { context: colContext, asOf: todayStr }),
    [attendance, colContext, todayStr],
  );
  const colItems = useMemo<Record<ColDetailKind, ColDetailItem[]>>(() => {
    const creditByKey = new Map<string, ColCreditDate>(col.creditDates.map((c) => [`${c.hospitalId}::${c.date}`, c]));
    const inYear = (d: string) => d.startsWith(String(colYear));
    return {
      used: col.usage
        .filter((u) => inYear(u.leaveDate))
        .map((u) => ({ credit: creditByKey.get(`${u.hospitalId}::${u.compensatedWorkingDate}`)!, usedOn: u.leaveDate }))
        .filter((i) => !!i.credit)
        .sort((a, b) => (b.usedOn || '').localeCompare(a.usedOn || '')),
      available: [...col.availableDates].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)).map((credit) => ({ credit })),
      wasted: col.wastedDates.filter((c) => inYear(c.expiryDate)).sort((a, b) => b.expiryDate.localeCompare(a.expiryDate)).map((credit) => ({ credit })),
    };
  }, [col, colYear]);
  const nextExpiry = colItems.available[0]?.credit.expiryDate || null;

  const alerts = useMemo(
    () => {
      const patientById = new Map(patients.map((p) => [p.id, p]));
      const hpeAwaiting = hpeRecords
        .filter(isHpeAwaiting)
        .map((h) => patientById.get(h.patient_id))
        .filter((p): p is Patient => !!p)
        .map((p) => ({ patientName: p.patient_name, surgeryDate: p.surgery_date }));
      // Rows only carry clavien_dindo once the 20261118 migration is applied.
      const ungraded = surgeries.some((s) => 'clavien_dindo' in s)
        ? surgeries.filter((s) => !s.clavien_dindo).map((s) => ({ patientName: patientById.get(s.patient_id)?.patient_name || 'Unknown', surgeryDate: s.surgery_date }))
        : [];
      return buildDashboardAlerts({ today: todayStr, availableCredits: col.availableDates, patients, colContext, hpeAwaiting, ungraded, photosPending, lastBackup, autoBackup, planned,
      extraWeekOffs: extraWeekOffs(attendance, hospitals, (() => { const d = new Date(); d.setDate(d.getDate() - 45); return todayLocalDateStr(d); })()) });
    },
    [todayStr, col, patients, colContext, hpeRecords, surgeries, photosPending, lastBackup, autoBackup, planned, attendance, hospitals]
  ).filter((a) => !dismissed.includes(alertKey(a)));
  const dismissAlert = (a: DashboardAlert) => {
    const next = [...dismissed, alertKey(a)];
    setDismissed(next);
    try { localStorage.setItem(DISMISSED_KEY, JSON.stringify({ date: todayStr, keys: next })); } catch { /* storage unavailable */ }
  };
  const openAlert = (a: DashboardAlert) => {
    if (a.kind === 'col_expiring') setColDetail('available');
    else if (a.kind === 'holiday') onNavigate('hospitals');
    else if (a.kind === 'hpe_awaiting' || a.kind === 'grade_due') onNavigate('patients');
    else if (a.kind === 'photos_pending') onNavigate('photos');
    else if (a.kind === 'backup') setShowBackup(true);
    else if (a.kind === 'preop_missing') onNavigate('planned');
    else if (a.kind === 'weekoff_extra') onNavigate('hospitals');
    else onNavigate('patients');
  };

  // Classes in the next 30 days; the card shows the next 5.
  const upcomingClasses = classes
    .filter((c) => !!c.class_date)
    .map((c) => ({ cls: c, daysLeft: daysUntil(c.class_date) }))
    .filter(({ daysLeft }) => daysLeft !== null && daysLeft >= 0 && daysLeft <= CLASS_WINDOW_DAYS)
    .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0));

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
      </div>
    );
  }

  const colTile = (kind: ColDetailKind, value: number, label: string, sub: string, tone: string) => (
    <button
      onClick={() => setColDetail(kind)}
      className={`group rounded-xl p-3.5 text-left transition ring-1 ring-inset hover:shadow-md ${tone}`}
    >
      <p className="text-3xl font-bold tabular-nums leading-none">{value}</p>
      <p className="text-xs font-semibold mt-2">{label}</p>
      <p className="text-[11px] opacity-75 mt-0.5 flex items-center gap-1">{sub} <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition" /></p>
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-sky-600 via-sky-700 to-teal-700 p-6 sm:p-7 text-white shadow-lg shadow-sky-900/10">
        <div className="absolute -right-10 -top-16 w-56 h-56 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute right-24 -bottom-20 w-48 h-48 rounded-full bg-teal-300/20 blur-2xl" />
        <p className="relative text-sky-100 text-sm font-medium">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        <h1 className="relative text-2xl sm:text-3xl font-bold mt-1">{greeting()}, Doctor</h1>
        <p className="relative text-sky-100/90 text-sm mt-1">Your practice at a glance for {now.toLocaleDateString('en-GB', { month: 'long' })}</p>
        {hospitals.length > 0 && (
          <button
            onClick={() => setShowQuickLog(true)}
            className="relative mt-4 inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-sky-700 shadow-md hover:bg-sky-50 transition"
          >
            <PenLine className="w-4 h-4" /> {t('Log the day')}
          </button>
        )}
        {hospitals.length > 0 && (
          <button
            onClick={() => { try { sessionStorage.setItem(OPEN_NEW_PATIENT_KEY, '1'); } catch { /* storage unavailable */ } onNavigate('hospitals'); }}
            className="relative mt-4 ml-2 inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/40 hover:bg-white/25 transition"
          >
            <UserPlus className="w-4 h-4" /> {t('New patient')}
          </button>
        )}
      </div>

      {user && (
        <EntryLogCard hospitals={hospitals} userId={user.id} onChanged={() => setReloadKey((k) => k + 1)} onSetLocations={() => onNavigate('hospitals')} />
      )}

      {alerts.length > 0 && (
        <div className="space-y-2" role="status" aria-label="Alerts">
          {alerts.map((a) => {
            const Icon = ALERT_ICON[a.kind];
            return (
              <div key={a.id} className={`flex items-start gap-3 rounded-xl border p-3.5 ${ALERT_STYLE[a.tone]}`}>
                <Icon className="w-5 h-5 flex-shrink-0 mt-0.5 opacity-80" />
                <button onClick={() => openAlert(a)} className="flex-1 min-w-0 text-left">
                  <p className="text-sm font-semibold">{a.title}</p>
                  <p className="text-xs opacity-80 mt-0.5">{a.detail}</p>
                </button>
                <button onClick={() => dismissAlert(a)} className="p-1 -m-1 rounded-md opacity-50 hover:opacity-100 hover:bg-black/5" aria-label="Dismiss for today" title="Dismiss for today">
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {patients.length === 0 && hospitals.length === 0 && (
        <div className="card p-8 text-center">
          <p className="text-slate-500 mb-3">Welcome! Start by adding a hospital, then record your first case.</p>
          <button onClick={() => onNavigate('hospitals')} className="btn-primary">Add Your First Hospital</button>
        </div>
      )}

      {/* COL — the doctor's compensatory-off position */}
      <div className="card p-5">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center"><Zap className="w-5 h-5" /></div>
            <div>
              <h2 className="font-semibold text-slate-800">COL</h2>
              <p className="text-xs text-slate-500">{nextExpiry ? `Next credit expires ${formatDate(nextExpiry)}` : 'Credits are valid for 6 months'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
              <button onClick={() => setColYear(colYear - 1)} className="p-1 rounded-md hover:bg-white transition" aria-label="Previous year"><ChevronLeft className="w-4 h-4 text-slate-500" /></button>
              <span className="text-sm font-semibold text-slate-700 px-1.5 tabular-nums">{colYear}</span>
              <button onClick={() => setColYear(colYear + 1)} disabled={colYear >= now.getFullYear()} className="p-1 rounded-md hover:bg-white transition disabled:opacity-30" aria-label="Next year"><ChevronRight className="w-4 h-4 text-slate-500" /></button>
            </div>
            <button onClick={() => onNavigate('col')} className="text-xs font-semibold text-sky-700 hover:text-sky-800 px-2">Manage →</button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {colTile('used', colItems.used.length, 'Availed', `used in ${colYear}`, 'bg-sky-50 text-sky-800 ring-sky-200')}
          {colTile('available', colItems.available.length, 'Available', 'with validity', 'bg-emerald-50 text-emerald-800 ring-emerald-200')}
          {colTile('wasted', colItems.wasted.length, 'Wasted', `expired in ${colYear}`, 'bg-rose-50 text-rose-800 ring-rose-200')}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <SummaryCard icon={Users} tone="bg-sky-100 text-sky-600" title="Census" onClick={() => onNavigate('reports')}>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat value={globalCensus.op} label="OP" color="text-sky-700" />
            <Stat value={globalCensus.ip} label="IP" color="text-violet-700" />
            <Stat value={globalCensus.opinion} label="Opinion" color="text-amber-700" />
          </div>
        </SummaryCard>

        <SummaryCard icon={Activity} tone="bg-violet-100 text-violet-600" title="Procedures" onClick={() => onNavigate('patients')}>
          <div className="grid grid-cols-4 gap-1.5 text-center">
            <Stat value={globalSurgeryCategories.Major} label="Major" color="text-violet-700" />
            <Stat value={globalSurgeryCategories.Minor} label="Minor" color="text-sky-700" />
            <Stat value={globalSurgeryCategories.Bedside} label="Bedside" color="text-emerald-700" />
            <Stat value={globalSurgeryCategories.Endoscopy} label="Endo" color="text-amber-700" />
          </div>
        </SummaryCard>

        <SummaryCard icon={Plane} tone="bg-rose-100 text-rose-600" title={`Leave · ${totalLeave}`} onClick={() => onNavigate('hospitals')}>
          <div className="grid grid-cols-3 gap-x-2 gap-y-1.5 text-center">
            {LEAVE_BREAKDOWN_KEYS.map((k) => (
              <Stat key={k.key} value={globalLeave[k.key]} label={k.label} color={k.key === 'col' ? 'text-amber-700' : 'text-slate-700'} small />
            ))}
          </div>
        </SummaryCard>

        <SummaryCard icon={IndianRupee} tone="bg-emerald-100 text-emerald-600" title="Fees" onClick={() => onNavigate('revenue')}>
          <div className="rounded-lg bg-rose-50 p-2.5">
            <p className={`text-lg font-bold tabular-nums ${globalFees.pending > 0 ? 'text-rose-600' : 'text-slate-400'}`}>{formatCurrency(globalFees.pending)}</p>
            <p className="text-[11px] text-slate-500">Pending</p>
          </div>
          <p className="text-[11px] text-slate-400 mt-2">Tallied month by month</p>
        </SummaryCard>
      </div>

      {lastMonthSummary && lastMonthSummary.length > 0 && (
        <MonthlySummaryCard
          month={lastMonth}
          monthLabel={new Date(`${lastMonth}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          rows={lastMonthSummary}
        />
      )}

      <DashboardHospitalCards
        month={hospitalSummary}
        year={yearSummary}
        quotas={userSettings.leaveQuotas}
        monthLabel={now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
        yearLabel={`Year ${now.getFullYear()}`}
        onOpen={onNavigate}
      />

      {globalFees.pending > 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 p-4 flex items-center gap-3 flex-wrap">
          <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0" />
          <p className="text-sm text-amber-800"><span className="font-semibold">{formatCurrency(globalFees.pending)}</span> pending — the total of each month's unpaid balance, up to today.</p>
          <button onClick={() => onNavigate('revenue')} className="ml-auto text-sm font-semibold text-amber-700 hover:text-amber-800">View Revenue →</button>
        </div>
      )}

        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2"><GraduationCap className="w-4 h-4 text-violet-500" /><h2 className="font-semibold text-slate-800">Classes · next 30 days</h2>{upcomingClasses.length > 0 && <span className="text-xs text-slate-400">{upcomingClasses.length} scheduled</span>}</div>
            <button onClick={() => onNavigate('hospitals')} className="text-xs font-semibold text-violet-600 hover:text-violet-700">View all →</button>
          </div>
          {upcomingClasses.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">Nothing scheduled in the next 30 days.</p>
          ) : (
            <div className="space-y-2">
              {upcomingClasses.slice(0, 5).map(({ cls, daysLeft }) => (
                <div key={cls.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-700 truncate">{cls.topic || cls.class_type || 'Untitled session'}</p>
                    <p className="text-xs text-slate-400 truncate">
                      {formatDate(cls.class_date)}{cls.class_time ? ` · ${cls.class_time}` : ''}{cls.location ? ` · ${cls.location}` : ''}
                    </p>
                  </div>
                  <span className={`flex-shrink-0 text-xs font-semibold px-2 py-1 rounded-full ${(daysLeft ?? 3) <= 1 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
                    {daysLeft === 0 ? 'Today' : daysLeft === 1 ? 'Tomorrow' : `in ${daysLeft}d`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>


      {showQuickLog && user && (
        <QuickLogModal
          hospitals={hospitals}
          attendance={attendance}
          colContext={colContext}
          userId={user.id}
          onClose={() => setShowQuickLog(false)}
          onSaved={() => { setShowQuickLog(false); setReloadKey((k) => k + 1); }}
        />
      )}

      {showBackup && <BackupModal onClose={() => { setShowBackup(false); setLastBackup(lastBackupDate()); setAutoBackup(readAuto()); }} />}

      {colDetail && (
        <ColDetailsModal kind={colDetail} year={colYear} items={colItems[colDetail]} onClose={() => setColDetail(null)} />
      )}
    </div>
  );
}

function SummaryCard({ icon: Icon, tone, title, onClick, children }: { icon: typeof Users; tone: string; title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="card card-hover p-5 text-left flex flex-col justify-start">
      <div className="flex items-center gap-2.5 mb-4">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${tone}`}><Icon className="w-4 h-4" /></div>
        <h2 className="font-semibold text-slate-800">{title}</h2>
      </div>
      {children}
    </button>
  );
}

function Stat({ value, label, color, small }: { value: number; label: string; color: string; small?: boolean }) {
  return (
    <div>
      <p className={`${small ? 'text-base' : 'text-2xl'} font-bold tabular-nums ${color}`}>{value}</p>
      <p className="text-[11px] text-slate-400">{label}</p>
    </div>
  );
}
