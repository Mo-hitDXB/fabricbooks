# FabricBooks

Billing, stock and accounting for a textile trader in the UAE — AED, VAT 5 %, corporate tax, a shop and a warehouse,
automatic Excel books, and phone ↔ PC sync that keeps working offline.

One code base runs as:

| Where | How you get it |
|---|---|
| Windows PC | `FabricBooks-Setup-x.y.z.exe` (updates itself) |
| Android phone | APK (install directly) or Google Play (AAB) |
| iPhone | App Store / TestFlight, built on Codemagic (no Mac needed) |
| Any browser | Web app / PWA ("Install app" in Chrome or Edge) |

## Where to start

- **Setting it up for the first time:** [SETUP_GUIDE.md](SETUP_GUIDE.md) — step by step for Windows, no programming needed.
- **Putting it in the Play Store / App Store / signing the Windows installer:** [STORE_PUBLISHING.md](STORE_PUBLISHING.md)
- **Using the app day to day:** [USER_MANUAL.md](USER_MANUAL.md)
- **Privacy policy (needed by the stores):** [PRIVACY_POLICY.md](PRIVACY_POLICY.md)
- **Why things were built the way they are:** [DECISIONS.md](DECISIONS.md) · **status:** [PROGRESS.md](PROGRESS.md) · **the full specification:** [PROJECT_SPEC.md](PROJECT_SPEC.md)

## Changing the name, logo or colours

Everything lives in [branding.config.ts](branding.config.ts) and [assets/logo.svg](assets/logo.svg). After changing them run
`npm run icons` to regenerate every icon, splash screen and store graphic.

## For developers

```text
packages/core    business rules: money, VAT, posting, stock costing, reports, tax (pure TypeScript, no UI)
packages/excel   the Excel books (ExcelJS) with live formulas and the spec §5.2 formatting
packages/db      offline database (Dexie / IndexedDB), all services, sync engine, demo data
apps/web         React app (also the Capacitor Android/iOS project and the PWA)
apps/desktop     Electron wrapper for Windows (NSIS installer + auto-update)
supabase         database schema, security rules (RLS), triggers and edge functions
e2e              Playwright browser tests
```

| Command | What it does |
|---|---|
| `npm install` | install everything |
| `npm run dev` | run the app at http://localhost:5173 |
| `npm test` | unit and integration tests (Vitest) |
| `npm run test:e2e` | browser tests (Playwright; builds first with `npm run build`) |
| `npm run typecheck` | TypeScript checks for every package |
| `npm run build` | production web/PWA build in `apps/web/dist` |
| `npm run desktop:build` | Windows installer in `apps/desktop/release` |
| `npm run android:sync` | build and copy the app into the Android project |
| `npm run icons` | regenerate icons, splash screens, store graphics |

Money is never a floating-point number: amounts are decimal strings handled with decimal.js. Every bill, payment and
stock movement posts its own balanced double-entry journal.
