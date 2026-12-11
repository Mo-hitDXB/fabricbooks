import { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { canSeePrices, itemQrText, type Item } from '@fabricbooks/core';
import { useCtx } from '../app/session';
import { itemLabel, useCompany } from '../app/hooks';
import { qrDataUrl } from '../lib/qr';
import { pdfBytes, qrLabelsDefinition } from '../lib/pdf';
import { MIME, saveFile } from '../lib/platform';
import { Button, Check, Field, Input, Modal, Select, useAction } from './ui';

/** The item's QR code on screen. */
export function ItemQr({ item, size = 180 }: { item: Item; size?: number }) {
  const ctx = useCtx();
  const [src, setSrc] = useState('');
  const text = itemQrText(item, ctx.settings.item.qrLinkBase);
  useEffect(() => { qrDataUrl(text, size * 2).then(setSrc); }, [text, size]);
  return src ? <img src={src} alt={`QR code for ${itemLabel(item)}`} width={size} height={size} className="rounded-lg border bg-white p-1" /> : <div style={{ width: size, height: size }} />;
}

/** Choose how many labels of each item, then save / print a PDF sheet. */
export function QrLabelsDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const ctx = useCtx();
  const company = useCompany().data;
  const { run, busy } = useAction();
  const [copies, setCopies] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, '1'])));
  const [paper, setPaper] = useState<'A4' | '80mm'>('A4');
  const [price, setPrice] = useState(false);
  const chosen = items.filter((i) => +(copies[i.id] || 0) > 0);
  const total = chosen.reduce((a, i) => a + +(copies[i.id] || 0), 0);
  return (
    <Modal open onClose={onClose} title="Print QR labels" wide footer={<>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      <Button disabled={busy || !total} onClick={() => run(async () => {
        const def = qrLabelsDefinition(chosen.map((item) => ({ item, text: itemQrText(item, ctx.settings.item.qrLinkBase), copies: +copies[item.id] })), company?.name ?? '', paper, price && canSeePrices(ctx.role));
        await saveFile(`QR labels ${new Date().toISOString().slice(0, 10)}.pdf`, await pdfBytes(def), MIME.pdf);
      }, 'Labels saved – open the PDF and print')}><Printer size={16} />Save labels PDF ({total})</Button>
    </>}>
      <p className="mb-3 text-sm text-slate-600">Stick a label on each roll or shelf. Scanning it in the app shows how much is left in the shop and the warehouse.</p>
      <div className="mb-3 flex flex-wrap items-end gap-4">
        <Field label="Paper"><Select value={paper} onChange={(e) => setPaper(e.target.value as 'A4' | '80mm')} options={[{ value: 'A4', label: 'A4 sheet – 3 per row' }, { value: '80mm', label: '80 mm label printer – 1 per label' }]} /></Field>
        {canSeePrices(ctx.role) && <Check label="Show sale price on label" checked={price} onChange={setPrice} />}
        {items.length > 1 && <Button size="sm" variant="ghost" onClick={() => setCopies(Object.fromEntries(items.map((i) => [i.id, '1'])))}>1 of each</Button>}
      </div>
      <div className="max-h-80 overflow-y-auto rounded-lg border">
        {items.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-3 border-b px-3 py-2 last:border-0">
            <span className="truncate text-sm">{itemLabel(i)}</span>
            <Input aria-label={`Labels for ${itemLabel(i)}`} className="h-8 w-20 text-right" inputMode="numeric" value={copies[i.id] ?? ''} onChange={(e) => setCopies({ ...copies, [i.id]: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
          </div>
        ))}
      </div>
    </Modal>
  );
}
