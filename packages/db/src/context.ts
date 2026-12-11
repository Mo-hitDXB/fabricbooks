import type { CompanySettings, RoleName } from '@fabricbooks/core';
import { DEFAULT_SETTINGS, mergeSettings } from '@fabricbooks/core';
import type { FabricDB, SyncTable, LocalAudit } from './schema';

export interface AppContext {
  db: FabricDB;
  companyId: string;
  userId: string | null;
  role: RoleName;
  deviceId: string;
  deviceLabel: string;
  settings: CompanySettings;
  /** true when the device believes it is online (navigator.onLine + reachable server) */
  isOnline: () => boolean;
  /** device-only mode (no cloud): final numbers are given locally, never TMP- */
  localNumbers?: boolean;
  /** server number assignment for "online-only numbering" */
  fetchNumber?: (series: string, date: string) => Promise<string>;
  /** hook called after any document-affecting change (Excel auto-export, query invalidation…) */
  onChange?: (evt: { table: SyncTable; ids: string[]; dates: string[] }) => void;
}

export const nowIso = () => new Date().toISOString();
export const uuid = (): string =>
  (globalThis.crypto?.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    }));

/** Stamp sync metadata on a record. */
export function stamp<T extends object>(ctx: Pick<AppContext, 'companyId' | 'userId' | 'deviceId'>, rec: T & { id?: string; version?: number; created_at?: string }) {
  const now = nowIso();
  return {
    ...rec,
    id: rec.id ?? uuid(),
    company_id: (rec as { company_id?: string }).company_id ?? ctx.companyId,
    created_by: (rec as { created_by?: string | null }).created_by ?? ctx.userId,
    created_at: rec.created_at ?? now,
    updated_at: now,
    deleted_at: (rec as { deleted_at?: string | null }).deleted_at ?? null,
    device_id: ctx.deviceId,
    version: (rec.version ?? 0) + 1,
  };
}

/**
 * Save locally FIRST and queue for Supabase. Must be called inside a Dexie rw transaction
 * that includes the table and `outbox` (use `tx()` below).
 */
export async function put<T extends { id: string }>(ctx: AppContext, table: SyncTable, rec: T, audit?: { action: LocalAudit['action']; old?: unknown }) {
  const tbl = ctx.db.table(table);
  const stamped = stamp(ctx, rec as T & { id: string });
  await tbl.put(stamped);
  // coalesce: one pending outbox entry per record
  const existing = await ctx.db.outbox.where('record_id').equals(stamped.id).filter((o) => o.table === table).first();
  if (existing?.seq !== undefined) await ctx.db.outbox.update(existing.seq, { payload: stamped as unknown as Record<string, unknown>, created_at: nowIso() });
  else await ctx.db.outbox.add({ table, record_id: stamped.id, company_id: stamped.company_id, payload: stamped as unknown as Record<string, unknown>, created_at: nowIso(), attempts: 0 });
  if (audit) {
    await ctx.db.audit_local.add({ company_id: stamped.company_id, table, record_id: stamped.id, action: audit.action, old: audit.old, new: stamped, user_id: ctx.userId, device_id: ctx.deviceId, at: nowIso() });
  }
  return stamped as unknown as T & ReturnType<typeof stamp>;
}

/** All tables touched by business services. */
export function tx<R>(ctx: AppContext, fn: () => Promise<R>): Promise<R> {
  const d = ctx.db;
  return d.transaction('rw', [
    d.documents, d.payments, d.cheques, d.stock_movements, d.journal_entries, d.parties, d.items, d.outbox, d.audit_local, d.meta,
    d.accounts, d.bank_accounts, d.locations, d.cash_transfers, d.loans, d.loan_transactions, d.stock_transfers, d.stock_counts,
    d.import_costings, d.settings, d.companies, d.company_users, d.expense_categories, d.fiscal_years, d.reminders, d.recurring_expenses,
    d.attachments, d.party_groups, d.item_categories, d.units, d.tax_rates, d.currencies, d.exchange_rates, d.excel_exports,
  ], fn);
}

export async function getMeta<T>(db: FabricDB, key: string, fallback: T): Promise<T> {
  const row = await db.meta.get(key);
  return (row?.value as T) ?? fallback;
}
export const setMeta = (db: FabricDB, key: string, value: unknown) => db.meta.put({ key, value });

/** Load merged settings for a company. */
export async function loadSettings(db: FabricDB, companyId: string): Promise<CompanySettings> {
  const row = await db.settings.where('company_id').equals(companyId).first();
  return row ? mergeSettings(row.data as Partial<CompanySettings>) : structuredClone(DEFAULT_SETTINGS);
}

/** Live (non-deleted) rows of a company. */
export async function live<T extends { company_id: string; deleted_at?: string | null }>(db: FabricDB, table: SyncTable, companyId: string): Promise<T[]> {
  return (await db.table(table).where('company_id').equals(companyId).toArray()).filter((r: T) => !r.deleted_at) as T[];
}
