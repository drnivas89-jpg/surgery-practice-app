import { useState } from 'react';
import { appEnv } from '@/lib/appEnv';
import { loadSampleData } from '@/lib/sampleData';
import { useAuth } from '@/lib/auth';

// A strip at the very top that says which copy of the app this is.
export default function EnvBanner() {
  const env = appEnv();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (env === 'test') {
    const fill = async () => {
      if (!confirm('Add sample hospitals, patients and entries to this TEST copy?')) return;
      setBusy(true);
      try { setMsg(await loadSampleData()); } catch (e) { setMsg((e as Error).message); }
      setBusy(false);
    };
    return (
      <div className="sticky top-0 z-[60] bg-amber-400 text-amber-950 text-xs sm:text-sm font-semibold px-3 py-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center">
        <span>TEST COPY · test data only — nothing here changes your real records</span>
        {user && <button onClick={fill} disabled={busy} className="underline disabled:opacity-50">{busy ? 'Adding…' : 'Add sample data'}</button>}
        {msg && <span className="font-normal">{msg}</span>}
      </div>
    );
  }
  if (env === 'preview-live-data') {
    return (
      <div className="sticky top-0 z-[60] bg-rose-600 text-white text-xs sm:text-sm font-semibold px-3 py-1.5 text-center">
        PREVIEW connected to your REAL data — look only; don’t add or change anything here.
      </div>
    );
  }
  return null;
}
