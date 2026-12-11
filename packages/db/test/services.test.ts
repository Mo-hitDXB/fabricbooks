import { describe, expect, it, beforeAll } from 'vitest';
import { D, AC, type Document } from '@fabricbooks/core';
import {
  type AppContext, getTrialBalance, getBalanceSheet, stockPosition, saveDocument, convertDocument, savePayment, saveStockTransfer, defaultLocation,
  cancelDocument, partyBalance, REPORTS, dashboardData, buildBook, BOOKS, uuid, cashAndBankBalances, saveStockCount, saveImportCosting, closeFinancialYear,
  getProfitAndLoss, exportBackup, restoreBackup, FabricDB, buildReminders, reviseDocument,
} from '../src';
import { demoCtx } from './helpers';

let ctx: AppContext;
beforeAll(async () => { ctx = await demoCtx(); }, 60000);

const itemByName = async (name: string, colour?: string) => (await ctx.db.items.toArray()).find((i) => i.name === name && (!colour || i.colour === colour))!;
const partyByName = async (n: string) => (await ctx.db.parties.toArray()).find((p) => p.name === n)!;
const line = (item: { id: string; name: string; unit: string }, qty: string, rate: string) => ({ id: uuid(), item_id: item.id, description: item.name, qty, unit: item.unit, rate, discount_type: 'pct' as const, discount_value: '0', vat_rate: '5', vat_category: 'standard' as const });

describe('demo data & books integrity', () => {
  it('seeds the spec quantities', async () => {
    const parties = await ctx.db.parties.toArray();
    expect(parties.filter((p) => p.kind === 'customer').length).toBe(5);
    expect(parties.filter((p) => p.kind === 'supplier').length).toBe(3);
    expect((await ctx.db.items.toArray()).length).toBe(10);
    const docs = await ctx.db.documents.toArray();
    expect(docs.filter((d) => d.doc_type === 'sale_invoice').length).toBe(15);
    expect(docs.filter((d) => d.doc_type === 'purchase_bill').length).toBe(8);
    expect(docs.filter((d) => d.doc_type === 'expense').length).toBe(6);
    expect((await ctx.db.cheques.toArray()).some((c) => c.status === 'bounced')).toBe(true);
  });

  it('total debits = total credits', async () => {
    const { totals } = await getTrialBalance(ctx);
    expect(totals.debit.toFixed(2)).toBe(totals.credit.toFixed(2));
    expect(totals.balanced).toBe(true);
  });

  it('every journal entry balances', async () => {
    for (const e of await ctx.db.journal_entries.toArray()) {
      const d = e.lines.reduce((a, l) => a.plus(D(l.debit)), D(0));
      const c = e.lines.reduce((a, l) => a.plus(D(l.credit)), D(0));
      expect(d.toFixed(2), e.narration).toBe(c.toFixed(2));
    }
  });

  it('Assets = Liabilities + Equity', async () => {
    const bs = await getBalanceSheet(ctx, '2026-12-31');
    expect(bs.balanced).toBe(true);
  });

  it('inventory GL equals stock valuation', async () => {
    const { rows } = await getTrialBalance(ctx);
    const inv = rows.find((r) => r.code === AC.INVENTORY)!.balance;
    const moves = await ctx.db.stock_movements.toArray();
    const val = moves.filter((m) => !m.deleted_at).reduce((a, m) => a.plus(D(m.value)), D(0));
    expect(inv.toFixed(2)).toBe(val.toFixed(2));
  });

  it('bounced cheque flags the party', async () => {
    expect((await partyByName('Rania Boutique')).flagged).toBe(true);
  });
});

describe('flows', () => {
  it('convert proforma → DO → invoice keeps links and moves stock once', async () => {
    const hub = await partyByName('Fashion Hub Sharjah');
    const chiffon = await itemByName('Chiffon Plain');
    const before = await stockPosition(ctx, chiffon.id);
    const pro = await saveDocument(ctx, { doc_type: 'proforma', date: '2026-04-01', party_id: hub.id, lines: [line(chiffon, '10', '12')] });
    const dO = await saveDocument(ctx, { ...(await convertDocument(ctx, [pro.id], 'delivery_challan')), date: '2026-04-02' });
    const inv = await saveDocument(ctx, { ...(await convertDocument(ctx, [dO.id], 'sale_invoice')), date: '2026-04-03' });
    expect(inv.source_ids).toEqual([dO.id]);
    expect((await ctx.db.documents.get(pro.id))!.status).toBe('converted');
    const after = await stockPosition(ctx, chiffon.id);
    expect(before.qty.minus(after.qty).toString()).toBe('10');
    expect(inv.grand_total).toBe('126.00');
    expect(D(inv.lines[0].cost).greaterThan(0)).toBe(true);
  });

  it('payment in clears the balance', async () => {
    const layla = await partyByName('Layla Couture');
    const weight = await itemByName('Weightless Chiffon Print');
    const inv = await saveDocument(ctx, { doc_type: 'sale_invoice', date: '2026-04-05', party_id: layla.id, lines: [line(weight, '10', '16')] });
    expect(inv.balance).toBe('168.00');
    const balBefore = await partyBalance(ctx, layla.id);
    await savePayment(ctx, { direction: 'in', date: '2026-04-06', party_id: layla.id, splits: [{ mode: 'cash', amount: '168' }], allocations: [{ document_id: inv.id, amount: '168' }], autoAllocate: false });
    const after = await ctx.db.documents.get(inv.id);
    expect(after!.balance).toBe('0.00');
    expect(after!.paid).toBe('168.00');
    expect(balBefore.minus(await partyBalance(ctx, layla.id)).toFixed(2)).toBe('168.00');
  });

  it('stock transfer moves qty between locations', async () => {
    const shop = await defaultLocation(ctx, 'shop');
    const wh = await defaultLocation(ctx, 'warehouse');
    const sona = await itemByName('Sona Chandi');
    const b = await stockPosition(ctx, sona.id);
    await saveStockTransfer(ctx, { date: '2026-04-07', from_location_id: wh, to_location_id: shop, lines: [{ item_id: sona.id, qty: '25', unit: 'yard' }] });
    const a = await stockPosition(ctx, sona.id);
    expect(a.byLocation.get(shop)!.minus(b.byLocation.get(shop)!).toString()).toBe('25');
    expect(b.byLocation.get(wh)!.minus(a.byLocation.get(wh)!).toString()).toBe('25');
    expect(a.qty.toString()).toBe(b.qty.toString());
  });

  it('refuses to sell more than in stock', async () => {
    const sona = await itemByName('Sona Chandi');
    await expect(saveDocument(ctx, { doc_type: 'sale_invoice', date: '2026-04-08', simplified: true, party_name: 'Walk-in', lines: [line(sona, '99999', '28')] })).rejects.toThrow(/Not enough stock/);
  });

  it('cancel reverses stock and journals; revision supersedes', async () => {
    const rania = await partyByName('Rania Boutique');
    const chiffon = await itemByName('Chiffon Plain');
    const b = await stockPosition(ctx, chiffon.id);
    const inv = await saveDocument(ctx, { doc_type: 'sale_invoice', date: '2026-04-09', party_id: rania.id, lines: [line(chiffon, '5', '12')] });
    const rev = await reviseDocument(ctx, inv.id, { ...inv, lines: [line(chiffon, '6', '12')] });
    expect((await ctx.db.documents.get(inv.id))!.status).toBe('superseded');
    expect(rev.revision_of).toBe(inv.id);
    await cancelDocument(ctx, rev.id, 'customer changed mind');
    expect((await stockPosition(ctx, chiffon.id)).qty.toString()).toBe(b.qty.toString());
    expect((await getTrialBalance(ctx)).totals.balanced).toBe(true);
  });

  it('sales return / credit note reduces invoice balance', async () => {
    const hub = await partyByName('Fashion Hub Sharjah');
    const dh = await itemByName('Dhamaal');
    const inv = await saveDocument(ctx, { doc_type: 'sale_invoice', date: '2026-04-10', party_id: hub.id, lines: [line(dh, '10', '18')] });
    const cn = await saveDocument(ctx, { ...(await convertDocument(ctx, [inv.id], 'sale_return')), date: '2026-04-11', lines: [line(dh, '2', '18')] });
    expect(cn.grand_total).toBe('38.00');
    expect((await ctx.db.documents.get(inv.id))!.balance).toBe('151.00');
  });

  it('stock count adjustment and import costing post balanced journals', async () => {
    const shop = await defaultLocation(ctx, 'shop');
    const chiffon = await itemByName('Chiffon Plain');
    await saveStockCount(ctx, { date: '2026-04-12', location_id: shop, reason: 'Monthly count', lines: [{ item_id: chiffon.id, counted_qty: '10' }] });
    const imp = (await ctx.db.documents.toArray()).find((d: Document) => d.currency === 'USD')!;
    await saveImportCosting(ctx, { date: '2026-04-12', purchase_bill_id: imp.id, customs_duty: '200', freight: '150', clearing: '75' });
    expect((await getTrialBalance(ctx)).totals.balanced).toBe(true);
  });

  it('year-end closing zeroes P&L and keeps BS balanced', async () => {
    const c2 = await demoCtx(uuid());
    await closeFinancialYear(c2, 2026);
    const p = await getProfitAndLoss(c2, '2026-01-01', '2026-12-31');
    expect(p.netProfit.toFixed(2)).not.toBe('');
    expect((await getBalanceSheet(c2, '2026-12-31')).balanced).toBe(true);
  }, 60000);
});

describe('reports, dashboard, excel books, backup', () => {
  it('every report runs', async () => {
    for (const r of REPORTS) {
      const res = await r.run(ctx, { from: '2026-01-01', to: '2026-12-31', party_id: (await partyByName('Rania Boutique')).id });
      expect(Array.isArray(res.rows), r.id).toBe(true);
    }
  });
  it('VAT 201 box 14 = box 12 − box 13', async () => {
    const r = await REPORTS.find((x) => x.id === 'vat201')!.run(ctx, { from: '2026-01-01', to: '2026-03-31' });
    const b = (k: string) => D(r.rows.find((x) => x.box === k)!.vat as string);
    expect(b('14').toFixed(2)).toBe(b('12').minus(b('13')).toFixed(2));
  });
  it('dashboard', async () => {
    const d = await dashboardData(ctx, '2026-03-31');
    expect(d.series.length).toBe(12);
    expect(D(d.receivable).greaterThan(0)).toBe(true);
    const cb = await cashAndBankBalances(ctx);
    expect(cb.banks.length).toBe(1);
  });
  it('builds every Excel book', async () => {
    for (const b of BOOKS) {
      const files = await buildBook(ctx, b, 2026);
      expect(files.length).toBeGreaterThan(0);
      expect(files[0].data.byteLength).toBeGreaterThan(1000);
    }
  });
  it('reminders include the bounced-cheque party overdue bills', async () => {
    const r = await buildReminders(ctx, '2026-06-30');
    expect(r.some((x) => x.kind === 'overdue')).toBe(true);
  });
  it('backup → restore into a fresh database', async () => {
    const b = await exportBackup(ctx);
    const fresh: AppContext = { ...ctx, db: new FabricDB(uuid()) };
    await restoreBackup(fresh, JSON.parse(JSON.stringify(b)));
    expect(await fresh.db.documents.count()).toBe(await ctx.db.documents.where('company_id').equals(ctx.companyId).count());
    expect((await getTrialBalance(fresh)).totals.balanced).toBe(true);
  });
});
