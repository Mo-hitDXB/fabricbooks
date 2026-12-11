import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Plus, Trash2 } from 'lucide-react';
import { AC, D, formatDateDMY, sum, todayDubai, type Account, type AccountType, type Document } from '@fabricbooks/core';
import {
  cancelImportCosting, checkBooks, closeFinancialYear, displayNumber, journals, live, previewLandedCost, saveAccount, saveImportCosting, saveManualJournal,
  type FiscalYear, type ImportCosting as IC,
} from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { itemLabel, money, useAccounts, useItems, useParties, useQ } from '../app/hooks';
import { Badge, Button, Card, DataTable, Field, Input, Modal, PageHeader, Select, Tabs, useAction } from '../components/ui';

const TYPES: AccountType[] = ['asset', 'liability', 'equity', 'income', 'cogs', 'expense'];

export function Accounts() {
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const accts = useAccounts().data ?? [];
  const parties = useParties().data ?? [];
  const [tab, setTab] = useState<'chart' | 'journals' | 'year'>('chart');
  const books = useQ(['checkbooks'], (c) => checkBooks(c)).data;
  const js = useQ(['journals'], async (c) => (await journals(c)).sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))).data ?? [];
  const fys = useQ(['fys'], async (c) => (await live<FiscalYear>(c.db, 'fiscal_years', c.companyId)).sort((a, b) => b.label - a.label)).data ?? [];
  const [acct, setAcct] = useState<(Partial<Account> & { code: string; name: string; type: AccountType }) | null>(null);
  const [mj, setMj] = useState<{ date: string; narration: string; lines: { account_code: string; party_id: string; debit: string; credit: string }[] } | null>(null);
  const [jFilter, setJFilter] = useState<'all' | 'manual'>('all');
  const edit = app.can('accounts', 'create');
  const mjTotals = mj ? { dr: sum(mj.lines.map((l) => l.debit || 0)), cr: sum(mj.lines.map((l) => l.credit || 0)) } : null;
  const acctName = useMemo(() => new Map(accts.map((a) => [a.code, a.name])), [accts]);

  return (
    <div>
      <PageHeader title="Accounts" subtitle="Double-entry is automatic – every bill, payment and stock move posts its own journal" actions={<>
        <Link to="/reports/trial_balance"><Button variant="outline">Trial balance</Button></Link>
        <Link to="/reports/pnl"><Button variant="outline">Profit & loss</Button></Link>
        <Link to="/reports/balance_sheet"><Button variant="outline">Balance sheet</Button></Link>
        <Link to="/reports/general_ledger"><Button variant="outline">Ledger</Button></Link>
      </>} />
      {books && <div className={`mb-4 rounded-lg p-3 text-sm ${books.balanced ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
        Books check: total debits {money(books.debit.toString())} = total credits {money(books.credit.toString())} {books.balanced ? '✓ balanced' : '✗ NOT balanced – contact support'}
      </div>}
      <Tabs tabs={[{ id: 'chart', label: 'Chart of accounts' }, { id: 'journals', label: 'Journal entries' }, { id: 'year', label: 'Financial years' }]} value={tab} onChange={setTab} />
      {tab === 'chart' && <>
        {edit && <Button className="mb-3" onClick={() => setAcct({ code: '', name: '', type: 'expense' })}><Plus size={16} />New account</Button>}
        <DataTable rows={accts} rowKey={(a) => a.id} onRow={(a) => nav(`/reports/general_ledger?account=${a.code}`)} cols={[
          { key: 'c', header: 'Code', render: (a) => a.code }, { key: 'n', header: 'Name', render: (a) => a.name },
          { key: 't', header: 'Type', render: (a) => <Badge>{a.type}</Badge> }, { key: 's', header: '', render: (a) => (a.is_system ? <span className="text-xs text-slate-400">system</span> : edit && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setAcct(a); }}>Edit</Button>) },
        ]} />
      </>}
      {tab === 'journals' && <>
        <div className="mb-3 flex gap-2">
          {edit && <Button onClick={() => setMj({ date: todayDubai(), narration: '', lines: [{ account_code: '', party_id: '', debit: '', credit: '' }, { account_code: '', party_id: '', debit: '', credit: '' }] })}><Plus size={16} />Manual journal</Button>}
          <Select className="w-40" value={jFilter} onChange={(e) => setJFilter(e.target.value as 'all' | 'manual')} options={[{ value: 'all', label: 'All entries' }, { value: 'manual', label: 'Manual only' }]} />
        </div>
        <DataTable rows={js.filter((j) => jFilter === 'all' || j.is_manual).slice(0, 300)} rowKey={(j) => j.id} cols={[
          { key: 'd', header: 'Date', render: (j) => formatDateDMY(j.date) },
          { key: 'n', header: 'Narration', render: (j) => <span>{j.narration}{j.reversal_of && <Badge color="amber">reversal</Badge>}</span> },
          { key: 'l', header: 'Lines', render: (j) => <div className="text-xs">{j.lines.map((l, i) => <div key={i}>{acctName.get(l.account_code) ?? l.account_code}: {D(l.debit).isZero() ? `Cr ${money(l.credit)}` : `Dr ${money(l.debit)}`}</div>)}</div> },
          { key: 's', header: 'Source', render: (j) => (j.source_type && ['sale_invoice', 'purchase_bill', 'expense', 'delivery_challan', 'grn', 'sale_return', 'purchase_return'].includes(j.source_type) ? <Link className="text-brand" to={`/doc/${j.source_id}`}>{j.source_type.replace(/_/g, ' ')}</Link> : j.source_type?.replace(/_/g, ' ')) },
        ]} />
      </>}
      {tab === 'year' && (
        <DataTable rows={fys} rowKey={(f) => f.id} cols={[
          { key: 'l', header: 'Year', render: (f) => f.label }, { key: 'p', header: 'Period', render: (f) => `${formatDateDMY(f.start_date)} – ${formatDateDMY(f.end_date)}` },
          { key: 's', header: 'Status', render: (f) => (f.closed ? <Badge color="slate">Closed</Badge> : <Badge color="green">Open</Badge>) },
          { key: 'x', header: '', render: (f) => !f.closed && f.end_date < todayDubai() && app.can('accounts', 'edit') && <Button size="sm" variant="danger" disabled={busy} onClick={() => run(async () => {
            if (!confirm(`Close ${f.label}? Profit is moved to retained earnings and the year is locked – no more entries can be dated in it.`)) return;
            await closeFinancialYear(ctx, f.label); app.changed('journal_entries');
          }, 'Year closed')}>Close year</Button> },
        ]} />
      )}

      <Modal open={!!acct} onClose={() => setAcct(null)} title={acct?.id ? 'Edit account' : 'New account'} footer={<Button disabled={busy} onClick={() => run(async () => { await saveAccount(ctx, acct!); app.changed('accounts'); setAcct(null); }, 'Saved')}>Save</Button>}>
        {acct && <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Code"><Input value={acct.code} onChange={(e) => setAcct({ ...acct, code: e.target.value })} placeholder="6150" /></Field>
          <Field label="Name" className="sm:col-span-2"><Input value={acct.name} onChange={(e) => setAcct({ ...acct, name: e.target.value })} /></Field>
          <Field label="Type"><Select value={acct.type} onChange={(e) => setAcct({ ...acct, type: e.target.value as AccountType })} options={TYPES.map((t) => ({ value: t, label: t }))} /></Field>
        </div>}
      </Modal>
      <Modal wide open={!!mj} onClose={() => setMj(null)} title="Manual journal" footer={<>
        {mjTotals && <span className={`mr-auto text-sm ${mjTotals.dr.equals(mjTotals.cr) ? 'text-emerald-700' : 'text-red-600'}`}>Dr {money(mjTotals.dr.toString())} · Cr {money(mjTotals.cr.toString())}</span>}
        <Button disabled={busy} onClick={() => run(async () => { await saveManualJournal(ctx, { ...mj!, lines: mj!.lines.filter((l) => l.account_code).map((l) => ({ ...l, party_id: l.party_id || null, debit: l.debit || '0', credit: l.credit || '0' })) }); app.changed('journal_entries'); setMj(null); }, 'Journal posted')}>Post</Button>
      </>}>
        {mj && <div className="flex flex-col gap-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date"><Input type="date" value={mj.date} onChange={(e) => setMj({ ...mj, date: e.target.value })} /></Field>
            <Field label="Narration" className="sm:col-span-2"><Input value={mj.narration} onChange={(e) => setMj({ ...mj, narration: e.target.value })} /></Field>
          </div>
          {mj.lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2">
              <Select className="col-span-12 sm:col-span-4" value={l.account_code} onChange={(e) => setMj({ ...mj, lines: mj.lines.map((x, n) => (n === i ? { ...x, account_code: e.target.value } : x)) })} options={accts.map((a) => ({ value: a.code, label: `${a.code} ${a.name}` }))} placeholder="Account…" />
              <Select className="col-span-12 sm:col-span-3" value={l.party_id} onChange={(e) => setMj({ ...mj, lines: mj.lines.map((x, n) => (n === i ? { ...x, party_id: e.target.value } : x)) })} options={parties.map((p) => ({ value: p.id, label: p.name }))} placeholder={[AC.DEBTORS, AC.CREDITORS].includes(l.account_code as never) ? 'Party (required)' : 'Party (optional)'} />
              <Input className="col-span-5 sm:col-span-2" inputMode="decimal" placeholder="Debit" value={l.debit} onChange={(e) => setMj({ ...mj, lines: mj.lines.map((x, n) => (n === i ? { ...x, debit: e.target.value, credit: e.target.value ? '' : x.credit } : x)) })} />
              <Input className="col-span-5 sm:col-span-2" inputMode="decimal" placeholder="Credit" value={l.credit} onChange={(e) => setMj({ ...mj, lines: mj.lines.map((x, n) => (n === i ? { ...x, credit: e.target.value, debit: e.target.value ? '' : x.debit } : x)) })} />
              <Button variant="ghost" size="icon" className="col-span-2 sm:col-span-1" aria-label="Remove" onClick={() => setMj({ ...mj, lines: mj.lines.filter((_, n) => n !== i) })}><Trash2 size={16} /></Button>
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => setMj({ ...mj, lines: [...mj.lines, { account_code: '', party_id: '', debit: '', credit: '' }] })}><Plus size={14} />Add line</Button>
        </div>}
      </Modal>
    </div>
  );
}

export function ImportCosting() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const items = useItems().data ?? [];
  const parties = useParties().data ?? [];
  const accts = useAccounts().data ?? [];
  const bills = useQ(['impbills'], async (c) => (await live<Document>(c.db, 'documents', c.companyId)).filter((d) => d.doc_type === 'purchase_bill' && d.status === 'posted').sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const list = useQ(['importcostings'], async (c) => (await live<IC>(c.db, 'import_costings', c.companyId)).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const [f, setF] = useState({ bill: '', date: todayDubai(), customs_duty: '', freight: '', clearing: '', other: '', basis: 'value' as 'value' | 'qty', credit: AC.CASH as string, party: '' });
  const bill = bills.find((b) => b.id === f.bill);
  const preview = useMemo(() => { try { return bill ? previewLandedCost(bill, f) : null; } catch { return null; } }, [bill, f]);
  return (
    <div>
      <PageHeader title="Import costing" subtitle="Add customs duty, freight and clearing to an imported purchase – the landed cost per yard becomes the stock cost" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="New import costing">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Purchase bill" className="sm:col-span-2"><Select value={f.bill} onChange={(e) => setF({ ...f, bill: e.target.value })} options={bills.filter((b) => !b.import_costing_id).map((b) => ({ value: b.id, label: `${displayNumber(b)} · ${parties.find((p) => p.id === b.party_id)?.name ?? ''} · ${b.currency} ${money(b.grand_total)}` }))} placeholder="Choose…" /></Field>
            <Field label="Customs duty (AED)"><Input inputMode="decimal" value={f.customs_duty} onChange={(e) => setF({ ...f, customs_duty: e.target.value })} /></Field>
            <Field label="Freight (AED)"><Input inputMode="decimal" value={f.freight} onChange={(e) => setF({ ...f, freight: e.target.value })} /></Field>
            <Field label="Clearing (AED)"><Input inputMode="decimal" value={f.clearing} onChange={(e) => setF({ ...f, clearing: e.target.value })} /></Field>
            <Field label="Other (AED)"><Input inputMode="decimal" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /></Field>
            <Field label="Spread by"><Select value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value as 'value' | 'qty' })} options={[{ value: 'value', label: 'Value' }, { value: 'qty', label: 'Quantity' }]} /></Field>
            <Field label="Date"><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
            <Field label="Paid from / owed to"><Select value={f.credit} onChange={(e) => setF({ ...f, credit: e.target.value })} options={accts.filter((a) => a.code === AC.CASH || a.code.startsWith('112') || a.code === AC.CREDITORS).map((a) => ({ value: a.code, label: a.name }))} /></Field>
            {f.credit === AC.CREDITORS && <Field label="Clearing agent"><Select value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} options={parties.filter((p) => p.kind !== 'customer').map((p) => ({ value: p.id, label: p.name }))} placeholder="Choose…" /></Field>}
          </div>
          <Button className="mt-4" disabled={busy || !bill} onClick={() => run(async () => {
            await saveImportCosting(ctx, { date: f.date, purchase_bill_id: f.bill, customs_duty: f.customs_duty || '0', freight: f.freight || '0', clearing: f.clearing || '0', other: f.other || '0', basis: f.basis, credit_account: f.credit, credit_party_id: f.party || null });
            app.changed('import_costings'); setF({ ...f, bill: '', customs_duty: '', freight: '', clearing: '', other: '' });
          }, 'Landed cost posted')}>Post</Button>
        </Card>
        <Card title="Landed cost per item">
          {preview ? (
            <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th>Item</th><th className="text-right">Qty</th><th className="text-right">Goods AED</th><th className="text-right">+ Costs</th><th className="text-right">Per unit</th></tr></thead>
              <tbody>{preview.lines.map((l) => <tr key={l.item_id} className="border-t"><td className="py-1">{itemLabel(items.find((i) => i.id === l.item_id))}</td><td className="num text-right">{l.qty.toString()}</td><td className="num text-right">{money(l.aed_value.toString())}</td><td className="num text-right">{money(l.allocated.toString())}</td><td className="num text-right font-semibold">{l.unit_cost.toFixed(4)}</td></tr>)}</tbody>
              <tfoot className="border-t-2 font-semibold"><tr><td>Total</td><td /><td className="num text-right">{money(preview.goods_aed.toString())}</td><td className="num text-right">{money(preview.extra_costs.toString())}</td><td className="num text-right">{money(preview.total.toString())}</td></tr></tfoot>
            </table>
          ) : <p className="text-sm text-slate-500">Choose a purchase bill to preview.</p>}
        </Card>
      </div>
      <Card title="Posted" className="mt-4">
        <DataTable rows={list} rowKey={(i) => i.id} cols={[
          { key: 'd', header: 'Date', render: (i) => formatDateDMY(i.date) }, { key: 'n', header: 'No.', render: (i) => i.number },
          { key: 'b', header: 'Bill', render: (i) => { const b = bills.find((x) => x.id === i.purchase_bill_id); return b ? displayNumber(b) : ''; } },
          { key: 't', header: 'Extra costs', align: 'right', render: (i) => money((i.result as { extra_costs?: string })?.extra_costs) },
          { key: 's', header: '', render: (i) => (i.status === 'cancelled' ? <Badge color="red">Cancelled</Badge> : app.can('purchases', 'cancel') && <Button size="sm" variant="ghost" onClick={() => { const r = prompt('Reason?'); if (r) run(async () => { await cancelImportCosting(ctx, i.id, r); app.changed('import_costings'); }, 'Cancelled'); }}>Cancel</Button>) },
        ]} empty="None yet." />
      </Card>
    </div>
  );
}
