import { D, addDays, fillTemplate, formatAED, formatDateDMY, todayDubai, type Document } from '@fabricbooks/core';
import { put, tx, uuid, type AppContext, live } from '../context';
import type { RecurringExpense, Reminder } from '../schema';
import { SYNC_TABLES, type SyncTable } from '../schema';
import { saveDocument } from './documents';
import { stockTable } from './reports';
import { partyBalance } from './documents';

// ---------------- Recurring expenses ----------------
export async function saveRecurringExpense(ctx: AppContext, r: Omit<RecurringExpense, 'id' | 'company_id' | 'created_at' | 'updated_at' | 'version'> & { id?: string }) {
  return tx(ctx, async () => put(ctx, 'recurring_expenses', { ...r, id: r.id ?? uuid() } as RecurringExpense, { action: r.id ? 'edit' : 'create' }));
}

const nextDate = (d: string, f: RecurringExpense['frequency']) => {
  if (f === 'weekly') return addDays(d, 7);
  const y = +d.slice(0, 4), m = +d.slice(5, 7), day = +d.slice(8, 10);
  const add = f === 'monthly' ? 1 : 12;
  const nm = m - 1 + add;
  const ny = y + Math.floor(nm / 12);
  const mm = (nm % 12) + 1;
  const last = new Date(Date.UTC(ny, mm, 0)).getUTCDate();
  return `${ny}-${String(mm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

/** Create due recurring expenses (e.g. monthly rent & salary) up to today. Returns created docs. */
export async function runRecurringExpenses(ctx: AppContext, today = todayDubai()) {
  const created: Document[] = [];
  for (const r of await live<RecurringExpense>(ctx.db, 'recurring_expenses', ctx.companyId)) {
    if (!r.active) continue;
    let next = r.next_date;
    while (next <= today) {
      created.push(await saveDocument(ctx, { ...(r.template as Document), id: undefined, doc_type: 'expense', date: next, lines: (r.template.lines ?? []).map((l) => ({ ...l, id: uuid() })), notes: `${r.template.notes ?? r.name} (recurring)` }));
      next = nextDate(next, r.frequency);
    }
    if (next !== r.next_date) await tx(ctx, () => put(ctx, 'recurring_expenses', { ...r, next_date: next }));
  }
  return created;
}

// ---------------- Reminders ----------------
export interface ReminderItem { kind: Reminder['kind']; title: string; detail: string; due: string | null; ref_id?: string; party_id?: string }

/** Build the reminder list: overdue bills, PDC cheques due soon, low stock, recurring expenses due. */
export async function buildReminders(ctx: AppContext, today = todayDubai()): Promise<ReminderItem[]> {
  const s = ctx.settings.reminders;
  const out: ReminderItem[] = [];
  const docs = await live<Document>(ctx.db, 'documents', ctx.companyId);
  const parties = new Map((await ctx.db.parties.where('company_id').equals(ctx.companyId).toArray()).map((p) => [p.id, p]));
  for (const d of docs) {
    if (d.status !== 'posted' || d.doc_type !== 'sale_invoice' || !D(d.balance).greaterThan(0)) continue;
    const due = d.due_date ?? d.date;
    if (addDays(due, s.overdueDays) < today) out.push({ kind: 'overdue', title: `${parties.get(d.party_id ?? '')?.name ?? d.party_name ?? 'Customer'} – ${formatAED(d.balance)} overdue`, detail: `Invoice ${d.number ?? d.temp_number} due ${formatDateDMY(due)}`, due, ref_id: d.id, party_id: d.party_id ?? undefined });
  }
  for (const c of await ctx.db.cheques.where('company_id').equals(ctx.companyId).toArray()) {
    if (c.deleted_at || (c.status !== 'pending' && c.status !== 'deposited')) continue;
    if (c.cheque_date <= addDays(today, s.pdcDaysBefore)) out.push({ kind: 'pdc', title: `Cheque ${c.cheque_no} ${c.direction === 'received' ? 'to deposit' : 'will be presented'} – ${formatAED(c.amount)}`, detail: `${parties.get(c.party_id ?? '')?.name ?? ''} · due ${formatDateDMY(c.cheque_date)}`, due: c.cheque_date, ref_id: c.id });
  }
  if (s.lowStock) {
    for (const r of await stockTable(ctx)) {
      if (D(r.item.low_stock_level).greaterThan(0) && r.qty.lessThanOrEqualTo(D(r.item.low_stock_level))) out.push({ kind: 'low_stock', title: `Low stock: ${r.item.name} ${r.item.design_no ?? ''} ${r.item.colour ?? ''}`.trim(), detail: `${r.qty.toFixed(2)} ${r.item.unit} left (level ${r.item.low_stock_level})`, due: null, ref_id: r.item.id });
    }
  }
  if (s.recurringExpenses) {
    for (const r of await live<RecurringExpense>(ctx.db, 'recurring_expenses', ctx.companyId)) if (r.active && r.next_date <= addDays(today, 3)) out.push({ kind: 'recurring', title: `${r.name} due`, detail: `Next on ${formatDateDMY(r.next_date)}`, due: r.next_date, ref_id: r.id });
  }
  return out.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
}

/** WhatsApp payment reminder text with the outstanding amount. */
export async function reminderMessage(ctx: AppContext, partyId: string) {
  const p = await ctx.db.parties.get(partyId);
  const company = await ctx.db.companies.get(ctx.companyId);
  const bal = await partyBalance(ctx, partyId);
  const text = fillTemplate(ctx.settings.messages.reminderWhatsApp, { party: p?.name ?? '', amount: formatAED(bal), date: formatDateDMY(todayDubai()), company: company?.name ?? '' });
  const phone = (p?.whatsapp || p?.phone || '').replace(/[^\d]/g, '');
  return { text, phone, url: `https://wa.me/${phone}?text=${encodeURIComponent(text)}`, sms: `sms:${phone}?body=${encodeURIComponent(text)}` };
}

// ---------------- Backup / restore ----------------
export interface BackupFile { app: 'FabricBooks'; format: 1; company_id: string; exported_at: string; tables: Record<string, unknown[]> }

/** Export the full company (every synced table) to one JSON file. */
export async function exportBackup(ctx: AppContext): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  for (const t of SYNC_TABLES) tables[t] = await ctx.db.table(t).where('company_id').equals(ctx.companyId).toArray();
  return { app: 'FabricBooks', format: 1, company_id: ctx.companyId, exported_at: new Date().toISOString(), tables };
}

/** Restore a backup into the local DB and queue everything for upload. */
export async function restoreBackup(ctx: AppContext, b: BackupFile, opts: { queueUpload?: boolean } = { queueUpload: true }) {
  if (b.app !== 'FabricBooks' || b.format !== 1) throw new Error('This is not a FabricBooks backup file');
  await ctx.db.transaction('rw', [...SYNC_TABLES.map((t) => ctx.db.table(t)), ctx.db.outbox], async () => {
    for (const t of SYNC_TABLES) {
      const rows = (b.tables[t] ?? []) as { id: string; company_id: string }[];
      if (!rows.length) continue;
      await ctx.db.table(t).bulkPut(rows);
      if (opts.queueUpload) await ctx.db.outbox.bulkAdd(rows.map((r) => ({ table: t as SyncTable, record_id: r.id, company_id: r.company_id, payload: r as unknown as Record<string, unknown>, created_at: new Date().toISOString(), attempts: 0 })));
    }
  });
  return b.company_id;
}

/** Recycle bin: cancelled & superseded documents. */
export async function recycleBin(ctx: AppContext) {
  return (await live<Document>(ctx.db, 'documents', ctx.companyId)).filter((d) => d.status === 'cancelled' || d.status === 'superseded').sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}
