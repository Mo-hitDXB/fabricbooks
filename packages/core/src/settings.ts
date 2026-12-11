import { DEFAULT_CT_BANDS, type CtBand } from './tax';
import type { DocType, PaymentMode } from './types';

export interface StaffAccess {
  /** purchase prices, cost, profit and margins */
  profit: boolean;
  /** sales totals on the dashboard and the reports menu */
  salesReports: boolean;
  /** bank accounts, cash and bank balances, cheques, loans */
  bank: boolean;
  purchases: boolean;
  expenses: boolean;
  /** cancel / edit posted bills */
  cancel: boolean;
}

/** All company settings. Stored as one JSON row per company in the `settings` table. */
export interface CompanySettings {
  general: { dateFormat: 'DD/MM/YYYY'; timezone: string; language: 'en' | 'ar'; fyStartMonth: number };
  transaction: {
    prefixes: Partial<Record<DocType | 'payment_in' | 'payment_out', string>>;
    discountLevel: 'line' | 'bill' | 'both';
    taxInclusiveDefault: boolean;
    roundOff: { enabled: boolean; mode: 'nearest' | 'up' | 'down'; to: string };
    defaultPaymentMode: PaymentMode;
    onlineOnlyNumbering: boolean;
    defaultCreditDays: number;
    allowNegativeStock: boolean;
  };
  print: {
    template: 'classic' | 'modern' | 'compact';
    paper: 'A4' | 'A5' | '80mm';
    accentColor: string;
    showLogo: boolean; showSignature: boolean; showBankDetails: boolean; showTerms: boolean;
    showItemImage: boolean; showDesignColour: boolean; showHsn: boolean;
    footerNote: string;
  };
  taxes: {
    vatRegistered: boolean;
    standardVatRate: string;
    rates: { name: string; rate: string; category: 'standard' | 'zero' | 'exempt' }[];
    ctBands: CtBand[];
    ctSmallBusinessRelief: boolean;
    ctSbrThreshold: string;
  };
  messages: { invoiceWhatsApp: string; reminderWhatsApp: string; paymentReceiptWhatsApp: string };
  reminders: { overdueDays: number; pdcDaysBefore: number; lowStock: boolean; recurringExpenses: boolean };
  item: { stockMethod: 'WAC' | 'FIFO'; units: string[]; additionalFields: { key: string; label: string }[]; defaultUnit: string; qrLinkBase: string };
  /** What the Staff role may see / do on top of its basics (sales bills, payments in, stock, items & parties). */
  staffAccess: StaffAccess;
  party: { additionalFields: { key: string; label: string }[]; groups: string[] };
  currency: { base: 'AED'; enabled: string[] };
  excel: { autoExport: boolean; folder: string; themeColor: string; uploadToCloud: boolean };
  backup: { auto: boolean; frequency: 'daily' | 'weekly' | 'monthly'; keep: number };
  security: { appLock: boolean; biometric: boolean; lockAfterMinutes: number };
}

export const DEFAULT_SETTINGS: CompanySettings = {
  general: { dateFormat: 'DD/MM/YYYY', timezone: 'Asia/Dubai', language: 'en', fyStartMonth: 1 },
  transaction: {
    prefixes: {},
    discountLevel: 'both',
    taxInclusiveDefault: false,
    roundOff: { enabled: true, mode: 'nearest', to: '1' },
    defaultPaymentMode: 'cash',
    onlineOnlyNumbering: false,
    defaultCreditDays: 30,
    allowNegativeStock: false,
  },
  print: {
    template: 'classic', paper: 'A4', accentColor: '#0F5E5E', showLogo: true, showSignature: true, showBankDetails: true, showTerms: true,
    showItemImage: false, showDesignColour: true, showHsn: false, footerNote: 'Thank you for your business!',
  },
  taxes: {
    vatRegistered: true,
    standardVatRate: '5',
    rates: [
      { name: 'VAT 5%', rate: '5', category: 'standard' },
      { name: 'Zero rated', rate: '0', category: 'zero' },
      { name: 'Exempt', rate: '0', category: 'exempt' },
    ],
    ctBands: DEFAULT_CT_BANDS,
    ctSmallBusinessRelief: false,
    ctSbrThreshold: '3000000',
  },
  messages: {
    invoiceWhatsApp: 'Dear {party}, thank you for your purchase. Invoice {number} dated {date} for {amount}. Balance due: {balance}. – {company}',
    reminderWhatsApp: 'Dear {party}, a friendly reminder that {amount} is outstanding on your account as of {date}. Please find the statement attached. – {company}',
    paymentReceiptWhatsApp: 'Dear {party}, we have received {amount} on {date}. Thank you! – {company}',
  },
  reminders: { overdueDays: 0, pdcDaysBefore: 3, lowStock: true, recurringExpenses: true },
  item: { stockMethod: 'WAC', units: ['yard', 'meter', 'piece', 'roll', 'than', 'kg'], additionalFields: [], defaultUnit: 'yard', qrLinkBase: '' },
  staffAccess: { profit: false, salesReports: false, bank: false, purchases: false, expenses: false, cancel: false },
  party: { additionalFields: [], groups: ['Boutiques', 'Traders', 'Walk-in', 'Suppliers'] },
  currency: { base: 'AED', enabled: ['AED', 'USD', 'INR', 'CNY'] },
  excel: { autoExport: true, folder: '', themeColor: '0F5E5E', uploadToCloud: true },
  backup: { auto: true, frequency: 'weekly', keep: 8 },
  security: { appLock: false, biometric: true, lockAfterMinutes: 5 },
};

export function mergeSettings(partial?: Partial<CompanySettings> | null): CompanySettings {
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(partial ?? {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = { ...(out[k] as object), ...v };
    else if (v !== undefined) out[k] = v;
  }
  return out as unknown as CompanySettings;
}

/** Fill a message template like "Dear {party}". */
export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
}

export function formatDateDMY(iso?: string | null): string {
  if (!iso) return '';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** Today's date in Asia/Dubai as YYYY-MM-DD. */
export function todayDubai(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
