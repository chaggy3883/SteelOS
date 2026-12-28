# SteelOS Backend Migration Plan

Status: plan only (2026-12-28). No code, schema, or dependency has been changed.
Written against `beta` at `d55b4b7`.

Goal: move SteelOS out of the browser and onto a self-hosted server so several
companies can use it in a beta. Postgres, an API that does the login and
permission checks, files on disk, Docker Compose on Ubuntu. The screens keep
calling `db.entities.X.list()` and the rest exactly as they do now.

---

## 1. The short version

- **The swap point already exists.** 294 files call `db`, and every call is
  already async. `src/api/apiClient.js` decides what `db` is. Point it at an
  HTTP client with the same methods and most screens don't change.
- **The hard part is security, not storage.** Today the browser decides who you
  are, which company you see, and what you can do. All of that moves to the
  server. Passwords are plaintext, and PIN checks run in the browser.
- **Company isolation is enforced twice**: by the API, and by Postgres
  row-level security, so one missed check in code does not leak data.
- **One table per entity, with a JSON column to start.** It matches how the app
  saves data now. Money, payroll, and shop-floor tables get real typed columns
  before real companies use them.
- **npm audit: 2 critical, 15 high.** `npm audit fix` clears 14 of the 17.
  The other 3 (`zod`, `xlsx`, `react-router`) each need a decision (section 9).
- **No outside company's real data goes in until Phase 6 passes.**

### Correction to the starting point

The main database is no longer in localStorage. It moved to IndexedDB, with
localStorage left as a fallback. Files are in **11** separate IndexedDB stores,
not only `pdfBlobStore.js`. The plan covers all of them.

`MIGRATION_ANALYSIS.md` (Supabase, Phase 1) is still useful as a map of the
entities, but this plan replaces its direction. Its count of 63 unscoped
entities is out of date; that was fixed on 2026-09-11.

---

## 2. Where things are today

| Area | Today | File |
|---|---|---|
| Data client | `db.entities`, `db.auth`, `db.users`, `db.integrations` | `src/api/apiClient.js` |
| Logic behind it | Tenant filter, audit log, write rules, login | `src/api/localData.js` |
| Storage | One JSON document in IndexedDB `steelos_database`, all in memory | `src/api/dbPersistence.js` |
| Files | 11 IndexedDB stores | `src/lib/*Store.js` (section 7) |
| Session | `steelos_auth_state` in localStorage, editable by the user | `localData.js`, `tenantContext.js` |
| Customer/vendor portal | Separate session, password compared in the browser | `src/lib/portalAuth.js` |
| Entities | 185 registered, 175 company-scoped | `apiClient.js`, `TENANT_SCOPED_ENTITIES` |
| Local data | 10,559 rows, 4.9 MB. Over half of the rows are AuditLog | `db.json` |

### Problems the move has to fix, not copy

1. **Plaintext secrets.** `User.password`, `Customer`/`Vendor.portal_password`,
   and `User.security_pin` are plaintext. `pin_encrypted`, bank account numbers,
   and `ApiTokenVault.encrypted_secret_key` are reversible scrambling, not
   encryption.
2. **The default kiosk PIN is the last 4 of the employee's SSN.** Anyone who has
   seen that person's paperwork can clock in as them.
3. **Some auth functions let anyone in.** `verifyOtp` signs in any email without
   checking a code. `resetPassword` changes any password by email alone.
   `loginWithProvider` signs in the first user. `register` accepts any role the
   caller sends. `inviteUser` sets a fixed default password. None of these can
   be ported as written.
4. **Five entities that hold company data are not scoped at all**:
   `change_orders`, `shop_sequences`, `purchase_orders`, `payable_invoices`,
   and `Contact` (`Contact` and `payable_invoices` look unused or nearly so).
   Their existing rows have no `company_id`. The build check misses them because
   it only looks at schema files that declare `company_id`; four have no schema
   file.
5. **`Company` is readable in full by every session.** Every tenant could see
   the customer list.
6. **Scoping fails open.** With no company resolved, an ordinary session sees
   every row.
7. **Kiosk login downloads employee records and checks the PIN in the browser**
   (`EmployeeCenter.jsx`, `HumanResources.jsx`). It also matches on
   `employee_number` without a company, so two companies' employee #101 collide.
8. **Numbers are picked in the browser.** Next project number, piece serial, and
   similar are "highest one I can see, plus 1". Two people at once get the same
   number.
9. **`/__db-sync` reads and writes the whole database with no login.** It only
   runs under `vite dev`, so the dev server must never be the deployed server.

---

## 3. Target setup

```
Browser ──HTTPS──> Caddy ──┬── the built React app (static files)
                           └── /api ──> API (Node) ──┬── Postgres
                                                     ├── files on disk
                                                     └── AI provider (optional)
```

- **One web address for app and API.** No cross-site cookies, no CORS.
- **Only Caddy is reachable from outside.** Postgres and the API have no
  published ports.
- **HTTPS from day one.** Tablet camera scanning needs it, and so do secure
  cookies.
- **API in JavaScript on Node LTS.** The pure rule files in `src/lib`
  (`workSchedules.js`, `pieceIdentity.js`, `materialCatalogRoles.js`,
  `modulePacks.js`, station rules) can then run on the server unchanged, so the
  screen and the server can't disagree.

### Libraries that need your OK before Phase 1

| Library | For | Without it |
|---|---|---|
| `fastify` | API server, request validation | Hand-written HTTP routing |
| `@fastify/multipart` | Streaming large drawing uploads | Hand-written upload parsing |
| `pg` | Postgres driver | None practical |

Password hashing uses Node's built-in `crypto` (scrypt), so no library is
needed. Migrations are plain numbered `.sql` files with a small runner. Tests
use Node's built-in test runner. These go in a separate `server/package.json`,
so the web app's dependencies don't grow.

---

## 4. Keeping the UI's data calls stable

### What stays exactly the same

`list(sort, limit)`, `get(id)`, `filter(filters, sort, limit)`, `create`,
`update`, `delete`, `deleteMany`, `updateMany`, `bulkCreate`, `bulkUpdate`, plus
the `db.auth`, `db.users`, and `db.integrations.Core` methods that survive
section 6.

A new `src/api/httpData.js` provides the same functions as `localData.js`.
`apiClient.js` picks one by a build setting, `VITE_DATA_BACKEND=local|server`.
Local mode stays until Phase 7, so the demo keeps working and any screen can be
compared side by side.

### Behavior the server must match

These are easy to miss, and screens depend on them. Each one gets a test that
runs against **both** backends.

| Behavior today | Server must |
|---|---|
| `list`/`filter` default limit is 100, newest first | Use the same defaults |
| `filter` supports exact match and `$in` only | Accept only those, reject the rest |
| A filter for a missing field does not match `null` | Treat missing and `null` as different |
| Nulls sort last in both directions | `NULLS LAST` always |
| Numbers sort as numbers, everything else as text | Sort by JSON type, not all as text |
| `get` returns `null` when not found or another company's | Return `null`, not an error |
| `create`/`update` return the full saved record | Same |
| `update` merges only the fields sent | Same. Merge at the top level only |
| Error text is shown to the user in toasts | Return the same messages |
| 401 from `me()` carries `status` and `reason` | Same shape |

Permission errors are new to many screens. Nearly 900 read calls can now return
"not allowed", so the client treats a denied **list** as a clear error state,
not an empty table that looks like real data.

### The few places that do need UI edits

- `AuthContext.jsx`, `tenantContext.js`, `materialCatalogWrites.js`: read the
  session synchronously from localStorage. They switch to a session kept in
  memory, filled from `/api/auth/me` before the app renders.
- `main.jsx`: skips the IndexedDB and `db.json` startup in server mode.
- `EmployeeCenter.jsx`, `HumanResources.jsx`, `terminalSession.js`: PIN checks
  and lockout move to the server.
- `portalAuth.js` and the portal pages: a server login.
- `CRM.jsx`, `Accounting.jsx`, `UserManagement.jsx`: password fields become
  "set password"/"send invite" and are never read back.
- `BidDetail.jsx`, `ProjectDetail.jsx`: numbering moves to the server.
- `BlueprintTakeoff.jsx`: uses `flushDbPersistence`; becomes "wait for saves".

### Speed

Today the whole database is in memory, so a page making 15 calls is instant.
Over a network it isn't. About 200 calls ask for 1,000 to 20,000 rows.

1. Calls made in the same tick are sent as one `/api/batch` request. No screen
   changes needed.
2. Compression on, and indexes on `company_id` plus the common filter fields.
3. Log slow requests from Phase 2, then fix the worst pages with real numbers.
4. Loops that save one row at a time move to the existing `bulkCreate` and
   `bulkUpdate`.

---

## 5. Database

### Approach: one table per entity, JSON first, typed where it counts

Every table starts with the same shape:

```sql
CREATE TABLE piece_mark (
  company_id   text        NOT NULL REFERENCES company(id),
  id           text        NOT NULL,
  created_date timestamptz NOT NULL DEFAULT now(),
  updated_date timestamptz NOT NULL DEFAULT now(),
  version      integer     NOT NULL DEFAULT 1,
  data         jsonb       NOT NULL,
  PRIMARY KEY (company_id, id)
);
```

Why not fully typed tables on day one: there are 185 entities, and the schema
docs are known to be wrong in both directions (fields saved but not documented,
and documented but never saved). Typing them all first means guessing, and a
wrong guess loses data silently. Why not JSON forever: money and payroll need
real types and constraints.

IDs stay `text`. Existing ones like `company-hancock` and the catalog IDs are
not UUIDs, and other records point at them.

### Typed columns, in this order, before real data

1. **Identity**: `Company`, `User`, `employees`, `CustomRole`. Logins and
   sessions get new tables that the entity API can't reach.
2. **Money and payroll**: `Payroll*`, `PayPeriod`, `Timecard`, `TimeEntry`,
   `VendorBill`, `InvoiceReceivable`, `Payment`, `SovLine`,
   `JobCostLedgerEntry`, bank and ACH tables. Amounts are `numeric`, never
   floating point.
3. **Shop floor**: `PieceMark`, `pieces`, `station_logs`, `qa_inspections`,
   `loads`, `load_items`, `inventory_transactions`.
4. **Work schedules**: `WorkSchedule`, `WeekSchedule`, `attendance_punches`,
   since HR uses them as proof.

The API folds typed columns back into the same flat record, so screens can't
tell which fields have been promoted. Everything else can stay JSON for beta.

### Rules that move into the server

Each runs in the same transaction as the save, so nothing can get around it.

| Rule today (`localData.js`) | On the server |
|---|---|
| `enforcePaintStationLock` (station inspection gates) | API, reusing the same module |
| `enforceWeekScheduleLock` (locked schedule days) | API. "Today" uses the **company's** time zone, not the server's or the browser's |
| `enforceMaterialCatalogWrite` | API permission check |
| AuditLog and `inventory_transactions` can't be edited | API, and the database role has no UPDATE or DELETE on them |
| `stampPieceIdentity` (QR/serial never reused) | Per-company counter row, plus a unique constraint |
| Audit trail | Written by the server using the server's session, in the same transaction. Secret-looking fields still excluded |
| Audit cleanup after 365 days | Nightly job, run by a separate database role |

Browser code currently calls `AuditLog.create()` itself in places. On the server
those entries keep their notes, but who, when, and which company always come from
the session.

### Two people editing at once

Today the last save wins. The `version` column goes up on each save. For
payroll, bids, schedules, and invoices, a save based on an old version is
refused with "someone else changed this, reload". Other entities keep
last-save-wins at field level.

### Work that must be all-or-nothing

Some actions make many saves in a row, and a dropped connection would leave them
half done. These become single server actions: posting payroll, turning a won bid
into a project, importing detailer pieces, receiving a PO, and closing a month.

### Standard steel catalog

About 4,300 rows that every company sees. Store it **once** as a shared
read-only catalog, with each company's changes and deletions on top. This is
what the app does now, so nothing changes on screen.

### Cleanup to settle on the way

- Leave out the unused entities `demo_requests`, `Contact`, and
  `UserDashboardConfig` once you agree.
- `purchase_orders` is saved in two different shapes by two pages. It stays JSON
  until one shape is chosen.
- `VendorPricingLink.vendor_id` actually points at a `Customer`. Don't add a
  foreign key from the name alone.

---

## 6. Login, permissions, company isolation

### Login

- **Office users**: email and password, hashed with scrypt. The browser gets a
  random session token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Only a
  hash of it is stored, so sessions can be ended instantly from the server.
- **No open sign-up in beta.** Your team creates a company. Its admin invites
  users with a one-time link that expires. The same link type handles password
  resets.
- **Kiosk tablets**: an admin registers each tablet to one company once. After
  that, employees enter number and PIN on it. The PIN is checked on the server,
  and lockout counts per tablet **and** per employee. PIN sessions are short and
  can reach only shop-floor and own-record functions.
- **PINs stop being the SSN.** Everyone gets a new PIN at import. PINs are only 4
  digits, so hashing alone is weak protection; the registered tablet and the
  lockout are what matter.
- **Customer/vendor portal**: a separate login and session type. It can reach
  only a short list of portal endpoints, never the entity API.
- **Super admin**: requires a second factor before beta. Opening a company
  ("Log into Instance") is a server action with a reason, a time limit, and an
  audit entry the company can see.
- **Requests that change data** also check the `Origin` header.
- Terminating an employee ends their sessions in the same transaction.

### Permissions

Hiding a button is not protection, so every request passes these on the server,
in order:

1. Valid session.
2. The company, from the session only. A `company_id` sent by the browser that
   doesn't match is refused.
3. The company's plan includes the module (`hasModule`).
4. The user's roles allow read, create, update, or delete on that entity.
5. Field rules for sensitive data.
6. Business rules from section 5.

**A policy table is the biggest single piece of work here.** The app's roles say
which *pages* a person can open, not which *data* they can use, and those don't
line up. A shop page reads `employees` for names, which must not give the shop
floor pay rates. Every entity gets an entry. **An entity with no entry is
refused**, and a build check fails if one is missing.

To write that table from facts, a recorder on a test server with demo data logs
which role uses which entity on which page. It is never used with real data, and
refusing is the default everywhere else.

Sensitive fields:

| Data | Who can read it |
|---|---|
| Password and PIN hashes | Nobody. Not returned by any endpoint |
| SSN last 4, bank accounts | HR/payroll roles, masked by default, each full view logged |
| Pay rates | HR/payroll roles |
| Third-party API keys | Nobody. Write-only, used by the server |

SSN digits, bank numbers, and API keys are encrypted with a key kept outside the
database, so a stolen database backup doesn't reveal them.

Roles can't be used to climb: a company admin can't grant `super_admin`, move a
user to another company, or edit their own roles through a general `update`.

### Company isolation

One shared database, a `company_id` on every row, and **Postgres row-level
security (RLS)** underneath the API.

```sql
ALTER TABLE piece_mark ENABLE ROW LEVEL SECURITY;
ALTER TABLE piece_mark FORCE  ROW LEVEL SECURITY;
CREATE POLICY company_only ON piece_mark
  USING      (company_id = current_setting('app.company_id', true))
  WITH CHECK (company_id = current_setting('app.company_id', true));
```

- The API sets `app.company_id` with `SET LOCAL` inside a transaction for each
  request. `SET LOCAL` ends with the transaction, so a reused connection can't
  carry one company into the next request.
- If it isn't set, the query returns **nothing**. Today's "fails open" is gone.
- The API's database user doesn't own the tables and can't bypass RLS.
  Migrations use a different user.
- Links between tables include the company, e.g.
  `FOREIGN KEY (company_id, project_id)`, so a record can't point at another
  company's project.
- "Not yours" and "doesn't exist" look the same to the caller.
- File paths, exports, search, background jobs, counters, and the live-update
  channel follow the same rule. These are where isolation usually leaks.
- Cross-company platform numbers for super admin come from a few fixed summary
  queries, not open access.

Why not a database per company: stronger separation, but every migration,
backup, and connection pool is multiplied by the number of companies. That's a
lot for one person to run. The API gets its connection from the session, so a
company that insists on its own server can be given its own copy of the stack.

**The test that matters most**: a script creates two companies, then tries every
entity and every method, plus files and server actions, as company A against
company B's IDs. It runs on every build and must show zero crossings. New
entities are included automatically.

---

## 7. Files

### Everything that moves

| Store | Holds |
|---|---|
| `uploadedFileStore` | Everything through `Core.UploadFile` |
| `documentBlobStore` | Project files, contracts |
| `pdfBlobStore` | Takeoff PDFs, some HR documents |
| `shopDrawingBlobStore` | Shop drawings and revisions |
| `pieceMarkDocumentStore` | Piece and part drawings |
| `cncFileStore` | CNC files |
| `detailerImportBlobStore` | Detailer import files |
| `mtrDocumentStore` | Mill test reports |
| `inspectionDocumentStore` | Inspection and rigging documents |
| `hiringDocumentStore` | Hiring documents |
| `disciplinaryDocumentStore` | Signed disciplinary forms |

Also files saved as text **inside records**: the HR document scans in
`employee_documents.file_uri` (licenses, SSN cards), `loads.bol_pdf_data_uri`,
letterheads, logos, and login slideshow images. The HR scans come first because
of what they are.

### How

- Path on disk: `/srv/steelos/files/<company_id>/<yyyy>/<mm>/<random id>`. The
  user's file name is only stored in the database and never becomes a path.
- A `file_object` table holds company, name, type, size, SHA-256, who uploaded
  it, and which record it belongs to. RLS applies.
- **Every download goes through the API**, which checks the session, the
  company, and the permission of the *record the file belongs to*. An HR scan
  needs HR access. The web server never serves the folder directly.
- Uploads stream to a temp file, then are renamed into place, so a dropped
  upload never looks complete. Default limit 500 MB, set by config.
- Files are sent with `nosniff`, and anything that isn't a PDF or an image
  downloads instead of opening. An uploaded HTML or SVG file must not run inside
  SteelOS.
- PDF downloads support range requests, so a large drawing set shows page 1
  without loading all of it.

**Screens don't change.** The 11 store files keep their function names and call
one shared `fileClient.js`. `steelos-upload:<id>` references stay valid. "Get
URL" functions still return a temporary browser URL.

Deleting marks the file, and a nightly job removes it 30 days later. Backups
need that gap so the database and files match.

---

## 8. Deployment: Docker Compose on Ubuntu

Ubuntu Server 24.04 LTS.

| Service | Job | Reachable from |
|---|---|---|
| `caddy` | HTTPS certificates, serves the built app, passes `/api` on | Internet (80, 443) |
| `api` | Login, permissions, data, files | `caddy` only |
| `db` | Postgres 17, version pinned | `api` and `backup` only |
| `migrate` | Applies new `.sql` files, then exits; `api` waits for it | Not reachable |
| `backup` | Nightly database dump and file copy, off the server | Not reachable |

- **Docker skips the Ubuntu firewall.** A published port is open even when `ufw`
  says it's closed. So `db` and `api` publish none.
- Containers run as a normal user, not root. Data lives in `/srv/steelos`, not
  inside containers.
- Passwords and the encryption key are in files on the server, never in git or
  in `VITE_` settings. Anything named `VITE_` is readable by every visitor.
- Two copies of the stack: **staging** with demo data, and **beta**. Every
  change goes to staging first.
- `/api/health` checks the database and free disk space. An outside monitor
  watches it.
- Logs rotate, and never contain passwords, PINs, tokens, or request bodies.
- Update: build, back up, migrate, restart, health check. Migrations only add
  things during beta, so the previous version still runs if you need to go back.

**Backups**: nightly to begin with, so the worst case is losing a day. Before
companies depend on it, turn on Postgres WAL archiving to cut that to minutes.
Backups are encrypted, kept off the server, and **restored as a test every
month**. The encryption key is stored separately; without it the encrypted
fields in a backup can't be read.

---

## 9. npm audit: high and critical

Run on 2026-12-28: 29 issues — **2 critical, 15 high**, 11 moderate, 1 low.
Fixes below were tried on a copy of `package.json` and the lock file. The project
itself wasn't changed, and the app has **not** been built or tested with them.

### Fixed by plain `npm audit fix` (lock file only, no major versions)

| Package | Level | From → to | Where it's used |
|---|---|---|---|
| `vite` | Critical | 6.4.1 → 6.4.6 | Dev server and build |
| `cross-spawn` | Critical | 7.0.6 → 7.1.2 | ESLint, and `cross-env` under `drei` |
| `rollup` | High | 4.57.1 → 4.71.1 | Build |
| `postcss` | High | 8.5.6 → 8.5.35 | Build |
| `nanoid` | High | 3.3.11 → 3.3.20 | Build |
| `source-map-js` | High | 1.2.1 → 1.3.0 | Build |
| `browserslist` | High | 4.28.1 → 4.30.0 | Build |
| `picomatch` | High | 2.3.1, 4.0.3 → 2.3.2, 4.0.7 | Build |
| `flatted` | High | 3.3.3 → 3.6.1 | ESLint |
| `js-yaml` | High | 4.1.1 → 4.3.3 | ESLint |
| `minimatch` | High | 3.1.2 → 3.1.5 | ESLint |
| `brace-expansion` | High | 1.1.12 → 1.1.22 | ESLint |
| `dompurify` | High | 3.3.1 → 3.5.2 | **In the app**, through `jspdf` |
| `lodash` | High | 4.17.23 → 4.18.1 | **In the app**, through `recharts` |

Most of these are build tools and never reach a user's browser. They still
matter, because they run on your PC and on the build server. Until `vite` is
updated, don't run the dev server with `--host` or on a shared network.

### Not fixed by `npm audit fix`

| Package | Level | Fix | Recommendation |
|---|---|---|---|
| `zod` 3.25.76 | High | 4.6.7, a major version | **Remove it.** Nothing in `src` imports it |
| `xlsx` 0.18.5 | High | None on npm. SheetJS publishes 0.20.2+ only from its own site | **Move to the SheetJS build**, pinned by exact version with a copy kept in the repo. Used by 32 files, so replacing it is a bigger job. The risk is in *reading* files (catalog import and takeoff sizes), not in writing exports. Until then, cap import file size |
| `react-router` 6.30.3 | High | 7.18.8, a major version | **Upgrade in its own change.** The high one is a slow-URL problem in the user's own browser, so it's low risk to the server. Meanwhile, allow only plain in-app paths in the login `?redirect=` value |

`npm audit fix --force` would make the major upgrades all at once. Don't use it.

### Unused packages

Removing `zod`, `lodash` (as a direct dependency), `moment`, `react-quill`,
`@hookform/resolvers`, and the two Stripe packages, then running the fix, leaves
only `xlsx` and `react-router`. `@supabase/supabase-js` is imported only by
`src/lib/supabase.js`, which nothing uses; remove both. Confirm Stripe isn't
planned first. Don't remove `html2canvas` just because nothing imports it;
check `jspdf` first, which can load it itself.

### Order

1. `npm audit fix`, build, lint, and click through PDF export, charts, and takeoff.
2. Remove unused packages.
3. `xlsx`, then test every import and a few exports.
4. `react-router` 7, on its own.
5. After that, the build fails on any new high or critical issue.

---

## 10. Phases

Sizes compare the phases to each other: S, M, L, XL. Each phase ends with
something that can be checked.

### Phase 0 — Clean start (S)
- Section 9, steps 1 to 3.
- Decisions from section 12.
- Add `company_id` to the unscoped entities, and make the build check catch
  registered entities with no schema file.
- Write the behavior tests from section 4 against today's `localData.js`.

**Done when**: no critical issues, the only high left is `react-router`, and the
tests pass on the current app.

### Phase 1 — Server skeleton (M)
- `server/` folder, Compose file, Postgres, migration runner, health check.
- Company, user, session, and login tables. Office login, invite, reset.
- RLS and the two-company test, from the first table on.

**Done when**: a fresh Ubuntu machine goes from clone to working HTTPS login by
following the written steps.

### Phase 2 — Data API and permissions (XL)
- All entity tables in the JSON shape, generated from the registry.
- The entity endpoints, batching, and `httpData.js` behind the build setting.
- The recorder, then the policy table, then refuse-by-default.
- Server-side audit log, business rules, and number counters.

**Done when**: the behavior tests pass on both backends, the two-company test
shows zero crossings, and every built-in role can do its normal day on staging.

### Phase 3 — Files (M)
- File storage and endpoints. Point all 11 stores at it.
- Move files stored inside records.

**Done when**: a file uploaded on one computer opens on another, and company B
gets nothing with company A's file ID.

### Phase 4 — Kiosk, portal, AI (M)
- Tablet registration, server PIN login, new PINs, lockout.
- Portal login and its own endpoints.
- `InvokeLLM` through the server with keys kept there. It must say when AI isn't
  set up. Today it returns the prompt back as if it were an answer. AI output is
  still reviewed by a person before it saves.

**Done when**: no login or PIN check happens in the browser, and no response
contains a password, PIN, or key.

### Phase 5 — Typed tables and all-or-nothing actions (L)
- Typed columns for the groups in section 5.
- Server actions for payroll posting, won bid to project, imports, receiving,
  and month close.
- "Someone else changed this" checks.

**Done when**: payroll and job-cost totals match the old app to the cent on the
same data, and killing the server mid-post leaves nothing half saved.

### Phase 6 — Hardening and Hancock trial (M)
- Off-site backups and a full restore onto a different machine.
- Outside security review, or at minimum a full review of auth, permissions,
  files, and isolation.
- Second factor for super admin, rate limits, monitoring.
- Load test with several companies' worth of data.
- Move Hancock's data (section 11) and run it as the first real company.

**Done when**: a restore has been timed and works, the review has no open high
findings, and Hancock has run on it through at least one full payroll cycle.

### Phase 7 — Beta companies (M, ongoing)
- Add companies one at a time through the existing onboarding checklist.
- Written terms: beta status, backups, who owns the data, how to get it out.
- Export of one company's data, and deletion on request.
- Remove local mode, the IndexedDB code, and `/__db-sync` from the beta build.

**Done when**: a second company is live, and has never seen another's data.

**Must be in this order**: 1 → 2 → 3/4 → 5 → 6 → 7. Phases 3 and 4 can overlap.
If time runs short, cut modules from the beta, not Phase 6.

---

## 11. Moving existing data

- Data lives in **each browser**. `db.json` covers records on the dev PC. Files
  exist only in the browser where they were uploaded.
- An "Export this browser" button packs the records and all 11 file stores into
  one file. The importer reads it on the server.
- The importer is safe to run twice, handles one company at a time, does a dry
  run first, and reports counts, missing files, and broken links.
- **Not imported**: passwords, PINs, sessions, old demo companies, and stored API
  keys. Users get invites; employees get new PINs.
- Records with no `company_id` go on a list for a person to assign. Never guess.
- Old audit entries come in marked "imported", since a browser could have edited
  them.
- Check afterward: row counts per entity, payroll and job-cost totals, and a
  sample of files by SHA-256.
- Keep the old browser data untouched and read-only for a set period. Don't enter
  data in both.

---

## 12. Decisions needed from you

| # | Question | Recommendation |
|---|---|---|
| 1 | OK to add `fastify`, `@fastify/multipart`, `pg` on the server? | Yes |
| 2 | Rented server, or a machine at Hancock? | Rented. Other companies shouldn't depend on one shop's power and internet |
| 3 | One user in more than one company? | No for beta. One email, one company |
| 4 | How do invites and resets go out? | Email through a sending service. Until then, the admin copies the link |
| 5 | Which modules are in the first beta? | Shop floor, projects, estimating, documents. Hold payroll and bank data until Phase 6 passes for Hancock |
| 6 | Allow the SheetJS build from outside npm? | Yes, pinned, with a copy in the repo |
| 7 | Is Stripe billing planned soon? | If not, remove the packages |
| 8 | What happens on the shop floor when the internet is down? | See the first risk below |

---

## 13. Risks

| Risk | Why it matters | What we do |
|---|---|---|
| **Internet or server outage stops the shop** | Today SteelOS works with no connection. After this, scans and clock-ins need the server | Clear "not saved" message, never a silent loss. Phone hotspot as a backup line. Paper fallback for clock-ins. An offline queue for scans is a separate project, since station gates need live data |
| **One company sees another's data** | Ends the beta | API checks, RLS, company in every key, two-company test on every build |
| **Permissions too tight or too loose** | The policy table covers 185 entities, and roles today only cover pages | Recorder on demo data, refuse by default, a walk-through for each role |
| **Pages get slow** | Everything is in memory now | Batching, indexes, slow-request log, load test before beta |
| **Quiet behavior differences** | Sorting, nulls, limits, and dates can change results without an error | Same tests on both backends, side-by-side comparison |
| **Payroll or job cost is off** | Real money and legal exposure | `numeric` amounts, totals matched to the cent, held out of the first beta |
| **Personal data breach** | SSN cards, licenses, bank numbers | Encrypt fields, limit and log access, encrypted backups. Ask a lawyer about Ohio breach-notice rules and what other states add |
| **Backups that don't restore** | Usually found out too late | Monthly restore test, off-site copy, key stored separately |
| **One person runs all of it** | Vacation or illness means no support | Written steps for deploy, restore, and adding a company; monitoring; a second person who can restore |
| **Time zones** | Schedule locks, "late" proof, and pay periods depend on the day | Store UTC, compute "today" in the company's time zone, test midnight and clock changes |
| **Two data layers drift apart** | New features land in `localData.js` while the server is built | Shared rule modules, both-backend tests, remove local mode in Phase 7 |
| **The job is bigger than it looks** | Phase 2 is the largest and hardest to see progress on | Finish one module end to end first (projects and pieces), then widen |

---

## 14. First steps once approved

1. Answer decisions 1, 2, and 5.
2. Phase 0: dependency fixes as one commit, `company_id` fixes as another.
3. Phase 1 on a local Ubuntu machine or VM before renting anything.
