# FabricBooks — Setup guide (Windows, no programming needed)

This guide takes you from "the code is in a folder" to "the app is on my PC and my phone, and they sync".
Copy each command exactly into **PowerShell** (Start menu → type *PowerShell* → open it).

Steps marked **👤 You** need your own account, payment or decision — nobody can do them for you.
Everything else is copy-and-paste.

| Part | What you get | Time |
|---|---|---|
| A | Tools on your PC | 10 min |
| B | Try the app on this PC (no account needed) | 5 min |
| C | Cloud sync with Supabase (free) | 20 min |
| D | Put the code on GitHub (needed for the Windows installer, auto-update and cloud builds) | 15 min |
| E | Windows app | 15 min |
| F | Android app | 20 min |
| G | iPhone app | see STORE_PUBLISHING.md |
| H | Web app / PWA (optional) | 10 min |

---

## A. Tools on your PC

1. **Node.js** (runs the build tools): download the **LTS** "Windows Installer (.msi)" from <https://nodejs.org> and install it with the default options.
2. **Git** (sends the code to GitHub): download from <https://git-scm.com/download/win> and install with the default options.
3. Close PowerShell and open it again, then check both work:

```powershell
node --version
```

```powershell
git --version
```

Both should print a version number. Then go to the project folder and install the app's parts:

```powershell
cd "$HOME\Desktop\business software"
```

```powershell
npm install
```

> **About "Smart App Control"** — this PC has Windows Smart App Control switched on. It blocks programs that are not
> signed with a code-signing certificate. That is why the Windows installer is built on GitHub (part E) and not on this
> PC, and why a signed installer is recommended (see STORE_PUBLISHING.md → Windows). Keep Smart App Control on.

---

## B. Try the app on this PC (no account needed)

```powershell
npm run dev
```

Open <http://localhost:5173> in Edge or Chrome → **Use on this device only** → **Try with demo data**.
You now have the demo company "Al Noor Textiles Trading LLC" with customers, items, bills, payments and a bounced cheque.
Press `Ctrl + C` in PowerShell to stop.

---

## C. Cloud sync with Supabase (phone ↔ PC)

Supabase stores the data online so the PC and phones see the same bills. The free plan is enough to start.

### C1. 👤 Create the project
1. Sign up at <https://supabase.com> → **New project**.
2. Name: `fabricbooks`. Region: **Middle East (UAE)** if offered, otherwise the closest one (for example Mumbai or Frankfurt).
3. Choose a strong database password and keep it in your password manager. FabricBooks never needs it.

### C2. Create the tables and security rules
1. In Supabase open **SQL Editor** → **New query**.
2. Open the file `supabase\migrations\20260101000001_schema.sql` in Notepad, copy everything, paste it into the editor, press **Run**.
3. Do the same, **in this order**, for:
   - `20260101000002_functions.sql`
   - `20260101000003_rls.sql`
   - `20260101000004_owner_rows.sql`
   - `20260101000005_staff_role.sql` (the Admin / Staff roles)

Each should end with "Success. No rows returned".

### C3. Add the two server functions (account deletion, inviting staff)
For each of `delete-account` and `invite-user`:
1. Supabase → **Edge Functions** → **Deploy a new function** → **Via editor**.
2. Name it exactly `delete-account` (then `invite-user`).
3. Replace the example code with the contents of `supabase\functions\delete-account\index.ts` (then `invite-user\index.ts`) and press **Deploy**.

These functions use Supabase's own secret key on the server. You never copy that key anywhere.

### C3b. Optional: reading bills from photos with Claude
"Fill from photo" works without this (it reads clear printed bills on the device). For handwritten bills and any
layout, the app can send the photo to Claude through a third server function:

1. 👤 Create an account at https://platform.claude.com, add a payment method, and create an **API key**
   (Settings → API keys). Each bill read costs roughly a few US cents.
2. Supabase → **Edge Functions** → **Secrets** → add `ANTHROPIC_API_KEY` with that key as the value. Put the key only
   here – never in the app, in `.env` or on GitHub.
3. Deploy the function `read-bill` the same way as above, from `supabase\functions\read-bill\index.ts`.

Without the secret, the app tells the user the cloud reader is not set up and offers to read on the device instead.

### C4. Sign-in settings
1. **Authentication → Sign In / Providers → Email**: keep **Email** on and **Confirm email** on.
2. **Authentication → Emails → Templates → Magic Link**: replace the message body with:

   ```html
   <h2>Your FabricBooks code</h2>
   <p>Enter this code in the app: <strong>{{ .Token }}</strong></p>
   <p>It expires in 1 hour. If you did not ask for it, ignore this email.</p>
   ```

   Do the same for **Confirm signup** (so the sign-up email also shows the code).
3. **Authentication → URL Configuration → Site URL**: put the web app address if you publish it (part H), otherwise leave it.
4. 👤 For real use, set up your own email sender (**Authentication → Emails → SMTP Settings**, for example with Resend, Brevo or
   Zoho Mail). The built-in sender only allows a few emails per hour.

### C5. Connect the app to your project
1. Supabase → **Project Settings → API**. Copy the **Project URL** and the **anon public** key.
   **Never copy the `service_role` key** into the app or send it to anyone.
2. In the project folder, copy the example settings file:

```powershell
Copy-Item apps\web\.env.example apps\web\.env
```

```powershell
notepad apps\web\.env
```

3. Fill in the two lines and save:

```text
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=eyJ...the anon public key...
```

4. Run `npm run dev` again. The sign-in screen now offers **Password**, **Email code** and **Create account**.
   Create your owner account, then create your company (or try the demo).

The `.env` file is never committed to GitHub (it is in `.gitignore`).

---

## D. Put the code on GitHub

GitHub keeps the code, builds the Windows installer and Android app in the cloud, and hosts the updates.

1. 👤 Create a free account at <https://github.com> and a **new private repository** named `fabricbooks` (no README).
2. In PowerShell (replace `YOUR_GITHUB_USERNAME`):

```powershell
git remote add origin https://github.com/YOUR_GITHUB_USERNAME/fabricbooks.git
```

```powershell
git branch -M main
```

```powershell
git push -u origin main
```

   A browser window asks you to sign in to GitHub the first time.
3. Add the app settings as **secrets** (GitHub → your repository → **Settings → Secrets and variables → Actions → New repository secret**):

| Name | Value |
|---|---|
| `VITE_SUPABASE_URL` | the Project URL from C5 |
| `VITE_SUPABASE_ANON_KEY` | the anon public key from C5 |

Every push now runs all the tests automatically (**Actions** tab → *CI*).

---

## E. Windows app (installer + automatic updates)

1. Give the release a version number and send it to GitHub:

```powershell
git tag v1.0.0
```

```powershell
git push origin v1.0.0
```

2. GitHub → **Actions** → *Release Windows* runs for about 10 minutes. It builds the installer, starts it once to check it
   works, and publishes it under **Releases** as `FabricBooks-Setup-1.0.0.exe`.
3. Download and run the installer on each PC. The Excel books are written to `Documents\FabricBooks\Excel`
   (change it in **Settings → Excel**).
4. **Updates**: each time you push a new tag (`v1.0.1`, `v1.1.0`, …), installed copies download the update in the
   background and show *"FabricBooks 1.0.1 is ready – Restart now"*.

> Until the installer is signed (STORE_PUBLISHING.md → Windows), Windows shows *"Windows protected your PC"* — click
> **More info → Run anyway**. On PCs with **Smart App Control** switched on (like this one) an unsigned installer is
> blocked completely, so get it signed before installing on those PCs.

---

## F. Android app

### Quick install on your own phones (APK)
1. GitHub → **Actions** → *Android* → **Run workflow** (or push a tag as in part E).
2. When it finishes, open the run → **Artifacts** → download `android` → unzip.
3. Send `app-debug.apk` to the phone (WhatsApp to yourself, Google Drive or USB) and open it. Allow "install unknown apps" when asked.

For Google Play you need the signed AAB — see STORE_PUBLISHING.md → Android.

### Optional: build on this PC
Install **Android Studio** from <https://developer.android.com/studio> (it brings its own Java), then:

```powershell
npm run android:sync
```

```powershell
npm run android:open
```

In Android Studio: **Build → Generate Signed App Bundle / APK**.

---

## G. iPhone app

Apple only builds iPhone apps on Mac computers, so FabricBooks uses **Codemagic**, which rents a Mac in the cloud.
You need an Apple Developer account (USD 99/year). Follow STORE_PUBLISHING.md → iPhone.

---

## H. Web app / PWA (optional)

The same app runs in any browser and can be installed from Chrome or Edge ("Install app"). One free way to host it:

1. 👤 Sign up at <https://vercel.com> with your GitHub account → **Add New → Project** → import `fabricbooks`.
2. Settings:
   - Build command: `npm run build`
   - Output directory: `apps/web/dist`
   - Environment variables: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, as in part C5.
3. **Deploy**. Put the address it gives you into Supabase → **Authentication → URL Configuration → Site URL**.

---

## Everyday commands

| I want to… | Command |
|---|---|
| run the app on this PC | `npm run dev` |
| check everything still works | `npm test` |
| release a new version | `git tag v1.0.1` then `git push origin v1.0.1` |
| change logo / colours | edit `branding.config.ts` or `assets\logo.svg`, then `npm run icons` |

## If something goes wrong

| Problem | Fix |
|---|---|
| `npm` is not recognised | Close and reopen PowerShell after installing Node.js. |
| Sign-in email has a link but no code | Redo step C4.2. |
| "Cloud sync is not set up in this build" | `apps\web\.env` is missing or wrong (C5), or the GitHub secrets are missing (D3). |
| Phone and PC don't match | Both must be signed in to the same account and company; tap the sync badge (top right) to sync now. |
| Excel file "(updated).xlsx" appears | The book was open in Excel during an update. Close Excel; the next update writes the normal file. |
| Installer blocked by Windows | See the note in part E and STORE_PUBLISHING.md → Windows. |

## What you must do yourself (summary)

- 👤 Supabase account and project (C1), and optionally your own email sender (C4.4).
- 👤 Optional: Claude API key for reading bill photos, stored as a Supabase secret (C3b).
- 👤 GitHub account (D).
- 👤 Windows code-signing certificate, Google Play developer account (USD 25 once), Apple Developer account (USD 99/year), Codemagic account — STORE_PUBLISHING.md.
- 👤 Keep your Android signing key and its passwords safe. If you lose them you can never update the app on Google Play.
