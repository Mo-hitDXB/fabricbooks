# Progress

## Done
- **Business engine (packages/core)**: money (decimal.js), VAT incl./excl., discounts, round off, amount in words, landed cost, WAC/FIFO, payment allocation, ageing, credit limit, chart of accounts, automatic double-entry posting for every event, trial balance / P&L / balance sheet / ledgers / year-end close, VAT 201, corporate tax, numbering, roles, e-invoicing adapter (UBL/PINT-AE).
- **Excel engine (packages/excel)**: Sales, Purchase, Expense, Cash, Bank, Stock, Receivables books (12 month sheets + formula Summary), report export, single-bill export, all §5.2 formatting.
- **Offline DB + services + sync (packages/db)**: Dexie schema, outbox, sync engine (push/pull, cursors, server numbering, posted-doc protection), all services (documents chain & conversion, revisions, cancel, payments, cheques, transfers, loans, stock, counts, import costing, recurring expenses, reminders, backup/restore, reports, dashboard, Excel book builder), demo seed per §9.
- **Supabase**: schema, triggers (numbering, audit, journal balance, posted-doc lock), views, RLS per role, storage buckets, edge functions (delete-account, invite-user).
- Tests: 79 unit/integration tests passing (VAT, round off, discounts, landed cost, WAC/FIFO, allocation, ageing, journals, P&L, BS, VAT 201, CT, Excel formulas/formatting, offline→sync→second device).

## Next
- UI (apps/web), Electron, Capacitor, PWA, packaging, docs.

## Known issues
- None open in the engine.
