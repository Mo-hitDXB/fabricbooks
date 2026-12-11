import Dexie, { type Table } from 'dexie';
import type {
  Account, Cheque, Company, Document, Item, JournalEntry, Party, Payment, StockMovement, SyncMeta, RoleName, DecStr, ISODate, ID,
} from '@fabricbooks/core';

export interface CompanyUser extends SyncMeta { user_id: string | null; email: string; display_name?: string; role: RoleName; active: boolean }
export interface SettingsRow extends SyncMeta { data: Record<string, unknown> }
export interface Location extends SyncMeta { name: string; kind: 'shop' | 'warehouse' | 'other'; address?: string }
export interface Named extends SyncMeta { name: string }
export interface ExpenseCategory extends SyncMeta { name: string; account_code: string; deductible_pct: string }
export interface BankAccount extends SyncMeta { name: string; bank_name?: string; account_no?: string; iban?: string; account_code: string; opening_balance: DecStr; opening_date?: ISODate }
export interface ExchangeRate extends SyncMeta { currency: string; rate: DecStr; rate_date: ISODate }
export interface CashTransfer extends SyncMeta { number?: string | null; date: ISODate; from_code: string; to_code: string; amount: DecStr; charges: DecStr; notes?: string }
export interface Loan extends SyncMeta { name: string; lender_party_id?: ID | null; principal: DecStr; interest_rate?: DecStr; start_date?: ISODate; account_code: string; status: 'open' | 'closed'; notes?: string }
export interface LoanTxn extends SyncMeta { loan_id: ID; date: ISODate; kind: 'received' | 'repayment' | 'interest' | 'charge'; principal: DecStr; interest: DecStr; cash_account_code: string; notes?: string }
export interface StockTransfer extends SyncMeta { number?: string | null; date: ISODate; from_location_id: ID; to_location_id: ID; lines: { item_id: ID; qty: DecStr; unit: string }[]; notes?: string; status: 'posted' | 'cancelled' }
export interface StockCount extends SyncMeta { number?: string | null; date: ISODate; location_id: ID; lines: { item_id: ID; system_qty: DecStr; counted_qty: DecStr; diff: DecStr; value: DecStr; reason?: string }[]; reason?: string; status: 'posted' | 'cancelled' }
export interface ImportCosting extends SyncMeta {
  number?: string | null; date: ISODate; purchase_bill_id?: ID | null; currency: string; fx_rate: DecStr;
  customs_duty: DecStr; freight: DecStr; clearing: DecStr; other: DecStr; basis: 'value' | 'qty';
  lines: { item_id: ID; qty: DecStr; foreign_amount: DecStr; unit_cost?: DecStr }[]; result?: unknown; notes?: string; status: 'posted' | 'cancelled';
  charges_credit_account?: string; charges_party_id?: ID | null;
}
export interface Attachment extends SyncMeta { owner_type: string; owner_id: ID; path: string; file_name?: string; mime?: string; size_bytes?: number }
export interface Reminder extends SyncMeta { kind: 'overdue' | 'pdc' | 'low_stock' | 'recurring' | 'custom'; ref_id?: ID | null; due_date?: ISODate | null; message: string; status: 'open' | 'done' | 'snoozed' }
export interface RecurringExpense extends SyncMeta { name: string; template: Partial<Document>; frequency: 'monthly' | 'weekly' | 'yearly'; next_date: ISODate; active: boolean }
export interface FiscalYear extends SyncMeta { label: number; start_date: ISODate; end_date: ISODate; closed: boolean; closed_at?: string | null }
export interface ExcelExport extends SyncMeta { book: string; year: number; month?: number | null; storage_path?: string; generated_at: string }

export interface OutboxEntry { seq?: number; table: string; record_id: string; company_id: string; payload: Record<string, unknown>; created_at: string; attempts: number; last_error?: string | null }
export interface MetaRow { key: string; value: unknown }
export interface LocalAudit { id?: number; company_id: string; table: string; record_id: string; action: 'create' | 'edit' | 'cancel' | 'delete'; old?: unknown; new?: unknown; user_id?: string | null; device_id: string; at: string }

/** Tables that are synced with Supabase (same names as the server). */
export const SYNC_TABLES = [
  'companies', 'company_users', 'settings', 'locations', 'party_groups', 'parties', 'item_categories', 'units', 'items', 'tax_rates',
  'currencies', 'exchange_rates', 'expense_categories', 'bank_accounts', 'accounts', 'documents', 'payments', 'cheques', 'cash_transfers',
  'loans', 'loan_transactions', 'stock_movements', 'stock_transfers', 'stock_counts', 'journal_entries', 'import_costings', 'attachments',
  'reminders', 'recurring_expenses', 'fiscal_years', 'excel_exports',
] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

/** Push order respects foreign keys on the server. */
export const PUSH_ORDER: SyncTable[] = [
  'companies', 'company_users', 'settings', 'locations', 'party_groups', 'parties', 'item_categories', 'units', 'items', 'tax_rates', 'currencies',
  'exchange_rates', 'expense_categories', 'bank_accounts', 'accounts', 'documents', 'payments', 'cheques', 'cash_transfers', 'loans',
  'loan_transactions', 'stock_movements', 'stock_transfers', 'stock_counts', 'import_costings', 'journal_entries', 'attachments', 'reminders',
  'recurring_expenses', 'fiscal_years', 'excel_exports',
];

export class FabricDB extends Dexie {
  companies!: Table<Company, string>;
  company_users!: Table<CompanyUser, string>;
  settings!: Table<SettingsRow, string>;
  locations!: Table<Location, string>;
  party_groups!: Table<Named, string>;
  parties!: Table<Party, string>;
  item_categories!: Table<Named, string>;
  units!: Table<Named & { symbol?: string }, string>;
  items!: Table<Item, string>;
  tax_rates!: Table<Named & { rate: DecStr; category: string }, string>;
  currencies!: Table<SyncMeta & { code: string; name?: string; symbol?: string }, string>;
  exchange_rates!: Table<ExchangeRate, string>;
  expense_categories!: Table<ExpenseCategory, string>;
  bank_accounts!: Table<BankAccount, string>;
  accounts!: Table<Account, string>;
  documents!: Table<Document, string>;
  payments!: Table<Payment, string>;
  cheques!: Table<Cheque, string>;
  cash_transfers!: Table<CashTransfer, string>;
  loans!: Table<Loan, string>;
  loan_transactions!: Table<LoanTxn, string>;
  stock_movements!: Table<StockMovement, string>;
  stock_transfers!: Table<StockTransfer, string>;
  stock_counts!: Table<StockCount, string>;
  journal_entries!: Table<JournalEntry, string>;
  import_costings!: Table<ImportCosting, string>;
  attachments!: Table<Attachment, string>;
  reminders!: Table<Reminder, string>;
  recurring_expenses!: Table<RecurringExpense, string>;
  fiscal_years!: Table<FiscalYear, string>;
  excel_exports!: Table<ExcelExport, string>;
  outbox!: Table<OutboxEntry, number>;
  meta!: Table<MetaRow, string>;
  audit_local!: Table<LocalAudit, number>;

  constructor(name = 'fabricbooks') {
    super(name);
    const base = 'id, company_id, updated_at';
    this.version(1).stores({
      companies: base,
      company_users: `${base}, user_id, email`,
      settings: base,
      locations: base,
      party_groups: base,
      parties: `${base}, name, kind`,
      item_categories: base,
      units: base,
      items: `${base}, name, design_no, barcode`,
      tax_rates: base,
      currencies: base,
      exchange_rates: `${base}, currency, rate_date`,
      expense_categories: base,
      bank_accounts: base,
      accounts: `${base}, code`,
      documents: `${base}, doc_type, date, party_id, status, number, [company_id+doc_type], [company_id+date]`,
      payments: `${base}, date, party_id, direction`,
      cheques: `${base}, status, cheque_date, payment_id`,
      cash_transfers: `${base}, date`,
      loans: base,
      loan_transactions: `${base}, loan_id, date`,
      stock_movements: `${base}, item_id, location_id, date, source_id, [company_id+item_id]`,
      stock_transfers: `${base}, date`,
      stock_counts: `${base}, date`,
      journal_entries: `${base}, date, source_id, source_type`,
      import_costings: `${base}, date`,
      attachments: `${base}, owner_id`,
      reminders: `${base}, status, due_date`,
      recurring_expenses: `${base}, next_date`,
      fiscal_years: `${base}, label`,
      excel_exports: `${base}, book, year`,
      outbox: '++seq, table, record_id, company_id',
      meta: 'key',
      audit_local: '++id, company_id, record_id, at',
    });
  }
}
