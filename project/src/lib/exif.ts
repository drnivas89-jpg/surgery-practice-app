// Minimal EXIF reader: just the capture time of a JPEG. Phone cameras write
// DateTimeOriginal; WhatsApp strips it, so those photos return null and are
// assigned to a case by hand.

const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_DATETIME_DIGITIZED = 0x9004;

function readIfd(view: DataView, tiff: number, offset: number, le: boolean): Map<number, { type: number; count: number; valueOffset: number }> {
  const tags = new Map<number, { type: number; count: number; valueOffset: number }>();
  const start = tiff + offset;
  if (start + 2 > view.byteLength) return tags;
  const n = view.getUint16(start, le);
  for (let i = 0; i < n; i++) {
    const e = start + 2 + i * 12;
    if (e + 12 > view.byteLength) break;
    tags.set(view.getUint16(e, le), { type: view.getUint16(e + 2, le), count: view.getUint32(e + 4, le), valueOffset: e + 8 });
  }
  return tags;
}

function readAscii(view: DataView, tiff: number, entry: { type: number; count: number; valueOffset: number } | undefined, le: boolean): string | null {
  if (!entry || entry.type !== 2) return null;
  const at = entry.count <= 4 ? entry.valueOffset : tiff + view.getUint32(entry.valueOffset, le);
  if (at + entry.count > view.byteLength) return null;
  let s = '';
  for (let i = 0; i < entry.count; i++) {
    const c = view.getUint8(at + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

/** "2026:11:26 09:14:05" -> local Date, or null. */
export function parseExifDate(s: string | null): Date | null {
  const m = s?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isNaN(d.getTime()) || +m[1] < 1990 ? null : d;
}

/** Capture time from the bytes at the start of a JPEG (first ~128 KB is plenty). */
export function captureTimeFromJpeg(buf: ArrayBuffer): Date | null {
  const view = new DataView(buf);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let p = 2;
  while (p + 4 <= view.byteLength) {
    const marker = view.getUint16(p);
    if ((marker & 0xff00) !== 0xff00) return null;
    const len = view.getUint16(p + 2);
    if (marker === 0xffe1 && p + 10 <= view.byteLength && view.getUint32(p + 4) === 0x45786966 /* "Exif" */) {
      const tiff = p + 10;
      const le = view.getUint16(tiff) === 0x4949;
      const ifd0 = readIfd(view, tiff, view.getUint32(tiff + 4, le), le);
      const exifPtr = ifd0.get(TAG_EXIF_IFD);
      if (exifPtr) {
        const exif = readIfd(view, tiff, view.getUint32(exifPtr.valueOffset, le), le);
        const d = parseExifDate(readAscii(view, tiff, exif.get(TAG_DATETIME_ORIGINAL), le))
          || parseExifDate(readAscii(view, tiff, exif.get(TAG_DATETIME_DIGITIZED), le));
        if (d) return d;
      }
      return parseExifDate(readAscii(view, tiff, ifd0.get(TAG_DATETIME), le));
    }
    if (marker === 0xffda) return null; // start of image data: no EXIF before it
    p += 2 + len;
  }
  return null;
}

export async function readCaptureTime(file: File): Promise<Date | null> {
  try {
    return captureTimeFromJpeg(await file.slice(0, 256 * 1024).arrayBuffer());
  } catch {
    return null;
  }
}
