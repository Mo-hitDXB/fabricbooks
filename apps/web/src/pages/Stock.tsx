import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Plus, Trash2 } from 'lucide-react';
import { D, canSeeCosts, formatDateDMY, todayDubai } from '@fabricbooks/core';
import { cancelStockCount, cancelStockTransfer, live, saveStockCount, saveStockTransfer, stockTable, writeOffStock, type StockCount, type StockTransfer } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { itemLabel, money, qty, useItems, useLocations, useQ } from '../app/hooks';
import { Badge, Button, DataTable, Field, Input, Modal, PageHeader, Select, Tabs, useAction } from '../components/ui';
import { ItemPicker } from '../components/pickers';

export function Stock() {
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run, busy } = useAction();
  const items = useItems().data ?? [];
  const locs = useLocations().data ?? [];
  const [tab, setTab] = useState<'position' | 'transfers' | 'counts'>('position');
  const [q, setQ] = useState('');
  const table = useQ(['stocktable'], (c) => stockTable(c)).data ?? [];
  const transfers = useQ(['stocktransfers'], async (c) => (await live<StockTransfer>(c.db, 'stock_transfers', c.companyId)).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const counts = useQ(['stockcounts'], async (c) => (await live<StockCount>(c.db, 'stock_counts', c.companyId)).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const shop = locs.find((l) => l.kind === 'shop')?.id ?? '';
  const wh = locs.find((l) => l.kind === 'warehouse')?.id ?? '';
  const [tr, setTr] = useState<{ date: string; from: string; to: string; lines: { item_id: string; qty: string; unit: string }[]; notes: string } | null>(null);
  const [cnt, setCnt] = useState<{ date: string; location_id: string; reason: string; lines: { item_id: string; counted_qty: string }[] } | null>(null);
  const [wo, setWo] = useState<{ date: string; location_id: string; item_id: string; qty: string; reason: string } | null>(null);
  const edit = app.can('stock', 'create');
  const costs = canSeeCosts(ctx.role, ctx.settings.staffAccess);
  const locName = (id: string) => locs.find((l) => l.id === id)?.name ?? '';
  const rows = table.filter((r) => !r.item.is_service && (!q || itemLabel(r.item).toLowerCase().includes(q.toLowerCase())));

  return (
    <div>
      <PageHeader title="Stock" subtitle="Shop and warehouse stock are kept separately" actions={edit && <>
        <Button variant="outline" onClick={() => setWo({ date: todayDubai(), location_id: shop, item_id: '', qty: '', reason: 'Damaged' })}>Damage / write-off</Button>
        <Button variant="outline" onClick={() => setCnt({ date: todayDubai(), location_id: shop, reason: 'Stock count', lines: [] })}>Stock count</Button>
        <Button onClick={() => setTr({ date: todayDubai(), from: wh, to: shop, lines: [{ item_id: '', qty: '', unit: 'yard' }], notes: '' })}><Plus size={16} />Transfer</Button>
      </>} />
      <Tabs tabs={[{ id: 'position', label: 'Stock position' }, { id: 'transfers', label: 'Transfers' }, { id: 'counts', label: 'Counts & adjustments' }]} value={tab} onChange={setTab} />
      {tab === 'position' && <>
        <Input className="mb-3 max-w-sm" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <DataTable rows={rows} rowKey={(r) => r.item.id} onRow={(r) => nav(`/items/${r.item.id}`)} cols={[
          { key: 'i', header: 'Item', render: (r) => itemLabel(r.item) },
          { key: 's', header: 'Shop', align: 'right', render: (r) => qty(r.shop.toString()) },
          { key: 'w', header: 'Warehouse', align: 'right', render: (r) => qty(r.wh.toString()) },
          { key: 't', header: 'Total', align: 'right', render: (r) => { const low = D(r.item.low_stock_level).greaterThan(0) && r.qty.lessThanOrEqualTo(D(r.item.low_stock_level)); return <span className={low ? 'font-semibold text-orange-600' : ''}>{qty(r.qty.toString())} {r.item.unit}</span>; } },
          ...(costs ? [{ key: 'v', header: 'Value', align: 'right' as const, render: (r: (typeof rows)[number]) => money(r.value.toString()) }] : []),
        ]} />
      </>}
      {tab === 'transfers' && <DataTable rows={transfers} rowKey={(t) => t.id} cols={[
        { key: 'd', header: 'Date', render: (t) => formatDateDMY(t.date) }, { key: 'n', header: 'No.', render: (t) => t.number },
        { key: 'r', header: 'Route', render: (t) => `${locName(t.from_location_id)} → ${locName(t.to_location_id)}` },
        { key: 'l', header: 'Items', render: (t) => t.lines.map((l) => `${itemLabel(items.find((i) => i.id === l.item_id))} ${qty(l.qty)} ${l.unit}`).join('; ') },
        { key: 's', header: '', render: (t) => (t.status === 'cancelled' ? <Badge color="red">Cancelled</Badge> : edit && <Button size="sm" variant="ghost" onClick={() => { const r = prompt('Reason?'); if (r) run(async () => { await cancelStockTransfer(ctx, t.id, r); app.changed('stock_transfers'); }, 'Cancelled'); }}>Cancel</Button>) },
      ]} empty="No transfers yet." />}
      {tab === 'counts' && <DataTable rows={counts} rowKey={(c) => c.id} cols={[
        { key: 'd', header: 'Date', render: (c) => formatDateDMY(c.date) }, { key: 'n', header: 'No.', render: (c) => c.number }, { key: 'l', header: 'Location', render: (c) => locName(c.location_id) },
        { key: 'r', header: 'Reason', render: (c) => c.reason },
        { key: 'x', header: 'Differences', render: (c) => c.lines.filter((l) => !D(l.diff).isZero()).map((l) => `${itemLabel(items.find((i) => i.id === l.item_id))} ${D(l.diff).isPositive() ? '+' : ''}${qty(l.diff)}`).join('; ') },
        ...(costs ? [{ key: 'v', header: 'Value', align: 'right' as const, render: (c: StockCount) => money(c.lines.reduce((a, l) => a.plus(D(l.value)), D(0)).toString()) }] : []),
        { key: 's', header: '', render: (c) => (c.status === 'cancelled' ? <Badge color="red">Cancelled</Badge> : edit && <Button size="sm" variant="ghost" onClick={() => { const r = prompt('Reason?'); if (r) run(async () => { await cancelStockCount(ctx, c.id, r); app.changed('stock_counts'); }, 'Cancelled'); }}>Cancel</Button>) },
      ]} empty="No counts yet." />}

      <Modal wide open={!!tr} onClose={() => setTr(null)} title="Stock transfer" footer={<Button disabled={busy} onClick={() => run(async () => {
        if (tr!.from === tr!.to) throw new Error('Choose two different locations');
        await saveStockTransfer(ctx, { date: tr!.date, from_location_id: tr!.from, to_location_id: tr!.to, notes: tr!.notes, lines: tr!.lines.filter((l) => l.item_id && D(l.qty || 0).greaterThan(0)) });
        app.changed('stock_transfers'); setTr(null);
      }, 'Transfer saved')}>Save</Button>}>
        {tr && <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="From"><Select value={tr.from} onChange={(e) => setTr({ ...tr, from: e.target.value })} options={locs.map((l) => ({ value: l.id, label: l.name }))} /></Field>
            <Field label="To"><Select value={tr.to} onChange={(e) => setTr({ ...tr, to: e.target.value })} options={locs.map((l) => ({ value: l.id, label: l.name }))} /></Field>
            <Field label="Date"><Input type="date" value={tr.date} onChange={(e) => setTr({ ...tr, date: e.target.value })} /></Field>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {tr.lines.map((l, i) => {
              const it = items.find((x) => x.id === l.item_id);
              const avail = table.find((r) => r.item.id === l.item_id);
              return (
                <div key={i} className="grid grid-cols-12 gap-2">
                  <div className="col-span-12 sm:col-span-6"><ItemPicker items={items} value={l.item_id} onChange={(x) => setTr({ ...tr, lines: tr.lines.map((y, n) => (n === i ? { ...y, item_id: x?.id ?? '', unit: x?.unit ?? 'yard' } : y)) })} />
                    {avail && <span className="text-xs text-slate-500">Available: {qty((tr.from === shop ? avail.shop : avail.wh).toString())} {it?.unit}</span>}</div>
                  <Input className="col-span-5 sm:col-span-3" inputMode="decimal" placeholder="Qty" value={l.qty} onChange={(e) => setTr({ ...tr, lines: tr.lines.map((y, n) => (n === i ? { ...y, qty: e.target.value } : y)) })} />
                  <Select className="col-span-5 sm:col-span-2" value={l.unit} onChange={(e) => setTr({ ...tr, lines: tr.lines.map((y, n) => (n === i ? { ...y, unit: e.target.value } : y)) })} options={[...new Set([it?.unit ?? 'yard', ...(it?.alt_unit ? [it.alt_unit] : [])])].map((u) => ({ value: u, label: u }))} />
                  <Button variant="ghost" size="icon" className="col-span-2 sm:col-span-1" aria-label="Remove" onClick={() => setTr({ ...tr, lines: tr.lines.filter((_, n) => n !== i) })}><Trash2 size={16} /></Button>
                </div>
              );
            })}
            <Button size="sm" variant="secondary" onClick={() => setTr({ ...tr, lines: [...tr.lines, { item_id: '', qty: '', unit: 'yard' }] })}><Plus size={14} />Add item</Button>
            <Field label="Notes"><Input value={tr.notes} onChange={(e) => setTr({ ...tr, notes: e.target.value })} /></Field>
          </div>
        </>}
      </Modal>

      <Modal wide open={!!cnt} onClose={() => setCnt(null)} title="Stock count" footer={<Button disabled={busy} onClick={() => run(async () => { await saveStockCount(ctx, { date: cnt!.date, location_id: cnt!.location_id, reason: cnt!.reason, lines: cnt!.lines.filter((l) => l.counted_qty !== '') }); app.changed('stock_counts'); setCnt(null); }, 'Count saved – differences adjusted')}>Save count</Button>}>
        {cnt && <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Location"><Select value={cnt.location_id} onChange={(e) => setCnt({ ...cnt, location_id: e.target.value, lines: [] })} options={locs.map((l) => ({ value: l.id, label: l.name }))} /></Field>
            <Field label="Date"><Input type="date" value={cnt.date} onChange={(e) => setCnt({ ...cnt, date: e.target.value })} /></Field>
            <Field label="Reason"><Input value={cnt.reason} onChange={(e) => setCnt({ ...cnt, reason: e.target.value })} /></Field>
          </div>
          <p className="my-2 text-sm text-slate-600">Enter the counted quantity only for items you counted. Differences are posted as stock gain / loss.</p>
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Item</th><th className="text-right">System</th><th className="text-right">Counted</th></tr></thead>
              <tbody>{table.filter((r) => !r.item.is_service).map((r) => {
                const sys = cnt.location_id === shop ? r.shop : r.wh;
                const v = cnt.lines.find((l) => l.item_id === r.item.id)?.counted_qty ?? '';
                return (
                  <tr key={r.item.id} className="border-t">
                    <td className="py-1">{itemLabel(r.item)}</td><td className="num text-right">{qty(sys.toString())}</td>
                    <td className="w-32 py-1"><Input className="h-8 text-right" inputMode="decimal" value={v} onChange={(e) => setCnt({ ...cnt, lines: [...cnt.lines.filter((l) => l.item_id !== r.item.id), { item_id: r.item.id, counted_qty: e.target.value }] })} /></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        </>}
      </Modal>

      <Modal open={!!wo} onClose={() => setWo(null)} title="Damage / write-off" footer={<Button variant="danger" disabled={busy} onClick={() => run(async () => { await writeOffStock(ctx, wo!); app.changed('stock_counts'); setWo(null); }, 'Written off')}>Write off</Button>}>
        {wo && <div className="grid gap-3">
          <Field label="Item"><ItemPicker items={items} value={wo.item_id} onChange={(x) => setWo({ ...wo, item_id: x?.id ?? '' })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Location"><Select value={wo.location_id} onChange={(e) => setWo({ ...wo, location_id: e.target.value })} options={locs.map((l) => ({ value: l.id, label: l.name }))} /></Field>
            <Field label="Quantity"><Input inputMode="decimal" value={wo.qty} onChange={(e) => setWo({ ...wo, qty: e.target.value })} /></Field>
            <Field label="Date"><Input type="date" value={wo.date} onChange={(e) => setWo({ ...wo, date: e.target.value })} /></Field>
            <Field label="Reason"><Input value={wo.reason} onChange={(e) => setWo({ ...wo, reason: e.target.value })} /></Field>
          </div>
        </div>}
      </Modal>
    </div>
  );
}

