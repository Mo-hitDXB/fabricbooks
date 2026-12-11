# Progress

All milestones in PROJECT_SPEC.md §8 are built. Status on 11 Dec 2026:

| # | Milestone | Status |
|---|---|---|
| 1 | Setup (monorepo, branding config, tooling) | ✅ |
| 2 | Auth, companies, roles, settings, masters, Excel import | ✅ |
| 3 | Offline DB, sync, numbering | ✅ |
| 4 | Sales chain, returns, PDF print and share | ✅ |
| 5 | Purchases, import costing, expenses | ✅ |
| 6 | Stock (shop / warehouse, transfers, counts, write-off, WAC/FIFO) | ✅ |
| 7 | Payments, cheques, bank, cash, loans | ✅ |
| 8 | Double-entry accounting, ledgers, TB / P&L / BS, year close | ✅ |
| 9 | VAT 201, corporate tax, e-invoice adapter (UBL / PINT-AE) | ✅ |
| 10 | Reports (43) and dashboard | ✅ |
| 11 | Excel engine (7 books, live formulas, §5.2 formatting, auto export) | ✅ |
| 12 | Reminders, WhatsApp/SMS, multi-currency, backup/restore, audit log, app lock | ✅ |
| 13 | Packaging: Windows (NSIS + auto-update), Android (APK + AAB), iOS (Codemagic), PWA, icons, store assets | ✅ built in the cloud — see below |
| 14 | Full test pass and user manual | ✅ |

## After release 1 (11 Dec 2026)
- **Admin / Staff roles** with Admin-controlled switches (profit, sales totals & reports, bank, purchases, expenses, changing saved bills); enforced in the app and in Supabase (migration 0005).
- **Start page** with Admin login, Staff login and Create account; PIN profiles for device-only use; Switch user.
- **QR codes**: on-screen QR per item, label sheets (A4 / 80 mm), **Scan QR** page showing stock left per location in yards and rolls, "Sell this" shortcut.
- Fixed: on tablet-width screens the phone bottom bar covered the end of every page.

## Tests
- 86 unit / integration tests (Vitest): money, VAT, discounts, round off, landed cost, WAC/FIFO, allocation, ageing, every
  journal balanced, TB / P&L / BS, VAT 201, corporate tax, Excel formulas and formatting, offline → sync → second device,
  device-only numbering, estimate → invoice stock.
- 6 browser tests (Playwright, desktop + phone): Admin sign-up → add Staff → Staff limits → QR stock lookup; invoice → PDF → payment → paid with books balanced; estimate → invoice
  moves shop stock; every report opens; phone layout; offline use.
- Type checks clean for all packages; production build succeeds.

## Not verifiable on this PC
- **Windows installer**: this PC has Smart App Control on, which blocks unsigned programs (including Electron itself), so
  the installer is built, started (smoke test) and published by GitHub Actions (`release-windows.yml`). It was compiled
  locally up to the final uninstaller step, which Smart App Control blocked.
- **Android / iOS builds**: need the Android SDK / a Mac; built by GitHub Actions (`android.yml`) and Codemagic
  (`codemagic.yaml`). The native projects, signing configuration and icons are generated and committed.
- **Cloud sync against a real Supabase project**: tested with an in-memory server in the sync tests; needs your Supabase
  project (SETUP_GUIDE.md part C) for a live check.

## Known issues / limits
- The camera scanner could not be tried with a real camera here (the test browser has none); the QR reading itself was
  tested on generated QR images. Try it once on your phone.
- Database-level: a Staff member could read item purchase prices through the raw API (the app hides them).
- Main JS bundle is ~3.9 MB (pdfmake fonts + ExcelJS): fine for the installed apps, slower first load on the web.
- Automatic desktop backups are not pruned (the `keep` setting is not applied yet); delete old files in
  `Excel\Backups` now and then.
- Unsigned Windows builds are blocked on PCs with Smart App Control — sign them (STORE_PUBLISHING.md → Windows).
