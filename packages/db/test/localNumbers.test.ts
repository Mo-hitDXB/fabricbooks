import { describe, expect, it } from 'vitest';
import { FabricDB, assignNumber, seedDemo, uuid } from '../src';

describe('device-only mode numbering', () => {
  it('gives final sequential numbers, never TMP-', async () => {
    const ctx = await seedDemo({ db: new FabricDB(uuid()), userId: null, role: 'owner', deviceId: 'web', deviceLabel: 'WEB1', isOnline: () => false, localNumbers: true }, 2026);
    const docs = await ctx.db.documents.where('company_id').equals(ctx.companyId).toArray();
    expect(docs.filter((d) => d.temp_number)).toHaveLength(0);
    const inv = docs.filter((d) => d.doc_type === 'sale_invoice' && d.number).map((d) => d.number!).sort();
    expect(inv[0]).toBe('INV-2026-0001');
    expect(new Set(inv).size).toBe(inv.length);
    const next = await assignNumber(ctx, 'sale_invoice', '2026-12-11');
    expect(next).toEqual({ number: `INV-2026-${String(inv.length + 1).padStart(4, '0')}`, temp_number: null });
  });
});
