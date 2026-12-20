// Each doctor's own AI (Google Gemini or Anthropic Claude), used only when
// they set it up. The API key stays on this device (never in the database).
// A Gemini / Claude app subscription can't be used here: only an API key works.

export type AiProvider = 'none' | 'gemini' | 'claude';
export interface AiSettings { provider: AiProvider; key: string; model?: string }

const KEY = (userId: string) => `aiSettings:${userId}`;
export const AI_EVENT = 'ai-settings-changed';

export function loadAi(userId: string): AiSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY(userId)) || 'null');
    if (s && (s.provider === 'gemini' || s.provider === 'claude') && typeof s.key === 'string') return s;
  } catch { /* storage unavailable */ }
  return { provider: 'none', key: '' };
}
export function saveAi(userId: string, s: AiSettings) {
  try { localStorage.setItem(KEY(userId), JSON.stringify(s)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(AI_EVENT));
}
export const aiReady = (s: AiSettings) => s.provider !== 'none' && s.key.trim().length > 10;

const CLAUDE_DEFAULT = 'claude-haiku-5-5';
const GEMINI_CACHE = 'aiGeminiModel';

/** Newest "flash" Gemini model this key can use (looked up once, then remembered). */
async function geminiModel(key: string, override?: string): Promise<string> {
  if (override) return override;
  try { const c = localStorage.getItem(GEMINI_CACHE); if (c) return c; } catch { /* storage unavailable */ }
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(key)}`);
  if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? 'Gemini rejected the API key.' : `Gemini error ${r.status}`);
  const j = await r.json() as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const names = (j.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /flash/.test(m.name) && !/(lite|image|tts|audio|live|exp|preview|thinking|8b)/.test(m.name))
    .map((m) => m.name.replace(/^models\//, ''));
  const ver = (n: string) => Number((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const best = names.sort((a, b) => ver(b) - ver(a) || a.length - b.length)[0];
  if (!best) throw new Error('No suitable Gemini model found for this key.');
  try { localStorage.setItem(GEMINI_CACHE, best); } catch { /* storage unavailable */ }
  return best;
}

export interface AiImage { mime: string; base64: string }

/** Ask for a JSON answer. `system` describes the job; the reply must be one JSON object. */
export async function askJson<T>(s: AiSettings, system: string, user: string, image?: AiImage): Promise<T> {
  if (!aiReady(s)) throw new Error('Set up AI first (Settings → AI).');
  let text = '';
  if (s.provider === 'gemini') {
    const model = await geminiModel(s.key, s.model);
    const parts: unknown[] = [{ text: user }];
    if (image) parts.push({ inline_data: { mime_type: image.mime, data: image.base64 } });
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(s.key)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
    });
    if (r.status === 404) { try { localStorage.removeItem(GEMINI_CACHE); } catch { /* ignore */ } }
    if (!r.ok) throw new Error(r.status === 429 ? 'Gemini free limit reached for now — try again later.' : `Gemini error ${r.status}`);
    const j = await r.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    text = j.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  } else {
    const content: unknown[] = [];
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.mime, data: image.base64 } });
    content.push({ type: 'text', text: user });
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', 'x-api-key': s.key, 'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: s.model || CLAUDE_DEFAULT, max_tokens: 1024, system: `${system}\nReply with one JSON object only, no other text.`, messages: [{ role: 'user', content }] }),
    });
    if (!r.ok) throw new Error(r.status === 401 ? 'Claude rejected the API key.' : r.status === 429 ? 'Claude rate limit — try again shortly.' : `Claude error ${r.status}`);
    const j = await r.json() as { content?: { type: string; text?: string }[] };
    text = j.content?.filter((c) => c.type === 'text').map((c) => c.text || '').join('') || '';
  }
  return extractJson<T>(text);
}

/** The first {...} object in a reply (tolerates code fences or chatter around it). */
export function extractJson<T>(text: string): T {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The AI reply could not be read.');
  return JSON.parse(text.slice(start, end + 1)) as T;
}

/** Quick check that the key works. */
export async function testAi(s: AiSettings): Promise<string | null> {
  try {
    const r = await askJson<{ ok?: boolean }>(s, 'You are a test.', 'Reply {"ok": true}');
    return r.ok ? null : 'Unexpected reply.';
  } catch (e) {
    return (e as Error).message;
  }
}
