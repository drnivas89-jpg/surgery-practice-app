// Automatic clarity enhancement for case photos. Pure pixel code (works on
// RGBA byte arrays) so it can be tested without a browser.
//
// 'auto'     — clinical photos: luminance contrast stretch that removes glare
//              haze, keeps overall brightness (never darker than taken),
//              restores the colour the haze washed out (hue unchanged), and
//              sharpens gently.
// 'document' — operative notes / HPE reports: evens out uneven lighting like
//              a document scanner (paper → white everywhere, ink → dark),
//              keeps pen/stamp colour, sharpens text.
export type EnhanceMode = 'auto' | 'document' | 'off';

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function histogram(L: Float32Array, step = 2) {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let p = 0; p < L.length; p += step) { hist[Math.min(255, Math.max(0, Math.round(L[p])))]++; n++; }
  return { hist, n, at: (pct: number) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= pct * n) return v; } return 255; } };
}

/** Per-pixel brightness of the paper, estimated from the brightest parts of small tiles and smoothed. */
function paperBackground(L: Float32Array, w: number, h: number): Float32Array {
  const tile = Math.max(12, Math.round(Math.min(w, h) / 20));
  const tw = Math.ceil(w / tile), th = Math.ceil(h / tile);
  const grid = new Float32Array(tw * th);
  const vals: number[] = [];
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      vals.length = 0;
      for (let y = ty * tile; y < Math.min(h, (ty + 1) * tile); y += 2) for (let x = tx * tile; x < Math.min(w, (tx + 1) * tile); x += 2) vals.push(L[y * w + x]);
      vals.sort((a, b) => a - b);
      grid[ty * tw + tx] = vals[Math.floor(vals.length * 0.9)] || 255; // paper is the bright majority
    }
  }
  // Smooth the grid (3×3) so text-heavy tiles don't dip.
  const sm = new Float32Array(grid.length);
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    let s = 0, c = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = ty + dy, xx = tx + dx; if (yy >= 0 && yy < th && xx >= 0 && xx < tw) { s += Math.max(grid[yy * tw + xx], grid[ty * tw + tx] * 0.9); c++; } }
    sm[ty * tw + tx] = s / c;
  }
  // Bilinear up-sampling to every pixel.
  const bg = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(th - 1, Math.max(0, (y + 0.5) / tile - 0.5)); const y0 = Math.floor(gy), y1 = Math.min(th - 1, y0 + 1), fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(tw - 1, Math.max(0, (x + 0.5) / tile - 0.5)); const x0 = Math.floor(gx), x1 = Math.min(tw - 1, x0 + 1), fx = gx - x0;
      const top = sm[y0 * tw + x0] * (1 - fx) + sm[y0 * tw + x1] * fx;
      const bot = sm[y1 * tw + x0] * (1 - fx) + sm[y1 * tw + x1] * fx;
      bg[y * w + x] = Math.max(1, top * (1 - fy) + bot * fy);
    }
  }
  return bg;
}

function sharpen(data: Uint8ClampedArray, L: Float32Array, w: number, h: number, amount: number) {
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const blur = (L[p - w - 1] + L[p - w] + L[p - w + 1] + L[p - 1] + L[p] + L[p + 1] + L[p + w - 1] + L[p + w] + L[p + w + 1]) / 9;
      const d = L[p] - blur;
      if (Math.abs(d) < 3) continue; // don't sharpen sensor noise
      const add = amount * d;
      const i = p * 4;
      data[i] += add; data[i + 1] += add; data[i + 2] += add;
    }
  }
}

/** Enhance RGBA pixels in place. */
export function enhancePixels(data: Uint8ClampedArray, width: number, height: number, mode: EnhanceMode) {
  if (mode === 'off' || width < 3 || height < 3) return;
  const N = width * height;
  const L = new Float32Array(N);
  for (let p = 0, i = 0; p < N; p++, i += 4) L[p] = lum(data[i], data[i + 1], data[i + 2]);

  if (mode === 'document') {
    const bg = paperBackground(L, width, height);
    // Normalised: paper ≈ 1 everywhere, ink well below.
    const norm = new Float32Array(N);
    for (let p = 0; p < N; p++) norm[p] = L[p] / bg[p];
    const nh = histogram(norm.map((v) => v * 200), 3); // 0..~255 scale for the histogram
    const ink = Math.min(0.62, nh.at(0.01) / 200);
    const paper = 0.9;
    for (let p = 0, i = 0; p < N; p++, i += 4) {
      const t = clamp01((norm[p] - ink) / (paper - ink));
      const ny = 255 * Math.pow(t, 1.25); // a little extra weight for faint ink
      const k = L[p] > 1 ? ny / L[p] : 0;
      // Same factor for R, G, B: blue pen and coloured stamps keep their colour.
      data[i] = data[i] * k; data[i + 1] = data[i + 1] * k; data[i + 2] = data[i + 2] * k;
      L[p] = ny;
    }
    sharpen(data, L, width, height, 0.8);
    return;
  }

  // ---- auto (clinical photos) ----
  const hs = histogram(L);
  let lo = hs.at(0.005), hi = hs.at(0.995);
  if (hi - lo < 8) return;
  const gain = Math.min(1.8, 255 / (hi - lo));
  const mid = (lo + hi) / 2;
  lo = mid - 127.5 / gain;
  hi = mid + 127.5 / gain;
  let meanIn = 0, meanStretched = 0;
  for (let v = 0; v < 256; v++) { meanIn += hs.hist[v] * (v / 255); meanStretched += hs.hist[v] * clamp01((v - lo) / (hi - lo)); }
  meanIn /= hs.n; meanStretched /= hs.n;
  // Never end up darker than the photo was; lift very dark photos towards mid-grey.
  const target = Math.max(meanIn, Math.min(0.45, meanIn + 0.12));
  const gamma = meanStretched > 0.02 && meanStretched < 0.98 ? Math.min(1.25, Math.max(0.6, Math.log(target) / Math.log(meanStretched))) : 1;
  const lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) lut[v] = 255 * Math.pow(clamp01((v - lo) / (hi - lo)), gamma);
  // Restore colour washed out by glare: chroma boost grows with the stretch, capped.
  const sat = Math.min(1.3, 1 + (gain - 1) * 0.45);
  for (let p = 0, i = 0; p < N; p++, i += 4) {
    const y = L[p];
    const ny = lut[Math.round(y)];
    const k = y > 1 ? ny / y : 1;
    let r = data[i] * k, g = data[i + 1] * k, b = data[i + 2] * k;
    if (sat !== 1) { r = ny + (r - ny) * sat; g = ny + (g - ny) * sat; b = ny + (b - ny) * sat; }
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
    L[p] = ny;
  }
  sharpen(data, L, width, height, 0.45);
}

/** Default for a photo: documents get the document mode, everything else auto. */
export const defaultEnhance = (stage: string | null | undefined): EnhanceMode => (stage === 'op_note' || stage === 'hpe_report' ? 'document' : 'auto');
