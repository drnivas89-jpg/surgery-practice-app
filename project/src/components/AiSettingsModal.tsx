import { useState } from 'react';
import { CheckCircle2, ExternalLink, Sparkles, X } from 'lucide-react';
import { AiProvider, AiSettings, loadAi, saveAi, testAi } from '@/lib/ai';

// Each doctor chooses their own AI. Keys stay on this device only.
export default function AiSettingsModal({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [s, setS] = useState<AiSettings>(() => loadAi(userId));
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const choose = (provider: AiProvider) => setS({ ...s, provider, model: provider === s.provider ? s.model : undefined });
  const save = async () => {
    if (s.provider !== 'none' && s.key.trim().length < 10) { setStatus('Paste your API key.'); return; }
    const next = { ...s, key: s.key.trim(), model: s.model?.trim() || undefined };
    if (next.provider === 'none') { saveAi(userId, { provider: 'none', key: '' }); onClose(); return; }
    setBusy(true); setStatus('Checking the key…');
    const err = await testAi(next);
    setBusy(false);
    if (err) { setStatus(err); return; }
    saveAi(userId, next);
    setStatus('saved');
  };

  const opt = (p: AiProvider, title: string, sub: string) => (
    <button type="button" onClick={() => choose(p)} className={`w-full text-left rounded-xl border p-3 transition ${s.provider === p ? 'border-sky-400 bg-sky-50 ring-2 ring-sky-100' : 'border-slate-200 hover:bg-slate-50'}`}>
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      <p className="text-xs text-slate-500 mt-0.5">{sub}</p>
    </button>
  );

  return (
    <div className="fixed inset-0 bg-slate-950/40 z-50 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl p-5 w-full sm:max-w-md shadow-2xl max-h-[92vh] overflow-y-auto space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center"><Sparkles className="w-5 h-5" /></div>
          <div className="flex-1"><h2 className="font-semibold text-slate-800">AI assistant</h2><p className="text-xs text-slate-500">Use your own AI account — the app costs you nothing extra.</p></div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        <div className="space-y-2">
          {opt('none', 'No AI (free)', 'Fixed commands still work: "12 OP, 2 major", "casual leave tomorrow", "OP Ramesh 45 male hernia".')}
          {opt('gemini', 'Google Gemini', 'Your own Gemini API key. Google gives a free daily allowance.')}
          {opt('claude', 'Claude', 'Your own Claude API key (pay per use, billed by Anthropic).')}
        </div>

        {s.provider !== 'none' && (
          <div className="space-y-2">
            <label htmlFor="ai-key" className="block text-sm font-medium text-slate-600">API key</label>
            <input id="ai-key" type="password" autoComplete="off" value={s.key} onChange={(e) => setS({ ...s, key: e.target.value })} className="form-input" placeholder={s.provider === 'gemini' ? 'AIza…' : 'sk-ant-…'} />
            <a href={s.provider === 'gemini' ? 'https://aistudio.google.com/apikey' : 'https://console.anthropic.com/settings/keys'} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600">
              Get a key <ExternalLink className="w-3 h-3" />
            </a>
            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer">Advanced: model name</summary>
              <input aria-label="Model name" value={s.model || ''} onChange={(e) => setS({ ...s, model: e.target.value })} className="form-input py-2 text-sm mt-2" placeholder={s.provider === 'gemini' ? 'Automatic (newest Flash)' : 'claude-haiku-5-5'} />
            </details>
          </div>
        )}

        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600 space-y-1.5">
          <p>• A Claude Pro/Max or Gemini app <strong>subscription can't be connected</strong> — only an API key, made on the developer site.</p>
          <p>• The key is kept on this phone only. Set it up on each device you use.</p>
          <p>• <strong>Ask your data</strong> sends only your question — never patient records.</p>
          <p>• Spoken patient entries and scanned slips are sent to your AI to be read. On Gemini's free allowance Google may use what is sent to improve its products, and Google's terms limit clinical use. For patient entries, prefer a paid key, or No AI (the fixed commands work on the phone).</p>
        </div>

        {status && status !== 'saved' && <p className="text-sm text-rose-600">{status}</p>}
        {status === 'saved' ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3"><CheckCircle2 className="w-4 h-4" /> Key works — AI is on.</p>
            <button onClick={onClose} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium">Done</button>
          </div>
        ) : (
          <button onClick={save} disabled={busy} className="w-full py-2.5 bg-sky-600 text-white rounded-lg font-medium hover:bg-sky-700 disabled:opacity-60">{busy ? 'Checking…' : 'Save'}</button>
        )}
      </div>
    </div>
  );
}
