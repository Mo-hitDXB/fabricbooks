import { normalizeScannedBill, parseBillText, type ScannedBill } from '@fabricbooks/core';
import { supabase } from './supabase';

export interface PreparedPhoto { base64: string; mediaType: 'image/jpeg'; preview: string }

/** Shrinks the photo (phones take 12 MP+) to a sharp but small JPEG: faster upload and reading. */
export async function preparePhoto(file: File, maxSide = 2000): Promise<PreparedPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo (JPEG or PNG). For a PDF bill, take a screenshot of it first.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('This picture could not be opened. Try a JPEG or PNG photo.'); });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const preview = c.toDataURL('image/jpeg', 0.85);
    return { base64: preview.slice(preview.indexOf(',') + 1), mediaType: 'image/jpeg', preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Cloud reading: Claude reads the photo through the read-bill server function (needs cloud sync and internet). */
export async function readBillInCloud(companyId: string, photo: PreparedPhoto, side: 'buyer' | 'seller'): Promise<ScannedBill> {
  if (!supabase) throw new Error('Cloud sync is not set up');
  const { data, error } = await supabase.functions.invoke('read-bill', { body: { company_id: companyId, image: photo.base64, media_type: photo.mediaType, side } });
  if (data?.error) throw new Error(data.error);
  if (error) {
    // the function's own message is in the response body
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === 'function' ? await ctx.json().catch(() => null) : null;
    throw new Error(body?.error ?? error.message);
  }
  return normalizeScannedBill(data.bill);
}

const ocrUrl = (p: string) => new URL(`./ocr/${p}`, window.location.href).href;

/**
 * On-device reading (no internet needed): reads the printed text, then picks out the bill details with simple rules.
 * Good for clear printed bills; handwriting and complicated layouts need the cloud reader.
 */
export async function readBillOnDevice(photo: PreparedPhoto, onProgress?: (p: number, label: string) => void): Promise<{ bill: ScannedBill; text: string }> {
  const { createWorker } = await import('tesseract.js');
  let failed: (e: Error) => void = () => {};
  const failure = new Promise<never>((_, reject) => { failed = reject; });
  const worker = await Promise.race([failure, createWorker('eng', 1, {
    workerPath: ocrUrl('worker.min.js'),
    corePath: ocrUrl('core'),
    langPath: ocrUrl('lang'),
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none',
    errorHandler: (e: unknown) => failed(new Error(`The on-device reader could not start (${String(e).slice(0, 120)})`)),
    logger: (m: { status: string; progress: number }) => onProgress?.(m.progress, m.status === 'recognizing text' ? 'Reading the text' : 'Starting the reader'),
  })]);
  try {
    await worker.setParameters({ preserve_interword_spaces: '1' });
    const { data } = await Promise.race([failure, worker.recognize(photo.preview)]);
    return { bill: parseBillText(data.text), text: data.text };
  } finally {
    await worker.terminate();
  }
}
