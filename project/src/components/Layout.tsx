import { ReactNode, useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { LayoutDashboard, Users, Building2, DollarSign, LogOut, Stethoscope, FileBarChart, FileText, ClipboardList, Zap, Share2, KeyRound, X, CheckCircle2, AlertCircle, BookOpen, ChevronsLeft, ChevronsRight, Menu, DatabaseBackup, Search, Trash2, WifiOff, Sun, Moon, MonitorSmartphone, Camera, CalendarClock, Mic, Sparkles, Languages, UploadCloud } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { useOnline } from '@/lib/offline';
import RecycleBinModal from './RecycleBinModal';
import SearchPalette from './SearchPalette';
import BackupModal from './BackupModal';
import { maybeRunAutoBackup } from '@/lib/autoBackup';
import { setLang, useT } from '@/lib/i18n';
import AssistantSheet from './AssistantSheet';
import AiSettingsModal from './AiSettingsModal';
import UndoToast from './UndoToast';
import { useOfflineWrites } from '@/lib/offlineSync';
import { OPEN_ASSISTANT_EVENT } from '@/lib/navigation';
import { syncGeofences } from '@/lib/geofenceSync';

export type View = 'dashboard' | 'patients' | 'hospitals' | 'revenue' | 'reports' | 'consent' | 'logbook' | 'col' | 'sharing' | 'publications' | 'photos' | 'planned';

interface LayoutProps {
  current: View;
  onNavigate: (view: View) => void;
  onOpenPatient: (patientId: string) => void;
  children: ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'sidebarCollapsed';

interface NavItem { id: View; label: string; icon: typeof LayoutDashboard }
interface NavSection { title: string; items: NavItem[] }

const navSections: NavSection[] = [
  {
    title: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'Clinical',
    items: [
      { id: 'patients', label: 'Surgical Cases', icon: Users },
      { id: 'hospitals', label: 'Hospitals', icon: Building2 },
      { id: 'planned', label: 'Planned Surgeries', icon: CalendarClock },
      { id: 'logbook', label: 'Surgical Logbook', icon: ClipboardList },
      { id: 'photos', label: 'Case Photos', icon: Camera },
      { id: 'consent', label: 'Consent Proformas', icon: FileText },
    ],
  },
  {
    title: 'Practice',
    items: [
      { id: 'revenue', label: 'Revenue', icon: DollarSign },
      { id: 'reports', label: 'Reports', icon: FileBarChart },
      { id: 'col', label: 'COL Dashboard', icon: Zap },
      { id: 'publications', label: 'Publications', icon: BookOpen },
    ],
  },
  {
    title: 'Collaboration',
    items: [{ id: 'sharing', label: 'Sharing', icon: Share2 }],
  },
];

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const { updatePassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setSaving(true);
    const { error } = await updatePassword(password);
    setSaving(false);
    if (error) { setError(error); return; }
    setSuccess(true);
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-slate-800">Change Password</h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 transition">
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        {success ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 p-3 rounded-lg">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              Password updated successfully.
            </div>
            <button onClick={onClose} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="cp-new-password" className="block text-sm font-medium text-slate-600 mb-1.5">New Password</label>
              <input
                id="cp-new-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none transition"
                placeholder="At least 6 characters"
                autoFocus
              />
            </div>
            <div>
              <label htmlFor="cp-confirm-password" className="block text-sm font-medium text-slate-600 mb-1.5">Confirm New Password</label>
              <input
                id="cp-confirm-password"
                name="confirmNewPassword"
                type="password"
                autoComplete="new-password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-200 focus:border-sky-400 focus:ring-2 focus:ring-sky-100 outline-none transition"
                placeholder="Re-enter new password"
              />
            </div>
            {error && (
              <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg">
                <AlertCircle className="w-4 h-4 flex-shrink-0" />
                {error}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="flex-1 py-2.5 rounded-lg border border-slate-200 text-slate-600 font-medium hover:bg-slate-50 transition">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 transition disabled:opacity-60">
                {saving ? 'Saving...' : 'Update'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

// A tooltip that only appears (on hover/focus) when the sidebar is
// collapsed to icons-only — gives collapsed nav items a readable label
// without needing the full expanded width.
function CollapsedTooltip({ label }: { label: string }) {
  return (
    <span className="pointer-events-none absolute left-full ml-3 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition group-hover:opacity-100 group-focus-visible:opacity-100 z-50">
      {label}
    </span>
  );
}

const ALL_ITEMS = navSections.flatMap((s) => s.items);

export default function Layout({ current, onNavigate, onOpenPatient, children }: LayoutProps) {
  const { user, signOut } = useAuth();
  const { lang, t } = useT();
  const [showAssistant, setShowAssistant] = useState(false);
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const offline = useOfflineWrites(user?.id || null);
  useEffect(() => {
    const open = () => setShowAssistant(true);
    window.addEventListener(OPEN_ASSISTANT_EVENT, open);
    return () => window.removeEventListener(OPEN_ASSISTANT_EVENT, open);
  }, []);
  // Bumped after an Undo so the open page reloads its data.
  const [refreshKey, setRefreshKey] = useState(0);
  const online = useOnline();
  const theme = useTheme();
  const themeLabel = theme.choice === 'system' ? 'Auto' : theme.choice === 'dark' ? 'Dark' : 'Light';
  const ThemeIcon = theme.choice === 'system' ? MonitorSmartphone : theme.choice === 'dark' ? Moon : Sun;
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showBin, setShowBin] = useState(false);

  // Automatic weekly backup to the doctor's connected cloud, a little after the app opens.
  useEffect(() => {
    if (!user) return;
    const t = window.setTimeout(() => { maybeRunAutoBackup(user.id).catch(() => { /* status recorded for the Dashboard */ }); }, 15000);
    return () => window.clearTimeout(t);
  }, [user]);

  // Android app: save hospital entry / exit times the phone noted, on open and whenever the app comes back.
  useEffect(() => {
    if (!user) return;
    const run = () => { if (document.visibilityState === 'visible') syncGeofences(user.id); };
    const t = window.setTimeout(run, 3000);
    document.addEventListener('visibilitychange', run);
    return () => { window.clearTimeout(t); document.removeEventListener('visibilitychange', run); };
  }, [user]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setShowSearch(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'; } catch { return false; }
  });

  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0'); } catch { /* storage unavailable */ }
  }, [collapsed]);

  // The mobile drawer never shows the collapsed (icons-only) variant.
  const iconsOnly = collapsed && !mobileOpen;
  const navigate = (view: View) => { onNavigate(view); setMobileOpen(false); };
  const currentLabel = t(ALL_ITEMS.find((i) => i.id === current)?.label || '');
  const initial = (user?.email || '?').charAt(0).toUpperCase();

  const tabBtn = (v: View, label: string, Icon: typeof Mic) => (
    <button key={v} onClick={() => navigate(v)} aria-current={current === v ? 'page' : undefined}
      className={`flex flex-col items-center justify-center gap-0.5 h-full transition ${current === v ? 'text-sky-300' : 'text-slate-400 active:text-white'}`}>
      <Icon className="w-5 h-5" /><span className="text-[10px] font-medium truncate max-w-full px-1">{t(label)}</span>
    </button>
  );

  const sidebar = (
    <div className="keep-dark flex h-full flex-col bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 text-slate-300">
      <div className={`flex items-center border-b border-white/5 ${iconsOnly ? 'justify-center p-3' : 'gap-3 px-5 py-5'}`}>
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-400 to-teal-500 flex items-center justify-center flex-shrink-0 shadow-lg shadow-sky-900/40">
          <Stethoscope className="w-5 h-5 text-white" />
        </div>
        {!iconsOnly && (
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white leading-tight truncate">Surgery Practice</p>
            <p className="text-[11px] text-slate-400 truncate">Management Suite</p>
          </div>
        )}
        {mobileOpen && (
          <button onClick={() => setMobileOpen(false)} className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-white/10" aria-label="Close menu">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <div className={iconsOnly ? 'px-2 pt-3' : 'px-3 pt-4'}>
        <button
          onClick={() => { setShowSearch(true); setMobileOpen(false); }}
          aria-label="Search"
          className={`group relative w-full flex items-center rounded-xl bg-white/5 text-sm text-slate-400 ring-1 ring-inset ring-white/10 hover:bg-white/10 hover:text-white transition ${iconsOnly ? 'justify-center py-2.5' : 'gap-2.5 px-3 py-2.5'}`}
        >
          <Search className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && <><span className="flex-1 text-left">{t('Search…')}</span><kbd className="hidden lg:inline text-[10px] font-sans text-slate-500 border border-white/10 rounded px-1.5 py-0.5">Ctrl K</kbd></>}
          {iconsOnly && <CollapsedTooltip label="Search (Ctrl K)" />}
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto overflow-x-hidden">
        {navSections.map((section) => (
          <div key={section.title}>
            {!iconsOnly && (
              <p className="px-3 mb-1.5 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{t(section.title)}</p>
            )}
            <div className="space-y-0.5">
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = current === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => navigate(item.id)}
                    aria-label={t(item.label)}
                    aria-current={active ? 'page' : undefined}
                    className={`group relative w-full flex items-center rounded-xl text-sm font-medium transition ${
                      iconsOnly ? 'justify-center px-0 py-2.5' : 'gap-3 px-3 py-2.5'
                    } ${
                      active
                        ? 'bg-gradient-to-r from-sky-500/20 to-teal-500/10 text-white ring-1 ring-inset ring-sky-400/20'
                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <Icon className={`w-[18px] h-[18px] flex-shrink-0 ${active ? 'text-sky-300' : ''}`} />
                    {!iconsOnly && <span className="truncate">{t(item.label)}</span>}
                    {iconsOnly && <CollapsedTooltip label={t(item.label)} />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className={`border-t border-white/5 ${iconsOnly ? 'p-2' : 'p-3'} space-y-0.5`}>
        {!iconsOnly && (
          <div className="flex items-center gap-2.5 px-2 py-2 mb-1 rounded-xl bg-white/5">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-sky-400 to-violet-500 flex items-center justify-center text-sm font-bold text-white flex-shrink-0">{initial}</div>
            <p className="text-xs text-slate-300 truncate">{user?.email}</p>
          </div>
        )}
        <button
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`hidden lg:flex group relative w-full items-center rounded-xl text-sm font-medium text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'gap-3 px-3 py-2.5'
          }`}
        >
          {collapsed ? <ChevronsRight className="w-4 h-4 flex-shrink-0" /> : <ChevronsLeft className="w-4 h-4 flex-shrink-0" />}
          {!iconsOnly && <span>{t('Collapse')}</span>}
          {iconsOnly && <CollapsedTooltip label="Expand sidebar" />}
        </button>
        <div className={iconsOnly ? 'space-y-0.5' : 'grid grid-cols-4 gap-1 pt-1'}>
        <button
          onClick={() => { setShowBackup(true); setMobileOpen(false); }}
          aria-label="Backup data"
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <DatabaseBackup className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && t('Backup data')}
          {iconsOnly && <CollapsedTooltip label="Backup data" />}
        </button>
        <button
          onClick={() => { setShowBin(true); setMobileOpen(false); }}
          aria-label="Recycle bin"
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <Trash2 className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && t('Recycle bin')}
          {iconsOnly && <CollapsedTooltip label="Recycle bin" />}
        </button>
        <button
          onClick={() => { setShowAiSettings(true); setMobileOpen(false); }}
          aria-label="AI assistant"
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <Sparkles className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && t('AI assistant')}
          {iconsOnly && <CollapsedTooltip label={t('AI assistant')} />}
        </button>
        <button
          onClick={() => setLang(lang === 'ta' ? 'en' : 'ta')}
          aria-label="Language"
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <Languages className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && (lang === 'ta' ? 'English' : 'தமிழ்')}
          {iconsOnly && <CollapsedTooltip label={lang === 'ta' ? 'English' : 'தமிழ்'} />}
        </button>
        <button
          onClick={theme.cycle}
          aria-label={`Theme: ${themeLabel}`}
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <ThemeIcon className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && themeLabel}
          {iconsOnly && <CollapsedTooltip label={`Theme: ${themeLabel}`} />}
        </button>
        <button
          onClick={() => setShowChangePassword(true)}
          aria-label="Change Password"
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-white/5 hover:text-white transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <KeyRound className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && t('Change Password')}
          {iconsOnly && <CollapsedTooltip label="Change Password" />}
        </button>
        <button
          onClick={signOut}
          aria-label="Sign Out"
          className={`group relative w-full flex items-center rounded-xl text-sm font-medium min-w-0 text-slate-400 hover:bg-red-500/10 hover:text-red-300 transition ${
            iconsOnly ? 'justify-center px-0 py-2.5' : 'flex-col justify-center gap-1 px-1 py-2 text-[10px] leading-tight text-center'
          }`}
        >
          <LogOut className="w-4 h-4 flex-shrink-0" />
          {!iconsOnly && t('Sign Out')}
          {iconsOnly && <CollapsedTooltip label="Sign Out" />}
        </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className={`hidden lg:block fixed inset-y-0 left-0 z-40 transition-[width] duration-300 ease-in-out ${collapsed ? 'w-[76px]' : 'w-64'}`}>
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
            {sidebar}
          </aside>
        </div>
      )}

      {/* Mobile top bar */}
      <header
        className="keep-dark lg:hidden sticky top-0 z-30 flex items-center gap-3 bg-slate-900 px-4 py-3 text-white shadow-md"
        style={{ paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
      >
        <button onClick={() => setMobileOpen(true)} className="p-1.5 -ml-1.5 rounded-lg hover:bg-white/10" aria-label="Open menu">
          <Menu className="w-5 h-5" />
        </button>
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-400 to-teal-500 flex items-center justify-center">
          <Stethoscope className="w-4 h-4 text-white" />
        </div>
        <p className="font-semibold truncate flex-1">{currentLabel}</p>
        <button onClick={() => setShowSearch(true)} className="p-1.5 -mr-1.5 rounded-lg hover:bg-white/10" aria-label="Search">
          <Search className="w-5 h-5" />
        </button>
      </header>

      <div className={`transition-[margin] duration-300 ease-in-out ${collapsed ? 'lg:ml-[76px]' : 'lg:ml-64'}`}>
        <main className="px-4 py-5 sm:px-6 sm:py-7 max-w-7xl mx-auto pb-28 lg:pb-8">
          {!online && (
            <div role="status" className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <WifiOff className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span><strong>You're offline.</strong> Showing the data last loaded on this device. You can keep entering — new entries are saved on this phone and upload when you're back online.</span>
            </div>
          )}
          {offline.waiting > 0 && (
            <div role="status" className="mb-4 flex flex-wrap items-center gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
              <UploadCloud className="w-4 h-4 flex-shrink-0" />
              <span className="flex-1">{offline.waiting} entr{offline.waiting === 1 ? 'y is' : 'ies are'} saved on this phone, waiting to upload. They may not show in lists until uploaded.</span>
              {online && <button onClick={() => offline.syncNow()} className="text-xs font-semibold text-sky-700 underline">Upload now</button>}
            </div>
          )}
          {offline.failed.length > 0 && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span className="flex-1">{offline.failed.length} entr{offline.failed.length === 1 ? 'y' : 'ies'} saved offline could not be uploaded: {offline.failed.slice(0, 3).map((f) => `${f.label} (${f.error})`).join('; ')}. Please enter {offline.failed.length === 1 ? 'it' : 'them'} again.</span>
              <button onClick={offline.clearFailed} aria-label="Dismiss"><X className="w-4 h-4" /></button>
            </div>
          )}
          <div key={refreshKey}>{children}</div>
        </main>
      </div>

      {showChangePassword && <ChangePasswordModal onClose={() => setShowChangePassword(false)} />}
      {showBackup && <BackupModal onClose={() => setShowBackup(false)} />}
      {showBin && <RecycleBinModal onClose={() => setShowBin(false)} />}
      {showSearch && <SearchPalette initialQuery={searchQuery} onClose={() => { setShowSearch(false); setSearchQuery(''); }} onNavigate={onNavigate} onOpenPatient={onOpenPatient} />}

      {/* Desktop: floating Speak button */}
      <button onClick={() => setShowAssistant(true)} className="hidden lg:flex fixed bottom-6 right-6 z-30 items-center gap-2 rounded-full bg-gradient-to-r from-sky-600 to-violet-600 px-5 py-3 text-sm font-semibold text-white shadow-xl shadow-sky-900/20 hover:scale-105 active:scale-95 transition">
        <Mic className="w-4 h-4" /> {t('Speak')}
      </button>

      {/* Phone: bottom tab bar with Speak in the middle */}
      <nav className="keep-dark lg:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-900/95 backdrop-blur border-t border-white/10" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }} aria-label="Main">
        <div className="grid grid-cols-5 items-end h-16">
          {([['dashboard', 'Home', LayoutDashboard], ['hospitals', 'Hospitals', Building2]] as [View, string, typeof Mic][]).map(([v, label, Icon]) => tabBtn(v, label, Icon))}
          <div className="flex justify-center">
            <button onClick={() => setShowAssistant(true)} className="-mt-6 w-14 h-14 rounded-full bg-gradient-to-br from-sky-500 to-violet-600 text-white shadow-lg shadow-sky-900/40 flex items-center justify-center active:scale-95 transition ring-4 ring-slate-900" aria-label={t('Speak')}>
              <Mic className="w-6 h-6" />
            </button>
          </div>
          {([['photos', 'Photos', Camera]] as [View, string, typeof Mic][]).map(([v, label, Icon]) => tabBtn(v, label, Icon))}
          <button onClick={() => setMobileOpen(true)} className="flex flex-col items-center justify-center gap-0.5 h-full text-slate-400 active:text-white">
            <Menu className="w-5 h-5" /><span className="text-[10px] font-medium">{t('More')}</span>
          </button>
        </div>
      </nav>

      {showAssistant && user && (
        <AssistantSheet userId={user.id} onClose={() => setShowAssistant(false)} onNavigate={onNavigate}
          onSearch={(q) => { setSearchQuery(q); setShowSearch(true); }} />
      )}
      <UndoToast onRestored={() => setRefreshKey((k) => k + 1)} />
      {showAiSettings && user && <AiSettingsModal userId={user.id} onClose={() => setShowAiSettings(false)} />}
    </div>
  );
}
