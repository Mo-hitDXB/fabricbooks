/**
 * E-invoicing readiness (UAE Peppol / PINT-AE via an Accredited Service Provider).
 * Every invoice is stored with structured fields; this module maps them to a neutral
 * structure and defines the adapter interface a future ASP integration must implement.
 */
import { calcBill } from './calc';
import { m2s, D } from './money';
import type { Company, Document, Party } from './types';

export interface EInvoiceParty { name: string; trn?: string; address?: string; emirate?: string; country: string; email?: string; peppolId?: string }
export interface EInvoiceLine { id: string; description: string; quantity: string; unitCode: string; unitPrice: string; lineExtension: string; vatCategory: string; vatRate: string; vatAmount: string }
export interface StructuredInvoice {
  id: string;
  number: string;
  issueDate: string;
  dueDate?: string | null;
  typeCode: '380' | '381'; // 380 = invoice, 381 = credit note
  currency: string;
  supplier: EInvoiceParty;
  customer: EInvoiceParty;
  lines: EInvoiceLine[];
  totals: { lineExtension: string; taxExclusive: string; taxAmount: string; taxInclusive: string; payable: string; rounding: string };
  precedingInvoice?: string | null;
  notes?: string;
}

const UNIT_CODES: Record<string, string> = { yard: 'YRD', meter: 'MTR', piece: 'H87', roll: 'RO', than: 'RO', kg: 'KGM' };
const VAT_CAT: Record<string, string> = { standard: 'S', zero: 'Z', exempt: 'E', out_of_scope: 'O', reverse_charge: 'AE' };

export function toStructuredInvoice(doc: Document, company: Company, party?: Party | null, precedingNumber?: string | null): StructuredInvoice {
  const c = calcBill({ lines: doc.lines, charges: doc.charges, tax_inclusive: doc.tax_inclusive, bill_discount_type: doc.bill_discount_type, bill_discount_value: doc.bill_discount_value, round_off: { enabled: doc.round_off_enabled } });
  return {
    id: doc.id,
    number: doc.number ?? doc.temp_number ?? doc.id,
    issueDate: doc.date,
    dueDate: doc.due_date,
    typeCode: doc.doc_type === 'sale_return' ? '381' : '380',
    currency: doc.currency,
    supplier: { name: company.legal_name || company.name, trn: company.trn, address: company.address, emirate: company.emirate, country: 'AE', email: company.email },
    customer: { name: party?.name ?? doc.party_name ?? 'Cash Customer', trn: party?.trn ?? doc.party_trn, address: party?.address ?? doc.party_address, emirate: party?.emirate, country: party?.emirate === 'OUTSIDE_UAE' ? 'XX' : 'AE', email: party?.email },
    lines: doc.lines.map((l, i) => ({
      id: String(i + 1),
      description: l.description,
      quantity: D(l.qty).toString(),
      unitCode: UNIT_CODES[l.unit] ?? 'H87',
      unitPrice: D(l.rate).toString(),
      lineExtension: m2s(c.lines[i].taxable),
      vatCategory: VAT_CAT[l.vat_category] ?? 'S',
      vatRate: D(l.vat_rate).toString(),
      vatAmount: m2s(c.lines[i].vat),
    })),
    totals: {
      lineExtension: m2s(c.lines_taxable),
      taxExclusive: m2s(c.subtotal),
      taxAmount: m2s(c.vat_total),
      taxInclusive: m2s(c.before_round),
      rounding: m2s(c.round_off),
      payable: m2s(c.grand_total),
    },
    precedingInvoice: precedingNumber,
    notes: doc.notes,
  };
}

export interface EInvoiceValidation { ok: boolean; errors: string[] }

/** Interface for a future Peppol / ASP integration. */
export interface EInvoiceAdapter {
  readonly name: string;
  validate(inv: StructuredInvoice): EInvoiceValidation;
  /** Serialise to the ASP's expected payload (UBL 2.1 XML for PINT-AE). */
  serialize(inv: StructuredInvoice): string;
  /** Submit to the ASP. Not implemented until an ASP is chosen. */
  submit?(inv: StructuredInvoice): Promise<{ status: 'accepted' | 'rejected' | 'pending'; reference?: string; message?: string }>;
}

export function baseValidate(inv: StructuredInvoice): EInvoiceValidation {
  const errors: string[] = [];
  if (!inv.supplier.trn) errors.push('Supplier TRN is required');
  if (!/^\d{15}$/.test(inv.supplier.trn ?? '')) errors.push('Supplier TRN must be 15 digits');
  if (inv.customer.trn && !/^\d{15}$/.test(inv.customer.trn)) errors.push('Customer TRN must be 15 digits');
  if (!inv.lines.length) errors.push('Invoice has no lines');
  if (inv.number.startsWith('TMP-')) errors.push('Invoice must be synced to get its final number first');
  return { ok: errors.length === 0, errors };
}

const esc = (s: string | undefined | null) => (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Minimal UBL 2.1 serializer (PINT-AE shaped). An ASP will add its own envelope/signature. */
export class UblPintAeAdapter implements EInvoiceAdapter {
  readonly name = 'UBL 2.1 / PINT-AE (export only)';
  validate = baseValidate;
  serialize(inv: StructuredInvoice): string {
    const root = inv.typeCode === '381' ? 'CreditNote' : 'Invoice';
    const lineTag = inv.typeCode === '381' ? 'CreditNoteLine' : 'InvoiceLine';
    const qtyTag = inv.typeCode === '381' ? 'CreditedQuantity' : 'InvoicedQuantity';
    const party = (p: EInvoiceParty) => `<cac:Party><cac:PartyName><cbc:Name>${esc(p.name)}</cbc:Name></cac:PartyName><cac:PostalAddress><cbc:StreetName>${esc(p.address)}</cbc:StreetName><cbc:CountrySubentity>${esc(p.emirate)}</cbc:CountrySubentity><cac:Country><cbc:IdentificationCode>${p.country}</cbc:IdentificationCode></cac:Country></cac:PostalAddress>${p.trn ? `<cac:PartyTaxScheme><cbc:CompanyID>${esc(p.trn)}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>` : ''}<cac:PartyLegalEntity><cbc:RegistrationName>${esc(p.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party>`;
    return `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
<cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
<cbc:ID>${esc(inv.number)}</cbc:ID>
<cbc:IssueDate>${inv.issueDate}</cbc:IssueDate>
${inv.dueDate ? `<cbc:DueDate>${inv.dueDate}</cbc:DueDate>` : ''}
<cbc:${root}TypeCode>${inv.typeCode}</cbc:${root}TypeCode>
<cbc:DocumentCurrencyCode>${inv.currency}</cbc:DocumentCurrencyCode>
${inv.precedingInvoice ? `<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${esc(inv.precedingInvoice)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>` : ''}
<cac:AccountingSupplierParty>${party(inv.supplier)}</cac:AccountingSupplierParty>
<cac:AccountingCustomerParty>${party(inv.customer)}</cac:AccountingCustomerParty>
<cac:TaxTotal><cbc:TaxAmount currencyID="${inv.currency}">${inv.totals.taxAmount}</cbc:TaxAmount></cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="${inv.currency}">${inv.totals.lineExtension}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount currencyID="${inv.currency}">${inv.totals.taxExclusive}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="${inv.currency}">${inv.totals.taxInclusive}</cbc:TaxInclusiveAmount><cbc:PayableRoundingAmount currencyID="${inv.currency}">${inv.totals.rounding}</cbc:PayableRoundingAmount><cbc:PayableAmount currencyID="${inv.currency}">${inv.totals.payable}</cbc:PayableAmount></cac:LegalMonetaryTotal>
${inv.lines.map((l) => `<cac:${lineTag}><cbc:ID>${l.id}</cbc:ID><cbc:${qtyTag} unitCode="${l.unitCode}">${l.quantity}</cbc:${qtyTag}><cbc:LineExtensionAmount currencyID="${inv.currency}">${l.lineExtension}</cbc:LineExtensionAmount><cac:Item><cbc:Name>${esc(l.description)}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>${l.vatCategory}</cbc:ID><cbc:Percent>${l.vatRate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="${inv.currency}">${l.unitPrice}</cbc:PriceAmount></cac:Price></cac:${lineTag}>`).join('\n')}
</${root}>`;
  }
}
