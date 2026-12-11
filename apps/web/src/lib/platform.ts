/** One API for files/sharing on Windows (Electron), Android/iOS (Capacitor) and the web. */
import { Capacitor } from '@capacitor/core';

export interface DesktopBridge {
  isElectron: true;
  version: string;
  defaultFolder(): Promise<string>;
  chooseFolder(): Promise<string | null>;
  writeFile(folder: string, relPath: string, data: Uint8Array): Promise<string>;
  saveAs(name: string, data: Uint8Array): Promise<string | null>;
  openPath(p: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  onUpdateReady(cb: (version: string) => void): void;
  installUpdate(): Promise<void>;
}
declare global { interface Window { fabric?: DesktopBridge } }

export const desktop = (): DesktopBridge | undefined => window.fabric;
export const isNative = () => Capacitor.isNativePlatform();
export const platformName = (): 'windows' | 'android' | 'ios' | 'web' => (window.fabric ? 'windows' : (Capacitor.getPlatform() as 'android' | 'ios' | 'web'));

export const MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  json: 'application/json',
} as const;

const toBase64 = (data: Uint8Array) => {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
};

function browserDownload(name: string, data: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function writeNative(dir: string, name: string, data: Uint8Array) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const r = await Filesystem.writeFile({ path: `FabricBooks/${dir ? dir + '/' : ''}${name}`, data: toBase64(data), directory: Directory.Documents, recursive: true });
  return r.uri;
}

/** "Save / Download" a file the user asked for. */
export async function saveFile(name: string, data: Uint8Array, mime: string): Promise<string | null> {
  const d = desktop();
  if (d) return d.saveAs(name, data);
  if (isNative()) return writeNative('', name, data);
  browserDownload(name, data, mime);
  return name;
}

/** Share a file (WhatsApp, email …). Falls back to download. */
export async function shareFile(name: string, data: Uint8Array, mime: string, text?: string) {
  if (isNative()) {
    const uri = await writeNative('Shared', name, data);
    const { Share } = await import('@capacitor/share');
    await Share.share({ title: name, text, files: [uri], dialogTitle: 'Share' });
    return;
  }
  const file = new File([data as BlobPart], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name, text }); return; } catch { /* cancelled */ }
  }
  await saveFile(name, data, mime);
}

export async function openUrl(url: string) {
  const d = desktop();
  if (d) return d.openExternal(url);
  if (isNative()) {
    const { Browser } = await import('@capacitor/browser');
    return Browser.open({ url });
  }
  window.open(url, '_blank', 'noopener');
}

/**
 * Write an automatic Excel book. Windows: straight into the chosen folder (overwrites).
 * Android/iOS: Documents/FabricBooks/Excel/<year>/ (open with Excel or share).
 * Web: not written automatically (browsers can't) – the Excel page offers downloads instead.
 */
export async function writeBookFile(folder: string, relPath: string, data: Uint8Array): Promise<string | null> {
  const d = desktop();
  if (d) return d.writeFile(folder || (await d.defaultFolder()), relPath, data);
  if (isNative()) {
    const parts = relPath.split('/');
    const name = parts.pop()!;
    return writeNative(['Excel', ...parts].join('/'), name, data);
  }
  return null;
}

export async function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept });
    i.onchange = () => resolve(i.files?.[0] ?? null);
    i.click();
  });
}

/** Stable per-install device id + short label used in offline numbers (TMP-<label>-0001). */
export function deviceIdentity() {
  let id = localStorage.getItem('fb.deviceId');
  if (!id) { id = crypto.randomUUID(); localStorage.setItem('fb.deviceId', id); }
  let label = localStorage.getItem('fb.deviceLabel');
  if (!label) {
    const p = platformName();
    label = `${p === 'windows' ? 'PC' : p === 'web' ? 'WEB' : 'PH'}${id.replace(/-/g, '').slice(0, 4).toUpperCase()}`;
    localStorage.setItem('fb.deviceLabel', label);
  }
  return { id, label };
}
