import {
  AC, D, Dec, r2, m2s, sum, allocatePayment, postPayment, postChequeEvent, type Cheque, type Payment, type PaymentMode,
} from '@fabricbooks/core';
import { put, tx, uuid, type AppContext } from '../context';
import { postJournal, reverseSourceJournals } from './ledger';
import { assignNumber } from './numbering';
import { openBills, recomputeDocPaid } from './documents';

export interface SplitDraft { mode: PaymentMode; amount: string; account_id?: string | null; reference?: string; cheque?: { cheque_no: string; cheque_date: string; bank_name?: string } }
export interface PaymentDraft {
  direction: 'in' | 'out';
  date: string;
  party_id: string | null;
  splits: SplitDraft[];
  /** manual allocations; the rest is auto-allocated oldest-first if autoAllocate */
  allocations?: { document_id: string; amount: string }[];
  autoAllocate?: boolean;
  notes?: string;
  counterAccount?: string;
}

export async function bankCodeMap(ctx: AppContext): Promise<Record<string, string>> {
  const banks = await ctx.db.bank_accounts.where('company_id').equals(ctx.companyId).toArray();
  return Object.fromEntries(banks.map((b) => [b.id, b.account_code]));
}

/** Payment In / Payment Out against one or many bills (part, advance, split across modes). */
export async function savePayment(ctx: AppContext, draft: PaymentDraft, o: { inTx?: boolean } = {}): Promise<Payment> {
  const run = async () => {
    const amount = r2(sum(draft.splits.map((s) => s.amount)));
    if (amount.lessThanOrEqualTo(0)) throw new Error('Amount must be more than zero');
    const banks = await ctx.db.bank_accounts.where('company_id').equals(ctx.companyId).toArray();
    const id = uuid();
    const splits: Payment['splits'] = [];
    for (const s of draft.splits) {
      if (D(s.amount).lessThanOrEqualTo(0)) continue;
      let account_id = s.account_id ?? null;
      if ((s.mode === 'bank' || s.mode === 'card') && !account_id) {
        account_id = banks.find((b) => !b.deleted_at)?.id ?? null;
        if (!account_id) throw new Error('Add a bank account first (Cash & Bank → Bank accounts)');
      }
      let cheque_id: string | null = null;
      if (s.mode === 'cheque') {
        if (!s.cheque?.cheque_no) throw new Error('Cheque number is required');
        const ch: Cheque = {
          id: uuid(), company_id: ctx.companyId, created_at: '', updated_at: '', version: 0,
          direction: draft.direction === 'in' ? 'received' : 'issued', party_id: draft.party_id, cheque_no: s.cheque.cheque_no, bank_name: s.cheque.bank_name,
          amount: m2s(s.amount), cheque_date: s.cheque.cheque_date || draft.date, status: 'pending', payment_id: id, account_id,
        };
        await put(ctx, 'cheques', ch, { action: 'create' });
        cheque_id = ch.id;
      }
      splits.push({ mode: s.mode, amount: m2s(s.amount), account_id, cheque_id, reference: s.reference });
    }
    const bills = draft.party_id !== undefined ? await openBills(ctx, draft.party_id, draft.direction) : [];
    const { allocations } = allocatePayment(
      amount,
      bills.map((b) => ({ id: b.id, date: b.date, due_date: b.due_date, balance: b.balance, number: b.number })),
      draft.allocations?.filter((a) => bills.some((b) => b.id === a.document_id)),
      draft.autoAllocate ?? true,
    );
    // allocations to documents not in the open list (e.g. a brand-new bill created in the same transaction)
    const extra = (draft.allocations ?? []).filter((a) => !bills.some((b) => b.id === a.document_id));
    const allAlloc = [...allocations.map((a) => ({ document_id: a.document_id, amount: m2s(a.amount) })), ...extra.map((a) => ({ document_id: a.document_id, amount: m2s(a.amount) }))];
    const nums = await assignNumber(ctx, draft.direction === 'in' ? 'payment_in' : 'payment_out', draft.date);
    const p = {
      id, direction: draft.direction, date: draft.date, party_id: draft.party_id, amount: m2s(amount), splits, allocations: allAlloc,
      notes: draft.notes, status: 'posted', ...nums,
    } as Payment;
    const saved = (await put(ctx, 'payments', p, { action: 'create' })) as Payment;
    const party = draft.party_id ? await ctx.db.parties.get(draft.party_id) : null;
    await postJournal(ctx, {
      date: p.date, source_type: draft.direction === 'in' ? 'payment_in' : 'payment_out', source_id: id,
      narration: `${draft.direction === 'in' ? 'Payment received' : 'Payment made'} ${p.number ?? p.temp_number}${party ? ' – ' + party.name : ''}`,
      lines: postPayment(p, await bankCodeMap(ctx), { counterAccount: draft.counterAccount }),
    });
    for (const a of allAlloc) await recomputeDocPaid(ctx, a.document_id);
    return saved;
  };
  const res = o.inTx ? await run() : await tx(ctx, run);
  if (!o.inTx) ctx.onChange?.({ table: 'payments', ids: [res.id, ...res.allocations.map((a) => a.document_id)], dates: [res.date] });
  return res;
}

export async function cancelPayment(ctx: AppContext, id: string, reason: string) {
  return tx(ctx, async () => {
    const p = await ctx.db.payments.get(id);
    if (!p || p.status === 'cancelled') throw new Error('Payment not found or already cancelled');
    await reverseSourceJournals(ctx, id, new Date().toISOString().slice(0, 10), reason);
    for (const s of p.splits) if (s.cheque_id) {
      const ch = await ctx.db.cheques.get(s.cheque_id);
      if (ch && ch.status === 'cleared') throw new Error('A cheque in this payment has cleared – mark it bounced instead');
      if (ch) await put(ctx, 'cheques', { ...ch, status: 'cancelled', status_date: new Date().toISOString().slice(0, 10) });
    }
    const upd = { ...p, status: 'cancelled', cancel_reason: reason } as Payment;
    await put(ctx, 'payments', upd, { action: 'cancel', old: p });
    for (const a of p.allocations) await recomputeDocPaid(ctx, a.document_id);
    ctx.onChange?.({ table: 'payments', ids: [id], dates: [p.date] });
    return upd;
  });
}

/**
 * Cheques register: deposit → cleared / bounced.
 * Bounce reverses the payment (journal + allocations) and flags the party.
 */
export async function updateChequeStatus(ctx: AppContext, id: string, status: 'deposited' | 'cleared' | 'bounced' | 'cancelled', o: { date: string; account_id?: string | null; notes?: string }) {
  return tx(ctx, async () => {
    const ch = await ctx.db.cheques.get(id);
    if (!ch) throw new Error('Cheque not found');
    const account_id = o.account_id ?? ch.account_id ?? (await ctx.db.bank_accounts.where('company_id').equals(ctx.companyId).first())?.id ?? null;
    const banks = await bankCodeMap(ctx);
    const bankCode = account_id ? banks[account_id] : AC.BANK_PARENT;
    const prev = ch.status;
    if (prev === 'bounced' || prev === 'cancelled') throw new Error(`Cheque is already ${prev}`);
    const narr = `Cheque ${ch.cheque_no} ${status}`;
    if (status === 'cleared') {
      if (prev === 'cleared') throw new Error('Already cleared');
      await postJournal(ctx, { date: o.date, source_type: 'cheque', source_id: ch.id, narration: narr, lines: postChequeEvent(ch, 'cleared', bankCode) });
    }
    if (status === 'bounced' || status === 'cancelled') {
      await postJournal(ctx, { date: o.date, source_type: 'cheque', source_id: ch.id, narration: narr, lines: postChequeEvent(ch, prev === 'cleared' ? 'bounced_after_clear' : 'bounced', bankCode) });
      // take the cheque amount back off the bills it paid (latest allocation first)
      if (ch.payment_id) {
        const p = await ctx.db.payments.get(ch.payment_id);
        if (p) {
          let left = D(ch.amount);
          const allocs = [...p.allocations].reverse().map((a) => {
            const take = Dec.min(left, D(a.amount));
            left = left.minus(take);
            return { ...a, amount: m2s(D(a.amount).minus(take)) };
          }).reverse().filter((a) => D(a.amount).greaterThan(0));
          await put(ctx, 'payments', { ...p, allocations: allocs, notes: `${p.notes ?? ''} [Cheque ${ch.cheque_no} ${status}]`.trim() });
          for (const a of p.allocations) await recomputeDocPaid(ctx, a.document_id);
        }
      }
      if (status === 'bounced' && ch.party_id) {
        const party = await ctx.db.parties.get(ch.party_id);
        if (party) await put(ctx, 'parties', { ...party, flagged: true, notes: `${party.notes ?? ''}\nCheque ${ch.cheque_no} bounced on ${o.date}`.trim() }, { action: 'edit', old: party });
      }
    }
    const upd = { ...ch, status, status_date: o.date, account_id, notes: o.notes ?? ch.notes } as Cheque;
    await put(ctx, 'cheques', upd, { action: 'edit', old: ch });
    ctx.onChange?.({ table: 'cheques', ids: [id], dates: [o.date] });
    return upd;
  });
}

export async function listCheques(ctx: AppContext) {
  return (await ctx.db.cheques.where('company_id').equals(ctx.companyId).toArray()).filter((c) => !c.deleted_at).sort((a, b) => a.cheque_date.localeCompare(b.cheque_date));
}
