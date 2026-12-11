import type { DocType, Module, RoleName } from './types';
import type { StaffAccess } from './settings';

export type Permission = 'view' | 'create' | 'edit' | 'cancel';

/** Names shown in the app. "owner" is called Admin. */
export const ROLE_LABELS: Record<RoleName, string> = { owner: 'Admin', staff: 'Staff', accountant: 'Accountant', salesman: 'Salesman', warehouse: 'Warehouse' };

/** Role → module permissions. Mirrored in Supabase RLS (migrations 0003 and 0005). */
export const ROLE_MODULES: Record<RoleName, Partial<Record<Module, Permission[]>>> = {
  owner: allModules(['view', 'create', 'edit', 'cancel']),
  accountant: { ...allModules(['view', 'create', 'edit', 'cancel']), users: [] },
  salesman: {
    dashboard: ['view'], sales: ['view', 'create', 'edit'], payments: ['view', 'create'], stock: ['view'], masters: ['view', 'create'], reports: ['view'],
  },
  warehouse: { dashboard: ['view'], stock: ['view', 'create', 'edit'], sales: ['view', 'create'], purchases: ['view', 'create'], masters: ['view'] },
  // Staff basics; StaffAccess switches add more (see staffModules).
  staff: { dashboard: ['view'], sales: ['view', 'create', 'edit'], payments: ['view', 'create'], stock: ['view', 'create'], masters: ['view', 'create'] },
};

function allModules(p: Permission[]): Record<Module, Permission[]> {
  const mods: Module[] = ['dashboard', 'sales', 'purchases', 'expenses', 'payments', 'cash_bank', 'stock', 'accounts', 'tax', 'reports', 'masters', 'settings', 'users', 'costs'];
  return Object.fromEntries(mods.map((m) => [m, p])) as Record<Module, Permission[]>;
}

/** Staff permissions after applying the admin's switches. */
export function staffModules(a?: Partial<StaffAccess>): Partial<Record<Module, Permission[]>> {
  const m: Partial<Record<Module, Permission[]>> = structuredClone(ROLE_MODULES.staff);
  if (a?.cancel) { m.sales = ['view', 'create', 'edit', 'cancel']; m.payments = ['view', 'create', 'edit', 'cancel']; }
  if (a?.salesReports) m.reports = ['view'];
  if (a?.bank) m.cash_bank = ['view', 'create'];
  if (a?.purchases) m.purchases = ['view', 'create', 'edit'];
  if (a?.expenses) m.expenses = ['view', 'create'];
  if (a?.profit) m.costs = ['view'];
  return m;
}

export function can(role: RoleName | undefined, module: Module, perm: Permission = 'view', access?: Partial<StaffAccess>): boolean {
  if (!role) return false;
  const mods = role === 'staff' ? staffModules(access) : ROLE_MODULES[role];
  return mods[module]?.includes(perm) ?? false;
}

/** Cost / profit: Admin and Accountant always; Staff only when allowed. Warehouse can't see prices at all. */
export const canSeeCosts = (role?: RoleName, access?: Partial<StaffAccess>) => role === 'owner' || role === 'accountant' || (role === 'staff' && !!access?.profit);
export const canSeePrices = (role?: RoleName) => role !== 'warehouse';
/** Sales totals / business figures on the dashboard. */
export const canSeeSalesTotals = (role?: RoleName, access?: Partial<StaffAccess>) => role === 'owner' || role === 'accountant' || (role === 'staff' && !!access?.salesReports);

const SALES_DOCS: DocType[] = ['estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_invoice', 'sale_return'];
const PURCHASE_DOCS: DocType[] = ['purchase_order', 'grn', 'purchase_bill', 'purchase_return'];

/** Which document types a role may create. Warehouse: only challans and GRNs. */
export function canCreateDoc(role: RoleName | undefined, t: DocType, access?: Partial<StaffAccess>): boolean {
  if (!role) return false;
  if (role === 'warehouse') return t === 'delivery_challan' || t === 'grn';
  if (role === 'salesman') return ['estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_invoice'].includes(t);
  if (role === 'staff') return SALES_DOCS.includes(t) || (!!access?.purchases && PURCHASE_DOCS.includes(t)) || (!!access?.expenses && t === 'expense');
  return true;
}

/** Report groups a role may open (cost reports also need canSeeCosts). */
export function canOpenReport(role: RoleName | undefined, group: string, id: string, costs: boolean | undefined, access?: Partial<StaffAccess>): boolean {
  if (!role) return false;
  if (costs && !canSeeCosts(role, access)) return false;
  if (role !== 'staff') return true;
  if (!access?.salesReports) return false;
  if (group === 'Cash & Bank') return !!access.bank && (id !== 'payment_out' || !!access.purchases);
  if (group === 'Purchases' || id === 'purchases' || id === 'payable_ageing' || id === 'purchase_vat') return !!access.purchases;
  if (group === 'Expenses' || id === 'expenses') return !!access.expenses;
  if (['day_book', 'cash_flow', 'all_transactions'].includes(id)) return !!access.bank;
  return ['Transactions', 'Sales', 'Stock', 'Parties', 'Profit'].includes(group);
}
