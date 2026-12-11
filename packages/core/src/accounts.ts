import type { AccountType } from './types';

/** System account codes used by automatic posting. Never renumber these. */
export const AC = {
  CASH: '1100',
  BANK_PARENT: '1120',
  CHEQUES_IN_HAND: '1130',
  DEBTORS: '1200',
  INVENTORY: '1300',
  VAT_INPUT: '1400',
  PREPAID: '1500',
  FIXED_ASSETS: '1600',
  CREDITORS: '2100',
  PDC_PAYABLE: '2120',
  ACCRUED: '2150',
  GRNI: '2160',
  VAT_OUTPUT: '2200',
  VAT_PAYABLE: '2210',
  LOANS: '2300',
  CT_PAYABLE: '2400',
  CAPITAL: '3100',
  DRAWINGS: '3200',
  RETAINED: '3300',
  OPENING_EQUITY: '3900',
  SALES: '4100',
  SALES_RETURNS: '4110',
  OTHER_INCOME: '4200',
  FX_GAIN_LOSS: '4400',
  COGS: '5100',
  STOCK_LOSS: '5200',
  SALARY: '6100',
  RENT: '6200',
  ELECTRICITY: '6300',
  TRANSPORT: '6400',
  TELEPHONE: '6500',
  BANK_CHARGES: '6600',
  INTEREST: '6700',
  GENERAL: '6800',
  REPAIRS: '6850',
  ROUND_OFF: '6900',
  LICENSE_FEES: '6950',
  CORPORATE_TAX: '6980',
  MISC: '6990',
} as const;

export interface DefaultAccount { code: string; name: string; type: AccountType; parent_code?: string; is_system?: boolean }

/** Default chart of accounts for a small UAE trading company. */
export const DEFAULT_CHART: DefaultAccount[] = [
  { code: '1000', name: 'Assets', type: 'asset' },
  { code: AC.CASH, name: 'Cash in Hand', type: 'asset', parent_code: '1000', is_system: true },
  { code: AC.BANK_PARENT, name: 'Bank Accounts', type: 'asset', parent_code: '1000', is_system: true },
  { code: AC.CHEQUES_IN_HAND, name: 'Cheques in Hand (PDC Receivable)', type: 'asset', parent_code: '1000', is_system: true },
  { code: AC.DEBTORS, name: 'Trade Debtors (Receivables)', type: 'asset', parent_code: '1000', is_system: true },
  { code: AC.INVENTORY, name: 'Inventory (Stock in Trade)', type: 'asset', parent_code: '1000', is_system: true },
  { code: AC.VAT_INPUT, name: 'VAT Input (Recoverable)', type: 'asset', parent_code: '1000', is_system: true },
  { code: AC.PREPAID, name: 'Prepayments & Deposits', type: 'asset', parent_code: '1000' },
  { code: AC.FIXED_ASSETS, name: 'Furniture & Equipment', type: 'asset', parent_code: '1000' },

  { code: '2000', name: 'Liabilities', type: 'liability' },
  { code: AC.CREDITORS, name: 'Trade Creditors (Payables)', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.PDC_PAYABLE, name: 'Post-dated Cheques Issued', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.ACCRUED, name: 'Accrued Expenses', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.GRNI, name: 'Goods Received Not Invoiced', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.VAT_OUTPUT, name: 'VAT Output', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.VAT_PAYABLE, name: 'VAT Payable (FTA)', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.LOANS, name: 'Loans', type: 'liability', parent_code: '2000', is_system: true },
  { code: AC.CT_PAYABLE, name: 'Corporate Tax Payable', type: 'liability', parent_code: '2000', is_system: true },

  { code: '3000', name: 'Equity', type: 'equity' },
  { code: AC.CAPITAL, name: "Owner's Capital", type: 'equity', parent_code: '3000', is_system: true },
  { code: AC.DRAWINGS, name: 'Drawings', type: 'equity', parent_code: '3000', is_system: true },
  { code: AC.RETAINED, name: 'Retained Earnings', type: 'equity', parent_code: '3000', is_system: true },
  { code: AC.OPENING_EQUITY, name: 'Opening Balance Equity', type: 'equity', parent_code: '3000', is_system: true },

  { code: '4000', name: 'Income', type: 'income' },
  { code: AC.SALES, name: 'Sales', type: 'income', parent_code: '4000', is_system: true },
  { code: AC.SALES_RETURNS, name: 'Sales Returns', type: 'income', parent_code: '4000', is_system: true },
  { code: AC.OTHER_INCOME, name: 'Other Income (Delivery / Packing / Cutting)', type: 'income', parent_code: '4000', is_system: true },
  { code: AC.FX_GAIN_LOSS, name: 'Exchange Gain / Loss', type: 'income', parent_code: '4000', is_system: true },

  { code: '5000', name: 'Cost of Sales', type: 'cogs' },
  { code: AC.COGS, name: 'Cost of Goods Sold', type: 'cogs', parent_code: '5000', is_system: true },
  { code: AC.STOCK_LOSS, name: 'Stock Adjustments & Write-offs', type: 'cogs', parent_code: '5000', is_system: true },

  { code: '6000', name: 'Expenses', type: 'expense' },
  { code: AC.SALARY, name: 'Salaries & Wages', type: 'expense', parent_code: '6000' },
  { code: AC.RENT, name: 'Rent', type: 'expense', parent_code: '6000' },
  { code: AC.ELECTRICITY, name: 'Electricity & Water', type: 'expense', parent_code: '6000' },
  { code: AC.TRANSPORT, name: 'Transport & Delivery', type: 'expense', parent_code: '6000' },
  { code: AC.TELEPHONE, name: 'Telephone & Internet', type: 'expense', parent_code: '6000' },
  { code: AC.BANK_CHARGES, name: 'Bank Charges', type: 'expense', parent_code: '6000', is_system: true },
  { code: AC.INTEREST, name: 'Interest Expense', type: 'expense', parent_code: '6000', is_system: true },
  { code: AC.GENERAL, name: 'Office & General', type: 'expense', parent_code: '6000' },
  { code: AC.REPAIRS, name: 'Repairs & Maintenance', type: 'expense', parent_code: '6000' },
  { code: AC.ROUND_OFF, name: 'Round Off', type: 'expense', parent_code: '6000', is_system: true },
  { code: AC.LICENSE_FEES, name: 'Trade Licence & Government Fees', type: 'expense', parent_code: '6000' },
  { code: AC.CORPORATE_TAX, name: 'Corporate Tax', type: 'expense', parent_code: '6000', is_system: true },
  { code: AC.MISC, name: 'Miscellaneous Expenses', type: 'expense', parent_code: '6000' },
];

/** Default expense categories → expense accounts. */
export const DEFAULT_EXPENSE_CATEGORIES: { name: string; account_code: string; deductible_pct?: number }[] = [
  { name: 'Salary', account_code: AC.SALARY },
  { name: 'Rent', account_code: AC.RENT },
  { name: 'Electricity & Water', account_code: AC.ELECTRICITY },
  { name: 'Transport', account_code: AC.TRANSPORT },
  { name: 'Telephone & Internet', account_code: AC.TELEPHONE },
  { name: 'Bank Charges', account_code: AC.BANK_CHARGES },
  { name: 'Office & General', account_code: AC.GENERAL },
  { name: 'Repairs', account_code: AC.REPAIRS },
  { name: 'Licence & Govt Fees', account_code: AC.LICENSE_FEES },
  { name: 'Entertainment', account_code: AC.MISC, deductible_pct: 50 },
  { name: 'Miscellaneous', account_code: AC.MISC },
];

/** Normal balance side: assets/expenses/cogs are debit-normal. */
export const isDebitNormal = (t: AccountType) => t === 'asset' || t === 'expense' || t === 'cogs';
