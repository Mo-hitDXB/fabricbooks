import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ae.fabricbooks.app',
  appName: 'FabricBooks',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    SplashScreen: { launchShowDuration: 1200, backgroundColor: '#F7F7F5', showSpinner: false, androidScaleType: 'CENTER_CROP' },
    LocalNotifications: { iconColor: '#0F5E5E' },
  },
};
export default config;
