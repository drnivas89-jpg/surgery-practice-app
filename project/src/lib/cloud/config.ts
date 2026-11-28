// Public app registrations (client IDs are not secrets — sign-in uses PKCE,
// no client secret). Filled in by the app owner after registering the app
// once with each service; see CLOUD_SETUP.md. A provider with an empty ID
// shows as "not set up yet" in the app.
export const CLOUD_APP_IDS = {
  /** Google Cloud Console → OAuth client of type "Web application". */
  googleWebClientId: '',
  /** Microsoft Entra (Azure) app registration → Application (client) ID. */
  microsoftClientId: '',
  /** Dropbox App Console → App key. */
  dropboxAppKey: '',
};

export const SITE_ORIGIN = 'https://surgery-practice-app.vercel.app';
/** Web sign-in popups return here; the page forwards the result. */
export const WEB_REDIRECT = `${SITE_ORIGIN}/oauth-callback.html`;
/** Android app: the phone's browser hands the result back to the app here. */
export const APP_REDIRECT = 'com.surgerypractice.app://oauth';

/** Top folder created in each doctor's cloud. */
export const ROOT_FOLDER = 'Surgery Practice';
