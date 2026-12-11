# PROJECT SPECIFICATION — Textile Billing, Inventory & Accounting App

> This document is the single source of truth for the project. Claude Code: read this whole
> file before writing any code, keep it in the repo root, and follow it exactly. If something
> is unclear, make the most sensible choice for a small UAE textile trader, write the decision
> in `DECISIONS.md`, and keep going.

---

## 1. Business context

| Item | Detail |
|---|---|
| Business | Textile / fabric trading, Dubai, UAE |
| Currency | AED, 2 decimals (multi-currency for imports: USD, INR, CNY → AED) |
| Locations | 1 Shop (retail counter) + 1 Warehouse — stock tracked separately |
| Units | Yard (main), meter, piece, roll/than, kg — with conversions |
| Products | Chiffon plain, dhamaal, rangoli print, sona chandi, weightless chiffon print, etc. Each design has many colours (e.g. SS3189 D#RW67 in grey/brown/light blue/olive/blue) |
| Customers | Mostly B2B traders/boutiques on credit + cash walk-ins |
| Users | Owner does the accounts; may add a salesman and a warehouse person |
| Devices | Android phone + Windows PC now; iPhone/iPad later |
| Tax | UAE VAT 5% (TRN), UAE Corporate Tax, upcoming UAE e-invoicing (Peppol) |
| Reference app | Vyapar (mobile billing). Match its features and ease of use; do **not** copy its branding, name, logo, colours or layout |

App name placeholder: **"FabricBooks"** — keep the name, logo and colours in one config file so they can be changed later.

---

## 2. Platforms & delivery (very important)

One codebase, delivered as:

1. **Android app** (.aab for Google Play + .apk for direct install)
2. **iOS app** (for the App Store) — the owner has **no Mac**, so iOS must be built with a
   **cloud build service** (Codemagic recommended; Ionic Appflow acceptable)
3. **Windows desktop app** (.exe installer, auto-update)
4. **Web app / PWA** (works in any browser, installable)

### Required tech stack
| Layer | Choice | Why |
|---|---|---|
| UI | React + TypeScript + Vite, Tailwind CSS, shadcn/ui | One UI for all platforms |
| Mobile wrapper | **Capacitor** (Android + iOS) | Native app from the same web code; iOS buildable in the cloud |
| Desktop wrapper | **Electron** (electron-builder, NSIS installer, electron-updater) | Windows .exe, can write Excel files to a chosen folder |
| Backend | **Supabase** (Postgres, Auth, Row Level Security, Storage, Edge Functions) | Sync between phone and PC, free tier to start |
| Offline local DB | Dexie (IndexedDB) with an outbox sync queue | Billing must work without internet |
| Excel | **ExcelJS** | Full formatting + live formulas |
| PDF | pdfmake (or @react-pdf/renderer) | Invoices, challans, statements |
| Charts | Recharts | Dashboard |
| Forms/validation | react-hook-form + zod | |
| State/data | TanStack Query | |
| Tests | Vitest (unit), Playwright (end-to-end) | |
| Money maths | decimal.js — **never** use JS floating point for money | |

If you believe a different choice is clearly better, explain why in `DECISIONS.md` before switching.

---

## 3. Sync & offline rules

- Every record is saved to the local DB first, then pushed to Supabase through an outbox queue.
  The UI shows a sync status (Synced / Pending n / Offline).
- On reconnect: push the outbox, then pull changes since the last sync (`updated_at` + `id`).
- Conflict rule: last write wins for master data; **posted documents are never overwritten**:
  edits create a new version and keep the old one in the audit log.
- Document numbers must never clash between devices: the server assigns the final number on
  sync; offline bills show a temporary number (e.g. `TMP-PHONE-0007`) until synced. Allow the
  owner to choose "online-only numbering" in settings.
- All tables carry `company_id`, `created_by`, `created_at`, `updated_at`, `deleted_at` (soft delete),
  `device_id`, `version`.
- Supabase Row Level Security: users only see data of companies they belong to, and only the
  modules their role allows.

---

## 4. Modules & features

### 4.1 Masters
- **Company profile**: name, address, TRN, logo, phone, email, bank details, invoice terms,
  signature/stamp image. **Multiple companies** with a company switcher.
- **Parties** (customers & suppliers): name, TRN, phone, WhatsApp, email, address, party group,
  credit limit, credit days, opening balance (to receive / to pay), notes.
- **Items**: name, category (e.g. FABRICS), fabric type, design no, colour, unit + alternate unit
  with conversion, HSN/category code, purchase price, sale price, wholesale price, VAT rate,
  opening stock per location, low-stock level, image, barcode, **custom additional fields**
  defined by the owner.
- **Expense categories**, units, tax rates, locations, bank accounts, payment types.
- Import/export parties and items from Excel (with a downloadable template).

### 4.2 Sales
- Flow: **Estimate/Quotation → Proforma → Sale Order → Delivery Challan/Order → Tax Invoice**,
  one-click conversion, no re-typing; each document links to the ones before it.
- Line items: item search-as-you-type, qty × rate = subtotal, discount (% or AED), VAT %,
  line total. Toggle **"Rate excl. tax / Rate incl. tax"**.
- Bill level: additional charges (delivery, packing, cutting), bill discount, **round off**
  checkbox, Total, **Paid** (linked payment), **Balance Due** (auto).
- Payment types: Cash / Bank / Cheque / Card — split across multiple types; payment history per bill.
- Notes/description, attach images and documents (stored in Supabase Storage).
- **UAE FTA tax invoice** must show: the words "Tax Invoice", supplier name/address/TRN,
  customer name/address/TRN (B2B), invoice number, date, description, qty, unit price,
  VAT rate and VAT amount per line, totals excluding VAT, total VAT and grand total in AED,
  amount in words. **Simplified Tax Invoice** for walk-in retail.
- Delivery challan prints **without prices**.
- Sales return / credit note against an invoice.
- Auto-numbering per document type and year with editable prefixes (e.g. `INV-2026-0001`).
- Print A4, A5 and 80 mm thermal; share PDF via WhatsApp / email / system share sheet.
- Credit limit warning when a bill takes a customer over the limit.
- Edit/Delete: posted invoices are cancelled with a reason (never hard-deleted).

### 4.3 Purchases
- **Purchase Order → Goods Received (choose Shop or Warehouse) → Purchase Bill**.
- Same line-item, charges, round off, payment and attachment features as sales.
- Purchase return / debit note.
- **Import costing**: supplier invoice in foreign currency + exchange rate + customs duty +
  freight + clearing → landed cost per unit, which updates the stock cost.

### 4.4 Expenses
Same screen style as the reference: expense number (auto), date, party (optional), expense
category (salary, rent, electricity, transport, etc.), line items qty × rate, discount, tax,
round off, total, paid, balance due, payment type, note, image/document attachment.
Recurring expenses (e.g. monthly rent and salary) with reminders.

### 4.5 Cash, bank & loans
- Cash in hand, multiple bank accounts, cash ↔ bank and bank ↔ bank transfers, opening balances.
- **Payment In** (from customers) and **Payment Out** (to suppliers) against one or many bills,
  part payments, advance payments, auto-allocation oldest-first with manual override.
- **Cheques register**: received/issued, post-dated cheques with due dates, deposit, cleared,
  bounced (reverses the payment and flags the party).
- **Loan accounts**: loan received, repayments, interest, balance.

### 4.6 Receivables & payables
- Customer outstanding and supplier payables with ageing: 0–30, 31–60, 61–90, 90+ days.
- Party statement of account (PDF + Excel) for any date range.
- Payment reminders via WhatsApp/SMS with the outstanding amount and a PDF statement.

### 4.7 Stock & inventory
- Live stock per item / design / colour / location (Shop, Warehouse, Total).
- **Stock transfer** Shop ↔ Warehouse with a transfer note.
- Stock summary, **low stock summary**, item details (full movement history),
  **stock book** (opening / in / out / closing per date range).
- Valuation: weighted average cost (FIFO optional in settings).
- Physical stock count & adjustment (with reason), damaged/short stock write-off.
- Dead stock / slow-moving report.

### 4.8 Accounting (automatic double-entry)
- Every sale, purchase, return, expense, payment, receipt, transfer, cheque, loan and stock
  adjustment **automatically posts balanced journal entries**. The owner never has to make
  journals, but manual journal entries are allowed for adjustments.
- Default chart of accounts for a UAE trading company (Assets, Liabilities, Equity, Income,
  Cost of Sales, Expenses; VAT Input, VAT Output, VAT Payable; Inventory; Debtors; Creditors;
  Cash; Bank accounts; Loans; Capital; Drawings).
- Party ledgers, general ledger, day book, trial balance.
- Financial year setting, year-end closing with carry-forward of balances.
- A database check that **total debits always equal total credits**; the build fails tests otherwise.

### 4.9 Tax
- **VAT**: standard 5% (configurable), zero-rated and exempt supported; VAT on purchases as input
  tax. **VAT return report in the FTA VAT 201 layout** (by emirate for sales, standard-rated,
  zero-rated, exempt, reverse charge on imports, input VAT, net payable/refundable) for any
  period, with drill-down to bills. Export to Excel and PDF.
- **Corporate Tax**: accounting profit for the financial year → add-backs for non-deductible
  expenses (entered by the owner) → taxable income → tax using configurable bands
  (default 0% up to AED 375,000, 9% above). Summary sheet for the accountant.
  All rates and thresholds must be editable in Settings — tax rules change.
- **E-invoicing readiness**: store every invoice field in structured form and design an export
  adapter interface for a future Peppol / Accredited Service Provider (ASP) integration.
  (UAE e-invoicing becomes mandatory for smaller businesses from July 2027.)

### 4.10 Reports (filter by date, party, item, category, location, user; export PDF + Excel)
- **Transactions**: sales, purchases, expenses, day book, all transactions, cash flow.
- **Daily sales**, **monthly sales**, sales by party / item / design / category / location.
- **Daily & monthly purchases**, purchases by supplier / item.
- **Cash received report**, payment out report, bank statement, cash book.
- **Bill-wise profit & loss** (each invoice: sale value − cost of goods = gross profit and %).
- **Item-wise P&L**, party-wise profit.
- **Profit & Loss statement**, **Balance Sheet**, **Trial Balance**.
- Stock summary, stock book, low stock, stock valuation, stock by location.
- Receivable ageing, payable ageing, party statements.
- VAT reports (sales VAT, purchase VAT, VAT 201), corporate tax computation.
- Expense report by category and month.

### 4.11 Dashboard (home screen)
- This month's sales with **growth % vs last month** and a 3/6/12-month chart.
- Purchases (month), expenses (month), cash in hand, each bank balance.
- To receive (total receivables), to pay (total payables), overdue count.
- Low stock alerts, top 5 customers, top 5 items, today's sales and cash.
- Quick-action buttons: New Sale, Payment In, New Purchase, Expense, Stock Transfer.

### 4.12 Settings (sections, like the reference app)
- **General** (company, financial year, date format DD/MM/YYYY, timezone Asia/Dubai, language)
- **Transaction** (prefixes, line vs bill discount/tax, round off rule, default payment type,
  online-only numbering)
- **Invoice Print** (templates, logo, colours, terms, paper size, show/hide fields)
- **Taxes** (VAT rates, TRN, corporate tax bands)
- **User Management** (invite by email, roles)
- **Transaction messages** (WhatsApp/SMS templates)
- **Reminders** (overdue payments, PDC due, low stock, recurring expenses)
- **Party**, **Item** (units, additional fields, stock method)
- **Multi-currency** (currencies and exchange rates)
- **Excel export** (save folder on desktop, auto-export on/off, theme colour)
- **Backup** (auto backup schedule, restore)

### 4.13 Utilities
- Sync status & manual sync, manage companies, backup/restore (export the full company to a
  file, restore from it), import from Excel, recycle bin for cancelled documents.

---

## 5. Excel export — automatic and fully formatted (key requirement)

### 5.1 Books that update automatically
Whenever a document is saved, edited or cancelled, the matching Excel book is regenerated
for that month:

| Book | Contents |
|---|---|
| Sales Book | Date, Party Name, Proforma No, Delivery Order No, Invoice No, Invoice Amount (excl. VAT), VAT, Invoice Total, Received Amount, Balance Amount, Remarks, Location |
| Purchase Book | Date, Supplier, PO No, GRN No, Bill No, Amount, VAT, Total, Paid, Balance, Location, Remarks |
| Expense Book | Date, Expense No, Category, Party, Amount, VAT, Total, Paid, Balance, Payment Type, Note |
| Cash Book | Date, Particulars, Voucher No, Receipt, Payment, Running Balance |
| Bank Book | Same as cash book, per bank account |
| Stock Book | Item, Design, Colour, Unit, Opening, In, Out, Closing — Shop / Warehouse / Total |
| Receivables | Party, Invoice No, Date, Due Date, Amount, Received, Balance, Days Overdue, Ageing Bucket |

- **One workbook per year per book, one sheet per month** (Jan … Dec), plus a **Summary** sheet
  whose month totals are formulas referencing the month sheets.
- **Desktop (Electron)**: files are written automatically to a folder the owner chooses,
  e.g. `Documents\FabricBooks Excel\2026\Sales Book 2026.xlsx`.
- **Mobile**: files are generated on demand and saved to Documents / shared via the share sheet;
  a copy is kept in Supabase Storage so the latest version can be downloaded on any device.
- Every report screen has **Export to Excel**; every single bill can be exported as its own sheet.

### 5.2 Formatting rules (all done by code with ExcelJS — never manually)
- Rows 1–3: company name (merged, bold, 16 pt), report title (bold, 13 pt), period / generated
  date (italic, 10 pt).
- Header row: bold, white text on dark teal fill, centred, wrapped, height 30.
- Font Calibri 11 everywhere; alternate row shading (very light grey).
- Thin borders on every used cell; medium border around the totals row.
- Number formats: money `"AED" #,##0.00`, quantities `#,##0.00`, dates `dd/mm/yyyy`,
  percentages `0.0%`.
- Auto column widths (based on the longest value, min 10, max 45).
- Freeze panes below the header row; auto-filter on the header row.
- **Live formulas, not fixed values**: Balance = Total − Received, VAT = Amount × rate,
  line totals, running balances in cash/bank books and ledgers, `SUM` totals row (bold) at the bottom.
  If the owner edits a number in Excel, the totals must recalculate.
- Conditional formatting: balance > 0 and overdue → red fill; fully paid → green text;
  stock ≤ low-stock level → orange fill.
- Page setup: A4, landscape for wide sheets, fit to 1 page wide, header rows repeat on every
  printed page, footer "Page x of y", margins narrow.
- Workbook properties: author = company name, created date.
- Unit tests must open every generated file and check: formulas present, totals correct,
  borders applied, number formats set.

---

## 6. Users, roles & security
- Supabase Auth with email + password (and optional phone OTP). Passwords are never stored by the app.
- Roles: **Owner** (everything), **Accountant** (all except users & company deletion),
  **Salesman** (sales, payment in, view stock — no costs/profit), **Warehouse** (stock, transfers,
  challans — no prices).
- Enforce roles both in the UI and in Supabase RLS policies.
- **Audit log** of create/edit/cancel/delete with user, device, time, old and new values.
- App lock with PIN / fingerprint on mobile.
- Secrets only in environment variables; never commit keys. Supabase service key never in the client.
- In-app **account deletion** (required by both app stores for apps with accounts).

---

## 7. Data model (minimum tables)
`companies, company_users, roles, locations, parties, party_groups, items, item_categories,
units, unit_conversions, item_custom_fields, tax_rates, currencies, exchange_rates,
documents (type: estimate | proforma | sale_order | delivery_challan | sale_invoice |
sale_return | purchase_order | grn | purchase_bill | purchase_return | expense),
document_lines, document_links, document_charges, payments, payment_allocations,
payment_methods, bank_accounts, cheques, loans, stock_movements, stock_transfers,
stock_counts, accounts (chart of accounts), journal_entries, journal_lines,
expense_categories, attachments, number_series, settings, reminders, audit_log,
sync_outbox (local), excel_exports`

Use database views or functions for balances, stock on hand and ageing so all devices compute
the same numbers. Put the journal-posting logic in one tested module (and/or a Postgres function).

---

## 8. Build order (build everything, in this order, without waiting for approval between milestones)
1. Project setup: monorepo, Vite + React + TS, Tailwind, Capacitor, Electron, Supabase project
   files (migrations, RLS), CI, lint, tests. Seed demo data.
2. Auth, companies, roles, settings, masters (parties, items, units, locations), Excel import.
3. Offline local DB + sync engine + numbering.
4. Sales chain (estimate → invoice), returns, PDF printing & sharing.
5. Purchases, import costing, expenses.
6. Stock: movements, transfers, counts, valuation.
7. Payments in/out, allocation, cheques, bank, cash, loans.
8. Automatic double-entry accounting, ledgers, trial balance, P&L, balance sheet.
9. VAT 201, corporate tax, e-invoicing adapter interface.
10. Reports (all of 4.10), dashboard.
11. Excel engine (section 5) wired to every book and report.
12. Reminders, WhatsApp/SMS sharing, multi-currency, backup/restore, audit log, app lock.
13. Packaging: Android (.apk/.aab), Windows (.exe), PWA, iOS via Codemagic; store assets.
14. Full test pass, fix bugs, write the user manual.

After each milestone: run the tests, commit with a clear message, update `PROGRESS.md`
(what's done, what's next, known issues).

---

## 9. Demo / seed data
5 customers (2 walk-in, 3 boutiques with TRN), 3 suppliers (1 overseas in USD),
10 fabric items (chiffon plain, dhamaal, rangoli print SS3189 in 5 colours, sona chandi,
weightless chiffon print) with stock split across Shop and Warehouse, 15 sample sales,
8 purchases, 6 expenses (rent, salary, electricity), a few part payments and one bounced cheque.

---

## 10. Testing & acceptance criteria
- Unit tests: VAT maths, round off, discounts, landed cost, weighted average cost,
  payment allocation, ageing buckets, journal posting (debits = credits),
  P&L and balance sheet (Assets = Liabilities + Equity), VAT 201 totals, corporate tax bands,
  Excel files (formulas, totals, formatting).
- End-to-end tests: create invoice offline → sync → appears on second device;
  convert proforma → DO → invoice; payment in clears balance; stock transfer moves qty;
  export Sales Book and verify the totals row.
- Acceptance: a non-technical user can install the Android app and the Windows app, log in,
  create a tax invoice in under 30 seconds, see it on the other device, and open a perfectly
  formatted monthly Sales Book in Excel.

---

## 11. Deliverables
- Source code in a Git repo with `README.md`.
- `SETUP_GUIDE.md` for a **non-developer on Windows**: install Node, create the Supabase project,
  run migrations, set environment variables, run the app, build the Android APK and the
  Windows installer — every step with exact commands.
- `STORE_PUBLISHING.md`:
  - **Google Play**: create a Google Play Console developer account, app signing, build .aab,
    store listing (icon 512×512, feature graphic 1024×500, phone screenshots), privacy policy
    URL, Data safety form, content rating, any closed-testing requirement Google applies to
    new personal accounts, then production release.
  - **Apple App Store without a Mac**: Apple Developer Program membership, App Store Connect
    app record, certificates/profiles handled by Codemagic, `codemagic.yaml` included,
    TestFlight testing, App Privacy details, screenshots, review notes, account deletion.
  - **Windows**: signed installer (code-signing certificate optional but recommended),
    auto-update via GitHub Releases; optional Microsoft Store listing.
- `PRIVACY_POLICY.md` template (needed by both stores).
- `USER_MANUAL.md` — how to do daily billing, purchases, payments, stock transfer, month-end,
  VAT return and Excel books.
- `DECISIONS.md`, `PROGRESS.md`.
- App icon and splash screen (simple, original design) in all required sizes.
