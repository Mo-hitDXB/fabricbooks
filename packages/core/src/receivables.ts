import { D, Dec, r2, sum, type MoneyInput } from './money';
import type { Decimal } from './money';

// ---------------- Payment allocation ----------------
export interface OpenBill { id: string; date: string; due_date?: string | null; balance: MoneyInput; number?: string | null }
export interface Allocation { document_id: string; amount: Decimal }

/**
 * Allocate a payment to open bills, oldest first (by date, then due date, then number).
 * Manual allocations (if given) are applied first and validated; the remainder goes oldest-first.
 * Whatever cannot be allocated is an advance.
 */
export function allocatePayment(
  amount: MoneyInput,
  bills: OpenBill[],
  manual?: { document_id: string; amount: MoneyInput }[],
  autoRemainder = true,
): { allocations: Allocation[]; advance: Decimal } {
  let left = r2(amount);
  const remaining = new Map(bills.map((b) => [b.id, r2(b.balance)]));
  const out = new Map<string, Decimal>();

  for (const m of manual ?? []) {
    const bal = remaining.get(m.document_id);
    if (bal === undefined) throw new Error(`Bill ${m.document_id} is not open`);
    const amt = r2(m.amount);
    if (amt.lessThanOrEqualTo(0)) continue;
    if (amt.greaterThan(bal)) throw new Error('Allocation exceeds bill balance');
    if (amt.greaterThan(left)) throw new Error('Allocations exceed payment amount');
    out.set(m.document_id, (out.get(m.document_id) ?? new Dec(0)).plus(amt));
    remaining.set(m.document_id, bal.minus(amt));
    left = left.minus(amt);
  }

  if (autoRemainder) {
    const sorted = [...bills].sort((a, b) =>
      a.date.localeCompare(b.date) || (a.due_date ?? '').localeCompare(b.due_date ?? '') || (a.number ?? '').localeCompare(b.number ?? ''),
    );
    for (const b of sorted) {
      if (left.lessThanOrEqualTo(0)) break;
      const bal = remaining.get(b.id)!;
      if (bal.lessThanOrEqualTo(0)) continue;
      const take = Dec.min(bal, left);
      out.set(b.id, (out.get(b.id) ?? new Dec(0)).plus(take));
      remaining.set(b.id, bal.minus(take));
      left = left.minus(take);
    }
  }
  return { allocations: [...out.entries()].map(([document_id, amount]) => ({ document_id, amount })), advance: left };
}

// ---------------- Ageing ----------------
export type AgeingBucket = '0-30' | '31-60' | '61-90' | '90+';
export const AGEING_BUCKETS: AgeingBucket[] = ['0-30', '31-60', '61-90', '90+'];

export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.UTC(+fromISO.slice(0, 4), +fromISO.slice(5, 7) - 1, +fromISO.slice(8, 10));
  const b = Date.UTC(+toISO.slice(0, 4), +toISO.slice(5, 7) - 1, +toISO.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Bucket by age of the invoice (days since invoice date), as is usual for small traders. */
export function ageingBucket(days: number): AgeingBucket {
  if (days <= 30) return '0-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

export interface AgeingRow { party_id: string; buckets: Record<AgeingBucket, Decimal>; total: Decimal; overdue: Decimal }

export function ageing(
  bills: { party_id: string; date: string; due_date?: string | null; balance: MoneyInput }[],
  asOf: string,
): AgeingRow[] {
  const rows = new Map<string, AgeingRow>();
  for (const b of bills) {
    const bal = r2(b.balance);
    if (bal.isZero()) continue;
    const row = rows.get(b.party_id) ?? {
      party_id: b.party_id,
      buckets: { '0-30': new Dec(0), '31-60': new Dec(0), '61-90': new Dec(0), '90+': new Dec(0) },
      total: new Dec(0),
      overdue: new Dec(0),
    };
    const bucket = ageingBucket(daysBetween(b.date, asOf));
    row.buckets[bucket] = row.buckets[bucket].plus(bal);
    row.total = row.total.plus(bal);
    if (b.due_date && daysBetween(b.due_date, asOf) > 0) row.overdue = row.overdue.plus(bal);
    rows.set(b.party_id, row);
  }
  return [...rows.values()];
}

/** Would this bill push the customer past their credit limit? */
export function creditLimitCheck(currentBalance: MoneyInput, newBill: MoneyInput, limit: MoneyInput) {
  const lim = D(limit);
  if (lim.lessThanOrEqualTo(0)) return { exceeded: false, after: D(currentBalance).plus(D(newBill)), limit: lim };
  const after = D(currentBalance).plus(D(newBill));
  return { exceeded: after.greaterThan(lim), after, limit: lim, over: after.minus(lim) };
}

export const totalOf = (xs: MoneyInput[]) => sum(xs);
