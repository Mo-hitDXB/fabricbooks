import { describe, expect, it } from 'vitest';
import { canCreateDoc, canOpenReport, canSeeCosts, can, findScannedItem, itemQrText, staffModules } from '../src';

const id = '3f2b6c1e-8a4d-4c2b-9f1e-0a1b2c3d4e5f';
const items = [{ id, barcode: '890123', design_no: 'D-101' }, { id: '11111111-2222-4333-8444-555555555555', barcode: undefined, design_no: 'R-7' }];

describe('item QR codes', () => {
  it('writes a short code without a link address, and a link with one', () => {
    expect(itemQrText({ id })).toBe(`FBITEM:${id}`);
    expect(itemQrText({ id }, 'https://books.example.com/')).toBe(`https://books.example.com/#/scan?i=${id}`);
    expect(itemQrText({ id }, 'https://books.example.com/#/items')).toBe(`https://books.example.com/#/scan?i=${id}`);
  });
  it('reads every form back to the same item', () => {
    for (const t of [itemQrText({ id }), itemQrText({ id }, 'https://x.ae'), id.toUpperCase(), '890123', ' d-101 ']) expect(findScannedItem(t, items)?.id).toBe(id);
    expect(findScannedItem('nothing', items)).toBeUndefined();
    expect(findScannedItem('', items)).toBeUndefined();
  });
});

describe('Admin and Staff', () => {
  it('Admin can do everything', () => {
    expect(can('owner', 'cash_bank', 'edit')).toBe(true);
    expect(canSeeCosts('owner')).toBe(true);
  });
  it('Staff basics: sales, payments in, stock – no profit, reports, bank or purchases', () => {
    expect(can('staff', 'sales', 'create')).toBe(true);
    expect(can('staff', 'stock', 'view')).toBe(true);
    for (const m of ['reports', 'cash_bank', 'purchases', 'expenses', 'accounts', 'settings', 'users'] as const) expect(can('staff', m)).toBe(false);
    expect(can('staff', 'sales', 'cancel')).toBe(false);
    expect(canSeeCosts('staff')).toBe(false);
    expect(canCreateDoc('staff', 'sale_invoice')).toBe(true);
    expect(canCreateDoc('staff', 'purchase_bill')).toBe(false);
    expect(canOpenReport('staff', 'Sales', 'sales_by_item', false)).toBe(false);
  });
  it('switches add exactly what the Admin allows', () => {
    const a = { profit: true, salesReports: true, bank: false, purchases: false, expenses: false, cancel: true };
    expect(canSeeCosts('staff', a)).toBe(true);
    expect(can('staff', 'reports', 'view', a)).toBe(true);
    expect(can('staff', 'sales', 'cancel', a)).toBe(true);
    expect(can('staff', 'cash_bank', 'view', a)).toBe(false);
    expect(canOpenReport('staff', 'Sales', 'sales_by_item', false, a)).toBe(true);
    expect(canOpenReport('staff', 'Cash & Bank', 'cash_book', false, a)).toBe(false);
    expect(canOpenReport('staff', 'Purchases', 'daily_purchases', false, a)).toBe(false);
    expect(canOpenReport('staff', 'Accounts', 'trial_balance', true, a)).toBe(false);
    expect(canOpenReport('staff', 'Profit', 'item_profit', true, a)).toBe(true);
    expect(staffModules({ bank: true }).cash_bank).toEqual(['view', 'create']);
  });
});
