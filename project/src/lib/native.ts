import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

// Bridge to the Android app's native features (see android/.../ClinicalPhotosPlugin.java).
// In a normal browser isNativeApp() is false and none of this is used.

export interface DetectedBox { x: number; y: number; w: number; h: number }
export interface DetectedLine extends DetectedBox { text: string }

interface ClinicalPhotosPlugin {
  listFolder(o: { folder?: string }): Promise<{ items: { uri: string; name: string; size: number }[] }>;
  readImage(o: { uri: string }): Promise<{ data: string; mimeType: string }>;
  deleteImages(o: { uris: string[] }): Promise<{ deleted: boolean }>;
  getSharedImages(): Promise<{ items: { uri: string; name: string }[] }>;
  clearShared(): Promise<void>;
  analyzeImage(o: { data: string }): Promise<{ faces: DetectedBox[]; lines: DetectedLine[] }>;
  addListener(event: 'sharedImages', fn: (d: { count: number }) => void): Promise<PluginListenerHandle>;
  googleAuthorize(o: { scopes: string[]; interactive?: boolean }): Promise<{ accessToken: string }>;
  openExternal(o: { url: string }): Promise<void>;
  http(o: { method: string; url: string; headers?: Record<string, string>; bodyBase64?: string; bodyText?: string }): Promise<{ status: number; body: string; etag?: string }>;
  addListener(event: 'oauthRedirect', fn: (d: { url: string }) => void): Promise<PluginListenerHandle>;
  canAuthenticate(): Promise<{ available: boolean; reason: '' | 'no-lock-set' | 'unsupported' }>;
  authenticate(o: { reason?: string }): Promise<{ success: boolean; message?: string }>;
  shareFile(o: { data: string; name: string; mimeType?: string; text?: string; phone?: string; whatsapp?: boolean }): Promise<void>;
}

export const ClinicalPhotos = registerPlugin<ClinicalPhotosPlugin>('ClinicalPhotos');

export const isNativeApp = () => Capacitor.isNativePlatform();

export const GALLERY_FOLDER = 'Intraoperative Images';
/** Fired on window when photos were shared into the app (WhatsApp → Share). */
export const SHARED_EVENT = 'case-photos-shared';

/** Read a gallery/shared image as a File (original bytes, so EXIF time is kept). */
export async function nativeFile(uri: string, name: string): Promise<File> {
  const { data, mimeType } = await ClinicalPhotos.readImage({ uri });
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: mimeType || 'image/jpeg' });
}

const REMINDER_ID = 7001;
const SORT_ID = 7002;

/**
 * One local notification at 7 pm while photo cases wait for review
 * ("2 cases waiting for review"). Re-scheduled whenever the count changes;
 * cancelled when nothing is pending.
 */
export async function scheduleReviewReminder(reviewCases: number, inbox: number) {
  if (!isNativeApp()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: REMINDER_ID }, { id: SORT_ID }] });
    if (reviewCases === 0 && inbox === 0) return;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && (await LocalNotifications.requestPermissions()).display !== 'granted') return;
    const at = new Date();
    at.setHours(19, 0, 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    const parts = [
      reviewCases > 0 && `${reviewCases} case${reviewCases === 1 ? '' : 's'} waiting for review`,
      inbox > 0 && `${inbox} photo${inbox === 1 ? '' : 's'} to sort`,
    ].filter(Boolean);
    const notifications = [{ id: REMINDER_ID, title: 'Case Photos', body: `${parts.join(' · ')}.`, schedule: { at, allowWhileIdle: true } }];
    // New photos with no case yet: a quick nudge 30 minutes later, while the
    // OT list is fresh in mind (replaced each time the app is opened).
    if (inbox > 0) {
      notifications.push({
        id: SORT_ID,
        title: 'Photos need a case',
        body: `${inbox} new photo${inbox === 1 ? '' : 's'} — tap to pick the patient from today's OT list.`,
        schedule: { at: new Date(Date.now() + 30 * 60_000), allowWhileIdle: true },
      });
    }
    await LocalNotifications.schedule({ notifications });
  } catch {
    /* notifications unavailable — the Dashboard alert still shows */
  }
}

export const MONTHLY_SUMMARY_NOTIFICATION_ID = 7301;

/** Android: a reminder at 9 am on the 1st of next month that last month's summary is ready. */
export async function scheduleMonthlySummaryReminder() {
  if (!isNativeApp()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return; // asked for by the Case Photos reminder; never nag here
    const at = new Date();
    at.setMonth(at.getMonth() + 1, 1);
    at.setHours(9, 0, 0, 0);
    await LocalNotifications.cancel({ notifications: [{ id: MONTHLY_SUMMARY_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({ notifications: [{
      id: MONTHLY_SUMMARY_NOTIFICATION_ID, title: 'Monthly summary ready',
      body: "Last month's cases, OP and revenue — tap to view and send to your WhatsApp.",
      schedule: { at, allowWhileIdle: true },
    }] });
  } catch {
    /* notifications unavailable — the Dashboard card still shows */
  }
}

/** Android: daily class reminders from 5 days before each upcoming class (replaces the earlier set). */
export async function scheduleClassReminders(classes: import('./classReminders').ReminderClass[]) {
  if (!isNativeApp()) return;
  try {
    const { planClassReminders, CLASS_REMINDER_ID_BASE, CLASS_REMINDER_MAX } = await import('./classReminders');
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: Array.from({ length: CLASS_REMINDER_MAX }, (_, i) => ({ id: CLASS_REMINDER_ID_BASE + i })) });
    const plan = planClassReminders(classes, new Date());
    if (!plan.length) return;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted' && (await LocalNotifications.requestPermissions()).display !== 'granted') return;
    await LocalNotifications.schedule({ notifications: plan.map((p) => ({ id: p.id, title: p.title, body: p.body, schedule: { at: p.at, allowWhileIdle: true } })) });
  } catch {
    /* notifications unavailable — the Dashboard still lists upcoming classes */
  }
}

// ---------- Automatic hospital entry / exit (Android geofencing) ----------

export interface GeofenceHospital { id: string; name: string; lat: number; lng: number; radius: number }
interface HospitalGeofencePlugin {
  status(): Promise<{ enabled: boolean; foreground: boolean; background: boolean; count: number; playServices: boolean }>;
  requestForeground(): Promise<{ granted: boolean }>;
  requestBackground(): Promise<{ granted: boolean }>;
  setHospitals(o: { hospitals: GeofenceHospital[] }): Promise<{ registered: number }>;
  disable(): Promise<void>;
  takeEvents(): Promise<{ events: { hospitalId: string; type: 'enter' | 'exit'; time: number }[] }>;
}
export const HospitalGeofence = registerPlugin<HospitalGeofencePlugin>('HospitalGeofence');

/** True when this Android app build has the entry / exit plugin (built after 24 Dec 2026). */
export async function geofenceAvailable() {
  if (!isNativeApp()) return false;
  try { await HospitalGeofence.status(); return true; } catch { return false; }
}
