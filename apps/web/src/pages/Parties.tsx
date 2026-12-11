import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { FileSpreadsheet, MessageCircle, Pencil, Plus, Printer, Trash2, Upload } from 'lucide-react';
import { D, EMIRATES, formatDateDMY, todayDubai, type Party } from '@fabricbooks/core';
import { live, type Named, openBills, partyBalance, reminderMessage, reportById, reportToExcel, saveParty, softDelete, displayNumber } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { money, useCompany, useParties, useQ } from '../app/hooks';
import { Badge, Button, Card, Check, DataTable, Field, Input, Modal, PageHeader, Select, Stat, Tabs, Textarea, useAction } from '../components/ui';
import { MIME, openUrl, saveFile } from '../lib/platform';
import { pdfBytes, reportDefinition } from '../lib/pdf';
import { ImportDialog } from '../components/ImportDialog';

const blank = (): Partial<Party> & { name: string } => ({ name: '', kind: 'customer', emirate: 'DXB', credit_days: 30, credit_limit: '0', opening_balance: '0', opening_date: todayDubai() });

export function PartyForm({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: Partial<Party> & { name: string } }) {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const [p, setP] = useState(initial);
  const set = (x: Partial<Party>) => setP({ ...p, ...x });
  const groups = useQ(['pgroups'], (c) => live<Named>(c.db, 'party_groups', c.companyId)).data ?? [];
  return (
    <Modal open={open} onClose={onClose} title={p.id ? `Edit ${p.name}` : 'New party'} wide footer={<>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      <Button disabled={busy} onClick={() => run(async () => { await saveParty(ctx, p); app.changed('parties'); onClose(); }, 'Saved')}>Save</Button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" className="sm:col-span-2"><Input value={p.name} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
        <Field label="Type"><Select value={p.kind} onChange={(e) => set({ kind: e.target.value as Party['kind'] })} options={[{ value: 'customer', label: 'Customer' }, { value: 'supplier', label: 'Supplier' }, { value: 'both', label: 'Both' }]} /></Field>
        <Field label="TRN" hint="15 digits"><Input inputMode="numeric" maxLength={15} value={p.trn ?? ''} onChange={(e) => set({ trn: e.target.value.replace(/\D/g, '') })} /></Field>
        <Field label="Phone"><Input value={p.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="WhatsApp" hint="With country code, e.g. 971501234567"><Input value={p.whatsapp ?? ''} onChange={(e) => set({ whatsapp: e.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={p.email ?? ''} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Emirate"><Select value={p.emirate ?? ''} onChange={(e) => set({ emirate: e.target.value as Party['emirate'] })} options={[...Object.entries(EMIRATES).map(([value, label]) => ({ value, label })), { value: 'OUTSIDE_UAE', label: 'Outside UAE' }]} /></Field>
        <Field label="Group"><Select value={p.group_id ?? ''} onChange={(e) => set({ group_id: e.target.value || null })} options={groups.map((g) => ({ value: g.id, label: g.name }))} placeholder="—" /></Field>
        <Field label="Address" className="sm:col-span-3"><Input value={p.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
        <Field label="Credit limit (AED)" hint="0 = no limit"><Input inputMode="decimal" value={p.credit_limit ?? '0'} onChange={(e) => set({ credit_limit: e.target.value })} /></Field>
        <Field label="Credit days"><Input inputMode="numeric" value={p.credit_days ?? ''} onChange={(e) => set({ credit_days: Number(e.target.value) || 0 })} /></Field>
        <Field label="Currency"><Select value={p.currency ?? 'AED'} onChange={(e) => set({ currency: e.target.value })} options={ctx.settings.currency.enabled.map((c) => ({ value: c, label: c }))} /></Field>
        <Field label="Opening balance" hint="+ they owe you · − you owe them"><Input inputMode="decimal" value={p.opening_balance ?? '0'} onChange={(e) => set({ opening_balance: e.target.value })} /></Field>
        <Field label="As of"><Input type="date" value={p.opening_date ?? ''} onChange={(e) => set({ opening_date: e.target.value })} /></Field>
        <div className="flex items-end"><Check label="Walk-in / cash customer" checked={!!p.is_walk_in} onChange={(v) => set({ is_walk_in: v })} /></div>
        {ctx.settings.party.additionalFields.map((f) => (
          <Field key={f.key} label={f.label}><Input value={p.custom?.[f.key] ?? ''} onChange={(e) => set({ custom: { ...(p.custom ?? {}), [f.key]: e.target.value } })} /></Field>
        ))}
        <Field label="Notes" className="sm:col-span-3"><Textarea value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
        {p.flagged && <div className="sm:col-span-3"><Check label="Flagged (bounced cheque) – untick to clear" checked={!!p.flagged} onChange={(v) => set({ flagged: v })} /></div>}
      </div>
    </Modal>
  );
}

export function Parties() {
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const parties = useParties().data ?? [];
  const balances = useQ(['partybal'], async (c) => {
    const m = new Map<string, string>();
    const parts = await c.db.parties.where('company_id').equals(c.companyId).toArray();
    for (const p of parts) m.set(p.id, (await partyBalance(c, p.id)).toFixed(2));
    return m;
  }).data;
  const [tab, setTab] = useState<'all' | 'customer' | 'supplier'>('all');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<(Partial<Party> & { name: string }) | null>(null);
  const [imp, setImp] = useState(false);
  const rows = parties.filter((p) => (tab === 'all' || p.kind === tab || p.kind === 'both') && (!q || `${p.name} ${p.phone ?? ''} ${p.trn ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  void ctx;
  return (
    <div>
      <PageHeader title="Parties" subtitle="Customers and suppliers" actions={app.can('masters', 'create') && <>
        <Button variant="outline" onClick={() => setImp(true)}><Upload size={16} />Import Excel</Button>
        <Button onClick={() => setEdit(blank())}><Plus size={16} />New party</Button>
      </>} />
      <Tabs tabs={[{ id: 'all', label: 'All' }, { id: 'customer', label: 'Customers' }, { id: 'supplier', label: 'Suppliers' }]} value={tab} onChange={setTab} />
      <Input className="mb-3 max-w-sm" placeholder="Search name, phone, TRN…" value={q} onChange={(e) => setQ(e.target.value)} />
      <DataTable rows={rows} rowKey={(p) => p.id} onRow={(p) => nav(`/parties/${p.id}`)} cols={[
        { key: 'name', header: 'Name', render: (p) => <span className="font-medium">{p.name} {p.flagged && <Badge color="red">bounced cheque</Badge>}</span> },
        { key: 'kind', header: 'Type', render: (p) => p.kind },
        { key: 'phone', header: 'Phone', render: (p) => p.phone },
        { key: 'trn', header: 'TRN', render: (p) => p.trn },
        { key: 'bal', header: 'Balance', align: 'right', render: (p) => { const b = D(balances?.get(p.id) ?? 0); return b.isZero() ? '—' : <span className={b.isPositive() ? 'text-emerald-700' : 'text-red-600'}>{money(b.abs())} {b.isPositive() ? 'to receive' : 'to pay'}</span>; } },
      ]} />
      {edit && <PartyForm open initial={edit} onClose={() => setEdit(null)} />}
      {imp && <ImportDialog kind="parties" onClose={() => setImp(false)} />}
    </div>
  );
}

export function PartyDetail() {
  const { id } = useParams<{ id: string }>();
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const company = useCompany().data;
  const party = useParties().data?.find((p) => p.id === id);
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(todayDubai());
  const [edit, setEdit] = useState(false);
  const bal = useQ(['pbal', id], (c) => partyBalance(c, id!)).data;
  const bills = useQ(['pbills', id], async (c) => [...(await openBills(c, id!, 'in')), ...(await openBills(c, id!, 'out'))]).data ?? [];
  const stmt = useQ(['pstmt', id, from, to], (c) => reportById('party_statement')!.run(c, { from, to, party_id: id })).data;
  const period = useMemo(() => `${formatDateDMY(from)} – ${formatDateDMY(to)}`, [from, to]);
  if (!party) return <p className="text-slate-500">Loading…</p>;
  const b = D(bal ?? 0);
  return (
    <div>
      <PageHeader title={party.name} subtitle={[party.kind, party.phone, party.trn && `TRN ${party.trn}`].filter(Boolean).join(' · ')} actions={<>
        {app.can('masters', 'edit') && <Button variant="outline" onClick={() => setEdit(true)}><Pencil size={16} />Edit</Button>}
        {app.can('masters', 'edit') && <Button variant="ghost" onClick={() => run(async () => { if (!confirm(`Delete ${party.name}? Their past documents stay.`)) return; await softDelete(ctx, 'parties', party.id); app.changed('parties'); nav('/parties'); }, 'Deleted')}><Trash2 size={16} /></Button>}
        {party.kind !== 'supplier' && app.can('sales', 'create') && <Button onClick={() => nav(`/docs/sale_invoice/new?party=${party.id}`)}><Plus size={16} />Invoice</Button>}
        {party.kind !== 'customer' && app.can('purchases', 'create') && <Button variant="secondary" onClick={() => nav(`/docs/purchase_bill/new?party=${party.id}`)}><Plus size={16} />Purchase</Button>}
        {app.can('payments', 'create') && <Button variant="secondary" onClick={() => nav(`/payments/${b.isNegative() ? 'out' : 'in'}/new?party=${party.id}`)}>Payment</Button>}
      </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={b.isNegative() ? 'You owe' : 'They owe you'} value={`AED ${money(b.abs())}`} tone={b.isNegative() ? 'red' : b.isPositive() ? 'green' : undefined} />
        <Stat label="Credit limit" value={D(party.credit_limit ?? 0).isZero() ? 'No limit' : `AED ${money(party.credit_limit)}`} sub={`${party.credit_days ?? ctx.settings.transaction.defaultCreditDays} credit days`} />
        <Stat label="Open bills" value={bills.length} />
        {party.flagged && <Stat label="Warning" value="Bounced cheque" tone="red" />}
      </div>
      {bills.length > 0 && (
        <Card title="Unpaid bills" className="mb-4">
          <DataTable rows={bills} rowKey={(d) => d.id} onRow={(d) => nav(`/doc/${d.id}`)} cols={[
            { key: 'n', header: 'Number', render: (d) => displayNumber(d) }, { key: 'd', header: 'Date', render: (d) => formatDateDMY(d.date) },
            { key: 'due', header: 'Due', render: (d) => <span className={d.due_date && d.due_date < todayDubai() ? 'text-red-600' : ''}>{formatDateDMY(d.due_date)}</span> },
            { key: 't', header: 'Total', align: 'right', render: (d) => money(d.grand_total) }, { key: 'b', header: 'Balance', align: 'right', render: (d) => money(d.balance) },
          ]} />
        </Card>
      )}
      <Card title="Statement" actions={<>
        <Input type="date" className="h-8 w-36" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <Input type="date" className="h-8 w-36" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        <Button size="sm" variant="outline" disabled={busy || !stmt} onClick={() => run(async () => saveFile(`Statement ${party.name}.pdf`, await pdfBytes(reportDefinition(company?.name ?? '', `Statement – ${party.name}`, period, stmt!, ctx.settings.print.accentColor)), MIME.pdf))}><Printer size={14} />PDF</Button>
        <Button size="sm" variant="outline" disabled={busy || !stmt} onClick={() => run(async () => { const f = await reportToExcel(ctx, `Statement ${party.name}`, period, stmt!); await saveFile(f.fileName, f.data, MIME.xlsx); })}><FileSpreadsheet size={14} />Excel</Button>
        {(party.whatsapp || party.phone) && b.isPositive() && <Button size="sm" variant="outline" onClick={() => run(async () => openUrl((await reminderMessage(ctx, party.id)).url))}><MessageCircle size={14} />Reminder</Button>}
      </>}>
        {stmt && <ReportTable r={stmt} />}
      </Card>
      {edit && <PartyForm open initial={party} onClose={() => setEdit(false)} />}
    </div>
  );
}

// small shared renderer (also used by Reports page)
import type { ReportResult } from '@fabricbooks/db';
export function ReportTable({ r, onDrill }: { r: ReportResult; onDrill?: (i: number) => void }) {
  const right = (t: string) => ['money', 'qty', 'pct', 'int'].includes(t);
  const fmt = (v: unknown, t: string) => (v === null || v === undefined || v === '' ? '' : t === 'money' ? money(v) : t === 'qty' ? money(v) : t === 'date' ? formatDateDMY(String(v)) : t === 'pct' ? `${v}%` : String(v));
  const totals = r.columns.filter((c) => c.total).length ? r.columns.map((c) => (c.total ? r.rows.reduce((a, row) => a.plus(D((row[c.key] as string) ?? 0)), D(0)) : null)) : null;
  if (!r.rows.length) return <p className="py-6 text-center text-sm text-slate-500">No data for this period.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr>{r.columns.map((c) => <th key={c.key} className={`px-2 py-2 ${right(c.type) ? 'text-right' : ''}`}>{c.header}</th>)}</tr></thead>
        <tbody>{r.rows.map((row, i) => (
          <tr key={i} className={`border-t ${r.drill?.[i] && onDrill ? 'cursor-pointer hover:bg-brand-50/50' : ''}`} onClick={() => r.drill?.[i] && onDrill?.(i)}>
            {r.columns.map((c) => <td key={c.key} className={`px-2 py-1.5 ${right(c.type) ? 'num text-right' : ''}`}>{fmt(row[c.key], c.type)}</td>)}
          </tr>
        ))}</tbody>
        {totals && <tfoot className="border-t-2 bg-slate-50 font-semibold"><tr>{totals.map((t, i) => <td key={i} className="num px-2 py-2 text-right">{i === 0 ? <span className="float-left">Total</span> : t ? money(t) : ''}</td>)}</tr></tfoot>}
      </table>
      {r.note && <p className="mt-2 text-xs text-slate-500">{r.note}</p>}
    </div>
  );
}
