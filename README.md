# Oak Lodge

Oak Lodge is a free building manager for up to three properties per account. Each manager signs in with email and password. The web app works on desktop and mobile. Internet access is required to load and save records.

## First building

1. Create an account. Select **Send verification link**, check your inbox and spam folder, open the latest link and select **Complete verification** if prompted. Return to the app and select **Check verification**. Enter a building name and set floor names, levels and counts carefully. Each building can have up to 80 units. Floor counts and levels are fixed after creation.
2. Select a unit in the map. Edit its label, meter details, current lease or payment status. Save the unit. Use **Add rent record** for a new rate starting in a later month.
3. Add tenants from the unit or **Bulk update**. A move-out month includes that month. A new open stay closes the previous open stay one month before the new arrival. Use the directory to find former tenants.
4. In **Bulk update → Monthly bills**, select the month. Review every unit, including vacancies. A new month creates a row for every visible unit. Custom rent overrides the lease for that bill. Mark all paid changes the draft. Save each tab before moving on. Replacing an existing bill requires a second click.
5. Search the ledger, filter by month or status, and export CSV or PDF. A receipt is available when paid rent has a saved amount and a tenant. Use your browser's print dialog to save a receipt as PDF. Utility amounts are billed separately. The ledger totals show paid rent and all utility charges.
6. Wait for the save confirmation before leaving the form. If another tab saved the same unit, copy your unsaved edits, reload and review the new record before retrying. Sign out on shared devices.

## Add or switch buildings

Existing accounts keep their original building and data. Choose **Add building** on the dashboard and give each property a distinct name. Verify your email first if prompted. Review the floors and unit counts, then choose **Save building**. Creating a building does not copy tenants or bills. There is no self-service building deletion.

Choose **Active building** to switch. Close an open unit and finish bulk edits first. The active building controls the map, directory, ledger, history, receipts and exports. Unit numbers can repeat across buildings. Each tab remembers its selection when browser storage is available. If a building was created in a different tab, reload after saving your work. When prompted, choose the building you want to open. CSV exports retain Building as column ten, followed by rent collected, outstanding rent, installments, meters and the overdue flag.

## Renewals, repairs and expenses

1. Open **Renewal reminders** on the active building. Check past end dates and select a window up to 12 months ahead. **Review renewal** opens the unit. Add the next rate under **Rent records**, starting after the previous period. Running rates have no end date. The list uses the last fixed period per unit and may include former occupancies. Check the tenant before acting.
2. **Download calendar** exports upcoming month-end dates with a seven-day reminder. Import the ICS file into a private calendar. Your calendar controls notifications. Files contain building and unit labels. Changes in the app do not update imported events. Oak Lodge sends no renewal emails or texts.
3. Open **Maintenance & expenses**. Choose the reporting year before entering data. **Add repair** records a whole-building or unit issue, priority, reported date, optional due date, notes and status. Use **Edit repair** to mark it in progress, done or cancelled. Unfinished work stays in the year reported.
4. **Log cost** links a payment to that repair. **Add expense** also works independently. Record actual costs once. Use notes for distinguishing references, leaving out sensitive details. Cross-year expenses can be entered in the payment year with a note mentioning the earlier repair. Linked records must share a year and location. Expenses do not affect tenant rent balances.
5. Filter by month, location, status or search terms. The paid total excludes voided expenses and counts only the latest revision of each expense. Editing or voiding keeps earlier entries under **Entry history**. **Export log CSV** includes the filtered latest entries, including clearly marked voids when selected. Filter by Paid before summing the amount column externally.
6. Each building supports 500 changes per reporting year, including corrections and status changes. The counter shows remaining capacity through the number used. Check before adding many entries. Use **Refresh log** after changes in another tab. Exports are private records. Keep them secure.

## Recording rent and meter bills

1. In **Monthly bills**, choose the month and check each amount. Tick **Electricity meter** or **Water meter** to calculate usage. The previous month supplies the last reading and rate when available. Enter the closing reading and check the preview. For example, 112.625 minus 110.125 at ₹4.55 gives ₹11.38. Untick the meter to enter a manual charge. The included-water setting clears water and garbage charges for that bill.
2. Choose **New meter** to enter its opening and closing readings. This covers the new meter only. If two meters contributed usage, enter the combined amount manually. Editing a past reading leaves later bills unchanged. Review the following month separately.
3. In the ledger choose **Payments** beside the correct tenant and month. Check rent, enter the actual date, amount, method and optional reference, then choose **Record payment**. The app records money received elsewhere. Keep banking details out of references. A unit with a lease but no bill can have the shown rent confirmed with its first payment.
4. Rent of ₹1,000.25 with ₹250.10 received leaves ₹750.15 outstanding. The dashboard shows the current billing month. Ledger totals follow ledger filters across months. Filter by **Partial** to find installments. Receipts show cumulative rent paid and the remaining rent. Utilities are separate. Unknown rent status contributes no balance.
5. Use **Void** and confirm to correct a payment, then enter its replacement. The prior version remains in history. Use distinct references for legitimate identical payments on the same day. Mark all paid skips bills with installments. Void all installments before changing billed rent or removing the bill. Keep exports and receipts private.

## Keeping records

Open a unit to remove a stay or saved bill. Review the confirmation before removing it. A current-month estimate can still appear after its bill is removed. Use **Unit history → View history → Review version** to check previous values. Restoring replaces the whole unit, including any changes made since that version. The version you replace stays available. Reload older tabs before editing. Use a current browser for compressed billing history. Opening a building leaves existing records unchanged. Saved bills can still identify a former tenant.

Under **Account & help**, verified users can submit a private support, privacy or closure request. The latest request replaces the previous one. The person running the Firebase project handles these manually. A request does not automatically delete an account.

## Local development

Use Node 22.12+ or a newer supported LTS, npm, Java 21 and Firebase CLI. Install dependencies with `npm ci`. For isolated development use two terminals.

```sh
firebase emulators:start --only firestore,auth --config firebase.test.json --project demo-oak-lodge
npm run dev -- --mode emulator --host 127.0.0.1
```

Open the address printed by Vite. The emulator uses its own users and records. Run `node scripts/check-rules.mjs` while it is running to test access controls with disposable local users. Run `npm test`, `npm run lint`, `npm audit` and `npm run build` before a release. The release lint configuration covers the public app. Archived private screens and historical maintenance scripts are outside that check.

## License

MIT. You can use, modify and redistribute the software, including commercially. Keep the copyright and license notice. The license covers the code. Your users’ data remains private to your deployment.

## Hosting your own instance

Create a Firebase project with a web app, a Firestore database and Email/Password sign-in. Copy `.env.example` to `.env.local` and fill in the four Firebase web settings before building. Check authorized domains and email action templates in Authentication. If using a custom sender, set VITE_AUTH_EMAIL_FROM to its verified public address before building. This changes only the instructions. Firebase controls delivery. For optional App Check monitoring set VITE_APP_CHECK_SITE_KEY to your own reCAPTCHA Enterprise score key and register your web app and hostnames. Review token metrics before enforcing. The web app needs only Firebase web settings. Keep all administrator credentials out of the browser. Select your own project explicitly. Hosting and Firebase usage are subject to your project's quotas.

```sh
firebase login
npm run build
firebase deploy --project YOUR_PROJECT --only firestore:rules,firestore:indexes
firebase hosting:channel:deploy review --project YOUR_PROJECT --expires 1d
firebase hosting:clone YOUR_SITE:review YOUR_SITE:live
```

Review the preview before running the last command. The preview uses the configured database. Use a separate staging project for routine testing. Read [operations and data model](docs/OPERATIONS.md) for release checks and recovery.

## Additional release checks

Run `node scripts/check-horizon.mjs` for offline capacity estimates and a five-year restore simulation. See [storage and upgrade notes](docs/OPERATIONS.md) before deploying or rolling back.

With Node 24+, Java 21 and Firebase CLI, launch the 120-account test in its own disposable session. It requires the demo project and loopback emulator endpoints. The test covers simulated email verification, bulk billing, simultaneous payments, cross-account denial, conflicting edits and reloaded history. Local timings measure this computer and emulator.

```sh
firebase emulators:exec --project demo-oak-lodge --only firestore,auth --config firebase.test.json "node scripts/check-load.mjs"
npm run build
node scripts/check-ad-boundary.mjs
```

Read [public content guidance](docs/PUBLIC-CONTENT.md) before planning sponsorships or advertising. The private app stays ad-free.
