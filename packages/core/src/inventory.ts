import { D, Dec, r2, r3, r4, sum, type MoneyInput } from './money';
import type { Decimal } from './money';

// ---------------- Unit conversion ----------------
/** Convert a qty entered in `unit` into the item's base unit. factor: 1 alt = factor base. */
export function toBaseQty(qty: MoneyInput, unit: string, item: { unit: string; alt_unit?: string; alt_factor?: MoneyInput }): Decimal {
  if (unit === item.unit || !item.alt_unit || unit !== item.alt_unit) return D(qty);
  return r3(D(qty).times(D(item.alt_factor || 1)));
}

export const YARD_PER_METER = new Dec('1.0936132983');
export const METER_PER_YARD = new Dec('0.9144');
export function convertLength(qty: MoneyInput, from: 'yard' | 'meter', to: 'yard' | 'meter'): Decimal {
  if (from === to) return D(qty);
  return from === 'meter' ? r3(D(qty).dividedBy(METER_PER_YARD)) : r3(D(qty).times(METER_PER_YARD));
}

// ---------------- Weighted average cost ----------------
export interface WacState { qty: Decimal; value: Decimal }

export const wacUnitCost = (s: WacState): Decimal => (s.qty.lessThanOrEqualTo(0) ? new Dec(0) : r4(s.value.dividedBy(s.qty)));

/** Receive stock into a weighted-average pool. */
export function wacReceive(s: WacState, qty: MoneyInput, unitCost: MoneyInput): WacState {
  const q = D(qty);
  const v = r2(q.times(D(unitCost)));
  // If stock was negative, reset value basis on the incoming cost.
  if (s.qty.lessThanOrEqualTo(0)) {
    const newQty = s.qty.plus(q);
    return { qty: newQty, value: r2(newQty.times(D(unitCost))) };
  }
  return { qty: s.qty.plus(q), value: s.value.plus(v) };
}

/** Issue stock at current weighted average. Returns the COGS value issued. */
export function wacIssue(s: WacState, qty: MoneyInput, fallbackCost: MoneyInput = 0): { state: WacState; cost: Decimal; unitCost: Decimal } {
  const q = D(qty);
  let unit = wacUnitCost(s);
  if (unit.isZero()) unit = D(fallbackCost);
  // Issuing everything → take the whole remaining value (no rounding residue).
  const cost = q.equals(s.qty) ? s.value : r2(q.times(unit));
  return { state: { qty: s.qty.minus(q), value: s.value.minus(cost) }, cost, unitCost: unit };
}

/** Replay a list of signed movements (in chronological order) through WAC. */
export function replayWac(moves: { qty: MoneyInput; unit_cost?: MoneyInput }[]): { state: WacState; issueCosts: Decimal[] } {
  let s: WacState = { qty: new Dec(0), value: new Dec(0) };
  const issueCosts: Decimal[] = [];
  for (const m of moves) {
    const q = D(m.qty);
    if (q.greaterThanOrEqualTo(0)) s = wacReceive(s, q, m.unit_cost);
    else {
      const r = wacIssue(s, q.abs(), m.unit_cost);
      s = r.state;
      issueCosts.push(r.cost);
    }
  }
  return { state: s, issueCosts };
}

// ---------------- FIFO ----------------
export interface FifoLayer { qty: Decimal; unitCost: Decimal }

export function fifoReceive(layers: FifoLayer[], qty: MoneyInput, unitCost: MoneyInput): FifoLayer[] {
  return [...layers, { qty: D(qty), unitCost: D(unitCost) }];
}

export function fifoIssue(layers: FifoLayer[], qty: MoneyInput, fallbackCost: MoneyInput = 0): { layers: FifoLayer[]; cost: Decimal } {
  let need = D(qty);
  let cost = new Dec(0);
  const out: FifoLayer[] = [];
  for (const l of layers) {
    if (need.lessThanOrEqualTo(0)) { out.push(l); continue; }
    const take = Dec.min(l.qty, need);
    cost = cost.plus(take.times(l.unitCost));
    need = need.minus(take);
    const left = l.qty.minus(take);
    if (left.greaterThan(0)) out.push({ qty: left, unitCost: l.unitCost });
  }
  if (need.greaterThan(0)) cost = cost.plus(need.times(D(fallbackCost))); // negative stock
  return { layers: out, cost: r2(cost) };
}

export const fifoValue = (layers: FifoLayer[]) => r2(sum(layers.map((l) => l.qty.times(l.unitCost))));

// ---------------- Landed cost (import costing) ----------------
export interface LandedLineInput { item_id: string; qty: MoneyInput; foreign_amount: MoneyInput }
export interface LandedCostInput {
  lines: LandedLineInput[];
  fx_rate: MoneyInput; // 1 foreign = fx_rate AED
  customs_duty: MoneyInput; // AED
  freight: MoneyInput; // AED
  clearing: MoneyInput; // AED
  other?: MoneyInput; // AED (insurance, handling…)
  basis?: 'value' | 'qty';
}
export interface LandedLineResult {
  item_id: string;
  qty: Decimal;
  aed_value: Decimal;
  allocated: Decimal;
  landed_total: Decimal;
  unit_cost: Decimal; // 4 dp
}
export interface LandedCostResult { lines: LandedLineResult[]; goods_aed: Decimal; extra_costs: Decimal; total: Decimal }

/** Spread duty + freight + clearing over the goods (by value by default) → landed cost per unit. */
export function landedCost(input: LandedCostInput): LandedCostResult {
  const fx = D(input.fx_rate);
  const aed = input.lines.map((l) => r2(D(l.foreign_amount).times(fx)));
  const goods = sum(aed);
  const extra = r2(sum([input.customs_duty, input.freight, input.clearing, input.other]));
  const basis = input.basis ?? 'value';
  const weights = input.lines.map((l, i) => (basis === 'qty' ? D(l.qty) : aed[i]));
  const wTotal = sum(weights);
  let allocated = new Dec(0);
  const lines = input.lines.map((l, i) => {
    let share = new Dec(0);
    if (!wTotal.isZero()) {
      share = i === input.lines.length - 1 ? extra.minus(allocated) : r2(extra.times(weights[i]).dividedBy(wTotal));
    }
    allocated = allocated.plus(share);
    const landed_total = aed[i].plus(share);
    const qty = D(l.qty);
    return {
      item_id: l.item_id,
      qty,
      aed_value: aed[i],
      allocated: share,
      landed_total,
      unit_cost: qty.isZero() ? new Dec(0) : r4(landed_total.dividedBy(qty)),
    };
  });
  return { lines, goods_aed: goods, extra_costs: extra, total: goods.plus(extra) };
}
