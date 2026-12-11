# FabricBooks — Publishing to the stores

Do SETUP_GUIDE.md parts A–D first (tools, Supabase, GitHub).
**👤 You** marks steps that need your own account, payment, identity check or signature.

| Platform | Account | Cost | Built where |
|---|---|---|---|
| Windows | none needed (code signing recommended) | signing ≈ USD 10/month, optional | GitHub Actions |
| Android / Google Play | Google Play Console | USD 25 once | GitHub Actions or Codemagic |
| iPhone / App Store | Apple Developer Program | USD 99 / year | Codemagic (cloud Mac) |

Things every store asks for, ready in this repository:

| Item | Where |
|---|---|
| App name, colours, logo | `branding.config.ts`, `assets/logo.svg` |
| App icon 512 × 512 (Play) | `store/google-play/icon-512.png` |
| Feature graphic 1024 × 500 (Play) | `store/google-play/feature-graphic-1024x500.png` |
| App icon 1024 × 1024 (App Store) | `store/app-store/icon-1024.png` |
| Privacy policy | `PRIVACY_POLICY.md` → publish it on a public web page (see below) |
| In-app account deletion | Settings → Security & account → Delete my account (required by both stores) |
| App ID / bundle ID | `ae.fabricbooks.app` |

**Publishing the privacy policy:** the stores need a public address. The simplest way: GitHub → your repository →
`PRIVACY_POLICY.md` is not public in a private repository, so create a free public page instead — for example a public
GitHub Gist (<https://gist.github.com>, paste the file, choose *Create public gist*) or a Google Sites page.
Fill in your company name, address and email in the file first. Put the address into `branding.config.ts`
(`privacyPolicyUrl`) and into each store listing.

**Screenshots:** open the app with demo data (SETUP_GUIDE.md part B), set the browser to a phone size
(Edge: `F12` → device toolbar → *Pixel 7* or *iPhone 15 Pro Max*), and take screenshots of the dashboard, a tax invoice,
the stock page and a report. Google Play needs at least 2 phone screenshots; the App Store needs 6.5" / 6.9" iPhone
screenshots (1290 × 2796).

---

## 1. Windows

### 1a. Releases and automatic updates (already set up)
Each pushed tag `vX.Y.Z` makes GitHub Actions build `FabricBooks-Setup-X.Y.Z.exe`, check that it starts, and publish it
under **Releases**. Installed copies update themselves from there.

The repository can stay private **only if** the people installing have access; for staff PCs the simplest is to make a
separate **public** repository just for releases. If you want that, tell your developer; otherwise keep it private and
download the installer yourself.

### 1b. 👤 Code signing (strongly recommended)
Without a signature Windows warns *"Windows protected your PC"*, and on PCs with **Smart App Control** (like yours)
the installer is blocked outright. The cheapest option is **Microsoft Artifact Signing** (formerly *Trusted Signing*),
about USD 10 / month:

1. 👤 Create an Azure account at <https://azure.microsoft.com> (needs a card).
2. 👤 In the Azure portal create an **Artifact Signing account**, then complete **Identity validation**
   (an individual needs to be validated with ID; an organisation needs its trade licence). This can take a few days.
3. 👤 Create a **Certificate profile** (type *Public Trust*).
4. 👤 Create an **App registration** (Microsoft Entra ID) with a **client secret**, and give it the role
   *Artifact Signing Certificate Profile Signer* on the signing account.
5. Add these **GitHub secrets** (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `AZURE_TENANT_ID` | Directory (tenant) ID of the app registration |
| `AZURE_CLIENT_ID` | Application (client) ID |
| `AZURE_CLIENT_SECRET` | the client secret value |
| `AZURE_SIGN_ENDPOINT` | the account's endpoint, e.g. `https://weu.codesigning.azure.net` |
| `AZURE_SIGN_ACCOUNT` | signing account name |
| `AZURE_SIGN_PROFILE` | certificate profile name |
| `AZURE_SIGN_PUBLISHER` | the name on the certificate (your legal / trade name) |

The next tag builds a signed installer and a signed app. Nothing else changes.

Alternative: a classic OV/EV code-signing certificate from a certificate authority (USD 200–500 / year). Ask your
developer to switch the configuration in `apps/desktop/electron-builder.config.cjs`.

### 1c. Optional: Microsoft Store
The Microsoft Store signs apps for you (free for individuals). It needs an MSIX package
(`electron-builder --win appx`) and a Partner Center account. Store installs update through the Store, not through
GitHub Releases.

---

## 2. Android — Google Play

### 2a. 👤 Create your upload key (once — keep it forever)
You need Java's `keytool`. It comes with Android Studio; or install **Microsoft Build of OpenJDK 21** from
<https://learn.microsoft.com/java/openjdk/download> (signed by Microsoft). Then:

```powershell
keytool -genkeypair -v -keystore "$HOME\fabricbooks-upload.jks" -alias fabricbooks -keyalg RSA -keysize 2048 -validity 10000
```

It asks for a password and your name/company. **Store the `.jks` file and the password in two safe places**
(for example your password manager and an encrypted USB stick). Never put them in the project folder or on GitHub.

### 2b. Give the key to the cloud build
Turn the key into text:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\fabricbooks-upload.jks")) | Set-Clipboard
```

Add GitHub secrets:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | paste (the clipboard from the command above) |
| `FB_KEYSTORE_PASSWORD` | the keystore password |
| `FB_KEY_ALIAS` | `fabricbooks` |
| `FB_KEY_PASSWORD` | the key password (same as the keystore password unless you chose another) |

Push a tag (`git tag v1.0.0` → `git push origin v1.0.0`) or run **Actions → Android → Run workflow**.
The artifact contains `app-release.apk` (signed, for direct installs) and `app-release.aab` (for Google Play).

### 2c. 👤 Google Play Console
1. Sign up at <https://play.google.com/console> (USD 25 once, identity verification).
   New *personal* accounts must run a **closed test with at least 12 testers for 14 days** before going public;
   an *organisation* account (with a D-U-N-S number) does not.
2. **Create app** → name *FabricBooks*, *App*, *Free*.
3. **App content**: privacy policy URL; **Data safety** (see the answers at the bottom of PRIVACY_POLICY.md);
   **Ads**: no; **Target audience**: 18+; **Content rating** questionnaire (business app → Everyone);
   **Account deletion**: "in the app" and the privacy policy URL.
4. **Store listing**: short and full description, icon, feature graphic, screenshots.
5. **Testing → Internal testing → Create release** → upload `app-release.aab` → add testers' emails → roll out.
6. When happy: **Production → Create release** → promote the same build.
7. Let Google manage the app signing key (**Play App Signing**, the default). Your `.jks` is the *upload* key.

Every new upload needs a higher version code — the build uses the GitHub run number automatically.

**Using Codemagic instead of GitHub for Android:** upload the `.jks` in Codemagic → Team settings → Code signing
identities → Android keystores with the reference name `fabricbooks_keystore`, and (for automatic upload to Play) a
Google Cloud service account JSON as `GCLOUD_SERVICE_ACCOUNT_CREDENTIALS`. The `android-release` workflow in
`codemagic.yaml` does the rest.

---

## 3. iPhone — App Store (built on Codemagic, no Mac needed)

### 3a. 👤 Apple Developer Program
1. Enrol at <https://developer.apple.com/programs/enroll> (USD 99 / year). As a company you need a D-U-N-S number;
   as an individual, your Apple ID with two-factor authentication. Approval takes 1–2 days.
2. In **App Store Connect** (<https://appstoreconnect.apple.com>) → **Apps → +** → New app: platform iOS, name
   *FabricBooks*, bundle ID `ae.fabricbooks.app` (register it first under Certificates, Identifiers & Profiles →
   Identifiers), SKU `fabricbooks`.
3. **Users and Access → Integrations → App Store Connect API → Team keys → +**: name `Codemagic`, access *App Manager*.
   Download the `.p8` file (only possible once) and note the **Issuer ID** and **Key ID**.

### 3b. 👤 Codemagic
1. Sign up at <https://codemagic.io> with your GitHub account (the free tier includes 500 build minutes a month on
   macOS M2). Add the `fabricbooks` repository; Codemagic finds `codemagic.yaml`.
2. **Team settings → Integrations → Developer Portal → Connect**: name it exactly `FabricBooks ASC`, enter the Issuer
   ID, Key ID and upload the `.p8`.
3. **Team settings → Code signing identities → iOS certificates → Generate certificate** (type *Apple Distribution*),
   then **iOS provisioning profiles → Fetch profiles** for `ae.fabricbooks.app` (App Store).
4. **Team settings → Global variables and secrets**: group `fabricbooks` with `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_ANON_KEY` (never the service key).
5. Push a tag (`git tag v1.0.0` → `git push origin v1.0.0`) or press **Start new build** → workflow *iOS – App Store /
   TestFlight*. About 15 minutes later the build appears in TestFlight.

### 3c. 👤 Submit for review
In App Store Connect: screenshots, description, keywords, support URL, privacy policy URL, **App Privacy** answers
(see PRIVACY_POLICY.md), age rating 4+, category *Business* / *Finance*. Under **Sign-in information** give Apple a
demo account (create one in the app with demo data) — reviewers must be able to sign in. Then **Add for review**.

Common review points already handled: account deletion inside the app, no external payment links, works without
sign-in in "this device only" mode, no tracking.

---

## 4. Releasing an update (all platforms)

1. Make the change, run `npm test`.
2. Raise the version with a tag:

```powershell
git tag v1.0.1
```

```powershell
git push origin v1.0.1
```

3. Windows updates itself. Android: upload the new AAB in Play Console (or let Codemagic do it). iPhone: the new build
   arrives in TestFlight; submit it for review.

## 5. What only you can do (checklist)

- [ ] 👤 Supabase project + own email sender (SETUP_GUIDE.md C)
- [ ] 👤 GitHub account and repository (SETUP_GUIDE.md D)
- [ ] 👤 Privacy policy filled in and published on a public page
- [ ] 👤 Windows signing: Azure account, identity validation, certificate profile (≈ USD 10 / month)
- [ ] 👤 Android upload key created and backed up; Google Play account (USD 25)
- [ ] 👤 Apple Developer Program (USD 99 / year), App Store Connect API key, Codemagic account
- [ ] 👤 Store listings, screenshots, content rating and privacy questionnaires
- [ ] 👤 A demo login for Apple's reviewers
