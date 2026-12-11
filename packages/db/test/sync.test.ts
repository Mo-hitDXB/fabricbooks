/** E2E-style: invoice created offline on the phone → sync → appears on the PC with a final number. */
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FabricDB, MemoryRemote, SyncEngine, createCompany, loadSettings, saveDocument, saveItem, defaultLocation, uuid, type AppContext } from '../src';

describe('offline sync between two devices', () => {
  it('phone invoice gets a temp number, syncs, and appears on the PC', async () => {
    const server = new MemoryRemote();
    let phoneOnline = false;
    const phoneDb = new FabricDB('phone-' + uuid());
    const companyId = uuid();
    const base = { db: phoneDb, userId: 'u1', role: 'owner' as const, deviceId: 'phone', deviceLabel: 'phone', isOnline: () => phoneOnline, companyId };
    await createCompany({ ...base, settings: await loadSettings(phoneDb, companyId) }, { name: 'Test Textiles' });
    const phone: AppContext = { ...base, settings: await loadSettings(phoneDb, companyId) };
    const shop = await defaultLocation(phone);
    const item = await saveItem(phone, { name: 'Chiffon', unit: 'yard', sale_price: '10', purchase_price: '5', vat_rate: '5', vat_category: 'standard' }, [{ location_id: shop, qty: '100', date: '2026-01-01' }]);

    // offline invoice
    const inv = await saveDocument(phone, { doc_type: 'sale_invoice', date: '2026-01-05', simplified: true, party_name: 'Walk-in', lines: [{ id: uuid(), item_id: item.id, description: 'Chiffon', qty: '3', unit: 'yard', rate: '10', discount_type: 'amt', discount_value: '0', vat_rate: '5', vat_category: 'standard' }] });
    expect(inv.number).toBeNull();
    expect(inv.temp_number).toBe('TMP-PHONE-0001');
    expect(await phoneDb.outbox.count()).toBeGreaterThan(0);

    const phoneSync = new SyncEngine(phoneDb, server, () => phoneOnline);
    await phoneSync.sync();
    expect(await phoneDb.outbox.count()).toBeGreaterThan(0); // offline: nothing pushed

    phoneOnline = true;
    await phoneSync.sync();
    expect(await phoneDb.outbox.count()).toBe(0);
    expect((await phoneDb.documents.get(inv.id))!.number).toBe('INV-2026-0001');

    // PC pulls
    const pcDb = new FabricDB('pc-' + uuid());
    const pcSync = new SyncEngine(pcDb, server, () => true);
    await pcSync.sync();
    const onPc = await pcDb.documents.get(inv.id);
    expect(onPc?.number).toBe('INV-2026-0001');
    expect(onPc?.grand_total).toBe('32.00');
    expect(await pcDb.journal_entries.where('source_id').equals(inv.id).count()).toBe(1);
    expect(await pcDb.stock_movements.where('source_id').equals(inv.id).count()).toBe(1);
  });

  it('posted documents are never overwritten by a later edit', async () => {
    const server = new MemoryRemote();
    const id = uuid();
    await server.upsert('documents', [{ id, company_id: 'c', doc_type: 'sale_invoice', date: '2026-01-01', status: 'posted', lines: [{ a: 1 }] }]);
    await expect(server.upsert('documents', [{ id, company_id: 'c', doc_type: 'sale_invoice', date: '2026-01-01', status: 'posted', lines: [{ a: 2 }] }])).rejects.toThrow(/cannot be edited/);
  });
});
