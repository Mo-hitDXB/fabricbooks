import {
  AC, D, Dec, m2s, q2s, r2, DEFAULT_CHART, DEFAULT_EXPENSE_CATEGORIES, DEFAULT_SETTINGS, financialYear, postOpening, makeJournal,
  type Account, type Company, type Item, type Party, type CompanySettings,
} from '@fabricbooks/core';
import { put, tx, uuid, type AppContext, live } from '../context';
import type { BankAccount, ExpenseCategory, Location } from '../schema';
import { postJournal, reverseSourceJournals } from './ledger';
import { addMovement, voidMovements } from './stock';

const blank = (ctx: AppContext) => ({ company_id: ctx.companyId, created_at: '', updated_at: '', version: 0 });

/** Create a company with sensible UAE defaults (chart of accounts, Shop + Warehouse, categories, walk-in customer). */
export async function createCompany(ctx: Omit<AppContext, 'companyId'> & { companyId?: string }, c: Partial<Company> & { name: string }, ownerEmail = 'owner') {
  const id = ctx.companyId ?? uuid();
  const cx = { ...ctx, companyId: id } as AppContext;
  return tx(cx, async () => {
    const company = { id, emirate: 'DXB', base_currency: 'AED', fy_start_month: 1, ...c, company_id: id } as Company;
    await put(cx, 'companies', company, { action: 'create' });
    await put(cx, 'company_users', { id: uuid(), ...blank(cx), user_id: ctx.userId, email: ownerEmail, display_name: 'Owner', role: 'owner', active: true });
    await put(cx, 'settings', { id: uuid(), ...blank(cx), data: structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown> });
    for (const l of [{ name: 'Shop', kind: 'shop' }, { name: 'Warehouse', kind: 'warehouse' }] as const) await put(cx, 'locations', { id: uuid(), ...blank(cx), ...l });
    for (const a of DEFAULT_CHART) await put(cx, 'accounts', { id: uuid(), ...blank(cx), code: a.code, name: a.name, type: a.type, parent_code: a.parent_code ?? null, is_system: !!a.is_system } as Account);
    for (const e of DEFAULT_EXPENSE_CATEGORIES) await put(cx, 'expense_categories', { id: uuid(), ...blank(cx), name: e.name, account_code: e.account_code, deductible_pct: String(e.deductible_pct ?? 100) });
    for (const u of ['yard', 'meter', 'piece', 'roll', 'than', 'kg']) await put(cx, 'units', { id: uuid(), ...blank(cx), name: u });
    for (const t of DEFAULT_SETTINGS.taxes.rates) await put(cx, 'tax_rates', { id: uuid(), ...blank(cx), name: t.name, rate: t.rate, category: t.category });
    for (const [code, name] of [['AED', 'UAE Dirham'], ['USD', 'US Dollar'], ['INR', 'Indian Rupee'], ['CNY', 'Chinese Yuan']]) await put(cx, 'currencies', { id: uuid(), ...blank(cx), code, name });
    const today = new Date().toISOString().slice(0, 10);
    for (const [cur, rate] of [['USD', '3.6725'], ['INR', '0.0420'], ['CNY', '0.5050']]) await put(cx, 'exchange_rates', { id: uuid(), ...blank(cx), currency: cur, rate, rate_date: today });
    await put(cx, 'item_categories', { id: uuid(), ...blank(cx), name: 'FABRICS' });
    for (const g of DEFAULT_SETTINGS.party.groups) await put(cx, 'party_groups', { id: uuid(), ...blank(cx), name: g });
    await put(cx, 'parties', { id: uuid(), ...blank(cx), name: 'Cash Customer', kind: 'customer', is_walk_in: true, emirate: company.emirate } as Party);
    const fy = financialYear(today, company.fy_start_month);
    await put(cx, 'fiscal_years', { id: uuid(), ...blank(cx), label: fy.label, start_date: fy.from, end_date: fy.to, closed: false });
    return company;
  });
}

export async function updateSettings(ctx: AppContext, patch: Partial<CompanySettings>) {
  return tx(ctx, async () => {
    const row = await ctx.db.settings.where('company_id').equals(ctx.companyId).first();
    const data = { ...(row?.data ?? {}), ...patch };
    await put(ctx, 'settings', { id: row?.id ?? uuid(), ...blank(ctx), ...(row ?? {}), data }, { action: 'edit', old: row });
    return data;
  });
}

export async function saveCompany(ctx: AppContext, c: Company) {
  return tx(ctx, async () => put(ctx, 'companies', { ...c, company_id: c.id }, { action: 'edit', old: await ctx.db.companies.get(c.id) }));
}

/** Party with opening balance (posted against Opening Balance Equity). */
export async function saveParty(ctx: AppContext, p: Partial<Party> & { name: string }) {
  if (!p.name.trim()) throw new Error('Name is required');
  if (p.trn && !/^\d{15}$/.test(p.trn)) throw new Error('TRN must be 15 digits');
  const res = await tx(ctx, async () => {
    const old = p.id ? await ctx.db.parties.get(p.id) : undefined;
    const party = { kind: 'customer', ...old, ...p, id: p.id ?? uuid() } as Party;
    if (party.opening_balance !== undefined) party.opening_balance = m2s(party.opening_balance || 0);
    await put(ctx, 'parties', party, { action: old ? 'edit' : 'create', old });
    if ((old?.opening_balance ?? '0.00') !== (party.opening_balance ?? '0.00') || (old && old.opening_date !== party.opening_date)) {
      if (old) await reverseSourceJournals(ctx, `${party.id}`, party.opening_date ?? new Date().toISOString().slice(0, 10), 'Opening balance changed');
      const ob = D(party.opening_balance);
      if (!ob.isZero()) {
        const code = ob.isPositive() ? AC.DEBTORS : AC.CREDITORS;
        await postJournal(ctx, { date: party.opening_date ?? new Date().toISOString().slice(0, 10), source_type: 'opening', source_id: party.id, narration: `Opening balance – ${party.name}`, lines: postOpening(code, ob, party.id) });
      }
    }
    return party;
  });
  ctx.onChange?.({ table: 'parties', ids: [res.id], dates: [] });
  return res;
}

/** Item with opening stock per location (valued at purchase price). */
export async function saveItem(ctx: AppContext, it: Partial<Item> & { name: string }, opening?: { location_id: string; qty: string; unit_cost?: string; date?: string }[]) {
  if (!it.name.trim()) throw new Error('Name is required');
  const res = await tx(ctx, async () => {
    const old = it.id ? await ctx.db.items.get(it.id) : undefined;
    const item = { unit: 'yard', vat_rate: '5', vat_category: 'standard', ...old, ...it, id: it.id ?? uuid() } as Item;
    await put(ctx, 'items', item, { action: old ? 'edit' : 'create', old });
    if (opening) {
      const srcId = `opening-${item.id}`;
      await voidMovements(ctx, srcId);
      await reverseSourceJournals(ctx, srcId, opening[0]?.date ?? new Date().toISOString().slice(0, 10), 'Opening stock changed');
      let total = new Dec(0);
      for (const o of opening) {
        const q = D(o.qty);
        if (q.isZero()) continue;
        const cost = D(o.unit_cost ?? item.purchase_price ?? 0);
        const value = r2(q.times(cost));
        total = total.plus(value);
        await addMovement(ctx, { date: o.date ?? new Date().toISOString().slice(0, 10), item_id: item.id, location_id: o.location_id, qty: q2s(q), unit_cost: cost.toFixed(4), value: m2s(value), source_type: 'opening', source_id: srcId });
      }
      if (!total.isZero()) await postJournal(ctx, { date: opening[0]?.date ?? new Date().toISOString().slice(0, 10), source_type: 'opening', source_id: srcId, narration: `Opening stock – ${item.name}`, lines: postOpening(AC.INVENTORY, total) });
    }
    return item;
  });
  ctx.onChange?.({ table: 'items', ids: [res.id], dates: [] });
  return res;
}

export async function softDelete(ctx: AppContext, table: 'parties' | 'items' | 'locations' | 'expense_categories' | 'bank_accounts', id: string) {
  return tx(ctx, async () => {
    const rec = await ctx.db.table(table).get(id);
    if (!rec) return;
    if (table === 'parties' || table === 'items') {
      const used = (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray()).some((d) => !d.deleted_at && (d.party_id === id || d.lines.some((l) => l.item_id === id)));
      if (used) throw new Error('This record is used in documents and cannot be deleted. You can rename it instead.');
    }
    await put(ctx, table, { ...rec, deleted_at: new Date().toISOString() }, { action: 'delete', old: rec });
  });
}

/** Bank account gets its own GL code 1121, 1122… and an opening balance journal. */
export async function saveBankAccount(ctx: AppContext, b: Partial<BankAccount> & { name: string }) {
  return tx(ctx, async () => {
    const old = b.id ? await ctx.db.bank_accounts.get(b.id) : undefined;
    let code = old?.account_code;
    if (!code) {
      const accts = await live<Account>(ctx.db, 'accounts', ctx.companyId);
      const used = accts.map((a) => a.code).filter((c) => /^112\d$/.test(c) || /^112\d\d$/.test(c));
      let n = 1;
      while (used.includes(`112${n}`)) n++;
      code = n < 10 ? `112${n}` : `112${n}`;
    }
    const bank = { ...old, ...b, id: b.id ?? uuid(), account_code: code, opening_balance: m2s(b.opening_balance ?? old?.opening_balance ?? 0) } as BankAccount;
    await put(ctx, 'bank_accounts', bank, { action: old ? 'edit' : 'create', old });
    if (!old) await put(ctx, 'accounts', { id: uuid(), ...blank(ctx), code, name: `Bank – ${bank.name}`, type: 'asset', parent_code: AC.BANK_PARENT, is_system: true, bank_account_id: bank.id } as Account);
    if (!old || old.opening_balance !== bank.opening_balance) {
      if (old) await reverseSourceJournals(ctx, bank.id, bank.opening_date ?? new Date().toISOString().slice(0, 10), 'Opening balance changed');
      if (!D(bank.opening_balance).isZero()) await postJournal(ctx, { date: bank.opening_date ?? new Date().toISOString().slice(0, 10), source_type: 'opening', source_id: bank.id, narration: `Opening balance – ${bank.name}`, lines: postOpening(code, bank.opening_balance) });
    }
    return bank;
  });
}

/** Opening cash in hand. */
export async function setOpeningCash(ctx: AppContext, amount: string, date: string) {
  return tx(ctx, async () => {
    const src = `opening-cash-${ctx.companyId}`;
    await reverseSourceJournals(ctx, src, date, 'Opening cash changed');
    if (!D(amount).isZero()) await postJournal(ctx, { date, source_type: 'opening', source_id: src, narration: 'Opening cash in hand', lines: postOpening(AC.CASH, amount) });
  });
}

export async function saveLocation(ctx: AppContext, l: Partial<Location> & { name: string }) {
  return tx(ctx, async () => put(ctx, 'locations', { kind: 'shop', ...l, id: l.id ?? uuid() } as Location, { action: l.id ? 'edit' : 'create' }));
}

export async function saveExpenseCategory(ctx: AppContext, e: Partial<ExpenseCategory> & { name: string; account_code?: string }) {
  return tx(ctx, async () => {
    let code = e.account_code;
    if (!code) {
      // new expense account 6xxx
      const accts = await live<Account>(ctx.db, 'accounts', ctx.companyId);
      let n = 6001;
      while (accts.some((a) => a.code === String(n))) n++;
      code = String(n);
      await put(ctx, 'accounts', { id: uuid(), ...blank(ctx), code, name: e.name, type: 'expense', parent_code: '6000', is_system: false } as Account);
    }
    return put(ctx, 'expense_categories', { deductible_pct: '100', ...e, account_code: code, id: e.id ?? uuid() } as ExpenseCategory, { action: e.id ? 'edit' : 'create' });
  });
}

export async function saveAccount(ctx: AppContext, a: Partial<Account> & { code: string; name: string; type: Account['type'] }) {
  return tx(ctx, async () => {
    const dup = (await live<Account>(ctx.db, 'accounts', ctx.companyId)).find((x) => x.code === a.code && x.id !== a.id);
    if (dup) throw new Error(`Account code ${a.code} already exists`);
    return put(ctx, 'accounts', { ...a, id: a.id ?? uuid() } as Account, { action: a.id ? 'edit' : 'create' });
  });
}

/** Manual journal (adjustments). Must balance. */
export async function saveManualJournal(ctx: AppContext, j: { date: string; narration: string; lines: { account_code: string; party_id?: string | null; debit: string; credit: string; memo?: string }[] }) {
  const raw = j.lines.map((l) => ({ account_code: l.account_code, party_id: l.party_id, amount: D(l.debit || 0).minus(D(l.credit || 0)), memo: l.memo }));
  const lines = makeJournal(raw, 'manual journal');
  return tx(ctx, async () => postJournal(ctx, { date: j.date, source_type: 'manual', source_id: uuid(), narration: j.narration, lines, is_manual: true }));
}
