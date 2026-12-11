import QRCode from 'qrcode';
import jsQR from 'jsqr';

/** QR code picture (PNG data URL) for showing on screen. */
export const qrDataUrl = (text: string, size = 240) => QRCode.toDataURL(text, { width: size, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0F172A', light: '#FFFFFF' } });

interface Detector { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?(): Promise<string[]> } } }

/**
 * Reads QR codes (and normal barcodes where the browser can) from a video or picture.
 * Uses the built-in detector on Android / Chrome, and a JavaScript reader everywhere else (Windows, iPhone).
 */
export async function makeReader(): Promise<(src: HTMLVideoElement | HTMLImageElement) => Promise<string | null>> {
  let native: Detector | null = null;
  try {
    if (window.BarcodeDetector) {
      const fmts = (await window.BarcodeDetector.getSupportedFormats?.()) ?? ['qr_code'];
      if (fmts.includes('qr_code')) native = new window.BarcodeDetector({ formats: fmts.filter((f) => ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a'].includes(f)) });
    }
  } catch { native = null; }
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  return async (src) => {
    if (native) {
      try { const r = await native.detect(src); if (r[0]?.rawValue) return r[0].rawValue; } catch { /* fall back */ }
    }
    const w = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
    const h = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
    if (!w || !h) return null;
    const scale = Math.min(1, 800 / Math.max(w, h));
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    g.drawImage(src, 0, 0, canvas.width, canvas.height);
    const img = g.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
  };
}
