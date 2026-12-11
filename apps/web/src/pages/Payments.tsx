import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { Ban, Plus, Trash2 } from 'lucide-react';
import { D, fillTemplate, formatAED, formatDateDMY, sum, todayDubai, type Document, type Payment, type PaymentMode } from '@fabricbooks/core';
import { cancelPayment, displayNumber, live, openBills, partyBalance, savePayment, updateChequeStatus, type SplitDraft } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { money, useBanks, useCompany, useParties, useQ } from '../app/hooks';
import { Badge, Button, Card, Check, DataTable, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, useAction } from '../components/ui';
import { PartyPicker } from '../components/pickers';
import { openUrl } from '../lib/platform';

export function PaymentList() {
  const { dir } = useParams<{ dir: 'in' | 'out' }>();
  const nav = useNavigate();
  const app = useApp();
  const ctx = useCtx();
  const { run, busy } = useAction();
  const parties = useParties().data ?? [];
  const pmap = new Map(parties.map((p) => [p.id, p.name]));
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [cancel, setCancel] = useState<Payment | null>(null);
  const [reason, setReason] = useState('');
  const rows = useQ(['payments', dir, from, to], async (c) => (await live<Payment>(c.db, 'payments', c.companyId)).filter((p) => p.direction === dir && p.date >= from && p.date <= to).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const total = sum(rows.filter((p) => p.status === 'posted').map((p) => p.amount));
  return (
    <div>
      <PageHeader title={dir === 'in' ? 'Payment In' : 'Payment Out'} subtitle={`${rows.length} payments · AED ${money(total)}`} actions={app.can('payments', 'create') && <Button onClick={() => nav(`/payments/${dir}/new`)}><Plus size={16} />New</Button>} />
      <div className="mb-3 flex gap-2">
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
      </div>
      <DataTable rows={rows} rowKey={(p) => p.id} cols={[
        { key: 'd', header: 'Date', render: (p) => formatDateDMY(p.date) },
        { key: 'n', header: 'Number', render: (p) => displayNumber(p) },
        { key: 'p', header: 'Party', render: (p) => pmap.get(p.party_id ?? '') ?? (p.notes || '—') },
        { key: 'm', header: 'Mode', render: (p) => p.splits.map((s) => s.mode).join(' + ') },
        { key: 'b', header: 'Bills', render: (p) => `${p.allocations.length} bill(s)` },
        { key: 'a', header: 'Amount', align: 'right', render: (p) => money(p.amount) },
        { key: 's', header: '', render: (p) => (p.status === 'cancelled' ? <Badge color="red">Cancelled</Badge> : app.can('payments', 'cancel') && <Button size="sm" variant="ghost" onClick={() => setCancel(p)}><Ban size={14} /></Button>) },
      ]} />
      <Modal open={!!cancel} onClose={() => setCancel(null)} title="Cancel payment" footer={<>
        <Button variant="ghost" onClick={() => setCancel(null)}>Keep</Button>
        <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => run(async () => { await cancelPayment(ctx, cancel!.id, reason); app.changed('payments'); setCancel(null); setReason(''); }, 'Payment cancelled')}>Cancel payment</Button>
      </>}>
        <p className="mb-2 text-sm text-slate-600">The bills it paid become unpaid again and the accounts are reversed.</p>
        <Field label="Reason"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
    </div>
  );
}

const emptySplit = (mode: PaymentMode): SplitDraft & { _id: string } => ({ _id: crypto.randomUUID(), mode, amount: '', account_id: null, reference: '' });

export function PaymentEditor() {
  const { dir } = useParams<{ dir: 'in' | 'out' }>();
  const [sp] = useSearchParams();
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const parties = useParties().data ?? [];
  const banks = useBanks().data ?? [];
  const company = useCompany().data;
  const [partyId, setPartyId] = useState<string | null>(sp.get('party'));
  const [date, setDate] = useState(todayDubai());
  const [splits, setSplits] = useState([emptySplit(ctx.settings.transaction.defaultPaymentMode)]);
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [auto, setAuto] = useState(true);
  const [notes, setNotes] = useState('');
  const docId = sp.get('doc');

  useEffect(() => {
    if (!docId) return;
    ctx.db.documents.get(docId).then((d) => {
      if (!d) return;
      setPartyId(d.party_id ?? null);
      setAuto(false);
      setAlloc({ [d.id]: d.balance });
      setSplits([{ ...emptySplit(ctx.settings.transaction.defaultPaymentMode), amount: d.balance }]);
    });
  }, [docId, ctx]);

  const bills = useQ(['openbills', partyId, dir], (c) => openBills(c, partyId, dir!), !!partyId || !!docId).data ?? [];
  const bal = useQ(['pbal', partyId], (c) => (partyId ? partyBalance(c, partyId) : Promise.resolve(D(0)))).data;
  const total = useMemo(() => sum(splits.map((s) => s.amount || 0)), [splits]);
  const allocated = sum(Object.values(alloc).map((v) => v || 0));
  const party = parties.find((p) => p.id === partyId);

  const save = () => run(async () => {
    if (total.lessThanOrEqualTo(0)) throw new Error('Enter an amount');
    for (const s of splits) {
      if ((s.mode === 'bank' || s.mode === 'card') && !s.account_id && !banks[0]) throw new Error('Add a bank account first (Cash & Bank)');
      if (s.mode === 'cheque' && !s.cheque?.cheque_no) throw new Error('Enter the cheque number');
    }
    if (allocated.greaterThan(total)) throw new Error('Allocated more than the payment amount');
    const p = await savePayment(ctx, {
      direction: dir!, date, party_id: partyId, notes,
      splits: splits.filter((s) => D(s.amount || 0).greaterThan(0)).map(({ _id, ...s }) => ({ ...s, account_id: s.mode === 'bank' || s.mode === 'card' ? s.account_id || banks[0]?.id : s.account_id })),
      allocations: Object.entries(alloc).filter(([, v]) => D(v || 0).greaterThan(0)).map(([document_id, amount]) => ({ document_id, amount })),
      autoAllocate: auto,
    });
    app.changed('payments');
    if (dir === 'in' && party && (party.whatsapp || party.phone) && confirm('Send a WhatsApp receipt?')) {
      openUrl(`https://wa.me/${(party.whatsapp || party.phone)!.replace(/\D/g, '')}?text=${encodeURIComponent(fillTemplate(ctx.settings.messages.paymentReceiptWhatsApp, { party: party.name, amount: formatAED(p.amount), date: formatDateDMY(p.date), company: company?.name ?? '' }))}`);
    }
    nav(docId ? `/doc/${docId}` : `/payments/${dir}`, { replace: true });
  }, 'Payment saved');

  const setSplit = (i: number, x: Partial<SplitDraft>) => setSplits(splits.map((s, n) => (n === i ? { ...s, ...x } : s)));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={dir === 'in' ? 'Payment In (received)' : 'Payment Out (paid)'} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="grid gap-3">
            <Field label="Party"><PartyPicker parties={parties} value={partyId} onChange={(p) => { setPartyId(p?.id ?? null); setAlloc({}); }} kind={dir === 'in' ? 'customer' : 'supplier'} /></Field>
            {party && bal && <p className="text-sm text-slate-600">Current balance: <b>{money(bal.abs())}</b> {bal.isPositive() ? 'to receive' : bal.isNegative() ? 'to pay' : ''}{party.flagged && <span className="ml-2 text-red-600">⚑ bounced cheque on record</span>}</p>}
            <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
            <div className="text-sm font-semibold">Amount — split across modes if needed</div>
            {splits.map((s, i) => (
              <div key={s._id} className="grid grid-cols-6 gap-2 rounded-lg border p-2">
                <Select className="col-span-2" value={s.mode} onChange={(e) => setSplit(i, { mode: e.target.value as PaymentMode })} options={[{ value: 'cash', label: 'Cash' }, { value: 'bank', label: 'Bank' }, { value: 'card', label: 'Card' }, { value: 'cheque', label: 'Cheque' }]} />
                <Input className="col-span-3" inputMode="decimal" placeholder="0.00" value={s.amount} onChange={(e) => setSplit(i, { amount: e.target.value })} />
                <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => setSplits(splits.length > 1 ? splits.filter((_, n) => n !== i) : splits)}><Trash2 size={16} /></Button>
                {(s.mode === 'bank' || s.mode === 'card') && <Select className="col-span-3" value={s.account_id ?? ''} onChange={(e) => setSplit(i, { account_id: e.target.value })} options={banks.map((b) => ({ value: b.id, label: b.name }))} />}
                {(s.mode === 'bank' || s.mode === 'card') && <Input className="col-span-3" placeholder="Reference" value={s.reference ?? ''} onChange={(e) => setSplit(i, { reference: e.target.value })} />}
                {s.mode === 'cheque' && <>
                  <Input className="col-span-2" placeholder="Cheque no." value={s.cheque?.cheque_no ?? ''} onChange={(e) => setSplit(i, { cheque: { cheque_date: date, ...s.cheque, cheque_no: e.target.value } })} />
                  <Input className="col-span-2" type="date" title="Cheque date (PDC)" value={s.cheque?.cheque_date ?? date} onChange={(e) => setSplit(i, { cheque: { cheque_no: '', ...s.cheque, cheque_date: e.target.value } })} />
                  <Input className="col-span-2" placeholder="Bank" value={s.cheque?.bank_name ?? ''} onChange={(e) => setSplit(i, { cheque: { cheque_no: '', cheque_date: date, ...s.cheque, bank_name: e.target.value } })} />
                </>}
              </div>
            ))}
            <Button variant="secondary" size="sm" onClick={() => setSplits([...splits, emptySplit('cash')])}><Plus size={14} />Add another mode</Button>
            <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
        </Card>
        <Card title="Apply to bills">
          <Check label="Auto: oldest bills first (extra is kept as advance)" checked={auto} onChange={setAuto} />
          <div className="mt-3 flex flex-col gap-2">
            {bills.map((b: Document) => (
              <div key={b.id} className="flex items-center gap-2 text-sm">
                <div className="flex-1"><div className="font-medium">{displayNumber(b)}</div><div className="text-xs text-slate-500">{formatDateDMY(b.date)} · balance {money(b.balance)}</div></div>
                <Input className="w-32" inputMode="decimal" placeholder="0.00" value={alloc[b.id] ?? ''} onChange={(e) => setAlloc({ ...alloc, [b.id]: e.target.value })} />
                <Button size="sm" variant="ghost" onClick={() => setAlloc({ ...alloc, [b.id]: b.balance })}>Full</Button>
              </div>
            ))}
            {!bills.length && <p className="text-sm text-slate-500">{partyId ? 'No unpaid bills – the amount is saved as an advance.' : 'Choose a party to see unpaid bills.'}</p>}
          </div>
          <div className="num mt-4 space-y-1 border-t pt-3 text-sm">
            <div className="flex justify-between"><span>Payment total</span><b>{money(total)}</b></div>
            <div className="flex justify-between"><span>Applied manually</span><span>{money(allocated)}</span></div>
            <div className="flex justify-between text-slate-500"><span>{auto ? 'Rest: auto-applied / advance' : 'Advance'}</span><span>{money(total.minus(allocated))}</span></div>
          </div>
        </Card>
      </div>
      <div className="sticky bottom-0 mt-4 flex justify-end gap-2 rounded-xl border bg-white/95 p-3 shadow-lg">
        <Button variant="ghost" onClick={() => nav(-1)}>Cancel</Button>
        <Button onClick={save} disabled={busy}>Save payment</Button>
      </div>
    </div>
  );
}

export function Cheques() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const parties = useParties().data ?? [];
  const banks = useBanks().data ?? [];
  const pmap = new Map(parties.map((p) => [p.id, p.name]));
  const [tab, setTab] = useState<'received' | 'issued'>('received');
  const [act, setAct] = useState<{ id: string; status: 'deposited' | 'cleared' | 'bounced' | 'cancelled' } | null>(null);
  const [form, setForm] = useState({ date: todayDubai(), account_id: '', notes: '' });
  const list = useQ(['cheques'], async (c) => (await c.db.cheques.where('company_id').equals(c.companyId).toArray()).filter((x) => !x.deleted_at).sort((a, b) => a.cheque_date.localeCompare(b.cheque_date))).data ?? [];
  const rows = list.filter((c) => c.direction === tab);
  const color = { pending: 'amber', deposited: 'teal', cleared: 'green', bounced: 'red', cancelled: 'slate' } as const;
  return (
    <div>
      <PageHeader title="Cheques" subtitle="Post-dated cheques: deposit, clear, bounce" />
      <Tabs tabs={[{ id: 'received', label: 'Received' }, { id: 'issued', label: 'Issued' }]} value={tab} onChange={setTab} />
      <DataTable rows={rows} rowKey={(c) => c.id} cols={[
        { key: 'd', header: 'Cheque date', render: (c) => <span className={c.status === 'pending' && c.cheque_date <= todayDubai() ? 'font-semibold text-red-600' : ''}>{formatDateDMY(c.cheque_date)}</span> },
        { key: 'n', header: 'No.', render: (c) => c.cheque_no },
        { key: 'p', header: 'Party', render: (c) => pmap.get(c.party_id ?? '') },
        { key: 'b', header: 'Bank', render: (c) => c.bank_name },
        { key: 'a', header: 'Amount', align: 'right', render: (c) => money(c.amount) },
        { key: 's', header: 'Status', render: (c) => <Badge color={color[c.status]}>{c.status}</Badge> },
        { key: 'x', header: '', render: (c) => app.can('payments', 'edit') && (
          <div className="flex gap-1">
            {c.status === 'pending' && tab === 'received' && <Button size="sm" variant="outline" onClick={() => setAct({ id: c.id, status: 'deposited' })}>Deposit</Button>}
            {(c.status === 'pending' || c.status === 'deposited') && <Button size="sm" variant="secondary" onClick={() => setAct({ id: c.id, status: 'cleared' })}>Cleared</Button>}
            {c.status !== 'bounced' && c.status !== 'cancelled' && <Button size="sm" variant="danger" onClick={() => setAct({ id: c.id, status: 'bounced' })}>Bounced</Button>}
          </div>
        ) },
      ]} empty="No cheques." />
      <Modal open={!!act} onClose={() => setAct(null)} title={`Mark cheque ${act?.status}`} footer={<>
        <Button variant="ghost" onClick={() => setAct(null)}>Close</Button>
        <Button variant={act?.status === 'bounced' ? 'danger' : 'primary'} disabled={busy} onClick={() => run(async () => { await updateChequeStatus(ctx, act!.id, act!.status, { date: form.date, account_id: form.account_id || banks[0]?.id || null, notes: form.notes }); app.changed('cheques'); setAct(null); }, 'Updated')}>Confirm</Button>
      </>}>
        {act?.status === 'bounced' && <p className="mb-3 rounded bg-red-50 p-2 text-sm text-red-700">The payment is reversed, the bills it paid become unpaid again and the party is flagged.</p>}
        <div className="grid gap-3">
          <Field label="Date"><Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          {act?.status !== 'bounced' && <Field label="Bank account"><Select value={form.account_id} onChange={(e) => setForm({ ...form, account_id: e.target.value })} options={banks.map((b) => ({ value: b.id, label: b.name }))} /></Field>}
          <Field label="Notes"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
