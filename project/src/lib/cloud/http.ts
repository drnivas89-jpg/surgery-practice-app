import { ClinicalPhotos, isNativeApp } from '../native';

export interface HttpResult { status: number; body: string; etag?: string }

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * One HTTP request. In the Android app it goes through native code, so
 * S3 buckets, NAS servers and token endpoints don't need browser
 * cross-origin (CORS) settings. In a browser it uses fetch.
 */
export async function request(method: string, url: string, headers: Record<string, string> = {}, body?: Blob | string): Promise<HttpResult> {
  if (isNativeApp()) {
    const payload: { method: string; url: string; headers: Record<string, string>; bodyBase64?: string; bodyText?: string } = { method, url, headers };
    if (body instanceof Blob) payload.bodyBase64 = await toBase64(body);
    else if (typeof body === 'string') payload.bodyText = body;
    return ClinicalPhotos.http(payload);
  }
  const res = await fetch(url, { method, headers, body });
  return { status: res.status, body: await res.text(), etag: res.headers.get('ETag') || undefined };
}

export const isOk = (r: HttpResult) => r.status >= 200 && r.status < 300;

export function httpError(what: string, r: HttpResult): Error {
  let detail = r.body.slice(0, 200);
  try {
    const j = JSON.parse(r.body);
    detail = j.error_description || j.error?.message || j.error_summary || j.message || (typeof j.error === 'string' ? j.error : detail);
  } catch { /* not JSON */ }
  return new Error(`${what} failed (${r.status})${detail ? `: ${detail}` : ''}`);
}
