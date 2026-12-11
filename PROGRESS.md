# Progress

## Done
- **Business engine (packages/core)**: money (decimal.js), VAT incl./excl., discounts, round off, amount in words, landed cost, WAC/FIFO, payment allocation, ageing, credit limit, chart of accounts, automatic double-entry posting for every event, trial balance / P&L / balance sheet / ledgers / year-end close, VAT 201, corporate tax, numbering, roles, e-invoicing adapter (UBL/PINT-AE).
- **Excel engine (packages/excel)**: Sales, Purchase, Expense, Cash, Bank, Stock, Receivables books (12 month sheets + formula Summary), report export, single-bill export, all §5.2 formatting.
- **Offline DB + services + sync (packages/db)**: Dexie schema, outbox, sync engine, all services, demo seed per §9.
- **Supabase**: schema, triggers, views, RLS per role, storage buckets, edge functions (delete-account, invite-user), migration 0004 (owner rows).
- **Web / PWA app (apps/web)**: sign-in (password, email code, device-only), company picker + demo, app lock, dashboard, all sales & purchase documents with conversion chain, PDF (A4/A5/80 mm, challan without prices), share/WhatsApp, e-invoice XML, payments (split modes, allocation), cheques, cash & bank, loans, stock (transfer, count, write-off), import costing, parties & items (with Excel import), accounts (chart, manual journals, year close), every report with PDF/Excel, Excel books (auto export), reminders, settings (all sections incl. users, backup/restore, recycle bin, audit log, account deletion).
- Tests: 80 passing. Web app type-checks and builds; every screen opened in a browser with no console errors; invoice → PDF → payment flow checked by hand.

## Next
- Electron (Windows .exe, auto-update), Capacitor Android/iOS, icons/splash, Codemagic, Playwright e2e, docs.

## Known issues
- Main JS bundle is ~3.9 MB (pdfmake fonts + ExcelJS); fine for installed apps, slower first load on the web.
