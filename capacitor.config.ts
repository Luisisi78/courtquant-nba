import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.courtquant.nba',
  appName: 'CourtQuant NBA',
  webDir: 'dist',
  server: { androidScheme: 'https' },
  android: { allowMixedContent: true, captureInput: true, webContentsDebuggingEnabled: false },
  plugins: { CapacitorHttp: { enabled: true } },
};

export default config;
