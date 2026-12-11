import { D, Dec, r2, sum, m2s, type MoneyInput } from './money';
import type { Decimal } from './money';
import type { VatCategory } from './types';

export interface LineCalcInput {
  qty: MoneyInput;
  rate: MoneyInput;
  discount_type?: 'pct' | 'amt';
  discount_value?: MoneyInput;
  vat_rate: MoneyInput; // percent, e.g. 5
  vat_category?: VatCategory;
}

export interface LineCalcResult {
  gross: Decimal; // qty × rate (in the entered basis)
  discount: Decimal; // line discount, in the entered basis
  taxable: Decimal; // excl. VAT, after line discount
  vat: Decimal;
  total: Decimal; // incl. VAT
}

/** VAT rate that actually applies for a category (zero / exempt / out of scope → 0). */
export function effectiveVatRate(rate: MoneyInput, category: VatCategory = 'standard'): Decimal {
  if (category === 'standard') return D(rate);
  return new Dec(0); // zero-rated, exempt, out of scope, reverse charge (customer self-accounts)
}

function lineDiscount(gross: Decimal, type: 'pct' | 'amt' | undefined, value: MoneyInput): Decimal {
  const v = D(value);
  if (v.isZero()) return new Dec(0);
  const disc = type === 'pct' ? r2(gross.times(v).dividedBy(100)) : r2(v);
  return Decimal_min(disc, gross);
}
const Decimal_min = (a: Decimal, b: Decimal) => (a.lessThan(b) ? a : b);

/**
 * Calculate one line.
 * - exclusive: rate is excl. VAT → VAT = taxable × rate%
 * - inclusive: rate includes VAT → taxable = total ÷ (1 + rate%)
 */
export function calcLine(l: LineCalcInput, taxInclusive = false): LineCalcResult {
  const rate = effectiveVatRate(l.vat_rate, l.vat_category);
  const gross = r2(D(l.qty).times(D(l.rate)));
  const discount = lineDiscount(gross, l.discount_type, l.discount_value);
  const net = gross.minus(discount);
  if (taxInclusive) {
    const taxable = r2(net.dividedBy(rate.dividedBy(100).plus(1)));
    const vat = net.minus(taxable);
    return { gross, discount, taxable, vat, total: net };
  }
  const vat = r2(net.times(rate).dividedBy(100));
  return { gross, discount, taxable: net, vat, total: net.plus(vat) };
}

export interface ChargeInput { amount: MoneyInput; vat_rate: MoneyInput }

export interface RoundOffRule {
  enabled: boolean;
  /** nearest | up | down */
  mode?: 'nearest' | 'up' | 'down';
  /** round to this unit, e.g. 1, 0.5, 0.25 */
  to?: MoneyInput;
}

export interface BillCalcInput {
  lines: LineCalcInput[];
  charges?: ChargeInput[];
  tax_inclusive?: boolean;
  bill_discount_type?: 'pct' | 'amt';
  bill_discount_value?: MoneyInput;
  round_off?: RoundOffRule;
  paid?: MoneyInput;
}

export interface VatBucket { category: VatCategory; rate: string; taxable: Decimal; vat: Decimal }

export interface BillCalcResult {
  lines: (LineCalcResult & { bill_discount: Decimal })[];
  lines_taxable: Decimal; // after line + bill discount
  bill_discount: Decimal; // excl. VAT
  charges_taxable: Decimal;
  charges_vat: Decimal;
  subtotal: Decimal; // total excl. VAT (lines + charges)
  vat_total: Decimal;
  before_round: Decimal;
  round_off: Decimal;
  grand_total: Decimal;
  paid: Decimal;
  balance: Decimal;
  vat_buckets: VatBucket[];
}

export function roundTo(value: Decimal, rule?: RoundOffRule): Decimal {
  if (!rule?.enabled) return value;
  const unit = D(rule.to ?? 1);
  if (unit.isZero()) return value;
  const q = value.dividedBy(unit);
  const mode = rule.mode ?? 'nearest';
  const n = mode === 'up' ? q.ceil() : mode === 'down' ? q.floor() : q.toDecimalPlaces(0, Dec.ROUND_HALF_UP);
  return r2(n.times(unit));
}

/**
 * Whole-bill calculation.
 * Bill discount is applied BEFORE VAT and spread over lines pro-rata to their
 * taxable value (FTA: discounts given at time of supply reduce the taxable value).
 */
export function calcBill(input: BillCalcInput): BillCalcResult {
  const incl = !!input.tax_inclusive;
  const base = input.lines.map((l) => ({ l, r: calcLine(l, incl) }));
  const linesTaxableBefore = sum(base.map((b) => b.r.taxable));

  // Bill discount (always on the excl. VAT base)
  let billDisc = new Dec(0);
  const bdv = D(input.bill_discount_value);
  if (!bdv.isZero() && linesTaxableBefore.greaterThan(0)) {
    billDisc = input.bill_discount_type === 'pct' ? r2(linesTaxableBefore.times(bdv).dividedBy(100)) : r2(bdv);
    if (billDisc.greaterThan(linesTaxableBefore)) billDisc = linesTaxableBefore;
  }

  // Allocate pro-rata; last non-zero line takes the rounding remainder.
  let allocated = new Dec(0);
  const lastIdx = base.map((b) => !b.r.taxable.isZero()).lastIndexOf(true);
  const lines = base.map((b, i) => {
    let share = new Dec(0);
    if (!billDisc.isZero() && !b.r.taxable.isZero()) {
      share = i === lastIdx ? billDisc.minus(allocated) : r2(billDisc.times(b.r.taxable).dividedBy(linesTaxableBefore));
      allocated = allocated.plus(share);
    }
    if (share.isZero()) return { ...b.r, bill_discount: share };
    const taxable = b.r.taxable.minus(share);
    const rate = effectiveVatRate(b.l.vat_rate, b.l.vat_category);
    const vat = r2(taxable.times(rate).dividedBy(100));
    return { ...b.r, taxable, vat, total: taxable.plus(vat), bill_discount: share };
  });

  const charges = (input.charges ?? []).map((c) => {
    const taxable = r2(c.amount);
    const vat = r2(taxable.times(D(c.vat_rate)).dividedBy(100));
    return { taxable, vat, rate: D(c.vat_rate) };
  });

  const lines_taxable = sum(lines.map((l) => l.taxable));
  const charges_taxable = sum(charges.map((c) => c.taxable));
  const charges_vat = sum(charges.map((c) => c.vat));
  const vat_total = sum(lines.map((l) => l.vat)).plus(charges_vat);
  const subtotal = lines_taxable.plus(charges_taxable);
  const before_round = subtotal.plus(vat_total);
  const grand_total = roundTo(before_round, input.round_off);
  const round_off = grand_total.minus(before_round);
  const paid = r2(input.paid);

  // VAT buckets (for VAT 201)
  const map = new Map<string, VatBucket>();
  const add = (category: VatCategory, rate: Decimal, taxable: Decimal, vat: Decimal) => {
    const key = `${category}|${rate.toString()}`;
    const cur = map.get(key) ?? { category, rate: rate.toString(), taxable: new Dec(0), vat: new Dec(0) };
    cur.taxable = cur.taxable.plus(taxable);
    cur.vat = cur.vat.plus(vat);
    map.set(key, cur);
  };
  lines.forEach((l, i) => {
    const cat = input.lines[i].vat_category ?? 'standard';
    add(cat, effectiveVatRate(input.lines[i].vat_rate, cat), l.taxable, l.vat);
  });
  charges.forEach((c) => add(c.rate.isZero() ? 'zero' : 'standard', c.rate, c.taxable, c.vat));

  return {
    lines,
    lines_taxable,
    bill_discount: billDisc,
    charges_taxable,
    charges_vat,
    subtotal,
    vat_total,
    before_round,
    round_off,
    grand_total,
    paid,
    balance: grand_total.minus(paid),
    vat_buckets: [...map.values()],
  };
}

/** Convenience: stringify the totals for storage on a document. */
export function billTotalsToStrings(r: BillCalcResult) {
  return {
    subtotal: m2s(r.subtotal),
    vat_total: m2s(r.vat_total),
    round_off: m2s(r.round_off),
    grand_total: m2s(r.grand_total),
    paid: m2s(r.paid),
    balance: m2s(r.balance),
  };
}

// ---------------- Amount in words (AED / fils) ----------------
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below1000(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (rest) {
    if (rest < 20) parts.push(ONES[rest]);
    else parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ''));
  }
  return parts.join(' ');
}

function intToWords(nStr: string): string {
  // nStr is a non-negative integer string (can exceed 2^53 safely in chunks)
  if (/^0+$/.test(nStr)) return 'Zero';
  const scales = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];
  const chunks: number[] = [];
  for (let i = nStr.length; i > 0; i -= 3) chunks.unshift(Number(nStr.slice(Math.max(0, i - 3), i)));
  const words: string[] = [];
  chunks.forEach((c, idx) => {
    if (!c) return;
    const scale = scales[chunks.length - 1 - idx];
    words.push(below1000(c) + (scale ? ` ${scale}` : ''));
  });
  return words.join(' ');
}

/** "UAE Dirhams One Thousand Two Hundred Thirty-Four and Fils Fifty Only" */
export function amountInWords(v: MoneyInput, currency = 'AED'): string {
  const d = r2(v).abs();
  const [int, frac] = d.toFixed(2).split('.');
  const major = currency === 'AED' ? 'UAE Dirhams' : currency;
  const minor = currency === 'AED' ? 'Fils' : 'Cents';
  const f = Number(frac);
  return `${major} ${intToWords(int)}${f ? ` and ${minor} ${below1000(f)}` : ''} Only`;
}
