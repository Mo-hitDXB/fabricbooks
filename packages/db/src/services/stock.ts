import {
  D, Dec, r2, r3, r4, m2s, q2s, fifoIssue, fifoReceive, type FifoLayer, type Item, type StockMovement, type Decimal, toBaseQty, postStockAdjustment,
} from '@fabricbooks/core';
import { put, tx, type AppContext, uuid } from '../context';
import type { StockCount, StockTransfer } from '../schema';
import { postJournal, reverseSourceJournals } from './ledger';

export async function itemMovements(ctx: AppContext, itemId: string): Promise<StockMovement[]> {
  const rows = await ctx.db.stock_movements.where('[company_id+item_id]').equals([ctx.companyId, itemId]).toArray();
  return rows.filter((m) => !m.deleted_at).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
}

export interface StockPosition { qty: Decimal; value: Decimal; byLocation: Map<string, Decimal>; avgCost: Decimal }

export async function stockPosition(ctx: AppContext, itemId: string, asOf?: string): Promise<StockPosition> {
  const moves = (await itemMovements(ctx, itemId)).filter((m) => !asOf || m.date <= asOf);
  let qty = new Dec(0);
  let value = new Dec(0);
  const byLocation = new Map<string, Decimal>();
  for (const m of moves) {
    qty = qty.plus(D(m.qty));
    value = value.plus(D(m.value));
    byLocation.set(m.location_id, (byLocation.get(m.location_id) ?? new Dec(0)).plus(D(m.qty)));
  }
  return { qty, value, byLocation, avgCost: qty.greaterThan(0) ? r4(value.dividedBy(qty)) : new Dec(0) };
}

/** Cost of issuing `qty` now (WAC company-wide, or FIFO if chosen in settings). */
export async function issueCost(ctx: AppContext, item: Item, qty: Decimal): Promise<{ unitCost: Decimal; value: Decimal }> {
  const fallback = D(item.purchase_price);
  if (ctx.settings.item.stockMethod === 'FIFO') {
    let layers: FifoLayer[] = [];
    for (const m of await itemMovements(ctx, item.id)) {
      if (m.source_type === 'transfer') continue; // transfers don't change cost layers
      const q = D(m.qty);
      if (q.greaterThan(0)) layers = fifoReceive(layers, q, m.unit_cost);
      else layers = fifoIssue(layers, q.abs(), fallback).layers;
    }
    const r = fifoIssue(layers, qty, fallback);
    return { unitCost: qty.isZero() ? new Dec(0) : r4(r.cost.dividedBy(qty)), value: r.cost };
  }
  const pos = await stockPosition(ctx, item.id);
  const unit = pos.qty.greaterThan(0) && pos.value.greaterThan(0) ? pos.avgCost : fallback;
  // issuing the whole pool takes the whole value (no residue)
  const value = qty.equals(pos.qty) && pos.qty.greaterThan(0) ? r2(pos.value) : r2(qty.times(unit));
  return { unitCost: unit, value };
}

export async function addMovement(ctx: AppContext, m: Omit<StockMovement, 'id' | 'company_id' | 'created_at' | 'updated_at' | 'version'>) {
  return put(ctx, 'stock_movements', { id: uuid(), ...m } as StockMovement);
}

/** Soft-delete movements of a source (on cancel). */
export async function voidMovements(ctx: AppContext, sourceId: string) {
  const ms = await ctx.db.stock_movements.where('source_id').equals(sourceId).toArray();
  for (const m of ms) if (!m.deleted_at) await put(ctx, 'stock_movements', { ...m, deleted_at: new Date().toISOString() });
}

export async function defaultLocation(ctx: AppContext, kind: 'shop' | 'warehouse' = 'shop'): Promise<string> {
  const locs = (await ctx.db.locations.where('company_id').equals(ctx.companyId).toArray()).filter((l) => !l.deleted_at);
  return (locs.find((l) => l.kind === kind) ?? locs[0])?.id;
}

/** Shop ↔ Warehouse transfer: two movements at current cost; no GL effect (same inventory account). */
export async function saveStockTransfer(ctx: AppContext, t: Omit<StockTransfer, 'id' | 'company_id' | 'created_at' | 'updated_at' | 'version' | 'status'> & { id?: string }) {
  if (t.from_location_id === t.to_location_id) throw new Error('Choose two different locations');
  return tx(ctx, async () => {
    const id = t.id ?? uuid();
    for (const l of t.lines) {
      const item = await ctx.db.items.get(l.item_id);
      if (!item) throw new Error('Item not found');
      const qty = toBaseQty(l.qty, l.unit, item);
      if (qty.lessThanOrEqualTo(0)) throw new Error('Quantity must be more than zero');
      const pos = await stockPosition(ctx, item.id);
      const avail = pos.byLocation.get(t.from_location_id) ?? new Dec(0);
      if (!ctx.settings.transaction.allowNegativeStock && avail.lessThan(qty)) throw new Error(`Only ${avail.toFixed(2)} ${item.unit} of ${item.name} at source location`);
      const unit = pos.avgCost.isZero() ? D(item.purchase_price) : pos.avgCost;
      const value = r2(qty.times(unit));
      await addMovement(ctx, { date: t.date, item_id: item.id, location_id: t.from_location_id, qty: q2s(qty.negated()), unit_cost: unit.toFixed(4), value: m2s(value.negated()), source_type: 'transfer', source_id: id });
      await addMovement(ctx, { date: t.date, item_id: item.id, location_id: t.to_location_id, qty: q2s(qty), unit_cost: unit.toFixed(4), value: m2s(value), source_type: 'transfer', source_id: id });
    }
    const number = t.number ?? (await nextLocalNumber(ctx, 'STR', t.date));
    return put(ctx, 'stock_transfers', { ...t, id, number, status: 'posted' } as StockTransfer, { action: 'create' });
  });
}

/** Physical count → adjustment movements + journal (gain/loss at average cost). */
export async function saveStockCount(ctx: AppContext, c: { date: string; location_id: string; lines: { item_id: string; counted_qty: string; reason?: string }[]; reason?: string }) {
  return tx(ctx, async () => {
    const id = uuid();
    let total = new Dec(0);
    const lines: StockCount['lines'] = [];
    for (const l of c.lines) {
      const item = await ctx.db.items.get(l.item_id);
      if (!item) continue;
      const pos = await stockPosition(ctx, item.id);
      const sys = pos.byLocation.get(c.location_id) ?? new Dec(0);
      const diff = r3(D(l.counted_qty).minus(sys));
      const unit = pos.avgCost.isZero() ? D(item.purchase_price) : pos.avgCost;
      const value = r2(diff.times(unit));
      if (!diff.isZero()) {
        await addMovement(ctx, { date: c.date, item_id: item.id, location_id: c.location_id, qty: q2s(diff), unit_cost: unit.toFixed(4), value: m2s(value), source_type: 'adjustment', source_id: id, reason: l.reason ?? c.reason });
        total = total.plus(value);
      }
      lines.push({ item_id: item.id, system_qty: q2s(sys), counted_qty: q2s(l.counted_qty), diff: q2s(diff), value: m2s(value), reason: l.reason });
    }
    await postJournal(ctx, { date: c.date, source_type: 'stock_count', source_id: id, narration: `Stock adjustment${c.reason ? ' – ' + c.reason : ''}`, lines: postStockAdjustment(total) });
    const number = await nextLocalNumber(ctx, 'ADJ', c.date);
    return put(ctx, 'stock_counts', { id, number, date: c.date, location_id: c.location_id, lines, reason: c.reason, status: 'posted' } as StockCount, { action: 'create' });
  });
}

/** Write-off damaged/short stock: a count with counted = system − qty. */
export async function writeOffStock(ctx: AppContext, w: { date: string; location_id: string; item_id: string; qty: string; reason: string }) {
  const item = await ctx.db.items.get(w.item_id);
  if (!item) throw new Error('Item not found');
  const pos = await stockPosition(ctx, item.id);
  const sys = pos.byLocation.get(w.location_id) ?? new Dec(0);
  return saveStockCount(ctx, { date: w.date, location_id: w.location_id, reason: w.reason, lines: [{ item_id: w.item_id, counted_qty: q2s(sys.minus(D(w.qty))), reason: w.reason }] });
}

export async function cancelStockTransfer(ctx: AppContext, id: string, reason: string) {
  return tx(ctx, async () => {
    const t = await ctx.db.stock_transfers.get(id);
    if (!t) throw new Error('Not found');
    await voidMovements(ctx, id);
    return put(ctx, 'stock_transfers', { ...t, status: 'cancelled', notes: `${t.notes ?? ''} [Cancelled: ${reason}]` }, { action: 'cancel', old: t });
  });
}

export async function cancelStockCount(ctx: AppContext, id: string, reason: string) {
  return tx(ctx, async () => {
    const c = await ctx.db.stock_counts.get(id);
    if (!c) throw new Error('Not found');
    await voidMovements(ctx, id);
    await reverseSourceJournals(ctx, id, c.date, reason);
    return put(ctx, 'stock_counts', { ...c, status: 'cancelled', reason: `${c.reason ?? ''} [Cancelled: ${reason}]` }, { action: 'cancel', old: c });
  });
}

/** Local running numbers for vouchers that don't need FTA-grade numbering (transfers, adjustments). */
export async function nextLocalNumber(ctx: AppContext, prefix: string, date: string): Promise<string> {
  const key = `counter:${ctx.companyId}:${prefix}:${date.slice(0, 4)}:${ctx.deviceLabel}`;
  const cur = ((await ctx.db.meta.get(key))?.value as number) ?? 0;
  await ctx.db.meta.put({ key, value: cur + 1 });
  return `${prefix}-${date.slice(0, 4)}-${ctx.deviceLabel.toUpperCase().slice(0, 3)}${String(cur + 1).padStart(4, '0')}`;
}
