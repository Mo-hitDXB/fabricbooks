import { describe, expect, it } from 'vitest';
import { buildVat201, computeCorporateTax, UblPintAeAdapter, toStructuredInvoice, formatDocNumber, tempNumber, financialYear, can, canSeeCosts, type Document, type Company } from '../src';

const now = '2026-01-01T00:00:00Z';
const meta = { company_id: 'c', created_at: now, updated_at: now, version: 1 };
const line = (qty: string, rate: string, vat_category: 'standard' | 'zero' | 'exempt' = 'standard') => ({ id: 'l', description: 'Fabric', qty, unit: 'yard', rate, discount_type: 'amt' as const, discount_value: '0', vat_rate: vat_category === 'standard' ? '5' : '0', vat_category });
function doc(p: Partial<Document>): Document {
  return { ...meta, id: Math.random().toString(36), doc_type: 'sale_invoice', number: 'INV-1', date: '2026-02-10', status: 'posted', currency: 'AED', fx_rate: '1', tax_inclusive: false, lines: [], charges: [], bill_discount_type: 'amt', bill_discount_value: '0', round_off_enabled: false, subtotal: '0', vat_total: '0', round_off: '0', grand_total: '0', paid: '0', balance: '0', ...p };
}

describe('VAT 201', () => {
  const docs = [
    doc({ lines: [line('100', '10')], place_of_supply: 'DXB' }),
    doc({ lines: [line('10', '10')], place_of_supply: 'SHJ' }),
    doc({ lines: [line('50', '10', 'zero')] }),
    doc({ doc_type: 'sale_return', lines: [line('10', '10')], place_of_supply: 'DXB' }),
    doc({ doc_type: 'purchase_bill', lines: [line('100', '6')] }),
    doc({ doc_type: 'purchase_bill', reverse_charge: true, currency: 'USD', fx_rate: '3.6725', lines: [line('100', '2', 'zero')] }),
    doc({ doc_type: 'expense', lines: [line('1', '1000')] }),
    doc({ lines: [line('1', '99999')], status: 'cancelled' }),
    doc({ lines: [line('1', '99999')], date: '2026-05-01' }),
  ];
  const v = buildVat201(docs, { from: '2026-01-01', to: '2026-03-31', companyEmirate: 'DXB' });

  it('standard-rated sales by emirate net of credit notes', () => {
    expect(v.box1.DXB.amount.toFixed(2)).toBe('900.00');
    expect(v.box1.DXB.vat.toFixed(2)).toBe('45.00');
    expect(v.box1.SHJ.amount.toFixed(2)).toBe('100.00');
  });
  it('zero rated & imports', () => {
    expect(v.box4.amount.toFixed(2)).toBe('500.00');
    expect(v.box6.amount.toFixed(2)).toBe('734.50');
    expect(v.box6.vat.toFixed(2)).toBe('36.73');
  });
  it('totals and net payable', () => {
    expect(v.box8.vat.toFixed(2)).toBe('86.73'); // 45 + 5 + 36.73
    expect(v.box9.amount.toFixed(2)).toBe('1600.00');
    expect(v.box9.vat.toFixed(2)).toBe('80.00');
    expect(v.box11.vat.toFixed(2)).toBe('116.73');
    expect(v.box14.toFixed(2)).toBe('-30.00');
  });
});

describe('Corporate tax', () => {
  it('0% up to 375k, 9% above', () => {
    const r = computeCorporateTax({ accountingProfit: '500000', addBacks: [{ label: 'Entertainment 50%', amount: '10000' }] });
    expect(r.taxableIncome.toFixed(2)).toBe('510000.00');
    expect(r.tax.toFixed(2)).toBe('12150.00'); // (510000 − 375000) × 9%
  });
  it('below threshold pays nothing', () => {
    expect(computeCorporateTax({ accountingProfit: '300000', addBacks: [] }).tax.toFixed(2)).toBe('0.00');
  });
  it('custom bands and losses capped at 75%', () => {
    const r = computeCorporateTax({ accountingProfit: '1000000', addBacks: [], lossesBroughtForward: '900000', bands: [{ upTo: '100000', ratePct: '0' }, { upTo: null, ratePct: '10' }] });
    expect(r.lossesUsed.toFixed(2)).toBe('750000.00');
    expect(r.taxableIncome.toFixed(2)).toBe('250000.00');
    expect(r.tax.toFixed(2)).toBe('15000.00');
  });
  it('small business relief', () => {
    expect(computeCorporateTax({ accountingProfit: '800000', addBacks: [], revenue: '2500000', smallBusinessRelief: { elected: true } }).tax.toFixed(2)).toBe('0.00');
  });
});

describe('e-invoice adapter', () => {
  it('serialises UBL and validates TRN', () => {
    const company = { ...meta, id: 'c', name: 'FabricBooks Demo', trn: '100123456700003', emirate: 'DXB', base_currency: 'AED', fy_start_month: 1 } as Company;
    const inv = toStructuredInvoice(doc({ lines: [line('10', '10')] }), company, null);
    const a = new UblPintAeAdapter();
    expect(a.validate(inv).ok).toBe(true);
    const xml = a.serialize(inv);
    expect(xml).toContain('<cbc:PayableAmount currencyID="AED">105.00</cbc:PayableAmount>');
    expect(xml).toContain('100123456700003');
  });
});

describe('numbering, FY, roles', () => {
  it('formats numbers', () => {
    expect(formatDocNumber({ prefix: 'INV', year: 2026, padding: 4 }, 1)).toBe('INV-2026-0001');
    expect(tempNumber('phone', 7)).toBe('TMP-PHONE-0007');
  });
  it('financial year with April start', () => {
    expect(financialYear('2026-02-01', 4)).toEqual({ label: 2025, from: '2025-04-01', to: '2026-03-31' });
  });
  it('roles', () => {
    expect(can('salesman', 'sales', 'create')).toBe(true);
    expect(can('salesman', 'accounts')).toBe(false);
    expect(can('accountant', 'users')).toBe(false);
    expect(canSeeCosts('salesman')).toBe(false);
  });
});
