import { askJson, AiImage, AiSettings } from './ai';
import { Command, PatientCommand } from './commands';

// AI fallback for what the phone-side rules don't understand (Tamil speech,
// free-form sentences) and for reading a photographed OP slip.

const SHAPES = `Return exactly one of these JSON shapes:
{"kind":"daily","dayOffset":0,"hospitalHint":null,"op":null,"opinion":null,"major":null,"minor":null,"bedside":null,"endoscopy":null,"opFees":null,"procedureFees":null,"received":null,"leave":null,"duty24":null,"extraDuty":null}
  (dayOffset -1 yesterday, 1 tomorrow; leave one of casual, medical, el, week_off, pdo, col)
{"kind":"patient","patientType":"op|ip|opinion|null","name":null,"age":null,"sex":"male|female|other|null","mobile":null,"diagnosis":null,"fees":null,"followUpDays":null,"hospitalHint":null}
{"kind":"visit","action":"in|out","hospitalHint":null,"minutes":null}
  (arriving at / leaving a hospital; minutes = time said, as minutes after midnight, else null)
{"kind":"search","query":"..."}
{"kind":"question","text":"..."}
{"kind":"unknown","text":"..."}
Use null for anything not said. Write names and diagnosis in English letters (transliterate Tamil names). Numbers as numbers.`;

export async function interpretWithAi(ai: AiSettings, text: string): Promise<Command> {
  const r = await askJson<Command>(ai,
    `You read short notes a surgeon speaks or types into their practice app (English, Tamil or mixed) and turn them into data. ${SHAPES}`, text);
  return clean(r);
}

export async function readSlipWithAi(ai: AiSettings, input: { text?: string; image?: AiImage }): Promise<PatientCommand> {
  const r = await askJson<PatientCommand>(ai,
    `You read a photographed hospital OP slip, case sheet or report and pull out the patient registration details. Return {"kind":"patient","patientType":null,"name":null,"age":null,"sex":"male|female|other|null","mobile":null,"diagnosis":null,"fees":null,"followUpDays":null,"hospitalHint":null}. Use null for anything not on the page.`,
    input.text ? `Text read from the slip:\n${input.text}` : 'The slip is in the image.', input.image);
  return { ...(clean({ ...r, kind: 'patient' }) as PatientCommand), kind: 'patient' };
}

/** Drop nulls so callers can use "field !== undefined". */
function clean<T>(o: T): T {
  if (!o || typeof o !== 'object') return o;
  return Object.fromEntries(Object.entries(o as Record<string, unknown>).filter(([, v]) => v !== null && v !== '')) as T;
}

/** Without AI: pick the usual fields off text read from a slip (Android reads the text on the phone). */
export function readSlipText(text: string): PatientCommand {
  const t = text.replace(/\r/g, '');
  const line = (re: RegExp) => t.match(re)?.[1]?.trim();
  const name = line(/(?:patient'?s?\s*)?name\s*[:-]\s*([A-Za-z .]+?)(?:\s{2,}|\s+(?:age|sex|\d)|\n|$)/i);
  const ageSex = t.match(/(\d{1,3})\s*(?:y(?:rs?|ears?)?)?\s*[/,]\s*(m|f|male|female)\b/i);
  const age = Number(line(/\bage\s*[:-]?\s*(\d{1,3})/i) || ageSex?.[1]) || undefined;
  const sexWord = (line(/\bsex\s*[:-]?\s*(male|female|m|f)\b/i) || ageSex?.[2] || '').toLowerCase();
  const mobile = t.match(/(?:\+91[\s-]?)?\b([6-9]\d{4}[\s-]?\d{5})\b/)?.[1]?.replace(/\D/g, '');
  const diagnosis = line(/(?:diagnosis|dx|provisional diagnosis|complaints?)\s*[:-]\s*(.+)/i);
  return {
    kind: 'patient', name: name ? name.replace(/\b\w/g, (c) => c.toUpperCase()) : undefined, age,
    sex: sexWord.startsWith('m') ? 'male' : sexWord.startsWith('f') ? 'female' : undefined, mobile, diagnosis,
  };
}
