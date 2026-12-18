# Operations and data model

The application uses React, Vite, Firebase Authentication, Firestore and Firebase Hosting. The service worker caches the app shell and static files. The database needs a connection. Unsaved forms do not survive a reload.

## What gets stored

- `users/{uid}` contains a display name, email and creation time.
- `buildings/{buildingId}` contains owner ID, name, shape, creation time and the allowed unit IDs. Creation writes this document and all units in one batch. The rules check the owner and membership against the final parent state with getAfter.
- `buildings/{buildingId}/units/{unitId}` stores floor and unit information, meter details, stays, rent cycles and monthly records. A unit can store 80 stays, 240 cycles and 240 bills. Monitor document size. Older building IDs are loaded through the owner query.
- A month key is YYYY-MM. Stays and rates include their last month. Enter rupees with up to two decimals. Saved monthly rent, including zero, takes precedence over the lease. Newly billed tenant names are retained when present. For older bills missing a name, the app looks up the stay covering the month. An unbilled current-month estimate appears as unknown. Changing the unit label changes the label used on reports.
- The ledger and charts are views computed from unit documents. A transaction compares every edited unit with what the editor originally loaded before writing. A conflict rejects the whole save. Two editors changing different fields on the same unit may still need to reconcile.
- Existing monthly records need no migration. A paid flag without installments counts once at saved rent or lease fallback. Unpaid and overdue owe rent. Unknown is excluded. Optional payments store a random ID, date, method, amount and optional reference. Partial is derived in integer paise. Stored status stays unpaid or overdue until settlement. The paymentBaseStatus field allows corrections. The limit is 24 payments per unit per month.
- Optional meters.elec and meters.water hold previous, current, rate, replacement, usage and charge. Subtract readings in thousandths, multiply by the rate in paise and round once to nearest paise, half up. Existing amount fields remain readable. Refresh old tabs before editing. Earlier clients cannot reconcile installments and may edit derived fields. After new entries exist use a forward fix or a billing-aware release for rollback.
- Rules enforce ownership and unit shape. Arithmetic checks run in the app. An owner can change their own records. Receipts are owner statements. Each save adds a full previous unit to history. Review actual storage and transfer before scaling. Run `node scripts/check-quota.cjs` for sensitivity estimates and consult [Firestore limits](https://firebase.google.com/docs/firestore/quotas).
- Security rules restrict account access. Database administrators can access project data. A CSV contains private details and is only a filtered report. Keep exports private.

## Multiple buildings

Keep existing paths. Verified creation supports the account UID and two reserved IDs formed by prefixing the UID with `~2~` or `~3~`. The UI counts older imported buildings toward the three-building limit. Rules bound new writes to those three IDs. Imported IDs outside those slots remain accessible and are not counted by rules. Reserve those prefixes for buildings when using custom Auth UIDs. Check for collisions before adopting this release. Restrict administration and never reuse UIDs.

The app fetches the owner list, checks the per-tab selection against it, and reads only the selected unit collection. Avoid first-result selection for accounts with multiple buildings. Never use a unit ID alone to identify a bill or a history record. Invalidate old views on selection changes. After expanding to multiple buildings, roll back to a picker-aware release or restrict new creation while keeping reads and edits available. Ensure backup coverage of every building and review your quota before expanding the building count.

## Release and recovery

1. Record the current hosting version and deployed rules. Before any migration, export the affected documents with their IDs and timestamps. Store exports outside distribution folders. Verify hashes and counts and test recovery in an isolated project.
2. Test account creation, invalid and valid floor layouts, single and bulk editing, two months including zero rent, sign-out and reload. Check that stale saves fail and cross-account reads and writes are denied. Verify downloads, print layout, mobile controls and the deployed asset names.
3. When releasing, deploy compatible rules before the client that needs them. Promote the preview and verify the live site. In a regression, roll Hosting back to the recorded good release in the Firebase console. Hosting rollback leaves data and rules unchanged. Restore compatible rules separately if necessary.
4. For suspected missing data, verify the account, selected month, ledger filters and database permissions first. Compare document IDs, update times and amounts with the backup. Restore only verified missing records after testing on a copy. Preserve newer edits. Never seed over an existing database.

## Version recovery and support

Every successful unit save in this client adds the prior unit to its history subcollection in the same transaction. Versions are queried ten at a time. Clients cannot edit or delete a saved version. These are owner-provided recovery copies. They are unsuitable as a tamper-proof audit log. A modified client or administrator can bypass application behavior. Older clients should reload. Back up the entire database independently, including nested collections and support requests.

In the Firebase console, restrict project administration to trusted operators. Review support/{uid} regularly. Each verified account can store one latest request, limited to 1,500 characters and one change per minute. Check the matching Firebase Auth identity, verify the requester before disclosing records, and handle requests manually. Disable access before an approved closure. Plan deletion separately for nested records, versions, backups, exports and the Auth identity. There is no automatic data expiry or external email delivery for requests.

An installation needs a privacy notice and contact process appropriate to its operator. Maintain a separate recovery key, an encrypted off-device copy and a tested restoration procedure. A Firestore export does not recreate Auth credentials. Budget for additional history writes, document reads, storage and provider limits. Each unit currently accepts 240 monthly bills, 240 rent cycles and 80 stays. Plan archival and migration before these limits, or the database document size limit, are reached.

## Free-tier planning

Run `node scripts/check-quota.cjs` to compare illustrative workloads. Adjust the building mix, visits, version count, average record sizes, downloads and update frequency to your own traffic. It runs offline. Check actual usage against [Firestore quotas](https://firebase.google.com/docs/firestore/quotas), [Hosting limits](https://firebase.google.com/docs/hosting/usage-quotas-pricing) and [Authentication limits](https://firebase.google.com/docs/auth/limits). A successful emulator run cannot establish production capacity. Reserve headroom for retries, support, new users, backup reads and administrative recovery writes.

The supplied index configuration excludes two large maps that the app reads as part of whole documents. It keeps per-unit history ordering and adds a collection group index on the server timestamp for operators who back up immutable versions incrementally. Review existing queries before changing indexes. No expiry policy is configured.

For an independent backup, start from a complete snapshot. Refresh editable records, read new history with a time overlap, deduplicate by document path, verify total counts at a single server timestamp and retain self-contained encrypted snapshots. After administrative changes to history or the nested schema, take a new full baseline. Protect the key separately. Test restores with fictional records in an isolated database. Restore accounts, buildings and current units before older versions if daily writes are limited. Skip existing documents unless separately reviewed. Windows operator tooling, scheduled jobs, recovery keys and private data are excluded from this public source package.
