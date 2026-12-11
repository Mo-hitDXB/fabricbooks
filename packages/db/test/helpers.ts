import 'fake-indexeddb/auto';
import { FabricDB, type AppContext, seedDemo, uuid } from '../src';

export async function demoCtx(name = uuid(), device = 'pc'): Promise<AppContext> {
  const db = new FabricDB(name);
  return seedDemo({ db, userId: 'u1', role: 'owner', deviceId: device, deviceLabel: device, isOnline: () => false });
}

export function deviceCtx(base: AppContext, name: string, device: string): AppContext {
  return { ...base, db: new FabricDB(name), deviceId: device, deviceLabel: device };
}
