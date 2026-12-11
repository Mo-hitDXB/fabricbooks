import type { Item } from './types';

/**
 * What an item's QR code holds. With a web address set (Settings → Items → QR link address) it is a link that opens the
 * item's stock page from any phone camera; otherwise a short code only the FabricBooks scanner understands.
 */
export function itemQrText(item: Pick<Item, 'id'>, linkBase?: string): string {
  const base = (linkBase ?? '').trim().replace(/#.*$/, '').replace(/\/+$/, '');
  return base ? `${base}/#/scan?i=${item.id}` : `FBITEM:${item.id}`;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Finds the item a scanned code points to: our QR (either form), an item id, or the item's own barcode / design no. */
export function findScannedItem<T extends Pick<Item, 'id' | 'barcode' | 'design_no'>>(text: string, items: T[]): T | undefined {
  const t = text.trim();
  if (!t) return undefined;
  const m = t.match(new RegExp(`(?:FBITEM:|[?&]i=)?(${UUID})`, 'i'));
  if (m) { const hit = items.find((i) => i.id.toLowerCase() === m[1].toLowerCase()); if (hit) return hit; }
  const low = t.toLowerCase();
  return items.find((i) => i.barcode && i.barcode.trim().toLowerCase() === low) ?? items.find((i) => i.design_no && i.design_no.trim().toLowerCase() === low);
}
