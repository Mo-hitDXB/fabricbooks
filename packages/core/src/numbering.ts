import { DOC_PREFIX, type DocType } from './types';

export interface NumberSeries { prefix: string; year: number; next: number; padding: number; separator?: string; includeYear?: boolean }

/** INV-2026-0001 */
export function formatDocNumber(s: Pick<NumberSeries, 'prefix' | 'year' | 'padding' | 'separator' | 'includeYear'>, n: number): string {
  const sep = s.separator ?? '-';
  const seq = String(n).padStart(s.padding, '0');
  return s.includeYear === false ? `${s.prefix}${sep}${seq}` : `${s.prefix}${sep}${s.year}${sep}${seq}`;
}

/** Temporary number shown for offline documents until the server assigns a final number. */
export function tempNumber(deviceLabel: string, n: number): string {
  return `TMP-${deviceLabel.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'DEV'}-${String(n).padStart(4, '0')}`;
}

export const isTempNumber = (n?: string | null) => !!n && n.startsWith('TMP-');

export function defaultSeries(type: DocType | 'payment_in' | 'payment_out' | 'journal' | 'transfer', year: number): NumberSeries {
  const map: Record<string, string> = { ...DOC_PREFIX, payment_in: 'RCPT', payment_out: 'PAY', journal: 'JV', transfer: 'TRF' };
  return { prefix: map[type], year, next: 1, padding: 4 };
}

/** Financial year (label = starting calendar year) for a date. */
export function financialYear(dateISO: string, fyStartMonth = 1): { label: number; from: string; to: string } {
  const y = +dateISO.slice(0, 4);
  const m = +dateISO.slice(5, 7);
  const start = m >= fyStartMonth ? y : y - 1;
  const from = `${start}-${String(fyStartMonth).padStart(2, '0')}-01`;
  const endMonth = fyStartMonth === 1 ? 12 : fyStartMonth - 1;
  const endYear = fyStartMonth === 1 ? start : start + 1;
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  return { label: start, from, to: `${endYear}-${String(endMonth).padStart(2, '0')}-${lastDay}` };
}
