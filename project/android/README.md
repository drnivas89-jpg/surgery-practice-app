# Surgery Practice — Android app (Capacitor)

The app opens the live site (https://surgery-practice-app.vercel.app), so website
updates reach the phone instantly. Phone-only features come from the native plugin
`app/src/main/java/com/surgerypractice/app/ClinicalPhotosPlugin.java`:

| Feature | How |
|---|---|
| Import the **"Intraoperative Images"** gallery folder | MediaStore query (asks for photo access once) |
| Delete gallery originals after a case is approved | `MediaStore.createDeleteRequest` — Android shows one "Allow" prompt per batch |
| WhatsApp / Gallery → **Share → Add to Case Photos** | `SEND` / `SEND_MULTIPLE` intent filters; files copied into the app's private cache |
| Auto-mark faces, names, UHID, phone numbers | Google ML Kit face + text detection, **on the phone, offline** |
| Evening "cases waiting for review" reminder | `@capacitor/local-notifications` |
| Automatic hospital entry / exit times (v2.3) | `HospitalGeofencePlugin` + `GeofenceReceiver` — Google Play services geofencing; needs Location "Allow all the time". Times are kept on the phone until the app saves them; re-registered after a restart (`GeofenceBootReceiver`) |

Rebuild the app only to change native code, permissions, icons or the version.

## Build

```
cd project
npx vite build
npx cap sync android
cd android
set JAVA_HOME=C:\Program Files\Android\Android Studio\jbr
gradlew.bat assembleRelease bundleRelease
```

- `app/build/outputs/apk/release/app-release.apk` — install directly on a phone
- `app/build/outputs/bundle/release/app-release.aab` — upload to Google Play

Toolchain notes (already configured):
- Gradle **9.5.1** (Android Gradle Plugin 8.13 does not work with Gradle 9.6+).
- Gradle runs on Android Studio's Java 25; plugins compile with **JDK 21** from
  `D:/nivas software/tools/jdk-21.0.13+9` (`org.gradle.java.installations.paths` in
  `gradle.properties`). Update that path if the JDK moves.
- Always run `npx cap sync android` before building — it writes `capacitor.config.json`.
  For local testing only: `set CAP_SERVER_URL=http://10.0.2.2:5173/` before syncing loads a
  dev server instead of the live site (and allows plain http).

## Signing key — back it up

Release builds are signed with `D:/nivas software/android-signing/surgery-practice.jks`
(settings in `keystore.properties` next to it, outside the repository). It is the same key
as version 1, so this installs as an update. Losing it means you can never update the
Play Store listing. Override the location with the `SURGERY_KEYSTORE_PROPS` environment variable.

Increase `versionCode` / `versionName` in `app/build.gradle` before every Play upload.

## Privacy

`allowBackup` is off and `data_extraction_rules.xml` excludes everything, so patient data
in the app never goes into Google's phone backups. ML Kit models are bundled; detection
never sends images anywhere.
