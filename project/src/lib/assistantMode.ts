// Assistant mode: the phone is handed to a resident/assistant in a
// camera-only screen for one case. Stored per device so a reload or app
// restart stays in Assistant mode until the doctor unlocks.

export interface AssistantSession {
  surgeryId: string | null;
  /** Case label without patient identity, e.g. "Case 014 - Laparoscopic cholecystectomy". */
  label: string;
  startedAt: number;
}

const KEY = 'assistantMode';
export const ASSISTANT_EVENT = 'assistant-mode-changed';

export function getAssistantSession(): AssistantSession | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as AssistantSession) : null;
  } catch {
    return null;
  }
}

export const isAssistantMode = () => getAssistantSession() !== null;

export function startAssistantMode(s: Omit<AssistantSession, 'startedAt'>) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...s, startedAt: Date.now() })); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(ASSISTANT_EVENT));
}

export function endAssistantMode() {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(ASSISTANT_EVENT));
}
