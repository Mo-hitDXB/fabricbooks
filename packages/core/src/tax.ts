import { calcBill } from './calc';
import { D, Dec, r2, sum, type MoneyInput } from './money';
import type { Decimal } from './money';
import type { Document, Emirate } from './types';
import { EMIRATES } from './types';

// ---------------- VAT 201 ----------------
export interface Vat201Box { amount: Decimal; vat: Decimal; adjustment: Decimal; docs: string[] }
const box = (): Vat201Box => ({ amount: new Dec(0), vat: new Dec(0), adjustment: new Dec(0), docs: [] });

export interface Vat201 {
  period: { from: string; to: string };
  box1: Record<Emirate, Vat201Box>; // standard-rated supplies by emirate
  box2: Vat201Box; // tourist refunds
  box3: Vat201Box; // supplies subject to reverse charge
  box4: Vat201Box; // zero-rated supplies
  box5: Vat201Box; // exempt supplies
  box6: Vat201Box; // goods imported into UAE
  box7: Vat201Box; // adjustments to imports
  box8: { amount: Decimal; vat: Decimal };
  box9: Vat201Box; // standard-rated expenses
  box10: Vat201Box; // supplies subject to reverse charge (input side)
  box11: { amount: Decimal; vat: Decimal };
  box12: Decimal; // total due tax
  box13: Decimal; // total recoverable tax
  box14: Decimal; // payable (+) / refundable (−)
}

export interface Vat201Options {
  from: string;
  to: string;
  companyEmirate: Emirate;
  /** Share of expense VAT that is recoverable (e.g. entertainment 50% blocked). Map expense_category_id → pct */
  recoverablePct?: Record<string, number>;
  standardRate?: MoneyInput;
}

/**
 * Build the FTA VAT 201 return from posted documents.
 * Sales returns (credit notes) are reported as negative values in the same boxes.
 */
export function buildVat201(docs: Document[], opts: Vat201Options): Vat201 {
  const v: Vat201 = {
    period: { from: opts.from, to: opts.to },
    box1: Object.fromEntries((Object.keys(EMIRATES) as Emirate[]).map((e) => [e, box()])) as Record<Emirate, Vat201Box>,
    box2: box(), box3: box(), box4: box(), box5: box(), box6: box(), box7: box(),
    box8: { amount: new Dec(0), vat: new Dec(0) },
    box9: box(), box10: box(),
    box11: { amount: new Dec(0), vat: new Dec(0) },
    box12: new Dec(0), box13: new Dec(0), box14: new Dec(0),
  };
  const stdRate = D(opts.standardRate ?? 5);
  const addTo = (b: Vat201Box, amount: Decimal, vat: Decimal, id: string) => {
    b.amount = b.amount.plus(amount); b.vat = b.vat.plus(vat);
    if (!b.docs.includes(id)) b.docs.push(id);
  };

  for (const d of docs) {
    if (d.deleted_at || d.status === 'cancelled' || d.status === 'superseded' || d.status === 'draft') continue;
    if (d.date < opts.from || d.date > opts.to) continue;
    const isSale = d.doc_type === 'sale_invoice' || d.doc_type === 'sale_return';
    const isPurch = d.doc_type === 'purchase_bill' || d.doc_type === 'purchase_return' || d.doc_type === 'expense';
    if (!isSale && !isPurch) continue;
    const sign = d.doc_type === 'sale_return' || d.doc_type === 'purchase_return' ? -1 : 1;
    const calc = calcBill({ lines: d.lines, charges: d.charges, tax_inclusive: d.tax_inclusive, bill_discount_type: d.bill_discount_type, bill_discount_value: d.bill_discount_value });
    const fx = D(d.fx_rate || 1);

    for (const bk of calc.vat_buckets) {
      const amt = r2(bk.taxable.times(fx)).times(sign);
      const vat = r2(bk.vat.times(fx)).times(sign);
      if (isSale) {
        if (bk.category === 'standard') {
          const em = (d.place_of_supply && d.place_of_supply !== 'OUTSIDE_UAE' ? d.place_of_supply : opts.companyEmirate) as Emirate;
          addTo(v.box1[em], amt, vat, d.id);
        } else if (bk.category === 'zero') addTo(v.box4, amt, vat, d.id);
        else if (bk.category === 'exempt') addTo(v.box5, amt, vat, d.id);
        else if (bk.category === 'reverse_charge') addTo(v.box4, amt, new Dec(0), d.id); // B2B export of services etc.
      } else {
        if (d.reverse_charge) {
          // Imports of goods through customs → box 6 (output) and box 10 is for imported services.
          const rc = r2(amt.times(stdRate).dividedBy(100));
          addTo(v.box6, amt, rc, d.id);
          addTo(v.box10, amt, rc, d.id); // recoverable as input
        } else if (bk.category === 'standard') {
          const pct = d.expense_category_id ? opts.recoverablePct?.[d.expense_category_id] ?? 100 : 100;
          const recoverable = r2(vat.times(pct).dividedBy(100));
          addTo(v.box9, amt, recoverable, d.id);
          v.box9.adjustment = v.box9.adjustment.plus(vat.minus(recoverable));
        }
      }
    }
  }

  const b1 = Object.values(v.box1);
  v.box8.amount = sum([...b1.map((b) => b.amount), v.box2.amount, v.box3.amount, v.box4.amount, v.box5.amount, v.box6.amount, v.box7.amount]);
  v.box8.vat = sum([...b1.map((b) => b.vat), v.box2.vat, v.box3.vat, v.box6.vat, v.box7.vat]);
  v.box11.amount = v.box9.amount.plus(v.box10.amount);
  v.box11.vat = v.box9.vat.plus(v.box10.vat);
  v.box12 = v.box8.vat;
  v.box13 = v.box11.vat;
  v.box14 = v.box12.minus(v.box13);
  return v;
}

// ---------------- Corporate Tax ----------------
export interface CtBand { upTo: string | null; ratePct: string } // upTo = cumulative upper bound in AED; null = no upper bound
export const DEFAULT_CT_BANDS: CtBand[] = [{ upTo: '375000', ratePct: '0' }, { upTo: null, ratePct: '9' }];

export interface CtInput {
  accountingProfit: MoneyInput;
  addBacks: { label: string; amount: MoneyInput }[]; // non-deductible expenses (e.g. 50% entertainment, fines, donations)
  deductions?: { label: string; amount: MoneyInput }[]; // exempt income, etc.
  lossesBroughtForward?: MoneyInput;
  revenue?: MoneyInput;
  bands?: CtBand[];
  smallBusinessRelief?: { elected: boolean; revenueThreshold?: MoneyInput };
}

export interface CtResult {
  accountingProfit: Decimal; totalAddBacks: Decimal; totalDeductions: Decimal;
  taxableBeforeLosses: Decimal; lossesUsed: Decimal; taxableIncome: Decimal;
  bandBreakdown: { from: Decimal; to: Decimal | null; ratePct: Decimal; taxableInBand: Decimal; tax: Decimal }[];
  tax: Decimal; effectiveRatePct: Decimal; sbrApplied: boolean;
}

/** UAE Corporate Tax computation with configurable bands. Losses offset max 75% of taxable income. */
export function computeCorporateTax(input: CtInput): CtResult {
  const profit = r2(input.accountingProfit);
  const addBacks = r2(sum(input.addBacks.map((a) => a.amount)));
  const deductions = r2(sum((input.deductions ?? []).map((a) => a.amount)));
  const before = profit.plus(addBacks).minus(deductions);
  const lossCap = before.greaterThan(0) ? r2(before.times('0.75')) : new Dec(0);
  const lossesUsed = Dec.min(D(input.lossesBroughtForward), lossCap);
  const taxable = Dec.max(before.minus(lossesUsed), 0);

  const sbrThreshold = D(input.smallBusinessRelief?.revenueThreshold ?? 3000000);
  const sbrApplied = !!input.smallBusinessRelief?.elected && D(input.revenue).lessThanOrEqualTo(sbrThreshold);

  const bands = input.bands ?? DEFAULT_CT_BANDS;
  let lower = new Dec(0);
  let tax = new Dec(0);
  const breakdown: CtResult['bandBreakdown'] = [];
  for (const b of bands) {
    const upper = b.upTo === null ? null : D(b.upTo);
    const top = upper === null ? taxable : Dec.min(taxable, upper);
    const inBand = Dec.max(top.minus(lower), 0);
    const bandTax = sbrApplied ? new Dec(0) : r2(inBand.times(D(b.ratePct)).dividedBy(100));
    breakdown.push({ from: lower, to: upper, ratePct: D(b.ratePct), taxableInBand: inBand, tax: bandTax });
    tax = tax.plus(bandTax);
    if (upper === null) break;
    lower = upper;
  }
  return {
    accountingProfit: profit, totalAddBacks: addBacks, totalDeductions: deductions,
    taxableBeforeLosses: before, lossesUsed, taxableIncome: taxable, bandBreakdown: breakdown, tax,
    effectiveRatePct: taxable.isZero() ? new Dec(0) : r2(tax.dividedBy(taxable).times(100)), sbrApplied,
  };
}
