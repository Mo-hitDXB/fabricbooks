# FabricBooks — User manual

FabricBooks keeps your bills, stock and accounts in one place, on your PC and your phone. The accounts (double entry)
and the Excel books update by themselves; you only enter what happens in the shop.

---

## 1. Getting started

**Sign in** – the start page has three buttons:
- **Admin login** – the owner / manager. Sees and changes everything.
- **Staff login** – shop staff. Billing, payments in and stock only, plus whatever the Admin switches on (see 11).
- **Create account** – first time only, for the owner. You become the Admin. Staff never create their own account: the Admin adds them.

With cloud sync you sign in with email and password, or **Email code** (a 6-digit code by email — no password needed).
Without cloud sync (**Use on this device only**) each person picks their name and types their own **PIN**; the Admin
adds people in Settings → Users. **Switch user** is in the company menu at the top, so staff can share one shop PC.

**Company**: create your company (name, TRN, emirate, address, phone), or **Try with demo data** to explore with the
sample shop "Al Noor Textiles". You can have several companies; switch from the company name at the top.

**Sync**: the badge at the top right shows *Synced*, *Pending (n)* or *Offline*. Everything works offline; changes are
sent as soon as there is internet. Bills made offline get a temporary number like `TMP-PH3A-0004` and receive their
final number (`INV-2026-0123`) when they sync. Tap the badge to sync now.

**Phone**: the bottom bar has Home, Sales, **New bill** (the big + button), Payments and Stock. The ☰ menu opens everything else.

---

## 2. Sales

Menu **Sales** → Tax Invoices, Estimates / Quotations, Proforma Invoices, Sale Orders, Delivery Orders, Credit Notes, Payment In.

### Make a tax invoice
1. **Sales → Tax Invoices → New** (or **New bill** on the phone).
2. **Customer**: type a few letters and pick; type a new name and choose **+ Add** to create one. For a walk-in
   customer leave it empty and type a **walk-in name**.
3. **Location**: Shop or Warehouse — stock is taken from here.
4. **Items**: search by name, design number or colour. Enter quantity (yards / metres / pieces / rolls), rate,
   discount (% or amount) and VAT. The available stock is shown under the item.
   - **Wholesale prices** switches to the wholesale rate.
   - **Rates include VAT** if your price already includes 5 % VAT.
5. **Charges**: Delivery, Packing or Cutting charges are added as extra lines with VAT.
6. **Bill discount** and **Round off** (rounding to 1 AED by default — change it in Settings).
7. **Received now**: tick *Full amount* or type a part payment, and choose Cash / Bank / Card / Cheque.
   Leave empty for a credit sale.
8. **Save**. **Save draft** keeps it without posting (no stock or accounts change).

Warnings you may see: the customer is over their **credit limit**, or has a **bounced cheque** on record — you can
still continue. If stock would go below zero the bill is refused (unless allowed in Settings).

**Simplified tax invoice** (tick it) is for walk-in customers without a TRN; the printout says *SIMPLIFIED TAX INVOICE*.

### The document chain
Estimate → Proforma → Sale Order → Delivery Order → Tax Invoice. Open any document and use the **→** buttons to convert it;
the new document is filled in for you and the old one shows *Converted*. Several orders for the same customer can be
combined: tick them in the list and press **Convert**.
A **Delivery Order** takes the goods out of stock; the invoice made from it does not take them out again.

### After saving
- **PDF / Print** (A4, A5 or 80 mm thermal paper), **Share** (any app), **WhatsApp** (opens a chat with the message),
  **Excel** (this bill as a spreadsheet).
- **Record payment**, **Edit**, **→ Credit Note**, **E-invoice XML** (UAE e-invoicing format, ready for when it starts).
- **Cancel** needs a reason. Nothing is ever deleted: cancelled bills and old versions stay in **Settings → Recycle bin**
  and the audit log.
- **Edit** on a posted bill creates a new version (`INV-2026-0012/v2`) and reverses the old one.

### Returns
Open the invoice → **→ Credit Note (Sales Return)**, change the quantities to what came back, save.
Stock comes back in, VAT and the customer's balance are reduced.

---

## 3. Purchases and expenses

**Purchases** → Purchase Bills, Purchase Orders, Goods Received (GRN), Debit Notes, Payment Out, Import Costing.

- **Purchase Order → Goods Received → Purchase Bill** works like the sales chain. Goods Received puts the stock in.
- **Foreign currency** (for example USD from Surat): choose the currency and enter the exchange rate; everything is
  recorded in AED. Imports use **reverse charge** VAT.
- **Import costing**: after the goods arrive, open **Import costing**, pick the purchase bill and enter customs duty,
  freight, clearing and other costs. They are spread over the items by value or quantity, and the **landed cost per
  yard** becomes the stock cost.
- **Debit note**: open the bill → **→ Debit Note** for goods returned to the supplier.
- **Expenses**: **Expenses → New**, choose the category (Rent, Salaries, Electricity…), amount and VAT.
  Regular expenses (rent, salaries) can be created automatically every month: **Settings → Reminders & recurring**.

### Fill a bill from a photo
On any bill form (purchase bill, expense, sale invoice…) press **Fill from photo**, then **Take photo** or **Upload
image** (JPEG or PNG). Lay the bill flat, in good light, with all four corners in the picture.

- The app shows what it read: the supplier (or customer), bill number, date, each line and the total on the paper.
  A green tick means the line matched one of your items; an orange mark means it did not.
- Press **Fill the bill**. The form is filled, **nothing is saved yet**. Check the quantities and rates, pick the item
  for any orange line (otherwise it is saved as text only and the stock does not change), then press **Save**.
- A supplier or customer who is not in your list is added for you, with the TRN and phone from the bill.
- If the lines don't add up to the total on the paper, a warning says so: look for a missed line, discount or charge.
- **With cloud sync and internet** the photo is read by a secure reading service and handles handwritten bills and any
  layout. **Without** (or in "this device only" mode) it is read on the device: clear printed bills only, English text.
  The first reading on a device downloads the reader (about 15 MB) once.

---

## 4. Payments and cheques

- **Payment In / Payment Out → New**: choose the party; their unpaid bills are listed. Leave **Auto** on to pay the
  oldest bills first, or type amounts against particular bills. Anything extra is kept as an **advance**.
- One payment can be **split** (e.g. part cash, part card): press **Add another mode**.
- **Cheques** (including post-dated): enter the cheque number, date and bank. Then in **Cash & Bank → Cheques**:
  - **Deposit** → **Cleared**: the money moves into the bank.
  - **Bounced**: the payment is reversed, the bills become unpaid again and the party gets a red ⚑ flag.
- After a Payment In you can send a **WhatsApp receipt**.

---

## 5. Stock

- **Stock** shows **Shop**, **Warehouse** and **Total** for every item, in orange when below the low-stock level.
  Owners and accountants also see the value.
- **Transfer**: move goods between warehouse and shop (no accounting entry — it's the same stock).
- **Stock count**: enter what you actually counted; differences are posted as stock gain / loss.
- **Damage / write-off**: removes damaged goods and records the loss.
- Stock is valued at **weighted average cost** (or FIFO — Settings → Items).

### QR codes on rolls
- Open an item → **QR code** → **Print labels** (or Items → **Print QR labels** for many items at once). Choose A4
  sheets (3 per row) or an 80 mm label printer, and how many labels per item. Stick them on the rolls or shelves.
- To check stock, tap the **QR icon** in the top bar (or **Scan QR** in the menu) and point the camera at a label. The
  app shows what is left in the **Shop**, the **Warehouse** and in total — in yards *and* rolls — at that moment, after
  every sale and transfer. No manual counting. **Sell this** starts a bill with that fabric already filled in.
- No camera? Use **Scan from a photo**, type the design number, or use a USB / Bluetooth barcode scanner in the box.
  Existing barcodes and design numbers work too.
- Optional: put the app's web address in Settings → Items → **QR link address**. Then labels open the item's stock page
  from any phone camera (after signing in).
---

## 6. Parties and items

- **Parties**: customers and suppliers with TRN, phone, WhatsApp, address, emirate, credit limit, credit days, opening
  balance and group. Open a party to see the balance, unpaid bills and the **statement** (PDF, Excel or WhatsApp reminder).
- **Items**: name, design number, colour, category, unit (and a second unit like roll = 50 yards), retail and wholesale
  price, purchase price, VAT, HS code, barcode, low-stock level, and opening stock per location.
- **Import from Excel**: Parties or Items → **Import** → download the template, fill it in, upload it, check the preview, import.

---

## 7. Cash, bank and loans

**Cash & Bank** shows cash in hand, cheques in hand and each bank account.
- **Bank account**: add your bank accounts with opening balances.
- **Transfer**: cash deposited to bank, bank to bank, withdrawals (with bank charges).
- **Capital / drawings**: money the owner puts in or takes out.
- **Opening cash**: your cash in hand on the day you start.
- **Loans**: record a loan received, then **Repay / add** for EMIs, interest and charges.

---

## 8. Accounts

You don't need to make journal entries — every bill, payment and stock movement posts its own. The **Books check** at
the top of **Accounts** confirms total debits = total credits.
- **Chart of accounts**: add your own accounts; click one to see its ledger.
- **Manual journal** (accountant): for adjustments such as depreciation or accruals. Debits must equal credits.
- **Financial years → Close year**: moves the profit to retained earnings and locks the year so no one can add or
  change entries dated in it.

---

## 9. Reports

**Reports** lists everything: sales (daily, monthly, by party, item, design, category, location), purchases (daily,
monthly, by supplier, by item), profit (per bill, per item, per party), stock (summary, by location, stock book, low
stock, valuation, dead / slow-moving), parties (statement, all balances, receivable and payable ageing), cash book,
bank statement, day book, cash flow, payments in and out, expenses by category and month, **Trial balance**,
**Profit & loss**, **Balance sheet**, **General ledger**, sales and purchase VAT reports, **VAT return (VAT 201)** and
the **Corporate tax** computation.

Pick the period (This month, Last month, This quarter, This year…) and filters; click a row to open the bill.
Every report can be saved as **PDF** or **Excel**.

- **VAT 201**: the boxes match the FTA return form; enter them on EmaraTax. Always check with your tax agent.
- **Corporate tax**: estimate at 0 % up to AED 375,000 and 9 % above, with Small Business Relief if you choose it.

Salesmen and warehouse staff don't see costs, profit or the accounts reports.

---

## 10. Excel books (automatic)

FabricBooks keeps these Excel files up to date by itself — one file per book per year, one sheet per month, and a
**Summary** sheet with live formulas:

| Book | What's in it |
|---|---|
| Sales Book | every invoice with proforma / DO numbers, VAT, received and balance (red when overdue) |
| Purchase Book | every supplier bill with PO / GRN numbers, VAT and paid |
| Expense Book | every expense by category |
| Cash Book | cash in / out with running balance |
| Bank Book | one per bank account with running balance |
| Stock Book | Shop / Warehouse / Total opening, in, out, closing (orange when low) |
| Receivables | unpaid invoices at each month-end with ageing |

- **Windows**: written to `Documents\FabricBooks\Excel` a few seconds after any change (choose another folder in
  Settings → Excel). **Excel Books → Open folder**.
- **Phone**: saved in the app's Documents folder; use **Share** to send a book.
- **Browser**: **Download**.
- Turn on **Also keep a copy in the cloud** to download the latest books on any device.

Don't edit these files — they are rebuilt from the app each time. Copy a file if you want to work on it.

---

## 11. Users and roles

**Settings → Users & roles**. With cloud sync: **Add Admin or Staff** by email; they receive an email and sign in with
**Email code** on the Staff login (or Admin login) page. Without cloud sync: **Add staff** with a name and PIN.

**Admin** sees and changes everything. **Staff** can always make sales bills, receive payments, check / transfer stock,
scan QR codes and add customers and items. Under **What Staff can see and do** the Admin can switch on, one by one:

| Switch | Off (default) | On |
|---|---|---|
| Profit and costs | no purchase prices, average cost or profit | sees them, plus profit reports |
| Sales totals and reports | no sales totals on the home page, no Reports menu | sees them |
| Bank accounts and balances | no Cash & Bank, cheques, loans or balances | sees and records them |
| Purchases | no purchase bills or Payment Out | can record them |
| Expenses | no expenses | can record them |
| Cancel or edit saved bills | only an Admin can change or cancel a saved bill | staff can too |

Older roles still work for existing users:

| Role | Can do |
|---|---|
| Admin (owner) | everything, including users and deleting the account |
| Accountant | everything except managing users |
| Salesman | sales, payments in, view stock — no purchase costs, profit or accounts |
| Warehouse | delivery orders, goods received, stock transfers and counts — no prices |

The same rules are enforced on the server, so they also apply if someone tries to get around the app.

---

## 12. Reminders and messages

**Reminders** lists overdue invoices (with a WhatsApp reminder button), cheques due for deposit, low stock and recurring
expenses. On the phone you also get a notification once a day.
Message texts for invoices, reminders and receipts are in **Settings → Messages**.

---

## 13. Settings (short guide)

| Section | What you set |
|---|---|
| Company | trade and legal name, TRN, address, logo, signature/stamp, bank details, invoice terms, financial year |
| Transactions & numbering | discounts, default payment mode, credit days, round off, negative stock, number prefixes |
| Printing | template, paper size, colour, what to show (logo, signature, bank details, design/colour, HS code) |
| VAT & tax | VAT registered, VAT rate, corporate tax bands, Small Business Relief |
| Items, units & parties | stock valuation method, units, extra fields, categories, party groups, currencies |
| Locations & expense categories | shop / warehouse / others, expense categories |
| Security & account | app lock PIN and idle time, change password, **delete my account** |
| Backup & restore | download a full backup file, restore from it, automatic backup (Windows) |
| Recycle bin / Audit log | cancelled and old documents; who changed what and when |

---

## 14. Good habits

- Enter bills on the day. Close each financial year after your accountant has checked it.
- Download a backup every month (Settings → Backup) and keep it outside the PC.
- Count stock every few months (Stock → Stock count).
- Deposit post-dated cheques on time — Reminders lists them.
- Keep your records at least 5 years (UAE VAT law).

**Help**: [support email from branding.config.ts]
