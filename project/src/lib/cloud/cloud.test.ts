import { beforeEach, describe, expect, it, vi } from 'vitest';

// Record every HTTP call instead of sending it.
const calls: { method: string; url: string; headers: Record<string, string>; body?: unknown }[] = [];
let respond: (method: string, url: string) => { status: number; body: string } = () => ({ status: 201, body: '{}' });
vi.mock('./http', () => ({
  request: async (method: string, url: string, headers: Record<string, string> = {}, body?: unknown) => {
    calls.push({ method, url, headers, body });
    return respond(method, url);
  },
  isOk: (r: { status: number }) => r.status >= 200 && r.status < 300,
  httpError: (what: string, r: { status: number }) => new Error(`${what} failed (${r.status})`),
}));
vi.mock('../native', () => ({ isNativeApp: () => false, ClinicalPhotos: {} }));
vi.mock('../supabase', () => ({ supabase: {} }));
vi.mock('./store', () => ({ patchConnection: () => {}, upsertConnection: () => {}, loadConnections: () => [] }));

const { uploadFile, dropboxArg } = await import('./providers');
const { cloudFileName, pendingFor, hashOf, caseCloudStatus } = await import('./sync');

const blob = new Blob(['jpeg-bytes'], { type: 'image/jpeg' });
const folder = '2026-11-26 - Case 014 - Open mesh hernioplasty';

beforeEach(() => { calls.length = 0; respond = () => ({ status: 201, body: '{}' }); });

describe('uploads to each doctor’s own storage', () => {
  it('NAS / WebDAV: creates each folder level, then PUTs with Basic auth', async () => {
    respond = (m) => ({ status: m === 'MKCOL' ? 405 : 201, body: '' }); // 405 = folder already exists
    await uploadFile('u', { kind: 'webdav', account: '', connectedAt: '', url: 'https://nas.example.com/photos', username: 'dr', password: 'pä ss' }, [folder], 'a.jpg', blob);
    expect(calls.map((c) => c.method)).toEqual(['MKCOL', 'MKCOL', 'PUT']);
    expect(calls[0].url).toBe('https://nas.example.com/photos/Surgery%20Practice');
    expect(calls[2].url).toBe(`https://nas.example.com/photos/Surgery%20Practice/${encodeURIComponent(folder)}/a.jpg`);
    expect(calls[2].headers.Authorization).toBe(`Basic ${btoa(unescape(encodeURIComponent('dr:pä ss')))}`);
  });

  it('NAS: a wrong password is reported clearly', async () => {
    respond = () => ({ status: 401, body: '' });
    await expect(uploadFile('u', { kind: 'webdav', account: '', connectedAt: '', url: 'https://nas', username: 'x', password: 'y' }, [folder], 'a.jpg', blob))
      .rejects.toThrow('NAS rejected the username or password');
  });

  it('S3: signed PUT to bucket/key with encoded path', async () => {
    respond = () => ({ status: 200, body: '' });
    await uploadFile('u', { kind: 's3', account: '', connectedAt: '', endpoint: 'https://s3.ap-south-1.amazonaws.com', region: 'ap-south-1', bucket: 'dr-photos', accessKeyId: 'AKID', secretAccessKey: 'secret' }, [folder], 'b (presentation).jpg', blob);
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe('PUT');
    expect(calls[0].url).toBe('https://s3.ap-south-1.amazonaws.com/dr-photos/Surgery%20Practice/2026-11-26%20-%20Case%20014%20-%20Open%20mesh%20hernioplasty/b%20%28presentation%29.jpg');
    expect(calls[0].headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/ap-south-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(calls[0].headers['x-amz-content-sha256']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('OneDrive: one PUT into the app folder, path-addressed', async () => {
    await uploadFile('u', { kind: 'onedrive', account: '', connectedAt: '', accessToken: 'tok' }, [folder], 'c.jpg', blob);
    expect(calls[0].url).toBe(`https://graph.microsoft.com/v1.0/me/drive/special/approot:/Surgery%20Practice/${encodeURIComponent(folder)}/c.jpg:/content`);
    expect(calls[0].headers.Authorization).toBe('Bearer tok');
  });

  it('Dropbox: upload with an ASCII-safe path argument', async () => {
    respond = () => ({ status: 200, body: '{}' });
    await uploadFile('u', { kind: 'dropbox', account: '', connectedAt: '', accessToken: 'tok' }, ['2026-11-26 - Case 015 - Excisión'], 'd.jpg', blob);
    const arg = calls[0].headers['Dropbox-API-Arg'];
    expect(arg).toBe('{"path":"/Surgery Practice/2026-11-26 - Case 015 - Excisi\\u00f3n/d.jpg","mode":"overwrite","mute":true}');
    expect(JSON.parse(arg).path).toContain('Excisión');
    expect(dropboxArg({ p: '–' })).toBe('{"p":"\\u2013"}');
  });

  it('Google Drive: finds or creates folders, then uploads into the case folder', async () => {
    respond = (m, url) => {
      if (m === 'GET' && url.includes('drive/v3/files?q=')) return { status: 200, body: '{"files":[]}' };
      if (m === 'POST' && url.includes('/drive/v3/files?fields=id')) return { status: 200, body: `{"id":"F${calls.length}"}` };
      return { status: 200, body: '{"id":"X"}' };
    };
    const conn = { kind: 'gdrive' as const, account: '', connectedAt: '', accessToken: 'tok' };
    await uploadFile('u', conn, [folder], 'e.jpg', blob);
    const posts = calls.filter((c) => c.method === 'POST' && c.url.includes('fields=id') && !c.url.includes('upload'));
    expect(posts.map((c) => JSON.parse(c.body as string).name)).toEqual(['Surgery Practice', folder]);
    expect(JSON.parse(posts[0].body as string).parents).toEqual(['root']);
    const upload = calls.find((c) => c.url.includes('uploadType=multipart'))!;
    expect(upload.headers['Content-Type']).toMatch(/^multipart\/related; boundary=/);
    // Second upload to the same case re-uses the cached folder ids.
    calls.length = 0;
    await uploadFile('u', conn, [folder], 'f.jpg', blob);
    expect(calls.filter((c) => c.url.includes('mimeType'))).toHaveLength(0);
  });
});

describe('backup bookkeeping', () => {
  const photo = {
    id: '3f2a1bcd-0000', taken_at: '2026-11-26T09:14:00', created_at: '2026-11-26T10:00:00Z', stage: 'follow_up' as const, stage_detail: 'POD 7',
    clean_path: 'c.jpg', presentation_path: null as string | null, label: null as unknown, status: 'approved' as const,
  };

  it('names files by capture time and stage, never by patient', () => {
    expect(cloudFileName(photo)).toBe('2026-11-26 0914 Follow-up – POD 7 3f2a1b.jpg');
    expect(cloudFileName({ ...photo, stage: null, stage_detail: '' }, true)).toBe('2026-11-26 0914 Photo 3f2a1b (presentation).jpg');
  });

  it('uploads each photo once, and re-uploads the presentation copy only when it changes', () => {
    const p = { ...photo, presentation_path: 'p.jpg', label: { brightness: 120 } } as never;
    expect(pendingFor(p, 'gdrive')).toEqual({ clean: true, presentation: true });
    const done = { ...(p as object), cloud_copies: { gdrive: { clean: true, presentation: hashOf({ brightness: 120 }) } } } as never;
    expect(pendingFor(done, 'gdrive')).toEqual({ clean: false, presentation: false });
    expect(pendingFor({ ...(done as object), label: { brightness: 130 } } as never, 'gdrive').presentation).toBe(true);
    expect(pendingFor(done, 'dropbox')).toEqual({ clean: true, presentation: true });
  });

  it('reports "saved to N of M" per case', () => {
    const a = { ...photo, cloud_copies: { gdrive: { clean: true } } } as never;
    const b = { ...photo, id: 'b', cloud_copies: { gdrive: { clean: true }, onedrive: { clean: true } } } as never;
    expect(caseCloudStatus([a, b], ['gdrive', 'onedrive'])).toEqual({ saved: 1, total: 2 });
  });
});
