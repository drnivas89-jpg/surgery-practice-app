// One-shot requests passed between pages (e.g. Dashboard "New patient" opens
// the registration form on the Hospitals page). Kept in sessionStorage so
// nothing lingers after the app is closed.
export const OPEN_NEW_PATIENT_KEY = 'nav:open-new-patient';
/** Fired after a request is stored, for a page that is already open. */
export const NAV_EVENT = 'nav-request';
/** Opens the Speak / type assistant (app-icon shortcut). */
export const OPEN_ASSISTANT_EVENT = 'open-assistant';

/** Read and clear a one-shot request. */
export function takeNavRequest(key: string): boolean {
  try {
    const v = sessionStorage.getItem(key);
    if (v) sessionStorage.removeItem(key);
    return !!v;
  } catch {
    return false;
  }
}

/** Prefilled new-patient form (from a spoken or scanned entry). */
export const NEW_PATIENT_PRESET_KEY = 'nav:new-patient-preset';

export function putNavPayload(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
}
/** Read and clear a one-shot request that carries data. */
export function takeNavPayload<T>(key: string): T | null {
  try {
    const v = sessionStorage.getItem(key);
    if (!v) return null;
    sessionStorage.removeItem(key);
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
}
