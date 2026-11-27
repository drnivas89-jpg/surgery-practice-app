import type { PhotoEdits, PhotoLabel } from './casePhotoModel';
import { rotatedSize } from './casePhotoModel';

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

/** The de-identified image that gets archived. */
export async function renderClean(url: string, edits: PhotoEdits): Promise<Blob> {
  const bmp = await loadBitmap(url);
  const canvas = drawRotated(bmp, edits.rotation);
  bmp.close();
  applyRedactions(canvas, edits.boxes);
  return toJpeg(canvas);
}

/** Presentation copy: the clean image plus a text label. */
export async function renderLabelled(cleanUrl: string, label: PhotoLabel): Promise<Blob> {
  const bmp = await loadBitmap(cleanUrl);
  const canvas = drawRotated(bmp, 0);
  bmp.close();
  drawLabel(canvas, label);
  return toJpeg(canvas);
}
