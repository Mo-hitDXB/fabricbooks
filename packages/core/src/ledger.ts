import { isDebitNormal } from './accounts';
import { D, Dec, r2, sum } from './money';
import type { Decimal } from './money';
import type { Account, AccountType, JournalEntry } from './types';

export interface TBRow { code: string; name: string; type: AccountType; debit: Decimal; credit: Decimal; balance: Decimal /* debit − credit */ }

/** Trial balance from journal entries (optionally within a date range). */
export function trialBalance(entries: Pick<JournalEntry, 'date' | 'lines' | 'deleted_at'>[], accounts: Pick<Account, 'code' | 'name' | 'type'>[], opts: { from?: string; to?: string } = {}): TBRow[] {
  const acc = new Map(accounts.map((a) => [a.code, a]));
  const rows = new Map<string, TBRow>();
  for (const e of entries) {
    if (e.deleted_at) continue;
    if (opts.from && e.date < opts.from) continue;
    if (opts.to && e.date > opts.to) continue;
    for (const l of e.lines) {
      const a = acc.get(l.account_code) ?? { code: l.account_code, name: `Unknown ${l.account_code}`, type: 'asset' as AccountType };
      const r = rows.get(a.code) ?? { code: a.code, name: a.name, type: a.type, debit: new Dec(0), credit: new Dec(0), balance: new Dec(0) };
      r.debit = r.debit.plus(D(l.debit));
      r.credit = r.credit.plus(D(l.credit));
      r.balance = r.debit.minus(r.credit);
      rows.set(a.code, r);
    }
  }
  return [...rows.values()].sort((a, b) => a.code.localeCompare(b.code));
}

export function tbTotals(rows: TBRow[]) {
  const debit = sum(rows.map((r) => (r.balance.isPositive() ? r.balance : 0)));
  const credit = sum(rows.map((r) => (r.balance.isNegative() ? r.balance.abs() : 0)));
  return { debit, credit, balanced: debit.equals(credit) };
}

/** Natural-sign amount for display: positive when the account carries its normal balance. */
export const naturalBalance = (r: Pick<TBRow, 'type' | 'balance'>) => (isDebitNormal(r.type) ? r.balance : r.balance.negated());

export interface PnL {
  income: TBRow[]; cogs: TBRow[]; expenses: TBRow[];
  revenue: Decimal; costOfSales: Decimal; grossProfit: Decimal; grossMarginPct: Decimal;
  totalExpenses: Decimal; netProfit: Decimal;
}

export function profitAndLoss(rows: TBRow[]): PnL {
  const income = rows.filter((r) => r.type === 'income');
  const cogs = rows.filter((r) => r.type === 'cogs');
  const expenses = rows.filter((r) => r.type === 'expense');
  const revenue = sum(income.map((r) => r.balance.negated()));
  const costOfSales = sum(cogs.map((r) => r.balance));
  const grossProfit = revenue.minus(costOfSales);
  const totalExpenses = sum(expenses.map((r) => r.balance));
  return {
    income, cogs, expenses, revenue, costOfSales, grossProfit,
    grossMarginPct: revenue.isZero() ? new Dec(0) : r2(grossProfit.dividedBy(revenue).times(100)),
    totalExpenses, netProfit: grossProfit.minus(totalExpenses),
  };
}

export interface BalanceSheet {
  assets: TBRow[]; liabilities: TBRow[]; equity: TBRow[];
  totalAssets: Decimal; totalLiabilities: Decimal; totalEquity: Decimal; currentProfit: Decimal;
  balanced: boolean;
}

/** Balance sheet as at a date (cumulative TB). Current-year profit is shown inside equity. */
export function balanceSheet(rows: TBRow[]): BalanceSheet {
  const assets = rows.filter((r) => r.type === 'asset');
  const liabilities = rows.filter((r) => r.type === 'liability');
  const equity = rows.filter((r) => r.type === 'equity');
  const currentProfit = profitAndLoss(rows).netProfit;
  const totalAssets = sum(assets.map((r) => r.balance));
  const totalLiabilities = sum(liabilities.map((r) => r.balance.negated()));
  const totalEquity = sum(equity.map((r) => r.balance.negated())).plus(currentProfit);
  return {
    assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity, currentProfit,
    balanced: totalAssets.equals(totalLiabilities.plus(totalEquity)),
  };
}

export interface LedgerLine { date: string; entry_id: string; narration: string; source_type: string; source_id: string | null; debit: Decimal; credit: Decimal; running: Decimal }

/** Account (and optionally party) ledger with running balance (debit − credit). */
export function accountLedger(
  entries: Pick<JournalEntry, 'id' | 'date' | 'lines' | 'narration' | 'source_type' | 'source_id' | 'deleted_at' | 'created_at'>[],
  filter: { account_codes?: string[]; party_id?: string; from?: string; to?: string },
): { opening: Decimal; lines: LedgerLine[]; closing: Decimal } {
  const match = (l: { account_code: string; party_id?: string | null }) =>
    (!filter.account_codes || filter.account_codes.includes(l.account_code)) && (!filter.party_id || l.party_id === filter.party_id);
  let opening = new Dec(0);
  const lines: LedgerLine[] = [];
  const sorted = [...entries].filter((e) => !e.deleted_at).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
  for (const e of sorted) {
    if (filter.to && e.date > filter.to) continue;
    for (const l of e.lines) {
      if (!match(l)) continue;
      const net = D(l.debit).minus(D(l.credit));
      if (filter.from && e.date < filter.from) { opening = opening.plus(net); continue; }
      lines.push({ date: e.date, entry_id: e.id, narration: l.memo ? `${e.narration} – ${l.memo}` : e.narration, source_type: e.source_type, source_id: e.source_id, debit: D(l.debit), credit: D(l.credit), running: new Dec(0) });
    }
  }
  let run = opening;
  for (const l of lines) { run = run.plus(l.debit).minus(l.credit); l.running = run; }
  return { opening, lines, closing: run };
}

/** Year-end closing: zero income/expense/cogs accounts into Retained Earnings. */
export function closingEntryLines(rows: TBRow[], retainedCode = '3300') {
  const raw: { account_code: string; amount: Decimal }[] = [];
  for (const r of rows) {
    if (r.type === 'income' || r.type === 'expense' || r.type === 'cogs') {
      if (!r.balance.isZero()) raw.push({ account_code: r.code, amount: r.balance.negated() });
    }
  }
  const net = sum(raw.map((x) => x.amount));
  raw.push({ account_code: retainedCode, amount: net.negated() });
  return raw;
}
