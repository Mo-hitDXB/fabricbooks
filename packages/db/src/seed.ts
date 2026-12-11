/**
 * Demo data (spec §9): 5 customers (2 walk-in, 3 boutiques with TRN), 3 suppliers (1 overseas in USD),
 * 10 fabric items with stock split across Shop and Warehouse, 15 sales, 8 purchases, 6 expenses,
 * part payments and one bounced cheque.
 */
import { AC, type DocLine, type Item, type Party } from '@fabricbooks/core';
import { uuid, type AppContext, loadSettings } from './context';
import { createCompany, saveBankAccount, saveItem, saveParty, setOpeningCash } from './services/masters';
import { saveDocument, convertDocument } from './services/documents';
import { savePayment, updateChequeStatus } from './services/payments';
import { saveStockTransfer, defaultLocation } from './services/stock';

const line = (item: Item, qty: string, rate?: string, extra: Partial<DocLine> = {}): DocLine => ({
  id: uuid(), item_id: item.id, description: `${item.name}${item.design_no ? ' ' + item.design_no : ''}${item.colour ? ' – ' + item.colour : ''}`,
  qty, unit: item.unit, rate: rate ?? item.sale_price ?? '0', discount_type: 'pct', discount_value: '0', vat_rate: item.vat_rate, vat_category: item.vat_category, ...extra,
});

export async function seedDemo(base: Omit<AppContext, 'companyId' | 'settings'>, year = 2026): Promise<AppContext> {
  const companyId = uuid();
  await createCompany({ ...base, companyId, settings: await loadSettings(base.db, companyId) }, {
    name: 'Al Noor Textiles Trading LLC', legal_name: 'Al Noor Textiles Trading LLC', trn: '100234567800003', emirate: 'DXB',
    address: 'Shop 12, Al Fahidi Street, Bur Dubai, Dubai, UAE', phone: '+971 4 123 4567', email: 'accounts@alnoortextiles.example',
    bank_details: 'Emirates NBD · A/C 1012345678901 · IBAN AE07 0260 0010 1234 5678 901', invoice_terms: 'Goods once sold will not be taken back. Payment due within credit days.',
  });
  const ctx: AppContext = { ...base, companyId, settings: await loadSettings(base.db, companyId) };
  const shop = await defaultLocation(ctx, 'shop');
  const wh = await defaultLocation(ctx, 'warehouse');
  const d = (m: number, day: number) => `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  await setOpeningCash(ctx, '15000', d(1, 1));
  const bank = await saveBankAccount(ctx, { name: 'Emirates NBD Current', bank_name: 'Emirates NBD', account_no: '1012345678901', iban: 'AE070260001012345678901', opening_balance: '85000', opening_date: d(1, 1) });

  // Parties
  const walk1 = (await ctx.db.parties.where('company_id').equals(companyId).toArray()).find((p) => p.is_walk_in)!;
  const walk2 = await saveParty(ctx, { name: 'Walk-in – Deira Counter', kind: 'customer', is_walk_in: true, emirate: 'DXB' });
  const rania = await saveParty(ctx, { name: 'Rania Boutique', kind: 'customer', trn: '100345678900003', phone: '+971501234567', whatsapp: '971501234567', email: 'rania@example.com', address: 'Karama Centre, Dubai', emirate: 'DXB', credit_limit: '20000', credit_days: 30, opening_balance: '2500', opening_date: d(1, 1) });
  const hub = await saveParty(ctx, { name: 'Fashion Hub Sharjah', kind: 'customer', trn: '100456789000003', phone: '+971552345678', whatsapp: '971552345678', address: 'Rolla, Sharjah', emirate: 'SHJ', credit_limit: '30000', credit_days: 45 });
  const layla = await saveParty(ctx, { name: 'Layla Couture', kind: 'customer', trn: '100567890100003', phone: '+971563456789', whatsapp: '971563456789', address: 'Al Wahda, Abu Dhabi', emirate: 'AUH', credit_limit: '15000', credit_days: 30 });
  const sup1 = await saveParty(ctx, { name: 'Dubai Fabric Wholesale', kind: 'supplier', trn: '100678901200003', phone: '+97142223333', address: 'Naif, Deira, Dubai', emirate: 'DXB', credit_days: 60, opening_balance: '-4000', opening_date: d(1, 1) });
  const sup2 = await saveParty(ctx, { name: 'Sharjah Textile Mills', kind: 'supplier', trn: '100789012300003', phone: '+97165554444', address: 'Industrial Area 4, Sharjah', emirate: 'SHJ', credit_days: 30 });
  const sup3 = await saveParty(ctx, { name: 'Surat Silk Exports Pvt Ltd', kind: 'supplier', phone: '+912612345678', address: 'Ring Road, Surat, India', emirate: 'OUTSIDE_UAE', currency: 'USD', credit_days: 90 });

  // Items (10)
  const cat = (await ctx.db.item_categories.where('company_id').equals(companyId).first())!.id;
  const mk = async (name: string, design: string, colour: string, pp: string, sp: string, wp: string, shopQty: string, whQty: string, low = '30', type = 'Chiffon') =>
    saveItem(ctx, { name, design_no: design, colour, category_id: cat, fabric_type: type, unit: 'yard', alt_unit: 'roll', alt_factor: '50', purchase_price: pp, sale_price: sp, wholesale_price: wp, vat_rate: '5', vat_category: 'standard', low_stock_level: low },
      [{ location_id: shop, qty: shopQty, date: d(1, 1) }, { location_id: wh, qty: whQty, date: d(1, 1) }]);
  const chiffon = await mk('Chiffon Plain', 'CP-100', 'Black', '6.50', '12.00', '10.00', '120', '600');
  const dhamaal = await mk('Dhamaal', 'DH-220', 'Maroon', '9.00', '18.00', '15.00', '150', '400', '30', 'Georgette');
  const rang: Item[] = [];
  for (const [i, c] of ['Grey', 'Brown', 'Light Blue', 'Olive', 'Blue'].entries()) rang.push(await mk('Rangoli Print', 'SS3189 D#RW67', c, '7.25', '14.50', '12.50', String(100 - i * 5), String(300 - i * 40), '40', 'Printed Chiffon'));
  const sona = await mk('Sona Chandi', 'SC-77', 'Gold', '14.00', '28.00', '24.00', '40', '150', '25', 'Lurex');
  const weight = await mk('Weightless Chiffon Print', 'WL-501', 'Peach', '8.00', '16.00', '13.50', '80', '200', '30');
  const chiffonWhite = await mk('Chiffon Plain', 'CP-100', 'White', '6.50', '12.00', '10.00', '90', '400');
  const items = [chiffon, chiffonWhite, dhamaal, ...rang, sona, weight];

  // Move some stock from warehouse to shop
  await saveStockTransfer(ctx, { date: d(1, 4), from_location_id: wh, to_location_id: shop, lines: [{ item_id: chiffon.id, qty: '2', unit: 'roll' }, { item_id: rang[0].id, qty: '50', unit: 'yard' }], notes: 'Shop refill' });

  // 8 purchases (one in USD with reverse charge, one via PO → GRN → bill)
  const purchases: [Party, number, number, [Item, string, string][]][] = [
    [sup1, 1, 8, [[chiffon, '300', '6.40'], [dhamaal, '200', '9.10']]],
    [sup2, 1, 20, [[rang[1], '150', '7.20'], [rang[2], '150', '7.20']]],
    [sup1, 2, 5, [[sona, '100', '13.80']]],
    [sup2, 2, 18, [[weight, '200', '7.90'], [rang[3], '100', '7.25']]],
    [sup1, 3, 3, [[chiffon, '250', '6.60']]],
    [sup2, 3, 22, [[rang[4], '120', '7.30']]],
  ];
  for (const [p, m, day, ls] of purchases) {
    await saveDocument(ctx, { doc_type: 'purchase_bill', date: d(m, day), due_date: d(m + 1, day), party_id: p.id, location_id: wh, reference_no: `SUP-${m}${day}`, place_of_supply: p.emirate as never, lines: ls.map(([it, q, r]) => line(it, q, r)) });
  }
  // USD import from Surat (reverse charge)
  await saveDocument(ctx, { doc_type: 'purchase_bill', date: d(2, 12), party_id: sup3.id, location_id: wh, currency: 'USD', fx_rate: '3.6725', reverse_charge: true, reference_no: 'SSE/24/889', lines: [line(sona, '200', '3.40', { vat_rate: '0', vat_category: 'zero' }), line(dhamaal, '300', '2.20', { vat_rate: '0', vat_category: 'zero' })] });
  // PO → GRN → Bill
  const po = await saveDocument(ctx, { doc_type: 'purchase_order', date: d(3, 10), party_id: sup2.id, lines: [line(rang[0], '200', '7.25')] });
  const grnDraft = await convertDocument(ctx, [po.id], 'grn');
  const grn = await saveDocument(ctx, { ...grnDraft, date: d(3, 14), location_id: wh });
  const billDraft = await convertDocument(ctx, [grn.id], 'purchase_bill');
  await saveDocument(ctx, { ...billDraft, date: d(3, 15), reference_no: 'STM-7781' });

  // 15 sales
  const sales: [Party, number, number, [Item, string, string?][], boolean?][] = [
    [rania, 1, 6, [[chiffon, '50'], [rang[0], '30']]],
    [walk1, 1, 7, [[sona, '5']], true],
    [hub, 1, 12, [[dhamaal, '60', '16.50'], [rang[1], '40', '13.00']]],
    [layla, 1, 18, [[weight, '30'], [sona, '10']]],
    [walk2, 1, 25, [[chiffon, '8']], true],
    [rania, 2, 2, [[rang[2], '25'], [rang[3], '25']]],
    [hub, 2, 9, [[chiffon, '100', '10.50']]],
    [walk1, 2, 14, [[weight, '6']], true],
    [layla, 2, 21, [[dhamaal, '40']]],
    [rania, 3, 1, [[sona, '15'], [rang[4], '20']]],
    [hub, 3, 8, [[rang[0], '60', '12.50'], [rang[1], '40', '12.50']]],
    [walk2, 3, 12, [[chiffon, '12'], [rang[2], '4']], true],
    [layla, 3, 19, [[weight, '20'], [chiffon, '20']]],
    [rania, 3, 26, [[dhamaal, '30']]],
  ];
  const invoices = [];
  for (const [p, m, day, ls, walk] of sales) {
    const pay = !!walk;
    const doc = await saveDocument(ctx, {
      doc_type: 'sale_invoice', date: d(m, day), due_date: walk ? null : d(m + 1, day), party_id: p.id, simplified: !!walk, place_of_supply: (p.emirate ?? 'DXB') as never, location_id: shop,
      lines: ls.map(([it, q, r]) => line(it, q, r)), charges: walk ? [] : [{ id: uuid(), name: 'Delivery', amount: '25', vat_rate: '5' }],
    });
    if (pay) await savePayment(ctx, { direction: 'in', date: doc.date, party_id: p.id, splits: [{ mode: 'cash', amount: doc.grand_total }], allocations: [{ document_id: doc.id, amount: doc.grand_total }], autoAllocate: false });
    invoices.push(doc);
  }
  // 15th sale through the full chain: estimate → proforma → DO → invoice
  const est = await saveDocument(ctx, { doc_type: 'estimate', date: d(3, 20), party_id: hub.id, place_of_supply: 'SHJ', lines: [line(rang[3], '50', '13.50'), line(rang[4], '50', '13.50')] });
  const pro = await saveDocument(ctx, { ...(await convertDocument(ctx, [est.id], 'proforma')), date: d(3, 21) });
  const dO = await saveDocument(ctx, { ...(await convertDocument(ctx, [pro.id], 'delivery_challan')), date: d(3, 23), location_id: wh });
  await saveDocument(ctx, { ...(await convertDocument(ctx, [dO.id], 'sale_invoice')), date: d(3, 24) });

  // part payments
  await savePayment(ctx, { direction: 'in', date: d(1, 20), party_id: rania.id, splits: [{ mode: 'bank', amount: '1500', account_id: bank.id, reference: 'TT 4471' }] });
  await savePayment(ctx, { direction: 'in', date: d(2, 15), party_id: hub.id, splits: [{ mode: 'cash', amount: '700' }, { mode: 'cheque', amount: '1000', cheque: { cheque_no: '000451', cheque_date: d(2, 28), bank_name: 'ADCB' } }] });
  await savePayment(ctx, { direction: 'in', date: d(3, 5), party_id: layla.id, splits: [{ mode: 'card', amount: '500', account_id: bank.id }] });
  await savePayment(ctx, { direction: 'out', date: d(2, 10), party_id: sup1.id, splits: [{ mode: 'bank', amount: '5000', account_id: bank.id }] });
  // one bounced cheque
  const pay = await savePayment(ctx, { direction: 'in', date: d(3, 2), party_id: rania.id, splits: [{ mode: 'cheque', amount: '800', cheque: { cheque_no: '102938', cheque_date: d(3, 10), bank_name: 'Mashreq' } }] });
  const chq = (await ctx.db.cheques.where('payment_id').equals(pay.id).first())!;
  await updateChequeStatus(ctx, chq.id, 'deposited', { date: d(3, 10), account_id: bank.id });
  await updateChequeStatus(ctx, chq.id, 'bounced', { date: d(3, 13), account_id: bank.id, notes: 'Insufficient funds' });
  const hubCheque = (await ctx.db.cheques.where('company_id').equals(companyId).toArray()).find((c) => c.cheque_no === '000451');
  if (hubCheque) await updateChequeStatus(ctx, hubCheque.id, 'cleared', { date: d(3, 1), account_id: bank.id });

  // 6 expenses
  const cats = await ctx.db.expense_categories.where('company_id').equals(companyId).toArray();
  const catId = (n: string) => cats.find((c) => c.name.startsWith(n))!.id;
  const e1 = await saveDocument(ctx, { doc_type: 'expense', date: d(1, 1), expense_category_id: catId('Rent'), lines: [{ id: uuid(), description: 'Shop rent – January', qty: '1', unit: '', rate: '6000', discount_type: 'amt', discount_value: '0', vat_rate: '0', vat_category: 'exempt' }] });
  await savePayment(ctx, { direction: 'out', date: d(1, 1), party_id: null, splits: [{ mode: 'bank', amount: '6000', account_id: bank.id }], allocations: [{ document_id: e1.id, amount: '6000' }], autoAllocate: false, counterAccount: AC.ACCRUED });
  for (const [m, day, cat, desc, amt, vat, mode] of [
    [1, 31, 'Salary', 'Salaries – January', '8500', '0', 'bank'],
    [2, 5, 'Electricity', 'DEWA – January', '940', '5', 'bank'],
    [2, 28, 'Salary', 'Salaries – February', '8500', '0', 'bank'],
    [3, 5, 'Electricity', 'DEWA – February', '880', '5', 'cash'],
    [3, 15, 'Transport', 'Delivery van fuel', '350', '5', 'cash'],
  ] as const) {
    const doc = await saveDocument(ctx, { doc_type: 'expense', date: d(m, day), expense_category_id: catId(cat), lines: [{ id: uuid(), description: desc, qty: '1', unit: '', rate: amt, discount_type: 'amt', discount_value: '0', vat_rate: vat, vat_category: vat === '0' ? 'exempt' : 'standard' }] });
    await savePayment(ctx, { direction: 'out', date: d(m, day), party_id: null, splits: [{ mode, amount: doc.grand_total, account_id: mode === 'bank' ? bank.id : null }], allocations: [{ document_id: doc.id, amount: doc.grand_total }], autoAllocate: false, counterAccount: AC.ACCRUED });
  }
  void items;
  return ctx;
}
