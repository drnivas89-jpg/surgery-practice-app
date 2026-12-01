import { useRef, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { X, DatabaseBackup, FileSpreadsheet, FileJson, CheckCircle2, AlertCircle, Upload, Cloud } from 'lucide-react';
import { AutoBackupState, BACKUP_FOLDER, connectedClouds, readAutoBackup, runCloudBackup } from '@/lib/autoBackup';
import { providerInfo } from '@/lib/cloud/providers';
import { fetchAllData, downloadExcelBackup, downloadJsonBackup, recordBackupDone, lastBackupDate, restoreJsonBackup, BackupData } from '@/lib/backup';
import { formatDate } from '@/lib/helpers';

export default function BackupModal({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cache, setCache] = useState<BackupData | null>(null);
  const last = lastBackupDate();
  const { user } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirmRestore, setConfirmRestore] = useState<File | null>(null);
  const clouds = user ? connectedClouds(user.id) : [];
  const [auto, setAuto] = useState<AutoBackupState>(() => (user ? readAutoBackup(user.id) : {}));

  const cloudNow = async () => {
    if (!user) return;
    setError(null);
    setDone(null);
    setBusy('Backing up to your cloud…');
    const s = await runCloudBackup(user.id, { interactive: true });
    setAuto(s);
    setBusy(null);
    if (s.lastError) setError(s.lastError);
    else setDone(`Backed up to ${(s.savedTo || []).join(', ')}.`);
  };

  const restore = async (file: File) => {
    if (!user) return;
    setConfirmRestore(null);
    setError(null);
    setDone(null);
    setBusy('Restoring…');
    try {
      const r = await restoreJsonBackup(file, user.id);
      const failed = r.perTable.filter((t) => t.error);
      setDone(`Restore finished — missing records were added back (existing ones untouched). Refresh the page to see them.${failed.length ? ` Skipped: ${failed.map((t) => t.table).join(', ')}.` : ''}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setBusy(null);
    }
  };

  const run = async (kind: 'excel' | 'json') => {
    setError(null);
    setDone(null);
    try {
      let data = cache;
      if (!data) {
        data = await fetchAllData((t) => setBusy(`Reading ${t.replace(/_/g, ' ')}…`));
        setCache(data);
      }
      setBusy('Preparing file…');
      if (kind === 'excel') await downloadExcelBackup(data); else downloadJsonBackup(data);
      recordBackupDone();
      const total = Object.values(data).reduce((s, rows) => s + rows.length, 0);
      setDone(`${kind === 'excel' ? 'Excel' : 'JSON'} backup downloaded — ${total.toLocaleString('en-IN')} records.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Backup failed.');
    } finally {
      setBusy(null);
    }
  };

  const option = (kind: 'excel' | 'json', Icon: typeof FileSpreadsheet, title: string, hint: string, tone: string) => (
    <button
      onClick={() => run(kind)}
      disabled={!!busy}
      className="w-full flex items-start gap-3 rounded-xl border border-slate-200 p-4 text-left hover:border-sky-300 hover:bg-sky-50/40 transition disabled:opacity-50"
    >
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${tone}`}><Icon className="w-5 h-5" /></div>
      <div>
        <p className="text-sm font-semibold text-slate-800">{title}</p>
        <p className="text-xs text-slate-500 mt-0.5">{hint}</p>
      </div>
    </button>
  );

  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-sky-100 text-sky-600 flex items-center justify-center"><DatabaseBackup className="w-5 h-5" /></div>
          <div className="flex-1">
            <h2 className="font-semibold text-slate-800">Backup your data</h2>
            <p className="text-xs text-slate-500">{last ? `Last backup on this device: ${formatDate(last)}` : 'No backup taken on this device yet'}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className={`rounded-xl border p-3 mb-3 text-sm ${clouds.length ? (auto.lastError ? 'border-rose-200 bg-rose-50' : 'border-emerald-200 bg-emerald-50') : 'border-slate-200 bg-slate-50'}`}>
          <p className="font-semibold text-slate-800 flex items-center gap-1.5"><Cloud className="w-4 h-4" /> Automatic weekly backup</p>
          {clouds.length ? (
            <>
              <p className="text-xs text-slate-600 mt-1">
                Every 7 days, when the app is opened, a full backup is saved to {clouds.map((c) => providerInfo(c.kind).label).join(', ')} (folder “Surgery Practice / {BACKUP_FOLDER}”).
                {auto.lastSuccess ? ` Last saved ${formatDate(auto.lastSuccess)}.` : ' Not run yet.'}
              </p>
              {auto.lastError && <p className="text-xs text-rose-700 mt-1">Last attempt failed: {auto.lastError}</p>}
              <button onClick={cloudNow} disabled={!!busy} className="mt-2 px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-semibold disabled:opacity-50">Back up to cloud now</button>
            </>
          ) : (
            <p className="text-xs text-slate-500 mt-1">Connect Google Drive, OneDrive, Dropbox or other storage in Case Photos → Cloud storage, and your data is backed up there automatically every week.</p>
          )}
        </div>

        <div className="space-y-2.5">
          {option('excel', FileSpreadsheet, 'Excel workbook', 'Readable — one sheet per record type. Open in Excel or Google Sheets.', 'bg-emerald-100 text-emerald-600')}
          {option('json', FileJson, 'Complete JSON file', 'Every field exactly as stored — keep this one for a full restore.', 'bg-violet-100 text-violet-600')}
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100">
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) setConfirmRestore(f); e.target.value = ''; }} />
          {confirmRestore ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p>Restore <strong>{confirmRestore.name}</strong>? Only records missing from the app are added back — nothing existing is changed or deleted.</p>
              <div className="flex gap-2 mt-2">
                <button onClick={() => restore(confirmRestore)} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold">Restore</button>
                <button onClick={() => setConfirmRestore(null)} className="px-3 py-1.5 rounded-lg text-xs text-amber-800">Cancel</button>
              </div>
            </div>
          ) : (
            <button onClick={() => fileRef.current?.click()} disabled={!!busy} className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm font-medium text-slate-600 hover:border-sky-400 hover:text-sky-700 transition disabled:opacity-50">
              <Upload className="w-4 h-4" /> Restore from a JSON backup file
            </button>
          )}
        </div>

        {busy && <p className="text-sm text-slate-500 mt-4 flex items-center gap-2"><span className="w-4 h-4 border-2 border-sky-200 border-t-sky-600 rounded-full animate-spin" /> {busy}</p>}
        {done && <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3 mt-4 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 flex-shrink-0" /> {done}</p>}
        {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3 mt-4 flex items-center gap-2"><AlertCircle className="w-4 h-4 flex-shrink-0" /> {error}</p>}

        <p className="text-[11px] text-slate-400 mt-4">Photos and scans stay safely in your Supabase storage; the backup lists where each one is stored. Save backup files somewhere safe, such as Google Drive.</p>
      </div>
    </div>
  );
}
