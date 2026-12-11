/**
 * The automatic Excel books (spec Â§5.1). One workbook per year per book, one sheet per month,
 * plus a Summary sheet whose month totals are formulas referencing the month sheets.
 */
import type ExcelJS from 'exceljs';
import { toNumber2, D, type DecStr, type MoneyInput } from '@fabricbooks/core';
import {
  addSheet, addSummarySheet, createWorkbook, cfGreen, cfOrange, cfRed, monthPeriod, MONTHS, xlDate, fmtNow, setTheme,
  type CellIn, type Col, type SheetResult,
} from './sheet';

const n = (v: MoneyInput) => (v === null || v === undefined || v === '' ? 0 : toNumber2(v));
const q = (v: MoneyInput) => (v === null || v === undefined || v === '' ? 0 : Number(D(v).toDecimalPlaces(3).toFixed(3)));
const monthOf = (iso: string) => +iso.slice(5, 7) - 1;

export interface BookOptions { company: string; year: number; themeColor?: string; creditDays?: number }

function monthlyBook<T extends { date: string }>(
  o: BookOptions, title: string, cols: Col[], data: T[], toRow: (x: T) => Record<string, CellIn>,
  summary: { key: string; header: string; type: Col['type']; mode?: 'sum' | 'last' }[],
  conditional?: (ws: ExcelJS.Worksheet, ctx: { c: (k: string) => string; first: number; last: number; totalsRow: number }) => void,
) {
  setTheme(o.themeColor);
  const wb = createWorkbook(o.company);
  const sorted = [...data].sort((a, b) => a.date.localeCompare(b.date));
  const months: SheetResult[] = MONTHS.map((m, i) =>
    addSheet(wb, {
      name: m, company: o.company, title: `${title} â€“ ${m} ${o.year}`, period: monthPeriod(o.year, i), cols,
      rows: sorted.filter((x) => +x.date.slice(0, 4) === o.year && monthOf(x.date) === i).map(toRow),
      conditional: (ws, ctx) => { if (ctx.last >= ctx.first) conditional?.(ws, ctx); },
    }),
  );
  addSummarySheet(wb, { company: o.company, title, year: o.year, months, cols: summary });
  return wb;
}

// ---------------- Sales Book ----------------
export interface SalesBookRow {
  date: string; party: string; proforma_no?: string; do_no?: string; invoice_no: string;
  amount: DecStr; vat_rate: DecStr | null; vat: DecStr; round_off: DecStr; received: DecStr; remarks?: string; location?: string; due_date?: string | null;
}

const vatCols = (amountKey: string): Col[] => [
  { key: 'vat_pct', header: 'VAT %', type: 'pct' },
  {
    key: 'vat', header: 'VAT', type: 'money', total: 'sum',
    formula: (r, c, row) => (row.vat_pct !== null && row.vat_pct !== undefined ? `ROUND(${c(amountKey)}${r}*${c('vat_pct')}${r},2)` : null),
    result: (row) => row.vat as number,
  },
  { key: 'round_off', header: 'Round Off', type: 'money', total: 'sum' },
];

export function buildSalesBook(o: BookOptions, data: SalesBookRow[]) {
  const cols: Col[] = [
    { key: 'date', header: 'Date', type: 'date' },
    { key: 'party', header: 'Party Name', type: 'text' },
    { key: 'proforma_no', header: 'Proforma No', type: 'text' },
    { key: 'do_no', header: 'Delivery Order No', type: 'text' },
    { key: 'invoice_no', header: 'Invoice No', type: 'text' },
    { key: 'amount', header: 'Invoice Amount (excl. VAT)', type: 'money', total: 'sum' },
    ...vatCols('amount'),
    { key: 'total', header: 'Invoice Total', type: 'money', total: 'sum', formula: (r, c) => `${c('amount')}${r}+${c('vat')}${r}+${c('round_off')}${r}`, result: (row) => row.total as number },
    { key: 'received', header: 'Received Amount', type: 'money', total: 'sum' },
    { key: 'balance', header: 'Balance Amount', type: 'money', total: 'sum', formula: (r, c) => `${c('total')}${r}-${c('received')}${r}`, result: (row) => row.balance as number },
    { key: 'remarks', header: 'Remarks', type: 'text' },
    { key: 'location', header: 'Location', type: 'text' },
  ];
  const days = o.creditDays ?? 30;
  return monthlyBook(o, 'Sales Book', cols, data, (x) => {
    const total = D(x.amount).plus(D(x.vat)).plus(D(x.round_off));
    return {
      date: xlDate(x.date), party: x.party, proforma_no: x.proforma_no ?? '', do_no: x.do_no ?? '', invoice_no: x.invoice_no,
      amount: n(x.amount), vat_pct: x.vat_rate === null ? null : Number(D(x.vat_rate).dividedBy(100).toString()), vat: n(x.vat), round_off: n(x.round_off),
      total: n(total), received: n(x.received), balance: n(total.minus(D(x.received))), remarks: x.remarks ?? '', location: x.location ?? '',
    };
  }, [
    { key: 'amount', header: 'Amount (excl. VAT)', type: 'money' }, { key: 'vat', header: 'VAT', type: 'money' },
    { key: 'total', header: 'Invoice Total', type: 'money' }, { key: 'received', header: 'Received', type: 'money' }, { key: 'balance', header: 'Balance', type: 'money' },
  ], (ws, { c, first, last }) => {
    const ref = `A${first}:${c('location')}${last}`;
    cfRed(ws, ref, `AND($${c('balance')}${first}>0,TODAY()-$${c('date')}${first}>${days})`);
    cfGreen(ws, ref, `AND($${c('total')}${first}>0,$${c('balance')}${first}<=0)`);
  });
}

// ---------------- Purchase Book ----------------
export interface PurchaseBookRow {
  date: string; supplier: string; po_no?: string; grn_no?: string; bill_no: string; amount: DecStr; vat_rate: DecStr | null; vat: DecStr; round_off: DecStr;
  paid: DecStr; location?: string; remarks?: string;
}
export function buildPurchaseBook(o: BookOptions, data: PurchaseBookRow[]) {
  const cols: Col[] = [
    { key: 'date', header: 'Date', type: 'date' },
    { key: 'supplier', header: 'Supplier', type: 'text' },
    { key: 'po_no', header: 'PO No', type: 'text' },
    { key: 'grn_no', header: 'GRN No', type: 'text' },
    { key: 'bill_no', header: 'Bill No', type: 'text' },
    { key: 'amount', header: 'Amount', type: 'money', total: 'sum' },
    ...vatCols('amount'),
    { key: 'total', header: 'Total', type: 'money', total: 'sum', formula: (r, c) => `${c('amount')}${r}+${c('vat')}${r}+${c('round_off')}${r}`, result: (row) => row.total as number },
    { key: 'paid', header: 'Paid', type: 'money', total: 'sum' },
    { key: 'balance', header: 'Balance', type: 'money', total: 'sum', formula: (r, c) => `${c('total')}${r}-${c('paid')}${r}`, result: (row) => row.balance as number },
    { key: 'location', header: 'Location', type: 'text' },
    { key: 'remarks', header: 'Remarks', type: 'text' },
  ];
  return monthlyBook(o, 'Purchase Book', cols, data, (x) => {
    const total = D(x.amount).plus(D(x.vat)).plus(D(x.round_off));
    return {
      date: xlDate(x.date), supplier: x.supplier, po_no: x.po_no ?? '', grn_no: x.grn_no ?? '', bill_no: x.bill_no, amount: n(x.amount),
      vat_pct: x.vat_rate === null ? null : Number(D(x.vat_rate).dividedBy(100).toString()), vat: n(x.vat), round_off: n(x.round_off),
      total: n(total), paid: n(x.paid), balance: n(total.minus(D(x.paid))), location: x.location ?? '', remarks: x.remarks ?? '',
    };
  }, [
    { key: 'amount', header: 'Amount', type: 'money' }, { key: 'vat', header: 'VAT', type: 'money' }, { key: 'total', header: 'Total', type: 'money' },
    { key: 'paid', header: 'Paid', type: 'money' }, { key: 'balance', header: 'Balance', type: 'money' },
  ], (ws, { c, first, last }) => {
    const ref = `A${first}:${c('remarks')}${last}`;
    cfRed(ws, ref, `AND($${c('balance')}${first}>0,TODAY()-$${c('date')}${first}>${o.creditDays ?? 30})`);
    cfGreen(ws, ref, `AND($${c('total')}${first}>0,$${c('balance')}${first}<=0)`);
  });
}

// ---------------- Expense Book ----------------
export interface ExpenseBookRow { date: string; expense_no: string; category: string; party?: string; amount: DecStr; vat_rate: DecStr | null; vat: DecStr; round_off: DecStr; paid: DecStr; payment_type?: string; note?: string }
export function buildExpenseBook(o: BookOptions, data: ExpenseBookRow[]) {
  const cols: Col[] = [
    { key: 'date', header: 'Date', type: 'date' },
    { key: 'expense_no', header: 'Expense No', type: 'text' },
    { key: 'category', header: 'Category', type: 'text' },
    { key: 'party', header: 'Party', type: 'text' },
    { key: 'amount', header: 'Amount', type: 'money', total: 'sum' },
    ...vatCols('amount'),
    { key: 'total', header: 'Total', type: 'money', total: 'sum', formula: (r, c) => `${c('amount')}${r}+${c('vat')}${r}+${c('round_off')}${r}`, result: (row) => row.total as number },
    { key: 'paid', header: 'Paid', type: 'money', total: 'sum' },
    { key: 'balance', header: 'Balance', type: 'money', total: 'sum', formula: (r, c) => `${c('total')}${r}-${c('paid')}${r}`, result: (row) => row.balance as number },
    { key: 'payment_type', header: 'Payment Type', type: 'text' },
    { key: 'note', header: 'Note', type: 'text' },
  ];
  return monthlyBook(o, 'Expense Book', cols, data, (x) => {
    const total = D(x.amount).plus(D(x.vat)).plus(D(x.round_off));
    return {
      date: xlDate(x.date), expense_no: x.expense_no, category: x.category, party: x.party ?? '', amount: n(x.amount),
      vat_pct: x.vat_rate === null ? null : Number(D(x.vat_rate).dividedBy(100).toString()), vat: n(x.vat), round_off: n(x.round_off),
      total: n(total), paid: n(x.paid), balance: n(total.minus(D(x.paid))), payment_type: x.payment_type ?? '', note: x.note ?? '',
    };
  }, [
    { key: 'amount', header: 'Amount', type: 'money' }, { key: 'vat', header: 'VAT', type: 'money' }, { key: 'total', header: 'Total', type: 'money' },
    { key: 'paid', header: 'Paid', type: 'money' }, { key: 'balance', header: 'Balance', type: 'money' },
  ], (ws, { c, first, last }) => {
    cfGreen(ws, `A${first}:${c('note')}${last}`, `AND($${c('total')}${first}>0,$${c('balance')}${first}<=0)`);
  });
}

// ---------------- Cash Book / Bank Book ----------------
export interface CashBookRow { date: string; particulars: string; voucher_no: string; receipt: DecStr; payment: DecStr }

/** Running balance is a live formula; each month's opening refers to the previous month's closing. */
export function buildCashBook(o: BookOptions & { opening: DecStr; title?: string }, data: CashBookRow[]) {
  setTheme(o.themeColor);
  const title = o.title ?? 'Cash Book';
  const wb = createWorkbook(o.company);
  const cols: Col[] = [
    { key: 'date', header: 'Date', type: 'date' },
    { key: 'particulars', header: 'Particulars', type: 'text' },
    { key: 'voucher_no', header: 'Voucher No', type: 'text' },
    { key: 'receipt', header: 'Receipt', type: 'money', total: 'sum' },
    { key: 'payment', header: 'Payment', type: 'money', total: 'sum' },
    {
      key: 'balance', header: 'Running Balance', type: 'money', total: 'last',
      formula: (r, c, row, idx) => (idx === 0 ? (row.prevRef as string | undefined) ?? null : `${c('balance')}${r - 1}+${c('receipt')}${r}-${c('payment')}${r}`),
      result: (row) => row.balance as number,
    },
  ];
  const sorted = [...data].filter((x) => +x.date.slice(0, 4) === o.year).sort((a, b) => a.date.localeCompare(b.date));
  let running = D(o.opening);
  const months: SheetResult[] = [];
  MONTHS.forEach((m, i) => {
    const prev = months[i - 1];
    const rows: Record<string, CellIn>[] = [{
      date: xlDate(`${o.year}-${String(i + 1).padStart(2, '0')}-01`), particulars: 'Opening Balance', voucher_no: '', receipt: 0, payment: 0,
      balance: n(running), prevRef: prev ? `'${prev.ws.name}'!${prev.letter('balance')}${prev.last}` : undefined,
    }];
    for (const x of sorted.filter((x) => monthOf(x.date) === i)) {
      running = running.plus(D(x.receipt)).minus(D(x.payment));
      rows.push({ date: xlDate(x.date), particulars: x.particulars, voucher_no: x.voucher_no, receipt: n(x.receipt), payment: n(x.payment), balance: n(running) });
    }
    months.push(addSheet(wb, { name: m, company: o.company, title: `${title} â€“ ${m} ${o.year}`, period: monthPeriod(o.year, i), cols, rows, totalsLabel: 'TOTAL / CLOSING', landscape: false }));
  });
  addSummarySheet(wb, {
    company: o.company, title, year: o.year, months,
    cols: [{ key: 'receipt', header: 'Receipts', type: 'money' }, { key: 'payment', header: 'Payments', type: 'money' }, { key: 'balance', header: 'Closing Balance', type: 'money', mode: 'last' }],
  });
  return wb;
}

// ---------------- Stock Book ----------------
export interface StockBookItem { id: string; name: string; design?: string; colour?: string; unit: string; low_stock?: DecStr }
export interface StockBookMonth { shop_in: DecStr; shop_out: DecStr; wh_in: DecStr; wh_out: DecStr }

export function buildStockBook(
  o: BookOptions,
  items: StockBookItem[],
  opening: Record<string, { shop: DecStr; wh: DecStr }>, // at 1 Jan
  months: Record<string, StockBookMonth>[], // index 0..11, by item id
) {
  setTheme(o.themeColor);
  const wb = createWorkbook(o.company);
  const cols: Col[] = [
    { key: 'item', header: 'Item', type: 'text' },
    { key: 'design', header: 'Design', type: 'text' },
    { key: 'colour', header: 'Colour', type: 'text' },
    { key: 'unit', header: 'Unit', type: 'text' },
    { key: 'shop_open', header: 'Shop Opening', type: 'qty', total: 'sum', formula: (_r, _c, row) => (row.prevShop as string) ?? null, result: (row) => row.shop_open as number },
    { key: 'shop_in', header: 'Shop In', type: 'qty', total: 'sum' },
    { key: 'shop_out', header: 'Shop Out', type: 'qty', total: 'sum' },
    { key: 'shop_close', header: 'Shop Closing', type: 'qty', total: 'sum', formula: (r, c) => `${c('shop_open')}${r}+${c('shop_in')}${r}-${c('shop_out')}${r}`, result: (row) => row.shop_close as number },
    { key: 'wh_open', header: 'Warehouse Opening', type: 'qty', total: 'sum', formula: (_r, _c, row) => (row.prevWh as string) ?? null, result: (row) => row.wh_open as number },
    { key: 'wh_in', header: 'Warehouse In', type: 'qty', total: 'sum' },
    { key: 'wh_out', header: 'Warehouse Out', type: 'qty', total: 'sum' },
    { key: 'wh_close', header: 'Warehouse Closing', type: 'qty', total: 'sum', formula: (r, c) => `${c('wh_open')}${r}+${c('wh_in')}${r}-${c('wh_out')}${r}`, result: (row) => row.wh_close as number },
    { key: 't_open', header: 'Total Opening', type: 'qty', total: 'sum', formula: (r, c) => `${c('shop_open')}${r}+${c('wh_open')}${r}`, result: (row) => row.t_open as number },
    { key: 't_in', header: 'Total In', type: 'qty', total: 'sum', formula: (r, c) => `${c('shop_in')}${r}+${c('wh_in')}${r}`, result: (row) => row.t_in as number },
    { key: 't_out', header: 'Total Out', type: 'qty', total: 'sum', formula: (r, c) => `${c('shop_out')}${r}+${c('wh_out')}${r}`, result: (row) => row.t_out as number },
    { key: 't_close', header: 'Total Closing', type: 'qty', total: 'sum', formula: (r, c) => `${c('shop_close')}${r}+${c('wh_close')}${r}`, result: (row) => row.t_close as number },
    { key: 'low', header: 'Low Stock Level', type: 'qty' },
  ];
  const sortedItems = [...items].sort((a, b) => a.name.localeCompare(b.name) || (a.design ?? '').localeCompare(b.design ?? '') || (a.colour ?? '').localeCompare(b.colour ?? ''));
  const state = new Map(sortedItems.map((it) => [it.id, { shop: D(opening[it.id]?.shop), wh: D(opening[it.id]?.wh) }]));
  const results: SheetResult[] = [];
  MONTHS.forEach((m, i) => {
    const prev = results[i - 1];
    const rows = sortedItems.map((it, idx) => {
      const s = state.get(it.id)!;
      const mv = months[i]?.[it.id] ?? { shop_in: '0', shop_out: '0', wh_in: '0', wh_out: '0' };
      const shopClose = s.shop.plus(D(mv.shop_in)).minus(D(mv.shop_out));
      const whClose = s.wh.plus(D(mv.wh_in)).minus(D(mv.wh_out));
      const r = prev ? prev.first + idx : 0;
      const row: Record<string, CellIn> = {
        item: it.name, design: it.design ?? '', colour: it.colour ?? '', unit: it.unit,
        shop_open: q(s.shop.toString()), shop_in: q(mv.shop_in), shop_out: q(mv.shop_out), shop_close: q(shopClose.toString()),
        wh_open: q(s.wh.toString()), wh_in: q(mv.wh_in), wh_out: q(mv.wh_out), wh_close: q(whClose.toString()),
        t_open: q(s.shop.plus(s.wh).toString()), t_in: q(D(mv.shop_in).plus(D(mv.wh_in)).toString()), t_out: q(D(mv.shop_out).plus(D(mv.wh_out)).toString()),
        t_close: q(shopClose.plus(whClose).toString()), low: q(it.low_stock ?? 0),
        prevShop: prev ? `'${prev.ws.name}'!${prev.letter('shop_close')}${r}` : undefined,
        prevWh: prev ? `'${prev.ws.name}'!${prev.letter('wh_close')}${r}` : undefined,
      };
      state.set(it.id, { shop: shopClose, wh: whClose });
      return row;
    });
    results.push(addSheet(wb, {
      name: m, company: o.company, title: `Stock Book â€“ ${m} ${o.year}`, period: monthPeriod(o.year, i), cols, rows, landscape: true,
      conditional: (ws, { c, first, last }) => {
        if (last >= first) cfOrange(ws, `A${first}:${c('low')}${last}`, `AND($${c('low')}${first}>0,$${c('t_close')}${first}<=$${c('low')}${first})`);
      },
    }));
  });
  addSummarySheet(wb, {
    company: o.company, title: 'Stock Book', year: o.year, months: results,
    cols: [{ key: 't_in', header: 'Total In', type: 'qty' }, { key: 't_out', header: 'Total Out', type: 'qty' }, { key: 't_close', header: 'Closing Stock', type: 'qty', mode: 'last' }],
  });
  return wb;
}

// ---------------- Receivables ----------------
export interface ReceivableRow { party: string; invoice_no: string; date: string; due_date?: string | null; amount: DecStr; received: DecStr }

/** monthly snapshots: rows open at the end of each month (caller supplies the snapshot per month). */
export function buildReceivablesBook(o: BookOptions, snapshots: ReceivableRow[][]) {
  setTheme(o.themeColor);
  const wb = createWorkbook(o.company);
  const results: SheetResult[] = [];
  MONTHS.forEach((m, i) => {
    const endDay = new Date(Date.UTC(o.year, i + 1, 0)).getUTCDate();
    const asOf = `MIN(TODAY(),DATE(${o.year},${i + 1},${endDay}))`;
    const asOfIso = `${o.year}-${String(i + 1).padStart(2, '0')}-${endDay}`;
    const cols: Col[] = [
      { key: 'party', header: 'Party', type: 'text' },
      { key: 'invoice_no', header: 'Invoice No', type: 'text' },
      { key: 'date', header: 'Date', type: 'date' },
      { key: 'due_date', header: 'Due Date', type: 'date' },
      { key: 'amount', header: 'Amount', type: 'money', total: 'sum' },
      { key: 'received', header: 'Received', type: 'money', total: 'sum' },
      { key: 'balance', header: 'Balance', type: 'money', total: 'sum', formula: (r, c) => `${c('amount')}${r}-${c('received')}${r}`, result: (row) => row.balance as number },
      { key: 'overdue', header: 'Days Overdue', type: 'int', formula: (r, c) => `MAX(0,${asOf}-${c('due_date')}${r})`, result: (row) => row.overdue as number },
      { key: 'bucket', header: 'Ageing Bucket', type: 'text', formula: (r, c) => `IF(${asOf}-${c('date')}${r}<=30,"0-30",IF(${asOf}-${c('date')}${r}<=60,"31-60",IF(${asOf}-${c('date')}${r}<=90,"61-90","90+")))`, result: (row) => row.bucket as string },
    ];
    const rows = (snapshots[i] ?? []).map((x) => {
      const due = x.due_date ?? x.date;
      const days = Math.max(0, Math.round((Date.parse(asOfIso) - Date.parse(due)) / 86400000));
      const age = Math.round((Date.parse(asOfIso) - Date.parse(x.date)) / 86400000);
      return {
        party: x.party, invoice_no: x.invoice_no, date: xlDate(x.date), due_date: xlDate(due), amount: n(x.amount), received: n(x.received),
        balance: n(D(x.amount).minus(D(x.received))), overdue: days, bucket: age <= 30 ? '0-30' : age <= 60 ? '31-60' : age <= 90 ? '61-90' : '90+',
      };
    });
    results.push(addSheet(wb, {
      name: m, company: o.company, title: `Receivables â€“ as at ${endDay} ${m} ${o.year}`, period: monthPeriod(o.year, i), cols, rows,
      conditional: (ws, { c, first, last }) => {
        if (last < first) return;
        const ref = `A${first}:${c('bucket')}${last}`;
        cfRed(ws, ref, `AND($${c('balance')}${first}>0,$${c('overdue')}${first}>0)`);
        cfGreen(ws, ref, `AND($${c('amount')}${first}>0,$${c('balance')}${first}<=0)`);
      },
    }));
  });
  addSummarySheet(wb, { company: o.company, title: 'Receivables', year: o.year, months: results, cols: [{ key: 'balance', header: 'Outstanding at Month End', type: 'money' }] });
  return wb;
}

// ---------------- Single report & single bill ----------------
export interface ReportColumn { key: string; header: string; type: Col['type']; total?: boolean }

/** Any on-screen report â†’ one formatted sheet with a SUM totals row. */
export function buildReportWorkbook(o: { company: string; title: string; period: string; themeColor?: string; sheetName?: string }, columns: ReportColumn[], rows: Record<string, string | number | null>[]) {
  setTheme(o.themeColor);
  const wb = createWorkbook(o.company);
  const cols: Col[] = columns.map((c) => ({ key: c.key, header: c.header, type: c.type, total: c.total ? 'sum' : undefined }));
  addSheet(wb, {
    name: (o.sheetName ?? o.title).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), company: o.company, title: o.title, period: `${o.period}   |   Generated: ${fmtNow()}`, cols,
    rows: rows.map((r) => Object.fromEntries(columns.map((c) => {
      const v = r[c.key];
      if (c.type === 'date') return [c.key, typeof v === 'string' ? xlDate(v) : null];
      if (c.type === 'money') return [c.key, v === null || v === '' || v === undefined ? null : n(v as string)];
      if (c.type === 'qty') return [c.key, v === null || v === '' || v === undefined ? null : q(v as string)];
      if (c.type === 'pct') return [c.key, v === null || v === undefined ? null : Number(D(v).dividedBy(100).toString())];
      return [c.key, v ?? ''];
    }))),
  });
  return wb;
}

export interface BillSheetLine { description: string; qty: DecStr; unit: string; rate: DecStr; discount: DecStr; vat_rate: DecStr; taxable: DecStr; vat: DecStr }
export interface BillSheetInput { company: string; title: string; number: string; date: string; party: string; trn?: string; lines: BillSheetLine[]; round_off: DecStr; paid: DecStr; themeColor?: string }

/** A single bill as its own sheet with live line formulas. */
export function buildBillWorkbook(b: BillSheetInput) {
  setTheme(b.themeColor);
  const wb = createWorkbook(b.company);
  const cols: Col[] = [
    { key: 'no', header: '#', type: 'int' },
    { key: 'description', header: 'Description', type: 'text' },
    { key: 'qty', header: 'Qty', type: 'qty', total: 'sum' },
    { key: 'unit', header: 'Unit', type: 'text' },
    { key: 'rate', header: 'Rate', type: 'money' },
    { key: 'discount', header: 'Discount', type: 'money', total: 'sum' },
    { key: 'taxable', header: 'Taxable Amount', type: 'money', total: 'sum', formula: (r, c) => `ROUND(${c('qty')}${r}*${c('rate')}${r},2)-${c('discount')}${r}`, result: (row) => row.taxable as number },
    { key: 'vat_pct', header: 'VAT %', type: 'pct' },
    { key: 'vat', header: 'VAT', type: 'money', total: 'sum', formula: (r, c) => `ROUND(${c('taxable')}${r}*${c('vat_pct')}${r},2)`, result: (row) => row.vat as number },
    { key: 'total', header: 'Line Total', type: 'money', total: 'sum', formula: (r, c) => `${c('taxable')}${r}+${c('vat')}${r}`, result: (row) => row.total as number },
  ];
  const res = addSheet(wb, {
    name: b.number.replace(/[\\/?*[\]:]/g, '-').slice(0, 31), company: b.company, title: `${b.title} ${b.number}`,
    period: `Date: ${b.date.slice(8, 10)}/${b.date.slice(5, 7)}/${b.date.slice(0, 4)}   |   Party: ${b.party}${b.trn ? `   |   TRN: ${b.trn}` : ''}`,
    cols,
    rows: b.lines.map((l, i) => ({
      no: i + 1, description: l.description, qty: q(l.qty), unit: l.unit, rate: n(l.rate), discount: n(l.discount),
      taxable: n(l.taxable), vat_pct: Number(D(l.vat_rate).dividedBy(100).toString()), vat: n(l.vat), total: n(D(l.taxable).plus(D(l.vat))),
    })),
    landscape: false,
  });
  const { ws, totalsRow, letter } = res;
  const lc = letter('total');
  const lbl = letter('vat');
  const extra: [string, string, number][] = [
    ['Round Off', `${n(b.round_off)}`, n(b.round_off)],
    ['Grand Total', `${lc}${totalsRow}+${lc}${totalsRow + 1}`, n(D(b.lines.reduce((a, l) => a.plus(D(l.taxable)).plus(D(l.vat)), D(0))).plus(D(b.round_off)))],
    ['Paid', `${n(b.paid)}`, n(b.paid)],
    ['Balance Due', `${lc}${totalsRow + 2}-${lc}${totalsRow + 3}`, 0],
  ];
  extra[3][2] = Math.round(extra[1][2] * 100 - extra[2][2] * 100) / 100;
  extra.forEach(([label, f, result], i) => {
    const r = totalsRow + 1 + i;
    ws.getCell(`${lbl}${r}`).value = label;
    ws.getCell(`${lbl}${r}`).font = { name: 'Calibri', size: 11, bold: true };
    const cell = ws.getCell(`${lc}${r}`);
    cell.value = /^[A-Z]+\d+/.test(f) ? ({ formula: f, result } as ExcelJS.CellFormulaValue) : result;
    cell.numFmt = '"AED" #,##0.00';
    cell.font = { name: 'Calibri', size: 11, bold: label === 'Grand Total' || label === 'Balance Due' };
    cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  });
  return wb;
}

/** Serialise to a Uint8Array (works in browser, Electron and Node). */
export async function toBuffer(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

export const bookFileName = (book: string, year: number, suffix = '') => `${book} ${year}${suffix ? ' - ' + suffix : ''}.xlsx`;
