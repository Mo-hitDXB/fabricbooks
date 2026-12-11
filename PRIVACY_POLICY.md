# FabricBooks — Privacy Policy

_Last updated: [DATE]_

This policy explains what the FabricBooks app ("the app") does with information. The app is provided by
**[YOUR COMPANY LEGAL NAME]**, [ADDRESS], United Arab Emirates ("we"). Contact: **[EMAIL]**.

> Fill in the parts in [square brackets] before publishing.

## 1. What the app is for
FabricBooks is a billing, stock and accounting app for businesses. You enter your own business records
(customers, suppliers, items, bills, payments, stock and accounts) to run your business.

## 2. Information the app handles

| Information | Why | Where it is kept |
|---|---|---|
| Your email address (and a password if you choose one) | To sign you in and keep your data separate from other businesses | Our database provider, Supabase. Passwords are stored by Supabase only as a secure hash; the app itself never stores your password. |
| Business records you enter (company details, TRN, customers, suppliers, items, invoices, payments, cheques, bank account names, stock, expenses) | To provide the app's features: invoices, stock, accounts, VAT and tax reports, Excel books | On your device, and — if you sign in — in our database so your devices stay in sync |
| Your logo and signature image (optional) | To print on your invoices | Same as business records |
| Device identifier (a random ID created by the app) and app lock PIN | To keep sync orderly between your devices and to lock the app | On your device only. The PIN is stored only as a salted hash. |
| Basic technical logs (time, error messages) | To keep the service working and secure | Supabase, kept for a limited time |

The app does **not** collect your location, contacts, photos (other than an image you choose for your logo/signature),
advertising IDs or browsing history. There are **no ads and no tracking**, and we do **not** sell or share data for
advertising.

If you use **"This device only"** mode, nothing is sent to us: all data stays on your device.

## 3. Customers' and suppliers' data
The business records you enter may include names, phone numbers, addresses and TRNs of your customers and suppliers.
You decide what to enter. We process this data only on your behalf to provide the app.

## 4. Sharing
We use these service providers to run the app:
- **Supabase** (database, sign-in and file storage) — [region of your Supabase project].
- An email service to send sign-in codes — [name of your SMTP provider].
- **Anthropic** (Claude) — only if you use **Fill from photo** while signed in to cloud sync: the photo of the bill is
  sent to Anthropic to read the text, and the result is returned to the app. The app does not store the photo; Anthropic
  processes it under its commercial terms and does not use it to train its models.

Data is shared only with people you invite to your company in the app, with the permissions of the role you give them
(Admin, Staff, accountant, salesman, warehouse). When you choose **Share** or **WhatsApp**, the app hands the file or message
to the app you pick; what happens next is covered by that app's policy.

**Camera and photos.** The app uses the camera on the **Scan QR** page, to read QR codes and barcodes on your stock
labels (read on your device, never saved or uploaded), and when you choose **Fill from photo** on a bill. A bill photo
is read on your device, or – with cloud sync – sent to Anthropic for reading as described above. Bill photos are not
saved by the app. You can refuse camera access and type the details instead.

**PINs.** Staff PINs for "this device only" use are stored on that device only, as a one-way scrambled value (hash),
never as the PIN itself.

We may disclose information if required by UAE law or a valid legal request.

## 5. Security
Data is sent over encrypted connections (HTTPS). Each business's data is separated by database security rules, so
users only see companies they belong to. Every change is recorded in an audit log. You can lock the app with a PIN.

## 6. How long we keep data
We keep your data while your account is active. UAE law requires businesses to keep accounting and VAT records for
several years (generally at least 5 years) — export a backup or your Excel books before deleting your account.

## 7. Deleting your data
In the app: **Settings → Security & account → Delete my account.** This permanently deletes your login and every company
where you are the only owner, including all records and files on our servers. You are removed from companies you were
invited to. You can also email **[EMAIL]** to ask for deletion. Copies on your own devices are removed when you
uninstall the app or clear its data.

## 8. Your rights
You can access, correct, export (backup and Excel files) and delete your data at any time from the app, or by
contacting us at **[EMAIL]**.

## 9. Children
The app is for businesses and is not directed at children under 18.

## 10. Changes
We will update this page when the policy changes and change the "last updated" date above.

---

### Store questionnaire answers (for your reference — do not publish this part)

**Google Play → Data safety**
- Data collected: *Personal info → Email address* (account management; required unless "this device only");
  *Financial info → Other financial info* (business records; app functionality); *Photos* — yes, if you deploy
  the `read-bill` function: bill photos, app functionality, processed ephemerally, not stored (logo image: *Files and docs*); *App activity / Device IDs* — no.
- Shared with third parties: **No** (service providers are not "sharing").
- Encrypted in transit: **Yes**. Users can request deletion: **Yes** (in-app and by email).

**Apple → App Privacy**
- *Contact info → Email address*: linked to the user, used for app functionality, not for tracking.
- *Financial info → Other financial info*: linked to the user, app functionality, not for tracking.
- *User content → Other user content*: linked to the user, app functionality.
- Tracking: **No**.
