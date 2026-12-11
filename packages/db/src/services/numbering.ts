import { defaultSeries, formatDocNumber, tempNumber, type DocType } from '@fabricbooks/core';
import type { AppContext } from '../context';

/**
 * Number for a new document / payment.
 * - online-only numbering: ask the server now (fails offline).
 * - otherwise: try the server when online; fall back to a temporary number (TMP-PHONE-0007)
 *   which the server replaces with the final number when the record syncs.
 */
export async function assignNumber(ctx: AppContext, series: string, date: string): Promise<{ number: string | null; temp_number: string | null }> {
  if (ctx.localNumbers) {
    const year = Number(date.slice(0, 4));
    const key = `series:${ctx.companyId}:${series}:${year}`;
    const next = (((await ctx.db.meta.get(key))?.value as number) ?? 0) + 1;
    await ctx.db.meta.put({ key, value: next });
    const prefix = ctx.settings.transaction.prefixes?.[series as DocType] ?? defaultSeries(series as DocType, year).prefix;
    return { number: formatDocNumber({ prefix, year, padding: 4 }, next), temp_number: null };
  }
  const onlineOnly = ctx.settings.transaction.onlineOnlyNumbering;
  if (ctx.fetchNumber && ctx.isOnline()) {
    try {
      return { number: await ctx.fetchNumber(series, date), temp_number: null };
    } catch (e) {
      if (onlineOnly) throw new Error(`Could not get a number from the server: ${(e as Error).message}`);
    }
  } else if (onlineOnly && !ctx.isOnline()) {
    // online without fetchNumber: the record syncs straight away and the server stamps the final number
    throw new Error('Online-only numbering is on: connect to the internet to save this document.');
  }
  const key = `tmpcounter:${ctx.companyId}:${ctx.deviceLabel}`;
  const cur = ((await ctx.db.meta.get(key))?.value as number) ?? 0;
  await ctx.db.meta.put({ key, value: cur + 1 });
  return { number: null, temp_number: tempNumber(ctx.deviceLabel, cur + 1) };
}

export const displayNumber = (r: { number?: string | null; temp_number?: string | null; id: string }) => r.number ?? r.temp_number ?? r.id.slice(0, 8);
