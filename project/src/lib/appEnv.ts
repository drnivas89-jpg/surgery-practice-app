import { SITE_ORIGIN } from './cloud/config';

// Which copy of the app is this?
//  - 'live': the real app (surgery-practice-app.vercel.app or the Android app)
//  - 'test': the separate test copy with its own test database
//            (Vercel Preview with VITE_APP_ENV=test)
//  - 'preview-live-data': a preview build still pointing at the real
//            database — shown with a red warning so nothing is changed by mistake
export type AppEnv = 'live' | 'test' | 'preview-live-data' | 'local';

export function appEnv(): AppEnv {
  if (import.meta.env.VITE_APP_ENV === 'test') return 'test';
  if (typeof window === 'undefined') return 'live';
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return 'local';
  if (window.location.origin === SITE_ORIGIN || window.location.protocol.startsWith('capacitor')) return 'live';
  if (host.endsWith('.vercel.app')) return 'preview-live-data';
  return 'live';
}

export const isTestCopy = () => appEnv() === 'test';
