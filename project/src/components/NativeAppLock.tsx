import { useCallback, useEffect, useRef, useState } from 'react';
import { Fingerprint, ShieldAlert, X } from 'lucide-react';
import { ClinicalPhotos, isNativeApp } from '@/lib/native';
import { isAssistantMode } from '@/lib/assistantMode';

const RELOCK_AFTER_MS = 5 * 60_000;

/**
 * Android app only: fingerprint / face / phone-PIN lock when the app opens
 * and after 5 minutes in the background, so a borrowed or lost phone can't
 * open patient records. Not used in Assistant mode (the assistant can't
 * unlock; leaving Assistant mode itself needs the doctor's unlock).
 */
export default function NativeAppLock() {
  const native = isNativeApp();
  const [locked, setLocked] = useState(native && !isAssistantMode());
  const [noLock, setNoLock] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const hiddenAt = useRef<number | null>(null);
  const prompting = useRef(false);

  const unlock = useCallback(async () => {
    if (prompting.current) return;
    prompting.current = true;
    setMessage(null);
    try {
      const { available, reason } = await ClinicalPhotos.canAuthenticate();
      if (!available) {
        // Phone has no screen lock: nothing to check against. Don't trap the
        // doctor out of the app — but say why the lock isn't protecting it.
        setNoLock(reason === 'no-lock-set');
        setLocked(false);
        return;
      }
      const { success, message: msg } = await ClinicalPhotos.authenticate({ reason: 'Unlock to see patient records' });
      if (success) setLocked(false);
      else setMessage(msg || 'Not unlocked.');
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      prompting.current = false;
    }
  }, []);

  useEffect(() => {
    if (!native) return;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt.current = Date.now();
      } else if (hiddenAt.current && Date.now() - hiddenAt.current > RELOCK_AFTER_MS && !isAssistantMode()) {
        setLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [native]);

  useEffect(() => { if (locked) unlock(); }, [locked, unlock]);

  if (!native) return null;

  if (locked) {
    return (
      <div className="keep-dark fixed inset-0 z-[200] bg-slate-950 text-white flex flex-col items-center justify-center gap-5 p-6 text-center">
        <img src="/icon-192.png" alt="" className="w-16 h-16 rounded-2xl" />
        <div>
          <p className="text-lg font-semibold">Surgery Practice is locked</p>
          <p className="text-sm text-slate-400 mt-1">Use your fingerprint, face or phone PIN.</p>
        </div>
        <button onClick={unlock} className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-sky-600 font-semibold hover:bg-sky-500">
          <Fingerprint className="w-5 h-5" /> Unlock
        </button>
        {message && <p className="text-xs text-rose-300 max-w-xs">{message}</p>}
      </div>
    );
  }

  if (noLock) {
    return (
      <div className="fixed bottom-4 inset-x-4 z-[150] flex justify-center">
        <div className="max-w-md rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-sm px-4 py-3 shadow-lg flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span className="flex-1">Your phone has no screen lock, so the app lock can't protect patient photos. Set a fingerprint or PIN in Android Settings → Security.</span>
          <button onClick={() => setNoLock(false)} aria-label="Dismiss"><X className="w-4 h-4" /></button>
        </div>
      </div>
    );
  }
  return null;
}
