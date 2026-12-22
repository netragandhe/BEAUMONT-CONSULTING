# Beaumont Consulting Portal — Backend Status

> Last verified: **2026-12-21** (`backend/`, single branch `main`)

## 1. Stack & Architecture
- **Runtime:** Node.js `>=20`, Express `5.3.0`, Helmet `9.0.0`, `express-rate-limit` `8.7.6`, Zod `4.6.7`, Prisma Client `6.19.3` (the only database library; Knex, `mysql2` and `better-sqlite3` removed), `nodemailer` `10.6.10`, `bcryptjs` `3.0.3`, `jsonwebtoken` `9.0.3`, `exceljs` `4.4.0` (with patched overrides for `unzipper`, `uuid`, `glob`), `pdfkit` `0.21.0`.
- **Schema / Migrations:** Prisma `6.19.3` CLI (devDependency) manages MySQL/MariaDB migrations (`backend/prisma/schema.prisma`, `12` migrations, `36` `ct_*` tables, `97` foreign keys — all `ON DELETE RESTRICT ON UPDATE RESTRICT`). Prisma is the only migrator; the old Knex migrations and seed were removed. Demo data: `npm run db:seed` (`prisma/seed.js`).
- **Database Session Rules:** all queries go through `backend/src/database/db.js` (parameterised `Prisma.sql`). Prisma cannot set a per-connection `sql_mode`, so strict mode must come from the server setting (MySQL 8 default is strict; local XAMPP MariaDB is currently **not** strict — see `DATABASE_DESIGN.md`). No query uses the database clock; all timestamps are computed in UTC by the app. All IDs are `VARCHAR(36)`, timestamps are `DATETIME(3)` UTC, and character set is `utf8mb4`.
- **Tenant Isolation:** Every route checks `requirePermission()` and server-side `req.scope` (`orgScope` and the `visible…Filter` SQL fragments). Out-of-scope records return `404`. `/client/*` routes never trust `organisationId` from client input.

## 2. Completed Modules & Features
- **Auth, Invites, Password Reset & MFA:** login, lockout (5 failures), session revocation (`token_version`), invite & password-reset emails (hashed single-use tokens in `ct_user_tokens`), TOTP MFA with AES-256-GCM encrypted secrets and recovery codes (`ct_mfa_recovery_codes`), `MFA_REQUIRED_FOR_STAFF` guard.
- **Core Consulting:** organisations, memberships, staff assignments, projects, milestones, deliverables, deliverable feedback (`document_version_id`), project updates (append-only, transactional `progress_percent` sync), internal project tasks.
- **Documents & Folders (Developer 3):** private storage root, MIME/magic-byte validation, opaque storage keys, immutable version history, folder trees/breadcrumbs, safe downloads (`Content-Disposition: attachment`).
- **Document Reviews:** append-only `ct_document_reviews`, version-scoped approvals (staff cannot approve on behalf of clients).
- **Actions & Meetings:** `ct_actions`, `ct_action_documents`, `ct_meetings`, `ct_meeting_attendees`, creating actions from meetings.
- **Training:** global courses, org-scoped sessions, trainer scoping, materials via Developer 3's documents service, bookings, attendance, unique certificate numbering.
- **Messaging & Notifications:** append-only emoji-safe message threads with unread counts, `ct_notifications` with all 7 trigger points, idempotent daily deadline script (`src/scripts/notify-deadlines.js`).
- **Reports & Exports:** 7 reports in `json`, `xlsx`, `pdf`, and `csv` with formula-injection escaping, `Cache-Control: no-store`, and audit logging.
- **Admin & Client Dashboards:** live scoped metrics (`pendingModules` removed), client search, workspace summary, last 20 safe audit entries.
- **Settings, Preferences & Help/Support:** `ct_settings`, `ct_user_preferences`, `ct_support_requests`, `ct_support_replies`, static help articles.
- **Security & Operations:**
  - Strict CORS allow-list (`CORS_ORIGINS`), pluggable rate-limit store.
  - Fail-fast production config validation in `src/config/environment.js` and redacted console mail transport (`src/core/mail/console.transport.js`).
  - Retention reporting script (`src/scripts/retention-report.js`).
  - Hardened atomic backup (`src/scripts/backup.js`) with `*.partial` cleanup, dump-stream manifest row counts, manifest-only pruning, and Windows `icacls` temp credential protection.
  - Hardened restore verification (`src/scripts/restore-check.js`) verifying manifests, SHA-256 checksums, `tar -tzf`, `ct_document_versions.storage_key` coverage, and manifest row counts.

## 3. Verification Summary (2026-12-21)
| Area | Result | Notes |
| :--- | :--- | :--- |
| Dependencies (`npm install`, `npm ls --depth=0`) | **Ready** | `@prisma/client` in `dependencies`; `knex`, `mysql2`, `better-sqlite3` removed. Audit rows below predate this change and need re-running. |
| Runtime Audit (`npm audit --omit=dev`) | **Ready** | `0` vulnerabilities. |
| Full Audit (`npm audit`) | **Acceptable (Dev-only)** | `4` high dev-only advisories in `prisma@6.19.3` → `@prisma/config` (`deepmerge-ts`, `effect`; fix requires Prisma 7 major upgrade). |
| Test Suite on MySQL (`npm test`) | **Ready** | Runs on `beaumont_test` (MariaDB 10.4 locally) after `prisma migrate deploy`: `148` tests, `145` pass, `0` fail, `3` skipped (2 need `MYSQL_TEST_URL` for MySQL 8.x, 1 Windows `EPERM` symlink check). |
| Prisma Validate & Migrate Status | **Ready** | Schema valid; `12` migrations, `Database schema is up to date!` (verified prior to local DB stop). |
| Live DB `_prisma_migrations` & FK Rules | **Partial / Re-check** | `97/97` FKs confirmed `RESTRICT`/`RESTRICT` after `20261221170200_ct_fk_restrict`. Re-verification of `_prisma_migrations.applied_steps_count` hit `ECONNRESET`/`ECONNREFUSED` when local port `3307` stopped; re-run once XAMPP MariaDB is started. |
| Security Spot Checks | **Ready** | `50/50` unauthenticated routes returned `401`; `8/8` cross-tenant probes returned `404`; unsafe production config refused. |
| Backup & Restore Scripts | **Ready (unit-tested)** | `10/10` unit tests passed in `tests/unit/backup-restore.test.js`. Live restore-check awaits owner approval to create `beaumont_dev_restore_test`. |
| Default Folder Templates (§5) | **Blocked (design)** | Waiting on approval to add `ensureInTransaction` to Developer 3's `folder.service.js`. |

## 4. How to Run
```powershell
cd backend
npm install
npx prisma validate
npx prisma migrate status
npm test                       # Applies Prisma migrations to beaumont_test, then runs all 148 tests
npm run db:seed                # Development demo data (never in production/staging)
npm start                      # API server (reads backend/.env, default port 4000/4100)
```
Operational scripts:
```powershell
node src/scripts/create-super-admin.js
node src/scripts/notify-deadlines.js
node src/scripts/retention-report.js
$env:BACKUP_DIR="C:\backups\beaumont"; node src/scripts/backup.js
$env:BACKUP_DIR="C:\backups\beaumont"; node src/scripts/restore-check.js
```

## 5. Known Limitations
- **Local DB Engine:** Development uses XAMPP `10.4.32-MariaDB`, not MySQL 8.0. Target production must run MySQL 8.0+ with `utf8mb4`, InnoDB, strict `sql_mode`, and UTC timezone.
- **Platform Integration Pending:** Standalone backend module (`beaumont-platform-backend`) awaits final integration into the host Beaumont platform.
- **Deployment Pending:** Reverse proxy (TLS termination, `TRUST_PROXY=1`), shared rate-limit store (when running >1 instance), real SMTP credentials, encrypted off-site backups, and antivirus scanning for uploaded documents are not yet provisioned.
- **Antivirus Scanning:** Upload validation checks size, extension, double extensions, MIME, and magic bytes, but does not yet run malware/AV scanning.
- **Dev-only Prisma Advisories:** `npm audit` reports 4 high advisories inside `prisma@6.19.3` (`@prisma/config`), not included in production runtime dependencies (`--omit=dev` = `0`).

## 6. Production Checklist
- [ ] Provision **MySQL 8.0+** (not MariaDB) with `utf8mb4`, `InnoDB`, strict `sql_mode`, and UTC time zone.
- [ ] Set `NODE_ENV=production` and configure strong unique `JWT_SECRET` (≥32 chars) and `MFA_ENCRYPTION_KEY` (32 bytes hex/base64).
- [ ] Configure `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM` (SMTP required; console transport is blocked in production).
- [ ] Set `APP_BASE_URL` and `CORS_ORIGINS` to exact `https://` origin(s) (no `*`, no `http://`).
- [ ] Keep `MFA_REQUIRED_FOR_STAFF=1` (do not set `ALLOW_STAFF_WITHOUT_MFA=1`).
- [ ] Set `TRUST_PROXY=1` behind a single TLS-terminating reverse proxy.
- [ ] Switch `RATE_LIMIT_STORE` to a shared store (Redis/MySQL) before scaling past 1 instance.
- [ ] Place `STORAGE_ROOT` and `BACKUP_DIR` outside the repo and web root, with restricted permissions and encryption at rest.
- [ ] Schedule daily `backup.js`, `notify-deadlines.js`, and periodic `restore-check.js` into a dedicated `*_restore_test` DB.
- [ ] Confirm RPO/RTO targets and retention period (`RETENTION_USER_DAYS`) with Beaumont.
- [ ] Run `npm test` against a MySQL 8.0 `*_test` database (set `TEST_DATABASE_URL`, and `MYSQL_TEST_URL` for the MySQL 8 checks) before launch.
- [ ] Set strict `sql_mode` on every server (`STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,...`); the app no longer forces it per connection.
