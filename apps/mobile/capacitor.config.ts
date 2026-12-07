import type { CapacitorConfig } from '@capacitor/cli';
const config: CapacitorConfig = {
  appId: 'id.sch.smk.nilahharapan',
  appName: 'SIAKAD Nila Harapan',
  webDir: '../web/public',
  android: { allowMixedContent: false },
  // iOS: konten web tidak tertutup status bar/notch.
  ios: { contentInset: 'automatic' },
  // Set this to the deployed HTTPS SIAKAD URL for a remote-web wrapper (Android & iOS).
  // This preserves same-origin session cookies and CSRF handling.
  server: { url: 'https://siakad.example.sch.id', androidScheme: 'https', cleartext: false }
};
export default config;
