import { describe, expect, it } from 'vitest';
import { planClassReminders } from './classReminders';

describe('class reminders', () => {
  it('reminds every day from 5 days before, skipping times already passed', () => {
    const now = new Date(2026, 11, 20, 12, 0); // 20 Dec, noon
    const r = planClassReminders([{ id: 'c', topic: 'Hernia', class_type: 'UG', class_date: '2026-12-23', class_time: '10:00', location: 'Hall 2', hasSlides: false }], now);
    // 18th–20th 8 am are past (20th 8 am < noon); 21st, 22nd, 23rd remain
    expect(r.map((x) => x.at.getDate())).toEqual([21, 22, 23]);
    expect(r[0].title).toBe('In 2 days: Hernia');
    expect(r[2].title).toBe('Today: Hernia');
    expect(r[2].body).toBe('10:00 · Hall 2 · No slides attached yet');
  });
});
