import { AC, D, Dec, m2s, postTransfer, postLoanReceived, postLoanRepayment, makeJournal, type Decimal } from '@fabricbooks/core';
import { put, tx, uuid, type AppContext } from '../context';
import type { CashTransfer, Loan, LoanTxn } from '../schema';
import { postJournal, reverseSourceJournals } from './ledger';
import { nextLocalNumber } from './stock';

/** Balance of a GL account (debit − credit), optionally up to a date. */
export async function accountBalance(ctx: AppContext, code: string, asOf?: string, partyId?: string): Promise<Decimal> {
  const entries = await ctx.db.journal_entries.where('company_id').equals(ctx.companyId).toArray();
  let b = new Dec(0);
  for (const e of entries) {
    if (e.deleted_at || (asOf && e.date > asOf)) continue;
    for (const l of e.lines) if (l.account_code === code && (!partyId || l.party_id === partyId)) b = b.plus(D(l.debit)).minus(D(l.credit));
  }
  return b;
}

export async function cashAndBankBalances(ctx: AppContext) {
  const banks = (await ctx.db.bank_accounts.where('company_id').equals(ctx.companyId).toArray()).filter((b) => !b.deleted_at);
  const entries = await ctx.db.journal_entries.where('company_id').equals(ctx.companyId).toArray();
  const bal = new Map<string, Decimal>();
  for (const e of entries) {
    if (e.deleted_at) continue;
    for (const l of e.lines) bal.set(l.account_code, (bal.get(l.account_code) ?? new Dec(0)).plus(D(l.debit)).minus(D(l.credit)));
  }
  return {
    cash: bal.get(AC.CASH) ?? new Dec(0),
    chequesInHand: bal.get(AC.CHEQUES_IN_HAND) ?? new Dec(0),
    banks: banks.map((b) => ({ ...b, balance: bal.get(b.account_code) ?? new Dec(0) })),
  };
}

/** Cash ↔ bank and bank ↔ bank transfers. */
export async function saveCashTransfer(ctx: AppContext, t: { date: string; from_code: string; to_code: string; amount: string; charges?: string; notes?: string }) {
  if (t.from_code === t.to_code) throw new Error('Choose two different accounts');
  if (D(t.amount).lessThanOrEqualTo(0)) throw new Error('Amount must be more than zero');
  const res = await tx(ctx, async () => {
    const id = uuid();
    const rec: CashTransfer = { id, company_id: ctx.companyId, created_at: '', updated_at: '', version: 0, number: await nextLocalNumber(ctx, 'TRF', t.date), date: t.date, from_code: t.from_code, to_code: t.to_code, amount: m2s(t.amount), charges: m2s(t.charges ?? 0), notes: t.notes };
    await put(ctx, 'cash_transfers', rec, { action: 'create' });
    await postJournal(ctx, { date: t.date, source_type: 'transfer', source_id: id, narration: `Transfer ${rec.number}${t.notes ? ' – ' + t.notes : ''}`, lines: postTransfer(t.from_code, t.to_code, t.amount, t.charges ?? 0) });
    return rec;
  });
  ctx.onChange?.({ table: 'cash_transfers', ids: [res.id], dates: [t.date] });
  return res;
}

export async function cancelCashTransfer(ctx: AppContext, id: string, reason: string) {
  return tx(ctx, async () => {
    const t = await ctx.db.cash_transfers.get(id);
    if (!t) throw new Error('Not found');
    await reverseSourceJournals(ctx, id, new Date().toISOString().slice(0, 10), reason);
    return put(ctx, 'cash_transfers', { ...t, deleted_at: new Date().toISOString(), notes: `${t.notes ?? ''} [Cancelled: ${reason}]` }, { action: 'cancel', old: t });
  });
}

/** Owner puts money in (capital) or takes money out (drawings). */
export async function saveOwnerMovement(ctx: AppContext, m: { date: string; kind: 'capital' | 'drawings'; cash_code: string; amount: string; notes?: string }) {
  return tx(ctx, async () => {
    const a = D(m.amount);
    const lines = m.kind === 'capital'
      ? makeJournal([{ account_code: m.cash_code, amount: a }, { account_code: AC.CAPITAL, amount: a.negated() }])
      : makeJournal([{ account_code: AC.DRAWINGS, amount: a }, { account_code: m.cash_code, amount: a.negated() }]);
    return postJournal(ctx, { date: m.date, source_type: m.kind, source_id: uuid(), narration: `${m.kind === 'capital' ? 'Capital introduced' : 'Owner drawings'}${m.notes ? ' – ' + m.notes : ''}`, lines });
  });
}

// ---------------- Loans ----------------
export async function saveLoan(ctx: AppContext, l: { name: string; lender_party_id?: string | null; principal: string; interest_rate?: string; start_date: string; cash_account_code: string; notes?: string }) {
  return tx(ctx, async () => {
    const loan: Loan = { id: uuid(), company_id: ctx.companyId, created_at: '', updated_at: '', version: 0, name: l.name, lender_party_id: l.lender_party_id ?? null, principal: m2s(l.principal), interest_rate: l.interest_rate, start_date: l.start_date, account_code: AC.LOANS, status: 'open', notes: l.notes };
    await put(ctx, 'loans', loan, { action: 'create' });
    if (D(l.principal).greaterThan(0)) await addLoanTxn(ctx, { loan_id: loan.id, date: l.start_date, kind: 'received', principal: l.principal, interest: '0', cash_account_code: l.cash_account_code, notes: 'Loan received' });
    return loan;
  });
}

export async function addLoanTxn(ctx: AppContext, t: Omit<LoanTxn, 'id' | 'company_id' | 'created_at' | 'updated_at' | 'version'>) {
  return tx(ctx, async () => {
    const loan = await ctx.db.loans.get(t.loan_id);
    if (!loan) throw new Error('Loan not found');
    const rec = { id: uuid(), ...t, principal: m2s(t.principal), interest: m2s(t.interest) } as LoanTxn;
    await put(ctx, 'loan_transactions', rec, { action: 'create' });
    const party = loan.lender_party_id ?? null;
    const lines = t.kind === 'received' ? postLoanReceived(t.cash_account_code, t.principal, party)
      : t.kind === 'repayment' ? postLoanRepayment(t.cash_account_code, t.principal, t.interest, party)
      : t.kind === 'interest' ? makeJournal([{ account_code: AC.INTEREST, amount: D(t.interest) }, { account_code: AC.LOANS, amount: D(t.interest).negated(), party_id: party }]) // accrued interest added to loan
      : makeJournal([{ account_code: AC.BANK_CHARGES, amount: D(t.interest) }, { account_code: t.cash_account_code, amount: D(t.interest).negated() }]);
    await postJournal(ctx, { date: t.date, source_type: 'loan', source_id: rec.id, narration: `${loan.name} – ${t.kind}${t.notes ? ' – ' + t.notes : ''}`, lines });
    return rec;
  });
}

export async function loanBalance(ctx: AppContext, loanId: string): Promise<Decimal> {
  const txns = (await ctx.db.loan_transactions.where('loan_id').equals(loanId).toArray()).filter((t) => !t.deleted_at);
  let b = new Dec(0);
  for (const t of txns) {
    if (t.kind === 'received') b = b.plus(D(t.principal));
    if (t.kind === 'repayment') b = b.minus(D(t.principal));
    if (t.kind === 'interest') b = b.plus(D(t.interest));
  }
  return b;
}
