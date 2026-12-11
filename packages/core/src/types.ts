/** Shared domain types. Money/qty fields are decimal strings (never JS floats). */

export type ID = string;
export type DecStr = string;
export type ISODate = string; // YYYY-MM-DD
export type ISODateTime = string;

export interface SyncMeta {
  id: ID;
  company_id: ID;
  created_by?: ID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
  deleted_at?: ISODateTime | null;
  device_id?: string | null;
  version: number;
}

/** owner = "Admin" in the app. staff = limited role controlled by settings.staffAccess. */
export type RoleName = 'owner' | 'accountant' | 'salesman' | 'warehouse' | 'staff';

export type Module =
  | 'dashboard' | 'sales' | 'purchases' | 'expenses' | 'payments' | 'cash_bank' | 'stock'
  | 'accounts' | 'tax' | 'reports' | 'masters' | 'settings' | 'users' | 'costs';

export type DocType =
  | 'estimate' | 'proforma' | 'sale_order' | 'delivery_challan' | 'sale_invoice' | 'sale_return'
  | 'purchase_order' | 'grn' | 'purchase_bill' | 'purchase_return' | 'expense';

export const SALES_DOCS: DocType[] = ['estimate', 'proforma', 'sale_order', 'delivery_challan', 'sale_invoice', 'sale_return'];
export const PURCHASE_DOCS: DocType[] = ['purchase_order', 'grn', 'purchase_bill', 'purchase_return'];

export const DOC_LABELS: Record<DocType, string> = {
  estimate: 'Estimate / Quotation',
  proforma: 'Proforma Invoice',
  sale_order: 'Sale Order',
  delivery_challan: 'Delivery Order / Challan',
  sale_invoice: 'Tax Invoice',
  sale_return: 'Credit Note (Sales Return)',
  purchase_order: 'Purchase Order',
  grn: 'Goods Received Note',
  purchase_bill: 'Purchase Bill',
  purchase_return: 'Debit Note (Purchase Return)',
  expense: 'Expense',
};

export const DOC_PREFIX: Record<DocType, string> = {
  estimate: 'EST', proforma: 'PRO', sale_order: 'SO', delivery_challan: 'DO', sale_invoice: 'INV',
  sale_return: 'CN', purchase_order: 'PO', grn: 'GRN', purchase_bill: 'PB', purchase_return: 'DN', expense: 'EXP',
};

/** Documents that move stock. +1 = in, -1 = out. */
export const STOCK_EFFECT: Partial<Record<DocType, 1 | -1>> = {
  delivery_challan: -1, sale_invoice: -1, sale_return: 1, grn: 1, purchase_bill: 1, purchase_return: -1,
};

/** Documents that post to the general ledger. */
export const POSTING_DOCS: DocType[] = ['delivery_challan', 'sale_invoice', 'sale_return', 'grn', 'purchase_bill', 'purchase_return', 'expense'];

export type DocStatus = 'draft' | 'open' | 'converted' | 'posted' | 'cancelled' | 'superseded';
export type VatCategory = 'standard' | 'zero' | 'exempt' | 'out_of_scope' | 'reverse_charge';
export type Emirate = 'AUH' | 'DXB' | 'SHJ' | 'AJM' | 'UAQ' | 'RAK' | 'FUJ';
export const EMIRATES: Record<Emirate, string> = {
  AUH: 'Abu Dhabi', DXB: 'Dubai', SHJ: 'Sharjah', AJM: 'Ajman', UAQ: 'Umm Al Quwain', RAK: 'Ras Al Khaimah', FUJ: 'Fujairah',
};

export type PaymentMode = 'cash' | 'bank' | 'cheque' | 'card';

export interface Company extends SyncMeta {
  name: string;
  legal_name?: string;
  trn?: string;
  address?: string;
  emirate: Emirate;
  phone?: string;
  email?: string;
  logo_url?: string;
  signature_url?: string;
  bank_details?: string;
  invoice_terms?: string;
  base_currency: string;
  fy_start_month: number; // 1 = January
}

export interface Party extends SyncMeta {
  name: string;
  kind: 'customer' | 'supplier' | 'both';
  trn?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  emirate?: Emirate | 'OUTSIDE_UAE';
  group_id?: ID | null;
  credit_limit?: DecStr;
  credit_days?: number;
  opening_balance?: DecStr; // positive = to receive, negative = to pay
  opening_date?: ISODate;
  currency?: string;
  notes?: string;
  flagged?: boolean; // e.g. bounced cheque
  is_walk_in?: boolean;
  custom?: Record<string, string>;
}

export interface Item extends SyncMeta {
  name: string;
  category_id?: ID | null;
  fabric_type?: string;
  design_no?: string;
  colour?: string;
  unit: string; // yard
  alt_unit?: string;
  alt_factor?: DecStr; // 1 alt_unit = alt_factor * unit (e.g. 1 roll = 50 yard)
  hsn_code?: string;
  purchase_price?: DecStr;
  sale_price?: DecStr;
  wholesale_price?: DecStr;
  vat_rate: DecStr; // "5"
  vat_category: VatCategory;
  low_stock_level?: DecStr;
  image_url?: string;
  barcode?: string;
  custom?: Record<string, string>;
  is_service?: boolean;
}

export interface DocLine {
  id: ID;
  item_id?: ID | null;
  description: string;
  qty: DecStr;
  unit: string;
  rate: DecStr;
  discount_type: 'pct' | 'amt';
  discount_value: DecStr;
  vat_rate: DecStr;
  vat_category: VatCategory;
  // computed + stored
  taxable?: DecStr;
  vat?: DecStr;
  total?: DecStr;
  cost?: DecStr; // COGS for this line at posting time
  location_id?: ID | null;
  account_code?: string; // expense lines
}

export interface DocCharge {
  id: ID;
  name: string; // Delivery, Packing, Cutting
  amount: DecStr; // excl. VAT
  vat_rate: DecStr;
}

export interface Document extends SyncMeta {
  doc_type: DocType;
  number: string | null; // final, server assigned
  temp_number?: string | null;
  date: ISODate;
  due_date?: ISODate | null;
  party_id?: ID | null;
  party_name?: string; // walk-in name
  party_trn?: string;
  party_address?: string;
  place_of_supply?: Emirate | 'OUTSIDE_UAE';
  location_id?: ID | null;
  status: DocStatus;
  currency: string;
  fx_rate: DecStr; // to AED
  tax_inclusive: boolean;
  simplified?: boolean; // simplified tax invoice
  lines: DocLine[];
  charges: DocCharge[];
  bill_discount_type: 'pct' | 'amt';
  bill_discount_value: DecStr;
  round_off_enabled: boolean;
  // computed totals (AED, after conversion)
  subtotal: DecStr; // taxable after discounts, incl. charges
  vat_total: DecStr;
  round_off: DecStr;
  grand_total: DecStr;
  paid: DecStr;
  balance: DecStr;
  notes?: string;
  terms?: string;
  expense_category_id?: ID | null;
  source_ids?: ID[]; // document_links (parents)
  revision_of?: ID | null;
  cancel_reason?: string | null;
  reference_no?: string; // supplier bill no
  import_costing_id?: ID | null;
  reverse_charge?: boolean;
}

export interface Payment extends SyncMeta {
  direction: 'in' | 'out';
  number: string | null;
  temp_number?: string | null;
  date: ISODate;
  party_id?: ID | null;
  amount: DecStr;
  splits: { mode: PaymentMode; amount: DecStr; account_id?: ID | null; cheque_id?: ID | null; reference?: string }[];
  allocations: { document_id: ID; amount: DecStr }[];
  notes?: string;
  status: 'posted' | 'cancelled';
  cancel_reason?: string | null;
}

export interface Cheque extends SyncMeta {
  direction: 'received' | 'issued';
  party_id?: ID | null;
  cheque_no: string;
  bank_name?: string;
  amount: DecStr;
  cheque_date: ISODate; // due date for PDC
  status: 'pending' | 'deposited' | 'cleared' | 'bounced' | 'cancelled';
  payment_id?: ID | null;
  account_id?: ID | null; // bank deposited into / drawn on
  status_date?: ISODate | null;
  notes?: string;
}

export interface StockMovement extends SyncMeta {
  date: ISODate;
  item_id: ID;
  location_id: ID;
  qty: DecStr; // signed, base unit
  unit_cost: DecStr; // AED per base unit
  value: DecStr; // signed
  source_type: string; // doc type | transfer | adjustment | opening
  source_id: ID;
  reason?: string;
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'cogs' | 'expense';

export interface Account extends SyncMeta {
  code: string;
  name: string;
  type: AccountType;
  parent_code?: string | null;
  is_system?: boolean;
  bank_account_id?: ID | null;
}

export interface JournalLine {
  account_code: string;
  party_id?: ID | null;
  debit: DecStr;
  credit: DecStr;
  memo?: string;
}

export interface JournalEntry extends SyncMeta {
  date: ISODate;
  number?: string | null;
  source_type: string;
  source_id: ID | null;
  narration: string;
  lines: JournalLine[];
  reversal_of?: ID | null;
  is_manual?: boolean;
  is_closing?: boolean;
}
