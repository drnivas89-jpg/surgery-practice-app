import type { PhotoEdits, PhotoLabel, PresentationSpec, Shape } from './casePhotoModel';
import { rotatedSize } from './casePhotoModel';
import { defaultEnhance, EnhanceMode, enhancePixels } from './enhance';

const MAX_SIDE = 2560;

export async function loadBitmap(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load photo (${res.status})`);
  // imageOrientation 'from-image' applies the camera's EXIF rotation once,
  // so "rotation" in edits is always relative to the upright photo.
  return createImageBitmap(await res.blob(), { imageOrientation: 'from-image' });
}

/** Draw the photo rotated and scaled; returns the canvas (no redactions). */
export function drawRotated(bmp: ImageBitmap, rotation: PhotoEdits['rotation'] = 0, maxSide = MAX_SIDE): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const out = rotatedSize(w, h, rotation);
  const canvas = document.createElement('canvas');
  canvas.width = out.w;
  canvas.height = out.h;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(out.w / 2, out.h / 2);
  ctx.rotate(((rotation || 0) * Math.PI) / 180);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return canvas;
}

/** Burn redaction boxes into the canvas: solid black, or heavy pixelation. */
export function applyRedactions(canvas: HTMLCanvasElement, boxes: PhotoEdits['boxes'] = []) {
  const ctx = canvas.getContext('2d')!;
  for (const b of boxes) {
    const x = Math.floor(b.x * canvas.width);
    const y = Math.floor(b.y * canvas.height);
    const w = Math.ceil(b.w * canvas.width);
    const h = Math.ceil(b.h * canvas.height);
    if (w < 1 || h < 1) continue;
    if (b.mode === 'black') {
      ctx.fillStyle = '#000';
      ctx.fillRect(x, y, w, h);
      continue;
    }
    // Pixelate with large blocks (≥ 1/6 of the box, min 16px) so text and
    // faces are unreadable, not just softened.
    const block = Math.max(16, Math.ceil(Math.max(w, h) / 6));
    const tiny = document.createElement('canvas');
    tiny.width = Math.max(1, Math.ceil(w / block));
    tiny.height = Math.max(1, Math.ceil(h / block));
    const t = tiny.getContext('2d')!;
    t.drawImage(canvas, x, y, w, h, 0, 0, tiny.width, tiny.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tiny, 0, 0, tiny.width, tiny.height, x, y, w, h);
    ctx.imageSmoothingEnabled = true;
  }
}

export function drawLabel(canvas: HTMLCanvasElement, label: PhotoLabel) {
  const text = label.text.trim();
  if (!text) return;
  const ctx = canvas.getContext('2d')!;
  const base = Math.min(canvas.width, canvas.height);
  const size = Math.round(base * (label.size === 's' ? 0.035 : label.size === 'l' ? 0.07 : 0.05));
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  const pad = Math.round(size * 0.45);
  const margin = Math.round(base * 0.03);
  const tw = ctx.measureText(text).width;
  const boxW = tw + pad * 2;
  const boxH = size + pad * 2;
  const left = label.corner === 'tl' || label.corner === 'bl';
  const top = label.corner === 'tl' || label.corner === 'tr';
  const bx = left ? margin : canvas.width - margin - boxW;
  const by = top ? margin : canvas.height - margin - boxH;
  if (label.background === 'box') {
    ctx.fillStyle = label.color.toLowerCase() === '#000000' ? 'rgba(255,255,255,0.85)' : 'rgba(0,0,0,0.6)';
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, Math.round(size * 0.25));
    ctx.fill();
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = Math.round(size * 0.3);
  }
  ctx.fillStyle = label.color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + pad, by + boxH / 2);
  ctx.shadowBlur = 0;
}

/** Canvas -> JPEG. Re-encoding drops every EXIF/GPS/device field. */
export function toJpeg(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality));
}

/** Automatic clarity enhancement on a canvas (see lib/enhance.ts). */
export function enhanceCanvas(canvas: HTMLCanvasElement, mode: EnhanceMode) {
  if (mode === 'off') return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  enhancePixels(img.data, canvas.width, canvas.height, mode);
  ctx.putImageData(img, 0, 0);
}

/** The de-identified image that gets archived (enhanced first, then identifiers covered). */
export async function renderClean(url: string, edits: PhotoEdits, stage?: string | null): Promise<Blob> {
  const bmp = await loadBitmap(url);
  const canvas = drawRotated(bmp, edits.rotation);
  bmp.close();
  enhanceCanvas(canvas, edits.enhance ?? defaultEnhance(stage));
  applyRedactions(canvas, edits.boxes);
  return toJpeg(canvas);
}

/** Arrows, circles and text notes for teaching slides. */
export function drawShapes(canvas: HTMLCanvasElement, shapes: Shape[] = []) {
  const ctx = canvas.getContext('2d')!;
  const base = Math.min(canvas.width, canvas.height);
  const lw = Math.max(3, Math.round(base * 0.008));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    const x1 = s.x1 * canvas.width, y1 = s.y1 * canvas.height, x2 = s.x2 * canvas.width, y2 = s.y2 * canvas.height;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = lw;
    // A thin dark outline keeps marks visible on bright tissue.
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = lw;
    if (s.kind === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(lw * 4, base * 0.035);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
      ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
      ctx.closePath(); ctx.fill();
    } else if (s.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(2, Math.abs(x2 - x1) / 2), Math.max(2, Math.abs(y2 - y1) / 2), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.text?.trim()) {
      const size = Math.round(base * 0.045);
      ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(s.text.trim(), x1, y1);
    }
    ctx.shadowBlur = 0;
  }
}

/** Presentation copy: crop -> brightness/contrast -> annotations -> label, from the clean image. */
export function composePresentation(bmp: ImageBitmap, spec: PresentationSpec, maxSide = MAX_SIDE): HTMLCanvasElement {
  const c = spec.crop && spec.crop.w > 0.01 && spec.crop.h > 0.01 ? spec.crop : { x: 0, y: 0, w: 1, h: 1 };
  const sx = c.x * bmp.width, sy = c.y * bmp.height, sw = c.w * bmp.width, sh = c.h * bmp.height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d')!;
  const b = spec.brightness ?? 100, k = spec.contrast ?? 100;
  if (b !== 100 || k !== 100) ctx.filter = `brightness(${b}%) contrast(${k}%)`;
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  ctx.filter = 'none';
  drawShapes(canvas, spec.shapes);
  if (spec.label) drawLabel(canvas, spec.label);
  return canvas;
}

export async function renderPresentation(cleanUrl: string, spec: PresentationSpec): Promise<Blob> {
  const bmp = await loadBitmap(cleanUrl);
  const canvas = composePresentation(bmp, spec);
  bmp.close();
  return toJpeg(canvas);
}
