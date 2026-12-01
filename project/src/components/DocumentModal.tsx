import { ReactNode, useEffect, useRef, useState } from 'react';
import { Download, Loader2, MessageCircle, Pencil, X } from 'lucide-react';
import { DOC_CSS, downloadPdf, htmlToPdf, sendPdfOnWhatsApp } from '@/lib/printDoc';
import { Letterhead, useUserSettings } from '@/lib/leaveBalance';

interface Props {
  title: string;
  /** Builds the document from the current letterhead. */
  render: (letterhead: Letterhead | undefined) => string;
  fileName: string;
  whatsappText?: string;
  phone?: string | null;
  /** Options shown above the preview (language, show names…). */
  controls?: ReactNode;
  /** Optional extra action with the finished PDF (e.g. attach to the case). */
  extraAction?: { label: string; run: (pdf: Blob) => Promise<string | null> };
  onClose: () => void;
}

const PAGE_W = 794;

// Preview + "Download PDF" + "WhatsApp" for every printable document.
export default function DocumentModal({ title, render, fileName, whatsappText, phone, controls, extraAction, onClose }: Props) {
  const { settings, patch, available } = useUserSettings();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingLh, setEditingLh] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, (el.clientWidth - 2) / PAGE_W));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const html = render(settings.letterhead);

  const make = async (what: 'pdf' | 'wa' | 'extra') => {
    setError(null);
    setMessage(null);
    setBusy(what === 'wa' ? 'Preparing for WhatsApp…' : 'Making PDF…');
    try {
      const pdf = await htmlToPdf(html);
      if (what === 'pdf') await downloadPdf(pdf, fileName);
      else if (what === 'wa') {
        const r = await sendPdfOnWhatsApp(pdf, fileName, { text: whatsappText, phone });
        if (r === 'saved') setMessage('PDF saved. WhatsApp is opening — attach the saved PDF in the chat.');
      } else if (extraAction) {
        const err = await extraAction.run(pdf);
        if (err) setError(err); else setMessage('Done.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setBusy(null);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 sm:p-4" onClick={onClose}>
      <div className="bg-white w-full sm:max-w-3xl rounded-t-3xl sm:rounded-2xl shadow-2xl p-4 sm:p-5 max-h-[94vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 mb-3">
          <h2 className="font-semibold text-slate-800 flex-1 truncate">{title}</h2>
          <button onClick={() => setEditingLh((v) => !v)} className="btn-secondary py-1.5 text-xs" title="Your name, qualifications and clinic details printed at the top">
            <Pencil className="w-3.5 h-3.5" /> Letterhead
          </button>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        {editingLh && (
          <LetterheadEditor
            value={settings.letterhead || {}}
            disabled={!available}
            onSave={async (lh) => {
              const err = await patch({ letterhead: lh });
              if (err) setError(err); else setEditingLh(false);
            }}
          />
        )}

        {controls && <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">{controls}</div>}

        <div ref={box} className="flex-1 min-h-0 overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-0">
          <div style={{ width: PAGE_W * scale, height: 'auto' }}>
            <div
              className="bg-white shadow-sm origin-top-left"
              style={{ width: PAGE_W, transform: `scale(${scale})`, transformOrigin: 'top left' }}
            >
              <PreviewHtml html={html} />
            </div>
          </div>
        </div>

        {busy && <p className="text-sm text-slate-500 mt-3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {busy}</p>}
        {message && <p className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-2.5 mt-3">{message}</p>}
        {error && <p className="text-sm text-rose-700 bg-rose-50 rounded-lg p-2.5 mt-3">{error}</p>}

        <div className="flex flex-wrap gap-2 mt-3">
          <button onClick={() => make('pdf')} disabled={!!busy} className="btn-secondary flex-1"><Download className="w-4 h-4" /> PDF</button>
          <button onClick={() => make('wa')} disabled={!!busy} className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 disabled:opacity-50">
            <MessageCircle className="w-4 h-4" /> WhatsApp
          </button>
          {extraAction && <button onClick={() => make('extra')} disabled={!!busy} className="btn-primary flex-1">{extraAction.label}</button>}
        </div>
      </div>
    </div>
  );
}

// Same styles as the PDF, so the preview matches what is saved.
function PreviewHtml({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: `<style>${DOC_CSS}</style><div class="pd">${html}</div>` }} />;
}

const FIELDS: { key: keyof Letterhead; label: string; placeholder: string; multiline?: boolean }[] = [
  { key: 'doctorName', label: 'Name', placeholder: 'Dr. A. Kumar' },
  { key: 'qualifications', label: 'Qualifications', placeholder: 'MS (General Surgery)' },
  { key: 'designation', label: 'Designation', placeholder: 'Consultant Surgeon' },
  { key: 'registration', label: 'Registration no.', placeholder: 'TNMC 12345' },
  { key: 'clinicName', label: 'Clinic / hospital', placeholder: 'Kumar Surgical Clinic' },
  { key: 'phone', label: 'Phone', placeholder: '98xxxxxxxx' },
  { key: 'email', label: 'Email', placeholder: '' },
  { key: 'address', label: 'Address', placeholder: 'Street, town', multiline: true },
  { key: 'footer', label: 'Footer line', placeholder: 'e.g. Timings: 6–8 pm · Emergency: …', multiline: true },
];

function LetterheadEditor({ value, onSave, disabled }: { value: Letterhead; onSave: (lh: Letterhead) => void; disabled: boolean }) {
  const [lh, setLh] = useState<Letterhead>(value);
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 mb-3">
      {disabled && <p className="text-xs text-amber-700 mb-2">Run the latest database update to save the letterhead.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {FIELDS.map((f) => (
          <label key={f.key} className={f.multiline ? 'sm:col-span-2' : ''}>
            <span className="block text-xs font-medium text-slate-600 mb-0.5">{f.label}</span>
            {f.multiline ? (
              <textarea rows={2} value={lh[f.key] || ''} onChange={(e) => setLh({ ...lh, [f.key]: e.target.value })} placeholder={f.placeholder} className="form-input text-sm" />
            ) : (
              <input value={lh[f.key] || ''} onChange={(e) => setLh({ ...lh, [f.key]: e.target.value })} placeholder={f.placeholder} className="form-input text-sm" />
            )}
          </label>
        ))}
      </div>
      <button onClick={() => onSave(lh)} disabled={disabled} className="btn-primary mt-2 py-1.5 text-sm">Save letterhead</button>
    </div>
  );
}
