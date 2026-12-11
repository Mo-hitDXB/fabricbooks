import { assertBalanced, reverseJournal, type JournalEntry, type JournalLine } from '@fabricbooks/core';
import { put, type AppContext, uuid } from '../context';

/** Persist an automatic journal entry (balanced or throws). */
export async function postJournal(
  ctx: AppContext,
  e: { date: string; source_type: string; source_id: string | null; narration: string; lines: JournalLine[]; is_manual?: boolean; reversal_of?: string | null; is_closing?: boolean; number?: string | null },
): Promise<JournalEntry | null> {
  if (!e.lines.length) return null;
  assertBalanced(e.lines, e.narration);
  const entry = { id: uuid(), number: e.number ?? null, is_manual: !!e.is_manual, reversal_of: e.reversal_of ?? null, is_closing: !!e.is_closing, ...e } as JournalEntry;
  return (await put(ctx, 'journal_entries', entry)) as JournalEntry;
}

/** Reverse every live journal of a source (cancel / revision). The originals stay for the audit trail. */
export async function reverseSourceJournals(ctx: AppContext, sourceId: string, date: string, why: string) {
  const entries = await ctx.db.journal_entries.where('source_id').equals(sourceId).toArray();
  const reversedIds = new Set(entries.filter((e) => e.reversal_of).map((e) => e.reversal_of));
  for (const e of entries) {
    if (e.deleted_at || e.reversal_of || reversedIds.has(e.id)) continue;
    await postJournal(ctx, { date, source_type: e.source_type, source_id: sourceId, narration: `Reversal – ${why}: ${e.narration}`, lines: reverseJournal(e.lines), reversal_of: e.id });
  }
}
