/**
 * Offline-first sync: local DB first → outbox → Supabase. On reconnect: push the outbox, then pull
 * everything changed since the last cursor (server updated_at + id).
 *
 * Conflict rules
 * - master data: last write wins (plain upsert; server stamps updated_at)
 * - posted documents: never overwritten – the server rejects edits (trigger) and the client only ever
 *   creates new versions; a rejected row is replaced by the server copy.
 * - numbers: the server assigns final numbers on insert (TMP-… numbers are replaced on pull)
 */
import type { FabricDB, OutboxEntry, SyncTable } from './schema';
import { PUSH_ORDER } from './schema';

export interface RemoteAdapter {
  /** upsert rows and return the server copies (with final numbers / server timestamps) */
  upsert(table: SyncTable, rows: Record<string, unknown>[]): Promise<Record<string, unknown>[]>;
  /** rows changed after the cursor, ordered by (updated_at, id) */
  pull(table: SyncTable, since: { ts: string; id: string } | null, limit: number): Promise<Record<string, unknown>[]>;
}

export type SyncState = 'synced' | 'pending' | 'offline' | 'syncing' | 'error';
export interface SyncStatus { state: SyncState; pending: number; lastSync: string | null; error: string | null }

/** Integer columns that must stay numbers; every other numeric from Postgres is turned into a decimal string. */
const INT_FIELDS = new Set(['version', 'credit_days', 'fy_start_month', 'padding', 'next_no', 'label', 'year', 'month', 'size_bytes', 'line_no']);
/** Columns that exist only locally or are generated on the server. */
const STRIP_ON_PUSH: Partial<Record<SyncTable, string[]>> = { companies: ['company_id'] };

export function normaliseFromServer(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'number' && !INT_FIELDS.has(k)) out[k] = String(v);
    else if (v === null && k !== 'deleted_at') out[k] = undefined;
    else out[k] = v;
  }
  if (out.company_id === undefined && row.id && 'name' in row && 'base_currency' in row) out.company_id = row.id; // companies
  out.deleted_at = row.deleted_at ?? null;
  return out;
}

export function prepareForServer(table: SyncTable, row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const k of STRIP_ON_PUSH[table] ?? []) delete out[k];
  // let the server stamp timestamps for the sync cursor
  delete out.updated_at;
  for (const [k, v] of Object.entries(out)) if (v === undefined) delete out[k];
  return out;
}

export class SyncEngine {
  private running: Promise<void> | null = null;
  private listeners = new Set<(s: SyncStatus) => void>();
  status: SyncStatus = { state: 'pending', pending: 0, lastSync: null, error: null };

  constructor(private db: FabricDB, private remote: RemoteAdapter | null, private isOnline: () => boolean = () => true, private batch = 200) {}

  setRemote(r: RemoteAdapter | null) { this.remote = r; }

  onStatus(fn: (s: SyncStatus) => void) { this.listeners.add(fn); fn(this.status); return () => this.listeners.delete(fn); }

  private async emit(patch: Partial<SyncStatus>) {
    const pending = await this.db.outbox.count();
    this.status = { ...this.status, ...patch, pending };
    if (!patch.state) this.status.state = !this.isOnline() || !this.remote ? 'offline' : pending ? 'pending' : this.status.error ? 'error' : 'synced';
    this.listeners.forEach((l) => l(this.status));
  }

  refresh() { return this.emit({}); }

  /** Push then pull. Safe to call often; concurrent calls share one run. */
  sync(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.run().finally(() => { this.running = null; });
    return this.running;
  }

  private async run() {
    if (!this.remote || !this.isOnline()) return this.emit({});
    await this.emit({ state: 'syncing', error: null });
    try {
      await this.push();
      await this.pull();
      await this.db.meta.put({ key: 'lastSync', value: new Date().toISOString() });
      await this.emit({ lastSync: new Date().toISOString(), error: null });
    } catch (e) {
      await this.emit({ error: (e as Error).message ?? String(e) });
      this.status.state = 'error';
      this.listeners.forEach((l) => l(this.status));
    }
  }

  async push() {
    const remote = this.remote!;
    const all = await this.db.outbox.orderBy('seq').toArray();
    const byTable = new Map<SyncTable, OutboxEntry[]>();
    for (const e of all) byTable.set(e.table as SyncTable, [...(byTable.get(e.table as SyncTable) ?? []), e]);
    for (const table of PUSH_ORDER) {
      const entries = byTable.get(table);
      if (!entries?.length) continue;
      for (let i = 0; i < entries.length; i += this.batch) {
        const chunk = entries.slice(i, i + this.batch);
        try {
          const saved = await remote.upsert(table, chunk.map((e) => prepareForServer(table, e.payload)));
          await this.applyServerRows(table, saved, chunk);
        } catch {
          // fall back to row-by-row so one bad record does not block the rest
          for (const e of chunk) {
            try {
              const saved = await remote.upsert(table, [prepareForServer(table, e.payload)]);
              await this.applyServerRows(table, saved, [e]);
            } catch (err) {
              await this.db.outbox.update(e.seq!, { attempts: e.attempts + 1, last_error: (err as Error).message ?? String(err) });
              // posted document conflict → drop local change, server copy will be pulled
              if (/cannot be edited/i.test(String((err as Error).message))) await this.db.outbox.delete(e.seq!);
            }
          }
        }
      }
    }
  }

  private async applyServerRows(table: SyncTable, rows: Record<string, unknown>[], sent: OutboxEntry[]) {
    await this.db.transaction('rw', this.db.table(table), this.db.outbox, async () => {
      for (const r of rows) {
        const local = await this.db.table(table).get(r.id as string);
        const merged = { ...(local ?? {}), ...normaliseFromServer(r) };
        await this.db.table(table).put(merged);
      }
      // only remove outbox entries that were not modified again while we were pushing
      for (const e of sent) {
        const cur = await this.db.outbox.get(e.seq!);
        if (cur && cur.created_at === e.created_at) await this.db.outbox.delete(e.seq!);
      }
    });
  }

  async pull() {
    const remote = this.remote!;
    for (const table of PUSH_ORDER) {
      const key = `cursor:${table}`;
      let cursor = ((await this.db.meta.get(key))?.value as { ts: string; id: string } | undefined) ?? null;
      for (;;) {
        const rows = await remote.pull(table, cursor, 500);
        if (!rows.length) break;
        await this.db.transaction('rw', this.db.table(table), this.db.outbox, this.db.meta, async () => {
          const pendingIds = new Set((await this.db.outbox.where('table').equals(table).toArray()).map((o) => o.record_id));
          for (const r of rows) {
            if (pendingIds.has(r.id as string)) continue; // local unsynced change wins until pushed
            await this.db.table(table).put(normaliseFromServer(r));
          }
          const last = rows[rows.length - 1];
          cursor = { ts: String(last.updated_at), id: String(last.id) };
          await this.db.meta.put({ key, value: cursor });
        });
        if (rows.length < 500) break;
      }
    }
  }

  /** Forget cursors (e.g. after restore) so everything is pulled again. */
  async resetCursors() {
    const keys = (await this.db.meta.toArray()).filter((m) => m.key.startsWith('cursor:')).map((m) => m.key);
    await this.db.meta.bulkDelete(keys);
  }
}

/** Supabase implementation of RemoteAdapter. */
export function supabaseRemote(client: {
  from: (t: string) => {
    upsert: (rows: unknown[], o: { onConflict: string }) => { select: () => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };
    select: (s: string) => {
      or: (f: string) => { order: (c: string) => { order: (c: string) => { limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> } } };
      order: (c: string) => { order: (c: string) => { limit: (n: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> } };
    };
  };
}): RemoteAdapter {
  return {
    async upsert(table, rows) {
      const { data, error } = await client.from(table).upsert(rows, { onConflict: 'id' }).select();
      if (error) throw new Error(error.message);
      return (data ?? []) as Record<string, unknown>[];
    },
    async pull(table, since, limit) {
      const q = client.from(table).select('*');
      const ordered = since
        ? q.or(`updated_at.gt.${since.ts},and(updated_at.eq.${since.ts},id.gt.${since.id})`).order('updated_at').order('id').limit(limit)
        : q.order('updated_at').order('id').limit(limit);
      const { data, error } = await ordered;
      if (error) throw new Error(error.message);
      return (data ?? []) as Record<string, unknown>[];
    },
  };
}

/**
 * In-memory server used by tests (and the demo mode): emulates server numbering and
 * the posted-document rule, so two local DBs can sync through it like two devices.
 */
export class MemoryRemote implements RemoteAdapter {
  tables = new Map<string, Map<string, Record<string, unknown>>>();
  private clock = 0;
  private series = new Map<string, number>();
  private tick() { this.clock += 1; return new Date(Date.UTC(2026, 0, 1) + this.clock).toISOString(); }

  async upsert(table: SyncTable, rows: Record<string, unknown>[]) {
    const t = this.tables.get(table) ?? new Map();
    this.tables.set(table, t);
    const out: Record<string, unknown>[] = [];
    for (const r of rows) {
      const old = t.get(r.id as string);
      if (table === 'documents' && old && old.status === 'posted' && JSON.stringify(old.lines) !== JSON.stringify(r.lines)) throw new Error('Posted document cannot be edited');
      const row = { ...old, ...r, updated_at: this.tick() };
      if ((table === 'documents' || table === 'payments') && !row.number && row.status !== 'draft') {
        const series = table === 'documents' ? String(row.doc_type) : row.direction === 'in' ? 'payment_in' : 'payment_out';
        const year = String(row.date).slice(0, 4);
        const key = `${row.company_id}|${series}|${year}`;
        const n = (this.series.get(key) ?? 0) + 1;
        this.series.set(key, n);
        const prefix = ({ sale_invoice: 'INV', proforma: 'PRO', delivery_challan: 'DO', estimate: 'EST', sale_order: 'SO', sale_return: 'CN', purchase_order: 'PO', grn: 'GRN', purchase_bill: 'PB', purchase_return: 'DN', expense: 'EXP', payment_in: 'RCPT', payment_out: 'PAY' } as Record<string, string>)[series];
        row.number = `${prefix}-${year}-${String(n).padStart(4, '0')}`;
      }
      t.set(r.id as string, row);
      out.push(structuredClone(row));
    }
    return out;
  }

  async pull(table: SyncTable, since: { ts: string; id: string } | null, limit: number) {
    const rows = [...(this.tables.get(table)?.values() ?? [])]
      .filter((r) => !since || String(r.updated_at) > since.ts || (String(r.updated_at) === since.ts && String(r.id) > since.id))
      .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)) || String(a.id).localeCompare(String(b.id)));
    return structuredClone(rows.slice(0, limit));
  }
}
