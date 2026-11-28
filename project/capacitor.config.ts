import type { CapacitorConfig } from '@capacitor/cli';

// The Android app loads the live site, so every website update reaches the
// app without a reinstall; native features (gallery folder import, deleting
// originals, share-to-app, on-device text/face detection, reminders) come
// from the Capacitor bridge, which is injected into that page.
// Set CAP_SERVER_URL to test against a preview deployment.
const config: CapacitorConfig = {
  appId: 'com.surgerypractice.app',
  appName: 'Surgery Practice',
  webDir: 'dist',
  server: {
    url: process.env.CAP_SERVER_URL || 'https://surgery-practice-app.vercel.app',
    androidScheme: 'https',
    // Only for local testing against http://10.0.2.2:… (emulator → this PC).
    cleartext: (process.env.CAP_SERVER_URL || '').startsWith('http:'),
    // Local page shown when the site can't be reached (bundled with the app).
    errorPath: 'offline.html',
  },
  android: {
    backgroundColor: '#0f172a',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_notify',
      iconColor: '#0284c7',
    },
  },
};

export default config;
