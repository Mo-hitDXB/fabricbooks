/**
 * App state: who is signed in, which company is open, the local database, the sync engine
 * and the automatic Excel export. Everything else reads `useApp()`.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { can, type CompanySettings, type Company, type Module, type Permission, type RoleName } from '@fabricbooks/core';
import { FabricDB, SyncEngine, loadSettings, supabaseRemote, type AppContext, type SyncStatus, type SyncTable } from '@fabricbooks/db';
import { supabase } from '../lib/supabase';
import { deviceIdentity } from '../lib/platform';
import { autoExportBooks } from '../lib/excelAuto';
import { currentLocalUser, listLocalUsers, setCurrentLocalUser, type LocalUser } from '../lib/localUsers';

export type Mode = 'cloud' | 'local';
interface AppState {
  mode: Mode | null;
  session: Session | null;
  userId: string | null;
  email: string | null;
  db: FabricDB | null;
  sync: SyncEngine | null;
  status: SyncStatus;
  companies: Company[];
  ctx: AppContext | null;
  role: RoleName;
  locked: boolean;
  /** device-only mode: the Admin/Staff profile using the app now */
  localUser: LocalUser | null;
  /** device-only mode with profiles, nobody signed in yet */
  needsLocalLogin: boolean;
  localLogin: (u: LocalUser) => void;
  /** back to the profile picker (device-only) */
  switchUser: () => void;
  ready: boolean;
  setLocked: (v: boolean) => void;
  startLocal: () => void;
  openCompany: (id: string | null) => Promise<void>;
  reloadCompanies: () => Promise<Company[]>;
  reloadSettings: () => Promise<void>;
  signOut: () => Promise<void>;
  can: (m: Module, p?: Permission) => boolean;
  changed: (table?: SyncTable) => void;
}

const Ctx = createContext<AppState | null>(null);
export const useApp = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
};
/** The open company context (pages under the company layout only). */
export const useCtx = () => {
  const { ctx } = useApp();
  if (!ctx) throw new Error('No company open');
  return ctx;
};

const online = () => navigator.onLine;

export function AppProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode | null>(() => (localStorage.getItem('fb.mode') as Mode | null) ?? null);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [ctx, setCtx] = useState<AppContext | null>(null);
  const [status, setStatus] = useState<SyncStatus>({ state: 'offline', pending: 0, lastSync: null, error: null });
  const [locked, setLocked] = useState(false);
  const [ready, setReady] = useState(false);
  const [localUser, setLocalUser] = useState<LocalUser | null>(currentLocalUser);
  const device = useMemo(deviceIdentity, []);
  const syncTimer = useRef<number | undefined>(undefined);

  // ---- auth ----
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => { if (session && mode !== 'cloud') { localStorage.setItem('fb.mode', 'cloud'); setMode('cloud'); } }, [session, mode]);

  const userId = mode === 'cloud' ? session?.user.id ?? null : mode === 'local' ? 'local' : null;
  const email = mode === 'cloud' ? session?.user.email ?? null : null;

  // one local database per signed-in user, so two people on one PC never mix data
  const db = useMemo(() => (userId ? new FabricDB(`fabricbooks-${userId}`) : null), [userId]);
  const sync = useMemo(() => (db ? new SyncEngine(db, mode === 'cloud' && supabase ? supabaseRemote(supabase as never) : null, online) : null), [db, mode]);

  const reloadCompanies = useCallback(async () => {
    if (!db) return [];
    const list = (await db.companies.toArray()).filter((c) => !c.deleted_at).sort((a, b) => a.name.localeCompare(b.name));
    setCompanies(list);
    return list;
  }, [db]);

  const changed = useCallback((table?: SyncTable) => {
    qc.invalidateQueries();
    sync?.refresh();
    window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => sync?.sync().then(() => qc.invalidateQueries()), 1500);
    void table;
  }, [qc, sync]);

  const role: RoleName = useMemo(() => (ctx?.role ?? 'owner'), [ctx]);

  const buildCtx = useCallback(async (companyId: string): Promise<AppContext> => {
    const settings = await loadSettings(db!, companyId);
    const me = (await db!.company_users.where('company_id').equals(companyId).toArray()).find((u) => !u.deleted_at && (u.user_id === userId || mode === 'local'));
    const c: AppContext = {
      db: db!, companyId, userId: mode === 'cloud' ? userId : null, role: mode === 'local' ? (localUser?.role ?? 'owner') : (me?.role ?? 'staff'),
      deviceId: device.id, deviceLabel: device.label, settings, isOnline: () => online() && mode === 'cloud', localNumbers: mode === 'local',
    };
    c.onChange = (evt) => {
      changed(evt.table);
      void autoExportBooks(c, evt).catch((e) => console.warn('Excel auto-export failed', e));
    };
    return c;
  }, [db, userId, mode, device, changed, localUser]);

  const openCompany = useCallback(async (id: string | null) => {
    if (!id) { localStorage.removeItem('fb.company'); setCtx(null); return; }
    localStorage.setItem('fb.company', id);
    setCtx(await buildCtx(id));
    qc.invalidateQueries();
  }, [buildCtx, qc]);

  const reloadSettings = useCallback(async () => {
    if (!ctx) return;
    setCtx(await buildCtx(ctx.companyId));
    qc.invalidateQueries();
  }, [ctx, buildCtx, qc]);

  // ---- boot: first sync, restore last company ----
  useEffect(() => {
    let off = () => {};
    if (!db || !sync) { setReady(authReady); return; }
    setReady(false);
    (async () => {
      off = sync.onStatus(setStatus) as unknown as () => void;
      if (mode === 'cloud') await sync.sync().catch(() => {});
      const list = await reloadCompanies();
      const last = localStorage.getItem('fb.company');
      const pick = list.find((c) => c.id === last) ?? (list.length === 1 ? list[0] : undefined);
      if (pick) setCtx(await buildCtx(pick.id));
      setReady(true);
    })();
    const onOnline = () => sync.sync().then(() => { qc.invalidateQueries(); reloadCompanies(); });
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', () => sync.refresh());
    const iv = window.setInterval(onOnline, 60_000);
    return () => { off(); window.removeEventListener('online', onOnline); window.clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, sync, authReady]);

  // keep role/settings fresh after a sync pulled changes from another device
  useEffect(() => {
    if (status.state === 'synced' && ctx) {
      loadSettings(ctx.db, ctx.companyId).then((s) => {
        if (JSON.stringify(s) !== JSON.stringify(ctx.settings)) setCtx((c) => (c ? { ...c, settings: s as CompanySettings } : c));
      });
      reloadCompanies();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.lastSync]);

  // a different device profile signed in: rebuild the company context with its role
  useEffect(() => {
    if (ctx) buildCtx(ctx.companyId).then(setCtx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localUser?.id]);

  // ---- app lock after inactivity ----
  useEffect(() => {
    if (!ctx?.settings.security.appLock || !localStorage.getItem('fb.pinHash')) return;
    let t = window.setTimeout(() => setLocked(true), ctx.settings.security.lockAfterMinutes * 60_000);
    const reset = () => { window.clearTimeout(t); t = window.setTimeout(() => setLocked(true), ctx.settings.security.lockAfterMinutes * 60_000); };
    const onHide = () => document.visibilityState === 'hidden' && (sessionStorage.setItem('fb.hiddenAt', String(Date.now())));
    const onShow = () => {
      const h = +(sessionStorage.getItem('fb.hiddenAt') ?? 0);
      if (document.visibilityState === 'visible' && h && Date.now() - h > ctx.settings.security.lockAfterMinutes * 60_000) setLocked(true);
    };
    ['pointerdown', 'keydown'].forEach((e) => window.addEventListener(e, reset));
    document.addEventListener('visibilitychange', onHide);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      window.clearTimeout(t);
      ['pointerdown', 'keydown'].forEach((e) => window.removeEventListener(e, reset));
      document.removeEventListener('visibilitychange', onHide);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [ctx?.settings.security.appLock, ctx?.settings.security.lockAfterMinutes]);
  useEffect(() => { if (localStorage.getItem('fb.pinHash') && ctx?.settings.security.appLock) setLocked(true); /* lock on start */ }, [ctx?.companyId]); // eslint-disable-line react-hooks/exhaustive-deps

  const value: AppState = {
    mode, session, userId, email, db, sync, status, companies, ctx, role, locked, ready: ready && authReady,
    localUser,
    needsLocalLogin: mode === 'local' && !localUser && listLocalUsers().length > 0,
    localLogin: (u) => { setCurrentLocalUser(u.id); setLocalUser(u); },
    switchUser: () => { setCurrentLocalUser(null); setLocalUser(null); qc.clear(); },
    setLocked,
    startLocal: () => { localStorage.setItem('fb.mode', 'local'); setMode('local'); },
    openCompany, reloadCompanies, reloadSettings,
    signOut: async () => {
      if (sync && status.pending > 0 && !confirm(`${status.pending} change(s) have not been uploaded yet. Sign out anyway? They stay on this device and upload when you sign in again.`)) return;
      await supabase?.auth.signOut();
      localStorage.removeItem('fb.mode');
      localStorage.removeItem('fb.company');
      localStorage.removeItem('fb.loginAs');
      setCurrentLocalUser(null);
      setLocalUser(null);
      setCtx(null);
      setMode(null);
      setSession(null);
    },
    can: (m, p = 'view') => can(role, m, p, ctx?.settings.staffAccess),
    changed,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
