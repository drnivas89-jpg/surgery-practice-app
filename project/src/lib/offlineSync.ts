import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { flushWrites, listWrites, OFFLINE_WRITES_EVENT, setOfflineUser } from './offlineWrites';

/** Send waiting offline writes now (when online), with the current sign-in. */
export async function syncOfflineWrites() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  const { data } = await supabase.auth.getSession();
  return flushWrites(data.session?.access_token || null);
}

/** Number of entries waiting to upload, plus problems from the last upload. Starts syncing on app open and when back online. */
export function useOfflineWrites(userId: string | null) {
  const [waiting, setWaiting] = useState(0);
  const [failed, setFailed] = useState<{ label: string; error: string }[]>([]);
  useEffect(() => {
    setOfflineUser(userId);
    if (!userId) return;
    const count = () => { listWrites().then((l) => setWaiting(l.length)).catch(() => {}); };
    const sync = () => { syncOfflineWrites().then((r) => { if (r?.failed.length) setFailed((f) => [...f, ...r.failed]); count(); }).catch(() => {}); };
    count();
    sync();
    window.addEventListener('online', sync);
    window.addEventListener(OFFLINE_WRITES_EVENT, count);
    const t = window.setInterval(() => { if (navigator.onLine) sync(); }, 60_000);
    return () => { window.removeEventListener('online', sync); window.removeEventListener(OFFLINE_WRITES_EVENT, count); window.clearInterval(t); };
  }, [userId]);
  return { waiting, failed, clearFailed: () => setFailed([]), syncNow: () => syncOfflineWrites() };
}
