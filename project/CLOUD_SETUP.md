# Cloud storage — one-time setup by the app owner

Each doctor connects **their own** Google Drive, OneDrive, Dropbox, S3 bucket or
NAS inside the app (Case Photos → **Cloud storage**). Their photos go only to
their account, and their sign-in stays on their device.

For **Google Drive, OneDrive and Dropbox**, the app itself must be registered once
with each company. You do this once as the app owner — not each doctor. Each
registration gives a **client ID**. Client IDs are public (not passwords), so
it is safe to send them to your developer or paste them into
`src/lib/cloud/config.ts`.

**S3 / R2 / Backblaze and NAS need no registration.** Each doctor types in
their own details.

Values you will need:

| | |
|---|---|
| Website | `https://surgery-practice-app.vercel.app` |
| Sign-in return page | `https://surgery-practice-app.vercel.app/oauth-callback.html` |
| Android package name | `com.surgerypractice.app` |
| Android SHA-1 fingerprint | `7B:77:71:1D:D9:0C:F9:67:A7:AD:D2:D3:2D:D2:60:88:84:22:19:D2` |
| Android return address | `com.surgerypractice.app://oauth` |

---

## 1. Google Drive (about 15 minutes)

1. Open **https://console.cloud.google.com** and sign in with the Google account
   that should own the app.
2. Top bar → project list → **New project** → name it `Surgery Practice` → **Create**.
3. Menu → **APIs & Services → Library** → search **Google Drive API** → **Enable**.
4. Menu → **Google Auth Platform** (or "OAuth consent screen") → **Get started**:
   - App name: `Surgery Practice`; support email: yours.
   - Audience: **External**.
   - Contact email: yours → **Create**.
5. **Data access** → **Add or remove scopes** → tick
   `.../auth/drive.file` ("See, edit, create and delete only the specific Google
   Drive files you use with this app") → **Update** → **Save**.
   This scope only lets the app see files it created itself. Google treats it as
   non-sensitive, so no security review is needed.
6. **Audience** → **Publish app** → confirm. While the app is still in "Testing",
   only the test users you list can connect, and they must sign in again every 7 days.
7. **Clients** → **Create client**:
   - Type **Web application**, name `Surgery Practice web`.
   - **Authorized JavaScript origins** → add `https://surgery-practice-app.vercel.app`.
   - **Create** → copy the **Client ID** (ends with `.apps.googleusercontent.com`).
8. **Clients** → **Create client** again:
   - Type **Android**, name `Surgery Practice Android`.
   - Package name `com.surgerypractice.app`; SHA-1 from the table above → **Create**.
   - No ID to copy; Google links it to the app automatically.
   - If you later publish on Google Play, also add an Android client for Play's own
     SHA-1 (Play Console → Setup → App signing).

➡ Send: the **Web Client ID**.

## 2. Microsoft OneDrive (about 10 minutes)

1. Open **https://entra.microsoft.com** (any Microsoft account works) →
   **Applications → App registrations → New registration**.
2. Name: `Surgery Practice` (OneDrive shows this as the folder name *Apps › Surgery Practice*).
3. Supported account types: **Accounts in any organizational directory and
   personal Microsoft accounts**.
4. Redirect URI: platform **Single-page application (SPA)** →
   `https://surgery-practice-app.vercel.app/oauth-callback.html` → **Register**.
5. **Authentication** → **Add a platform** → **Mobile and desktop applications** →
   custom redirect URI `com.surgerypractice.app://oauth` → **Configure**.
6. **API permissions** → **Add a permission** → **Microsoft Graph** → **Delegated** →
   tick `Files.ReadWrite.AppFolder`, `User.Read` and `offline_access` → **Add permissions**.
7. **Overview** → copy **Application (client) ID**.

➡ Send: the **Application (client) ID**.

## 3. Dropbox (about 5 minutes)

1. Open **https://www.dropbox.com/developers/apps** → **Create app**.
2. **Scoped access** → **App folder** → name `Surgery Practice` (Dropbox shows
   *Apps › Surgery Practice*; if the name is taken, add something unique) → **Create app**.
3. **Permissions** tab → tick `files.content.write` (keep `account_info.read`) → **Submit**.
4. **Settings** tab:
   - **Redirect URIs** → add `https://surgery-practice-app.vercel.app/oauth-callback.html` → **Add**.
   - **Allow public clients (Implicit Grant & PKCE)** → **Allow**.
   - Copy the **App key**.
5. New Dropbox apps start in *development* status, which allows only a limited
   number of users. When more doctors need it, click **Apply for production** on
   the same page.

➡ Send: the **App key**.

---

## After you send the IDs

The developer puts them in `src/lib/cloud/config.ts` and publishes. The website
updates for everyone; the Android app needs no new version for this. The
"Not available yet" note then disappears and doctors can press **Connect**.

## For doctors using S3 / R2 / Backblaze or a NAS

- **In the Android app:** enter the details and tap **Test & save**. Nothing else is needed.
- **In a web browser:** the bucket or NAS must also allow uploads from
  `https://surgery-practice-app.vercel.app` ("CORS" setting: allow `PUT`, and for a
  NAS also `MKCOL`, with the `Authorization` and `Content-Type` headers).
- **Use a key that can only write to that one bucket**, not an account-wide admin key.
