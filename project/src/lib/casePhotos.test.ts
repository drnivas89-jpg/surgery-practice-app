import { describe, expect, it } from 'vitest';
import { captureTimeFromJpeg, parseExifDate } from './exif';
import { boxFromDrag, caseFolderName, caseNumbers, groupPhotos, nextRotation, rotateBoxCW, stageLabel } from './casePhotoModel';
import { buildDashboardAlerts } from './alerts';
import { buildColContext } from './holidays';

/** JPEG bytes: SOI + APP1 Exif (IFD0 -> Exif IFD with DateTimeOriginal) + SOS. */
function jpegWithExif(date: string, littleEndian: boolean): ArrayBuffer {
  const tiff: number[] = [];
  const u16 = (v: number) => (littleEndian ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) => (littleEndian ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  // header (8) | IFD0 at 8: 1 entry (2+12+4=18) -> ends 26 | Exif IFD at 26: 1 entry -> ends 44 | string at 44
  tiff.push(...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8));
  tiff.push(...u16(1), ...u16(0x8769), ...u16(4), ...u32(1), ...u32(26), ...u32(0));
  tiff.push(...u16(1), ...u16(0x9003), ...u16(2), ...u32(20), ...u32(44), ...u32(0));
  tiff.push(...[...date].map((c) => c.charCodeAt(0)), 0);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = app1.length + 2;
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2]).buffer;
}

describe('EXIF capture time', () => {
  it('reads DateTimeOriginal in both byte orders', () => {
    for (const le of [true, false]) {
      const d = captureTimeFromJpeg(jpegWithExif('2026:11:26 09:14:05', le))!;
      expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 10, 26, 9, 14]);
    }
  });

  it('returns null when there is no EXIF (e.g. WhatsApp)', () => {
    expect(captureTimeFromJpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer)).toBeNull();
    expect(captureTimeFromJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeNull();
    expect(parseExifDate('0000:00:00 00:00:00')).toBeNull();
  });
});

const photo = (id: string, taken: string | null, hint = '') => ({ id, taken_at: taken, group_hint: hint, created_at: `2026-11-26T12:00:0${id.length}Z` });

describe('grouping photos into cases', () => {
  // Case 1: 3 photos 09:00–09:40; case 2: 2 photos from 11:30; one WhatsApp photo.
  const list = [
    photo('a', '2026-11-26T09:00:00'), photo('b', '2026-11-26T09:25:00'), photo('c', '2026-11-26T09:40:00'),
    photo('d', '2026-11-26T11:30:00'), photo('e', '2026-11-26T11:45:00'), photo('w', null),
  ];

  it('splits by time gap and keeps untimed photos for manual assignment', () => {
    const g = groupPhotos(list, 60);
    expect(g.map((x) => x.photos.map((p) => p.id).join(''))).toEqual(['abc', 'de', 'w']);
    expect(g[2].key).toBe('untimed');
  });

  it('respects the chosen gap', () => {
    expect(groupPhotos(list, 180).map((x) => x.photos.length)).toEqual([5, 1]);
  });

  it('keeps photos the doctor moved together', () => {
    const moved = list.map((p) => (p.id === 'c' || p.id === 'w' ? { ...p, group_hint: 'm:1' } : p));
    const g = groupPhotos(moved, 60);
    expect(g.map((x) => x.photos.map((p) => p.id).join(''))).toEqual(['ab', 'cw', 'de']);
    expect(g[1].manual).toBe(true);
  });
});

describe('case naming', () => {
  const s = (id: string, date: string, proc: string) => ({ id, surgery_date: date, created_at: `${date}T10:00:00Z`, procedure_name: proc });
  it('numbers cases per year in date order', () => {
    const n = caseNumbers([s('x', '2026-03-01', 'A'), s('y', '2025-12-30', 'B'), s('z', '2026-01-05', 'C')]);
    expect([n.get('y'), n.get('z'), n.get('x')]).toEqual([1, 1, 2]);
  });
  it('builds a folder name with no patient identity', () => {
    expect(caseFolderName(s('x', '2026-11-26', 'Laparoscopic cholecystectomy / IOC'), 14)).toBe('2026-11-26 - Case 014 - Laparoscopic cholecystectomy IOC');
  });
  it('labels stages', () => {
    expect(stageLabel('follow_up', 'POD 7')).toBe('Follow-up – POD 7');
    expect(stageLabel('intra_op')).toBe('Intra-op');
    expect(stageLabel(null)).toBe('');
  });
});

describe('redaction geometry', () => {
  it('normalises a drag in any direction and clamps it', () => {
    expect(boxFromDrag(0.8, 0.9, 0.2, -0.1, 'black')).toEqual({ x: 0.2, y: 0, w: expect.closeTo(0.6), h: 0.9, mode: 'black' });
  });
  it('rotates boxes with the photo, returning after four turns', () => {
    const b = { x: 0.1, y: 0.2, w: 0.3, h: 0.1, mode: 'blur' as const };
    expect(rotateBoxCW(b)).toEqual({ x: expect.closeTo(0.7), y: 0.1, w: 0.1, h: 0.3, mode: 'blur' });
    const back = rotateBoxCW(rotateBoxCW(rotateBoxCW(rotateBoxCW(b))));
    expect(back.x).toBeCloseTo(b.x); expect(back.y).toBeCloseTo(b.y); expect(back.w).toBeCloseTo(b.w);
    expect([nextRotation(0), nextRotation(270)]).toEqual([90, 0]);
  });
});

describe('photo review alert', () => {
  const run = (photosPending?: { inbox: number; reviewCases: number }) => buildDashboardAlerts({
    today: '2026-11-27', availableCredits: [], patients: [], colContext: buildColContext([], []), lastBackup: '2026-11-27', photosPending,
  }).filter((a) => a.kind === 'photos_pending');
  it('reminds only when something is waiting', () => {
    expect(run({ inbox: 0, reviewCases: 0 })).toEqual([]);
    expect(run()).toEqual([]);
    expect(run({ inbox: 3, reviewCases: 2 })[0].title).toBe('2 photo cases waiting for review');
  });
});

describe('automatic redaction suggestions', () => {
  const patient = { name: 'Suresh Babu', uniqueId: 'NMCH-0423' };
  it('flags lines that could identify the patient', async () => {
    const { isIdentifyingLine } = await import('./casePhotoModel');
    for (const t of ['Name: S. Babu', 'SURESH B, 54/M', 'UHID 004277', 'IP No. 23/4411', 'Ph 98765 43210', 'Ref NMCH-0423', 'Mob: +91 9876543210'])
      expect(isIdentifyingLine(t, patient), t).toBe(true);
  });
  it('leaves clinical text alone', async () => {
    const { isIdentifyingLine } = await import('./casePhotoModel');
    for (const t of ['Procedure: open mesh hernioplasty', 'Findings: indirect sac 4 cm', 'Mesh 15 x 7.5 cm', 'BP 130/80', 'POD 7'])
      expect(isIdentifyingLine(t, patient), t).toBe(false);
  });
  it('turns detections into padded boxes', async () => {
    const { suggestRedactions } = await import('./casePhotoModel');
    const s = suggestRedactions({
      faces: [{ x: 0.5, y: 0.1, w: 0.2, h: 0.2 }],
      lines: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.05, text: 'Name: Suresh Babu' }, { x: 0.1, y: 0.3, w: 0.3, h: 0.05, text: 'Hernioplasty' }],
    }, patient);
    expect([s.faces, s.lines, s.boxes.length]).toEqual([1, 1, 2]);
    expect(s.boxes[0]).toMatchObject({ mode: 'blur', auto: true });
    expect(s.boxes[0].x).toBeCloseTo(0.46);
    expect(s.boxes[1]).toMatchObject({ mode: 'black' });
    expect(s.looksLikeNote).toBe(false);
  });
});

describe('suggesting the case from the operative note', () => {
  const s = (id: string, name: string, uid: string, proc: string) => ({ id, procedure_name: proc, patient: { patient_name: name, unique_id: uid } });
  const ot = [
    s('a', 'Suresh Babu', 'GH-1001', 'Open mesh hernioplasty'),
    s('b', 'Meena Devi', 'GH-1002', 'Laparoscopic appendectomy'),
    s('c', 'Babu Raj', 'GH-1003', 'Excision of lipoma'),
  ];
  it('ranks the patient whose name and ID appear first', async () => {
    const { suggestCases } = await import('./casePhotoModel');
    const r = suggestCases('OPERATIVE NOTE\nName: SURESH BABU 54/M\nIP No GH 1001\nProcedure: Lichtenstein hernioplasty', ot);
    expect(r[0].surgery.id).toBe('a');
    expect(r[0].reason).toMatch(/hospital ID \+ name/);
    expect(r.map((x) => x.surgery.id)).toContain('c'); // shares "Babu", ranked lower
  });
  it('suggests nothing from procedure words alone', async () => {
    const { suggestCases } = await import('./casePhotoModel');
    expect(suggestCases('Laparoscopic appendectomy, uneventful', ot)).toEqual([]);
  });
  it('does not match partial words', async () => {
    const { suggestCases } = await import('./casePhotoModel');
    expect(suggestCases('Meenakshi ward', ot)).toEqual([]);
  });
});

describe('presentation copy settings', () => {
  it('reads older label-only rows and new full settings', async () => {
    const { toSpec } = await import('./casePhotoModel');
    const legacy = { text: 'Pre-op', corner: 'tl', size: 'm', color: '#fff', background: 'box' };
    expect(toSpec(legacy)).toEqual({ label: legacy });
    expect(toSpec({ brightness: 120, shapes: [] })).toEqual({ brightness: 120, shapes: [] });
    expect(toSpec(null)).toEqual({});
  });
  it('treats an unchanged copy as empty, so nothing extra is stored', async () => {
    const { isEmptySpec } = await import('./casePhotoModel');
    expect(isEmptySpec({})).toBe(true);
    expect(isEmptySpec({ brightness: 100, contrast: 100, shapes: [], crop: { x: 0, y: 0, w: 1, h: 1 }, label: { text: ' ', corner: 'tl', size: 'm', color: '#fff', background: 'box' } })).toBe(true);
    expect(isEmptySpec({ brightness: 110 })).toBe(false);
    expect(isEmptySpec({ crop: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } })).toBe(false);
    expect(isEmptySpec({ shapes: [{ kind: 'arrow', x1: 0, y1: 0, x2: 1, y2: 1, color: '#fff' }] })).toBe(false);
  });
});

describe('moving and resizing boxes', () => {
  it('keeps boxes inside the photo and not too small', async () => {
    const { dragBox } = await import('./casePhotoModel');
    const b = { x: 0.7, y: 0.7, w: 0.2, h: 0.2, mode: 'black' as const };
    expect(dragBox(b, 'move', 0.5, 0.5)).toMatchObject({ x: expect.closeTo(0.8), y: expect.closeTo(0.8) });
    expect(dragBox(b, 'move', -1, 0)).toMatchObject({ x: 0 });
    expect(dragBox(b, 'resize', 0.5, -0.5)).toMatchObject({ w: expect.closeTo(0.3), h: 0.02 });
  });
});
