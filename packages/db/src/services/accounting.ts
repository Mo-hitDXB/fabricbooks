import {
  trialBalance, profitAndLoss, balanceSheet, accountLedger, closingEntryLines, makeJournal, financialYear, AC, tbTotals,
  type Account, type JournalEntry,
} from '@fabricbooks/core';
import { put, tx, uuid, type AppContext, live } from '../context';
import type { FiscalYear } from '../schema';
import { postJournal } from './ledger';

export async function journals(ctx: AppContext): Promise<JournalEntry[]> {
  return live<JournalEntry>(ctx.db, 'journal_entries', ctx.companyId);
}
export async function accounts(ctx: AppContext): Promise<Account[]> {
  return (await live<Account>(ctx.db, 'accounts', ctx.companyId)).sort((a, b) => a.code.localeCompare(b.code));
}

export async function getTrialBalance(ctx: AppContext, to?: string, from?: string) {
  const rows = trialBalance(await journals(ctx), await accounts(ctx), { from, to });
  return { rows, totals: tbTotals(rows) };
}

export async function getProfitAndLoss(ctx: AppContext, from: string, to: string) {
  const rows = trialBalance((await journals(ctx)).filter((e) => !e.is_closing), await accounts(ctx), { from, to });
  return profitAndLoss(rows);
}

export async function getBalanceSheet(ctx: AppContext, asOf: string) {
  return balanceSheet(trialBalance(await journals(ctx), await accounts(ctx), { to: asOf }));
}

export async function getLedger(ctx: AppContext, f: { account_codes?: string[]; party_id?: string; from?: string; to?: string }) {
  return accountLedger(await journals(ctx), f);
}

/** Day book: every journal in a date range. */
export async function dayBook(ctx: AppContext, from: string, to: string) {
  return (await journals(ctx)).filter((e) => e.date >= from && e.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
}

/** Books check: total debits = total credits across every journal. */
export async function checkBooks(ctx: AppContext) {
  const { totals } = await getTrialBalance(ctx);
  return totals;
}

/**
 * Year-end closing: income/expense balances are moved into Retained Earnings with a closing
 * journal dated on the last day of the year; the year is locked. Balance-sheet balances carry forward
 * automatically (they are cumulative).
 */
export async function closeFinancialYear(ctx: AppContext, label: number) {
  return tx(ctx, async () => {
    const fys = await live<FiscalYear>(ctx.db, 'fiscal_years', ctx.companyId);
    let fy = fys.find((f) => f.label === label);
    if (!fy) {
      const r = financialYear(`${label}-${String(ctx.settings.general.fyStartMonth).padStart(2, '0')}-15`, ctx.settings.general.fyStartMonth);
      fy = { id: uuid(), company_id: ctx.companyId, created_at: '', updated_at: '', version: 0, label, start_date: r.from, end_date: r.to, closed: false };
    }
    if (fy.closed) throw new Error('This year is already closed');
    const rows = trialBalance((await journals(ctx)).filter((e) => !e.is_closing), await accounts(ctx), { from: fy.start_date, to: fy.end_date });
    const raw = closingEntryLines(rows, AC.RETAINED);
    const lines = makeJournal(raw, 'year-end close');
    await postJournal(ctx, { date: fy.end_date, source_type: 'year_end', source_id: fy.id, narration: `Year-end closing ${label}`, lines, is_closing: true });
    await put(ctx, 'fiscal_years', { ...fy, closed: true, closed_at: new Date().toISOString() });
    // open next year
    const nextStart = new Date(Date.parse(fy.end_date) + 86400000).toISOString().slice(0, 10);
    const nf = financialYear(nextStart, ctx.settings.general.fyStartMonth);
    if (!fys.some((f) => f.label === nf.label)) await put(ctx, 'fiscal_years', { id: uuid(), company_id: ctx.companyId, created_at: '', updated_at: '', version: 0, label: nf.label, start_date: nf.from, end_date: nf.to, closed: false });
    return fy;
  });
}

/** Documents dated inside a closed year cannot be created (UI check). */
export async function isDateLocked(ctx: AppContext, date: string): Promise<boolean> {
  const fys = await live<FiscalYear>(ctx.db, 'fiscal_years', ctx.companyId);
  return fys.some((f) => f.closed && date >= f.start_date && date <= f.end_date);
}
