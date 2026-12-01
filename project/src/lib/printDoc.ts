import { Letterhead } from './leaveBalance';
import { ClinicalPhotos, isNativeApp } from './native';

// Printable documents (bills, prescriptions, discharge summaries, operative
// notes). Each document is plain HTML laid out on an A4 page; the phone's
// own text rendering draws it (so Tamil script is shaped correctly) and the
// page is captured into a PDF.

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** Escaped text with line breaks kept. */
export const multiline = (s: unknown) => esc(s).replace(/\n/g, '<br>');

const PAGE_W = 794; // A4 width at 96 dpi
const PAGE_H = 1123;
const MARGIN = 40;

export const DOC_CSS = `
  .pd { width:${PAGE_W}px; box-sizing:border-box; padding:${MARGIN}px ${MARGIN + 6}px; background:#fff; color:#111827;
        font-family:'Noto Sans Tamil','Noto Sans','Nirmala UI','Latha','Segoe UI',Roboto,Arial,sans-serif; font-size:14px; line-height:1.5; }
  .pd * { box-sizing:border-box; }
  .pd h1 { font-size:20px; margin:0; }
  .pd h2 { font-size:16px; margin:18px 0 6px; padding-bottom:3px; border-bottom:1px solid #e5e7eb; color:#0f172a; }
  .pd h3 { font-size:14px; margin:12px 0 4px; }
  .pd p { margin:3px 0; }
  .pd table { width:100%; border-collapse:collapse; margin:6px 0; }
  .pd th, .pd td { border:1px solid #d1d5db; padding:5px 7px; text-align:left; vertical-align:top; font-size:13px; }
  .pd th { background:#f1f5f9; font-weight:600; }
  .pd td.num, .pd th.num { text-align:right; white-space:nowrap; }
  .pd .lh { display:flex; justify-content:space-between; gap:16px; border-bottom:2px solid #0369a1; padding-bottom:10px; margin-bottom:14px; }
  .pd .lh .name { font-size:21px; font-weight:700; color:#0369a1; }
  .pd .lh .sub { font-size:12.5px; color:#334155; }
  .pd .lh .right { text-align:right; font-size:12.5px; color:#334155; }
  .pd .title { text-align:center; font-size:17px; font-weight:700; letter-spacing:.5px; margin:6px 0 12px; text-transform:uppercase; }
  .pd .grid { display:grid; grid-template-columns:1fr 1fr; gap:2px 24px; font-size:13.5px; }
  .pd .muted { color:#64748b; }
  .pd .flag30 { color:#b45309; font-weight:600; }
  .pd .flag60 { color:#b91c1c; font-weight:700; }
  .pd .total td { font-weight:700; background:#f8fafc; }
  .pd .sign { margin-top:48px; display:flex; justify-content:flex-end; }
  .pd .sign div { text-align:center; min-width:220px; border-top:1px solid #94a3b8; padding-top:4px; font-size:13px; }
  .pd .foot { margin-top:24px; padding-top:6px; border-top:1px solid #e5e7eb; font-size:11.5px; color:#64748b; text-align:center; }
`;

export function letterheadHtml(lh: Letterhead | undefined, extraRight = ''): string {
  const l = lh || {};
  if (!l.doctorName && !l.clinicName) return extraRight ? `<div class="lh"><div></div><div class="right">${extraRight}</div></div>` : '';
  return `<div class="lh">
    <div>
      <div class="name">${esc(l.doctorName || l.clinicName)}</div>
      ${l.qualifications ? `<div class="sub">${esc(l.qualifications)}</div>` : ''}
      ${l.designation ? `<div class="sub">${esc(l.designation)}</div>` : ''}
      ${l.registration ? `<div class="sub">Reg. No: ${esc(l.registration)}</div>` : ''}
    </div>
    <div class="right">
      ${l.doctorName && l.clinicName ? `<div style="font-weight:600">${esc(l.clinicName)}</div>` : ''}
      ${l.address ? `<div>${multiline(l.address)}</div>` : ''}
      ${l.phone ? `<div>Ph: ${esc(l.phone)}</div>` : ''}
      ${l.email ? `<div>${esc(l.email)}</div>` : ''}
      ${extraRight}
    </div>
  </div>`;
}

export const footerHtml = (lh: Letterhead | undefined) => (lh?.footer ? `<div class="foot">${multiline(lh.footer)}</div>` : '');

/** Render document HTML (without page wrapper) into a multi-page A4 PDF. */
export async function htmlToPdf(bodyHtml: string): Promise<Blob> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;z-index:-1;';
  host.innerHTML = `<style>${DOC_CSS}</style><div class="pd">${bodyHtml}</div>`;
  document.body.appendChild(host);
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const page = host.querySelector('.pd') as HTMLElement;
    // Page breaks fall between rows/paragraphs, never through a line of text.
    const top = page.getBoundingClientRect().top;
    const cuts = Array.from(page.querySelectorAll('tr, p, h1, h2, h3, li, .lh, .grid > div, .blk, .sign, .foot'))
      .map((el) => Math.round((el as HTMLElement).getBoundingClientRect().bottom - top))
      .sort((a, b) => a - b);
    const totalH = page.scrollHeight;
    const pages: [number, number][] = [];
    let start = 0;
    while (start < totalH - 1) {
      const limit = start + PAGE_H - MARGIN;
      if (totalH <= start + PAGE_H) { pages.push([start, totalH]); break; }
      const fit = cuts.filter((c) => c > start + 200 && c <= limit);
      const end = fit.length ? fit[fit.length - 1] : limit;
      pages.push([start, end]);
      start = end;
    }
    const scale = 2;
    const canvas = await html2canvas(page, { scale, backgroundColor: '#ffffff', useCORS: true, logging: false });
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth();
    const ph = pdf.internal.pageSize.getHeight();
    const ptPerPx = pw / PAGE_W;
    pages.forEach(([a, b], i) => {
      if (i > 0) pdf.addPage();
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = Math.max(1, Math.round((b - a) * scale));
      const ctx = slice.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, Math.round(a * scale), canvas.width, slice.height, 0, 0, canvas.width, slice.height);
      const y = i === 0 ? 0 : MARGIN * ptPerPx * 0.6;
      pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', 0, y, pw, (b - a) * ptPerPx);
      if (pages.length > 1) {
        pdf.setFontSize(8);
        pdf.setTextColor(120);
        pdf.text(`Page ${i + 1} of ${pages.length}`, pw / 2, ph - 14, { align: 'center' });
      }
    });
    return pdf.output('blob');
  } finally {
    host.remove();
  }
}

const blobToBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

export const safeFileName = (s: string) => s.replace(/[^\p{L}\p{N}_\- ]+/gu, '').trim().replace(/\s+/g, '-') || 'document';

/** Indian mobile → WhatsApp number (91 + 10 digits). */
export function waNumber(phone: string | null | undefined): string {
  const d = (phone || '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith('0')) return `91${d.substring(1)}`;
  return d;
}

export async function downloadPdf(blob: Blob, fileName: string) {
  if (isNativeApp()) {
    await ClinicalPhotos.shareFile({ data: await blobToBase64(blob), name: fileName, mimeType: 'application/pdf' });
    return;
  }
  const { saveAs } = await import('file-saver');
  saveAs(blob, fileName);
}

/**
 * Send a PDF on WhatsApp. Android app: opens WhatsApp with the PDF attached
 * (straight to the patient's chat when a number is known). Phone browser:
 * the share sheet with the PDF. Computer: saves the PDF and opens WhatsApp
 * Web for that number so it can be attached.
 */
export async function sendPdfOnWhatsApp(blob: Blob, fileName: string, opts: { text?: string; phone?: string | null } = {}): Promise<'shared' | 'saved'> {
  if (isNativeApp()) {
    await ClinicalPhotos.shareFile({ data: await blobToBase64(blob), name: fileName, mimeType: 'application/pdf', text: opts.text, phone: opts.phone || '', whatsapp: true });
    return 'shared';
  }
  const file = new File([blob], fileName, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], text: opts.text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  const { saveAs } = await import('file-saver');
  saveAs(file, fileName);
  const n = waNumber(opts.phone);
  window.open(`https://wa.me/${n}${opts.text ? `?text=${encodeURIComponent(opts.text)}` : ''}`, '_blank', 'noopener');
  return 'saved';
}
