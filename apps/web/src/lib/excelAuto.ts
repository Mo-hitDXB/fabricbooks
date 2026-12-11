/**
 * Automatic Excel books (spec §5): after every change the affected books for that year are rebuilt
 * and written to the chosen folder (Windows), Documents/FabricBooks/Excel (phone) and, when enabled,
 * copied to Supabase Storage so every device can download the latest file.
 */
import { BOOKS, booksForTable, buildBook, setMeta, type AppContext, type BookName, type ExcelFile, type SyncTable } from '@fabricbooks/db';
import { supabase } from './supabase';
import { writeBookFile } from './platform';

const pending = new Map<string, { ctx: AppContext; books: Set<BookName>; years: Set<number> }>();
let timer: number | undefined;

export function autoExportBooks(ctx: AppContext, evt: { table: SyncTable; dates: string[] }) {
  if (!ctx.settings.excel.autoExport) return Promise.resolve();
  const books = booksForTable(evt.table);
  if (!books.length) return Promise.resolve();
  const years = evt.dates.length ? evt.dates.map((d) => +d.slice(0, 4)) : [new Date().getFullYear()];
  const p = pending.get(ctx.companyId) ?? { ctx, books: new Set(), years: new Set() };
  p.ctx = ctx;
  books.forEach((b) => p.books.add(b));
  years.forEach((y) => p.years.add(y));
  pending.set(ctx.companyId, p);
  window.clearTimeout(timer);
  return new Promise<void>((resolve) => {
    timer = window.setTimeout(async () => {
      const jobs = [...pending.values()];
      pending.clear();
      for (const j of jobs) for (const y of j.years) await exportBooks(j.ctx, y, [...j.books]).catch((e) => console.warn(e));
      resolve();
    }, 2500);
  });
}

/** Build and store books; returns the files (for download / share on the web). */
export async function exportBooks(ctx: AppContext, year: number, books: BookName[] = BOOKS): Promise<ExcelFile[]> {
  const out: ExcelFile[] = [];
  for (const b of books) {
    const files = await buildBook(ctx, b, year);
    for (const f of files) {
      out.push(f);
      await writeBookFile(ctx.settings.excel.folder, `${year}/${f.fileName}`, f.data);
      if (ctx.settings.excel.uploadToCloud && supabase && ctx.isOnline()) {
        await supabase.storage.from('excel').upload(`${ctx.companyId}/${year}/${f.fileName}`, new Blob([f.data as BlobPart]), { upsert: true, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }).catch(() => {});
      }
    }
  }
  await setMeta(ctx.db, `excel:last:${ctx.companyId}`, new Date().toISOString());
  return out;
}

/** Latest copy from the cloud (another device made it). */
export async function downloadCloudBook(companyId: string, year: number, fileName: string): Promise<Uint8Array | null> {
  if (!supabase) return null;
  const { data } = await supabase.storage.from('excel').download(`${companyId}/${year}/${fileName}`);
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}
