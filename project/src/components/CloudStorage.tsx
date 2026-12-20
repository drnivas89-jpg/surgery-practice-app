import { useEffect, useState } from 'react';
import { syncDocuments } from '@/lib/cloud/docSync';
import { CheckCircle2, Cloud, Loader2, Plug, RefreshCw, Unplug, X } from 'lucide-react';
import { connect, PROVIDERS, ProviderInfo } from '@/lib/cloud/providers';
import { CLOUD_EVENT, Connection, loadConnections, ProviderKind, removeConnection } from '@/lib/cloud/store';
import { isNativeApp } from '@/lib/native';

interface Props {
  userId: string;
  onClose: () => void;
  /** Run a backup now (interactive, so expired sign-ins can be renewed). */
  onSyncNow: () => Promise<void>;
  syncing: string | null;
}

// Each doctor connects their own storage. Sign-ins and keys stay on this
// device; approved photos are copied there after every approval.
export default function CloudStorage({ userId, onClose, onSyncNow, syncing }: Props) {
  const [connections, setConnections] = useState<Connection[]>(() => loadConnections(userId));
  const [busy, setBusy] = useState<ProviderKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openForm, setOpenForm] = useState<ProviderKind | null>(null);
  const [fields, setFields] = useState<Partial<Connection>>({});
  const [docStatus, setDocStatus] = useState<string | null>(null);
  const copyDocuments = async () => {
    setDocStatus('Copying documents…');
    const r = await syncDocuments(userId, { interactive: true, force: true });
    setDocStatus(r.errors.length ? r.errors.join(' · ') : r.uploaded ? `Copied ${r.uploaded} document${r.uploaded === 1 ? '' : 's'}.` : 'All documents are already copied.');
  };

  useEffect(() => {
    const sync = () => setConnections(loadConnections(userId));
    window.addEventListener(CLOUD_EVENT, sync);
    return () => window.removeEventListener(CLOUD_EVENT, sync);
  }, [userId]);

  const doConnect = async (p: ProviderInfo) => {
    if (p.form && openForm !== p.kind) { setOpenForm(p.kind); setFields({}); return; }
    setBusy(p.kind);
    setError(null);
    try {
      await connect(userId, p.kind, fields);
      setOpenForm(null);
      setFields({});
      await onSyncNow();
    } catch (e) {
      setError(`${p.label}: ${(e as Error).message}`);
    }
    setBusy(null);
  };

  const disconnect = (p: ProviderInfo) => {
    if (!confirm(`Disconnect ${p.label} on this device? Photos already copied there stay in your ${p.label}.`)) return;
    removeConnection(userId, p.kind);
  };

  const connected = connections.length;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-[70] sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl p-5 max-h-[92vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-800 inline-flex items-center gap-2"><Cloud className="w-5 h-5 text-sky-600" /> Your cloud storage</h2>
            <p className="text-xs text-slate-500 mt-1">
              Approved, de-identified photos are copied into <strong>your own</strong> account, in a “Surgery Practice” folder with one folder per case. Patient names are never used.
              Choose one or more. Your sign-ins stay on this {isNativeApp() ? 'phone' : 'device'} — connect again on each device you use.
            </p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-2">
          {PROVIDERS.map((p) => {
            const c = connections.find((x) => x.kind === p.kind);
            const ready = p.ready();
            return (
              <div key={p.kind} className={`rounded-xl border p-3 ${c ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200'}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800 inline-flex items-center gap-1.5">
                      {c && <CheckCircle2 className="w-4 h-4 text-emerald-600" />} {p.label}
                    </p>
                    <p className="text-xs text-slate-500">
                      {c ? `Connected: ${c.account}${c.lastSyncAt ? ` · last backup ${new Date(c.lastSyncAt).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}` : ''}` : p.blurb}
                    </p>
                    {c?.lastError && <p className="text-xs text-rose-600 mt-0.5">{c.lastError}</p>}
                    {!ready && <p className="text-xs text-amber-700 mt-0.5">Not available yet — the app owner still has to register the app with {p.label}.</p>}
                  </div>
                  {c ? (
                    <div className="flex gap-1.5">
                      {c.lastError && ready && (
                        <button onClick={() => doConnect(p)} disabled={!!busy} className="btn-secondary py-1.5 text-xs"><RefreshCw className="w-3.5 h-3.5" /> Sign in again</button>
                      )}
                      <button onClick={() => disconnect(p)} className="btn-secondary py-1.5 text-xs"><Unplug className="w-3.5 h-3.5" /> Disconnect</button>
                    </div>
                  ) : (
                    <button onClick={() => doConnect(p)} disabled={!ready || !!busy} className="btn-primary py-1.5 text-xs">
                      {busy === p.kind ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plug className="w-3.5 h-3.5" />} Connect
                    </button>
                  )}
                </div>
                {openForm === p.kind && !c && p.form && (
                  <form onSubmit={(e) => { e.preventDefault(); doConnect(p); }} className="mt-3 grid gap-2">
                    {p.form.map((f) => (
                      <label key={f.key} className="text-xs text-slate-600">
                        {f.label}
                        <input
                          type={f.secret ? 'password' : 'text'} required={!f.optional} autoComplete="off" spellCheck={false}
                          value={(fields[f.key] as string) || ''} placeholder={f.placeholder}
                          onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                          className="form-input mt-1 py-2 text-sm"
                        />
                      </label>
                    ))}
                    {!isNativeApp() && (
                      <p className="text-[11px] text-slate-400">
                        In a web browser your {p.kind === 's3' ? 'bucket' : 'server'} must allow uploads from this site (CORS). The Android app doesn't need this.
                      </p>
                    )}
                    <div className="flex gap-2">
                      <button type="submit" disabled={!!busy} className="btn-primary py-1.5 text-xs">{busy === p.kind ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Test & save</button>
                      <button type="button" onClick={() => setOpenForm(null)} className="btn-secondary py-1.5 text-xs">Cancel</button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>

        {error && <p className="text-sm text-rose-600">{error}</p>}
        {connected > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button onClick={() => { setError(null); onSyncNow(); }} disabled={!!syncing} className="btn-primary">
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} {syncing || 'Back up now'}
            </button>
            <span className="text-xs text-slate-500">{connected === 1 ? 'Saving to 1 place' : `Dual backup: saving to ${connected} places`} besides the app.</span>
          </div>
        )}
        {connected > 0 && (
          <div className="rounded-xl bg-slate-50 p-3 space-y-2">
            <p className="text-xs text-slate-600">Also copied once a day, into <strong>Surgery Practice › Documents</strong>: class PPTs, discharge summaries, HPE / FNAC reports and investigation files. The weekly full backup goes there too.</p>
            <button onClick={copyDocuments} disabled={docStatus === 'Copying documents…'} className="btn-secondary py-1.5 text-xs"><RefreshCw className="w-3.5 h-3.5" /> Copy documents now</button>
            {docStatus && <p className="text-xs text-slate-500">{docStatus}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
