/**
 * Automatic double-entry posting. THE single place where business events become journals.
 * Every function returns balanced JournalLine[]; `makeJournal` throws if debits ≠ credits.
 */
import { AC } from './accounts';
import { calcBill } from './calc';
import { D, Dec, r2, sum, m2s, type MoneyInput } from './money';
import type { Decimal } from './money';
import type { Document, JournalLine, Payment, PaymentMode } from './types';

export class UnbalancedJournalError extends Error {
  constructor(public debit: string, public credit: string, public context: string) {
    super(`Unbalanced journal (${context}): debit ${debit} ≠ credit ${credit}`);
  }
}

export interface RawLine { account_code: string; amount: MoneyInput; party_id?: string | null; memo?: string }

/**
 * Build journal lines from signed amounts: positive = debit, negative = credit.
 * Zero lines are dropped, lines with the same account+party are merged.
 */
export function makeJournal(raw: RawLine[], context = 'journal'): JournalLine[] {
  const merged = new Map<string, { account_code: string; party_id: string | null; amount: Decimal; memo?: string }>();
  for (const l of raw) {
    const amt = r2(l.amount);
    if (amt.isZero()) continue;
    const key = `${l.account_code}|${l.party_id ?? ''}`;
    const cur = merged.get(key) ?? { account_code: l.account_code, party_id: l.party_id ?? null, amount: new Dec(0), memo: l.memo };
    cur.amount = cur.amount.plus(amt);
    merged.set(key, cur);
  }
  const lines: JournalLine[] = [];
  for (const m of merged.values()) {
    if (m.amount.isZero()) continue;
    lines.push({
      account_code: m.account_code,
      party_id: m.party_id,
      debit: m.amount.isPositive() ? m2s(m.amount) : '0.00',
      credit: m.amount.isNegative() ? m2s(m.amount.abs()) : '0.00',
      memo: m.memo,
    });
  }
  assertBalanced(lines, context);
  return lines;
}

export function journalTotals(lines: JournalLine[]) {
  return { debit: sum(lines.map((l) => l.debit)), credit: sum(lines.map((l) => l.credit)) };
}

export function assertBalanced(lines: JournalLine[], context = 'journal') {
  const { debit, credit } = journalTotals(lines);
  if (!debit.equals(credit)) throw new UnbalancedJournalError(debit.toFixed(2), credit.toFixed(2), context);
}

/** Totals of a document in AED (document currency × fx_rate). */
export function docTotalsAED(doc: Pick<Document, 'lines' | 'charges' | 'tax_inclusive' | 'bill_discount_type' | 'bill_discount_value' | 'round_off_enabled' | 'fx_rate'>, roundTo: MoneyInput = 1) {
  const r = calcBill({
    lines: doc.lines,
    charges: doc.charges,
    tax_inclusive: doc.tax_inclusive,
    bill_discount_type: doc.bill_discount_type,
    bill_discount_value: doc.bill_discount_value,
    round_off: { enabled: doc.round_off_enabled, to: roundTo },
  });
  const fx = D(doc.fx_rate || 1);
  const c = (v: Decimal) => r2(v.times(fx));
  return {
    calc: r,
    linesTaxable: c(r.lines_taxable),
    chargesTaxable: c(r.charges_taxable),
    vat: c(r.vat_total),
    roundOff: c(r.round_off),
    grand: c(r.grand_total),
    lineTaxables: r.lines.map((l) => c(l.taxable)),
  };
}

export interface PostingContext {
  /** COGS per line (AED), required for stock-out documents. */
  lineCosts?: MoneyInput[];
  /** Sale invoice created from a delivery challan: stock & COGS already posted. */
  stockAlreadyMoved?: boolean;
  /** Purchase bill created from GRN(s): the GRN value to clear from GRNI. */
  grnValue?: MoneyInput;
  /** Expense account per line (falls back to category account). */
  expenseAccount?: string;
  /** Standard VAT rate for reverse-charge self-assessment. */
  standardVatRate?: MoneyInput;
  roundTo?: MoneyInput;
}

/** Party control account side for the grand total, balancing all other lines exactly. */
function balanceWith(raw: RawLine[], account_code: string, party_id: string | null | undefined, memo?: string): RawLine[] {
  const net = sum(raw.map((l) => r2(l.amount)));
  return [...raw, { account_code, party_id, amount: net.negated(), memo }];
}

export function postDocument(doc: Document, ctx: PostingContext = {}): JournalLine[] {
  const t = docTotalsAED(doc, ctx.roundTo);
  const party = doc.party_id ?? null;
  const costTotal = sum(ctx.lineCosts ?? []);
  const ctxName = `${doc.doc_type} ${doc.number ?? doc.temp_number ?? doc.id}`;
  let raw: RawLine[] = [];

  switch (doc.doc_type) {
    case 'sale_invoice': {
      raw = [
        { account_code: AC.SALES, amount: t.linesTaxable.negated() },
        { account_code: AC.OTHER_INCOME, amount: t.chargesTaxable.negated() },
        { account_code: AC.VAT_OUTPUT, amount: t.vat.negated() },
        { account_code: AC.ROUND_OFF, amount: t.roundOff.negated() },
      ];
      raw = balanceWith(raw, AC.DEBTORS, party, 'Invoice total');
      if (!ctx.stockAlreadyMoved && !costTotal.isZero()) {
        raw.push({ account_code: AC.COGS, amount: costTotal }, { account_code: AC.INVENTORY, amount: costTotal.negated() });
      }
      break;
    }
    case 'sale_return': {
      raw = [
        { account_code: AC.SALES_RETURNS, amount: t.linesTaxable },
        { account_code: AC.OTHER_INCOME, amount: t.chargesTaxable },
        { account_code: AC.VAT_OUTPUT, amount: t.vat },
        { account_code: AC.ROUND_OFF, amount: t.roundOff },
      ];
      raw = balanceWith(raw, AC.DEBTORS, party, 'Credit note');
      if (!costTotal.isZero()) {
        raw.push({ account_code: AC.INVENTORY, amount: costTotal }, { account_code: AC.COGS, amount: costTotal.negated() });
      }
      break;
    }
    case 'delivery_challan': {
      if (!costTotal.isZero()) raw = [{ account_code: AC.COGS, amount: costTotal }, { account_code: AC.INVENTORY, amount: costTotal.negated() }];
      break;
    }
    case 'grn': {
      const value = t.linesTaxable.plus(t.chargesTaxable);
      raw = [{ account_code: AC.INVENTORY, amount: value }, { account_code: AC.GRNI, amount: value.negated(), party_id: party }];
      break;
    }
    case 'purchase_bill': {
      const goods = t.linesTaxable.plus(t.chargesTaxable);
      if (ctx.grnValue !== undefined) {
        const grn = r2(ctx.grnValue);
        raw.push({ account_code: AC.GRNI, amount: grn, party_id: party }, { account_code: AC.INVENTORY, amount: goods.minus(grn), memo: 'Price difference vs GRN' });
      } else {
        raw.push({ account_code: AC.INVENTORY, amount: goods });
      }
      raw.push({ account_code: AC.VAT_INPUT, amount: t.vat }, { account_code: AC.ROUND_OFF, amount: t.roundOff });
      if (doc.reverse_charge) {
        const rcVat = r2(t.linesTaxable.plus(t.chargesTaxable).times(D(ctx.standardVatRate ?? 5)).dividedBy(100));
        raw.push(
          { account_code: AC.VAT_INPUT, amount: rcVat, memo: 'Reverse charge (import)' },
          { account_code: AC.VAT_OUTPUT, amount: rcVat.negated(), memo: 'Reverse charge (import)' },
        );
        // reverse charge lines net to zero → creditors = goods + vat + roundoff only
        raw = balanceWith(raw, AC.CREDITORS, party, 'Bill total');
      } else {
        raw = balanceWith(raw, AC.CREDITORS, party, 'Bill total');
      }
      break;
    }
    case 'purchase_return': {
      raw = [
        { account_code: AC.INVENTORY, amount: t.linesTaxable.plus(t.chargesTaxable).negated() },
        { account_code: AC.VAT_INPUT, amount: t.vat.negated() },
        { account_code: AC.ROUND_OFF, amount: t.roundOff.negated() },
      ];
      raw = balanceWith(raw, AC.CREDITORS, party, 'Debit note');
      break;
    }
    case 'expense': {
      const acct = ctx.expenseAccount ?? AC.MISC;
      doc.lines.forEach((l, i) => raw.push({ account_code: l.account_code || acct, amount: t.lineTaxables[i] }));
      raw.push(
        { account_code: acct, amount: t.chargesTaxable },
        { account_code: AC.VAT_INPUT, amount: t.vat },
        { account_code: AC.ROUND_OFF, amount: t.roundOff },
      );
      raw = balanceWith(raw, party ? AC.CREDITORS : AC.ACCRUED, party, 'Expense total');
      break;
    }
    default:
      return []; // estimates, proformas, orders, POs do not post
  }
  return makeJournal(raw, ctxName);
}

/** Reversal of an existing journal (used when a posted document is cancelled or revised). */
export function reverseJournal(lines: JournalLine[]): JournalLine[] {
  return lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit, memo: `Reversal${l.memo ? ': ' + l.memo : ''}` }));
}

/** Account for a payment split. */
export function paymentModeAccount(mode: PaymentMode, direction: 'in' | 'out', bankAccountCode?: string | null): string {
  if (mode === 'cash') return AC.CASH;
  if (mode === 'cheque') return direction === 'in' ? AC.CHEQUES_IN_HAND : AC.PDC_PAYABLE;
  return bankAccountCode || AC.BANK_PARENT; // bank transfer & card settle to a bank account
}

/**
 * Payment In: Dr Cash/Bank/Cheques in hand, Cr Debtors.
 * Payment Out: Dr Creditors (or Accrued Expenses if no party), Cr Cash/Bank/PDC issued.
 */
export function postPayment(p: Payment, bankCodes: Record<string, string> = {}, opts: { counterAccount?: string } = {}): JournalLine[] {
  const raw: RawLine[] = [];
  for (const s of p.splits) {
    const acct = paymentModeAccount(s.mode, p.direction, s.account_id ? bankCodes[s.account_id] : null);
    const amt = r2(s.amount);
    raw.push({ account_code: acct, amount: p.direction === 'in' ? amt : amt.negated(), memo: s.reference });
  }
  const counter = opts.counterAccount ?? (p.direction === 'in' ? AC.DEBTORS : p.party_id ? AC.CREDITORS : AC.ACCRUED);
  return makeJournal(balanceWith(raw, counter, p.party_id), `payment ${p.number ?? p.temp_number ?? p.id}`);
}

export type ChequeEvent = 'cleared' | 'bounced' | 'bounced_after_clear';
/** Cheque status changes. Received cheques sit in 1130 until cleared; issued in 2120. */
export function postChequeEvent(
  c: { direction: 'received' | 'issued'; amount: MoneyInput; party_id?: string | null },
  event: ChequeEvent,
  bankCode: string,
): JournalLine[] {
  const a = r2(c.amount);
  const p = c.party_id ?? null;
  let raw: RawLine[] = [];
  if (c.direction === 'received') {
    if (event === 'cleared') raw = [{ account_code: bankCode, amount: a }, { account_code: AC.CHEQUES_IN_HAND, amount: a.negated() }];
    if (event === 'bounced') raw = [{ account_code: AC.DEBTORS, amount: a, party_id: p, memo: 'Cheque bounced' }, { account_code: AC.CHEQUES_IN_HAND, amount: a.negated() }];
    if (event === 'bounced_after_clear') raw = [{ account_code: AC.DEBTORS, amount: a, party_id: p, memo: 'Cheque bounced' }, { account_code: bankCode, amount: a.negated() }];
  } else {
    if (event === 'cleared') raw = [{ account_code: AC.PDC_PAYABLE, amount: a }, { account_code: bankCode, amount: a.negated() }];
    if (event === 'bounced') raw = [{ account_code: AC.PDC_PAYABLE, amount: a }, { account_code: AC.CREDITORS, amount: a.negated(), party_id: p, memo: 'Cheque bounced' }];
    if (event === 'bounced_after_clear') raw = [{ account_code: bankCode, amount: a }, { account_code: AC.CREDITORS, amount: a.negated(), party_id: p }];
  }
  return makeJournal(raw, `cheque ${event}`);
}

/** Cash ↔ bank, bank ↔ bank. */
export function postTransfer(fromCode: string, toCode: string, amount: MoneyInput, charges: MoneyInput = 0): JournalLine[] {
  const a = r2(amount);
  const ch = r2(charges);
  return makeJournal([
    { account_code: toCode, amount: a },
    { account_code: AC.BANK_CHARGES, amount: ch },
    { account_code: fromCode, amount: a.plus(ch).negated() },
  ], 'transfer');
}

export function postLoanReceived(cashOrBankCode: string, amount: MoneyInput, loanParty?: string | null): JournalLine[] {
  const a = r2(amount);
  return makeJournal([{ account_code: cashOrBankCode, amount: a }, { account_code: AC.LOANS, amount: a.negated(), party_id: loanParty }], 'loan received');
}

export function postLoanRepayment(cashOrBankCode: string, principal: MoneyInput, interest: MoneyInput, loanParty?: string | null): JournalLine[] {
  const p = r2(principal);
  const i = r2(interest);
  return makeJournal([
    { account_code: AC.LOANS, amount: p, party_id: loanParty },
    { account_code: AC.INTEREST, amount: i },
    { account_code: cashOrBankCode, amount: p.plus(i).negated() },
  ], 'loan repayment');
}

/** Stock count adjustment / write-off. valueDelta > 0 = gain, < 0 = loss. */
export function postStockAdjustment(valueDelta: MoneyInput): JournalLine[] {
  const v = r2(valueDelta);
  return makeJournal([{ account_code: AC.INVENTORY, amount: v }, { account_code: AC.STOCK_LOSS, amount: v.negated() }], 'stock adjustment');
}

/** Opening balances against Opening Balance Equity. */
export function postOpening(account_code: string, amount: MoneyInput, party_id?: string | null): JournalLine[] {
  const a = r2(amount);
  return makeJournal([{ account_code, amount: a, party_id }, { account_code: AC.OPENING_EQUITY, amount: a.negated() }], 'opening balance');
}

/** Import costing extra charges (duty, freight, clearing) capitalised into inventory. */
export function postLandedCharges(charges: { amount: MoneyInput; credit_account: string; party_id?: string | null }[]): JournalLine[] {
  const raw: RawLine[] = [];
  for (const c of charges) {
    raw.push({ account_code: AC.INVENTORY, amount: r2(c.amount) }, { account_code: c.credit_account, amount: r2(c.amount).negated(), party_id: c.party_id });
  }
  return makeJournal(raw, 'landed cost');
}
