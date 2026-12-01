import { fyLabel, fyStartYear } from './fees';

export type Preset = 'month' | 'last6' | 'year' | 'fy' | 'all';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Report periods, all ending today (future days would otherwise count as
 * missing entries). '' start/end = all time.
 */
export function presetRange(p: Preset, today: string): { start: string; end: string } {
  const [y, m] = today.split('-').map(Number);
  switch (p) {
    case 'month': return { start: `${y}-${pad(m)}-01`, end: today };
    case 'last6': return { start: ymd(new Date(y, m - 6, 1)), end: today }; // this month + the 5 before it
    case 'year': return { start: `${y}-01-01`, end: today };
    case 'fy': return { start: `${fyStartYear(today)}-04-01`, end: today };
    default: return { start: '', end: '' };
  }
}

export function presetLabel(p: Preset, today: string): string {
  const y = Number(today.slice(0, 4));
  switch (p) {
    case 'month': return 'This month';
    case 'last6': return 'Last 6 months';
    case 'year': return `This year (Jan–Dec ${y})`;
    case 'fy': return `${fyLabel(fyStartYear(today))} (Apr–Mar)`;
    default: return 'All time';
  }
}

/** Which preset (if any) the chosen dates correspond to, for highlighting. */
export function matchPreset(start: string, end: string, today: string): Preset | null {
  const all: Preset[] = ['month', 'last6', 'year', 'fy', 'all'];
  return all.find((p) => { const r = presetRange(p, today); return r.start === start && r.end === end; }) || null;
}
