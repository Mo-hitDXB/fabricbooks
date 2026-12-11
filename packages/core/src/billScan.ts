import { D } from './money';
import type { DocLine, Item, Party } from './types';

/**
 * Reading a photo of a bill. The reader (Claude on the server, or the on-device text reader) returns a ScannedBill;
 * matchScannedBill() turns it into values for the bill form, matched to this company's parties and items.
 * Nothing is saved automatically: the person always checks the filled form and presses Save.
 */
export interface ScannedParty { name: string | null; trn: string | null; phone: string | null; address: string | null }
export interface ScannedLine {
  description: string;
  design_no: string | null;
  qty: string | null;
  unit: string | null;
  rate: string | null;
  vat_rate: string | null;
  amount: string | null;
}
export interface ScannedBill {
  seller: ScannedParty;
  buyer: ScannedParty;
  bill_no: string | null;
  date: string | null; // YYYY-MM-DD
  due_date: string | null;
  currency: string | null;
  prices_include_vat: boolean | null;
  lines: ScannedLine[];
  subtotal: string | null;
  vat: string | null;
  total: string | null;
  notes: string | null;
}

/** JSON Schema for the reader's answer (used by the read-bill server function). */
export const SCANNED_BILL_SCHEMA = (() => {
  const s = { type: ['string', 'null'] };
  const party = { type: 'object', additionalProperties: false, required: ['name', 'trn', 'phone', 'address'], properties: { name: s, trn: s, phone: s, address: s } };
  return {
    type: 'object', additionalProperties: false,
    required: ['seller', 'buyer', 'bill_no', 'date', 'due_date', 'currency', 'prices_include_vat', 'lines', 'subtotal', 'vat', 'total', 'notes'],
    properties: {
      seller: party, buyer: party, bill_no: s, date: s, due_date: s, currency: s, prices_include_vat: { type: ['boolean', 'null'] },
      lines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['description', 'design_no', 'qty', 'unit', 'rate', 'vat_rate', 'amount'], properties: { description: { type: 'string' }, design_no: s, qty: s, unit: s, rate: s, vat_rate: s, amount: s } } },
      subtotal: s, vat: s, total: s, notes: s,
    },
  } as const;
})();

export const emptyScannedBill = (): ScannedBill => ({
  seller: { name: null, trn: null, phone: null, address: null }, buyer: { name: null, trn: null, phone: null, address: null },
  bill_no: null, date: null, due_date: null, currency: null, prices_include_vat: null, lines: [], subtotal: null, vat: null, total: null, notes: null,
});

/** "AED 1,250.50" → "1250.50"; "1.250,50" (European) → "1250.50"; nonsense → null. */
export function cleanNumber(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  let t = String(v).replace(/[^\d.,-]/g, '');
  if (!/\d/.test(t)) return null;
  if (/,\d{1,2}$/.test(t) && t.includes('.')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(t) || t.includes('.')) t = t.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  else t = t.replace(/,/g, '');
  try { const d = D(t); return d.isFinite() ? d.toString() : null; } catch { return null; }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Dates as printed on UAE bills (day first): 12/03/2026, 12-03-26, 12 Mar 2026, 2026-03-12 → "2026-03-12". */
export function cleanDate(v: unknown): string | null {
  if (!v) return null;
  const t = String(v).trim().toLowerCase();
  const ok = (y: number, m: number, d: number) => {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;
  };
  let m = t.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return ok(+m[1], +m[2], +m[3]);
  m = t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) return ok(+m[3], +m[2], +m[1]);
  m = t.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\-/.]*([a-z]{3})[a-z]*[\s\-/.,]*(\d{2,4})/);
  if (m && MONTHS.includes(m[2])) return ok(+m[3], MONTHS.indexOf(m[2]) + 1, +m[1]);
  m = t.match(/([a-z]{3})[a-z]*[\s\-/.]+(\d{1,2})(?:st|nd|rd|th)?[\s,]+(\d{2,4})/);
  if (m && MONTHS.includes(m[1])) return ok(+m[3], MONTHS.indexOf(m[1]) + 1, +m[2]);
  return null;
}

const UNIT_WORDS: [RegExp, string][] = [
  [/^(y|yd|yds|yard|yards)$/, 'yard'], [/^(m|mt|mtr|mtrs|meter|meters|metre|metres)$/, 'meter'], [/^(pc|pcs|piece|pieces|nos?|units?)$/, 'piece'],
  [/^(roll|rolls|rl)$/, 'roll'], [/^(than|thaan|thans)$/, 'than'], [/^(kg|kgs|kilo|kilos)$/, 'kg'],
];
export const cleanUnit = (u: string | null | undefined) => {
  const t = (u ?? '').trim().toLowerCase().replace(/\.$/, '');
  return UNIT_WORDS.find(([re]) => re.test(t))?.[1] ?? (t || null);
};

/**
 * Best-effort reading of plain OCR text (used without cloud / internet). Picks up TRNs, bill number, date, totals and
 * simple item rows like "Chiffon Black  20 yd  12.50  250.00". Less complete than the cloud reader.
 */
export function parseBillText(text: string): ScannedBill {
  const b = emptyScannedBill();
  const rows = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const all = rows.join('\n');

  const trns = [...all.matchAll(/\b(1\d{14})\b/g)].map((m) => m[1]);
  b.seller.trn = trns[0] ?? null;
  b.buyer.trn = trns[1] ?? null;
  // a number printed next to 'Invoice No' / 'Bill #' etc. – it must contain a digit
  for (const r of rows) {
    const m = r.match(/(?:invoice|inv|bill|receipt|ref)[ .]*(?:no|number|#)?[ .]*[:#]?[ ]*([A-Z0-9][A-Z0-9\-/]{1,24})/i);
    if (m && /\d/.test(m[1])) { b.bill_no = m[1]; break; }
  }
  const dateLine = rows.find((r) => /date/i.test(r) && !/due/i.test(r) && cleanDate(r));
  b.date = cleanDate(dateLine ?? all);
  const due = rows.find((r) => /due/i.test(r) && cleanDate(r));
  b.due_date = due ? cleanDate(due) : null;
  b.currency = /\bUSD\b|\$/.test(all) ? 'USD' : /AED|dirham|د\.إ/i.test(all) ? 'AED' : null;

  const money = (re: RegExp) => {
    const hits = rows.filter((r) => re.test(r)).map((r) => r.match(/(\d[\d,]*\.\d{2})(?!.*\d[\d,]*\.\d{2})/)?.[1]).filter(Boolean) as string[];
    return hits.length ? cleanNumber(hits[hits.length - 1]) : null;
  };
  b.total = money(/grand\s*total|total\s*amount|net\s*(amount|total)|amount\s*due|total\s*(aed|incl)|^total\b/i);
  b.vat = money(/\bvat\b|tax\s*amount/i);
  b.subtotal = money(/sub\s*-?\s*total|taxable|total\s*excl|amount\s*before/i);

  const skip = /tax\s*invoice|^invoice$|^bill$|trn|tel|phone|mob|p\.?o\.?\s*box|email|www|date/i;
  b.seller.name = rows.find((r) => r.length > 3 && /[a-z]{3}/i.test(r) && !skip.test(r)) ?? null;
  const toIdx = rows.findIndex((r) => /bill\s*to|sold\s*to|customer|buyer|m\/s/i.test(r));
  if (toIdx >= 0) {
    const same = rows[toIdx].replace(/.*?(bill\s*to|sold\s*to|customer\s*(name)?|buyer|m\/s)\s*[:.-]?\s*/i, '').trim();
    b.buyer.name = same.length > 2 ? same : rows[toIdx + 1] ?? null;
  }

  const lineRe = /^(?:\d{1,3}[.)]?\s+)?(.*?[a-z].*?)\s+(\d+(?:\.\d+)?)\s*(yds?|yards?|mtrs?|meters?|m|pcs|pieces?|rolls?|kgs?|nos)?\.?\s+(?:aed\s*)?(\d[\d,]*(?:\.\d{1,3})?)\s+(?:(\d{1,2}(?:\.\d+)?)\s*%\s+)?(?:[\d,]+\.\d{2}\s+)?(?:aed\s*)?(\d[\d,]*\.\d{2})$/i;
  for (const r of rows) {
    if (/total|vat|tax|discount|balance|paid/i.test(r)) continue;
    const m = r.match(lineRe);
    if (!m) continue;
    const qty = cleanNumber(m[2]); const rate = cleanNumber(m[4]); const amount = cleanNumber(m[6]);
    if (!qty || !rate || !amount || D(qty).isZero()) continue;
    // keep rows where qty × rate is close to the amount (with or without 5% VAT)
    const base = D(qty).times(rate);
    const close = (x: ReturnType<typeof D>) => x.minus(amount).abs().lessThanOrEqualTo(x.times(0.02).plus(0.05));
    if (!close(base) && !close(base.times(1.05))) continue;
    b.lines.push({ description: m[1].trim(), design_no: m[1].match(/\b([A-Z]{1,4}-?\d{2,5})\b/)?.[1] ?? null, qty, unit: cleanUnit(m[3]), rate, vat_rate: m[5] ? cleanNumber(m[5]) : null, amount });
  }
  return b;
}

/** Tidy whatever the reader sent back so the form never gets "1,200" or "12/03/2026". */
export function normalizeScannedBill(raw: Partial<ScannedBill>): ScannedBill {
  const e = emptyScannedBill();
  const party = (p?: Partial<ScannedParty> | null): ScannedParty => ({
    name: p?.name?.trim() || null, trn: p?.trn ? (String(p.trn).replace(/\D/g, '').match(/\d{15}/)?.[0] ?? null) : null,
    phone: p?.phone?.trim() || null, address: p?.address?.trim() || null,
  });
  return {
    ...e,
    seller: party(raw.seller), buyer: party(raw.buyer),
    bill_no: raw.bill_no?.toString().trim() || null,
    date: cleanDate(raw.date), due_date: cleanDate(raw.due_date),
    currency: raw.currency ? String(raw.currency).trim().toUpperCase().slice(0, 3) : null,
    prices_include_vat: typeof raw.prices_include_vat === 'boolean' ? raw.prices_include_vat : null,
    lines: (raw.lines ?? []).filter((l) => l && (l.description || l.amount)).map((l) => ({
      description: String(l.description ?? '').trim(), design_no: l.design_no?.trim() || null,
      qty: cleanNumber(l.qty), unit: cleanUnit(l.unit), rate: cleanNumber(l.rate), vat_rate: cleanNumber(l.vat_rate), amount: cleanNumber(l.amount),
    })),
    subtotal: cleanNumber(raw.subtotal), vat: cleanNumber(raw.vat), total: cleanNumber(raw.total), notes: raw.notes?.trim() || null,
  };
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, ' ').split(' ').filter((w) => w.length > 1);
const normName = (s: string) => words(s).filter((w) => !['llc', 'l.l.c', 'trading', 'co', 'est', 'fze', 'fzco', 'textiles', 'textile', 'the'].includes(w)).join(' ');

/** Customer for sales documents, supplier for purchases: by TRN first, then by name. */
export function matchParty<P extends Pick<Party, 'id' | 'name' | 'trn'>>(p: ScannedParty, parties: P[]): P | undefined {
  if (p.trn) { const hit = parties.find((x) => x.trn && x.trn.replace(/\D/g, '') === p.trn); if (hit) return hit; }
  if (!p.name) return undefined;
  const n = normName(p.name);
  if (!n) return undefined;
  return parties.find((x) => normName(x.name) === n) ?? parties.find((x) => { const m = normName(x.name); return m.length > 3 && (n.includes(m) || m.includes(n)); });
}

/** The item a bill line most likely means: design number first, then the best word overlap with name + colour. */
export function matchItem<I extends Pick<Item, 'id' | 'name' | 'design_no' | 'colour'>>(l: ScannedLine, items: I[]): I | undefined {
  const text = `${l.description} ${l.design_no ?? ''}`.toLowerCase();
  const byDesign = items.filter((i) => i.design_no && new RegExp(`\\b${i.design_no.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text));
  if (byDesign.length === 1) return byDesign[0];
  const pool = byDesign.length ? byDesign : items;
  const lw = new Set(words(text));
  let best: I | undefined; let score = 0;
  for (const i of pool) {
    const nameW = words(i.name); const colW = words(i.colour ?? '');
    const nameHits = nameW.filter((w) => lw.has(w)).length;
    if (!nameHits) continue;
    const s = nameHits / nameW.length + (colW.length && colW.every((w) => lw.has(w)) ? 0.5 : 0) - (colW.length && !colW.some((w) => lw.has(w)) && byDesign.length === 0 ? 0.3 : 0);
    if (s > score) { score = s; best = i; }
  }
  return score >= 0.99 ? best : undefined;
}

export interface BillFill {
  party?: { id: string; name: string } | null;
  /** a name / TRN that matched nobody: the form offers to add them */
  newParty?: ScannedParty | null;
  reference_no?: string | null;
  date?: string | null;
  due_date?: string | null;
  currency?: string | null;
  tax_inclusive?: boolean | null;
  lines: (Pick<DocLine, 'item_id' | 'description' | 'qty' | 'unit' | 'rate' | 'vat_rate' | 'vat_category'> & { matched: boolean })[];
  warnings: string[];
}

/**
 * Turns a read bill into form values. `side` says whose name to use: the buyer on sales documents, the seller on
 * purchase bills and expenses. Totals are compared so the person is warned when the reader probably missed something.
 */
export function matchScannedBill<P extends Pick<Party, 'id' | 'name' | 'trn'>, I extends Pick<Item, 'id' | 'name' | 'design_no' | 'colour' | 'unit' | 'vat_rate' | 'vat_category'>>(
  bill: ScannedBill, ctx: { side: 'buyer' | 'seller'; parties: P[]; items: I[]; vatRegistered: boolean; defaultVat: string },
): BillFill {
  const who = bill[ctx.side];
  const party = matchParty(who, ctx.parties);
  const warnings: string[] = [];
  const lines = bill.lines.map((l) => {
    const it = matchItem(l, ctx.items);
    let qty = l.qty; let rate = l.rate;
    if (!qty && rate && l.amount && !D(rate).isZero()) qty = D(l.amount).dividedBy(rate).toDecimalPlaces(3).toString();
    if (!rate && qty && l.amount && !D(qty).isZero()) rate = D(l.amount).dividedBy(qty).toDecimalPlaces(4).toString();
    if (!qty && !rate && l.amount) { qty = '1'; rate = l.amount; }
    const vat = !ctx.vatRegistered ? '0' : l.vat_rate ?? it?.vat_rate ?? ctx.defaultVat;
    return {
      item_id: it?.id ?? null, matched: !!it,
      description: it ? [it.name, it.design_no, it.colour].filter(Boolean).join(' ') : l.description,
      qty: qty ?? '1', unit: l.unit ?? it?.unit ?? 'yard', rate: rate ?? '0',
      vat_rate: vat, vat_category: (!ctx.vatRegistered ? 'exempt' : D(vat).isZero() ? (it?.vat_category && it.vat_category !== 'standard' ? it.vat_category : 'zero') : 'standard') as DocLine['vat_category'],
    };
  });
  if (!lines.length) warnings.push('No item lines could be read. Add them by hand.');
  const unmatched = lines.filter((l) => !l.matched).length;
  if (unmatched) warnings.push(`${unmatched} line(s) did not match an item in your list – pick the item, or they are saved as text only (no stock change).`);
  if (bill.total && lines.length) {
    const net = lines.reduce((a, l) => a.plus(D(l.qty).times(l.rate)), D(0));
    const gross = bill.prices_include_vat ? net : net.plus(lines.reduce((a, l) => a.plus(D(l.qty).times(l.rate).times(l.vat_rate).dividedBy(100)), D(0)));
    if (gross.minus(bill.total).abs().greaterThan(D(bill.total).times(0.01).plus(1))) {
      warnings.push(`The lines add up to ${gross.toFixed(2)} but the photo says total ${D(bill.total).toFixed(2)}. Check quantities, rates and charges.`);
    }
  }
  if (!bill.date) warnings.push('No date found – today is used.');
  return {
    party: party ? { id: party.id, name: party.name } : null,
    newParty: !party && (who.name || who.trn) ? who : null,
    reference_no: bill.bill_no, date: bill.date, due_date: bill.due_date,
    currency: bill.currency && bill.currency !== 'AED' ? bill.currency : null,
    tax_inclusive: bill.prices_include_vat,
    lines, warnings,
  };
}
