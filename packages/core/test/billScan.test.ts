import { describe, expect, it } from 'vitest';
import { cleanDate, cleanNumber, cleanUnit, matchScannedBill, normalizeScannedBill, parseBillText } from '../src';

const items = [
  { id: 'i1', name: 'Chiffon Plain', design_no: 'CP-100', colour: 'Black', unit: 'yard', vat_rate: '5', vat_category: 'standard' as const },
  { id: 'i2', name: 'Chiffon Plain', design_no: 'CP-101', colour: 'White', unit: 'yard', vat_rate: '5', vat_category: 'standard' as const },
  { id: 'i3', name: 'Rangoli Silk', design_no: 'RS-7', colour: 'Brown', unit: 'meter', vat_rate: '5', vat_category: 'standard' as const },
];
const parties = [{ id: 'p1', name: 'Al Madina Fabrics LLC', trn: '100111222333444' }, { id: 'p2', name: 'Layla Boutique', trn: undefined }];

describe('cleaning what the reader returns', () => {
  it('numbers', () => {
    expect(cleanNumber('AED 1,250.50')).toBe('1250.5');
    expect(cleanNumber('1.250,50')).toBe('1250.5');
    expect(cleanNumber('12,5')).toBe('12.5');
    expect(cleanNumber('—')).toBeNull();
    expect(cleanNumber(null)).toBeNull();
  });
  it('dates are read day-first, as printed in the UAE', () => {
    expect(cleanDate('12/03/2026')).toBe('2026-03-12');
    expect(cleanDate('Date: 05-11-26')).toBe('2026-11-05');
    expect(cleanDate('12 Mar 2026')).toBe('2026-03-12');
    expect(cleanDate('March 3rd, 2026')).toBe('2026-03-03');
    expect(cleanDate('2026-03-12')).toBe('2026-03-12');
    expect(cleanDate('31/02/2026')).toBeNull();
  });
  it('units', () => {
    expect(cleanUnit('Yds')).toBe('yard');
    expect(cleanUnit('MTR')).toBe('meter');
    expect(cleanUnit('pcs')).toBe('piece');
    expect(cleanUnit('Rolls')).toBe('roll');
  });
});

describe('on-device text reading', () => {
  const text = `AL MADINA FABRICS LLC
Deira, Dubai  Tel 04 222 3333
TRN: 100111222333444
TAX INVOICE
Invoice No: AMF-2291        Date: 14/11/2026
Bill To: Al Noor Textiles Trading LLC
TRN 100999888777666
1 Chiffon Plain CP-100 Black 100 yds 6.50 650.00
2 Rangoli Silk RS-7 40 mtr 9.25 370.00
Sub Total 1,020.00
VAT 5% 51.00
Grand Total AED 1,071.00`;
  it('finds header, totals and item rows', () => {
    const b = parseBillText(text);
    expect(b.seller.name).toBe('AL MADINA FABRICS LLC');
    expect(b.seller.trn).toBe('100111222333444');
    expect(b.buyer.trn).toBe('100999888777666');
    expect(b.buyer.name).toBe('Al Noor Textiles Trading LLC');
    expect(b.bill_no).toBe('AMF-2291');
    expect(b.date).toBe('2026-11-14');
    expect(b.total).toBe('1071');
    expect(b.vat).toBe('51');
    expect(b.subtotal).toBe('1020');
    expect(b.lines).toHaveLength(2);
    expect(b.lines[0]).toMatchObject({ qty: '100', unit: 'yard', rate: '6.5', amount: '650', design_no: 'CP-100' });
    expect(b.lines[1]).toMatchObject({ qty: '40', unit: 'meter', rate: '9.25' });
  });
  it('matches the supplier and fabrics and checks the total', () => {
    const fill = matchScannedBill(parseBillText(text), { side: 'seller', parties, items, vatRegistered: true, defaultVat: '5' });
    expect(fill.party?.id).toBe('p1');
    expect(fill.reference_no).toBe('AMF-2291');
    expect(fill.lines.map((l) => l.item_id)).toEqual(['i1', 'i3']);
    expect(fill.lines[0]).toMatchObject({ qty: '100', rate: '6.5', vat_rate: '5', unit: 'yard' });
    expect(fill.warnings).toEqual([]);
  });
});

describe('matching a cloud reading', () => {
  it('uses the buyer on sales bills, flags unknown names, warns on wrong totals', () => {
    const bill = normalizeScannedBill({
      seller: { name: 'Al Noor Textiles', trn: null, phone: null, address: null },
      buyer: { name: 'New Customer Fashion', trn: null, phone: '050 1234567', address: null },
      date: '3 Dec 2026', bill_no: 'S-9', prices_include_vat: false,
      lines: [
        { description: 'chiffon white', design_no: null, qty: '20', unit: 'yards', rate: '12', vat_rate: null, amount: '240' },
        { description: 'Lace border gold', design_no: null, qty: null, unit: null, rate: null, vat_rate: null, amount: '30' },
      ],
      total: '500.00',
    });
    const fill = matchScannedBill(bill, { side: 'buyer', parties, items, vatRegistered: true, defaultVat: '5' });
    expect(fill.party).toBeNull();
    expect(fill.newParty?.name).toBe('New Customer Fashion');
    expect(fill.date).toBe('2026-12-03');
    expect(fill.lines[0]).toMatchObject({ item_id: 'i2', qty: '20', unit: 'yard' });
    expect(fill.lines[1]).toMatchObject({ item_id: null, qty: '1', rate: '30', description: 'Lace border gold' });
    expect(fill.warnings.some((w) => w.includes('did not match'))).toBe(true);
    expect(fill.warnings.some((w) => w.includes('photo says total 500.00'))).toBe(true);
  });
  it('does not guess between two colours of the same fabric', () => {
    const bill = normalizeScannedBill({ lines: [{ description: 'Chiffon Plain', design_no: null, qty: '5', unit: 'yd', rate: '10', vat_rate: '5', amount: '50' }] });
    const fill = matchScannedBill(bill, { side: 'seller', parties, items, vatRegistered: true, defaultVat: '5' });
    expect(fill.lines[0].item_id).toBeNull();
  });
});
