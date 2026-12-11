import { describe, expect, it } from 'vitest';
import { convertDocument, defaultLocation, saveDocument, stockTable } from '../src';
import { demoCtx } from './helpers';

describe('estimate → invoice', () => {
  it('the invoice takes the goods out of the shop', async () => {
    const ctx = await demoCtx();
    const hub = (await ctx.db.parties.toArray()).find((p) => p.name === 'Fashion Hub Sharjah')!;
    const item = (await ctx.db.items.toArray()).find((i) => i.name === 'Rangoli Print' && i.colour === 'Brown')!;
    const shop = await defaultLocation(ctx, 'shop');
    const shopQty = async () => (await stockTable(ctx)).find((r) => r.item.id === item.id)!.shop.toString();
    const before = await shopQty();
    const est = await saveDocument(ctx, { doc_type: 'estimate', date: '2026-05-01', party_id: hub.id, location_id: shop.id, lines: [{ id: 'l1', item_id: item.id, description: 'Rangoli', qty: '10', unit: 'yard', rate: '9', discount_type: 'pct', discount_value: '0', vat_rate: '5', vat_category: 'standard' }] });
    const draft = await convertDocument(ctx, [est.id], 'sale_invoice');
    const inv = await saveDocument(ctx, { ...draft, date: '2026-05-02' });
    expect(inv.status).toBe('posted');
    expect(Number(before) - Number(await shopQty())).toBe(10);
  });
});
