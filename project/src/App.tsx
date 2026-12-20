import { lazy, Suspense, useEffect, useState } from 'react';
import { ClinicalPhotos, isNativeApp, MONTHLY_SUMMARY_NOTIFICATION_ID, SHARED_EVENT } from '@/lib/native';
import { AuthProvider, useAuth } from '@/lib/auth';
import Auth from '@/components/Auth';
import Layout, { View } from '@/components/Layout';
import ResetPassword from '@/components/ResetPassword';
import NativeAppLock from '@/components/NativeAppLock';
import EnvBanner from '@/components/EnvBanner';
import { OPEN_ASSISTANT_EVENT, OPEN_NEW_PATIENT_KEY } from '@/lib/navigation';
import { CLASS_REMINDER_ID_BASE, CLASS_REMINDER_MAX } from '@/lib/classReminders';
import { ASSISTANT_EVENT, AssistantSession, getAssistantSession } from '@/lib/assistantMode';

// Each page is its own download, fetched the first time it's opened, so
// the app starts quickly (PDF/Excel libraries only load where they're used).
const Dashboard = lazy(() => import('@/components/Dashboard'));
const Patients = lazy(() => import('@/components/Patients'));
const Hospitals = lazy(() => import('@/components/Hospitals'));
const Revenue = lazy(() => import('@/components/Revenue'));
const CasePhotos = lazy(() => import('@/components/CasePhotos'));
const Reports = lazy(() => import('@/components/Reports'));
const ConsentProformas = lazy(() => import('@/components/ConsentProformas'));
const SurgicalLogbook = lazy(() => import('@/components/SurgicalLogbook'));
const COLDashboard = lazy(() => import('@/components/COLDashboard'));
const Sharing = lazy(() => import('@/components/Sharing'));
const Publications = lazy(() => import('@/components/Publications'));
const PlannedSurgeries = lazy(() => import('@/components/PlannedSurgeries'));
const AssistantCamera = lazy(() => import('@/components/AssistantCamera'));

const Spinner = () => (
  <div className="flex items-center justify-center h-64">
    <div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
  </div>
);

function AppContent() {
  const { session, loading, passwordRecovery } = useAuth();
  const [view, setView] = useState<View>('dashboard');
  const [focusPatientId, setFocusPatientId] = useState<string | null>(null);
  const openPatient = (id: string) => { setFocusPatientId(id); setView('patients'); };

  const [assistant, setAssistant] = useState<AssistantSession | null>(getAssistantSession);
  useEffect(() => {
    const sync = () => setAssistant(getAssistantSession());
    window.addEventListener(ASSISTANT_EVENT, sync);
    return () => window.removeEventListener(ASSISTANT_EVENT, sync);
  }, []);

  // Android app: photos shared into the app (WhatsApp → Share) and taps on
  // the Case Photos reminders open Case Photos.
  useEffect(() => {
    if (!isNativeApp() || !session) return;
    ClinicalPhotos.getSharedImages().then(({ items }) => { if (items.length) setView('photos'); }).catch(() => {});
    const handle = ClinicalPhotos.addListener('sharedImages', () => {
      setView('photos');
      window.dispatchEvent(new Event(SHARED_EVENT));
    });
    const tap = import('@capacitor/local-notifications').then(({ LocalNotifications }) =>
      LocalNotifications.addListener('localNotificationActionPerformed', (e) =>
        setView(e.notification.id === MONTHLY_SUMMARY_NOTIFICATION_ID ? 'dashboard'
          : e.notification.id >= CLASS_REMINDER_ID_BASE && e.notification.id < CLASS_REMINDER_ID_BASE + CLASS_REMINDER_MAX ? 'hospitals' : 'photos')));
    return () => { handle.then((h) => h.remove()); tap.then((h) => h.remove()).catch(() => {}); };
  }, [session]);

  // App-icon shortcuts: /?action=speak | new-patient | photos
  useEffect(() => {
    if (!session) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (!action) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (action === 'photos') setView('photos');
    else if (action === 'new-patient') { try { sessionStorage.setItem(OPEN_NEW_PATIENT_KEY, '1'); } catch { /* storage unavailable */ } setView('hospitals'); }
    else if (action === 'speak') window.setTimeout(() => window.dispatchEvent(new Event(OPEN_ASSISTANT_EVENT)), 300);
  }, [session]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (passwordRecovery) {
    return <ResetPassword />;
  }

  if (!session) {
    return <Auth />;
  }

  if (assistant) {
    return (
      <Suspense fallback={<Spinner />}>
        <AssistantCamera session={assistant} />
      </Suspense>
    );
  }

  return (
    <>
    <NativeAppLock />
    <Layout current={view} onNavigate={setView} onOpenPatient={openPatient}>
      <Suspense fallback={<Spinner />}>
        {view === 'dashboard' && <Dashboard onNavigate={setView} />}
        {view === 'patients' && <Patients focusPatientId={focusPatientId} onFocusHandled={() => setFocusPatientId(null)} />}
        {view === 'hospitals' && <Hospitals />}
        {view === 'revenue' && <Revenue />}
        {view === 'reports' && <Reports />}
        {view === 'consent' && <ConsentProformas />}
        {view === 'logbook' && <SurgicalLogbook />}
        {view === 'col' && <COLDashboard />}
        {view === 'sharing' && <Sharing />}
        {view === 'publications' && <Publications />}
        {view === 'photos' && <CasePhotos />}
        {view === 'planned' && <PlannedSurgeries />}
      </Suspense>
    </Layout>
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <EnvBanner />
      <AppContent />
    </AuthProvider>
  );
}

export default App;
