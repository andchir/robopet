import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.robopet.app',
  appName: 'RoboPet',
  webDir: 'www',
  plugins: {
    SplashScreen: {
      // The first Ionic page dismisses it earlier. Keep a fallback if boot fails.
      launchShowDuration: 8000,
    },
  },
  server: {
    cleartext: true,
  },
};

export default config;
