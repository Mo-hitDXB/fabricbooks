import { AC, D, m2s, landedCost, postLandedCharges, type Document } from '@fabricbooks/core';
import { put, tx, uuid, type AppContext } from '../context';
import type { ImportCosting } from '../schema';
import { postJournal, reverseSourceJournals } from './ledger';
import { addMovement, voidMovements } from './stock';
import { nextLocalNumber } from './stock';

/**
 * Import costing for a foreign-currency purchase bill: duty + freight + clearing (+ other) are
 * spread over the goods; the extra cost is added to stock value (zero-qty value movements) and
 * capitalised in Inventory, so the weighted average cost becomes the landed cost.
 */
export async function saveImportCosting(
  ctx: AppContext,
  ic: { date: string; purchase_bill_id: string; customs_duty: string; freight: string; clearing: string; other?: string; basis?: 'value' | 'qty'; credit_account?: string; credit_party_id?: string | null; notes?: string },
) {
  return tx(ctx, async () => {
    const bill = (await ctx.db.documents.get(ic.purchase_bill_id)) as Document | undefined;
    if (!bill || bill.doc_type !== 'purchase_bill' || bill.status !== 'posted') throw new Error('Choose a posted purchase bill');
    const stockLines = bill.lines.filter((l) => l.item_id);
    const res = landedCost({
      lines: stockLines.map((l) => ({ item_id: l.item_id!, qty: l.qty, foreign_amount: l.taxable ?? '0' })),
      fx_rate: bill.fx_rate, customs_duty: ic.customs_duty, freight: ic.freight, clearing: ic.clearing, other: ic.other ?? '0', basis: ic.basis,
    });
    const id = uuid();
    for (let i = 0; i < res.lines.length; i++) {
      const r = res.lines[i];
      if (r.allocated.isZero()) continue;
      await addMovement(ctx, { date: ic.date, item_id: r.item_id, location_id: stockLines[i].location_id ?? bill.location_id!, qty: '0.000', unit_cost: '0', value: m2s(r.allocated), source_type: 'landed_cost', source_id: id, reason: 'Duty / freight / clearing' });
    }
    const credit = ic.credit_account ?? (ic.credit_party_id ? AC.CREDITORS : AC.CASH);
    await postJournal(ctx, { date: ic.date, source_type: 'import_costing', source_id: id, narration: `Import costing for ${bill.number ?? bill.temp_number}`, lines: postLandedCharges([{ amount: res.extra_costs, credit_account: credit, party_id: ic.credit_party_id }]) });
    const rec: ImportCosting = {
      id, company_id: ctx.companyId, created_at: '', updated_at: '', version: 0, number: await nextLocalNumber(ctx, 'IMP', ic.date), date: ic.date,
      purchase_bill_id: bill.id, currency: bill.currency, fx_rate: bill.fx_rate, customs_duty: m2s(ic.customs_duty), freight: m2s(ic.freight), clearing: m2s(ic.clearing), other: m2s(ic.other ?? 0),
      basis: ic.basis ?? 'value', lines: res.lines.map((r) => ({ item_id: r.item_id, qty: r.qty.toString(), foreign_amount: '0', unit_cost: r.unit_cost.toFixed(4) })),
      result: { goods_aed: m2s(res.goods_aed), extra_costs: m2s(res.extra_costs), total: m2s(res.total), lines: res.lines.map((r) => ({ item_id: r.item_id, qty: r.qty.toString(), aed_value: m2s(r.aed_value), allocated: m2s(r.allocated), landed_total: m2s(r.landed_total), unit_cost: r.unit_cost.toFixed(4) })) },
      notes: ic.notes, status: 'posted', charges_credit_account: credit, charges_party_id: ic.credit_party_id ?? null,
    };
    await put(ctx, 'import_costings', rec, { action: 'create' });
    await put(ctx, 'documents', { ...bill, import_costing_id: id });
    // update item purchase price to landed unit cost
    for (const r of res.lines) {
      const item = await ctx.db.items.get(r.item_id);
      if (item) await put(ctx, 'items', { ...item, purchase_price: r.unit_cost.toFixed(4) });
    }
    return rec;
  });
}

export async function cancelImportCosting(ctx: AppContext, id: string, reason: string) {
  return tx(ctx, async () => {
    const ic = await ctx.db.import_costings.get(id);
    if (!ic) throw new Error('Not found');
    await voidMovements(ctx, id);
    await reverseSourceJournals(ctx, id, new Date().toISOString().slice(0, 10), reason);
    return put(ctx, 'import_costings', { ...ic, status: 'cancelled', notes: `${ic.notes ?? ''} [Cancelled: ${reason}]` });
  });
}

/** Preview without saving. */
export function previewLandedCost(bill: Document, c: { customs_duty: string; freight: string; clearing: string; other?: string; basis?: 'value' | 'qty' }) {
  const lines = bill.lines.filter((l) => l.item_id);
  return landedCost({ lines: lines.map((l) => ({ item_id: l.item_id!, qty: l.qty, foreign_amount: l.taxable ?? D(l.qty).times(D(l.rate)).toString() })), fx_rate: bill.fx_rate, customs_duty: c.customs_duty || 0, freight: c.freight || 0, clearing: c.clearing || 0, other: c.other ?? 0, basis: c.basis });
}
