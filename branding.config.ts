/**
 * App name, logo and colours in ONE place.
 * Change these values, then run `npm run icons` to regenerate every icon / splash size.
 */
export const BRANDING = {
  appName: 'FabricBooks',
  shortName: 'FabricBooks',
  tagline: 'Billing, stock & accounts for textile traders',
  appId: 'ae.fabricbooks.app', // Android package / iOS bundle id – set once before the first store upload
  colors: {
    primary: '#0F5E5E', // deep teal
    primaryDark: '#0A4444',
    accent: '#D9A441', // warm gold (fabric / zari)
    background: '#F7F7F5',
    danger: '#C0392B',
    success: '#1E8449',
    warning: '#D68910',
  },
  /** Excel header colour (ARGB without #) */
  excelHeader: '0F5E5E',
  logoSvg: 'assets/logo.svg', // source logo used to generate every icon size
  supportEmail: 'support@example.com', // shown in Privacy Policy / store listing – replace
  privacyPolicyUrl: 'https://example.com/privacy', // replace after hosting PRIVACY_POLICY.md
} as const;
