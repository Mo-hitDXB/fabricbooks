/**
 * Every report in spec §4.10. Each report returns columns + rows (strings for money) so that one
 * generic screen can show it, print it to PDF and export it to Excel.
 */
import {
  AC, D, Dec, r2, m2s, q2s, sum, ageing, AGEING_BUCKETS, daysBetween, buildVat201, computeCorporateTax, EMIRATES, canSeeCosts,
  type Document, type Item, type Party, type Payment, type StockMovement, type DocType, type Decimal, type Emirate, type JournalEntry,
} from '@fabricbooks/core';
import type { AppContext } from '../context';
import { live } from '../context';
import type { ExpenseCategory, Location, BankAccount } from '../schema';
import { getBalanceSheet, getLedger, getProfitAndLoss, getTrialBalance, journals } from './accounting';
import { displayNumber } from './numbering';

export type ColType = 'text' | 'date' | 'money' | 'qty' | 'pct' | 'int';
export interface ReportColumn { key: string; header: string; type: ColType; total?: boolean }
export interface ReportResult { columns: ReportColumn[]; rows: Record<string, string | number | null>[]; note?: string; drill?: Record<number, { kind: 'document' | 'payment'; id: string }> }
export interface ReportFilter { from: string; to: string; party_id?: string; item_id?: string; category_id?: string; location_id?: string; user_id?: string; account_code?: string; group?: string; days?: number }
export interface ReportDef { id: string; title: string; group: string; filters: (keyof ReportFilter)[]; costs?: boolean; run: (ctx: AppContext, f: ReportFilter) => Promise<ReportResult> }

// ---------- loaders ----------
interface Data { docs: Document[]; items: Map<string, Item>; parties: Map<string, Party>; locations: Map<string, Location>; payments: Payment[]; moves: StockMovement[]; cats: Map<string, string>; expCats: Map<string, ExpenseCategory> }
async function load(ctx: AppContext): Promise<Data> {
  const db = ctx.db;
  const [docs, items, parties, locations, payments, moves, cats, expCats] = await Promise.all([
    live<Document>(db, 'documents', ctx.companyId), live<Item>(db, 'items', ctx.companyId), live<Party>(db, 'parties', ctx.companyId),
    live<Location>(db, 'locations', ctx.companyId), live<Payment>(db, 'payments', ctx.companyId), live<StockMovement>(db, 'stock_movements', ctx.companyId),
    live<{ id: string; name: string; company_id: string }>(db, 'item_categories', ctx.companyId), live<ExpenseCategory>(db, 'expense_categories', ctx.companyId),
  ]);
  return {
    docs: docs.filter((d) => d.status === 'posted' || d.status === 'open' || d.status === 'converted'),
    items: new Map(items.map((i) => [i.id, i])), parties: new Map(parties.map((p) => [p.id, p])), locations: new Map(locations.map((l) => [l.id, l])),
    payments: payments.filter((p) => p.status === 'posted'), moves, cats: new Map(cats.map((c) => [c.id, c.name])), expCats: new Map(expCats.map((c) => [c.id, c])),
  };
}
const inRange = (d: string, f: ReportFilter) => d >= f.from && d <= f.to;
const aed = (doc: Document, v: string | undefined) => r2(D(v).times(D(doc.fx_rate || 1)));
const partyName = (data: Data, d: { party_id?: string | null; party_name?: string }) => (d.party_id ? data.parties.get(d.party_id)?.name : d.party_name) ?? 'Cash Customer';
const posted = (data: Data, types: DocType[], f: ReportFilter) =>
  data.docs.filter((d) => d.status === 'posted' && types.includes(d.doc_type) && inRange(d.date, f) && (!f.party_id || d.party_id === f.party_id) && (!f.user_id || d.created_by === f.user_id) && (!f.location_id || d.location_id === f.location_id));
const signOf = (d: Document) => (d.doc_type === 'sale_return' || d.doc_type === 'purchase_return' ? -1 : 1);

function docList(data: Data, docs: Document[], partyHeader: string): ReportResult {
  const drill: ReportResult['drill'] = {};
  const rows = docs.sort((a, b) => a.date.localeCompare(b.date)).map((d, i) => {
    drill[i] = { kind: 'document', id: d.id };
    const s = signOf(d);
    return {
      date: d.date, number: displayNumber(d), type: d.doc_type.replace('_', ' '), party: partyName(data, d),
      amount: m2s(aed(d, d.subtotal).times(s)), vat: m2s(aed(d, d.vat_total).times(s)), total: m2s(aed(d, d.grand_total).times(s)),
      paid: m2s(aed(d, d.paid).times(s)), balance: m2s(aed(d, d.balance).times(s)), location: d.location_id ? data.locations.get(d.location_id)?.name ?? '' : '',
    };
  });
  return {
    columns: [
      { key: 'date', header: 'Date', type: 'date' }, { key: 'number', header: 'Number', type: 'text' }, { key: 'type', header: 'Type', type: 'text' },
      { key: 'party', header: partyHeader, type: 'text' }, { key: 'amount', header: 'Amount (excl. VAT)', type: 'money', total: true },
      { key: 'vat', header: 'VAT', type: 'money', total: true }, { key: 'total', header: 'Total', type: 'money', total: true },
      { key: 'paid', header: 'Paid / Received', type: 'money', total: true }, { key: 'balance', header: 'Balance', type: 'money', total: true },
      { key: 'location', header: 'Location', type: 'text' },
    ], rows, drill,
  };
}

/** Group sale/purchase lines by a key → qty, amount, VAT (+ cost/profit when allowed). */
function lineGroup(ctx: AppContext, data: Data, types: DocType[], f: ReportFilter, keyFn: (d: Document, l: Document['lines'][number]) => string, header: string, withProfit: boolean): ReportResult {
  const map = new Map<string, { qty: Decimal; amount: Decimal; vat: Decimal; cost: Decimal }>();
  for (const d of posted(data, types, f)) {
    const s = signOf(d);
    for (const l of d.lines) {
      if (f.item_id && l.item_id !== f.item_id) continue;
      const it = l.item_id ? data.items.get(l.item_id) : undefined;
      if (f.category_id && it?.category_id !== f.category_id) continue;
      const k = keyFn(d, l) || '—';
      const cur = map.get(k) ?? { qty: new Dec(0), amount: new Dec(0), vat: new Dec(0), cost: new Dec(0) };
      cur.qty = cur.qty.plus(D(l.qty).times(s));
      cur.amount = cur.amount.plus(aed(d, l.taxable).times(s));
      cur.vat = cur.vat.plus(aed(d, l.vat).times(s));
      cur.cost = cur.cost.plus(D(l.cost).times(s));
      map.set(k, cur);
    }
  }
  const profit = withProfit && canSeeCosts(ctx.role, ctx.settings.staffAccess);
  const rows = [...map.entries()].sort((a, b) => b[1].amount.comparedTo(a[1].amount)).map(([k, v]) => ({
    key: k, qty: q2s(v.qty), amount: m2s(v.amount), vat: m2s(v.vat), total: m2s(v.amount.plus(v.vat)),
    ...(profit ? { cost: m2s(v.cost), profit: m2s(v.amount.minus(v.cost)), margin: v.amount.isZero() ? '0' : r2(v.amount.minus(v.cost).dividedBy(v.amount).times(100)).toString() } : {}),
  }));
  const columns: ReportColumn[] = [
    { key: 'key', header, type: 'text' }, { key: 'qty', header: 'Qty', type: 'qty', total: true }, { key: 'amount', header: 'Amount (excl. VAT)', type: 'money', total: true },
    { key: 'vat', header: 'VAT', type: 'money', total: true }, { key: 'total', header: 'Total', type: 'money', total: true },
  ];
  if (profit) columns.push({ key: 'cost', header: 'Cost of Goods', type: 'money', total: true }, { key: 'profit', header: 'Gross Profit', type: 'money', total: true }, { key: 'margin', header: 'Margin %', type: 'pct' });
  return { columns, rows };
}

function periodGroup(data: Data, types: DocType[], f: ReportFilter, mode: 'day' | 'month'): ReportResult {
  const map = new Map<string, { count: number; amount: Decimal; vat: Decimal; total: Decimal; paid: Decimal }>();
  for (const d of posted(data, types, f)) {
    const k = mode === 'day' ? d.date : d.date.slice(0, 7);
    const s = signOf(d);
    const cur = map.get(k) ?? { count: 0, amount: new Dec(0), vat: new Dec(0), total: new Dec(0), paid: new Dec(0) };
    cur.count += 1;
    cur.amount = cur.amount.plus(aed(d, d.subtotal).times(s));
    cur.vat = cur.vat.plus(aed(d, d.vat_total).times(s));
    cur.total = cur.total.plus(aed(d, d.grand_total).times(s));
    cur.paid = cur.paid.plus(aed(d, d.paid).times(s));
    map.set(k, cur);
  }
  return {
    columns: [
      { key: 'period', header: mode === 'day' ? 'Date' : 'Month', type: mode === 'day' ? 'date' : 'text' }, { key: 'count', header: 'Bills', type: 'int', total: true },
      { key: 'amount', header: 'Amount (excl. VAT)', type: 'money', total: true }, { key: 'vat', header: 'VAT', type: 'money', total: true },
      { key: 'total', header: 'Total', type: 'money', total: true }, { key: 'paid', header: 'Received / Paid', type: 'money', total: true },
      { key: 'balance', header: 'Balance', type: 'money', total: true },
    ],
    rows: [...map.entries()].sort().map(([k, v]) => ({ period: k, count: v.count, amount: m2s(v.amount), vat: m2s(v.vat), total: m2s(v.total), paid: m2s(v.paid), balance: m2s(v.total.minus(v.paid)) })),
  };
}

function ledgerReport(lines: { date: string; narration: string; debit: Decimal; credit: Decimal; running: Decimal; source_type: string; source_id: string | null }[], opening: Decimal, labels = { debit: 'Debit', credit: 'Credit' }): ReportResult {
  const drill: ReportResult['drill'] = {};
  const rows: ReportResult['rows'] = [{ date: null, particulars: 'Opening balance', type: '', debit: null, credit: null, balance: m2s(opening) }];
  lines.forEach((l, i) => {
    if (l.source_id && !l.source_id.startsWith('opening')) drill[i + 1] = { kind: l.source_type.startsWith('payment') ? 'payment' : 'document', id: l.source_id };
    rows.push({ date: l.date, particulars: l.narration, type: l.source_type.replace('_', ' '), debit: m2s(l.debit), credit: m2s(l.credit), balance: m2s(l.running) });
  });
  return {
    columns: [
      { key: 'date', header: 'Date', type: 'date' }, { key: 'particulars', header: 'Particulars', type: 'text' }, { key: 'type', header: 'Type', type: 'text' },
      { key: 'debit', header: labels.debit, type: 'money', total: true }, { key: 'credit', header: labels.credit, type: 'money', total: true },
      { key: 'balance', header: 'Balance', type: 'money' },
    ], rows, drill,
  };
}

// ---------- stock helpers ----------
export async function stockTable(ctx: AppContext, asOf?: string) {
  const data = await load(ctx);
  const locs = [...data.locations.values()];
  const shop = locs.filter((l) => l.kind === 'shop').map((l) => l.id);
  const res = new Map<string, { shop: Decimal; wh: Decimal; qty: Decimal; value: Decimal; lastOut?: string }>();
  for (const m of data.moves) {
    if (asOf && m.date > asOf) continue;
    const cur = res.get(m.item_id) ?? { shop: new Dec(0), wh: new Dec(0), qty: new Dec(0), value: new Dec(0) };
    const q = D(m.qty);
    if (shop.includes(m.location_id)) cur.shop = cur.shop.plus(q); else cur.wh = cur.wh.plus(q);
    cur.qty = cur.qty.plus(q);
    cur.value = cur.value.plus(D(m.value));
    if (q.isNegative() && m.source_type !== 'transfer' && (!cur.lastOut || m.date > cur.lastOut)) cur.lastOut = m.date;
    res.set(m.item_id, cur);
  }
  return [...data.items.values()].map((it) => {
    const s = res.get(it.id) ?? { shop: new Dec(0), wh: new Dec(0), qty: new Dec(0), value: new Dec(0) };
    return { item: it, ...s, avg: s.qty.greaterThan(0) ? s.value.dividedBy(s.qty) : D(it.purchase_price), category: it.category_id ? data.cats.get(it.category_id) ?? '' : '' };
  }).sort((a, b) => a.item.name.localeCompare(b.item.name) || (a.item.design_no ?? '').localeCompare(b.item.design_no ?? ''));
}

const itemCols: ReportColumn[] = [
  { key: 'item', header: 'Item', type: 'text' }, { key: 'design', header: 'Design', type: 'text' }, { key: 'colour', header: 'Colour', type: 'text' }, { key: 'unit', header: 'Unit', type: 'text' },
];
const itemVals = (it: Item) => ({ item: it.name, design: it.design_no ?? '', colour: it.colour ?? '', unit: it.unit });

/** Opening / in / out / closing per item for a range (optionally one location). */
export async function stockBookData(ctx: AppContext, f: ReportFilter) {
  const data = await load(ctx);
  const out = new Map<string, { open: Decimal; in: Decimal; out: Decimal }>();
  for (const m of data.moves) {
    if (f.location_id && m.location_id !== f.location_id) continue;
    if (!f.location_id && m.source_type === 'transfer') { /* transfers net to zero company-wide */ }
    const cur = out.get(m.item_id) ?? { open: new Dec(0), in: new Dec(0), out: new Dec(0) };
    const q = D(m.qty);
    if (m.date < f.from) cur.open = cur.open.plus(q);
    else if (m.date <= f.to) {
      if (!f.location_id && m.source_type === 'transfer') continue;
      if (q.isPositive()) cur.in = cur.in.plus(q); else cur.out = cur.out.plus(q.abs());
    }
    out.set(m.item_id, cur);
  }
  return { data, out };
}

// ---------- registry ----------
const COMMON: (keyof ReportFilter)[] = ['from', 'to'];

export const REPORTS: ReportDef[] = [
  // Transactions
  { id: 'sales', title: 'Sales', group: 'Transactions', filters: [...COMMON, 'party_id', 'location_id', 'user_id'], run: async (ctx, f) => { const d = await load(ctx); return docList(d, posted(d, ['sale_invoice', 'sale_return'], f), 'Party'); } },
  { id: 'purchases', title: 'Purchases', group: 'Transactions', filters: [...COMMON, 'party_id', 'location_id'], run: async (ctx, f) => { const d = await load(ctx); return docList(d, posted(d, ['purchase_bill', 'purchase_return'], f), 'Supplier'); } },
  { id: 'expenses', title: 'Expenses', group: 'Transactions', filters: [...COMMON, 'party_id'], run: async (ctx, f) => { const d = await load(ctx); return docList(d, posted(d, ['expense'], f), 'Party'); } },
  {
    id: 'all_transactions', title: 'All Transactions', group: 'Transactions', filters: [...COMMON, 'party_id', 'user_id'], run: async (ctx, f) => {
      const d = await load(ctx);
      const r = docList(d, d.docs.filter((x) => inRange(x.date, f) && (!f.party_id || x.party_id === f.party_id) && (!f.user_id || x.created_by === f.user_id)), 'Party');
      const base = r.rows.length;
      d.payments.filter((p) => inRange(p.date, f) && (!f.party_id || p.party_id === f.party_id)).forEach((p, i) => {
        r.drill![base + i] = { kind: 'payment', id: p.id };
        r.rows.push({ date: p.date, number: displayNumber(p), type: p.direction === 'in' ? 'payment in' : 'payment out', party: p.party_id ? d.parties.get(p.party_id)?.name ?? '' : '', amount: null, vat: null, total: p.amount, paid: null, balance: null, location: '' });
      });
      return r;
    },
  },
  {
    id: 'day_book', title: 'Day Book', group: 'Transactions', filters: COMMON, run: async (ctx, f) => {
      const js = (await journals(ctx)).filter((e) => inRange(e.date, f)).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
      const accts = new Map((await ctx.db.accounts.where('company_id').equals(ctx.companyId).toArray()).map((a) => [a.code, a.name]));
      const rows: ReportResult['rows'] = [];
      for (const e of js) for (const l of e.lines) rows.push({ date: e.date, narration: e.narration, account: `${l.account_code} ${accts.get(l.account_code) ?? ''}`, debit: l.debit, credit: l.credit });
      return { columns: [{ key: 'date', header: 'Date', type: 'date' }, { key: 'narration', header: 'Narration', type: 'text' }, { key: 'account', header: 'Account', type: 'text' }, { key: 'debit', header: 'Debit', type: 'money', total: true }, { key: 'credit', header: 'Credit', type: 'money', total: true }], rows };
    },
  },
  {
    id: 'cash_flow', title: 'Cash Flow', group: 'Transactions', filters: COMMON, run: async (ctx, f) => {
      const banks = await live<BankAccount>(ctx.db, 'bank_accounts', ctx.companyId);
      const cashCodes = new Set([AC.CASH, ...banks.map((b) => b.account_code)] as string[]);
      const map = new Map<string, { inflow: Decimal; outflow: Decimal }>();
      for (const e of await journals(ctx)) {
        if (!inRange(e.date, f)) continue;
        const net = sum(e.lines.filter((l) => cashCodes.has(l.account_code)).map((l) => D(l.debit).minus(D(l.credit))));
        if (net.isZero() || e.source_type === 'transfer') continue;
        const k = ({ payment_in: 'Receipts from customers', payment_out: 'Payments to suppliers & expenses', loan: 'Loans', opening: 'Opening balances', capital: 'Capital introduced', drawings: 'Owner drawings', cheque: 'Cheques cleared/bounced', manual: 'Manual journals' } as Record<string, string>)[e.source_type] ?? e.source_type;
        const cur = map.get(k) ?? { inflow: new Dec(0), outflow: new Dec(0) };
        if (net.isPositive()) cur.inflow = cur.inflow.plus(net); else cur.outflow = cur.outflow.plus(net.abs());
        map.set(k, cur);
      }
      return { columns: [{ key: 'k', header: 'Activity', type: 'text' }, { key: 'in', header: 'Inflow', type: 'money', total: true }, { key: 'out', header: 'Outflow', type: 'money', total: true }, { key: 'net', header: 'Net', type: 'money', total: true }], rows: [...map.entries()].map(([k, v]) => ({ k, in: m2s(v.inflow), out: m2s(v.outflow), net: m2s(v.inflow.minus(v.outflow)) })) };
    },
  },
  // Sales analysis
  { id: 'daily_sales', title: 'Daily Sales', group: 'Sales', filters: [...COMMON, 'party_id', 'location_id'], run: async (ctx, f) => periodGroup(await load(ctx), ['sale_invoice', 'sale_return'], f, 'day') },
  { id: 'monthly_sales', title: 'Monthly Sales', group: 'Sales', filters: [...COMMON, 'party_id', 'location_id'], run: async (ctx, f) => periodGroup(await load(ctx), ['sale_invoice', 'sale_return'], f, 'month') },
  { id: 'sales_by_party', title: 'Sales by Party', group: 'Sales', filters: [...COMMON, 'location_id'], run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (doc) => partyName(d, doc), 'Party', true); } },
  { id: 'sales_by_item', title: 'Sales by Item', group: 'Sales', filters: [...COMMON, 'party_id', 'category_id', 'location_id'], run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (_doc, l) => { const it = l.item_id ? d.items.get(l.item_id) : undefined; return it ? `${it.name}${it.design_no ? ' ' + it.design_no : ''}${it.colour ? ' (' + it.colour + ')' : ''}` : l.description; }, 'Item', true); } },
  { id: 'sales_by_design', title: 'Sales by Design', group: 'Sales', filters: [...COMMON, 'party_id', 'category_id'], run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (_doc, l) => (l.item_id ? d.items.get(l.item_id)?.design_no ?? '' : ''), 'Design', true); } },
  { id: 'sales_by_category', title: 'Sales by Category', group: 'Sales', filters: [...COMMON, 'party_id'], run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (_doc, l) => { const c = l.item_id ? d.items.get(l.item_id)?.category_id : null; return c ? d.cats.get(c) ?? '' : 'Uncategorised'; }, 'Category', true); } },
  { id: 'sales_by_location', title: 'Sales by Location', group: 'Sales', filters: COMMON, run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (doc, l) => d.locations.get(l.location_id ?? doc.location_id ?? '')?.name ?? '', 'Location', true); } },
  // Purchases
  { id: 'daily_purchases', title: 'Daily Purchases', group: 'Purchases', filters: [...COMMON, 'party_id'], run: async (ctx, f) => periodGroup(await load(ctx), ['purchase_bill', 'purchase_return'], f, 'day') },
  { id: 'monthly_purchases', title: 'Monthly Purchases', group: 'Purchases', filters: [...COMMON, 'party_id'], run: async (ctx, f) => periodGroup(await load(ctx), ['purchase_bill', 'purchase_return'], f, 'month') },
  { id: 'purchases_by_supplier', title: 'Purchases by Supplier', group: 'Purchases', filters: COMMON, run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['purchase_bill', 'purchase_return'], f, (doc) => partyName(d, doc), 'Supplier', false); } },
  { id: 'purchases_by_item', title: 'Purchases by Item', group: 'Purchases', filters: [...COMMON, 'party_id', 'category_id'], run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['purchase_bill', 'purchase_return'], f, (_doc, l) => (l.item_id ? `${d.items.get(l.item_id)?.name} ${d.items.get(l.item_id)?.design_no ?? ''} ${d.items.get(l.item_id)?.colour ?? ''}`.trim() : l.description), 'Item', false); } },
  // Cash & bank
  {
    id: 'cash_received', title: 'Cash Received (Payment In)', group: 'Cash & Bank', filters: [...COMMON, 'party_id'], run: async (ctx, f) => payList(await load(ctx), 'in', f),
  },
  { id: 'payment_out', title: 'Payment Out', group: 'Cash & Bank', filters: [...COMMON, 'party_id'], run: async (ctx, f) => payList(await load(ctx), 'out', f) },
  { id: 'cash_book', title: 'Cash Book', group: 'Cash & Bank', filters: COMMON, run: async (ctx, f) => { const l = await getLedger(ctx, { account_codes: [AC.CASH], from: f.from, to: f.to }); return ledgerReport(l.lines, l.opening, { debit: 'Receipt', credit: 'Payment' }); } },
  {
    id: 'bank_statement', title: 'Bank Statement', group: 'Cash & Bank', filters: [...COMMON, 'account_code'], run: async (ctx, f) => {
      const banks = await live<BankAccount>(ctx.db, 'bank_accounts', ctx.companyId);
      const code = f.account_code ?? banks[0]?.account_code ?? AC.BANK_PARENT;
      const l = await getLedger(ctx, { account_codes: [code], from: f.from, to: f.to });
      return { ...ledgerReport(l.lines, l.opening, { debit: 'Deposit', credit: 'Withdrawal' }), note: banks.find((b) => b.account_code === code)?.name };
    },
  },
  // Profit
  {
    id: 'bill_profit', title: 'Bill-wise Profit & Loss', group: 'Profit', costs: true, filters: [...COMMON, 'party_id'], run: async (ctx, f) => {
      const d = await load(ctx);
      const drill: ReportResult['drill'] = {};
      const rows = posted(d, ['sale_invoice', 'sale_return'], f).sort((a, b) => a.date.localeCompare(b.date)).map((doc, i) => {
        drill[i] = { kind: 'document', id: doc.id };
        const s = signOf(doc);
        const sale = sum(doc.lines.map((l) => aed(doc, l.taxable))).times(s);
        const cost = sum(doc.lines.map((l) => D(l.cost))).times(s);
        return { date: doc.date, number: displayNumber(doc), party: partyName(d, doc), sale: m2s(sale), cost: m2s(cost), profit: m2s(sale.minus(cost)), margin: sale.isZero() ? '0' : r2(sale.minus(cost).dividedBy(sale).times(100)).toString() };
      });
      return { columns: [{ key: 'date', header: 'Date', type: 'date' }, { key: 'number', header: 'Invoice', type: 'text' }, { key: 'party', header: 'Party', type: 'text' }, { key: 'sale', header: 'Sale Value (excl. VAT)', type: 'money', total: true }, { key: 'cost', header: 'Cost of Goods', type: 'money', total: true }, { key: 'profit', header: 'Gross Profit', type: 'money', total: true }, { key: 'margin', header: 'Margin %', type: 'pct' }], rows, drill };
    },
  },
  { id: 'item_profit', title: 'Item-wise Profit & Loss', group: 'Profit', costs: true, filters: [...COMMON, 'category_id'], run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (_doc, l) => (l.item_id ? `${d.items.get(l.item_id)?.name} ${d.items.get(l.item_id)?.design_no ?? ''} ${d.items.get(l.item_id)?.colour ?? ''}`.trim() : l.description), 'Item', true); } },
  { id: 'party_profit', title: 'Party-wise Profit', group: 'Profit', costs: true, filters: COMMON, run: async (ctx, f) => { const d = await load(ctx); return lineGroup(ctx, d, ['sale_invoice', 'sale_return'], f, (doc) => partyName(d, doc), 'Party', true); } },
  {
    id: 'pnl', title: 'Profit & Loss Statement', group: 'Accounts', costs: true, filters: COMMON, run: async (ctx, f) => {
      const p = await getProfitAndLoss(ctx, f.from, f.to);
      const rows: ReportResult['rows'] = [];
      const sec = (t: string) => rows.push({ account: t, amount: null });
      sec('INCOME'); p.income.forEach((r) => rows.push({ account: `${r.code} ${r.name}`, amount: m2s(r.balance.negated()) }));
      rows.push({ account: 'Total Revenue', amount: m2s(p.revenue) });
      sec('COST OF SALES'); p.cogs.forEach((r) => rows.push({ account: `${r.code} ${r.name}`, amount: m2s(r.balance) }));
      rows.push({ account: 'Gross Profit', amount: m2s(p.grossProfit) });
      sec('EXPENSES'); p.expenses.forEach((r) => rows.push({ account: `${r.code} ${r.name}`, amount: m2s(r.balance) }));
      rows.push({ account: 'Total Expenses', amount: m2s(p.totalExpenses) });
      rows.push({ account: 'NET PROFIT', amount: m2s(p.netProfit) });
      return { columns: [{ key: 'account', header: 'Account', type: 'text' }, { key: 'amount', header: 'Amount', type: 'money' }], rows, note: `Gross margin ${p.grossMarginPct.toString()}%` };
    },
  },
  {
    id: 'balance_sheet', title: 'Balance Sheet', group: 'Accounts', costs: true, filters: ['to'], run: async (ctx, f) => {
      const b = await getBalanceSheet(ctx, f.to);
      const rows: ReportResult['rows'] = [];
      rows.push({ account: 'ASSETS', amount: null }); b.assets.filter((r) => !r.balance.isZero()).forEach((r) => rows.push({ account: `${r.code} ${r.name}`, amount: m2s(r.balance) }));
      rows.push({ account: 'Total Assets', amount: m2s(b.totalAssets) });
      rows.push({ account: 'LIABILITIES', amount: null }); b.liabilities.filter((r) => !r.balance.isZero()).forEach((r) => rows.push({ account: `${r.code} ${r.name}`, amount: m2s(r.balance.negated()) }));
      rows.push({ account: 'Total Liabilities', amount: m2s(b.totalLiabilities) });
      rows.push({ account: 'EQUITY', amount: null }); b.equity.filter((r) => !r.balance.isZero()).forEach((r) => rows.push({ account: `${r.code} ${r.name}`, amount: m2s(r.balance.negated()) }));
      rows.push({ account: 'Current year profit', amount: m2s(b.currentProfit) });
      rows.push({ account: 'Total Equity', amount: m2s(b.totalEquity) });
      rows.push({ account: 'Total Liabilities + Equity', amount: m2s(b.totalLiabilities.plus(b.totalEquity)) });
      return { columns: [{ key: 'account', header: 'Account', type: 'text' }, { key: 'amount', header: 'Amount', type: 'money' }], rows, note: b.balanced ? 'Balanced ✓' : 'NOT BALANCED – please contact support' };
    },
  },
  {
    id: 'trial_balance', title: 'Trial Balance', group: 'Accounts', costs: true, filters: ['to'], run: async (ctx, f) => {
      const { rows, totals } = await getTrialBalance(ctx, f.to);
      return {
        columns: [{ key: 'code', header: 'Code', type: 'text' }, { key: 'name', header: 'Account', type: 'text' }, { key: 'debit', header: 'Debit', type: 'money', total: true }, { key: 'credit', header: 'Credit', type: 'money', total: true }],
        rows: rows.filter((r) => !r.balance.isZero()).map((r) => ({ code: r.code, name: r.name, debit: r.balance.isPositive() ? m2s(r.balance) : null, credit: r.balance.isNegative() ? m2s(r.balance.abs()) : null })),
        note: totals.balanced ? 'Debits = Credits ✓' : 'Debits ≠ Credits',
      };
    },
  },
  {
    id: 'general_ledger', title: 'General Ledger', group: 'Accounts', costs: true, filters: [...COMMON, 'account_code'], run: async (ctx, f) => {
      const l = await getLedger(ctx, { account_codes: f.account_code ? [f.account_code] : undefined, from: f.from, to: f.to });
      return ledgerReport(l.lines, l.opening);
    },
  },
  // Stock
  {
    id: 'stock_summary', title: 'Stock Summary', group: 'Stock', filters: ['to', 'category_id'], run: async (ctx, f) => {
      const t = (await stockTable(ctx, f.to)).filter((r) => !f.category_id || r.item.category_id === f.category_id);
      const costs = canSeeCosts(ctx.role, ctx.settings.staffAccess);
      const columns: ReportColumn[] = [...itemCols, { key: 'shop', header: 'Shop', type: 'qty', total: true }, { key: 'wh', header: 'Warehouse', type: 'qty', total: true }, { key: 'qty', header: 'Total', type: 'qty', total: true }];
      if (costs) columns.push({ key: 'avg', header: 'Avg Cost', type: 'money' }, { key: 'value', header: 'Stock Value', type: 'money', total: true });
      return { columns, rows: t.map((r) => ({ ...itemVals(r.item), shop: q2s(r.shop), wh: q2s(r.wh), qty: q2s(r.qty), ...(costs ? { avg: m2s(r.avg), value: m2s(r.value) } : {}) })) };
    },
  },
  {
    id: 'stock_by_location', title: 'Stock by Location', group: 'Stock', filters: ['to'], run: async (ctx, f) => {
      const d = await load(ctx);
      const locs = [...d.locations.values()];
      const qty = new Map<string, Decimal>();
      for (const m of d.moves) if (m.date <= f.to) qty.set(`${m.item_id}|${m.location_id}`, (qty.get(`${m.item_id}|${m.location_id}`) ?? new Dec(0)).plus(D(m.qty)));
      return {
        columns: [...itemCols, ...locs.map((l) => ({ key: l.id, header: l.name, type: 'qty' as const, total: true })), { key: 'total', header: 'Total', type: 'qty', total: true }],
        rows: [...d.items.values()].map((it) => { const vals = Object.fromEntries(locs.map((l) => [l.id, q2s(qty.get(`${it.id}|${l.id}`) ?? 0)])); return { ...itemVals(it), ...vals, total: q2s(sum(Object.values(vals))) }; }),
      };
    },
  },
  {
    id: 'stock_book', title: 'Stock Book', group: 'Stock', filters: [...COMMON, 'location_id', 'category_id'], run: async (ctx, f) => {
      const { data, out } = await stockBookData(ctx, f);
      return {
        columns: [...itemCols, { key: 'open', header: 'Opening', type: 'qty', total: true }, { key: 'in', header: 'In', type: 'qty', total: true }, { key: 'out', header: 'Out', type: 'qty', total: true }, { key: 'close', header: 'Closing', type: 'qty', total: true }],
        rows: [...data.items.values()].filter((it) => !f.category_id || it.category_id === f.category_id).map((it) => { const v = out.get(it.id) ?? { open: new Dec(0), in: new Dec(0), out: new Dec(0) }; return { ...itemVals(it), open: q2s(v.open), in: q2s(v.in), out: q2s(v.out), close: q2s(v.open.plus(v.in).minus(v.out)) }; }),
      };
    },
  },
  {
    id: 'low_stock', title: 'Low Stock', group: 'Stock', filters: [], run: async (ctx) => {
      const t = (await stockTable(ctx)).filter((r) => D(r.item.low_stock_level).greaterThan(0) && r.qty.lessThanOrEqualTo(D(r.item.low_stock_level)));
      return { columns: [...itemCols, { key: 'qty', header: 'In Stock', type: 'qty' }, { key: 'low', header: 'Low Stock Level', type: 'qty' }, { key: 'short', header: 'Short By', type: 'qty', total: true }], rows: t.map((r) => ({ ...itemVals(r.item), qty: q2s(r.qty), low: q2s(r.item.low_stock_level), short: q2s(D(r.item.low_stock_level).minus(r.qty)) })) };
    },
  },
  {
    id: 'stock_valuation', title: 'Stock Valuation', group: 'Stock', costs: true, filters: ['to'], run: async (ctx, f) => {
      const t = await stockTable(ctx, f.to);
      return {
        columns: [...itemCols, { key: 'qty', header: 'Qty', type: 'qty', total: true }, { key: 'avg', header: `Unit Cost (${ctx.settings.item.stockMethod})`, type: 'money' }, { key: 'value', header: 'Value at Cost', type: 'money', total: true }, { key: 'sale', header: 'Value at Sale Price', type: 'money', total: true }],
        rows: t.filter((r) => !r.qty.isZero()).map((r) => ({ ...itemVals(r.item), qty: q2s(r.qty), avg: m2s(r.avg), value: m2s(r.value), sale: m2s(r.qty.times(D(r.item.sale_price))) })),
      };
    },
  },
  {
    id: 'dead_stock', title: 'Dead / Slow-moving Stock', group: 'Stock', filters: ['days'], run: async (ctx, f) => {
      const days = f.days ?? 90;
      const today = new Date().toISOString().slice(0, 10);
      const t = (await stockTable(ctx)).filter((r) => r.qty.greaterThan(0) && (!r.lastOut || daysBetween(r.lastOut, today) >= days));
      return { columns: [...itemCols, { key: 'qty', header: 'In Stock', type: 'qty', total: true }, { key: 'last', header: 'Last Sold', type: 'date' }, { key: 'days', header: 'Days Since Sale', type: 'int' }, { key: 'value', header: 'Value', type: 'money', total: true }], rows: t.map((r) => ({ ...itemVals(r.item), qty: q2s(r.qty), last: r.lastOut ?? null, days: r.lastOut ? daysBetween(r.lastOut, today) : null, value: canSeeCosts(ctx.role, ctx.settings.staffAccess) ? m2s(r.value) : null })), note: `No sale in the last ${days} days` };
    },
  },
  // Parties
  { id: 'receivable_ageing', title: 'Receivable Ageing', group: 'Parties', filters: ['to'], run: async (ctx, f) => ageingReport(ctx, f, 'in') },
  { id: 'payable_ageing', title: 'Payable Ageing', group: 'Parties', filters: ['to'], run: async (ctx, f) => ageingReport(ctx, f, 'out') },
  {
    id: 'party_statement', title: 'Party Statement', group: 'Parties', filters: [...COMMON, 'party_id'], run: async (ctx, f) => {
      if (!f.party_id) return { columns: [{ key: 'x', header: 'Choose a party', type: 'text' }], rows: [] };
      const l = await getLedger(ctx, { account_codes: [AC.DEBTORS, AC.CREDITORS], party_id: f.party_id, from: f.from, to: f.to });
      return ledgerReport(l.lines, l.opening);
    },
  },
  {
    id: 'party_balances', title: 'All Party Balances', group: 'Parties', filters: ['to'], run: async (ctx, f) => {
      const d = await load(ctx);
      const bal = new Map<string, Decimal>();
      for (const e of await journals(ctx)) { if (e.date > f.to) continue; for (const l of e.lines) if (l.party_id && (l.account_code === AC.DEBTORS || l.account_code === AC.CREDITORS)) bal.set(l.party_id, (bal.get(l.party_id) ?? new Dec(0)).plus(D(l.debit)).minus(D(l.credit))); }
      return { columns: [{ key: 'party', header: 'Party', type: 'text' }, { key: 'phone', header: 'Phone', type: 'text' }, { key: 'receive', header: 'To Receive', type: 'money', total: true }, { key: 'pay', header: 'To Pay', type: 'money', total: true }], rows: [...bal.entries()].filter(([, v]) => !v.isZero()).map(([id, v]) => ({ party: d.parties.get(id)?.name ?? id, phone: d.parties.get(id)?.phone ?? '', receive: v.isPositive() ? m2s(v) : null, pay: v.isNegative() ? m2s(v.abs()) : null })) };
    },
  },
  // Tax
  {
    id: 'sales_vat', title: 'Sales VAT Report', group: 'Tax', filters: COMMON, run: async (ctx, f) => vatList(await load(ctx), ['sale_invoice', 'sale_return'], f),
  },
  { id: 'purchase_vat', title: 'Purchase VAT Report', group: 'Tax', filters: COMMON, run: async (ctx, f) => vatList(await load(ctx), ['purchase_bill', 'purchase_return', 'expense'], f) },
  {
    id: 'vat201', title: 'VAT Return (VAT 201)', group: 'Tax', filters: COMMON, run: async (ctx, f) => {
      const d = await load(ctx);
      const company = await ctx.db.companies.get(ctx.companyId);
      const pct = Object.fromEntries([...d.expCats.values()].map((c) => [c.id, Number(c.deductible_pct)]));
      const v = buildVat201(d.docs, { from: f.from, to: f.to, companyEmirate: (company?.emirate ?? 'DXB') as Emirate, recoverablePct: pct, standardRate: ctx.settings.taxes.standardVatRate });
      const rows: ReportResult['rows'] = [];
      (Object.keys(EMIRATES) as Emirate[]).forEach((e, i) => rows.push({ box: `1${'abcdefg'[i]}`, desc: `Standard rated supplies in ${EMIRATES[e]}`, amount: m2s(v.box1[e].amount), vat: m2s(v.box1[e].vat), adj: '0.00' }));
      const add = (box: string, desc: string, b: { amount: Decimal; vat: Decimal; adjustment?: Decimal }) => rows.push({ box, desc, amount: m2s(b.amount), vat: m2s(b.vat), adj: m2s(b.adjustment ?? 0) });
      add('2', 'Tax refunds provided to tourists', v.box2); add('3', 'Supplies subject to the reverse charge provisions', v.box3);
      add('4', 'Zero rated supplies', v.box4); add('5', 'Exempt supplies', v.box5); add('6', 'Goods imported into the UAE', v.box6); add('7', 'Adjustments to goods imported into the UAE', v.box7);
      add('8', 'Totals (outputs)', v.box8); add('9', 'Standard rated expenses', v.box9); add('10', 'Supplies subject to the reverse charge provisions', v.box10); add('11', 'Totals (inputs)', v.box11);
      rows.push({ box: '12', desc: 'Total value of due tax for the period', amount: null, vat: m2s(v.box12), adj: null });
      rows.push({ box: '13', desc: 'Total value of recoverable tax for the period', amount: null, vat: m2s(v.box13), adj: null });
      rows.push({ box: '14', desc: v.box14.isNegative() ? 'Net VAT refundable for the period' : 'Payable tax for the period', amount: null, vat: m2s(v.box14), adj: null });
      return { columns: [{ key: 'box', header: 'Box', type: 'text' }, { key: 'desc', header: 'Description', type: 'text' }, { key: 'amount', header: 'Amount (AED)', type: 'money' }, { key: 'vat', header: 'VAT Amount (AED)', type: 'money' }, { key: 'adj', header: 'Adjustment (AED)', type: 'money' }], rows, note: 'FTA VAT 201 layout. Use Sales/Purchase VAT reports to drill down to bills.' };
    },
  },
  {
    id: 'corporate_tax', title: 'Corporate Tax Computation', group: 'Tax', costs: true, filters: COMMON, run: async (ctx, f) => {
      const p = await getProfitAndLoss(ctx, f.from, f.to);
      const d = await load(ctx);
      // automatic add-back: non-deductible share of expense categories (e.g. 50% entertainment)
      const addBacks: { label: string; amount: Decimal }[] = [];
      for (const c of d.expCats.values()) {
        const pct = D(c.deductible_pct);
        if (pct.greaterThanOrEqualTo(100)) continue;
        const spent = sum(posted(d, ['expense'], f).filter((x) => x.expense_category_id === c.id).map((x) => aed(x, x.subtotal)));
        if (!spent.isZero()) addBacks.push({ label: `${c.name} – ${D(100).minus(pct)}% non-deductible`, amount: r2(spent.times(D(100).minus(pct)).dividedBy(100)) });
      }
      for (const a of (ctx.settings.taxes as unknown as { ctAddBacks?: { label: string; amount: string }[] }).ctAddBacks ?? []) addBacks.push({ label: a.label, amount: D(a.amount) });
      const ct = computeCorporateTax({ accountingProfit: p.netProfit, addBacks, revenue: p.revenue, bands: ctx.settings.taxes.ctBands, smallBusinessRelief: { elected: ctx.settings.taxes.ctSmallBusinessRelief, revenueThreshold: ctx.settings.taxes.ctSbrThreshold } });
      const rows: ReportResult['rows'] = [
        { item: 'Revenue', amount: m2s(p.revenue) },
        { item: 'Accounting profit (net profit before tax)', amount: m2s(ct.accountingProfit) },
        ...addBacks.map((a) => ({ item: `Add back: ${a.label}`, amount: m2s(a.amount) })),
        { item: 'Total add-backs', amount: m2s(ct.totalAddBacks) },
        { item: 'Taxable income', amount: m2s(ct.taxableIncome) },
        ...ct.bandBreakdown.map((b) => ({ item: `Band ${m2s(b.from)} – ${b.to ? m2s(b.to) : 'above'} @ ${b.ratePct}%  (taxable ${m2s(b.taxableInBand)})`, amount: m2s(b.tax) })),
        { item: ct.sbrApplied ? 'Corporate tax payable (Small Business Relief applied)' : 'Corporate tax payable', amount: m2s(ct.tax) },
        { item: 'Effective rate %', amount: ct.effectiveRatePct.toString() },
      ];
      return { columns: [{ key: 'item', header: 'Item', type: 'text' }, { key: 'amount', header: 'AED', type: 'money' }], rows, note: 'Summary for your accountant. Bands and add-backs are editable in Settings → Taxes.' };
    },
  },
  // Expenses
  {
    id: 'expense_by_category', title: 'Expenses by Category & Month', group: 'Expenses', filters: COMMON, run: async (ctx, f) => {
      const d = await load(ctx);
      const months = new Set<string>();
      const map = new Map<string, Map<string, Decimal>>();
      for (const x of posted(d, ['expense'], f)) {
        const cat = x.expense_category_id ? d.expCats.get(x.expense_category_id)?.name ?? 'Other' : 'Other';
        const m = x.date.slice(0, 7);
        months.add(m);
        const row = map.get(cat) ?? new Map();
        row.set(m, (row.get(m) ?? new Dec(0)).plus(aed(x, x.subtotal)));
        map.set(cat, row);
      }
      const ms = [...months].sort();
      return {
        columns: [{ key: 'cat', header: 'Category', type: 'text' }, ...ms.map((m) => ({ key: m, header: m, type: 'money' as const, total: true })), { key: 'total', header: 'Total', type: 'money', total: true }],
        rows: [...map.entries()].map(([cat, row]) => ({ cat, ...Object.fromEntries(ms.map((m) => [m, m2s(row.get(m) ?? 0)])), total: m2s(sum([...row.values()])) })),
      };
    },
  },
];

function payList(d: Data, dir: 'in' | 'out', f: ReportFilter): ReportResult {
  const drill: ReportResult['drill'] = {};
  const rows = d.payments.filter((p) => p.direction === dir && inRange(p.date, f) && (!f.party_id || p.party_id === f.party_id)).sort((a, b) => a.date.localeCompare(b.date)).map((p, i) => {
    drill[i] = { kind: 'payment', id: p.id };
    const by = (m: string) => m2s(sum(p.splits.filter((s) => s.mode === m).map((s) => s.amount)));
    return { date: p.date, number: displayNumber(p), party: p.party_id ? d.parties.get(p.party_id)?.name ?? '' : '', cash: by('cash'), bank: m2s(D(by('bank')).plus(D(by('card')))), cheque: by('cheque'), total: p.amount, notes: p.notes ?? '' };
  });
  return { columns: [{ key: 'date', header: 'Date', type: 'date' }, { key: 'number', header: 'Receipt No', type: 'text' }, { key: 'party', header: 'Party', type: 'text' }, { key: 'cash', header: 'Cash', type: 'money', total: true }, { key: 'bank', header: 'Bank / Card', type: 'money', total: true }, { key: 'cheque', header: 'Cheque', type: 'money', total: true }, { key: 'total', header: 'Total', type: 'money', total: true }, { key: 'notes', header: 'Notes', type: 'text' }], rows, drill };
}

function vatList(d: Data, types: DocType[], f: ReportFilter): ReportResult {
  const drill: ReportResult['drill'] = {};
  const rows = posted(d, types, f).sort((a, b) => a.date.localeCompare(b.date)).map((doc, i) => {
    drill[i] = { kind: 'document', id: doc.id };
    const s = signOf(doc);
    const p = doc.party_id ? d.parties.get(doc.party_id) : undefined;
    return { date: doc.date, number: displayNumber(doc), party: partyName(d, doc), trn: p?.trn ?? doc.party_trn ?? '', emirate: doc.place_of_supply ?? p?.emirate ?? '', taxable: m2s(aed(doc, doc.subtotal).times(s)), vat: m2s(aed(doc, doc.vat_total).times(s)), total: m2s(aed(doc, doc.grand_total).times(s)) };
  });
  return { columns: [{ key: 'date', header: 'Date', type: 'date' }, { key: 'number', header: 'Number', type: 'text' }, { key: 'party', header: 'Party', type: 'text' }, { key: 'trn', header: 'TRN', type: 'text' }, { key: 'emirate', header: 'Emirate', type: 'text' }, { key: 'taxable', header: 'Taxable Amount', type: 'money', total: true }, { key: 'vat', header: 'VAT', type: 'money', total: true }, { key: 'total', header: 'Total', type: 'money', total: true }], rows, drill };
}

async function ageingReport(ctx: AppContext, f: ReportFilter, dir: 'in' | 'out'): Promise<ReportResult> {
  const d = await load(ctx);
  const asOf = f.to;
  const bills = d.docs.filter((x) => x.status === 'posted' && (dir === 'in' ? x.doc_type === 'sale_invoice' : ['purchase_bill', 'expense'].includes(x.doc_type)) && x.party_id && x.date <= asOf && D(x.balance).greaterThan(0));
  const rows = ageing(bills.map((b) => ({ party_id: b.party_id!, date: b.date, due_date: b.due_date, balance: aed(b, b.balance) })), asOf);
  return {
    columns: [{ key: 'party', header: 'Party', type: 'text' }, ...AGEING_BUCKETS.map((b) => ({ key: b, header: `${b} days`, type: 'money' as const, total: true })), { key: 'total', header: 'Total', type: 'money', total: true }, { key: 'overdue', header: 'Overdue', type: 'money', total: true }],
    rows: rows.map((r) => ({ party: d.parties.get(r.party_id)?.name ?? '', ...Object.fromEntries(AGEING_BUCKETS.map((b) => [b, m2s(r.buckets[b])])), total: m2s(r.total), overdue: m2s(r.overdue) })),
  };
}

export const reportById = (id: string) => REPORTS.find((r) => r.id === id);

// ---------- dashboard ----------
export async function dashboardData(ctx: AppContext, today: string) {
  const d = await load(ctx);
  const month = today.slice(0, 7);
  const prevDate = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const salesOf = (pred: (x: Document) => boolean) => sum(d.docs.filter((x) => x.status === 'posted' && (x.doc_type === 'sale_invoice' || x.doc_type === 'sale_return') && pred(x)).map((x) => aed(x, x.grand_total).times(signOf(x))));
  const thisMonth = salesOf((x) => x.date.startsWith(month));
  const lastMonth = salesOf((x) => x.date.startsWith(prevDate));
  const growth = lastMonth.isZero() ? null : r2(thisMonth.minus(lastMonth).dividedBy(lastMonth).times(100));
  const series: { month: string; sales: string; purchases: string }[] = [];
  for (let i = 11; i >= 0; i--) {
    const m = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1)).toISOString().slice(0, 7);
    series.push({
      month: m, sales: m2s(salesOf((x) => x.date.startsWith(m))),
      purchases: m2s(sum(d.docs.filter((x) => x.status === 'posted' && x.doc_type === 'purchase_bill' && x.date.startsWith(m)).map((x) => aed(x, x.grand_total)))),
    });
  }
  const purchasesMonth = sum(d.docs.filter((x) => x.status === 'posted' && x.doc_type === 'purchase_bill' && x.date.startsWith(month)).map((x) => aed(x, x.grand_total)));
  const expensesMonth = sum(d.docs.filter((x) => x.status === 'posted' && x.doc_type === 'expense' && x.date.startsWith(month)).map((x) => aed(x, x.grand_total)));
  const receivable = sum(d.docs.filter((x) => x.status === 'posted' && x.doc_type === 'sale_invoice').map((x) => aed(x, x.balance)));
  const payable = sum(d.docs.filter((x) => x.status === 'posted' && ['purchase_bill', 'expense'].includes(x.doc_type) && x.party_id).map((x) => aed(x, x.balance)));
  const overdue = d.docs.filter((x) => x.status === 'posted' && x.doc_type === 'sale_invoice' && D(x.balance).greaterThan(0) && x.due_date && x.due_date < today).length;
  const todaySales = salesOf((x) => x.date === today);
  const todayCash = sum(d.payments.filter((p) => p.direction === 'in' && p.date === today).flatMap((p) => p.splits.filter((s) => s.mode === 'cash').map((s) => s.amount)));
  // top customers & items this month
  const byParty = new Map<string, Decimal>();
  const byItem = new Map<string, Decimal>();
  for (const x of d.docs.filter((x) => x.status === 'posted' && x.doc_type === 'sale_invoice' && x.date.startsWith(month))) {
    const pn = partyName(d, x);
    byParty.set(pn, (byParty.get(pn) ?? new Dec(0)).plus(aed(x, x.grand_total)));
    for (const l of x.lines) {
      const it = l.item_id ? d.items.get(l.item_id) : undefined;
      const k = it ? `${it.name}${it.design_no ? ' ' + it.design_no : ''}${it.colour ? ' (' + it.colour + ')' : ''}` : l.description;
      byItem.set(k, (byItem.get(k) ?? new Dec(0)).plus(aed(x, l.taxable)));
    }
  }
  const top = (m: Map<string, Decimal>) => [...m.entries()].sort((a, b) => b[1].comparedTo(a[1])).slice(0, 5).map(([name, v]) => ({ name, amount: m2s(v) }));
  const low = (await stockTable(ctx)).filter((r) => D(r.item.low_stock_level).greaterThan(0) && r.qty.lessThanOrEqualTo(D(r.item.low_stock_level))).map((r) => ({ id: r.item.id, name: `${r.item.name} ${r.item.design_no ?? ''} ${r.item.colour ?? ''}`.trim(), qty: q2s(r.qty), level: q2s(r.item.low_stock_level), unit: r.item.unit }));
  return {
    thisMonth: m2s(thisMonth), lastMonth: m2s(lastMonth), growth: growth?.toString() ?? null, series,
    purchasesMonth: m2s(purchasesMonth), expensesMonth: m2s(expensesMonth), receivable: m2s(receivable), payable: m2s(payable), overdue,
    todaySales: m2s(todaySales), todayCash: m2s(todayCash), topCustomers: top(byParty), topItems: top(byItem), lowStock: low,
  };
}

export type { JournalEntry };
