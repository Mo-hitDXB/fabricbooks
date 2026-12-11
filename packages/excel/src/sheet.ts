/**
 * Formatting kit for every Excel file FabricBooks produces (spec §5.2).
 * Rows 1–3 titles, header row 4, data from row 5, totals row after the data.
 */
import ExcelJS from 'exceljs';

export const FMT = {
  money: '"AED" #,##0.00;[Red]-"AED" #,##0.00',
  qty: '#,##0.00',
  date: 'dd/mm/yyyy',
  pct: '0.0%',
  int: '0',
  text: '@',
} as const;

export type ColType = 'text' | 'date' | 'money' | 'qty' | 'pct' | 'int';

export interface Col {
  key: string;
  header: string;
  type: ColType;
  /** total row: 'sum' → SUM(), 'last' → value of last data row (running balances), or a custom formula builder */
  total?: 'sum' | 'last' | ((ctx: TotalCtx) => string);
  /** live formula for each data row; `c(key)` returns the column letter, `r` the row number */
  formula?: (r: number, c: (key: string) => string, row: Record<string, CellIn>, idx: number) => string | null;
  /** cached result for formula cells (so viewers without recalculation see numbers) */
  result?: (row: Record<string, CellIn>, idx: number) => number | string | null;
  width?: number;
}

export interface TotalCtx { c: (key: string) => string; first: number; last: number }

export type CellIn = string | number | Date | null | undefined | { formula: string; result?: number | string };

export const HEADER_ROW = 4;
export const FIRST_DATA_ROW = 5;

export const THEME = { teal: 'FF0F5E5E', white: 'FFFFFFFF', altRow: 'FFF5F5F5', red: 'FFF8CBCB', green: 'FF1B7F3A', orange: 'FFFFD8A8' };

export function setTheme(hex?: string) {
  if (hex && /^[0-9a-fA-F]{6}$/.test(hex)) THEME.teal = 'FF' + hex.toUpperCase();
}

export function createWorkbook(companyName: string): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = companyName;
  wb.lastModifiedBy = companyName;
  wb.company = companyName;
  wb.created = new Date();
  wb.modified = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  return wb;
}

/** ISO date → JS Date at UTC midnight (ExcelJS writes serials from UTC). */
export function xlDate(iso?: string | null): Date | null {
  if (!iso) return null;
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
}

const thin = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } };
const medium = { style: 'medium' as const, color: { argb: 'FF000000' } };

function displayLen(v: unknown, type: ColType): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'object' && v && 'formula' in (v as object)) v = (v as { result?: unknown }).result ?? '';
  if (v instanceof Date) return 10;
  if (type === 'money' && typeof v === 'number') return `AED ${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.length;
  if (type === 'qty' && typeof v === 'number') return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).length;
  if (type === 'pct' && typeof v === 'number') return 6;
  return String(v).length;
}

export interface SheetSpec {
  name: string;
  company: string;
  title: string;
  period: string;
  cols: Col[];
  rows: Record<string, CellIn>[];
  landscape?: boolean;
  /** add conditional formatting after data is written */
  conditional?: (ws: ExcelJS.Worksheet, ctx: TotalCtx & { totalsRow: number }) => void;
  noTotals?: boolean;
  totalsLabel?: string;
}

export interface SheetResult { ws: ExcelJS.Worksheet; first: number; last: number; totalsRow: number; letter: (key: string) => string }

export function addSheet(wb: ExcelJS.Workbook, spec: SheetSpec): SheetResult {
  const ws = wb.addWorksheet(spec.name, {
    views: [{ state: 'frozen', ySplit: HEADER_ROW, xSplit: 0, topLeftCell: `A${FIRST_DATA_ROW}`, activeCell: `A${FIRST_DATA_ROW}` }],
  });
  const n = spec.cols.length;
  const letterOf = new Map(spec.cols.map((c, i) => [c.key, ws.getColumn(i + 1).letter]));
  const c = (key: string) => {
    const l = letterOf.get(key);
    if (!l) throw new Error(`Unknown column ${key}`);
    return l;
  };
  const lastLetter = ws.getColumn(n).letter;

  // Titles
  const titleRows: [string, Partial<ExcelJS.Font>][] = [
    [spec.company, { name: 'Calibri', size: 16, bold: true }],
    [spec.title, { name: 'Calibri', size: 13, bold: true }],
    [spec.period, { name: 'Calibri', size: 10, italic: true }],
  ];
  titleRows.forEach(([text, font], i) => {
    const r = i + 1;
    ws.mergeCells(`A${r}:${lastLetter}${r}`);
    const cell = ws.getCell(`A${r}`);
    cell.value = text;
    cell.font = font;
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  ws.getRow(1).height = 24;

  // Header
  const header = ws.getRow(HEADER_ROW);
  spec.cols.forEach((col, i) => {
    const cell = header.getCell(i + 1);
    cell.value = col.header;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: THEME.white } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: THEME.teal } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = { top: thin, left: thin, bottom: thin, right: thin };
  });
  header.height = 30;

  // Data
  const first = FIRST_DATA_ROW;
  spec.rows.forEach((row, idx) => {
    const r = first + idx;
    const xr = ws.getRow(r);
    spec.cols.forEach((col, i) => {
      const cell = xr.getCell(i + 1);
      const f = col.formula?.(r, c, row, idx);
      if (f) cell.value = { formula: f, result: col.result?.(row, idx) ?? undefined } as ExcelJS.CellFormulaValue;
      else {
        const v = row[col.key];
        cell.value = (v === undefined ? null : v) as ExcelJS.CellValue;
      }
      styleCell(cell, col.type, idx % 2 === 1);
    });
  });
  const last = first + spec.rows.length - 1;

  // Totals row (bold, medium border around)
  let totalsRow = last + 1;
  if (!spec.noTotals) {
    totalsRow = Math.max(last, first - 1) + 1;
    const tr = ws.getRow(totalsRow);
    spec.cols.forEach((col, i) => {
      const cell = tr.getCell(i + 1);
      if (i === 0) cell.value = spec.totalsLabel ?? 'TOTAL';
      if (col.total && spec.rows.length) {
        let f: string;
        if (col.total === 'sum') f = `SUM(${c(col.key)}${first}:${c(col.key)}${last})`;
        else if (col.total === 'last') f = `${c(col.key)}${last}`;
        else f = col.total({ c, first, last });
        cell.value = { formula: f, result: totalResult(spec, col, ws, first, last) } as ExcelJS.CellFormulaValue;
      } else if (col.total && !spec.rows.length && col.type !== 'text') cell.value = 0;
      cell.font = { name: 'Calibri', size: 11, bold: true };
      cell.numFmt = col.type === 'date' || col.type === 'text' ? FMT.text : FMT[col.type];
      cell.border = {
        top: medium, bottom: medium,
        left: i === 0 ? medium : thin,
        right: i === n - 1 ? medium : thin,
      };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F0F0' } };
    });
  }

  // Column widths: longest value, min 10, max 45
  spec.cols.forEach((col, i) => {
    let w = col.header.length * 0.9;
    for (const row of spec.rows) w = Math.max(w, displayLen(row[col.key], col.type));
    if (col.formula && col.type === 'money') w = Math.max(w, 14);
    ws.getColumn(i + 1).width = col.width ?? Math.min(45, Math.max(10, Math.ceil(w + 2)));
  });

  // Auto-filter on header row
  ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: n } };

  // Page setup
  const landscape = spec.landscape ?? n > 7;
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: landscape ? 'landscape' : 'portrait',
    fitToPage: true, fitToWidth: 1, fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    printTitlesRow: `${HEADER_ROW}:${HEADER_ROW}`,
    horizontalCentered: true,
  };
  ws.headerFooter = { oddFooter: '&LGenerated by FabricBooks&RPage &P of &N', evenFooter: '&LGenerated by FabricBooks&RPage &P of &N' };

  spec.conditional?.(ws, { c, first, last, totalsRow });
  return { ws, first, last, totalsRow, letter: c };
}

function totalResult(spec: SheetSpec, col: Col, ws: ExcelJS.Worksheet, first: number, last: number): number | undefined {
  if (col.type === 'text' || col.type === 'date') return undefined;
  const vals: number[] = [];
  for (let r = first; r <= last; r++) {
    const v = ws.getCell(`${ws.getColumn(spec.cols.indexOf(col) + 1).letter}${r}`).value as unknown;
    const num = typeof v === 'number' ? v : v && typeof v === 'object' && 'result' in (v as object) ? Number((v as { result?: unknown }).result ?? 0) : 0;
    vals.push(Number.isFinite(num) ? num : 0);
  }
  if (col.total === 'last') return vals[vals.length - 1];
  if (col.total === 'sum') return Math.round(vals.reduce((a, b) => a + Math.round(b * 100), 0)) / 100; // cents, no float drift
  return undefined;
}

export function styleCell(cell: ExcelJS.Cell, type: ColType, shaded: boolean) {
  cell.font = { name: 'Calibri', size: 11 };
  cell.border = { top: thin, left: thin, bottom: thin, right: thin };
  if (type !== 'text') cell.numFmt = FMT[type];
  cell.alignment = { vertical: 'middle', horizontal: type === 'text' ? 'left' : type === 'date' ? 'center' : 'right', wrapText: type === 'text' };
  if (shaded) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: THEME.altRow } };
}

/** Red fill when an expression is true (balance > 0 and overdue). */
export function cfRed(ws: ExcelJS.Worksheet, ref: string, formula: string) {
  ws.addConditionalFormatting({ ref, rules: [{ type: 'expression', priority: 1, formulae: [formula], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: THEME.red } } } }] });
}
/** Green text when fully paid. */
export function cfGreen(ws: ExcelJS.Worksheet, ref: string, formula: string) {
  ws.addConditionalFormatting({ ref, rules: [{ type: 'expression', priority: 2, formulae: [formula], style: { font: { color: { argb: THEME.green }, bold: true } } }] });
}
/** Orange fill for low stock. */
export function cfOrange(ws: ExcelJS.Worksheet, ref: string, formula: string) {
  ws.addConditionalFormatting({ ref, rules: [{ type: 'expression', priority: 1, formulae: [formula], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: THEME.orange } } } }] });
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthPeriod(year: number, m: number): string {
  const last = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  return `Period: 01/${String(m + 1).padStart(2, '0')}/${year} – ${last}/${String(m + 1).padStart(2, '0')}/${year}   |   Generated: ${fmtNow()}`;
}
export function fmtNow(d = new Date()): string {
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Summary sheet: one row per month, each total is a formula pointing at that month's totals row. */
export function addSummarySheet(
  wb: ExcelJS.Workbook,
  opts: { company: string; title: string; year: number; months: (SheetResult | null)[]; cols: { key: string; header: string; type: ColType; mode?: 'sum' | 'last' }[] },
) {
  const rows = MONTHS.map((m, i) => {
    const r: Record<string, CellIn> = { month: `${m} ${opts.year}` };
    const res = opts.months[i];
    for (const col of opts.cols) {
      if (!res) { r[col.key] = 0; continue; }
      const cell = res.ws.getCell(`${res.letter(col.key)}${res.totalsRow}`);
      const v = cell.value as { result?: number } | number | null;
      const result = typeof v === 'number' ? v : (v as { result?: number } | null)?.result ?? 0;
      r[col.key] = { formula: `'${res.ws.name}'!${res.letter(col.key)}${res.totalsRow}`, result };
    }
    return r;
  });
  const sheet = addSheet(wb, {
    name: 'Summary',
    company: opts.company,
    title: `${opts.title} – Summary ${opts.year}`,
    period: `Year: ${opts.year}   |   Generated: ${fmtNow()}`,
    cols: [{ key: 'month', header: 'Month', type: 'text' }, ...opts.cols.map((c) => ({ key: c.key, header: c.header, type: c.type, total: (c.mode === 'last' ? 'last' : 'sum') as Col['total'] }))],
    rows,
  });
  // Summary first
  const others = wb.worksheets.filter((w) => w !== sheet.ws);
  (sheet.ws as unknown as { orderNo: number }).orderNo = 0;
  others.forEach((w, i) => ((w as unknown as { orderNo: number }).orderNo = i + 1));
  return sheet;
}
