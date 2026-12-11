import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import './index.css';
import { AppProvider, useApp } from './app/session';
import { Layout } from './app/Layout';
import { ToastProvider } from './components/ui';
import { Login, RoleMismatch } from './pages/Login';
import { Scan } from './pages/Scan';
import { CompanyPicker } from './pages/CompanyPicker';
import { LockScreen } from './pages/LockScreen';
import { Dashboard } from './pages/Dashboard';
import { DocList } from './pages/DocList';
import { DocEditor } from './pages/DocEditor';
import { DocView } from './pages/DocView';
import { Parties, PartyDetail } from './pages/Parties';
import { ItemDetail, Items } from './pages/Items';
import { Cheques, PaymentEditor, PaymentList } from './pages/Payments';
import { CashBank, Loans } from './pages/CashBank';
import { Stock } from './pages/Stock';
import { Accounts, ImportCosting } from './pages/Accounts';
import { ReportsIndex, ReportView } from './pages/Reports';
import { ExcelBooks } from './pages/ExcelBooks';
import { Reminders } from './pages/Reminders';
import { Settings } from './pages/Settings';

const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } });

function Gate() {
  const app = useApp();
  if (!app.ready) return <div className="grid h-screen place-items-center text-slate-500">Loading…</div>;
  if (!app.mode || app.needsLocalLogin) return <Login />;
  if (app.locked) return <LockScreen />;
  if (!app.ctx) return <CompanyPicker />;
  if (app.mode === 'cloud' && localStorage.getItem('fb.loginAs') === 'admin' && !['owner', 'accountant'].includes(app.ctx.role)) return <RoleMismatch />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="docs/:type" element={<DocList />} />
        <Route path="docs/:type/new" element={<DocEditor />} />
        <Route path="doc/:id" element={<DocView />} />
        <Route path="doc/:id/edit" element={<DocEditor />} />
        <Route path="payments/:dir" element={<PaymentList />} />
        <Route path="payments/:dir/new" element={<PaymentEditor />} />
        <Route path="cheques" element={<Cheques />} />
        <Route path="imports" element={<ImportCosting />} />
        <Route path="parties" element={<Parties />} />
        <Route path="parties/:id" element={<PartyDetail />} />
        <Route path="items" element={<Items />} />
        <Route path="items/:id" element={<ItemDetail />} />
        <Route path="stock" element={<Stock />} />
        <Route path="scan" element={<Scan />} />
        <Route path="cash-bank" element={<CashBank />} />
        <Route path="loans" element={<Loans />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="reports" element={<ReportsIndex />} />
        <Route path="reports/:id" element={<ReportView />} />
        <Route path="excel" element={<ExcelBooks />} />
        <Route path="reminders" element={<Reminders />} />
        <Route path="settings" element={<Settings />} />
        <Route path="settings/:section" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <HashRouter>
          <AppProvider>
            <Gate />
          </AppProvider>
        </HashRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
