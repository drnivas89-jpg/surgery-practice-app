import { APP_REDIRECT, WEB_REDIRECT } from './config';
import { ClinicalPhotos, isNativeApp } from '../native';

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function pkcePair() {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  return { verifier, challenge };
}

export const randomState = () => b64url(crypto.getRandomValues(new Uint8Array(16)));

/**
 * Run a sign-in page and return the URL it redirected to.
 * Browser: a popup that returns via /oauth-callback.html (postMessage).
 * Android app: the phone's browser; the provider redirects to
 * com.surgerypractice.app://oauth (directly, or via the callback page),
 * which reopens the app.
 */
export function runSignIn(authUrl: string): Promise<URL> {
  if (isNativeApp()) {
    return new Promise((resolve, reject) => {
      let done = false;
      const timer = window.setTimeout(() => { if (!done) { done = true; handle.then((h) => h.remove()); reject(new Error('Sign-in timed out')); } }, 10 * 60_000);
      const handle = ClinicalPhotos.addListener('oauthRedirect', ({ url }) => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        handle.then((h) => h.remove());
        resolve(new URL(url.replace(/^com\.surgerypractice\.app:\/\//, 'https://app.invalid/')));
      });
      ClinicalPhotos.openExternal({ url: authUrl }).catch(reject);
    });
  }
  return new Promise((resolve, reject) => {
    const popup = window.open(authUrl, 'cloud-signin', 'width=520,height=680');
    if (!popup) { reject(new Error('Allow pop-ups for this site to connect your cloud account.')); return; }
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || typeof e.data !== 'object' || e.data?.type !== 'oauth-callback') return;
      cleanup();
      resolve(new URL(e.data.url));
    };
    const poll = window.setInterval(() => { if (popup.closed) { cleanup(); reject(new Error('Sign-in window was closed')); } }, 800);
    const cleanup = () => { window.removeEventListener('message', onMessage); window.clearInterval(poll); };
    window.addEventListener('message', onMessage);
  });
}

/** Redirect URI to register/use: the app scheme in Android (when allowed), else the web callback page. */
export const redirectUri = (appSchemeAllowed: boolean) => (isNativeApp() && appSchemeAllowed ? APP_REDIRECT : WEB_REDIRECT);

/** Read code/state/error from the returned URL (query or fragment). */
export function readCallback(url: URL) {
  const p = new URLSearchParams(url.search || url.hash.replace(/^#/, ''));
  return { code: p.get('code'), state: p.get('state'), error: p.get('error_description') || p.get('error') };
}
