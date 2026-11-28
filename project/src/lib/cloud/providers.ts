import { CLOUD_APP_IDS, WEB_REDIRECT } from './config';
import { httpError, isOk, request } from './http';
import { pkcePair, randomState, readCallback, redirectUri, runSignIn } from './oauth';
import { encodeSegment, sha256Hex, signS3 } from './sigv4';
import { Connection, patchConnection, ProviderKind, upsertConnection } from './store';
import { ClinicalPhotos, isNativeApp } from '../native';

export class NeedsReconnect extends Error {
  constructor(label: string) { super(`${label}: sign in again to continue backing up.`); }
}

export interface ProviderInfo {
  kind: ProviderKind;
  label: string;
  blurb: string;
  /** Whether the app owner has registered the app with this service. */
  ready: () => boolean;
  /** Fields the doctor types in (S3 / NAS). */
  form?: { key: keyof Connection; label: string; placeholder?: string; secret?: boolean; optional?: boolean }[];
}

export const PROVIDERS: ProviderInfo[] = [
  { kind: 'gdrive', label: 'Google Drive', blurb: 'Saved in “Surgery Practice” in your Drive. The app can only see files it created.', ready: () => !!CLOUD_APP_IDS.googleWebClientId },
  { kind: 'onedrive', label: 'Microsoft OneDrive', blurb: 'Saved in Apps › Surgery Practice in your OneDrive.', ready: () => !!CLOUD_APP_IDS.microsoftClientId },
  { kind: 'dropbox', label: 'Dropbox', blurb: 'Saved in Apps › Surgery Practice in your Dropbox.', ready: () => !!CLOUD_APP_IDS.dropboxAppKey },
  {
    kind: 's3', label: 'S3 / Cloudflare R2 / Backblaze B2', blurb: 'Your own bucket — low-cost storage for large photo libraries.', ready: () => true,
    form: [
      { key: 'endpoint', label: 'Endpoint URL', placeholder: 'https://s3.ap-south-1.amazonaws.com' },
      { key: 'region', label: 'Region', placeholder: 'ap-south-1 (R2: auto)' },
      { key: 'bucket', label: 'Bucket', placeholder: 'my-surgery-photos' },
      { key: 'accessKeyId', label: 'Access key ID' },
      { key: 'secretAccessKey', label: 'Secret access key', secret: true },
    ],
  },
  {
    kind: 'webdav', label: 'Hospital / home server (NAS)', blurb: 'Synology, QNAP, Nextcloud or any WebDAV server.', ready: () => true,
    form: [
      { key: 'url', label: 'WebDAV address', placeholder: 'https://nas.example.com:5006/photos' },
      { key: 'username', label: 'Username' },
      { key: 'password', label: 'Password', secret: true },
    ],
  },
];

export const providerInfo = (k: ProviderKind) => PROVIDERS.find((p) => p.kind === k)!;

const form = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const json = <T>(body: string) => JSON.parse(body || '{}') as T;
const bearer = (c: Connection) => ({ Authorization: `Bearer ${c.accessToken}` });

// ---------------- Google Drive ----------------

const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

interface GisTokenResponse { access_token?: string; expires_in?: number; error?: string }
interface GisWindow { google?: { accounts: { oauth2: { initTokenClient: (o: { client_id: string; scope: string; prompt?: string; callback: (r: GisTokenResponse) => void; error_callback?: (e: { message?: string }) => void }) => { requestAccessToken: (o?: { prompt?: string }) => void } } } } }

function loadGis(): Promise<void> {
  if ((window as unknown as GisWindow).google?.accounts) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google sign-in'));
    document.head.appendChild(s);
  });
}

async function googleToken(interactive: boolean): Promise<{ token: string; expiresIn: number }> {
  if (isNativeApp()) {
    try {
      const { accessToken } = await ClinicalPhotos.googleAuthorize({ scopes: [GOOGLE_SCOPE], interactive });
      return { token: accessToken, expiresIn: 3000 };
    } catch (e) {
      if (!interactive) throw new NeedsReconnect('Google Drive');
      throw e;
    }
  }
  if (!interactive) throw new NeedsReconnect('Google Drive');
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = (window as unknown as GisWindow).google!.accounts.oauth2.initTokenClient({
      client_id: CLOUD_APP_IDS.googleWebClientId,
      scope: GOOGLE_SCOPE,
      callback: (r) => (r.access_token ? resolve({ token: r.access_token, expiresIn: r.expires_in || 3600 }) : reject(new Error(r.error || 'Google sign-in failed'))),
      error_callback: (e) => reject(new Error(e.message || 'Google sign-in was closed')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

async function driveFolder(userId: string, c: Connection, path: string[]): Promise<string> {
  let parent = 'root';
  const cache = { ...(c.folders || {}) };
  for (let i = 0; i < path.length; i++) {
    const key = path.slice(0, i + 1).join('/');
    if (cache[key]) { parent = cache[key]; continue; }
    const name = path[i].replace(/'/g, "\\'");
    const q = encodeURIComponent(`name='${name}' and mimeType='application/vnd.google-apps.folder' and '${parent}' in parents and trashed=false`);
    const found = await request('GET', `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&spaces=drive`, bearer(c));
    if (found.status === 401) throw new NeedsReconnect('Google Drive');
    if (!isOk(found)) throw httpError('Google Drive folder lookup', found);
    let id = json<{ files: { id: string }[] }>(found.body).files[0]?.id;
    if (!id) {
      const made = await request('POST', 'https://www.googleapis.com/drive/v3/files?fields=id', { ...bearer(c), 'Content-Type': 'application/json' },
        JSON.stringify({ name: path[i], mimeType: 'application/vnd.google-apps.folder', parents: [parent] }));
      if (!isOk(made)) throw httpError('Google Drive folder creation', made);
      id = json<{ id: string }>(made.body).id;
    }
    cache[key] = id;
    parent = id;
  }
  c.folders = cache;
  patchConnection(userId, 'gdrive', { folders: cache });
  return parent;
}

async function driveUpload(userId: string, c: Connection, path: string[], name: string, blob: Blob) {
  const folder = await driveFolder(userId, c, path);
  const q = encodeURIComponent(`name='${name.replace(/'/g, "\\'")}' and '${folder}' in parents and trashed=false`);
  const existing = await request('GET', `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`, bearer(c));
  if (!isOk(existing)) throw httpError('Google Drive lookup', existing);
  const id = json<{ files: { id: string }[] }>(existing.body).files[0]?.id;
  if (id) {
    const r = await request('PATCH', `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, { ...bearer(c), 'Content-Type': 'image/jpeg' }, blob);
    if (!isOk(r)) throw httpError('Google Drive upload', r);
    return;
  }
  const boundary = `sp${Math.random().toString(36).slice(2)}`;
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder] })}\r\n--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);
  const r = await request('POST', 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', { ...bearer(c), 'Content-Type': `multipart/related; boundary=${boundary}` }, body);
  if (r.status === 401) throw new NeedsReconnect('Google Drive');
  if (!isOk(r)) throw httpError('Google Drive upload', r);
}

// ---------------- Microsoft OneDrive ----------------

const MS_SCOPE = 'offline_access Files.ReadWrite.AppFolder User.Read';
const MS_TOKEN = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';

async function msTokens(params: Record<string, string>) {
  const r = await request('POST', MS_TOKEN, { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ client_id: CLOUD_APP_IDS.microsoftClientId, scope: MS_SCOPE, ...params }));
  if (!isOk(r)) throw httpError('Microsoft sign-in', r);
  return json<{ access_token: string; refresh_token?: string; expires_in: number }>(r.body);
}

// ---------------- Dropbox ----------------

async function dropboxTokens(params: Record<string, string>) {
  const r = await request('POST', 'https://api.dropboxapi.com/oauth2/token', { 'Content-Type': 'application/x-www-form-urlencoded' }, form({ client_id: CLOUD_APP_IDS.dropboxAppKey, ...params }));
  if (!isOk(r)) throw httpError('Dropbox sign-in', r);
  return json<{ access_token: string; refresh_token?: string; expires_in: number }>(r.body);
}

/** Dropbox-API-Arg must be ASCII: escape everything else as \uXXXX. */
export const dropboxArg = (o: object) => JSON.stringify(o).replace(/[\u007f-￿]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

// ---------------- Connect / token refresh ----------------

/** Sign in (OAuth providers) or check the typed details (S3 / NAS), then save the connection on this device. */
export async function connect(userId: string, kind: ProviderKind, fields: Partial<Connection> = {}): Promise<Connection> {
  const now = new Date().toISOString();
  let c: Connection;
  if (kind === 'gdrive') {
    const t = await googleToken(true);
    c = { kind, account: 'Google Drive', connectedAt: now, accessToken: t.token, expiresAt: Date.now() + t.expiresIn * 1000 };
    const about = await request('GET', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', bearer(c));
    if (isOk(about)) c.account = json<{ user?: { emailAddress?: string } }>(about.body).user?.emailAddress || c.account;
  } else if (kind === 'onedrive') {
    const { verifier, challenge } = await pkcePair();
    const state = randomState();
    const redirect = redirectUri(true);
    const back = readCallback(await runSignIn(`https://login.microsoftonline.com/common/oauth2/v2.0/authorize?${form({
      client_id: CLOUD_APP_IDS.microsoftClientId, response_type: 'code', redirect_uri: redirect, scope: MS_SCOPE,
      code_challenge: challenge, code_challenge_method: 'S256', state, prompt: 'select_account',
    })}`));
    if (back.error || back.state !== state || !back.code) throw new Error(back.error || 'Microsoft sign-in did not complete');
    const t = await msTokens({ grant_type: 'authorization_code', code: back.code, redirect_uri: redirect, code_verifier: verifier });
    c = { kind, account: 'OneDrive', connectedAt: now, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000 };
    const me = await request('GET', 'https://graph.microsoft.com/v1.0/me?$select=userPrincipalName,mail', bearer(c));
    if (isOk(me)) { const j = json<{ mail?: string; userPrincipalName?: string }>(me.body); c.account = j.mail || j.userPrincipalName || c.account; }
  } else if (kind === 'dropbox') {
    const { verifier, challenge } = await pkcePair();
    const state = randomState();
    // Dropbox only accepts https redirects; in the app the callback page hands the result back.
    const back = readCallback(await runSignIn(`https://www.dropbox.com/oauth2/authorize?${form({
      client_id: CLOUD_APP_IDS.dropboxAppKey, response_type: 'code', redirect_uri: WEB_REDIRECT, token_access_type: 'offline',
      code_challenge: challenge, code_challenge_method: 'S256', state,
    })}`));
    if (back.error || back.state !== state || !back.code) throw new Error(back.error || 'Dropbox sign-in did not complete');
    const t = await dropboxTokens({ grant_type: 'authorization_code', code: back.code, redirect_uri: WEB_REDIRECT, code_verifier: verifier });
    c = { kind, account: 'Dropbox', connectedAt: now, accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + t.expires_in * 1000 };
    const acct = await request('POST', 'https://api.dropboxapi.com/2/users/get_current_account', bearer(c));
    if (isOk(acct)) c.account = json<{ email?: string }>(acct.body).email || c.account;
  } else {
    c = { kind, connectedAt: now, ...fields, account: kind === 's3' ? `${fields.bucket}` : `${fields.url}` } as Connection;
    if (kind === 's3') {
      c.endpoint = (c.endpoint || '').replace(/\/+$/, '');
      c.region = c.region?.trim() || 'us-east-1';
    } else {
      c.url = (c.url || '').replace(/\/+$/, '');
    }
    // Prove the details work before saving them.
    await uploadFile(userId, c, [], '.surgery-practice-connection-test.txt', new Blob([`Connected ${now}`], { type: 'text/plain' }), true);
  }
  upsertConnection(userId, c);
  return c;
}

/** A usable access token; refreshes silently where the provider allows. */
export async function ensureToken(userId: string, c: Connection, interactive: boolean): Promise<Connection> {
  if (c.kind === 's3' || c.kind === 'webdav') return c;
  if (c.accessToken && (c.expiresAt || 0) > Date.now() + 60_000) return c;
  let next: Partial<Connection>;
  if (c.kind === 'gdrive') {
    const t = await googleToken(interactive);
    next = { accessToken: t.token, expiresAt: Date.now() + t.expiresIn * 1000 };
  } else if (c.kind === 'onedrive') {
    if (!c.refreshToken) throw new NeedsReconnect('OneDrive');
    try {
      const t = await msTokens({ grant_type: 'refresh_token', refresh_token: c.refreshToken, redirect_uri: redirectUri(true) });
      next = { accessToken: t.access_token, refreshToken: t.refresh_token || c.refreshToken, expiresAt: Date.now() + t.expires_in * 1000 };
    } catch { throw new NeedsReconnect('OneDrive'); }
  } else {
    if (!c.refreshToken) throw new NeedsReconnect('Dropbox');
    try {
      const t = await dropboxTokens({ grant_type: 'refresh_token', refresh_token: c.refreshToken });
      next = { accessToken: t.access_token, expiresAt: Date.now() + t.expires_in * 1000 };
    } catch { throw new NeedsReconnect('Dropbox'); }
  }
  patchConnection(userId, c.kind, next);
  return { ...c, ...next };
}

// ---------------- Upload ----------------

/** Put one file at <root>/<path...>/<name> in the doctor's storage. Overwrites a file of the same name. */
export async function uploadFile(userId: string, c: Connection, path: string[], name: string, blob: Blob, isTest = false): Promise<void> {
  const parts = isTest ? ['Surgery Practice'] : ['Surgery Practice', ...path];
  if (c.kind === 'gdrive') return driveUpload(userId, c, parts, name, blob);
  if (c.kind === 'onedrive') {
    const p = [...parts, name].map(encodeURIComponent).join('/');
    const r = await request('PUT', `https://graph.microsoft.com/v1.0/me/drive/special/approot:/${p}:/content`, { ...bearer(c), 'Content-Type': blob.type || 'application/octet-stream' }, blob);
    if (r.status === 401) throw new NeedsReconnect('OneDrive');
    if (!isOk(r)) throw httpError('OneDrive upload', r);
    return;
  }
  if (c.kind === 'dropbox') {
    const r = await request('POST', 'https://content.dropboxapi.com/2/files/upload', {
      ...bearer(c), 'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': dropboxArg({ path: `/${[...parts, name].join('/')}`, mode: 'overwrite', mute: true }),
    }, blob);
    if (r.status === 401) throw new NeedsReconnect('Dropbox');
    if (!isOk(r)) throw httpError('Dropbox upload', r);
    return;
  }
  if (c.kind === 's3') {
    const key = [...parts, name].map(encodeSegment).join('/');
    const url = `${c.endpoint}/${encodeSegment(c.bucket || '')}/${key}`;
    const payloadHash = await sha256Hex(await blob.arrayBuffer());
    const headers = await signS3({
      method: 'PUT', url, region: c.region || 'us-east-1', accessKeyId: c.accessKeyId || '', secretAccessKey: c.secretAccessKey || '',
      payloadHash, headers: { 'content-type': blob.type || 'application/octet-stream' },
    });
    const r = await request('PUT', url, headers, blob);
    if (!isOk(r)) throw httpError('S3 upload', r);
    return;
  }
  // WebDAV: create each folder level (405 = already exists), then PUT.
  const auth = { Authorization: `Basic ${btoa(unescape(encodeURIComponent(`${c.username || ''}:${c.password || ''}`)))}` };
  let base = c.url || '';
  for (const seg of parts) {
    base += `/${encodeURIComponent(seg)}`;
    const m = await request('MKCOL', base, auth);
    if (!isOk(m) && m.status !== 405 && m.status !== 301) {
      if (m.status === 401) throw new Error('NAS rejected the username or password');
      throw httpError('NAS folder creation', m);
    }
  }
  const r = await request('PUT', `${base}/${encodeURIComponent(name)}`, { ...auth, 'Content-Type': blob.type || 'application/octet-stream' }, blob);
  if (!isOk(r)) throw httpError('NAS upload', r);
}
