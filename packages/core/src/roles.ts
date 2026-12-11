import type { DocType, Module, RoleName } from './types';

export type Permission = 'view' | 'create' | 'edit' | 'cancel';

/** Role → module permissions. Mirrored in Supabase RLS (supabase/migrations/0002_rls.sql). */
export const ROLE_MODULES: Record<RoleName, Partial<Record<Module, Permission[]>>> = {
  owner: allModules(['view', 'create', 'edit', 'cancel']),
  accountant: { ...allModules(['view', 'create', 'edit', 'cancel']), users: [] },
  salesman: {
    dashboard: ['view'], sales: ['view', 'create', 'edit'], payments: ['view', 'create'], stock: ['view'], masters: ['view', 'create'], reports: ['view'],
  },
  warehouse: { dashboard: ['view'], stock: ['view', 'create', 'edit'], sales: ['view', 'create'], purchases: ['view', 'create'], masters: ['view'] },
};

function allModules(p: Permission[]): Record<Module, Permission[]> {
  const mods: Module[] = ['dashboard', 'sales', 'purchases', 'expenses', 'payments', 'cash_bank', 'stock', 'accounts', 'tax', 'reports', 'masters', 'settings', 'users', 'costs'];
  return Object.fromEntries(mods.map((m) => [m, p])) as Record<Module, Permission[]>;
}

export function can(role: RoleName | undefined, module: Module, perm: Permission = 'view'): boolean {
  if (!role) return false;
  return ROLE_MODULES[role][module]?.includes(perm) ?? false;
}

/** Salesman can't see cost/profit; warehouse can't see prices at all. */
export const canSeeCosts = (role?: RoleName) => role === 'owner' || role === 'accountant';
export const canSeePrices = (role?: RoleName) => role !== 'warehouse';

/** Which document types a role may create. Warehouse: only challans and GRNs. */
export function canCreateDoc(role: RoleName | undefined, t: DocType): boolean {
  if (!role) return false;
  if (role === 'warehouse') return t === 'delivery_challan' || t === 'grn';
  if (role === 'salesman') return ['estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_invoice'].includes(t);
  return true;
}
