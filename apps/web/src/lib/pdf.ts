/** PDF printing with pdfmake: invoices (A4 / A5 / 80 mm thermal), statements and reports. */
import pdfMakeRaw from 'pdfmake/build/pdfmake';
import vfs from 'pdfmake/build/vfs_fonts';
import { D, DOC_LABELS, EMIRATES, amountInWords, calcBill, formatDateDMY, formatNumber, type Company, type CompanySettings, type Document, type Item, type Party } from '@fabricbooks/core';
import { displayNumber, type ReportResult } from '@fabricbooks/db';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Content = any;
interface PdfDoc { getBlob(): Promise<Blob>; getBuffer?(): Promise<Uint8Array>; print?(): void }
const pdfMake = pdfMakeRaw as unknown as { addVirtualFileSystem(v: unknown): void; createPdf(d: Content): PdfDoc };
pdfMake.addVirtualFileSystem(vfs);

export async function pdfBytes(def: Content): Promise<Uint8Array> {
  const blob = await pdfMake.createPdf(def).getBlob();
  return new Uint8Array(await blob.arrayBuffer());
}

const money = (v: unknown) => formatNumber(D(v as string), 2);
const qty = (v: unknown) => formatNumber(D(v as string), D(v as string).isInteger() ? 0 : 2);

export function docTitle(doc: Document, vatRegistered: boolean) {
  if (doc.doc_type === 'sale_invoice') return vatRegistered ? (doc.simplified ? 'SIMPLIFIED TAX INVOICE' : 'TAX INVOICE') : 'INVOICE';
  if (doc.doc_type === 'sale_return') return vatRegistered ? 'TAX CREDIT NOTE' : 'CREDIT NOTE';
  if (doc.doc_type === 'purchase_return') return 'DEBIT NOTE';
  return DOC_LABELS[doc.doc_type].toUpperCase();
}

export interface InvoiceInput {
  doc: Document; company: Company; party?: Party | null; items: Map<string, Item>; settings: CompanySettings; sourceNumbers?: string[]; hidePrices?: boolean;
}

/** Invoice / bill / challan / quotation as a PDF definition. */
export function invoiceDefinition({ doc, company, party, items, settings, sourceNumbers = [], hidePrices }: InvoiceInput): Content {
  const p = settings.print;
  const accent = p.accentColor || '#0F5E5E';
  const thermal = p.paper === '80mm';
  const small = p.paper === 'A5' || thermal;
  const c = calcBill({ lines: doc.lines, charges: doc.charges, tax_inclusive: doc.tax_inclusive, bill_discount_type: doc.bill_discount_type, bill_discount_value: doc.bill_discount_value, round_off: { enabled: doc.round_off_enabled, to: settings.transaction.roundOff.to, mode: settings.transaction.roundOff.mode }, paid: doc.paid });
  const cur = doc.currency === 'AED' ? 'AED' : doc.currency;
  const isChallan = doc.doc_type === 'delivery_challan' || doc.doc_type === 'grn';
  const showMoney = !hidePrices && !(isChallan && p.template === 'compact');
  const title = docTitle(doc, settings.taxes.vatRegistered);
  const pName = party?.name ?? doc.party_name ?? 'Cash Customer';

  const descOf = (l: Document['lines'][number]) => {
    const it = l.item_id ? items.get(l.item_id) : undefined;
    const extra = p.showDesignColour && it ? [it.design_no, it.colour].filter(Boolean).join(' · ') : '';
    return extra && !l.description.includes(it?.design_no ?? '§') ? `${l.description}\n${extra}` : l.description;
  };

  const header: Content[] = [];
  const logo = p.showLogo && company.logo_url?.startsWith('data:image') ? { image: company.logo_url, fit: thermal ? [60, 40] : [90, 60] } : null;
  const companyBlock = {
    stack: [
      { text: company.legal_name || company.name, bold: true, fontSize: small ? 11 : 14, color: accent },
      company.address ? { text: company.address, fontSize: 8 } : '',
      { text: [company.phone, company.email].filter(Boolean).join(' · '), fontSize: 8 },
      settings.taxes.vatRegistered && company.trn ? { text: `TRN: ${company.trn}`, fontSize: 8, bold: true } : '',
    ],
  };
  if (thermal) {
    if (logo) header.push({ ...logo, alignment: 'center' });
    header.push({ ...companyBlock, alignment: 'center' }, { text: title, bold: true, alignment: 'center', margin: [0, 4, 0, 2] });
  } else {
    header.push({
      columns: [
        ...(logo ? [{ ...logo, width: 'auto' }] : []),
        { ...companyBlock, width: '*', margin: logo ? [8, 0, 0, 0] : 0 },
        { width: 'auto', stack: [{ text: title, bold: true, fontSize: small ? 12 : 16, color: accent, alignment: 'right' }] },
      ],
    });
    header.push({ canvas: [{ type: 'line', x1: 0, y1: 4, x2: small ? 380 : 515, y2: 4, lineWidth: 1.5, lineColor: accent }], margin: [0, 2, 0, 6] });
  }

  const meta: [string, string][] = [
    ['No.', displayNumber(doc)],
    ['Date', formatDateDMY(doc.date)],
    ...(doc.due_date ? [['Due date', formatDateDMY(doc.due_date)] as [string, string]] : []),
    ...(doc.reference_no ? [['Ref.', doc.reference_no] as [string, string]] : []),
    ...(sourceNumbers.length ? [['Against', sourceNumbers.join(', ')] as [string, string]] : []),
    ...(doc.place_of_supply && settings.taxes.vatRegistered && !thermal ? [['Place of supply', EMIRATES[doc.place_of_supply as keyof typeof EMIRATES] ?? doc.place_of_supply] as [string, string]] : []),
    ...(doc.currency !== 'AED' ? [['Currency', `${doc.currency} @ ${doc.fx_rate}`] as [string, string]] : []),
  ];
  const partyStack = [
    { text: doc.doc_type.startsWith('purchase') || doc.doc_type === 'grn' ? 'Supplier' : 'Bill to', fontSize: 8, color: '#666' },
    { text: pName, bold: true },
    party?.address || doc.party_address ? { text: party?.address || doc.party_address, fontSize: 8 } : '',
    party?.phone ? { text: party.phone, fontSize: 8 } : '',
    party?.trn || doc.party_trn ? { text: `TRN: ${party?.trn || doc.party_trn}`, fontSize: 8, bold: true } : '',
  ];
  const metaTable = { table: { body: meta.map(([k, v]) => [{ text: k, color: '#666', fontSize: 8 }, { text: v, bold: k === 'No.', fontSize: 9 }]) }, layout: 'noBorders' };
  header.push(thermal ? { stack: [metaTable, ...partyStack], margin: [0, 0, 0, 4], fontSize: 8 } : { columns: [{ width: '*', stack: partyStack }, { width: 'auto', ...metaTable }], margin: [0, 0, 0, 8] });

  // lines
  const showVatCol = settings.taxes.vatRegistered && !thermal && !doc.simplified;
  const headRow = thermal
    ? ['Item', 'Qty', 'Rate', 'Amount']
    : ['#', 'Description', ...(p.showHsn ? ['HS code'] : []), 'Qty', 'Unit', ...(showMoney ? ['Rate', 'Disc.', ...(showVatCol ? ['VAT %', 'VAT'] : []), 'Amount'] : [])];
  const body: Content[][] = [headRow.map((h) => ({ text: h, bold: true, color: 'white', fillColor: accent, fontSize: 8, alignment: ['#', 'Description', 'Item', 'Unit', 'HS code'].includes(h) ? 'left' : 'right' }))];
  doc.lines.forEach((l, i) => {
    const r = c.lines[i];
    const disc = D(r.gross).minus(D(r.taxable)).minus(D(r.bill_discount).negated()).toString();
    const it = l.item_id ? items.get(l.item_id) : undefined;
    if (thermal) body.push([{ text: descOf(l), fontSize: 7 }, { text: qty(l.qty), alignment: 'right', fontSize: 7 }, { text: money(l.rate), alignment: 'right', fontSize: 7 }, { text: money(r.total), alignment: 'right', fontSize: 7 }]);
    else body.push([
      { text: String(i + 1), fontSize: 8 }, { text: descOf(l), fontSize: 8 }, ...(p.showHsn ? [{ text: it?.hsn_code ?? '', fontSize: 8 }] : []),
      { text: qty(l.qty), alignment: 'right', fontSize: 8 }, { text: l.unit, fontSize: 8 },
      ...(showMoney ? [
        { text: money(l.rate), alignment: 'right', fontSize: 8 },
        { text: D(disc).isZero() ? '' : money(disc), alignment: 'right', fontSize: 8 },
        ...(showVatCol ? [{ text: l.vat_category === 'standard' ? `${l.vat_rate}%` : l.vat_category === 'zero' ? '0%' : 'Exempt', alignment: 'right', fontSize: 8 }, { text: money(r.vat), alignment: 'right', fontSize: 8 }] : []),
        { text: money(D(r.taxable).plus(showVatCol ? D(r.vat) : 0)), alignment: 'right', fontSize: 8 },
      ] : []),
    ]);
  });
  const widths = thermal ? ['*', 'auto', 'auto', 'auto'] : ['auto', '*', ...(p.showHsn ? ['auto'] : []), 'auto', 'auto', ...(showMoney ? ['auto', 'auto', ...(showVatCol ? ['auto', 'auto'] : []), 'auto'] : [])];
  const linesTable = { table: { headerRows: 1, widths, body }, layout: { hLineColor: () => '#ddd', vLineColor: () => '#ddd', paddingTop: () => 3, paddingBottom: () => 3 } };

  // totals
  const tot: [string, string, boolean?][] = [];
  if (showMoney) {
    const linesGross = doc.lines.reduce((a, _l, i) => a.plus(D(c.lines[i].taxable)).plus(D(c.lines[i].bill_discount)), D(0));
    tot.push(['Sub total', money(linesGross)]);
    if (!c.bill_discount.isZero()) tot.push(['Discount', `- ${money(c.bill_discount)}`]);
    for (const ch of doc.charges) tot.push([ch.name, money(ch.amount)]);
    tot.push(['Total excl. VAT', money(c.subtotal)]);
    if (settings.taxes.vatRegistered) for (const b of c.vat_buckets) if (b.category === 'standard' || !b.vat.isZero()) tot.push([`VAT ${b.rate}%`, money(b.vat)]);
    if (!c.round_off.isZero()) tot.push(['Round off', money(c.round_off)]);
    tot.push([`TOTAL (${cur})`, money(c.grand_total), true]);
    if (D(doc.paid).greaterThan(0)) { tot.push(['Paid', money(doc.paid)]); tot.push(['Balance due', money(doc.balance), true]); }
  }
  const totalsTable = { table: { widths: ['*', 'auto'], body: tot.map(([k, v, b]) => [{ text: k, alignment: 'right', bold: !!b, fontSize: b ? 10 : 8 }, { text: v, alignment: 'right', bold: !!b, fontSize: b ? 10 : 8, color: b ? accent : undefined }]) }, layout: 'noBorders' };

  const foot: Content[] = [];
  if (showMoney) foot.push({ text: amountInWords(c.grand_total, cur === 'AED' ? 'AED' : cur), italics: true, fontSize: 8, margin: [0, 4, 0, 4] });
  if (settings.taxes.vatRegistered && !thermal && showMoney && c.vat_buckets.length > 1) {
    foot.push({ table: { body: [[{ text: 'VAT summary', bold: true, fontSize: 8 }, { text: 'Taxable', bold: true, fontSize: 8 }, { text: 'VAT', bold: true, fontSize: 8 }], ...c.vat_buckets.map((b) => [{ text: `${b.category} ${b.rate}%`, fontSize: 8 }, { text: money(b.taxable), fontSize: 8, alignment: 'right' }, { text: money(b.vat), fontSize: 8, alignment: 'right' }])] }, layout: 'lightHorizontalLines', margin: [0, 0, 0, 6] });
  }
  if (doc.notes) foot.push({ text: `Notes: ${doc.notes}`, fontSize: 8, margin: [0, 2, 0, 2] });
  if (p.showBankDetails && company.bank_details && doc.doc_type === 'sale_invoice') foot.push({ text: [{ text: 'Bank details: ', bold: true }, company.bank_details], fontSize: 8, margin: [0, 2, 0, 2] });
  if (p.showTerms && (doc.terms || company.invoice_terms)) foot.push({ text: [{ text: 'Terms: ', bold: true }, doc.terms || company.invoice_terms || ''], fontSize: 7, color: '#555', margin: [0, 2, 0, 2] });
  if (!thermal) {
    const sig = p.showSignature ? (company.signature_url?.startsWith('data:image') ? { image: company.signature_url, fit: [110, 45], alignment: 'right' } : { text: ' \n\n', alignment: 'right' }) : null;
    foot.push({ columns: [{ text: isChallan ? 'Received in good condition\n\n\n____________________\nReceiver signature' : '', fontSize: 8 }, { stack: [sig, { text: `For ${company.legal_name || company.name}`, fontSize: 8, alignment: 'right', margin: [0, 2, 0, 0] }, { text: 'Authorised signatory', fontSize: 7, alignment: 'right', color: '#666' }].filter(Boolean) }], margin: [0, 12, 0, 0] });
  }
  if (p.footerNote) foot.push({ text: p.footerNote, alignment: 'center', fontSize: 8, color: accent, margin: [0, 8, 0, 0] });
  if (doc.status === 'cancelled') header.unshift({ text: 'CANCELLED', color: 'red', bold: true, fontSize: 18, alignment: 'center' });

  return {
    pageSize: thermal ? { width: 226, height: 'auto' } : p.paper,
    pageMargins: thermal ? [8, 8, 8, 8] : small ? [24, 24, 24, 30] : [40, 36, 40, 40],
    defaultStyle: { fontSize: 9 },
    info: { title: `${title} ${displayNumber(doc)}`, creator: company.name },
    content: [...header, linesTable, showMoney ? { columns: [{ width: '*', text: '' }, { width: thermal ? '*' : 220, ...totalsTable }], margin: [0, 6, 0, 0] } : '', ...foot],
    footer: thermal ? undefined : (page: number, pages: number) => ({ text: `Page ${page} of ${pages}`, alignment: 'center', fontSize: 7, color: '#999' }),
  };
}

/** Any report table → A4 PDF. */
export function reportDefinition(company: string, title: string, period: string, r: ReportResult, accent = '#0F5E5E'): Content {
  const right = (t: string) => ['money', 'qty', 'pct', 'int'].includes(t);
  const fmt = (v: unknown, t: string) => (v === null || v === undefined || v === '' ? '' : t === 'money' ? money(v) : t === 'qty' ? qty(v) : t === 'date' ? formatDateDMY(String(v)) : t === 'pct' ? `${v}%` : String(v));
  const totals = r.columns.some((c) => c.total) ? [r.columns.map((c, i) => ({ text: i === 0 ? 'Total' : c.total ? money(r.rows.reduce((a, row) => a.plus(D((row[c.key] as string) ?? 0)), D(0))) : '', bold: true, alignment: right(c.type) ? 'right' : 'left', fontSize: 8 }))] : [];
  return {
    pageSize: 'A4', pageOrientation: r.columns.length > 7 ? 'landscape' : 'portrait', pageMargins: [28, 28, 28, 32],
    content: [
      { text: company, bold: true, fontSize: 14, color: accent },
      { text: title, bold: true, fontSize: 12 },
      { text: period, fontSize: 9, color: '#666', margin: [0, 0, 0, 8] },
      {
        table: {
          headerRows: 1, widths: r.columns.map((_, i) => (i === 0 ? '*' : 'auto')),
          body: [r.columns.map((c) => ({ text: c.header, bold: true, color: 'white', fillColor: accent, fontSize: 8, alignment: right(c.type) ? 'right' : 'left' })), ...r.rows.map((row) => r.columns.map((c) => ({ text: fmt(row[c.key], c.type), fontSize: 8, alignment: right(c.type) ? 'right' : 'left' }))), ...totals],
        },
        layout: { fillColor: (i: number) => (i > 0 && i % 2 === 0 ? '#F5F5F5' : null), hLineColor: () => '#ddd', vLineColor: () => '#ddd' },
      },
      r.note ? { text: r.note, fontSize: 8, color: '#666', margin: [0, 6, 0, 0] } : '',
    ],
    footer: (page: number, pages: number) => ({ text: `Page ${page} of ${pages}`, alignment: 'center', fontSize: 7, color: '#999' }),
  };
}

/**
 * QR labels for items, to stick on rolls / shelves. Three per row on A4 (or one per page on 80 mm label paper).
 * pdfmake draws the QR itself, so the PDF stays sharp at any size.
 */
export function qrLabelsDefinition(labels: { item: Item; text: string; copies: number }[], company: string, paper: 'A4' | '80mm' = 'A4', showPrice = false): Content {
  const cell = ({ item, text }: { item: Item; text: string }) => ({
    stack: [
      { text: item.name, bold: true, fontSize: 11, alignment: 'center' },
      { text: [item.design_no && `Design ${item.design_no}`, item.colour].filter(Boolean).join(' · ') || ' ', fontSize: 9, alignment: 'center', color: '#444' },
      { qr: text, fit: paper === '80mm' ? 150 : 110, alignment: 'center', margin: [0, 6, 0, 4] },
      { text: [item.unit && `Unit: ${item.unit}`, showPrice && item.sale_price && `AED ${money(item.sale_price)}`].filter(Boolean).join('   ') || ' ', fontSize: 9, alignment: 'center' },
      { text: company, fontSize: 7, alignment: 'center', color: '#777', margin: [0, 2, 0, 0] },
    ],
    margin: [4, 8, 4, 8],
  });
  const all = labels.flatMap((l) => Array.from({ length: Math.max(1, Math.min(200, l.copies)) }, () => l));
  if (paper === '80mm') {
    return { pageSize: { width: 226.77, height: 260 }, pageMargins: [10, 10, 10, 10], content: all.map((l, i) => ({ ...cell(l), pageBreak: i ? 'before' : undefined })) };
  }
  const rows: Content[] = [];
  for (let i = 0; i < all.length; i += 3) rows.push([0, 1, 2].map((k) => (all[i + k] ? cell(all[i + k]) : { text: '' })));
  return {
    pageSize: 'A4', pageMargins: [20, 20, 20, 20],
    content: [{ table: { widths: ['*', '*', '*'], dontBreakRows: true, body: rows }, layout: { hLineColor: '#ccc', vLineColor: '#ccc', hLineStyle: () => ({ dash: { length: 3 } }), vLineStyle: () => ({ dash: { length: 3 } }) } }],
  };
}
