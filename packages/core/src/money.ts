import Decimal from 'decimal.js';

/**
 * All money and quantity maths in FabricBooks goes through decimal.js.
 * JS floating point is NEVER used for money. Values are stored as strings
 * ("1234.50") locally and as numeric(18,2) / numeric(18,3) in Postgres.
 */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;
export type MoneyInput = Decimal.Value | null | undefined;

export const D = (v: MoneyInput): Decimal => {
  if (v === null || v === undefined || v === '') return new Dec(0);
  if (v instanceof Decimal) return new Dec(v);
  return new Dec(v);
};

export const ZERO = new Dec(0);

/** Round to 2 decimals (fils), half-up — FTA accepts rounding per line or per invoice. */
export const r2 = (v: MoneyInput): Decimal => D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** Round quantities to 3 decimals. */
export const r3 = (v: MoneyInput): Decimal => D(v).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
/** Round unit costs to 4 decimals. */
export const r4 = (v: MoneyInput): Decimal => D(v).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);

export const sum = (vals: MoneyInput[]): Decimal => vals.reduce<Decimal>((a, b) => a.plus(D(b)), new Dec(0));

/** Serialise money for storage: always 2 decimals. */
export const m2s = (v: MoneyInput): string => r2(v).toFixed(2);
/** Serialise quantity for storage: up to 3 decimals. */
export const q2s = (v: MoneyInput): string => r3(v).toFixed(3);

export const isZero = (v: MoneyInput) => D(v).isZero();
export const max = (a: MoneyInput, b: MoneyInput) => Decimal.max(D(a), D(b));
export const min = (a: MoneyInput, b: MoneyInput) => Decimal.min(D(a), D(b));

/** "AED 1,234.50" – display only. */
export function formatAED(v: MoneyInput, opts: { symbol?: boolean; currency?: string } = {}): string {
  const s = formatNumber(v, 2);
  return opts.symbol === false ? s : `${opts.currency ?? 'AED'} ${s}`;
}

export function formatNumber(v: MoneyInput, dp = 2): string {
  const d = D(v).toDecimalPlaces(dp, Decimal.ROUND_HALF_UP);
  const neg = d.isNegative();
  const [int, frac] = d.abs().toFixed(dp).split('.');
  const withCommas = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${withCommas}${frac ? '.' + frac : ''}`;
}

/** Excel / numeric export: converts to a JS number ONLY at the output boundary (2 dp exact). */
export const toNumber2 = (v: MoneyInput): number => Number(r2(v).toFixed(2));

export { Decimal };
