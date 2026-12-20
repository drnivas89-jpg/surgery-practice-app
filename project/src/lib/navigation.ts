// One-shot requests passed between pages (e.g. Dashboard "New patient" opens
// the registration form on the Hospitals page). Kept in sessionStorage so
// nothing lingers after the app is closed.
export const OPEN_NEW_PATIENT_KEY = 'nav:open-new-patient';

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
