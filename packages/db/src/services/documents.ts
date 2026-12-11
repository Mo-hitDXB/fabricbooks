import {
  AC, D, Dec, r2, m2s, q2s, sum, calcBill, postDocument, toBaseQty, creditLimitCheck, canCreateDoc, addDays,
  POSTING_DOCS, STOCK_EFFECT, type DocLine, type DocType, type Document, type Item, type Decimal, type Payment,
} from '@fabricbooks/core';
import { put, tx, uuid, type AppContext } from '../context';
import { postJournal, reverseSourceJournals } from './ledger';
import { addMovement, defaultLocation, issueCost, stockPosition, voidMovements } from './stock';
import { assignNumber } from './numbering';
import { savePayment, type PaymentDraft } from './payments';

export type DocDraft = Partial<Document> & { doc_type: DocType; date: string; lines: DocLine[] };

/** Which documents can be created from which. */
export const CONVERSIONS: Partial<Record<DocType, DocType[]>> = {
  estimate: ['proforma', 'sale_order', 'delivery_challan', 'sale_invoice'],
  proforma: ['sale_order', 'delivery_challan', 'sale_invoice'],
  sale_order: ['delivery_challan', 'sale_invoice'],
  delivery_challan: ['sale_invoice'],
  sale_invoice: ['sale_return'],
  purchase_order: ['grn', 'purchase_bill'],
  grn: ['purchase_bill'],
  purchase_bill: ['purchase_return'],
};

export const isSalesType = (t: DocType) => ['estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_invoice', 'sale_return'].includes(t);

/** Fill computed line fields & totals (document currency). */
export function computeDocument(d: DocDraft, roundTo: string | number = 1): Document {
  const c = calcBill({
    lines: d.lines,
    charges: d.charges ?? [],
    tax_inclusive: !!d.tax_inclusive,
    bill_discount_type: d.bill_discount_type ?? 'amt',
    bill_discount_value: d.bill_discount_value ?? '0',
    round_off: { enabled: d.round_off_enabled ?? true, to: roundTo },
    paid: d.paid ?? '0',
  });
  return {
    currency: 'AED', fx_rate: '1', tax_inclusive: false, charges: [], bill_discount_type: 'amt', bill_discount_value: '0', round_off_enabled: true,
    status: 'open', number: null, ...d,
    lines: d.lines.map((l, i) => ({ ...l, taxable: m2s(c.lines[i].taxable), vat: m2s(c.lines[i].vat), total: m2s(c.lines[i].total) })),
    subtotal: m2s(c.subtotal), vat_total: m2s(c.vat_total), round_off: m2s(c.round_off), grand_total: m2s(c.grand_total),
    paid: m2s(c.paid), balance: m2s(c.balance),
  } as Document;
}

/** Credit limit check for the UI warning. */
export async function checkCreditLimit(ctx: AppContext, partyId: string, newAmount: string) {
  const p = await ctx.db.parties.get(partyId);
  if (!p) return null;
  const bal = await partyBalance(ctx, partyId);
  return { party: p.name, ...creditLimitCheck(bal, newAmount, p.credit_limit ?? '0') };
}

/** Party balance from the ledger (+ = to receive, − = to pay). */
export async function partyBalance(ctx: AppContext, partyId: string, asOf?: string): Promise<Decimal> {
  const entries = await ctx.db.journal_entries.where('company_id').equals(ctx.companyId).toArray();
  let bal = new Dec(0);
  for (const e of entries) {
    if (e.deleted_at || (asOf && e.date > asOf)) continue;
    for (const l of e.lines) if (l.party_id === partyId && [AC.DEBTORS, AC.CREDITORS].includes(l.account_code as never)) bal = bal.plus(D(l.debit)).minus(D(l.credit));
  }
  return bal;
}

async function docsByIds(ctx: AppContext, ids: string[] = []) {
  return (await ctx.db.documents.bulkGet(ids)).filter((d): d is Document => !!d && !d.deleted_at);
}

/** Start a new document from one or more source documents (no re-typing). */
export async function convertDocument(ctx: AppContext, sourceIds: string[], target: DocType): Promise<DocDraft> {
  const sources = await docsByIds(ctx, sourceIds);
  if (!sources.length) throw new Error('Source document not found');
  const first = sources[0];
  if (!CONVERSIONS[first.doc_type]?.includes(target)) throw new Error(`Cannot convert ${first.doc_type} to ${target}`);
  if (sources.some((s) => s.party_id !== first.party_id)) throw new Error('All source documents must be for the same party');
  if (sources.some((s) => s.status === 'cancelled' || s.status === 'superseded')) throw new Error('Cannot convert a cancelled document');
  const party = first.party_id ? await ctx.db.parties.get(first.party_id) : null;
  const days = party?.credit_days ?? ctx.settings.transaction.defaultCreditDays;
  const date = new Date().toISOString().slice(0, 10);
  return {
    doc_type: target,
    date,
    due_date: ['sale_invoice', 'purchase_bill'].includes(target) ? addDays(date, days) : null,
    party_id: first.party_id, party_name: first.party_name, party_trn: first.party_trn, party_address: first.party_address,
    place_of_supply: first.place_of_supply, location_id: first.location_id, currency: first.currency, fx_rate: first.fx_rate,
    tax_inclusive: first.tax_inclusive, simplified: first.simplified,
    lines: sources.flatMap((s) => s.lines.map((l) => ({ ...l, id: uuid() }))),
    charges: target === 'delivery_challan' ? [] : sources.flatMap((s) => s.charges.map((c) => ({ ...c, id: uuid() }))),
    bill_discount_type: first.bill_discount_type, bill_discount_value: sources.length === 1 ? first.bill_discount_value : '0',
    round_off_enabled: first.round_off_enabled, notes: first.notes, terms: first.terms, reference_no: first.reference_no,
    reverse_charge: first.reverse_charge, source_ids: sources.map((s) => s.id),
  };
}

export interface SaveOptions { payment?: Omit<PaymentDraft, 'direction' | 'party_id' | 'date' | 'allocations'> | null; skipCreditCheck?: boolean }

/** Create or revise a document. Posting types post stock + journals immediately (offline-safe). */
export async function saveDocument(ctx: AppContext, draft: DocDraft, opts: SaveOptions = {}): Promise<Document> {
  if (!canCreateDoc(ctx.role, draft.doc_type, ctx.settings.staffAccess)) throw new Error('Your role cannot create this document');
  if (draft.id) {
    const existing = await ctx.db.documents.get(draft.id);
    if (existing && existing.status === 'posted') return reviseDocument(ctx, existing.id, draft, opts);
  }
  validate(draft);
  const roundTo = ctx.settings.transaction.roundOff.to;
  const result = await tx(ctx, async () => {
    const existing = draft.id ? await ctx.db.documents.get(draft.id) : undefined;
    const isPosting = POSTING_DOCS.includes(draft.doc_type) && draft.status !== 'draft';
    let doc = computeDocument({ ...existing, ...draft, id: draft.id ?? uuid(), status: draft.status === 'draft' ? 'draft' : isPosting ? 'posted' : existing?.status ?? 'open' }, roundTo);
    if (!doc.number && !doc.temp_number && doc.status !== 'draft') Object.assign(doc, await assignNumber(ctx, doc.doc_type, doc.date));
    if (!doc.location_id) doc.location_id = await defaultLocation(ctx, draft.doc_type === 'grn' || draft.doc_type === 'purchase_bill' ? 'warehouse' : 'shop');
    if (isPosting) doc = await applyPosting(ctx, doc);
    doc = (await put(ctx, 'documents', doc, { action: existing ? 'edit' : 'create', old: existing })) as Document;
    // mark sources converted
    for (const s of await docsByIds(ctx, doc.source_ids)) if (s.status === 'open') await put(ctx, 'documents', { ...s, status: 'converted' });
    // payment taken with the bill
    const payAmt = sum((opts.payment?.splits ?? []).map((s) => s.amount));
    if (opts.payment && payAmt.greaterThan(0) && ['sale_invoice', 'purchase_bill', 'expense', 'sale_return', 'purchase_return'].includes(doc.doc_type)) {
      const inward = doc.doc_type === 'sale_invoice' || doc.doc_type === 'purchase_return';
      await savePayment(ctx, {
        ...opts.payment,
        direction: inward ? 'in' : 'out',
        party_id: doc.party_id ?? null,
        date: doc.date,
        allocations: [{ document_id: doc.id, amount: m2s(Dec.min(payAmt, D(doc.grand_total))) }],
        autoAllocate: false,
        counterAccount: doc.doc_type === 'sale_return' ? AC.DEBTORS : doc.doc_type === 'purchase_return' ? AC.CREDITORS : doc.doc_type === 'expense' && !doc.party_id ? AC.ACCRUED : undefined,
      }, { inTx: true });
    }
    // credit note applied to its invoice
    if (doc.doc_type === 'sale_return' || doc.doc_type === 'purchase_return') {
      for (const s of doc.source_ids ?? []) await recomputeDocPaid(ctx, s);
    }
    await recomputeDocPaid(ctx, doc.id);
    return (await ctx.db.documents.get(doc.id))!;
  });
  ctx.onChange?.({ table: 'documents', ids: [result.id, ...(result.source_ids ?? [])], dates: [result.date] });
  return result;
}

function validate(d: DocDraft) {
  if (!d.date) throw new Error('Date is required');
  if (!d.lines?.length) throw new Error('Add at least one line');
  for (const l of d.lines) {
    if (!l.description && !l.item_id) throw new Error('Each line needs an item or description');
    if (D(l.qty).lessThanOrEqualTo(0)) throw new Error('Quantity must be more than zero');
    if (D(l.rate).isNegative()) throw new Error('Rate cannot be negative');
  }
  if (['purchase_order', 'grn', 'purchase_bill', 'purchase_return', 'sale_return'].includes(d.doc_type) && !d.party_id) throw new Error('Choose a party');
  if (d.doc_type === 'sale_invoice' && !d.party_id && !d.simplified && !d.party_name) throw new Error('Choose a customer, or use a simplified (walk-in) invoice');
}

/** Stock movements, costs and the journal for a posting document. */
async function applyPosting(ctx: AppContext, doc: Document): Promise<Document> {
  const sources = await docsByIds(ctx, doc.source_ids);
  const fromChallan = doc.doc_type === 'sale_invoice' && sources.some((s) => s.doc_type === 'delivery_challan');
  const fromGrn = doc.doc_type === 'purchase_bill' && sources.some((s) => s.doc_type === 'grn');
  const fx = D(doc.fx_rate || 1);
  const c = calcBill({ lines: doc.lines, charges: doc.charges, tax_inclusive: doc.tax_inclusive, bill_discount_type: doc.bill_discount_type, bill_discount_value: doc.bill_discount_value });
  const chargesAED = r2(c.charges_taxable.times(fx));
  const linesAED = c.lines.map((l) => r2(l.taxable.times(fx)));
  const linesTotalAED = sum(linesAED);
  const effect = STOCK_EFFECT[doc.doc_type];
  const lineCosts: Decimal[] = [];
  const lines: DocLine[] = [];

  for (let i = 0; i < doc.lines.length; i++) {
    const l = doc.lines[i];
    const item: Item | undefined = l.item_id ? await ctx.db.items.get(l.item_id) : undefined;
    let cost = new Dec(0);
    if (item && !item.is_service && effect) {
      const qty = toBaseQty(l.qty, l.unit, item);
      const loc = l.location_id ?? doc.location_id!;
      if (fromChallan) {
        // copy cost from the challan line (stock already moved)
        const src = sources.flatMap((s) => s.lines).find((sl) => sl.item_id === l.item_id);
        cost = src?.cost ? r2(D(src.cost).dividedBy(D(src.qty)).times(D(l.qty))) : new Dec(0);
      } else if (effect < 0) {
        if (doc.doc_type === 'purchase_return') {
          cost = linesAED[i];
        } else {
          if (!ctx.settings.transaction.allowNegativeStock) {
            const pos = await stockPosition(ctx, item.id);
            const avail = pos.byLocation.get(loc) ?? new Dec(0);
            if (avail.lessThan(qty)) throw new Error(`Not enough stock: ${item.name} has ${avail.toFixed(2)} ${item.unit} at this location`);
          }
          cost = (await issueCost(ctx, item, qty)).value;
        }
        await addMovement(ctx, { date: doc.date, item_id: item.id, location_id: loc, qty: q2s(qty.negated()), unit_cost: qty.isZero() ? '0' : cost.dividedBy(qty).toFixed(4), value: m2s(cost.negated()), source_type: doc.doc_type, source_id: doc.id });
      } else if (!fromGrn) {
        // stock in: purchases at landed value (line + share of charges); returns at original/average cost
        if (doc.doc_type === 'sale_return') {
          const inv = sources.find((s) => s.doc_type === 'sale_invoice');
          const src = inv?.lines.find((sl) => sl.item_id === l.item_id);
          cost = src?.cost && !D(src.qty).isZero() ? r2(D(src.cost).dividedBy(D(src.qty)).times(D(l.qty))) : (await issueCost(ctx, item, qty)).value;
        } else {
          const share = linesTotalAED.isZero() ? new Dec(0) : r2(chargesAED.times(linesAED[i]).dividedBy(linesTotalAED));
          cost = linesAED[i].plus(share);
        }
        await addMovement(ctx, { date: doc.date, item_id: item.id, location_id: loc, qty: q2s(qty), unit_cost: qty.isZero() ? '0' : cost.dividedBy(qty).toFixed(4), value: m2s(cost), source_type: doc.doc_type, source_id: doc.id });
      }
    }
    lineCosts.push(cost);
    lines.push({ ...l, cost: m2s(cost) });
  }

  // Purchase bill from GRN: clear GRNI and push any price difference into stock value
  let grnValue: Decimal | undefined;
  if (fromGrn) {
    grnValue = sum(sources.filter((s) => s.doc_type === 'grn').map((g) => r2(D(g.subtotal).times(D(g.fx_rate || 1)))));
    const diff = linesTotalAED.plus(chargesAED).minus(grnValue);
    if (!diff.isZero()) {
      let left = diff;
      const stockLines = doc.lines.map((l, i) => ({ l, i })).filter(({ l }) => l.item_id);
      for (let k = 0; k < stockLines.length; k++) {
        const { l, i } = stockLines[k];
        const share = k === stockLines.length - 1 ? left : r2(diff.times(linesAED[i]).dividedBy(linesTotalAED.isZero() ? 1 : linesTotalAED));
        left = left.minus(share);
        await addMovement(ctx, { date: doc.date, item_id: l.item_id!, location_id: l.location_id ?? doc.location_id!, qty: '0.000', unit_cost: '0', value: m2s(share), source_type: 'price_adjustment', source_id: doc.id, reason: 'Bill price vs GRN' });
      }
    }
  }

  let expenseAccount: string | undefined;
  if (doc.doc_type === 'expense' && doc.expense_category_id) expenseAccount = (await ctx.db.expense_categories.get(doc.expense_category_id))?.account_code;

  const posted = { ...doc, lines };
  const jl = postDocument(posted, {
    lineCosts, stockAlreadyMoved: fromChallan, grnValue, expenseAccount, standardVatRate: ctx.settings.taxes.standardVatRate, roundTo: ctx.settings.transaction.roundOff.to,
  });
  const party = doc.party_id ? await ctx.db.parties.get(doc.party_id) : null;
  await postJournal(ctx, { date: doc.date, source_type: doc.doc_type, source_id: doc.id, narration: `${labelOf(doc.doc_type)} ${doc.number ?? doc.temp_number ?? ''}${party ? ' – ' + party.name : doc.party_name ? ' – ' + doc.party_name : ''}`, lines: jl });
  return posted;
}

const labelOf = (t: DocType) => ({ sale_invoice: 'Sale', sale_return: 'Sales return', delivery_challan: 'Delivery', grn: 'Goods received', purchase_bill: 'Purchase', purchase_return: 'Purchase return', expense: 'Expense' } as Record<string, string>)[t] ?? t;

/** paid / balance = payments allocated + credit notes applied. */
export async function recomputeDocPaid(ctx: AppContext, docId: string) {
  const doc = await ctx.db.documents.get(docId);
  if (!doc) return;
  const pays = (await ctx.db.payments.where('company_id').equals(ctx.companyId).toArray()).filter((p) => p.status === 'posted' && !p.deleted_at);
  let paid = sum(pays.flatMap((p) => p.allocations.filter((a) => a.document_id === docId).map((a) => a.amount)));
  if (doc.doc_type === 'sale_invoice' || doc.doc_type === 'purchase_bill') {
    const retType = doc.doc_type === 'sale_invoice' ? 'sale_return' : 'purchase_return';
    const notes = (await ctx.db.documents.where('[company_id+doc_type]').equals([ctx.companyId, retType]).toArray()).filter((r) => r.status === 'posted' && !r.deleted_at && r.source_ids?.includes(docId));
    paid = paid.plus(sum(notes.map((n) => n.grand_total)));
  }
  if (doc.doc_type === 'sale_return' || doc.doc_type === 'purchase_return') {
    // a note against an invoice is fully applied
    if (doc.source_ids?.length) paid = D(doc.grand_total);
  }
  const p = Dec.min(paid, D(doc.grand_total));
  const balance = D(doc.grand_total).minus(p);
  if (m2s(p) !== doc.paid || m2s(balance) !== doc.balance) await put(ctx, 'documents', { ...doc, paid: m2s(p), balance: m2s(balance) });
}

/** Posted documents are never deleted: they are cancelled with a reason (reversing stock + journals). */
export async function cancelDocument(ctx: AppContext, id: string, reason: string, opts: { superseded?: boolean } = {}) {
  if (!opts.superseded) assertMayChangeSaved(ctx);
  if (!reason?.trim()) throw new Error('Please give a reason for cancelling');
  const res = await tx(ctx, async () => {
    const doc = await ctx.db.documents.get(id);
    if (!doc) throw new Error('Document not found');
    if (doc.status === 'cancelled' || doc.status === 'superseded') throw new Error('Already cancelled');
    const children = (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray()).filter((d) => d.source_ids?.includes(id) && d.status === 'posted' && !d.deleted_at);
    if (!opts.superseded && children.length && ['delivery_challan', 'grn', 'sale_invoice', 'purchase_bill'].includes(doc.doc_type)) {
      throw new Error(`Cancel ${children.map((c) => c.number ?? c.temp_number).join(', ')} first`);
    }
    if (doc.status === 'posted') {
      await voidMovements(ctx, id);
      await reverseSourceJournals(ctx, id, new Date().toISOString().slice(0, 10), reason);
      if (!opts.superseded) {
        // payments against this bill become advances
        const pays = (await ctx.db.payments.where('company_id').equals(ctx.companyId).toArray()).filter((p) => p.allocations.some((a) => a.document_id === id));
        for (const p of pays) await put(ctx, 'payments', { ...p, allocations: p.allocations.filter((a) => a.document_id !== id) } as Payment);
      }
    }
    const updated = { ...doc, status: opts.superseded ? 'superseded' : 'cancelled', cancel_reason: reason } as Document;
    await put(ctx, 'documents', updated, { action: 'cancel', old: doc });
    // re-open sources with no other live child
    for (const s of await docsByIds(ctx, doc.source_ids)) {
      const others = (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray()).filter((d) => d.id !== id && d.source_ids?.includes(s.id) && !['cancelled', 'superseded'].includes(d.status));
      if (!others.length && s.status === 'converted') await put(ctx, 'documents', { ...s, status: 'open' });
      await recomputeDocPaid(ctx, s.id);
    }
    return updated;
  });
  ctx.onChange?.({ table: 'documents', ids: [id], dates: [res.date] });
  return res;
}

/** Edit of a posted document: the old one is superseded (kept for audit) and a new version takes its number. */
/** Staff may cancel or change a saved bill only when the Admin allows it. */
function assertMayChangeSaved(ctx: AppContext) {
  if (ctx.role === 'staff' && !ctx.settings.staffAccess?.cancel) throw new Error('Only an Admin can cancel or change a saved bill');
}

export async function reviseDocument(ctx: AppContext, id: string, draft: DocDraft, opts: SaveOptions = {}): Promise<Document> {
  assertMayChangeSaved(ctx);
  validate(draft);
  const old = await ctx.db.documents.get(id);
  if (!old) throw new Error('Document not found');
  const newId = uuid();
  await tx(ctx, async () => {
    const versions = (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray()).filter((d) => d.number?.startsWith(`${old.number}/v`)).length;
    await cancelDocument(ctx, id, 'Edited – replaced by new version', { superseded: true });
    const cur = (await ctx.db.documents.get(id))!;
    if (cur.number) await put(ctx, 'documents', { ...cur, number: `${cur.number}/v${versions + 1}` });
    // payments follow the new version
    const pays = (await ctx.db.payments.where('company_id').equals(ctx.companyId).toArray()).filter((p) => p.allocations.some((a) => a.document_id === id));
    await saveDocument(ctx, { ...draft, id: newId, number: old.number, temp_number: old.temp_number, revision_of: id, status: undefined, paid: '0', balance: undefined }, { ...opts });
    for (const p of pays) await put(ctx, 'payments', { ...p, allocations: p.allocations.map((a) => (a.document_id === id ? { ...a, document_id: newId } : a)) } as Payment);
    await recomputeDocPaid(ctx, newId);
  });
  return (await ctx.db.documents.get(newId))!;
}

/** Open bills (balance > 0) for a party, oldest first. */
export async function openBills(ctx: AppContext, partyId: string | null, direction: 'in' | 'out') {
  const types: DocType[] = direction === 'in' ? ['sale_invoice'] : ['purchase_bill', 'expense'];
  return (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray())
    .filter((d) => types.includes(d.doc_type) && d.status === 'posted' && !d.deleted_at && (partyId ? d.party_id === partyId : !d.party_id) && D(d.balance).greaterThan(0))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function listDocuments(ctx: AppContext, types: DocType[], filter: { from?: string; to?: string; party_id?: string; includeCancelled?: boolean } = {}) {
  return (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray())
    .filter((d) => types.includes(d.doc_type) && !d.deleted_at && (filter.includeCancelled || !['cancelled', 'superseded'].includes(d.status)))
    .filter((d) => (!filter.from || d.date >= filter.from) && (!filter.to || d.date <= filter.to) && (!filter.party_id || d.party_id === filter.party_id))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.number ?? b.temp_number ?? '').localeCompare(a.number ?? a.temp_number ?? ''));
}

/** Document chain: ancestors and descendants (for "links to the ones before it"). */
export async function documentChain(ctx: AppContext, id: string): Promise<Document[]> {
  const all = (await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray()).filter((d) => !d.deleted_at);
  const byId = new Map(all.map((d) => [d.id, d]));
  const seen = new Set<string>();
  const walkUp = (d: Document) => { for (const s of d.source_ids ?? []) { const p = byId.get(s); if (p && !seen.has(p.id)) { seen.add(p.id); walkUp(p); } } };
  const walkDown = (d: Document) => { for (const c of all.filter((x) => x.source_ids?.includes(d.id))) if (!seen.has(c.id)) { seen.add(c.id); walkDown(c); } };
  const me = byId.get(id);
  if (!me) return [];
  seen.add(id);
  walkUp(me);
  walkDown(me);
  return [...seen].map((x) => byId.get(x)!).sort((a, b) => a.date.localeCompare(b.date) || a.created_at.localeCompare(b.created_at));
}
