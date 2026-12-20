// Class reminders: one notification every day at 8 am from 5 days before a
// class up to the day itself. Pure planning here; native.ts schedules them.

export const CLASS_REMINDER_DAYS = 5;
export const CLASS_REMINDER_HOUR = 8;
export const CLASS_REMINDER_ID_BASE = 8000;
export const CLASS_REMINDER_MAX = 120;

export interface ReminderClass { id: string; topic: string; class_type: string; class_date: string | null; class_time: string; location: string; hasSlides: boolean }
export interface PlannedReminder { id: number; at: Date; title: string; body: string }

export function planClassReminders(classes: ReminderClass[], now: Date): PlannedReminder[] {
  const out: PlannedReminder[] = [];
  const sorted = classes.filter((c) => c.class_date).sort((a, b) => a.class_date!.localeCompare(b.class_date!));
  for (const c of sorted) {
    const [y, m, d] = c.class_date!.substring(0, 10).split('-').map(Number);
    for (let before = CLASS_REMINDER_DAYS; before >= 0; before--) {
      const at = new Date(y, m - 1, d - before, CLASS_REMINDER_HOUR, 0, 0, 0);
      if (at.getTime() <= now.getTime()) continue;
      if (out.length >= CLASS_REMINDER_MAX) return out;
      const when = before === 0 ? 'Today' : before === 1 ? 'Tomorrow' : `In ${before} days`;
      const name = c.topic || c.class_type || 'Class';
      out.push({
        id: CLASS_REMINDER_ID_BASE + out.length,
        at,
        title: `${when}: ${name}`,
        body: [c.class_time, c.location, c.hasSlides ? 'Slides attached' : 'No slides attached yet'].filter(Boolean).join(' · '),
      });
    }
  }
  return out;
}
