import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, CloudOff, Loader2, LogOut, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { addPhotos, flushQueue, listQueued, QUEUE_EVENT } from '@/lib/casePhotos';
import { AssistantSession, endAssistantMode } from '@/lib/assistantMode';
import { ClinicalPhotos, isNativeApp } from '@/lib/native';

// Camera-only screen for an assistant. No navigation, no patient names, no
// archive. Photos go straight to the chosen case and wait for the doctor's
// review; leaving needs the doctor's fingerprint/PIN (app) or password (web).
export default function AssistantCamera({ session }: { session: AssistantSession }) {
  const { user } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [taken, setTaken] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [queued, setQueued] = useState(0);
  const [exiting, setExiting] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const refresh = () => listQueued(user.id).then((q) => setQueued(q.length));
    const retry = () => flushQueue(user.id).then(refresh);
    refresh();
    window.addEventListener('online', retry);
    window.addEventListener(QUEUE_EVENT, refresh);
    return () => { window.removeEventListener('online', retry); window.removeEventListener(QUEUE_EVENT, refresh); };
  }, [user]);

  // Release thumbnail memory only when the screen closes.
  const takenRef = useRef<string[]>([]);
  takenRef.current = taken;
  useEffect(() => () => takenRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const onFiles = async (list: FileList | null) => {
    const files = Array.from(list || []);
    if (input.current) input.current.value = '';
    if (!user || files.length === 0) return;
    setTaken((t) => [...files.map((f) => URL.createObjectURL(f)), ...t].slice(0, 12));
    setSaving(true);
    await addPhotos(user.id, files, { source: 'camera', surgeryId: session.surgeryId });
    setSaving(false);
  };

  const exit = async () => {
    setError(null);
    if (isNativeApp()) {
      try {
        const { available } = await ClinicalPhotos.canAuthenticate();
        if (available) {
          const { success } = await ClinicalPhotos.authenticate({ reason: 'Leave Assistant mode' });
          if (success) endAssistantMode();
          return;
        }
      } catch { /* fall back to password */ }
    }
    setExiting(true);
  };

  const exitWithPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    const { error: err } = await supabase.auth.signInWithPassword({ email: user.email, password });
    if (err) setError('Wrong password.');
    else endAssistantMode();
  };

  return (
    <div className="keep-dark min-h-screen bg-slate-950 text-white flex flex-col" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <header className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-wide text-sky-300 font-semibold">Assistant mode · camera only</p>
          <p className="font-semibold truncate">{session.label}</p>
        </div>
        <button onClick={exit} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 text-sm font-semibold hover:bg-white/20"><LogOut className="w-4 h-4" /> Exit</button>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center gap-6 p-6 text-center">
        <button
          onClick={() => input.current?.click()}
          className="w-44 h-44 rounded-full bg-sky-600 hover:bg-sky-500 active:scale-95 transition flex flex-col items-center justify-center gap-2 shadow-2xl shadow-sky-900/50"
        >
          <Camera className="w-14 h-14" />
          <span className="font-semibold">Take photo</span>
        </button>
        <input ref={input} type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => onFiles(e.target.files)} />
        <p className="text-sm text-slate-300 inline-flex items-center gap-2">
          {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</>
            : queued > 0 ? <><CloudOff className="w-4 h-4 text-amber-300" /> {queued} saved on the phone — will upload when online</>
              : taken.length > 0 ? <><CheckCircle2 className="w-4 h-4 text-emerald-400" /> {taken.length} photo{taken.length === 1 ? '' : 's'} saved to the case</>
                : 'Photos go straight to this case for the surgeon to review. They are not saved in the phone gallery.'}
        </p>
        {taken.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 max-w-md">
            {taken.map((u) => <img key={u} src={u} alt="" className="w-16 h-16 rounded-lg object-cover opacity-90" />)}
          </div>
        )}
      </main>

      {exiting && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-50" onClick={() => setExiting(false)}>
          <form onSubmit={exitWithPassword} className="bg-slate-900 border border-white/10 rounded-2xl p-5 w-full max-w-sm space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <p className="font-semibold">Surgeon's password to exit</p>
              <button type="button" onClick={() => setExiting(false)} aria-label="Close"><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg bg-white/10 border border-white/10 px-3 py-2.5" placeholder="Password" autoComplete="current-password" />
            {error && <p className="text-sm text-rose-300">{error}</p>}
            <button type="submit" className="w-full py-2.5 rounded-lg bg-sky-600 font-semibold hover:bg-sky-500">Exit Assistant mode</button>
          </form>
        </div>
      )}
    </div>
  );
}
