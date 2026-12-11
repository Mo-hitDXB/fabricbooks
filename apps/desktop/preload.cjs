// The only bridge between the web app and Windows. Exposes a small, fixed API as window.fabric.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fabric', {
  isElectron: true,
  version: ipcRenderer.sendSync('app:version'),
  defaultFolder: () => ipcRenderer.invoke('fs:defaultFolder'),
  chooseFolder: () => ipcRenderer.invoke('fs:chooseFolder'),
  writeFile: (folder, relPath, data) => ipcRenderer.invoke('fs:writeFile', folder, relPath, data),
  saveAs: (name, data) => ipcRenderer.invoke('fs:saveAs', name, data),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  onUpdateReady: (cb) => ipcRenderer.on('update:ready', (_e, version) => cb(version)),
  installUpdate: () => ipcRenderer.invoke('update:install'),
});
