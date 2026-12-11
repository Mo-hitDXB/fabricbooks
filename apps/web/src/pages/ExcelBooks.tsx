import { useState } from 'react';
import { Download, FolderOpen, RefreshCw, Share2 } from 'lucide-react';
import { BOOKS, buildBook, getMeta, type BookName } from '@fabricbooks/db';
import { useApp, useCtx } from '../app/session';
import { useQ } from '../app/hooks';
import { Badge, Button, Card, PageHeader, Select, useAction } from '../components/ui';
import { exportBooks } from '../lib/excelAuto';
import { MIME, desktop, isNative, saveFile, shareFile } from '../lib/platform';

const DESC: Record<BookName, string> = {
  'Sales Book': 'Every invoice with Proforma and DO numbers, VAT, received and balance – red when overdue.',
  'Purchase Book': 'Every supplier bill with PO / GRN numbers, VAT and amount paid.',
  'Expense Book': 'Every expense by category with VAT and payment type.',
  'Cash Book': 'Cash in hand: receipts, payments and running balance.',
  'Bank Book': 'One file per bank account with running balance.',
  'Stock Book': 'Shop / Warehouse / Total opening, in, out, closing – orange at low stock.',
  Receivables: 'Unpaid invoices at each month-end with days overdue and ageing.',
};

export function ExcelBooks() {
  const ctx = useCtx();
  const app = useApp();
  const { run, busy } = useAction();
  const [year, setYear] = useState(new Date().getFullYear());
  const last = useQ(['excellast'], (c) => getMeta<string | null>(c.db, `excel:last:${c.companyId}`, null)).data;
  const d = desktop();
  const folder = ctx.settings.excel.folder;
  const years = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);
  return (
    <div>
      <PageHeader title="Excel books" subtitle="One workbook per book per year · a sheet per month · a Summary sheet with formulas" actions={<>
        <Select className="w-28" value={String(year)} onChange={(e) => setYear(+e.target.value)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        {(d || isNative()) && <Button disabled={busy} onClick={() => run(async () => { await exportBooks(ctx, year); app.changed(); }, `All books for ${year} written`)}><RefreshCw size={16} />Update all now</Button>}
      </>} />
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge color={ctx.settings.excel.autoExport ? 'green' : 'slate'}>{ctx.settings.excel.autoExport ? 'Automatic: ON' : 'Automatic: OFF'}</Badge>
          {d && <span>Folder: <b>{folder || 'Documents\\FabricBooks\\Excel'}</b></span>}
          {d && <Button size="sm" variant="outline" onClick={async () => d.openPath(folder || (await d.defaultFolder()))}><FolderOpen size={14} />Open folder</Button>}
          {isNative() && <span>Saved in <b>Documents/FabricBooks/Excel</b> on this phone.</span>}
          {!d && !isNative() && <span>In the browser, download the books below. The Windows app writes them to a folder automatically.</span>}
          {last && <span className="text-slate-500">Last update {new Date(last).toLocaleString()}</span>}
        </div>
        <p className="mt-2 text-xs text-slate-500">Books are rebuilt from the app's data every time; if you change a file in Excel, the next update replaces it. Change the folder in Settings → Excel.</p>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {BOOKS.map((b) => (
          <Card key={b} title={b}>
            <p className="mb-3 text-sm text-slate-600">{DESC[b]}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(async () => { for (const f of await buildBook(ctx, b, year)) await saveFile(f.fileName, f.data, MIME.xlsx); })}><Download size={14} />Download</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(async () => { const [f] = await buildBook(ctx, b, year); if (f) await shareFile(f.fileName, f.data, MIME.xlsx); })}><Share2 size={14} />Share</Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
