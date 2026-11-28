import { describe, expect, it } from 'vitest';
import { defaultEnhance, enhancePixels } from './enhance';

/** w×h RGBA image from a function giving [r,g,b] per pixel. */
function image(w: number, h: number, f: (x: number, y: number) => [number, number, number]) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; }
  return d;
}
const lumAt = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
const range = (d: Uint8ClampedArray) => { let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { const y = lumAt(d, i); lo = Math.min(lo, y); hi = Math.max(hi, y); } return hi - lo; };
const meanLum = (d: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += lumAt(d, i); return s / (d.length / 4); };
/** Hue angle in degrees of one pixel. */
const hue = (d: Uint8ClampedArray, i: number) => { const [r, g, b] = [d[i], d[i + 1], d[i + 2]]; return (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI; };

describe('automatic clarity enhancement — clinical photos', () => {
  // Hazy tissue: pinkish, narrow range, washed out by glare.
  const hazy = () => image(40, 40, (x, y) => { const v = 150 + ((x * 3 + y) % 40); return [v + 25, v - 5, v - 10]; });

  it('widens the contrast of a flat, washed-out photo', () => {
    const d = hazy();
    const before = range(d);
    enhancePixels(d, 40, 40, 'auto');
    expect(range(d)).toBeGreaterThan(before * 1.4);
  });

  it('never makes the photo darker overall', () => {
    const d = hazy();
    const before = meanLum(d);
    enhancePixels(d, 40, 40, 'auto');
    expect(meanLum(d)).toBeGreaterThan(before - 6);
  });

  it('keeps tissue hue while restoring colour lost to haze', () => {
    const d = hazy();
    const i = (20 * 40 + 20) * 4;
    const h0 = hue(d, i);
    const chroma0 = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    enhancePixels(d, 40, 40, 'auto');
    expect(Math.abs(hue(d, i) - h0)).toBeLessThan(6);
    expect(Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])).toBeGreaterThan(chroma0);
  });

  it('brightens an under-exposed photo', () => {
    const dark = image(30, 30, (x, y) => { const v = 20 + ((x + y) % 60); return [v, v, v]; });
    const m0 = meanLum(dark);
    enhancePixels(dark, 30, 30, 'auto');
    expect(meanLum(dark)).toBeGreaterThan(m0 + 15);
  });

  it('leaves a photo that already uses the full range nearly unchanged', () => {
    const d = image(32, 32, (x) => { const v = Math.round((x / 31) * 255); return [v, v, v]; });
    const copy = new Uint8ClampedArray(d);
    enhancePixels(d, 32, 32, 'auto');
    let diff = 0;
    for (let i = 0; i < d.length; i += 4) diff = Math.max(diff, Math.abs(d[i] - copy[i]));
    expect(diff).toBeLessThan(40); // gentle sharpening only
  });
});

describe('automatic clarity enhancement — notes and reports', () => {
  it('turns grey paper white and keeps ink dark', () => {
    const d = image(60, 60, (x, y) => (y % 10 === 0 ? [90, 90, 95] : [180, 178, 170]));
    enhancePixels(d, 60, 60, 'document');
    expect(d[(5 * 60 + 30) * 4]).toBeGreaterThan(235);
    expect(d[(10 * 60 + 30) * 4]).toBeLessThan(70);
  });

  it('evens out uneven lighting: paper is white in the bright and the dark corner', () => {
    // Lighting falls from 200 (left) to 90 (right); ink is 45% of the local paper brightness.
    const w = 240, h = 120;
    const d = image(w, h, (x, y) => { const light = 200 - (110 * x) / w; const v = y % 12 === 0 ? light * 0.45 : light; return [v, v, v * 0.95]; });
    enhancePixels(d, w, h, 'document');
    const at = (x: number, y: number) => lumAt(d, (y * w + x) * 4);
    expect(at(20, 6)).toBeGreaterThan(225); // paper, bright side
    expect(at(w - 20, 6)).toBeGreaterThan(225); // paper, dark side
    expect(at(20, 12)).toBeLessThan(80); // ink, bright side
    expect(at(w - 20, 12)).toBeLessThan(80); // ink, dark side
  });

  it('off changes nothing; notes and reports default to document mode', () => {
    const d = image(10, 10, () => [100, 120, 140]);
    const copy = new Uint8ClampedArray(d);
    enhancePixels(d, 10, 10, 'off');
    expect(d).toEqual(copy);
    expect([defaultEnhance('op_note'), defaultEnhance('hpe_report'), defaultEnhance('intra_op'), defaultEnhance(null)]).toEqual(['document', 'document', 'auto', 'auto']);
  });
});
