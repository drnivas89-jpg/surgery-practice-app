// AWS Signature Version 4 for S3-compatible storage (AWS S3, Cloudflare R2,
// Backblaze B2, Wasabi, MinIO). Pure WebCrypto, no SDK.

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data));
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}

/** RFC 3986 encoding as S3 expects for each path segment. */
export const encodeSegment = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export interface SignInput {
  method: string;
  url: string; // full URL, path already encoded
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHash: string; // hex SHA-256 of the body
  headers?: Record<string, string>; // extra headers to sign (lower-case names)
  amzDate?: string; // yyyymmddThhmmssZ (for tests)
}

/** Returns the headers to send: Authorization, x-amz-date, x-amz-content-sha256 (+ extras). */
export async function signS3(i: SignInput): Promise<Record<string, string>> {
  const u = new URL(i.url);
  const amzDate = i.amzDate || new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const day = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    host: u.host,
    'x-amz-content-sha256': i.payloadHash,
    'x-amz-date': amzDate,
    ...Object.fromEntries(Object.entries(i.headers || {}).map(([k, v]) => [k.toLowerCase(), v.trim()])),
  };
  const names = Object.keys(headers).sort();
  const canonicalQuery = [...u.searchParams.entries()]
    .map(([k, v]) => [encodeSegment(k), encodeSegment(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`).join('&');
  const canonicalRequest = [
    i.method.toUpperCase(),
    u.pathname || '/',
    canonicalQuery,
    names.map((n) => `${n}:${headers[n]}\n`).join(''),
    names.join(';'),
    i.payloadHash,
  ].join('\n');
  const scope = `${day}/${i.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256Hex(canonicalRequest)].join('\n');
  let key = await hmac(enc.encode(`AWS4${i.secretAccessKey}`), day);
  key = await hmac(key, i.region);
  key = await hmac(key, 's3');
  key = await hmac(key, 'aws4_request');
  const signature = hex(await hmac(key, stringToSign));
  const out: Record<string, string> = { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
  delete out.host; // set by the HTTP client
  return out;
}
