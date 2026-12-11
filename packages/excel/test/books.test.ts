/**
 * Opens every generated workbook and checks: formulas present, totals correct,
 * borders applied, number formats set, layout rules from spec Â§5.2.
 */
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildSalesBook, buildPurchaseBook, buildExpenseBook, buildCashBook, buildStockBook, buildReceivablesBook, buildReportWorkbook, buildBillWorkbook,
  toBuffer, FMT, HEADER_ROW, FIRST_DATA_ROW,
} from '../src';

const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, { recursive: true });

async function roundTrip(wb: ExcelJS.Workbook, name: string) {
  const buf = await toBuffer(wb);
  writeFileSync(join(OUT, name), buf);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  return back;
}
const formulaOf = (c: ExcelJS.Cell) => (c.value && typeof c.value === 'object' && 'formula' in c.value ? (c.value as ExcelJS.CellFormulaValue).formula : undefined);
// ExcelJS drops a cached result of 0 on save; Excel recalculates on open (fullCalcOnLoad), so treat missing as 0.
const resultOf = (c: ExcelJS.Cell) => (c.value && typeof c.value === 'object' && 'formula' in c.value ? (c.value as ExcelJS.CellFormulaValue).result ?? 0 : c.value);

function checkLayout(ws: ExcelJS.Worksheet, company: string) {
  // rows 1-3
  expect(ws.getCell('A1').value).toBe(company);
  expect(ws.getCell('A1').font?.size).toBe(16);
  expect(ws.getCell('A1').font?.bold).toBe(true);
  expect(ws.getCell('A2').font?.size).toBe(13);
  expect(ws.getCell('A3').font?.italic).toBe(true);
  // header
  const h = ws.getRow(HEADER_ROW);
  expect(h.height).toBe(30);
  const hc = h.getCell(1);
  expect(hc.font?.bold).toBe(true);
  expect(hc.font?.color?.argb).toBe('FFFFFFFF');
  expect((hc.fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FF0F5E5E');
  expect(hc.alignment?.horizontal).toBe('center');
  expect(hc.alignment?.wrapText).toBe(true);
  // freeze + filter + page setup
  expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: HEADER_ROW });
  expect(ws.autoFilter).toBeTruthy();
  expect(ws.pageSetup.paperSize).toBe(9);
  expect(ws.pageSetup.fitToWidth).toBe(1);
  expect(ws.pageSetup.printTitlesRow).toBe('4:4');
  expect(ws.headerFooter.oddFooter).toContain('Page &P of &N');
  // widths
  ws.columns.forEach((c) => { expect(c.width).toBeGreaterThanOrEqual(10); expect(c.width).toBeLessThanOrEqual(45); });
}

describe('Sales Book', () => {
  it('formulas, totals, borders, formats, summary', async () => {
    const wb = buildSalesBook({ company: 'Al Noor Textiles LLC', year: 2026 }, [
      { date: '2026-01-05', party: 'Boutique Rania', invoice_no: 'INV-2026-0001', proforma_no: 'PRO-2026-0001', do_no: 'DO-2026-0001', amount: '1000.00', vat_rate: '5', vat: '50.00', round_off: '0.00', received: '1050.00', location: 'Shop' },
      { date: '2026-01-20', party: 'Cash Customer', invoice_no: 'INV-2026-0002', amount: '100.40', vat_rate: '5', vat: '5.02', round_off: '-0.42', received: '0', location: 'Shop' },
      { date: '2026-02-03', party: 'Fashion Hub', invoice_no: 'INV-2026-0003', amount: '2500.00', vat_rate: '5', vat: '125.00', round_off: '0', received: '1000.00', location: 'Warehouse' },
    ]);
    const back = await roundTrip(wb, 'Sales Book 2026.xlsx');
    expect(back.worksheets.map((w) => w.name)).toEqual(['Summary', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(back.creator).toBe('Al Noor Textiles LLC');

    const jan = back.getWorksheet('Jan')!;
    checkLayout(jan, 'Al Noor Textiles LLC');
    expect(jan.getCell('A4').value).toBe('Date');
    expect(jan.getCell('F4').value).toBe('Invoice Amount (excl. VAT)');
    // row formulas: VAT = Amount Ã— rate, Total, Balance = Total âˆ’ Received
    expect(formulaOf(jan.getCell('H5'))).toBe('ROUND(F5*G5,2)');
    expect(formulaOf(jan.getCell('J5'))).toBe('F5+H5+I5');
    expect(formulaOf(jan.getCell('L5'))).toBe('J5-K5');
    // totals row
    expect(jan.getCell('A7').value).toBe('TOTAL');
    expect(formulaOf(jan.getCell('F7'))).toBe('SUM(F5:F6)');
    expect(resultOf(jan.getCell('J7'))).toBe(1155);
    expect(resultOf(jan.getCell('L7'))).toBe(105);
    expect(jan.getCell('J7').font?.bold).toBe(true);
    expect(jan.getCell('A7').border?.top?.style).toBe('medium');
    expect(jan.getCell('A7').border?.left?.style).toBe('medium');
    // borders & formats
    expect(jan.getCell('B5').border?.top?.style).toBe('thin');
    expect(jan.getCell('F5').numFmt).toBe(FMT.money);
    expect(jan.getCell('A5').numFmt).toBe('dd/mm/yyyy');
    expect(jan.getCell('G5').numFmt).toBe('0.0%');
    expect(jan.getCell('A5').font?.name).toBe('Calibri');
    // alternate shading on 2nd data row
    expect((jan.getCell('B6').fill as ExcelJS.FillPattern)?.fgColor?.argb).toBe('FFF5F5F5');
    // conditional formatting present
    expect((jan as unknown as { conditionalFormattings?: unknown[] }).conditionalFormattings?.length ?? 0).toBeGreaterThan(0);

    // Summary references month sheets
    const sum = back.getWorksheet('Summary')!;
    expect(sum.getCell(`A${FIRST_DATA_ROW}`).value).toBe('Jan 2026');
    expect(formulaOf(sum.getCell(`B${FIRST_DATA_ROW}`))).toBe("'Jan'!F7");
    expect(formulaOf(sum.getCell(`B${FIRST_DATA_ROW + 1}`))).toBe("'Feb'!F6");
    expect(formulaOf(sum.getCell(`B${FIRST_DATA_ROW + 12}`))).toBe(`SUM(B${FIRST_DATA_ROW}:B${FIRST_DATA_ROW + 11})`);
    expect(resultOf(sum.getCell(`B${FIRST_DATA_ROW + 12}`))).toBe(3600.4);
  });
});

describe('other books', () => {
  it('Purchase & Expense books', async () => {
    const p = await roundTrip(buildPurchaseBook({ company: 'X', year: 2026 }, [{ date: '2026-03-01', supplier: 'Shanghai Silk', bill_no: 'PB-1', amount: '7345.00', vat_rate: null, vat: '0', round_off: '0', paid: '7345' }]), 'Purchase Book 2026.xlsx');
    const mar = p.getWorksheet('Mar')!;
    checkLayout(mar, 'X');
    expect(formulaOf(mar.getCell('H5'))).toBeUndefined(); // mixed/none rate â†’ value
    expect(formulaOf(mar.getCell('L5'))).toBe('J5-K5');
    const e = await roundTrip(buildExpenseBook({ company: 'X', year: 2026 }, [{ date: '2026-01-01', expense_no: 'EXP-1', category: 'Rent', amount: '5000', vat_rate: '0', vat: '0', round_off: '0', paid: '5000', payment_type: 'Bank' }]), 'Expense Book 2026.xlsx');
    expect(resultOf(e.getWorksheet('Jan')!.getCell('K6'))).toBe(0);
  });

  it('Cash Book running balance chains months', async () => {
    const wb = await roundTrip(buildCashBook({ company: 'X', year: 2026, opening: '1000' }, [
      { date: '2026-01-02', particulars: 'Cash sale', voucher_no: 'INV-1', receipt: '500', payment: '0' },
      { date: '2026-01-03', particulars: 'Rent', voucher_no: 'EXP-1', receipt: '0', payment: '200' },
      { date: '2026-02-01', particulars: 'Cash sale', voucher_no: 'INV-2', receipt: '100', payment: '0' },
    ]), 'Cash Book 2026.xlsx');
    const jan = wb.getWorksheet('Jan')!;
    expect(jan.getCell('F5').value).toBe(1000);
    expect(formulaOf(jan.getCell('F6'))).toBe('F5+D6-E6');
    expect(resultOf(jan.getCell('F7'))).toBe(1300);
    expect(formulaOf(jan.getCell('F8'))).toBe('F7');
    const feb = wb.getWorksheet('Feb')!;
    expect(formulaOf(feb.getCell('F5'))).toBe("'Jan'!F7");
    expect(resultOf(feb.getCell('F6'))).toBe(1400);
  });

  it('Stock Book closing formulas and low-stock CF', async () => {
    const wb = await roundTrip(buildStockBook({ company: 'X', year: 2026 }, [
      { id: 'a', name: 'Chiffon Plain', design: 'CP-01', colour: 'Black', unit: 'yard', low_stock: '50' },
    ], { a: { shop: '100', wh: '400' } }, [{ a: { shop_in: '50', shop_out: '120', wh_in: '0', wh_out: '50' } }]), 'Stock Book 2026.xlsx');
    const jan = wb.getWorksheet('Jan')!;
    expect(formulaOf(jan.getCell('H5'))).toBe('E5+F5-G5');
    expect(resultOf(jan.getCell('H5'))).toBe(30);
    expect(resultOf(jan.getCell('P5'))).toBe(380);
    expect(jan.getCell('E5').numFmt).toBe('#,##0.00');
    expect((jan as unknown as { conditionalFormattings?: unknown[] }).conditionalFormattings?.length).toBeGreaterThan(0);
    expect(formulaOf(wb.getWorksheet('Feb')!.getCell('E5'))).toBe("'Jan'!H5");
  });

  it('Receivables ageing formulas', async () => {
    const wb = await roundTrip(buildReceivablesBook({ company: 'X', year: 2026 }, [[{ party: 'Rania', invoice_no: 'INV-1', date: '2026-01-02', due_date: '2026-01-15', amount: '1000', received: '400' }]]), 'Receivables 2026.xlsx');
    const jan = wb.getWorksheet('Jan')!;
    expect(formulaOf(jan.getCell('G5'))).toBe('E5-F5');
    expect(formulaOf(jan.getCell('H5'))).toContain('MAX(0,');
    expect(resultOf(jan.getCell('G6'))).toBe(600);
  });

  it('report + single bill', async () => {
    const r = await roundTrip(buildReportWorkbook({ company: 'X', title: 'Daily Sales', period: '01/01/2026' }, [
      { key: 'd', header: 'Date', type: 'date' }, { key: 'a', header: 'Amount', type: 'money', total: true },
    ], [{ d: '2026-01-01', a: '10.10' }, { d: '2026-01-02', a: '20.20' }]), 'Report.xlsx');
    expect(resultOf(r.worksheets[0].getCell('B7'))).toBe(30.3);
    const b = await roundTrip(buildBillWorkbook({ company: 'X', title: 'Tax Invoice', number: 'INV-2026-0001', date: '2026-01-01', party: 'Rania', lines: [
      { description: 'Chiffon', qty: '10', unit: 'yard', rate: '12.5', discount: '0', vat_rate: '5', taxable: '125', vat: '6.25' },
    ], round_off: '-0.25', paid: '0' }), 'Bill.xlsx');
    const ws = b.worksheets[0];
    expect(formulaOf(ws.getCell('G5'))).toBe('ROUND(C5*E5,2)-F5');
    expect(formulaOf(ws.getCell('I5'))).toBe('ROUND(G5*H5,2)');
    expect(resultOf(ws.getCell('J8'))).toBe(131);
  });
});
