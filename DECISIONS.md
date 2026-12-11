# Decisions

Choices made where the spec was open, chosen for a small UAE textile trader. Newest at the bottom.

| # | Topic | Decision | Why |
|---|---|---|---|
| 1 | Node.js | Portable Node 26 LTS in `C:\Users\Mohitkh9\tools\node` (added to user PATH) | The MSI installer could not show its admin prompt from the background session. |
| 2 | Monorepo | npm workspaces: `packages/core` (pure business rules), `packages/excel` (ExcelJS books), `packages/db` (Dexie + services + sync), `apps/web` (React UI, also hosts Capacitor), `apps/desktop` (Electron) | Business rules are testable in Node without a browser; one UI for all platforms. |
| 3 | Capacitor location | `android/` and `ios/` live in `apps/web` (not a separate `apps/mobile`) | Capacitor expects its config next to the web build; fewer moving parts for a non-developer. |
| 4 | Money storage | Decimal **strings** locally (`"1234.50"`), `numeric(18,2)` on the server, decimal.js for all maths; numbers only at the Excel boundary | Spec rule: never floating point for money. |
| 5 | Documents & journals sync unit | Lines are stored as JSON on `documents` / `journal_entries` / `payments`; server triggers explode them into `document_lines`, `document_charges`, `document_links`, `journal_lines`, `payment_allocations` | A posted bill syncs atomically (no half-synced lines), yet SQL reporting still has normalised tables. |
| 6 | Perpetual inventory | Stock-out documents post COGS at the moment of sale (Dr COGS / Cr Inventory) | Gives live bill-wise profit and a balance sheet that always reconciles with stock. |
| 7 | Costing | Weighted average across all locations (company-wide); FIFO selectable in Settings → Item | Standard for traders; transfers between Shop and Warehouse don't change cost. |
| 8 | Delivery Order → Invoice | The **challan** moves stock & posts COGS; an invoice converted from a challan does not move stock again | Goods physically leave on the DO. |
| 9 | GRN → Purchase bill | GRN posts Dr Inventory / Cr *Goods Received Not Invoiced* (2160); the bill clears GRNI and any price difference goes to stock value | Correct accrual when goods arrive before the bill. |
| 10 | Bill discount | Applied **before VAT**, spread over lines pro-rata to their taxable value | FTA: discounts at the time of supply reduce the taxable amount. |
| 11 | Round off | Default: nearest AED 1, posted to account 6900 *Round Off* | Common practice; configurable (nearest/up/down, 1 / 0.50 / 0.25). |
| 12 | Delivery/packing/cutting charges | Income account 4200, VAT at the standard rate | They are part of the taxable supply. |
| 13 | Walk-in sales | A *Cash Customer* party exists; walk-in bills are **Simplified Tax Invoices** | FTA allows simplified invoices for retail to non-registered buyers. |
| 14 | Party-less expenses | Credited to *Accrued Expenses* (2150) and cleared by the Payment Out | Every expense posts the same way whether or not a supplier is chosen. |
| 15 | Cheques | Received cheques sit in *Cheques in Hand* (1130) until cleared; issued cheques in *PDC Issued* (2120). Bounce reverses the receipt, removes the cheque amount from the bills it paid and **flags the party** | Matches how UAE PDCs work. |
| 16 | Ageing buckets | Bucket by **age of the invoice** (days since invoice date); "Days overdue" uses the due date | Vyapar-style ageing; overdue shown separately. |
| 17 | Revisions | Editing a posted document supersedes it (number becomes `INV-2026-0001/v1`, kept in Recycle bin & audit) and the new version keeps the original number | Spec: posted documents are never overwritten. |
| 18 | Offline numbers | `TMP-<DEVICE>-0001` locally; server assigns `INV-2026-0001` on sync. If online, the app asks the server for the final number immediately | Numbers never clash between devices. |
| 19 | Vouchers that are not tax documents (stock transfers, adjustments, cash transfers, import costings) | Device-local numbers like `STR-2026-PHO0001` | They don't need FTA-grade numbering and must work offline. |
| 20 | Stock transfer accounting | No journal (same Inventory account) | Value doesn't change when stock moves between Shop and Warehouse. |
| 21 | Excel books: extra columns | Sales, Purchase and Expense books add **VAT %** and **Round Off** columns next to VAT | Needed so that `VAT = Amount × rate` and `Total = Amount + VAT + Round off` stay live formulas. A mixed-rate bill writes VAT as a value. |
| 22 | Stock book | Adds a **Low Stock Level** column; next month's opening = formula pointing at last month's closing | Needed for the orange low-stock rule and live month chaining. |
| 23 | Cash/Bank book | Each month starts with an *Opening Balance* row that is a formula pointing at the previous month's closing | If you edit January, February onwards recalculates. |
| 24 | Receivables book | One sheet per month = snapshot of unpaid invoices at month-end | One workbook per year with 12 sheets, as the spec requires. |
| 25 | Warehouse role & prices | RLS hides invoices/bills from Warehouse users (they see challans, GRNs, orders); item prices are hidden in the UI | Postgres RLS is row-level; column hiding is UI-side. Documented as a known limit. |
| 26 | Corporate tax | Bands editable; optional Small Business Relief (revenue ≤ AED 3m); losses offset max 75 %; categories with < 100 % deductible (e.g. Entertainment 50 %) auto add-back | UAE CT rules as of 2026. |
| 27 | VAT 201 imports | Reverse-charge import bills go to Box 6 (output) and Box 10 (recoverable) | Standard treatment for VAT-registered importers. |
| 28 | Audit log | Server trigger writes old/new values for every create/edit/cancel/delete; a local copy is kept for offline viewing | The server copy cannot be tampered with from the app. |
| 29 | Excel cached results | Formula cells carry a cached result and the workbook is set to recalculate on open | Mobile viewers that don't calculate still show numbers. |
| 30 | Source ids for openings | `stock_movements.source_id` and `journal_entries.source_id` are `text` | Opening entries use ids like `opening-<item id>`. |
| 31 | App lock | PIN (4–8 digits) stored only as a salted SHA-256 hash on the device; fingerprint/face is left to the phone's own lock | No passwords are stored by the app (spec §7). |
| 32 | Sign-in | Email + password, or a 6-digit email code (no magic-link deep links), plus a "this device only" mode without an account | Codes work the same on Windows, Android, iOS and web. |
| 33 | Server numbers | The client never calls the server inside a save; documents sync and the server trigger stamps the final number | A network call inside a local transaction would break offline saving. |
| 34 | Device-only numbers | In "this device only" mode final numbers (INV-2026-0001) are given locally | Nothing will ever sync to replace a TMP- number. |
| 35 | Owner rows | Migration 0004 lets the client's own settings/owner rows replace the ones the server trigger creates | Avoids unique-index clashes when a company created offline syncs. |
| 36 | Party groups | Stored as rows (`party_groups`) referenced by id, seeded from the default list | Names would break when renamed and are not valid foreign keys. |
| 37 | Router | Hash router (`#/docs/...`) | Works from Electron `file://` and Capacitor without server rewrites. |
| 38 | Logo / signature | Stored as small PNG data URLs (resized to ≤ 400 px) inside the company row | Prints offline and syncs without a storage round trip. |
| 39 | Admin / Staff | "owner" is shown as **Admin**; new role **staff** with fixed basics plus six Admin switches (`settings.staffAccess`), checked in the app (`can()`, `canOpenReport()`) and in Supabase (`staff_perms()` inside `has_perm()`, migration 0005) | The owner asked for one limited role whose limits (profit, sales, bank) they can tune, instead of picking between four fixed roles. Old roles stay for existing users. |
| 40 | Login pages | Start page with Admin login / Staff login / Create account. The page chosen is a hint: the real role always comes from the company's user list, and a Staff account on Admin login is stopped with a notice | A login page must never be able to grant a role. |
| 41 | Device profiles | In device-only mode, Admin/Staff profiles with a 4–8 digit PIN, stored only as salted SHA-256 hashes in this device's storage; optional (no profiles = straight in as Admin) | Lets several people share one shop PC without accounts. It is a convenience lock, not strong security: anyone with full access to the PC's browser storage can read the data. Cloud accounts are the secure option. |
| 42 | QR codes | Label holds `FBITEM:<item id>`, or a link `<QR link address>/#/scan?i=<id>` when set. Scanner also accepts barcodes and design numbers. Camera via getUserMedia with the built-in BarcodeDetector where available and jsQR otherwise; labels drawn by pdfmake | Stock is never printed on the label (it changes); scanning looks it up live, offline too. Works on Android, iPhone, Windows and web without a native plugin. |
| 43 | Staff and saved bills | Editing a posted bill (which makes a revision) or cancelling it needs the "Cancel or edit saved bills" switch for Staff, checked in the document service | Prevents silent changes to issued tax invoices. |
| 44 | Server-side limits | Supabase limits Staff by module (reports, cash/bank, purchases…). Items' purchase prices are still readable by any member at database level (as for Salesman) | Column-level hiding needs a separate view; the app hides them. Listed as a known limit. |
