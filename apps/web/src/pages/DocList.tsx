import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Plus } from 'lucide-react';
import { D, DOC_LABELS, canCreateDoc, canSeePrices, formatDateDMY, type DocType, type Document } from '@fabricbooks/core';
import { CONVERSIONS, displayNumber, listDocuments } from '@fabricbooks/db';
import { useCtx } from '../app/session';
import { money, useParties, useQ } from '../app/hooks';
import { Badge, Button, DataTable, Input, PageHeader, Select } from '../components/ui';

export const statusBadge = (d: Document) => {
  if (d.status === 'cancelled') return <Badge color="red">Cancelled</Badge>;
  if (d.status === 'superseded') return <Badge color="slate">Old version</Badge>;
  if (d.status === 'draft') return <Badge color="amber">Draft</Badge>;
  if (d.status === 'converted') return <Badge color="teal">Converted</Badge>;
  if (['sale_invoice', 'purchase_bill', 'expense'].includes(d.doc_type)) {
    if (D(d.balance).lessThanOrEqualTo(0)) return <Badge color="green">Paid</Badge>;
    if (D(d.paid).greaterThan(0)) return <Badge color="amber">Part paid</Badge>;
    return <Badge color={d.due_date && d.due_date < new Date().toISOString().slice(0, 10) ? 'red' : 'slate'}>Unpaid</Badge>;
  }
  if (!d.number && d.temp_number) return <Badge color="amber">Waiting for number</Badge>;
  return <Badge color="slate">{d.status === 'posted' ? 'Posted' : 'Open'}</Badge>;
};

export function DocList() {
  const { type } = useParams<{ type: DocType }>();
  const t = (type ?? 'sale_invoice') as DocType;
  const ctx = useCtx();
  const nav = useNavigate();
  const parties = useParties().data ?? [];
  const pmap = useMemo(() => new Map(parties.map((p) => [p.id, p.name])), [parties]);
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'all' | 'unpaid' | 'cancelled'>('all');
  const [sel, setSel] = useState<string[]>([]);
  const docs = useQ(['docs', t, from, to, show], (c) => listDocuments(c, [t], { from, to, includeCancelled: show === 'cancelled' })).data ?? [];
  const rows = docs.filter((d) => (show !== 'unpaid' || D(d.balance).greaterThan(0)) && (show !== 'cancelled' || ['cancelled', 'superseded'].includes(d.status)))
    .filter((d) => !q || `${displayNumber(d)} ${pmap.get(d.party_id ?? '') ?? d.party_name ?? ''} ${d.reference_no ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const prices = canSeePrices(ctx.role);
  const targets = (CONVERSIONS[t] ?? []).filter((x) => canCreateDoc(ctx.role, x, ctx.settings.staffAccess));
  const total = rows.reduce((a, d) => a.plus(D(d.grand_total).times(D(d.fx_rate || 1))), D(0));

  return (
    <div>
      <PageHeader title={DOC_LABELS[t]} subtitle={prices ? `${rows.length} documents · AED ${money(total)}` : `${rows.length} documents`}
        actions={canCreateDoc(ctx.role, t, ctx.settings.staffAccess) && <Button onClick={() => nav(`/docs/${t}/new`)}><Plus size={16} />New</Button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input className="w-56" placeholder="Search number / party…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        <Select className="w-40" value={show} onChange={(e) => setShow(e.target.value as typeof show)} options={[{ value: 'all', label: 'All' }, { value: 'unpaid', label: 'Unpaid' }, { value: 'cancelled', label: 'Cancelled / old' }]} />
        {sel.length > 0 && targets.map((x) => (
          <Button key={x} variant="secondary" onClick={() => nav(`/docs/${x}/new?from=${sel.join(',')}`)}>Convert {sel.length} → {DOC_LABELS[x]}</Button>
        ))}
      </div>
      <DataTable
        rows={rows}
        rowKey={(d) => d.id}
        onRow={(d) => nav(`/doc/${d.id}`)}
        cols={[
          ...(targets.length ? [{ key: 'sel', header: '', render: (d: Document) => <input type="checkbox" aria-label="Select" className="h-4 w-4" checked={sel.includes(d.id)} disabled={!['open', 'posted'].includes(d.status)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} /> }] : []),
          { key: 'date', header: 'Date', render: (d) => formatDateDMY(d.date) },
          { key: 'no', header: 'Number', render: (d) => <Link to={`/doc/${d.id}`} className="font-medium text-brand" onClick={(e) => e.stopPropagation()}>{displayNumber(d)}</Link> },
          { key: 'party', header: 'Party', render: (d) => pmap.get(d.party_id ?? '') ?? d.party_name ?? (d.doc_type === 'sale_invoice' ? 'Cash Customer' : '') },
          ...(prices ? [
            { key: 'total', header: 'Total', align: 'right' as const, render: (d: Document) => `${d.currency !== 'AED' ? d.currency + ' ' : ''}${money(d.grand_total)}` },
            { key: 'bal', header: 'Balance', align: 'right' as const, render: (d: Document) => (['sale_invoice', 'purchase_bill', 'expense'].includes(d.doc_type) ? money(d.balance) : '') },
          ] : []),
          { key: 'status', header: 'Status', render: statusBadge },
        ]}
        empty={`No ${DOC_LABELS[t].toLowerCase()} in this period.`}
      />
    </div>
  );
}
