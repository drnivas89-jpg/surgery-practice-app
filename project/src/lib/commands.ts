// Spoken or typed commands, understood on the phone without AI:
//   "12 OP, 2 major, 1 endoscopy, fees 5000"       -> daily log
//   "today at GH 24 hour duty"                      -> attendance
//   "casual leave tomorrow"                         -> leave
//   "OP Ramesh 45 male right inguinal hernia fees 300 review in 2 weeks" -> new patient
//   "open Ramesh" / "find 07/12/2026"               -> search
//   "check in at GH" / "reached GH at 9 am" / "check out" -> entry / exit time
//   "how many hernias this year"                    -> question (needs AI)
// Anything not understood goes to AI when the doctor has set one up.

export type LeaveSlug = 'casual' | 'medical' | 'el' | 'week_off' | 'pdo' | 'col' | 'permitted' | 'lop';

export interface DailyCommand {
  kind: 'daily';
  dayOffset: number; // 0 today, -1 yesterday, +1 tomorrow
  hospitalHint?: string;
  op?: number; opinion?: number;
  major?: number; minor?: number; bedside?: number; endoscopy?: number;
  opFees?: number; procedureFees?: number; received?: number;
  leave?: LeaveSlug;
  duty24?: boolean;
  extraDuty?: boolean;
}
export interface PatientCommand {
  kind: 'patient';
  patientType?: 'op' | 'ip' | 'opinion';
  name?: string; age?: number; sex?: 'male' | 'female' | 'other'; mobile?: string;
  diagnosis?: string; fees?: number; followUpDays?: number; hospitalHint?: string;
}
export interface VisitCommand {
  kind: 'visit';
  action: 'in' | 'out';
  hospitalHint?: string;
  /** Minutes after midnight, when a time was said ("at 9:30 am"). */
  minutes?: number;
}
export type Command =
  | DailyCommand
  | PatientCommand
  | VisitCommand
  | { kind: 'search'; query: string }
  | { kind: 'question'; text: string }
  | { kind: 'unknown'; text: string };

const WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, a: 1, an: 1,
};

/** Lower case, number words → digits, "5,000" / "rs. 500" / "₹500" → 5000 / 500. */
export function normalise(text: string): string {
  let t = ` ${text.toLowerCase().replace(/[₹]/g, ' rs ').replace(/(\d),(\d{3})/g, '$1$2').replace(/(\d),(\d{3})/g, '$1$2')} `;
  t = t.replace(/\brs\.?\s*/g, '').replace(/\brupees?\b/g, '');
  t = t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-](one|two|three|four|five|six|seven|eight|nine)\b/g,
    (_, a: string, b: string) => String(WORDS[a] + WORDS[b]));
  t = t.replace(/\b([a-z]+)\b/g, (w) => (w in WORDS && w !== 'a' && w !== 'an' ? String(WORDS[w]) : w));
  t = t.replace(/(\d+)\s*(k|thousand)\b/g, (_, n: string) => String(Number(n) * 1000));
  return t.replace(/\s+/g, ' ').trim();
}

const num = (t: string, re: RegExp): number | undefined => {
  const m = t.match(re);
  return m ? Number(m[1]) : undefined;
};

const LEAVE: [RegExp, LeaveSlug][] = [
  [/\b(casual|cl)\b/, 'casual'],
  [/\b(medical|sick)\b/, 'medical'],
  [/\b(el|earned)\b/, 'el'],
  [/\bweek ?off\b/, 'week_off'],
  [/\bpdo\b/, 'pdo'],
  [/\bcol\b/, 'col'],
  [/\bpermitted\b/, 'permitted'],
  [/\b(loss of pay|lop|unpaid)\b/, 'lop'],
];

function dayOffset(t: string): number {
  if (/\byesterday\b/.test(t)) return -1;
  if (/\btomorrow\b/.test(t)) return 1;
  return 0;
}

function hospitalHint(t: string): string | undefined {
  const m = t.match(/\b(?:at|in)\s+([a-z][a-z .&'-]*?)(?=\s+\d|\s*,|\s+(?:today|yesterday|tomorrow|op|ip|fees?|24|regular|extra|duty|casual|leave)\b|$)/);
  const h = m?.[1]?.trim().replace(/\s+(?:at|by|around|on)$/, '');
  return h && !/^(the|a|morning|evening|night)$/.test(h) ? h : undefined;
}

/** "at 9:30", "9.30 pm", "at 9 am", "at 17:45" → minutes after midnight. */
export function spokenTime(t: string): number | undefined {
  const m = t.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.?|p\.m\.?)(?=\s|$)/) || t.match(/\bat\s+(\d{1,2})[:.](\d{2})\b()/);
  if (!m) return undefined;
  let h = Number(m[1]); const min = Number(m[2] || 0);
  const ap = (m[3] || '').replace(/\./g, '');
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

function followUpDays(t: string): number | undefined {
  const m = t.match(/\b(?:review|follow ?up|revisit|come back)\s*(?:after|in)?\s*(\d+)\s*(day|week|month)s?\b/);
  if (!m) return undefined;
  return Number(m[1]) * (m[2] === 'week' ? 7 : m[2] === 'month' ? 30 : 1);
}

export function parseCommand(input: string): Command {
  const raw = input.trim();
  const t = normalise(raw);
  if (!t) return { kind: 'unknown', text: raw };

  // Questions about the doctor's own data
  if (/^(how many|how much|which|what|total|show me how|did i|when did)\b/.test(t) || /\?$/.test(raw)) {
    return { kind: 'question', text: raw };
  }

  // Entry / exit: "check in at GH", "reached GH at 9 am", "check out", "leaving now"
  const visitIn = /^(?:i )?(?:check(?:ed)? ?in|clock(?:ed)? ?in|reached|arrived|entered|entry|came to|in at)\b/.test(t);
  const visitOut = /^(?:i )?(?:check(?:ed)? ?out|clock(?:ed)? ?out|leaving|left|exit(?:ed)?|going home|done for the day)\b/.test(t);
  if (visitIn || visitOut) {
    return { kind: 'visit', action: visitIn ? 'in' : 'out', hospitalHint: hospitalHint(t.replace(/^(?:i )?(?:(?:check|clock)(?:ed)? ?(?:in|out)|entry|exit(?:ed)?)\s*/, '').replace(/^(?:i )?(?:reached|arrived(?: at)?|entered|came to|left)\s+(?=[a-z])/, 'at ')), minutes: spokenTime(t) };
  }

  // Search / open a patient
  const s = t.match(/^(?:open|find|search|show)\s+(?:patient\s+)?(.+)$/);
  if (s) return { kind: 'search', query: raw.replace(/^\s*(open|find|search|show)\s+(patient\s+)?/i, '').trim() };

  // New patient: a name followed by an age and a sex
  const p = t.match(/^(?:(op|ip|opinion|new patient|patient)\s+)?([a-z][a-z .'-]*?)\s+(\d{1,3})\s*(?:years?|yrs?|y(?:\/o)?|yo)?\s*(?:old\s+)?(male|female|m|f|man|woman|boy|girl)\b\s*(.*)$/);
  if (p) {
    const [, type, name, age, sexWord, rest] = p;
    const sex = /^(male|m|man|boy)$/.test(sexWord) ? 'male' : 'female';
    const diagnosis = rest.split(/\b(?:fees?|charged|review|follow ?up|revisit|come back|mobile|phone|at|in hospital)\b/)[0].replace(/[,.]+$/, '').trim();
    const mobile = rest.match(/\b(?:mobile|phone|number)\s*(?:is|number)?\s*(\d[\d ]{8,13}\d)/)?.[1]?.replace(/\s/g, '');
    return {
      kind: 'patient',
      patientType: type === 'ip' ? 'ip' : type === 'opinion' ? 'opinion' : type === 'op' ? 'op' : undefined,
      name: name.replace(/\b\w/g, (c) => c.toUpperCase()).trim(),
      age: Number(age), sex, mobile,
      diagnosis: diagnosis ? diagnosis[0].toUpperCase() + diagnosis.slice(1) : undefined,
      fees: num(rest, /\b(?:fees?|charged)\s*(?:of|is)?\s*(\d+(?:\.\d+)?)/),
      followUpDays: followUpDays(rest),
      hospitalHint: hospitalHint(rest),
    };
  }

  // Daily log: counts, fees, duty, leave
  const d: DailyCommand = { kind: 'daily', dayOffset: dayOffset(t), hospitalHint: hospitalHint(t) };
  d.op = num(t, /(\d+)\s*(?:op|o\.p\.?|out ?patients?)\b/);
  d.opinion = num(t, /(\d+)\s*opinions?\b/);
  d.major = num(t, /(\d+)\s*majors?\b/);
  d.minor = num(t, /(\d+)\s*minors?\b/);
  d.bedside = num(t, /(\d+)\s*bedside\b/);
  d.endoscopy = num(t, /(\d+)\s*(?:endoscop(?:y|ies)|endos?|scopy|scopies)\b/);
  d.procedureFees = num(t, /\bprocedure fees?\s*(?:of|is)?\s*(\d+(?:\.\d+)?)/);
  d.opFees = num(t.replace(/\bprocedure fees?\s*(?:of|is)?\s*\d+(?:\.\d+)?/, ''), /\b(?:op )?fees?\s*(?:billed|generated|of|is)?\s*(\d+(?:\.\d+)?)/);
  d.received = num(t, /\b(?:received|collected|got paid|paid)\s*(\d+(?:\.\d+)?)/);
  if (/\bleave\b|\bweek ?off\b|\bpdo\b|\bloss of pay\b|\blop\b/.test(t)) {
    d.leave = (LEAVE.find(([re]) => re.test(t))?.[1]) || 'casual';
  }
  if (/\b24 ?(?:hours?|hrs?)\b|\bround the clock\b|\bnight duty\b/.test(t)) d.duty24 = true;
  if (/\bextra duty\b/.test(t)) d.extraDuty = true;
  const understood = ['op', 'opinion', 'major', 'minor', 'bedside', 'endoscopy', 'opFees', 'procedureFees', 'received', 'leave', 'duty24', 'extraDuty']
    .some((k) => d[k as keyof DailyCommand] !== undefined) || /\b(?:regular )?duty\b|\bpresent\b|\bworked\b/.test(t);
  return understood ? d : { kind: 'unknown', text: raw };
}

/** Best hospital for a spoken name like "GH" or "city care": initials, then words. */
export function matchHospital<T extends { id: string; name: string }>(hint: string | undefined, hospitals: T[]): T | null {
  if (!hint) return null;
  const h = hint.toLowerCase().replace(/[^a-z ]/g, '').trim();
  if (!h) return null;
  const initials = (n: string) => n.toLowerCase().split(/[^a-z]+/).filter(Boolean).map((w) => w[0]).join('');
  const byInitials = hospitals.filter((x) => initials(x.name).startsWith(h.replace(/\s/g, '')));
  if (byInitials.length === 1) return byInitials[0];
  const words = h.split(' ').filter((w) => w.length > 1);
  let best: T | null = null; let bestScore = 0;
  for (const x of hospitals) {
    const n = x.name.toLowerCase();
    const score = words.filter((w) => n.includes(w)).length / words.length;
    if (score > bestScore) { best = x; bestScore = score; }
  }
  return bestScore >= 0.5 ? best : byInitials[0] || null;
}

/** Usual hospital for this weekday: the most frequent one in attendance on the same weekday over the last 8 weeks. */
export function usualHospital(attendance: { hospital_id: string; attendance_date: string; status: string }[], date: string): string | null {
  const day = new Date(`${date}T00:00:00`).getDay();
  const since = new Date(`${date}T00:00:00`); since.setDate(since.getDate() - 56);
  const sinceStr = `${since.getFullYear()}-${String(since.getMonth() + 1).padStart(2, '0')}-${String(since.getDate()).padStart(2, '0')}`;
  const counts = new Map<string, number>();
  attendance
    .filter((a) => a.status !== 'leave' && a.attendance_date >= sinceStr && a.attendance_date < date && new Date(`${a.attendance_date}T00:00:00`).getDay() === day)
    .forEach((a) => counts.set(a.hospital_id, (counts.get(a.hospital_id) || 0) + 1));
  let best: string | null = null; let n = 0;
  counts.forEach((v, k) => { if (v > n) { best = k; n = v; } });
  return best;
}
