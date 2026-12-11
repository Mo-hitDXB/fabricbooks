import { Link, useNavigate } from 'react-router';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Boxes, FileText, Plus, QrCode, Receipt, ShoppingCart, Users, Wallet } from 'lucide-react';
import { type Module, D, canSeeCosts, canSeePrices, canSeeSalesTotals, todayDubai } from '@fabricbooks/core';
import { cashAndBankBalances, dashboardData, runRecurringExpenses } from '@fabricbooks/db';
import { useEffect } from 'react';
import { useApp, useCtx } from '../app/session';
import { money, useQ } from '../app/hooks';
import { Button, Card, PageHeader, Stat } from '../components/ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function Dashboard() {
  const ctx = useCtx();
  const app = useApp();
  const nav = useNavigate();
  const today = todayDubai();
  const totals = canSeeSalesTotals(ctx.role, ctx.settings.staffAccess);
  const d = useQ(['dash', today], (c) => dashboardData(c, today), totals).data;
  const cb = useQ(['cashbank'], (c) => cashAndBankBalances(c), app.can('cash_bank')).data;
  const costs = canSeeCosts(ctx.role, ctx.settings.staffAccess);

  // create due recurring expenses (rent, salaries) once per day on the owner/accountant device
  useEffect(() => {
    if (!app.can('expenses', 'create')) return;
    const key = `fb.recurring.${ctx.companyId}`;
    if (localStorage.getItem(key) === today) return;
    localStorage.setItem(key, today);
    runRecurringExpenses(ctx, today).then((r) => r.length && app.changed('documents')).catch(() => {});
  }, [ctx, today, app]);

  const quick = (
    <>
      {app.can('sales', 'create') && <Button onClick={() => nav('/docs/sale_invoice/new')}><Plus size={16} />Sale invoice</Button>}
      {app.can('payments', 'create') && <Button variant="secondary" onClick={() => nav('/payments/in/new')}><Wallet size={16} />Payment in</Button>}
      {app.can('purchases', 'create') && <Button variant="outline" onClick={() => nav('/docs/purchase_bill/new')}><ShoppingCart size={16} />Purchase</Button>}
      {app.can('expenses', 'create') && <Button variant="outline" onClick={() => nav('/docs/expense/new')}><Receipt size={16} />Expense</Button>}
    </>
  );
  if (!canSeePrices(ctx.role)) {
    return (
      <div>
        <PageHeader title="Warehouse" actions={<>{app.can('sales', 'create') && <Button onClick={() => nav('/docs/delivery_challan/new')}><Plus size={16} />Delivery order</Button>}<Button variant="secondary" onClick={() => nav('/docs/grn/new')}><Plus size={16} />Goods received</Button></>} />
        <div className="grid gap-3 sm:grid-cols-3">
          <Link to="/stock" className="rounded-xl border bg-white p-6 font-semibold text-brand">Stock position →</Link>
          <Link to="/docs/delivery_challan" className="rounded-xl border bg-white p-6 font-semibold text-brand">Delivery orders →</Link>
          <Link to="/docs/grn" className="rounded-xl border bg-white p-6 font-semibold text-brand">Goods received →</Link>
        </div>
      </div>
    );
  }
  if (!totals) {
    return (
      <div>
        <PageHeader title={`Hello${app.localUser ? ', ' + app.localUser.name : ''}`} subtitle="Staff" actions={quick} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[['/scan', 'Scan a QR code', 'See how much stock is left', QrCode], ['/stock', 'Stock', 'Shop and warehouse', Boxes], ['/docs/sale_invoice', 'Sale invoices', 'Your bills', FileText], ['/parties', 'Customers', 'Balances and statements', Users]].map(([to, t, s, Icon]) => {
            const I = Icon as typeof QrCode;
            return <Link key={to as string} to={to as string} className="rounded-xl border bg-white p-5 hover:border-brand"><I className="mb-2 text-brand" size={22} /><div className="font-semibold">{t as string}</div><div className="text-sm text-slate-500">{s as string}</div></Link>;
          })}
        </div>
        <p className="mt-6 text-sm text-slate-500">Sales totals, profit and bank balances are only shown to an Admin.</p>
      </div>
    );
  }
  if (!d) return <p className="text-slate-500">Loading…</p>;
  const growth = d.growth === null ? '—' : `${D(d.growth).isNegative() ? '' : '+'}${d.growth}%`;
  return (
    <div>
      <PageHeader title="Dashboard" subtitle={`Today ${today.split('-').reverse().join('/')}`} actions={quick} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sales this month" value={`AED ${money(d.thisMonth)}`} sub={`vs last month ${growth}`} />
        <Stat label="Today's sales" value={`AED ${money(d.todaySales)}`} sub={`Cash in today ${money(d.todayCash)}`} />
        <Stat label="To receive" value={`AED ${money(d.receivable)}`} sub={<Link to="/reports/receivable_ageing" className="text-brand">{d.overdue} overdue bills</Link>} tone={d.overdue ? 'red' : undefined} />
        <Stat label="To pay" value={`AED ${money(d.payable)}`} />
        {costs && <Stat label="Purchases this month" value={`AED ${money(d.purchasesMonth)}`} />}
        {costs && <Stat label="Expenses this month" value={`AED ${money(d.expensesMonth)}`} />}
        {cb && <Stat label="Cash in hand" value={`AED ${money(cb.cash)}`} />}
        {cb && <Stat label="Bank balance" value={`AED ${money(cb.banks.reduce((a, b) => a.plus(D(b.balance)), D(0)))}`} sub={`${cb.banks.length} account(s)`} />}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Sales vs purchases – last 12 months" className="lg:col-span-2">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={d.series.map((s) => ({ month: MONTHS[+s.month.slice(5) - 1], Sales: +s.sales, Purchases: +s.purchases }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" fontSize={12} />
                <YAxis fontSize={12} width={60} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                <Tooltip formatter={(v) => `AED ${money(String(v))}`} />
                <Legend />
                <Bar dataKey="Sales" fill="#0F5E5E" radius={[4, 4, 0, 0]} />
                {costs && <Bar dataKey="Purchases" fill="#D9A441" radius={[4, 4, 0, 0]} />}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Low stock" actions={<Link to="/reports/low_stock" className="text-sm text-brand">All</Link>}>
          {d.lowStock.length ? (
            <ul className="space-y-1 text-sm">{d.lowStock.slice(0, 8).map((l) => <li key={l.id} className="flex justify-between"><span className="truncate">{l.name}</span><span className="num text-red-600">{money(l.qty)} {l.unit}</span></li>)}</ul>
          ) : <p className="text-sm text-slate-500">All items above their low-stock level.</p>}
        </Card>
        <Card title="Top customers this month">
          <TopList rows={d.topCustomers} />
        </Card>
        <Card title="Top items this month">
          <TopList rows={d.topItems} />
        </Card>
        <Card title="Shortcuts">
          <div className="grid grid-cols-2 gap-2 text-sm">
            {([['Scan QR', '/scan'], ['Proforma', '/docs/proforma/new'], ['Delivery order', '/docs/delivery_challan/new'], ['Estimate', '/docs/estimate/new'], ['Payment out', '/payments/out/new', 'payments'], ['Stock transfer', '/stock'], ['VAT return', '/reports/vat201', 'tax'], ['Excel books', '/excel', 'reports'], ['Reminders', '/reminders']] as [string, string, Module?][]).filter(([, to, m]) => (!m || app.can(m)) && (to !== '/payments/out/new' || app.can('purchases'))).map(([l, to]) => (
              <Link key={to} to={to} className="flex items-center gap-1 rounded-lg border p-2 hover:border-brand hover:text-brand"><FileText size={14} />{l}</Link>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

const TopList = ({ rows }: { rows: { name: string; amount: string }[] }) =>
  rows.length ? <ol className="space-y-1 text-sm">{rows.map((r, i) => <li key={r.name} className="flex justify-between gap-2"><span className="truncate">{i + 1}. {r.name}</span><span className="num">{money(r.amount)}</span></li>)}</ol> : <p className="text-sm text-slate-500">No sales yet this month.</p>;
