import { useQuery } from '@tanstack/react-query';
import { D, formatNumber, type Account, type Company, type Item, type Party } from '@fabricbooks/core';
import { live, type AppContext, type BankAccount, type ExpenseCategory, type Location, type Named } from '@fabricbooks/db';
import { useCtx } from './session';

/** Query bound to the open company; invalidated after every local change or sync. */
export function useQ<T>(key: unknown[], fn: (ctx: AppContext) => Promise<T>, enabled = true) {
  const ctx = useCtx();
  return useQuery({ queryKey: [ctx.companyId, ctx.role, ...key], queryFn: () => fn(ctx), enabled });
}

const byName = <T extends { name: string }>(a: T[]) => a.sort((x, y) => x.name.localeCompare(y.name));
export const useParties = () => useQ(['parties'], async (c) => byName(await live<Party>(c.db, 'parties', c.companyId)));
export const useItems = () => useQ(['items'], async (c) => byName(await live<Item>(c.db, 'items', c.companyId)));
export const useLocations = () => useQ(['locations'], async (c) => live<Location>(c.db, 'locations', c.companyId));
export const useBanks = () => useQ(['banks'], async (c) => byName(await live<BankAccount>(c.db, 'bank_accounts', c.companyId)));
export const useExpenseCats = () => useQ(['expcats'], async (c) => byName(await live<ExpenseCategory>(c.db, 'expense_categories', c.companyId)));
export const useCategories = () => useQ(['itemcats'], async (c) => byName(await live<Named>(c.db, 'item_categories', c.companyId)));
export const useAccounts = () => useQ(['accounts'], async (c) => (await live<Account>(c.db, 'accounts', c.companyId)).sort((a, b) => a.code.localeCompare(b.code)));
export const useCompany = () => useQ(['company'], async (c) => (await c.db.companies.get(c.companyId)) as Company);

export const money = (v: unknown) => formatNumber(D((v as string) ?? 0), 2);
export const qty = (v: unknown) => formatNumber(D((v as string) ?? 0), D((v as string) ?? 0).isInteger() ? 0 : 2);
export const itemLabel = (i?: Item | null) => (i ? [i.name, i.design_no, i.colour].filter(Boolean).join(' · ') : '');
/** "2,500 yard · 50 roll" – the stock in the item's unit, plus its second unit (rolls, thans…) when it has one. */
export const qtyWithAlt = (v: unknown, i?: Pick<Item, 'unit' | 'alt_unit' | 'alt_factor'> | null) => {
  const base = `${qty(v)} ${i?.unit ?? ''}`.trim();
  if (!i?.alt_unit || !D(i.alt_factor ?? 0).greaterThan(0)) return base;
  return `${base} · ${formatNumber(D((v as string) ?? 0).dividedBy(D(i.alt_factor!)), 1)} ${i.alt_unit}`;
};
