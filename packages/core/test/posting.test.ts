import { describe, expect, it } from 'vitest';
import {
  AC, DEFAULT_CHART, makeJournal, postDocument, postPayment, postChequeEvent, postTransfer, postLoanReceived, postLoanRepayment,
  postStockAdjustment, postOpening, reverseJournal, journalTotals, trialBalance, tbTotals, profitAndLoss, balanceSheet,
  UnbalancedJournalError, type Document, type JournalEntry, type Payment, type JournalLine, accountLedger, closingEntryLines,
} from '../src';

const now = '2026-01-01T00:00:00Z';
const meta = { company_id: 'c', created_at: now, updated_at: now, version: 1 };
function doc(p: Partial<Document>): Document {
  return {
    ...meta, id: p.id ?? 'd1', doc_type: 'sale_invoice', number: 'INV-1', date: '2026-01-10', status: 'posted', currency: 'AED', fx_rate: '1',
    tax_inclusive: false, lines: [], charges: [], bill_discount_type: 'amt', bill_discount_value: '0', round_off_enabled: false,
    subtotal: '0', vat_total: '0', round_off: '0', grand_total: '0', paid: '0', balance: '0', party_id: 'cust', ...p,
  };
}
const line = (qty: string, rate: string, extra: object = {}) => ({ id: Math.random().toString(), description: 'Chiffon', qty, unit: 'yard', rate, discount_type: 'amt' as const, discount_value: '0', vat_rate: '5', vat_category: 'standard' as const, ...extra });
const balanced = (l: JournalLine[]) => { const t = journalTotals(l); expect(t.debit.toFixed(2)).toBe(t.credit.toFixed(2)); };
const amt = (l: JournalLine[], code: string) => l.filter((x) => x.account_code === code).reduce((a, x) => a + Number(x.debit) * 100 - Number(x.credit) * 100, 0) / 100;

describe('journal posting (debits = credits)', () => {
  it('rejects unbalanced journals', () => {
    expect(() => makeJournal([{ account_code: '1100', amount: 10 }, { account_code: '4100', amount: -9 }])).toThrow(UnbalancedJournalError);
  });

  it('sale invoice: Dr debtors, Cr sales/VAT, COGS', () => {
    const j = postDocument(doc({ lines: [line('10', '20')], charges: [{ id: 'c', name: 'Delivery', amount: '15', vat_rate: '5' }], round_off_enabled: true }), { lineCosts: ['120'] });
    balanced(j);
    expect(amt(j, AC.SALES)).toBe(-200);
    expect(amt(j, AC.OTHER_INCOME)).toBe(-15);
    expect(amt(j, AC.VAT_OUTPUT)).toBe(-10.75);
    expect(amt(j, AC.DEBTORS)).toBe(226); // 225.75 rounded to 226
    expect(amt(j, AC.ROUND_OFF)).toBe(-0.25);
    expect(amt(j, AC.COGS)).toBe(120);
    expect(amt(j, AC.INVENTORY)).toBe(-120);
  });

  it('invoice from delivery challan does not move stock twice', () => {
    const j = postDocument(doc({ lines: [line('1', '100')] }), { lineCosts: ['60'], stockAlreadyMoved: true });
    expect(amt(j, AC.COGS)).toBe(0);
  });

  it('sales return reverses revenue, VAT and cost', () => {
    const j = postDocument(doc({ doc_type: 'sale_return', lines: [line('2', '50')] }), { lineCosts: ['60'] });
    balanced(j);
    expect(amt(j, AC.DEBTORS)).toBe(-105);
    expect(amt(j, AC.INVENTORY)).toBe(60);
  });

  it('GRN then purchase bill clears GRNI', () => {
    const grn = postDocument(doc({ doc_type: 'grn', party_id: 'sup', lines: [line('100', '5')] }));
    balanced(grn);
    expect(amt(grn, AC.GRNI)).toBe(-500);
    const bill = postDocument(doc({ doc_type: 'purchase_bill', party_id: 'sup', lines: [line('100', '5.10')] }), { grnValue: '500' });
    balanced(bill);
    expect(amt(bill, AC.GRNI)).toBe(500);
    expect(amt(bill, AC.INVENTORY)).toBe(10);
    expect(amt(bill, AC.VAT_INPUT)).toBe(25.5);
    expect(amt(bill, AC.CREDITORS)).toBe(-535.5);
  });

  it('foreign-currency import bill with reverse charge', () => {
    const j = postDocument(doc({ doc_type: 'purchase_bill', party_id: 'sup', currency: 'USD', fx_rate: '3.6725', reverse_charge: true, lines: [line('1000', '2', { vat_rate: '0', vat_category: 'zero' })] }), { standardVatRate: 5 });
    balanced(j);
    expect(amt(j, AC.INVENTORY)).toBe(7345);
    expect(amt(j, AC.CREDITORS)).toBe(-7345);
    expect(amt(j, AC.VAT_INPUT)).toBe(367.25);
    expect(amt(j, AC.VAT_OUTPUT)).toBe(-367.25);
  });

  it('purchase return and expense', () => {
    balanced(postDocument(doc({ doc_type: 'purchase_return', party_id: 'sup', lines: [line('3', '7')] })));
    const e = postDocument(doc({ doc_type: 'expense', party_id: null, lines: [line('1', '5000', { vat_rate: '0', vat_category: 'exempt' })] }), { expenseAccount: AC.RENT });
    balanced(e);
    expect(amt(e, AC.RENT)).toBe(5000);
    expect(amt(e, AC.ACCRUED)).toBe(-5000);
  });

  it('payments, cheques, transfers, loans, adjustments, openings', () => {
    const p: Payment = { ...meta, id: 'p', direction: 'in', number: 'R1', date: '2026-01-11', party_id: 'cust', amount: '300', status: 'posted', allocations: [],
      splits: [{ mode: 'cash', amount: '100' }, { mode: 'bank', amount: '150', account_id: 'b1' }, { mode: 'cheque', amount: '50' }] };
    const pj = postPayment(p, { b1: '1121' });
    balanced(pj);
    expect(amt(pj, AC.CHEQUES_IN_HAND)).toBe(50);
    expect(amt(pj, AC.DEBTORS)).toBe(-300);
    const bounce = postChequeEvent({ direction: 'received', amount: 50, party_id: 'cust' }, 'bounced', '1121');
    balanced(bounce);
    expect(amt(bounce, AC.DEBTORS)).toBe(50);
    balanced(postChequeEvent({ direction: 'issued', amount: 70 }, 'cleared', '1121'));
    balanced(postTransfer(AC.CASH, '1121', 1000, 5));
    balanced(postLoanReceived('1121', 50000, 'bank'));
    balanced(postLoanRepayment('1121', 2000, 350, 'bank'));
    balanced(postStockAdjustment(-42.5));
    balanced(postOpening(AC.DEBTORS, 1000, 'cust'));
    balanced(reverseJournal(pj));
  });
});

describe('trial balance, P&L, balance sheet', () => {
  const entry = (id: string, date: string, lines: JournalLine[]): JournalEntry => ({ ...meta, id, date, source_type: 't', source_id: id, narration: id, lines });
  const entries: JournalEntry[] = [
    entry('o1', '2026-01-01', postOpening(AC.CASH, 10000)),
    entry('o2', '2026-01-01', postOpening(AC.INVENTORY, 5000)),
    entry('g', '2026-01-02', postDocument(doc({ doc_type: 'purchase_bill', party_id: 'sup', lines: [line('100', '10')] }))),
    entry('s', '2026-01-03', postDocument(doc({ lines: [line('50', '30')] }), { lineCosts: ['500'] })),
    entry('e', '2026-01-04', postDocument(doc({ doc_type: 'expense', party_id: null, lines: [line('1', '200')] }), { expenseAccount: AC.ELECTRICITY })),
  ];
  const tb = trialBalance(entries, DEFAULT_CHART);

  it('trial balance balances', () => expect(tbTotals(tb).balanced).toBe(true));

  it('P&L', () => {
    const p = profitAndLoss(tb);
    expect(p.revenue.toFixed(2)).toBe('1500.00');
    expect(p.costOfSales.toFixed(2)).toBe('500.00');
    expect(p.grossProfit.toFixed(2)).toBe('1000.00');
    expect(p.totalExpenses.toFixed(2)).toBe('200.00');
    expect(p.netProfit.toFixed(2)).toBe('800.00');
  });

  it('Assets = Liabilities + Equity', () => {
    const bs = balanceSheet(tb);
    expect(bs.balanced).toBe(true);
    expect(bs.totalAssets.toFixed(2)).toBe(bs.totalLiabilities.plus(bs.totalEquity).toFixed(2));
  });

  it('ledger running balance and year-end close', () => {
    const l = accountLedger(entries, { account_codes: [AC.DEBTORS] });
    expect(l.closing.toFixed(2)).toBe('1575.00');
    const close = closingEntryLines(tb);
    const j = makeJournal(close.map((c) => ({ account_code: c.account_code, amount: c.amount })));
    balanced(j);
    const after = trialBalance([...entries, entry('close', '2026-12-31', j)], DEFAULT_CHART);
    expect(profitAndLoss(after).netProfit.toFixed(2)).toBe('0.00');
    expect(balanceSheet(after).balanced).toBe(true);
  });
});
