import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Camera, Plus, Trash2 } from 'lucide-react';
import {
  D, DOC_LABELS, EMIRATES, STOCK_EFFECT, addDays, canSeePrices, todayDubai, type DocCharge, type DocLine, type DocType, type Item, type Party, type PaymentMode, type VatCategory, type BillFill,
} from '@fabricbooks/core';
import {
  checkCreditLimit, computeDocument, convertDocument, isDateLocked, isSalesType, saveDocument, saveParty, stockTable, uuid, type DocDraft,
} from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { money, qty, useBanks, useExpenseCats, useItems, useLocations, useParties, useQ } from '../app/hooks';
import { Button, Card, Check, Field, Input, PageHeader, Select, Textarea, useAction } from '../components/ui';
import { ItemPicker, PartyPicker } from '../components/pickers';
import { BillPhotoDialog } from '../components/BillPhoto';

const PAY_DOCS: DocType[] = ['sale_invoice', 'purchase_bill', 'expense'];
const emptyLine = (vat: string): DocLine => ({ id: uuid(), item_id: null, description: '', qty: '1', unit: 'yard', rate: '0', discount_type: 'pct', discount_value: '0', vat_rate: vat, vat_category: 'standard' });

export function DocEditor() {
  const { type, id } = useParams<{ type: DocType; id?: string }>();
  const [sp] = useSearchParams();
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const parties = useParties().data ?? [];
  const items = useItems().data ?? [];
  const locations = useLocations().data ?? [];
  const banks = useBanks().data ?? [];
  const cats = useExpenseCats().data ?? [];
  const stock = useQ(['stockmap'], async (c) => new Map((await stockTable(c)).map((r) => [r.item.id, r.qty.toFixed(2)]))).data;
  const s = ctx.settings;
  const vat = s.taxes.vatRegistered ? s.taxes.standardVatRate : '0';
  const docType = (type ?? 'sale_invoice') as DocType;
  const sales = isSalesType(docType);
  const isExpense = docType === 'expense';
  const showPrices = canSeePrices(ctx.role);

  const [d, setD] = useState<DocDraft | null>(null);
  const [revisingId, setRevisingId] = useState<string | null>(null);
  const [pay, setPay] = useState<{ amount: string; mode: PaymentMode; account_id: string; cheque_no: string; cheque_date: string; bank_name: string; full: boolean }>({ amount: '', mode: s.transaction.defaultPaymentMode, account_id: '', cheque_no: '', cheque_date: todayDubai(), bank_name: '', full: false });
  const [wholesale, setWholesale] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  // initialise: new / convert (?from=a,b) / revise (:id)
  useEffect(() => {
    (async () => {
      const from = sp.get('from');
      if (id) {
        const doc = await ctx.db.documents.get(id);
        if (!doc) return;
        setRevisingId(doc.status === 'posted' ? doc.id : null);
        setD({ ...doc, lines: doc.lines.map((l) => ({ ...l })) });
      } else if (from) {
        setD(await convertDocument(ctx, from.split(','), docType));
      } else {
        const today = todayDubai();
        const party = sp.get('party');
        // ?item= from the QR scanner: start the bill with that fabric
        const pre = items.find((x) => x.id === sp.get('item'));
        const first = emptyLine(vat);
        if (pre && sales) Object.assign(first, { item_id: pre.id, description: [pre.name, pre.design_no, pre.colour].filter(Boolean).join(' '), unit: pre.unit, rate: pre.sale_price ?? '0', vat_rate: s.taxes.vatRegistered ? pre.vat_rate : '0', vat_category: s.taxes.vatRegistered ? pre.vat_category : 'exempt' });
        setD({
          doc_type: docType, date: today, due_date: ['sale_invoice', 'purchase_bill'].includes(docType) ? addDays(today, s.transaction.defaultCreditDays) : null,
          party_id: party, lines: [first], charges: [], tax_inclusive: s.transaction.taxInclusiveDefault, round_off_enabled: s.transaction.roundOff.enabled,
          bill_discount_type: 'pct', bill_discount_value: '0', currency: 'AED', fx_rate: '1', place_of_supply: undefined,
          location_id: locations.find((l) => l.kind === (['grn', 'purchase_bill', 'purchase_order'].includes(docType) ? 'warehouse' : 'shop'))?.id ?? null,
        });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, docType, sp.get('from'), locations.length, sp.get('item') ? items.length : 0]);

  const computed = useMemo(() => {
    if (!d) return null;
    try { return computeDocument({ ...d, lines: d.lines.filter((l) => l.item_id || l.description) }, s.transaction.roundOff.to); } catch { return null; }
  }, [d, s.transaction.roundOff.to]);

  if (!d) return <p className="p-4 text-slate-500">Loading…</p>;
  const set = (patch: Partial<DocDraft>) => setD({ ...d, ...patch });
  const setLine = (i: number, patch: Partial<DocLine>) => set({ lines: d.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) });
  const party = parties.find((p) => p.id === d.party_id);

  const pickParty = (p: Party | null) => {
    if (!p) return set({ party_id: null });
    const days = p.credit_days ?? s.transaction.defaultCreditDays;
    set({
      party_id: p.id, party_name: p.name, place_of_supply: (p.emirate as DocDraft['place_of_supply']) ?? d.place_of_supply,
      currency: !sales && p.currency && p.currency !== 'AED' ? p.currency : d.currency,
      due_date: ['sale_invoice', 'purchase_bill'].includes(docType) ? addDays(d.date, days) : d.due_date,
      simplified: docType === 'sale_invoice' ? !!p.is_walk_in && !p.trn : d.simplified,
    });
  };
  const pickItem = (i: number, it: Item | null) => {
    if (!it) return setLine(i, { item_id: null });
    const rate = sales ? (wholesale ? it.wholesale_price : it.sale_price) : it.purchase_price;
    setLine(i, { item_id: it.id, description: [it.name, it.design_no, it.colour].filter(Boolean).join(' '), unit: it.unit, rate: rate ?? '0', vat_rate: s.taxes.vatRegistered ? it.vat_rate : '0', vat_category: s.taxes.vatRegistered ? it.vat_category : 'exempt' });
  };
  const quickParty = async (name: string) => {
    const p = await saveParty(ctx, { name, kind: sales ? 'customer' : 'supplier' });
    pickParty(p as Party);
  };

  // "Fill from photo": put what was read on the bill into the form (nothing is saved here)
  const applyPhoto = (f: BillFill) => run(async () => {
    setPhotoOpen(false);
    let p: Party | undefined = f.party ? parties.find((x) => x.id === f.party!.id) : undefined;
    if (!p && f.newParty && app.can('masters', 'create')) {
      const np = f.newParty;
      p = (await saveParty(ctx, { name: np.name ?? `TRN ${np.trn}`, kind: sales ? 'customer' : 'supplier', trn: np.trn ?? undefined, phone: np.phone ?? undefined, address: np.address ?? undefined })) as Party;
    }
    const date = f.date ?? d.date;
    const days = p?.credit_days ?? s.transaction.defaultCreditDays;
    const lines: DocLine[] = f.lines.map((l) => {
      const it = items.find((x) => x.id === l.item_id);
      // staff who cannot see prices still get the price list rate on sales, not the paper's
      const rate = !showPrices && it ? (sales ? it.sale_price : it.purchase_price) ?? l.rate : l.rate;
      return { ...emptyLine(vat), item_id: l.item_id, description: l.description, qty: l.qty, unit: l.unit, rate, vat_rate: l.vat_rate, vat_category: l.vat_category };
    });
    const patch: Partial<DocDraft> = {
      date,
      due_date: ['sale_invoice', 'purchase_bill', 'proforma', 'estimate'].includes(docType) ? f.due_date ?? (p || !d.due_date ? addDays(date, days) : d.due_date) : d.due_date,
      ...(!sales && f.reference_no ? { reference_no: f.reference_no } : {}),
      ...(f.tax_inclusive !== null && f.tax_inclusive !== undefined ? { tax_inclusive: f.tax_inclusive } : {}),
      ...(!sales && !isExpense && f.currency && s.currency.enabled.includes(f.currency) ? { currency: f.currency, fx_rate: d.currency === f.currency ? d.fx_rate : '0' } : {}),
      ...(lines.length ? { lines } : {}),
    };
    if (p) Object.assign(patch, { party_id: p.id, party_name: p.name, place_of_supply: (p.emirate as DocDraft['place_of_supply']) ?? d.place_of_supply, simplified: docType === 'sale_invoice' ? !!p.is_walk_in && !p.trn : d.simplified });
    else if (f.newParty?.name && docType === 'sale_invoice') Object.assign(patch, { party_name: f.newParty.name, simplified: true });
    if (sales && f.reference_no) patch.notes = [d.notes, `Customer ref: ${f.reference_no}`].filter(Boolean).join('\n');
    setD({ ...d, ...patch });
  }, 'Filled from the photo – check it, then Save');

  const save = (status?: 'draft') => run(async () => {
    const lines = d.lines.filter((l) => l.item_id || l.description);
    if (await isDateLocked(ctx, d.date)) throw new Error('This date is in a closed financial year');
    const draft: DocDraft = { ...d, lines, status };
    if (d.currency !== 'AED' && D(d.fx_rate).lessThanOrEqualTo(0)) throw new Error('Enter the exchange rate');
    if (docType === 'sale_invoice' && d.party_id && computed) {
      const cl = await checkCreditLimit(ctx, d.party_id, computed.grand_total);
      if (cl && cl.exceeded && !confirm(`${cl.party} will go over the credit limit (${money(cl.limit.toString())}). New balance: ${money(cl.after.toString())}. Save anyway?`)) return;
      if (party?.flagged && !confirm(`${party.name} has a bounced cheque on record. Continue?`)) return;
    }
    const amt = pay.full && computed ? computed.grand_total : pay.amount;
    const payment = PAY_DOCS.includes(docType) && D(amt || 0).greaterThan(0) && status !== 'draft'
      ? { splits: [{ mode: pay.mode, amount: amt, account_id: pay.mode === 'cash' ? null : pay.account_id || banks[0]?.id || null, cheque: pay.mode === 'cheque' ? { cheque_no: pay.cheque_no, cheque_date: pay.cheque_date, bank_name: pay.bank_name } : undefined }] }
      : null;
    if (payment && pay.mode !== 'cash' && pay.mode !== 'cheque' && !payment.splits[0].account_id) throw new Error('Add a bank account first (Cash & Bank)');
    if (payment && pay.mode === 'cheque' && !pay.cheque_no) throw new Error('Enter the cheque number');
    const saved = await saveDocument(ctx, revisingId ? { ...draft, id: revisingId } : draft, { payment });
    app.changed('documents');
    nav(`/doc/${saved.id}`, { replace: true });
  }, revisingId ? 'Saved as a new version' : 'Saved');

  const title = `${revisingId ? 'Edit' : 'New'} ${DOC_LABELS[docType]}`;
  const stockWarn = (l: DocLine) => {
    if (!sales || STOCK_EFFECT[docType] !== -1 || !l.item_id || !stock) return null;
    const have = D(stock.get(l.item_id) ?? 0);
    return have.lessThan(D(l.qty)) ? <span className="text-xs text-red-600">Only {qty(have)} in stock</span> : <span className="text-xs text-slate-400">{qty(have)} in stock</span>;
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title={title} subtitle={revisingId ? 'Posted documents are never overwritten: saving creates a new version and keeps the old one in the audit log.' : undefined}
        actions={<Button variant="secondary" onClick={() => setPhotoOpen(true)}><Camera size={16} />Fill from photo</Button>} />
      {photoOpen && <BillPhotoDialog side={sales ? 'buyer' : 'seller'} parties={parties} items={items} onApply={applyPhoto} onClose={() => setPhotoOpen(false)} />}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-2">
            {!isExpense || true ? (
              <Field label={sales ? 'Customer' : isExpense ? 'Supplier (optional)' : 'Supplier'}>
                <PartyPicker parties={parties} value={d.party_id} onChange={pickParty} kind={sales ? 'customer' : 'supplier'} onCreate={app.can('masters', 'create') ? quickParty : undefined} />
              </Field>
            ) : null}
            {docType === 'sale_invoice' && !d.party_id && <Field label="Walk-in name (optional)"><Input value={d.party_name ?? ''} onChange={(e) => set({ party_name: e.target.value, simplified: true })} /></Field>}
            {party && (party.trn || party.flagged) && (
              <div className="text-xs text-slate-500 sm:col-span-2">{party.trn && <>TRN {party.trn} · </>}{party.flagged && <span className="font-semibold text-red-600">Bounced cheque on record</span>}</div>
            )}
            <Field label="Date"><Input type="date" value={d.date} onChange={(e) => set({ date: e.target.value })} /></Field>
            {['sale_invoice', 'purchase_bill', 'proforma', 'estimate'].includes(docType) && <Field label={docType === 'estimate' ? 'Valid until' : 'Due date'}><Input type="date" value={d.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value || null })} /></Field>}
            {!sales && <Field label="Supplier bill / reference no."><Input value={d.reference_no ?? ''} onChange={(e) => set({ reference_no: e.target.value })} /></Field>}
            {isExpense && <Field label="Expense category"><Select value={d.expense_category_id ?? ''} onChange={(e) => set({ expense_category_id: e.target.value || null })} options={cats.map((c) => ({ value: c.id, label: c.name }))} placeholder="Choose…" /></Field>}
            {!isExpense && <Field label="Location"><Select value={d.location_id ?? ''} onChange={(e) => set({ location_id: e.target.value })} options={locations.map((l) => ({ value: l.id, label: l.name }))} /></Field>}
            {s.taxes.vatRegistered && !isExpense && <Field label="Place of supply"><Select value={d.place_of_supply ?? ''} onChange={(e) => set({ place_of_supply: (e.target.value || undefined) as DocDraft['place_of_supply'] })} placeholder="Company emirate" options={[...Object.entries(EMIRATES).map(([value, label]) => ({ value, label })), { value: 'OUTSIDE_UAE', label: 'Outside UAE' }]} /></Field>}
            {!sales && !isExpense && (
              <Field label="Currency">
                <div className="flex gap-2">
                  <Select value={d.currency ?? 'AED'} onChange={(e) => set({ currency: e.target.value, fx_rate: e.target.value === 'AED' ? '1' : d.fx_rate })} options={s.currency.enabled.map((c) => ({ value: c, label: c }))} className="w-28" />
                  {d.currency !== 'AED' && <Input inputMode="decimal" value={d.fx_rate} onChange={(e) => set({ fx_rate: e.target.value })} title="1 unit = ? AED" />}
                </div>
              </Field>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-4">
            {showPrices && <Check label="Rates include VAT" checked={!!d.tax_inclusive} onChange={(v) => set({ tax_inclusive: v })} />}
            {sales && <Check label="Wholesale prices" checked={wholesale} onChange={setWholesale} />}
            {docType === 'sale_invoice' && s.taxes.vatRegistered && <Check label="Simplified tax invoice (walk-in)" checked={!!d.simplified} onChange={(v) => set({ simplified: v })} />}
            {docType === 'purchase_bill' && s.taxes.vatRegistered && <Check label="Import – reverse charge VAT" checked={!!d.reverse_charge} onChange={(v) => set({ reverse_charge: v })} />}
          </div>
        </Card>

        {/* totals */}
        {showPrices && computed && (
          <Card title="Totals" className="lg:row-span-2">
            <dl className="num space-y-1 text-sm">
              <Row k="Total excl. VAT" v={money(computed.subtotal)} />
              <Row k="VAT" v={money(computed.vat_total)} />
              {!D(computed.round_off).isZero() && <Row k="Round off" v={money(computed.round_off)} />}
              <Row k={`Grand total (${d.currency ?? 'AED'})`} v={money(computed.grand_total)} big />
              {d.currency !== 'AED' && <Row k="In AED" v={money(D(computed.grand_total).times(D(d.fx_rate || 0)))} />}
            </dl>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Field label="Bill discount"><Input inputMode="decimal" value={d.bill_discount_value} onChange={(e) => set({ bill_discount_value: e.target.value || '0' })} /></Field>
              <Field label="Type"><Select value={d.bill_discount_type} onChange={(e) => set({ bill_discount_type: e.target.value as 'pct' | 'amt' })} options={[{ value: 'pct', label: '%' }, { value: 'amt', label: 'AED' }]} /></Field>
            </div>
            <div className="mt-2"><Check label="Round off" checked={!!d.round_off_enabled} onChange={(v) => set({ round_off_enabled: v })} /></div>
            {PAY_DOCS.includes(docType) && !revisingId && (
              <div className="mt-4 space-y-2 border-t pt-3">
                <div className="text-sm font-semibold">{sales ? 'Received now' : 'Paid now'}</div>
                <Check label="Full amount" checked={pay.full} onChange={(v) => setPay({ ...pay, full: v })} />
                {!pay.full && <Input inputMode="decimal" placeholder="0.00 (leave empty for credit)" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />}
                <Select value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value as PaymentMode })} options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank transfer' }, { value: 'card', label: 'Card' }, { value: 'cheque', label: 'Cheque' }]} />
                {(pay.mode === 'bank' || pay.mode === 'card') && <Select value={pay.account_id} onChange={(e) => setPay({ ...pay, account_id: e.target.value })} options={banks.map((b) => ({ value: b.id, label: b.name }))} placeholder={banks.length ? undefined : 'No bank account yet'} />}
                {pay.mode === 'cheque' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Input placeholder="Cheque no." value={pay.cheque_no} onChange={(e) => setPay({ ...pay, cheque_no: e.target.value })} />
                    <Input type="date" value={pay.cheque_date} onChange={(e) => setPay({ ...pay, cheque_date: e.target.value })} />
                    <Input placeholder="Bank" className="col-span-2" value={pay.bank_name} onChange={(e) => setPay({ ...pay, bank_name: e.target.value })} />
                  </div>
                )}
              </div>
            )}
          </Card>
        )}

        {/* lines */}
        <Card className="lg:col-span-2" title={isExpense ? 'Expense details' : 'Items'}>
          <div className="flex flex-col gap-3">
            {d.lines.map((l, i) => (
              <div key={l.id} className="grid grid-cols-6 gap-2 rounded-lg border border-slate-200 p-2 xl:grid-cols-12">
                <div className="col-span-6 xl:col-span-5">
                  {isExpense ? <Input placeholder="Description" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} /> : <ItemPicker items={items} value={l.item_id} onChange={(it) => pickItem(i, it)} stock={stock} />}
                  {!isExpense && l.item_id && <Input className="mt-1 h-8 text-xs" value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />}
                  {stockWarn(l)}
                </div>
                <Input className="col-span-2 xl:col-span-1" inputMode="decimal" aria-label="Quantity" placeholder="Qty" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                {!isExpense ? (
                  <Select className="col-span-2 px-1 xl:col-span-1" aria-label="Unit" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} options={unitOptions(items.find((x) => x.id === l.item_id), s.item.units)} />
                ) : <span className="hidden xl:col-span-1 xl:block" />}
                {showPrices && <Input className="col-span-2 xl:col-span-2" inputMode="decimal" aria-label="Rate" placeholder="Rate" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} />}
                {showPrices && (
                  <div className="col-span-3 flex gap-1 xl:col-span-2">
                    <Input inputMode="decimal" aria-label="Discount" placeholder="Disc" value={l.discount_value} onChange={(e) => setLine(i, { discount_value: e.target.value || '0' })} />
                    <Select className="w-16 px-1" aria-label="Discount type" value={l.discount_type} onChange={(e) => setLine(i, { discount_type: e.target.value as 'pct' | 'amt' })} options={[{ value: 'pct', label: '%' }, { value: 'amt', label: 'AED' }]} />
                  </div>
                )}
                {showPrices && s.taxes.vatRegistered && (
                  <Select className="col-span-2 px-1 xl:col-span-1" aria-label="VAT" value={`${l.vat_category}:${l.vat_rate}`} onChange={(e) => { const [c, r] = e.target.value.split(':'); setLine(i, { vat_category: c as VatCategory, vat_rate: r }); }}
                    options={s.taxes.rates.map((r) => ({ value: `${r.category}:${r.rate}`, label: r.category === 'standard' ? `${r.rate}%` : r.category === 'zero' ? '0%' : 'Exempt' }))} />
                )}
                <div className="col-span-1 flex items-center justify-end">
                  <Button variant="ghost" size="icon" aria-label="Remove line" onClick={() => set({ lines: d.lines.length > 1 ? d.lines.filter((_, n) => n !== i) : [emptyLine(vat)] })}><Trash2 size={16} /></Button>
                </div>
                {showPrices && computed?.lines[d.lines.filter((x) => x.item_id || x.description).indexOf(l)] && (
                  <div className="num col-span-6 text-right text-xs text-slate-500 xl:col-span-12">
                    Amount {money(computed.lines[d.lines.filter((x) => x.item_id || x.description).indexOf(l)].taxable)} + VAT {money(computed.lines[d.lines.filter((x) => x.item_id || x.description).indexOf(l)].vat)}
                  </div>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => set({ lines: [...d.lines, emptyLine(vat)] })}><Plus size={14} />Add line</Button>
              {showPrices && !isExpense && ['Delivery', 'Packing', 'Cutting'].map((n) => (
                <Button key={n} variant="outline" size="sm" onClick={() => set({ charges: [...(d.charges ?? []), { id: uuid(), name: n, amount: '0', vat_rate: vat } as DocCharge] })}><Plus size={14} />{n} charge</Button>
              ))}
            </div>
            {(d.charges ?? []).map((c, i) => (
              <div key={c.id} className="flex items-center gap-2">
                <Input value={c.name} onChange={(e) => set({ charges: d.charges!.map((x, n) => (n === i ? { ...x, name: e.target.value } : x)) })} />
                <Input inputMode="decimal" className="w-32" value={c.amount} onChange={(e) => set({ charges: d.charges!.map((x, n) => (n === i ? { ...x, amount: e.target.value || '0' } : x)) })} />
                <Button variant="ghost" size="icon" aria-label="Remove charge" onClick={() => set({ charges: d.charges!.filter((_, n) => n !== i) })}><Trash2 size={16} /></Button>
              </div>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="Notes"><Textarea value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
            {sales && <Field label="Terms (printed)"><Textarea value={d.terms ?? ''} onChange={(e) => set({ terms: e.target.value })} placeholder="Leave empty to use the company default" /></Field>}
          </div>
        </Card>
      </div>
      <div className="sticky bottom-0 z-20 mt-4 flex justify-end gap-2 rounded-xl border bg-white/95 p-3 shadow-lg backdrop-blur">
        <Button variant="ghost" onClick={() => nav(-1)}>Cancel</Button>
        {!revisingId && <Button variant="outline" onClick={() => save('draft')} disabled={busy}>Save draft</Button>}
        <Button onClick={() => save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
      </div>
    </div>
  );
}

const Row = ({ k, v, big }: { k: string; v: string; big?: boolean }) => (
  <div className={`flex justify-between ${big ? 'border-t pt-2 text-base font-bold text-brand' : ''}`}><dt>{k}</dt><dd>{v}</dd></div>
);

function unitOptions(it: Item | undefined, all: string[]) {
  const u = it ? [it.unit, ...(it.alt_unit ? [it.alt_unit] : [])] : all;
  return [...new Set(u)].map((x) => ({ value: x, label: x }));
}
