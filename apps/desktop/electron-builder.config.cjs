// Windows installer (NSIS) + auto-update settings. Values come from branding.config.ts / environment.
//   GITHUB_REPOSITORY  owner/repo that hosts the releases (set automatically on GitHub Actions)
//   AZURE_SIGN_*       optional Microsoft Artifact Signing (Trusted Signing) details - see STORE_PUBLISHING.md
const [owner, repo] = (process.env.GITHUB_REPOSITORY || 'YOUR_GITHUB_USERNAME/fabricbooks').split('/');
const sign = process.env.AZURE_SIGN_ENDPOINT
  ? {
      azureSignOptions: {
        endpoint: process.env.AZURE_SIGN_ENDPOINT,
        codeSigningAccountName: process.env.AZURE_SIGN_ACCOUNT,
        certificateProfileName: process.env.AZURE_SIGN_PROFILE,
        publisherName: process.env.AZURE_SIGN_PUBLISHER,
      },
    }
  : {};

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: 'ae.fabricbooks.app',
  productName: 'FabricBooks',
  electronVersion: require('electron/package.json').version,
  copyright: 'Copyright © FabricBooks',
  directories: { output: 'release', buildResources: 'build' },
  files: ['main.cjs', 'preload.cjs', 'web/**/*', 'package.json'],
  win: {
    target: [{ target: 'nsis', arch: ['x64'] }],
    icon: 'build/icon.ico',
    artifactName: 'FabricBooks-Setup-${version}.${ext}',
    ...sign,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'FabricBooks',
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    deleteAppDataOnUninstall: false,
  },
  publish: [{ provider: 'github', owner, repo, releaseType: 'release' }],
};
