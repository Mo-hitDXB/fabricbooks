/** Excel import of parties / items with a downloadable template and a preview before saving. */
import { useState } from 'react';
import ExcelJS from 'exceljs';
import { Download, Upload } from 'lucide-react';
import { D, type Item, type Party } from '@fabricbooks/core';
import { defaultLocation, live, saveItem, saveParty, type Named } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { Button, Modal, useAction } from './ui';
import { MIME, pickFile, saveFile } from '../lib/platform';

const TEMPLATES = {
  parties: ['Name*', 'Type (customer/supplier/both)', 'TRN', 'Phone', 'WhatsApp', 'Email', 'Address', 'Emirate (DXB/AUH/SHJ…)', 'Credit limit', 'Credit days', 'Opening balance (+ receive / − pay)'],
  items: ['Name*', 'Design no', 'Colour', 'Fabric type', 'Category', 'Unit', 'Purchase price', 'Sale price', 'Wholesale price', 'VAT %', 'Low stock level', 'Shop opening qty', 'Warehouse opening qty', 'Barcode'],
} as const;
const EXAMPLES = {
  parties: ['Rania Boutique', 'customer', '100345678900003', '+971501234567', '971501234567', 'rania@example.com', 'Karama, Dubai', 'DXB', 20000, 30, 0],
  items: ['Rangoli Print', 'SS3189 D#RW67', 'Grey', 'Printed Chiffon', 'FABRICS', 'yard', 7.25, 14.5, 12.5, 5, 40, 60, 300, ''],
};

async function template(kind: keyof typeof TEMPLATES) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind === 'parties' ? 'Parties' : 'Items');
  ws.addRow([...TEMPLATES[kind]]);
  ws.addRow(EXAMPLES[kind]);
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F5E5E' } };
  ws.columns.forEach((c) => { c.width = 20; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

const cell = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && 'result' in v) return cell(v.result as ExcelJS.CellValue);
  if (typeof v === 'object' && 'text' in v) return String(v.text);
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((r) => r.text).join('');
  return String(v).trim();
};
const num = (s: string) => (s && !D(0).isNaN() && /^-?[\d.,]+$/.test(s) ? s.replace(/,/g, '') : '');

export function ImportDialog({ kind, onClose }: { kind: 'parties' | 'items'; onClose: () => void }) {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const [rows, setRows] = useState<string[][]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  const read = () => run(async () => {
    const f = await pickFile('.xlsx');
    if (!f) return;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    const ws = wb.worksheets[0];
    const out: string[][] = [];
    ws.eachRow((r, n) => { if (n > 1) out.push(TEMPLATES[kind].map((_, i) => cell(r.getCell(i + 1).value))); });
    const errs: string[] = [];
    out.forEach((r, i) => {
      if (!r[0]) errs.push(`Row ${i + 2}: name is empty`);
      if (kind === 'parties' && r[2] && !/^\d{15}$/.test(r[2])) errs.push(`Row ${i + 2}: TRN must be 15 digits`);
    });
    setRows(out.filter((r) => r[0]));
    setErrors(errs);
  });

  const save = () => run(async () => {
    if (kind === 'parties') {
      for (const r of rows) {
        await saveParty(ctx, {
          name: r[0], kind: (['customer', 'supplier', 'both'].includes(r[1]) ? r[1] : 'customer') as Party['kind'], trn: r[2] || undefined, phone: r[3] || undefined, whatsapp: r[4] || undefined,
          email: r[5] || undefined, address: r[6] || undefined, emirate: (r[7] || 'DXB') as Party['emirate'], credit_limit: num(r[8]) || '0', credit_days: Number(r[9]) || ctx.settings.transaction.defaultCreditDays,
          opening_balance: num(r[10]) || '0', opening_date: new Date().toISOString().slice(0, 10),
        });
      }
    } else {
      const cats = await live<Named>(ctx.db, 'item_categories', ctx.companyId);
      const shop = await defaultLocation(ctx, 'shop');
      const wh = await defaultLocation(ctx, 'warehouse');
      for (const r of rows) {
        const vat = num(r[9]) || ctx.settings.taxes.standardVatRate;
        const it: Partial<Item> & { name: string } = {
          name: r[0], design_no: r[1] || undefined, colour: r[2] || undefined, fabric_type: r[3] || undefined, category_id: cats.find((c) => c.name.toLowerCase() === r[4].toLowerCase())?.id ?? null,
          unit: r[5] || ctx.settings.item.defaultUnit, purchase_price: num(r[6]) || '0', sale_price: num(r[7]) || '0', wholesale_price: num(r[8]) || undefined,
          vat_rate: vat, vat_category: D(vat).isZero() ? 'zero' : 'standard', low_stock_level: num(r[10]) || undefined, barcode: r[13] || undefined,
        };
        const op = [{ location_id: shop, qty: num(r[11]) || '0' }, { location_id: wh, qty: num(r[12]) || '0' }].filter((o) => D(o.qty).greaterThan(0));
        await saveItem(ctx, it, op.length ? op : undefined);
      }
    }
    app.changed(kind);
    onClose();
  }, `${rows.length} ${kind} imported`);

  return (
    <Modal open onClose={onClose} title={`Import ${kind} from Excel`} wide footer={<>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      <Button disabled={busy || !rows.length} onClick={save}>Import {rows.length} rows</Button>
    </>}>
      <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>Download the template and fill one row per {kind === 'parties' ? 'party' : 'item'} (keep the first row).</li>
        <li>Choose the filled file. Check the preview, then press Import.</li>
      </ol>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => run(async () => saveFile(`FabricBooks ${kind} template.xlsx`, await template(kind), MIME.xlsx))}><Download size={16} />Template</Button>
        <Button variant="secondary" onClick={read} disabled={busy}><Upload size={16} />Choose file</Button>
      </div>
      {errors.length > 0 && <ul className="mt-3 list-disc pl-5 text-sm text-red-600">{errors.slice(0, 10).map((e) => <li key={e}>{e}</li>)}</ul>}
      {rows.length > 0 && (
        <div className="mt-3 max-h-80 overflow-auto rounded border text-xs">
          <table className="w-full"><thead className="bg-slate-50"><tr>{TEMPLATES[kind].map((h) => <th key={h} className="px-2 py-1 text-left">{h}</th>)}</tr></thead>
            <tbody>{rows.slice(0, 200).map((r, i) => <tr key={i} className="border-t">{r.map((c, j) => <td key={j} className="px-2 py-1">{c}</td>)}</tr>)}</tbody></table>
        </div>
      )}
    </Modal>
  );
}
