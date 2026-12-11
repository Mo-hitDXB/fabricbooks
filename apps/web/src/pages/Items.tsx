import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Pencil, Plus, QrCode, Trash2, Upload } from 'lucide-react';
import { D, canSeeCosts, canSeePrices, formatDateDMY, todayDubai, type Item, type VatCategory } from '@fabricbooks/core';
import { itemMovements, saveItem, softDelete, stockPosition, stockTable } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { itemLabel, money, qty, qtyWithAlt, useCategories, useItems, useLocations, useQ } from '../app/hooks';
import { Badge, Button, Card, DataTable, Field, Input, Modal, PageHeader, Select, Stat, useAction } from '../components/ui';
import { ImportDialog } from '../components/ImportDialog';
import { ItemQr, QrLabelsDialog } from '../components/QrLabels';

export function ItemForm({ initial, onClose }: { initial: Partial<Item> & { name: string }; onClose: () => void }) {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const cats = useCategories().data ?? [];
  const locs = useLocations().data ?? [];
  const [it, setIt] = useState(initial);
  const [opening, setOpening] = useState<Record<string, string>>({});
  const [openDate, setOpenDate] = useState(todayDubai());
  const set = (x: Partial<Item>) => setIt({ ...it, ...x });
  const s = ctx.settings;
  const isNew = !it.id;
  return (
    <Modal open onClose={onClose} title={isNew ? 'New item' : `Edit ${it.name}`} wide footer={<>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      <Button disabled={busy} onClick={() => run(async () => {
        const op = isNew ? Object.entries(opening).filter(([, q]) => D(q || 0).greaterThan(0)).map(([location_id, q]) => ({ location_id, qty: q, date: openDate })) : undefined;
        await saveItem(ctx, it, op?.length ? op : undefined);
        app.changed('items');
        onClose();
      }, 'Saved')}>Save</Button>
    </>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Item name" className="sm:col-span-2"><Input autoFocus value={it.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Rangoli Print" /></Field>
        <Field label="Category"><Select value={it.category_id ?? ''} onChange={(e) => set({ category_id: e.target.value || null })} options={cats.map((c) => ({ value: c.id, label: c.name }))} placeholder="—" /></Field>
        <Field label="Design no."><Input value={it.design_no ?? ''} onChange={(e) => set({ design_no: e.target.value })} placeholder="SS3189 D#RW67" /></Field>
        <Field label="Colour"><Input value={it.colour ?? ''} onChange={(e) => set({ colour: e.target.value })} /></Field>
        <Field label="Fabric type"><Input value={it.fabric_type ?? ''} onChange={(e) => set({ fabric_type: e.target.value })} placeholder="Chiffon, Georgette…" /></Field>
        <Field label="Unit"><Select value={it.unit ?? s.item.defaultUnit} onChange={(e) => set({ unit: e.target.value })} options={s.item.units.map((u) => ({ value: u, label: u }))} /></Field>
        <Field label="Second unit" hint="e.g. roll / than"><Select value={it.alt_unit ?? ''} onChange={(e) => set({ alt_unit: e.target.value || undefined })} options={s.item.units.map((u) => ({ value: u, label: u }))} placeholder="—" /></Field>
        <Field label={`1 ${it.alt_unit || 'second unit'} = ? ${it.unit ?? 'yard'}`}><Input inputMode="decimal" value={it.alt_factor ?? ''} onChange={(e) => set({ alt_factor: e.target.value })} placeholder="50" /></Field>
        {canSeeCosts(ctx.role, ctx.settings.staffAccess) && <Field label="Purchase price"><Input inputMode="decimal" value={it.purchase_price ?? ''} onChange={(e) => set({ purchase_price: e.target.value })} /></Field>}
        {canSeePrices(ctx.role) && <Field label="Sale price (retail)"><Input inputMode="decimal" value={it.sale_price ?? ''} onChange={(e) => set({ sale_price: e.target.value })} /></Field>}
        {canSeePrices(ctx.role) && <Field label="Wholesale price"><Input inputMode="decimal" value={it.wholesale_price ?? ''} onChange={(e) => set({ wholesale_price: e.target.value })} /></Field>}
        <Field label="VAT"><Select value={`${it.vat_category ?? 'standard'}:${it.vat_rate ?? '5'}`} onChange={(e) => { const [c, r] = e.target.value.split(':'); set({ vat_category: c as VatCategory, vat_rate: r }); }} options={s.taxes.rates.map((r) => ({ value: `${r.category}:${r.rate}`, label: r.name }))} /></Field>
        <Field label="Low stock level"><Input inputMode="decimal" value={it.low_stock_level ?? ''} onChange={(e) => set({ low_stock_level: e.target.value })} /></Field>
        <Field label="HS code"><Input value={it.hsn_code ?? ''} onChange={(e) => set({ hsn_code: e.target.value })} /></Field>
        <Field label="Barcode"><Input value={it.barcode ?? ''} onChange={(e) => set({ barcode: e.target.value })} /></Field>
        {s.item.additionalFields.map((f) => <Field key={f.key} label={f.label}><Input value={it.custom?.[f.key] ?? ''} onChange={(e) => set({ custom: { ...(it.custom ?? {}), [f.key]: e.target.value } })} /></Field>)}
      </div>
      {isNew && (
        <div className="mt-4 rounded-lg bg-slate-50 p-3">
          <div className="mb-2 text-sm font-semibold">Opening stock</div>
          <div className="grid gap-3 sm:grid-cols-3">
            {locs.map((l) => <Field key={l.id} label={`${l.name} (${it.unit ?? 'yard'})`}><Input inputMode="decimal" value={opening[l.id] ?? ''} onChange={(e) => setOpening({ ...opening, [l.id]: e.target.value })} /></Field>)}
            <Field label="As of"><Input type="date" value={openDate} onChange={(e) => setOpenDate(e.target.value)} /></Field>
          </div>
          <p className="mt-1 text-xs text-slate-500">Valued at the purchase price.</p>
        </div>
      )}
    </Modal>
  );
}

export function Items() {
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const items = useItems().data ?? [];
  const stock = useQ(['stocktable'], (c) => stockTable(c)).data ?? [];
  const sm = new Map(stock.map((r) => [r.item.id, r]));
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<(Partial<Item> & { name: string }) | null>(null);
  const [imp, setImp] = useState(false);
  const [labels, setLabels] = useState(false);
  const rows = items.filter((i) => !q || `${itemLabel(i)} ${i.barcode ?? ''} ${i.fabric_type ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <PageHeader title="Items" subtitle={`${items.length} fabrics`} actions={<>
        <Button variant="outline" disabled={!rows.length} onClick={() => setLabels(true)}><QrCode size={16} />Print QR labels</Button>
        {app.can('masters', 'create') && <>
        <Button variant="outline" onClick={() => setImp(true)}><Upload size={16} />Import Excel</Button>
        <Button onClick={() => setEdit({ name: '', unit: ctx.settings.item.defaultUnit, vat_rate: ctx.settings.taxes.standardVatRate, vat_category: 'standard' })}><Plus size={16} />New item</Button>
      </>}</>} />
      <Input className="mb-3 max-w-sm" placeholder="Search name, design, colour, barcode…" value={q} onChange={(e) => setQ(e.target.value)} />
      <DataTable rows={rows} rowKey={(i) => i.id} onRow={(i) => nav(`/items/${i.id}`)} cols={[
        { key: 'n', header: 'Item', render: (i) => <span className="font-medium">{i.name}</span> },
        { key: 'd', header: 'Design', render: (i) => i.design_no },
        { key: 'c', header: 'Colour', render: (i) => i.colour },
        { key: 'shop', header: 'Shop', align: 'right', render: (i) => qty(sm.get(i.id)?.shop.toString()) },
        { key: 'wh', header: 'Warehouse', align: 'right', render: (i) => qty(sm.get(i.id)?.wh.toString()) },
        { key: 't', header: 'Total', align: 'right', render: (i) => { const r = sm.get(i.id); const low = r && D(i.low_stock_level).greaterThan(0) && r.qty.lessThanOrEqualTo(D(i.low_stock_level)); return <span className={low ? 'font-semibold text-orange-600' : ''}>{qty(r?.qty.toString())} {i.unit}</span>; } },
        ...(canSeePrices(ctx.role) ? [{ key: 'p', header: 'Sale price', align: 'right' as const, render: (i: Item) => money(i.sale_price) }] : []),
      ]} />
      {edit && <ItemForm initial={edit} onClose={() => setEdit(null)} />}
      {imp && <ImportDialog kind="items" onClose={() => setImp(false)} />}
      {labels && <QrLabelsDialog items={rows.filter((i) => !i.is_service)} onClose={() => setLabels(false)} />}
    </div>
  );
}

export function ItemDetail() {
  const { id } = useParams<{ id: string }>();
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const { run } = useAction();
  const item = useItems().data?.find((i) => i.id === id);
  const locs = useLocations().data ?? [];
  const pos = useQ(['itempos', id], (c) => stockPosition(c, id!)).data;
  const moves = useQ(['itemmoves', id], async (c) => (await itemMovements(c, id!)).sort((a, b) => b.date.localeCompare(a.date))).data ?? [];
  const [edit, setEdit] = useState(false);
  const [labels, setLabels] = useState(false);
  if (!item) return <p className="text-slate-500">Loading…</p>;
  const costs = canSeeCosts(ctx.role, ctx.settings.staffAccess);
  return (
    <div>
      <PageHeader title={itemLabel(item)} subtitle={[item.fabric_type, item.unit, item.alt_unit && `1 ${item.alt_unit} = ${item.alt_factor} ${item.unit}`].filter(Boolean).join(' · ')} actions={<>
        {app.can('masters', 'edit') && <Button variant="outline" onClick={() => setEdit(true)}><Pencil size={16} />Edit</Button>}
        {app.can('masters', 'edit') && <Button variant="ghost" onClick={() => run(async () => { if (!confirm('Delete this item? Past documents keep it.')) return; await softDelete(ctx, 'items', item.id); app.changed('items'); nav('/items'); }, 'Deleted')}><Trash2 size={16} /></Button>}
      </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {locs.map((l) => <Stat key={l.id} label={l.name} value={qtyWithAlt(pos?.byLocation.get(l.id)?.toString() ?? '0', item)} />)}
        <Stat label="Total" value={qtyWithAlt(pos?.qty.toString() ?? '0', item)} sub={D(item.low_stock_level).greaterThan(0) ? `Low-stock level ${item.low_stock_level}` : undefined} />
        {costs && <Stat label="Average cost" value={`AED ${pos ? pos.avgCost.toFixed(4) : '—'}`} sub={`Stock value ${money(pos?.value.toString())}`} />}
      </div>
      {!item.is_service && (
        <Card title="QR code" className="mb-4" actions={<Button size="sm" variant="outline" onClick={() => setLabels(true)}><QrCode size={14} />Print labels</Button>}>
          <div className="flex flex-wrap items-center gap-4">
            <ItemQr item={item} size={140} />
            <p className="max-w-md text-sm text-slate-600">Print this and stick it on the rolls or the shelf. Scan it with <b>Scan QR</b> (top bar) to see how much is left in the shop and the warehouse – no manual counting.</p>
          </div>
        </Card>
      )}
      <Card title="Stock movements">
        <DataTable rows={moves} rowKey={(m) => m.id} onRow={(m) => m.source_type.match(/invoice|bill|challan|grn|return/) && nav(`/doc/${m.source_id}`)} cols={[
          { key: 'd', header: 'Date', render: (m) => formatDateDMY(m.date) },
          { key: 't', header: 'Type', render: (m) => <Badge color={D(m.qty).isNegative() ? 'amber' : 'green'}>{m.source_type.replace(/_/g, ' ')}</Badge> },
          { key: 'l', header: 'Location', render: (m) => locs.find((l) => l.id === m.location_id)?.name },
          { key: 'q', header: 'Qty', align: 'right', render: (m) => qty(m.qty) },
          ...(costs ? [{ key: 'v', header: 'Value', align: 'right' as const, render: (m: { value: string }) => money(m.value) }] : []),
          { key: 'r', header: 'Note', render: (m) => m.reason },
        ]} />
      </Card>
      {edit && <ItemForm initial={item} onClose={() => setEdit(false)} />}
      {labels && <QrLabelsDialog items={[item]} onClose={() => setLabels(false)} />}
    </div>
  );
}
