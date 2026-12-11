// FabricBooks for Windows: a window around the web app, file access for the Excel books,
// and automatic updates from GitHub Releases.
const { app, BrowserWindow, dialog, ipcMain, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

let win = null;
const allowedFolders = new Set();

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

function defaultFolder() {
  return path.join(app.getPath('documents'), 'FabricBooks', 'Excel');
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600,
    title: 'FabricBooks', backgroundColor: '#F7F7F5', show: false,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => { if (!process.env.FABRIC_SMOKE) win.show(); });
  if (process.env.FABRIC_SMOKE) {
    // Self-check used by CI: the page loads and the bridge is present, then quit.
    win.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1500));
      const r = await win.webContents.executeJavaScript("JSON.stringify({ bridge: typeof window.fabric, version: window.fabric && window.fabric.version, text: document.body.innerText.slice(0, 80) })");
      console.log('SMOKE ' + r);
      app.quit();
    });
  }
  win.loadFile(path.join(__dirname, 'web', 'index.html'));
  // Links open in the normal browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); openExternal(url); } });
}

function openExternal(url) {
  if (/^(https:|mailto:|tel:|sms:|whatsapp:)/i.test(url)) return shell.openExternal(url);
}

/** Only write inside the chosen folder: no "..", no absolute paths. */
function safeJoin(folder, rel) {
  const base = path.resolve(folder);
  const full = path.resolve(base, rel);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error('Invalid path');
  return full;
}

ipcMain.on('app:version', (e) => { e.returnValue = app.getVersion(); });
ipcMain.handle('fs:defaultFolder', () => defaultFolder());
ipcMain.handle('fs:chooseFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Folder for the Excel books', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  allowedFolders.add(path.resolve(r.filePaths[0]));
  return r.filePaths[0];
});
ipcMain.handle('fs:writeFile', async (_e, folder, relPath, data) => {
  const target = safeJoin(folder || defaultFolder(), relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  // Excel keeps a lock on open files: write next to it and tell the user instead of failing silently.
  try {
    await fs.writeFile(target, Buffer.from(data));
    return target;
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      const alt = target.replace(/\.xlsx$/i, ' (updated).xlsx');
      await fs.writeFile(alt, Buffer.from(data));
      return alt;
    }
    throw err;
  }
});
ipcMain.handle('fs:saveAs', async (_e, name, data) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), String(name).replace(/[\\/:*?"<>|]/g, '-')) });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});
ipcMain.handle('shell:openPath', async (_e, p) => {
  const full = path.resolve(p);
  const ok = full.startsWith(path.resolve(defaultFolder())) || [...allowedFolders].some((f) => full.startsWith(f)) || full.startsWith(path.resolve(app.getPath('downloads')));
  if (!ok) throw new Error('Not allowed');
  await fs.mkdir(full, { recursive: true }).catch(() => {});
  return shell.openPath(full);
});
ipcMain.handle('shell:openExternal', (_e, url) => openExternal(url));

function setupUpdates() {
  if (!app.isPackaged) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => win?.webContents.send('update:ready', info.version));
  autoUpdater.on('error', (err) => console.error('update error', err));
  ipcMain.handle('update:install', () => autoUpdater.quitAndInstall());
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 6 * 60 * 60 * 1000);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
  ]));
  createWindow();
  setupUpdates();
  if (!app.isPackaged) ipcMain.handle('update:install', () => {});
});
app.on('window-all-closed', () => app.quit());
