import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import {
  BarChart3, Bell, BookOpen, Boxes, Building2, ChevronDown, CircleDollarSign, Cloud, CloudOff, FileSpreadsheet, FileText, Home, Landmark, LogOut,
  Menu, Package, Plus, QrCode, RefreshCw, UserRound, Receipt, Settings, ShoppingCart, Truck, Users, Wallet, X,
} from 'lucide-react';
import type { Module } from '@fabricbooks/core';
import { BRANDING } from '../../../../branding.config';
import { useApp } from './session';
import { ROLE_LABELS } from '@fabricbooks/core';
import { cn } from '../components/ui';
import { useCompany } from './hooks';
import { DesktopExtras } from './DesktopExtras';

interface NavItem { to: string; label: string; icon: ReactNode; module: Module; children?: { to: string; label: string; module?: Module }[] }
const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: <Home size={18} />, module: 'dashboard' },
  {
    to: '/docs/sale_invoice', label: 'Sales', icon: <Receipt size={18} />, module: 'sales', children: [
      { to: '/docs/sale_invoice', label: 'Tax Invoices' }, { to: '/docs/estimate', label: 'Estimates / Quotations' }, { to: '/docs/proforma', label: 'Proforma Invoices' },
      { to: '/docs/sale_order', label: 'Sale Orders' }, { to: '/docs/delivery_challan', label: 'Delivery Orders' }, { to: '/docs/sale_return', label: 'Credit Notes' },
      { to: '/payments/in', label: 'Payment In', module: 'payments' },
    ],
  },
  {
    to: '/docs/purchase_bill', label: 'Purchases', icon: <ShoppingCart size={18} />, module: 'purchases', children: [
      { to: '/docs/purchase_bill', label: 'Purchase Bills' }, { to: '/docs/purchase_order', label: 'Purchase Orders' }, { to: '/docs/grn', label: 'Goods Received' },
      { to: '/docs/purchase_return', label: 'Debit Notes' }, { to: '/payments/out', label: 'Payment Out', module: 'payments' }, { to: '/imports', label: 'Import Costing' },
    ],
  },
  { to: '/docs/expense', label: 'Expenses', icon: <Wallet size={18} />, module: 'expenses' },
  { to: '/parties', label: 'Parties', icon: <Users size={18} />, module: 'masters' },
  { to: '/items', label: 'Items', icon: <Package size={18} />, module: 'masters' },
  { to: '/stock', label: 'Stock', icon: <Boxes size={18} />, module: 'stock' },
  { to: '/scan', label: 'Scan QR', icon: <QrCode size={18} />, module: 'stock' },
  {
    to: '/cash-bank', label: 'Cash & Bank', icon: <Landmark size={18} />, module: 'cash_bank', children: [
      { to: '/cash-bank', label: 'Balances & transfers' }, { to: '/cheques', label: 'Cheques', module: 'payments' }, { to: '/loans', label: 'Loans' },
    ],
  },
  { to: '/accounts', label: 'Accounts', icon: <BookOpen size={18} />, module: 'accounts' },
  { to: '/reports', label: 'Reports', icon: <BarChart3 size={18} />, module: 'reports' },
  { to: '/excel', label: 'Excel Books', icon: <FileSpreadsheet size={18} />, module: 'reports' },
  { to: '/reminders', label: 'Reminders', icon: <Bell size={18} />, module: 'dashboard' },
  { to: '/settings', label: 'Settings', icon: <Settings size={18} />, module: 'settings' },
];

function SyncBadge() {
  const { status, sync, mode, changed } = useApp();
  if (mode === 'local') return <span className="flex items-center gap-1 text-xs text-white/80" title="Data stays on this device"><CloudOff size={14} /> This device only</span>;
  const label = { synced: 'Synced', pending: `${status.pending} to upload`, offline: status.pending ? `Offline · ${status.pending} waiting` : 'Offline', syncing: 'Syncing…', error: 'Sync problem' }[status.state];
  return (
    <button type="button" onClick={() => sync?.sync().then(() => changed())} title={status.error ?? (status.lastSync ? `Last sync ${new Date(status.lastSync).toLocaleString()}` : '')}
      className={cn('flex items-center gap-1 rounded-full px-2 py-1 text-xs', status.state === 'error' ? 'bg-red-500/90' : status.state === 'offline' ? 'bg-amber-500/90' : 'bg-white/15')}>
      {status.state === 'syncing' ? <RefreshCw size={14} className="animate-spin" /> : status.state === 'offline' ? <CloudOff size={14} /> : <Cloud size={14} />} {label}
    </button>
  );
}

function NavList({ onPick }: { onPick?: () => void }) {
  const { can } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <nav className="flex flex-col gap-0.5 p-2">
      {NAV.filter((n) => can(n.module)).map((n) => (
        <div key={n.label}>
          {n.children ? (
            <button type="button" onClick={() => setOpen(open === n.label ? null : n.label)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
              {n.icon}<span className="flex-1 text-left">{n.label}</span><ChevronDown size={14} className={cn('transition', open === n.label && 'rotate-180')} />
            </button>
          ) : (
            <NavLink to={n.to} end={n.to === '/'} onClick={onPick} className={({ isActive }) => cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm', isActive ? 'bg-brand-50 font-semibold text-brand' : 'text-slate-700 hover:bg-slate-100')}>
              {n.icon}{n.label}
            </NavLink>
          )}
          {n.children && open === n.label && (
            <div className="ml-9 flex flex-col border-l pl-2">
              {n.children.filter((c) => can(c.module ?? n.module)).map((c) => (
                <NavLink key={c.to} to={c.to} onClick={onPick} className={({ isActive }) => cn('rounded px-2 py-1.5 text-sm', isActive ? 'font-semibold text-brand' : 'text-slate-600 hover:text-slate-900')}>{c.label}</NavLink>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}

export function Layout() {
  const { companies, openCompany, signOut, email, localUser, switchUser, role, can } = useApp();
  const company = useCompany().data;
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const nav = useNavigate();
  return (
    <div className="flex h-full flex-col">
      <header className="no-print flex h-14 shrink-0 items-center gap-3 bg-brand px-3 text-white">
        <button type="button" className="lg:hidden" onClick={() => setDrawer(true)} aria-label="Menu"><Menu /></button>
        <img src="./favicon.svg" alt="" className="h-8 w-8 rounded-lg" />
        <div className="relative min-w-0 flex-1">
          <button type="button" onClick={() => setMenu(!menu)} className="flex max-w-full items-center gap-1 truncate text-left font-semibold">
            <span className="truncate">{company?.name ?? BRANDING.appName}</span><ChevronDown size={16} />
          </button>
          {menu && (
            <div className="absolute left-0 top-8 z-40 w-72 rounded-xl bg-white p-2 text-slate-800 shadow-xl" onMouseLeave={() => setMenu(false)}>
              <div className="px-2 py-1 text-xs text-slate-500">{localUser ? `${localUser.name} · ` : ''}{email ?? 'This device only'} · {ROLE_LABELS[role]}</div>
              {companies.map((c) => (
                <button key={c.id} type="button" onClick={() => { setMenu(false); openCompany(c.id); nav('/'); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-100"><Building2 size={16} />{c.name}</button>
              ))}
              <button type="button" onClick={() => { setMenu(false); openCompany(null); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-brand hover:bg-slate-100"><Plus size={16} />Add / switch company</button>
              {localUser && <button type="button" onClick={() => { setMenu(false); switchUser(); nav('/'); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-slate-100"><UserRound size={16} />Switch user ({localUser.name})</button>}
              <button type="button" onClick={signOut} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-red-600 hover:bg-slate-100"><LogOut size={16} />Sign out</button>
            </div>
          )}
        </div>
        <button type="button" onClick={() => nav('/scan')} className="rounded-full p-1.5 hover:bg-white/15" aria-label="Scan QR code" title="Scan a QR code"><QrCode size={20} /></button>
        <SyncBadge />
      </header>
      <DesktopExtras />
      <div className="flex min-h-0 flex-1">
        <aside className="no-print hidden w-60 shrink-0 overflow-y-auto border-r bg-white lg:block"><NavList /></aside>
        {drawer && (
          <div className="fixed inset-0 z-50 bg-black/40 lg:hidden" onClick={() => setDrawer(false)}>
            <aside className="h-full w-72 overflow-y-auto bg-white" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between border-b p-3"><span className="font-semibold">{BRANDING.appName}</span><button type="button" onClick={() => setDrawer(false)} aria-label="Close"><X /></button></div>
              <NavList onPick={() => setDrawer(false)} />
            </aside>
          </div>
        )}
        <main className="min-w-0 flex-1 overflow-y-auto p-3 pb-24 sm:p-5 sm:pb-24 lg:pb-5"><Outlet /></main>
      </div>
      {/* phone bottom bar */}
      <nav className="no-print fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 border-t bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {[
          { to: '/', icon: <Home size={20} />, label: 'Home', m: 'dashboard' as Module },
          { to: '/docs/sale_invoice', icon: <FileText size={20} />, label: 'Sales', m: 'sales' as Module },
          { to: '/docs/sale_invoice/new', icon: <Plus size={22} />, label: 'New bill', m: 'sales' as Module, big: true },
          { to: '/payments/in', icon: <CircleDollarSign size={20} />, label: 'Payments', m: 'payments' as Module },
          { to: '/stock', icon: <Truck size={20} />, label: 'Stock', m: 'stock' as Module },
        ].filter((x) => can(x.m)).map((x) => (
          <NavLink key={x.to} to={x.to} end className={({ isActive }) => cn('flex flex-col items-center gap-0.5 py-2 text-[11px]', isActive ? 'text-brand' : 'text-slate-500')}>
            <span className={cn(x.big && 'rounded-full bg-brand p-2 text-white')}>{x.icon}</span>{x.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
