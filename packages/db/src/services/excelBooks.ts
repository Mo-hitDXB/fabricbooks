/** Gathers data from the local DB and builds the automatic Excel books (spec §5). */
import { AC, D, Dec, m2s, sum, calcBill, toBaseQty, type Document, type Item, type Party, type Payment, type StockMovement, type JournalEntry } from '@fabricbooks/core';
import {
  buildSalesBook, buildPurchaseBook, buildExpenseBook, buildCashBook, buildStockBook, buildReceivablesBook, buildBillWorkbook, buildReportWorkbook, toBuffer, bookFileName,
  type StockBookMonth, type ReceivableRow,
} from '@fabricbooks/excel';
import type { AppContext } from '../context';
import { live } from '../context';
import type { BankAccount, ExpenseCategory, Location } from '../schema';
import { displayNumber } from './numbering';
import type { ReportResult } from './reports';

export type BookName = 'Sales Book' | 'Purchase Book' | 'Expense Book' | 'Cash Book' | 'Bank Book' | 'Stock Book' | 'Receivables';
export const BOOKS: BookName[] = ['Sales Book', 'Purchase Book', 'Expense Book', 'Cash Book', 'Bank Book', 'Stock Book', 'Receivables'];
export interface ExcelFile { book: BookName | 'Report' | 'Bill'; year: number; fileName: string; data: Uint8Array }

async function base(ctx: AppContext) {
  const company = await ctx.db.companies.get(ctx.companyId);
  return { company: company?.name ?? 'Company', themeColor: ctx.settings.excel.themeColor, creditDays: ctx.settings.transaction.defaultCreditDays };
}

/** Which books are affected by a change on a given table. */
export function booksForTable(table: string): BookName[] {
  switch (table) {
    case 'documents': return ['Sales Book', 'Purchase Book', 'Expense Book', 'Stock Book', 'Receivables', 'Cash Book', 'Bank Book'];
    case 'payments': case 'cheques': return ['Sales Book', 'Purchase Book', 'Expense Book', 'Cash Book', 'Bank Book', 'Receivables'];
    case 'cash_transfers': case 'loans': case 'loan_transactions': return ['Cash Book', 'Bank Book'];
    case 'stock_transfers': case 'stock_counts': case 'items': case 'import_costings': return ['Stock Book'];
    default: return [];
  }
}

const vatRateOf = (d: Document): string | null => {
  const rates = new Set(d.lines.map((l) => (l.vat_category === 'standard' ? D(l.vat_rate).toString() : '0')));
  for (const c of d.charges) rates.add(D(c.vat_rate).toString());
  // a single rate → live VAT formula; mixed → fixed value. Also only when the stored VAT equals Amount × rate.
  if (rates.size !== 1) return null;
  const r = [...rates][0];
  const expected = D(d.subtotal).times(D(r)).dividedBy(100).toDecimalPlaces(2);
  return expected.equals(D(d.vat_total)) ? r : null;
};

export async function buildBook(ctx: AppContext, book: BookName, year: number): Promise<ExcelFile[]> {
  const o = { ...(await base(ctx)), year };
  const docs = (await live<Document>(ctx.db, 'documents', ctx.companyId)).filter((d) => d.status === 'posted' && d.date.startsWith(String(year)));
  const allDocs = await live<Document>(ctx.db, 'documents', ctx.companyId);
  const byId = new Map(allDocs.map((d) => [d.id, d]));
  const parties = new Map((await live<Party>(ctx.db, 'parties', ctx.companyId)).map((p) => [p.id, p]));
  const locs = new Map((await live<Location>(ctx.db, 'locations', ctx.companyId)).map((l) => [l.id, l]));
  const pName = (d: Document) => (d.party_id ? parties.get(d.party_id)?.name : d.party_name) ?? 'Cash Customer';
  const fx = (d: Document, v: string) => D(v).times(D(d.fx_rate || 1));
  const ancestors = (d: Document, type: string): string => {
    const seen = new Set<string>();
    const walk = (x: Document): string | null => {
      for (const s of x.source_ids ?? []) {
        if (seen.has(s)) continue;
        seen.add(s);
        const p = byId.get(s);
        if (!p) continue;
        if (p.doc_type === type) return displayNumber(p);
        const r = walk(p);
        if (r) return r;
      }
      return null;
    };
    return walk(d) ?? '';
  };

  switch (book) {
    case 'Sales Book': {
      const rows = docs.filter((d) => d.doc_type === 'sale_invoice' || d.doc_type === 'sale_return').map((d) => {
        const s = d.doc_type === 'sale_return' ? -1 : 1;
        return {
          date: d.date, party: pName(d), proforma_no: ancestors(d, 'proforma'), do_no: ancestors(d, 'delivery_challan'), invoice_no: displayNumber(d) + (s < 0 ? ' (CN)' : ''),
          amount: m2s(fx(d, d.subtotal).times(s)), vat_rate: vatRateOf(d), vat: m2s(fx(d, d.vat_total).times(s)), round_off: m2s(fx(d, d.round_off).times(s)),
          received: m2s(fx(d, d.paid).times(s)), remarks: d.notes ?? '', location: locs.get(d.location_id ?? '')?.name ?? '',
        };
      });
      return [{ book, year, fileName: bookFileName(book, year), data: await toBuffer(buildSalesBook(o, rows)) }];
    }
    case 'Purchase Book': {
      const rows = docs.filter((d) => d.doc_type === 'purchase_bill' || d.doc_type === 'purchase_return').map((d) => {
        const s = d.doc_type === 'purchase_return' ? -1 : 1;
        return {
          date: d.date, supplier: pName(d), po_no: ancestors(d, 'purchase_order'), grn_no: ancestors(d, 'grn'), bill_no: `${displayNumber(d)}${d.reference_no ? ' / ' + d.reference_no : ''}`,
          amount: m2s(fx(d, d.subtotal).times(s)), vat_rate: vatRateOf(d), vat: m2s(fx(d, d.vat_total).times(s)), round_off: m2s(fx(d, d.round_off).times(s)),
          paid: m2s(fx(d, d.paid).times(s)), location: locs.get(d.location_id ?? '')?.name ?? '', remarks: d.notes ?? '',
        };
      });
      return [{ book, year, fileName: bookFileName(book, year), data: await toBuffer(buildPurchaseBook(o, rows)) }];
    }
    case 'Expense Book': {
      const cats = new Map((await live<ExpenseCategory>(ctx.db, 'expense_categories', ctx.companyId)).map((c) => [c.id, c.name]));
      const pays = await live<Payment>(ctx.db, 'payments', ctx.companyId);
      const rows = docs.filter((d) => d.doc_type === 'expense').map((d) => ({
        date: d.date, expense_no: displayNumber(d), category: cats.get(d.expense_category_id ?? '') ?? '', party: d.party_id ? pName(d) : '',
        amount: m2s(d.subtotal), vat_rate: vatRateOf(d), vat: m2s(d.vat_total), round_off: m2s(d.round_off), paid: m2s(d.paid),
        payment_type: [...new Set(pays.filter((p) => p.status === 'posted' && p.allocations.some((a) => a.document_id === d.id)).flatMap((p) => p.splits.map((s) => s.mode)))].join(', '),
        note: d.notes ?? '',
      }));
      return [{ book, year, fileName: bookFileName(book, year), data: await toBuffer(buildExpenseBook(o, rows)) }];
    }
    case 'Cash Book':
    case 'Bank Book': {
      const journals = await live<JournalEntry>(ctx.db, 'journal_entries', ctx.companyId);
      const banks = await live<BankAccount>(ctx.db, 'bank_accounts', ctx.companyId);
      const targets = book === 'Cash Book' ? [{ code: AC.CASH as string, name: '' }] : banks.map((b) => ({ code: b.account_code, name: b.name }));
      const files: ExcelFile[] = [];
      for (const t of targets) {
        let opening = new Dec(0);
        const rows: { date: string; particulars: string; voucher_no: string; receipt: string; payment: string }[] = [];
        for (const e of journals.sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at))) {
          const net = sum(e.lines.filter((l) => l.account_code === t.code).map((l) => D(l.debit).minus(D(l.credit))));
          if (net.isZero()) continue;
          if (e.date < `${year}-01-01`) { opening = opening.plus(net); continue; }
          if (!e.date.startsWith(String(year))) continue;
          const src = e.source_id ? byId.get(e.source_id) : undefined;
          rows.push({ date: e.date, particulars: e.narration, voucher_no: src ? displayNumber(src) : e.number ?? '', receipt: net.isPositive() ? m2s(net) : '0', payment: net.isNegative() ? m2s(net.abs()) : '0' });
        }
        const wb = buildCashBook({ ...o, opening: m2s(opening), title: book === 'Cash Book' ? 'Cash Book' : `Bank Book – ${t.name}` }, rows);
        files.push({ book, year, fileName: bookFileName(book, year, t.name || undefined), data: await toBuffer(wb) });
      }
      return files;
    }
    case 'Stock Book': {
      const items = await live<Item>(ctx.db, 'items', ctx.companyId);
      const moves = await live<StockMovement>(ctx.db, 'stock_movements', ctx.companyId);
      const shopIds = new Set([...locs.values()].filter((l) => l.kind === 'shop').map((l) => l.id));
      const opening: Record<string, { shop: string; wh: string }> = {};
      const months: Record<string, StockBookMonth>[] = Array.from({ length: 12 }, () => ({}));
      for (const m of moves) {
        const isShop = shopIds.has(m.location_id);
        const q = D(m.qty);
        if (m.date < `${year}-01-01`) {
          const cur = opening[m.item_id] ?? { shop: '0', wh: '0' };
          if (isShop) cur.shop = D(cur.shop).plus(q).toString(); else cur.wh = D(cur.wh).plus(q).toString();
          opening[m.item_id] = cur;
        } else if (m.date.startsWith(String(year))) {
          const mi = +m.date.slice(5, 7) - 1;
          const cur = months[mi][m.item_id] ?? { shop_in: '0', shop_out: '0', wh_in: '0', wh_out: '0' };
          const k = `${isShop ? 'shop' : 'wh'}_${q.isNegative() ? 'out' : 'in'}` as keyof StockBookMonth;
          cur[k] = D(cur[k]).plus(q.abs()).toString();
          months[mi][m.item_id] = cur;
        }
      }
      const wb = buildStockBook(o, items.filter((i) => !i.is_service).map((i) => ({ id: i.id, name: i.name, design: i.design_no, colour: i.colour, unit: i.unit, low_stock: i.low_stock_level })), opening, months);
      return [{ book, year, fileName: bookFileName(book, year), data: await toBuffer(wb) }];
    }
    case 'Receivables': {
      const pays = (await live<Payment>(ctx.db, 'payments', ctx.companyId)).filter((p) => p.status === 'posted');
      const invoices = allDocs.filter((d) => d.status === 'posted' && d.doc_type === 'sale_invoice');
      const returns = allDocs.filter((d) => d.status === 'posted' && d.doc_type === 'sale_return');
      const snapshots: ReceivableRow[][] = [];
      for (let m = 0; m < 12; m++) {
        const end = `${year}-${String(m + 1).padStart(2, '0')}-${new Date(Date.UTC(year, m + 1, 0)).getUTCDate()}`;
        const rows: ReceivableRow[] = [];
        for (const inv of invoices.filter((i) => i.date <= end)) {
          const received = sum(pays.filter((p) => p.date <= end).flatMap((p) => p.allocations.filter((a) => a.document_id === inv.id).map((a) => a.amount)))
            .plus(sum(returns.filter((r) => r.date <= end && r.source_ids?.includes(inv.id)).map((r) => r.grand_total)));
          if (received.greaterThanOrEqualTo(D(inv.grand_total))) continue;
          rows.push({ party: pName(inv), invoice_no: displayNumber(inv), date: inv.date, due_date: inv.due_date, amount: m2s(fx(inv, inv.grand_total)), received: m2s(fx(inv, received.toString())) });
        }
        snapshots.push(rows);
      }
      return [{ book, year, fileName: bookFileName(book, year), data: await toBuffer(buildReceivablesBook(o, snapshots)) }];
    }
  }
}

/** Any report screen → Excel. */
export async function reportToExcel(ctx: AppContext, title: string, period: string, r: ReportResult): Promise<ExcelFile> {
  const b = await base(ctx);
  const wb = buildReportWorkbook({ company: b.company, title, period, themeColor: b.themeColor }, r.columns, r.rows);
  return { book: 'Report', year: new Date().getFullYear(), fileName: `${title} ${period.replace(/[\\/:*?"<>|]/g, '-')}.xlsx`, data: await toBuffer(wb) };
}

/** A single bill as its own sheet. */
export async function billToExcel(ctx: AppContext, doc: Document, title: string): Promise<ExcelFile> {
  const b = await base(ctx);
  const c = calcBill({ lines: doc.lines, charges: doc.charges, tax_inclusive: doc.tax_inclusive, bill_discount_type: doc.bill_discount_type, bill_discount_value: doc.bill_discount_value, round_off: { enabled: doc.round_off_enabled, to: ctx.settings.transaction.roundOff.to } });
  const party = doc.party_id ? await ctx.db.parties.get(doc.party_id) : null;
  const lines = doc.lines.map((l, i) => ({
    description: l.description, qty: l.qty, unit: l.unit, rate: l.rate,
    discount: m2s(D(c.lines[i].gross).minus(c.lines[i].taxable)), vat_rate: l.vat_category === 'standard' ? l.vat_rate : '0', taxable: m2s(c.lines[i].taxable), vat: m2s(c.lines[i].vat),
  }));
  // inclusive-rate bills: express the rate excl. VAT so the formulas reproduce the stored values
  if (doc.tax_inclusive) lines.forEach((l, i) => { l.rate = D(c.lines[i].taxable).plus(D(l.discount)).dividedBy(D(l.qty)).toDecimalPlaces(4).toString(); l.discount = m2s(D(l.rate).times(D(l.qty)).toDecimalPlaces(2).minus(c.lines[i].taxable)); });
  for (const ch of doc.charges) lines.push({ description: ch.name, qty: '1', unit: '', rate: ch.amount, discount: '0', vat_rate: ch.vat_rate, taxable: m2s(ch.amount), vat: m2s(D(ch.amount).times(D(ch.vat_rate)).dividedBy(100).toDecimalPlaces(2)) });
  const wb = buildBillWorkbook({ company: b.company, title, number: displayNumber(doc), date: doc.date, party: party?.name ?? doc.party_name ?? 'Cash Customer', trn: party?.trn ?? doc.party_trn, lines, round_off: m2s(c.round_off), paid: doc.paid, themeColor: b.themeColor });
  return { book: 'Bill', year: +doc.date.slice(0, 4), fileName: `${displayNumber(doc)}.xlsx`, data: await toBuffer(wb) };
}

export { toBaseQty };
