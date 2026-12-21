# D3-MP4 — MySQL 8 Migration & Complete Integration Testing Report

## A. Audit metadata
- **Date / time:** 2026-12-21T16:58+05:30
- **Repository:** `BEAUMONT-CONSULTING` (`origin`: `https://github.com/netragandhe/BEAUMONT-CONSULTING.git`)
- **Branch / HEAD:** `main` at `d69abcc` (synced with `origin/main`)
- **Working tree (prior to D3-MP4 files):** `M frontend/index.html`, `M frontend/node_modules/.vite/deps/_metadata.json`
- **Environment:** macOS (`darwin-arm64`), Node `v24.14.1`, Prisma `6.19.3`, `@prisma/client` `6.19.3`

## B. Executive summary
- **Overall status:** **`C. BLOCKED`** (safe preparation completed; **no MySQL 8 migrations or MySQL 8 integration tests executed**)
- **Critical discovery #1:** An actual **MySQL `8.4.11` LTS server IS running locally on `127.0.0.1:3306`**, while `backend/.env` currently points to **`127.0.0.1:3307/beaumont_dev` (`10.4.28-MariaDB`)**. No credentials/approved test DB name are configured for port `3306`.
- **Critical discovery #2:** `beaumont_dev` on port `3307` (`10.4.28-MariaDB`) suffers **severe schema drift**: all **21 tables** added after `init_core` (`ct_folders`, `ct_documents`, `ct_document_versions`, `ct_document_reviews`, `ct_actions`, `ct_action_documents`, `ct_meetings`, `ct_meeting_attendees`, `ct_project_updates`, `ct_project_tasks`, `ct_mfa_recovery_codes`, `ct_courses`, `ct_training_sessions`, `ct_session_materials`, `ct_training_bookings`, `ct_attendance`, `ct_certificates`, `ct_message_threads`, `ct_messages`, `ct_message_reads`, `ct_notifications`) exist with **`0` PRIMARY KEYs, `0` UNIQUE constraints, `0` FOREIGN KEYs, and `0` INDEXes**, while `_prisma_migrations` records **only 1 migration** (`20261221132800_init_core`).
- **Dependency recovery:** `exceljs@4.4.0` and `pdfkit@0.21.0` are now installed (`npm ci` succeeded). All **113/113** existing SQLite tests pass (`17.11s`).
- **Guardrail compliance:** Zero migrations executed, zero database writes performed, zero Developer 1 files modified, zero secrets exposed.

## C. Database environment

| Probe | Target | Result |
|---|---|---|
| Port `3306` handshake banner | `127.0.0.1:3306` | **`8.4.11`** (actual MySQL 8.4 LTS — **unauthenticated / credentials not configured in `.env`**) |
| Port `3307` (configured in `backend/.env`) | `127.0.0.1:3307/beaumont_dev` | **`10.4.28-MariaDB`** (`Source distribution`) — **NOT acceptable as MySQL 8 target** |
| Port `3308` | `127.0.0.1:3308` | `ECONNREFUSED` |
| Homebrew CLI tools | `/opt/homebrew/bin/{mysql,mysqld,mysqldump}` | `13.0.2-MariaDB` client/server tools (`docker` not installed) |
| `beaumont_dev` charset / collation | `127.0.0.1:3307` | DB default `utf8mb4` / `utf8mb4_general_ci`; tables `InnoDB` / `utf8mb4_unicode_ci` |
| `beaumont_dev` `sql_mode` | `127.0.0.1:3307` | `IGNORE_SPACE,STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION` |
| Knex vs Prisma config target | `environment.js` vs `DATABASE_URL` | Both target `127.0.0.1:3307/beaumont_dev` |

## D. Schema drift investigation (`beaumont_dev` on `127.0.0.1:3307`)

- **Applied in `_prisma_migrations`:** `1` (`20261221132800_init_core`, finished `2026-12-21 08:40:30.781`).
- **Tables present:** `33` (`_prisma_migrations` + 32 `ct_*` tables).
- **Constraint check via `information_schema`:**
  - The 11 `init_core` tables + `_prisma_migrations` **have** PKs, UNIQUEs, FKs, and indexes.
  - **All 21 subsequent tables** (including `ct_folders`, `ct_documents`, `ct_document_versions`) have **`pk: 0, uq: 0, fk: 0, idx: 0`**.
- **Document table row counts:** `ct_folders: 0`, `ct_documents: 0`, `ct_document_versions: 0`.
- **Action taken:** **NONE** (did NOT run `prisma migrate deploy`, did NOT drop/alter tables, did NOT modify `_prisma_migrations`). A fresh, dedicated **MySQL 8.4** database must be provisioned instead of reusing the drifted MariaDB schema.

## E. Migration report (10 Prisma migrations audited statically)

| Migration | Status on `beaumont_dev` (MariaDB) | Executed on MySQL 8? | Notes |
|---|---|---|---|
| `20261221132800_init_core` | Applied (`_prisma_migrations`) | **NO** | 11 core tables; valid offline SQL |
| `20261221152500_ct_documents` | **PENDING (drifted)** | **NO** | Tables exist without constraints; valid MySQL 8 SQL (`utf8mb4_unicode_ci`, `BIGINT`, `DATETIME(3)`) |
| `20261221153200_ct_document_reviews` | **PENDING (drifted)** | **NO** | Valid MySQL 8 SQL |
| `20261221153800_ct_actions` | **PENDING (drifted)** | **NO** | Valid MySQL 8 SQL |
| `20261221154200_ct_meetings` | **PENDING (drifted)** | **NO** | Adds `ct_actions.meeting_id` FK |
| `20261221154600_ct_project_updates_tasks` | **PENDING (drifted)** | **NO** | Valid MySQL 8 SQL |
| `20261221155200_ct_mfa` | **PENDING (drifted)** | **NO** | Alters `ct_users`, creates `ct_mfa_recovery_codes` |
| `20261221155700_ct_training` | **PENDING (drifted)** | **NO** | 6 tables, explicit FKs/UNIQUEs |
| `20261221160200_ct_messages` | **PENDING (drifted)** | **NO** | 3 tables, `utf8mb4` ready |
| `20261221161500_ct_notifications` | **PENDING (drifted)** | **NO** | `ct_notifications_user_type_src_date_uq` = 531 bytes (`<= 3072` byte InnoDB limit) |

- **Authoritative migrator:** Prisma (`backend/prisma/migrations/`). Knex migrations (`backend/src/database/migrations/20261221_001`–`010`) are strictly for the in-memory SQLite test harness.

## F. Database structure verification
- **Offline verification (`prisma validate`):** **PASS** (`The schema at prisma/schema.prisma is valid`).
- **Offline SQL audit:** All 10 migrations declare explicit `InnoDB`-compatible `utf8mb4_unicode_ci` tables, UUID `VARCHAR(36)` PKs, `DATETIME(3)` timestamps, `BIGINT` `size_bytes`, unique `storage_key` & `(document_id, version_number)`, and explicit `ON DELETE RESTRICT / SET NULL ON UPDATE CASCADE` FKs.
- **Live MySQL 8.x verification:** **BLOCKED** (requires credentials + dedicated MySQL 8.4 test DB on port `3306` or remote instance).

## G. Dependency verification
- `npm ls --depth=0` verified all declared packages installed: `@prisma/client@6.19.3`, `prisma@6.19.3`, `express@5.3.0`, `knex@3.3.0`, `mysql2@3.27.0`, `exceljs@4.4.0`, `pdfkit@0.21.0`, `nodemailer@10.6.10`, `bcryptjs@3.0.3`, `helmet@9.0.0`, `jsonwebtoken@9.0.3`, `express-rate-limit@8.7.6`, `zod@4.6.7`, `better-sqlite3@13.2.0`, `supertest@7.3.2`.
- `createApp()` boot check: **`APP_BOOT_OK`**.

## H. Test report
- **SQLite regression suite (`npm test`):** **113 executed, 113 passed, 0 failed, 0 skipped** (`17.11s`, Node `v24.14.1`, in-memory SQLite + temp `STORAGE_ROOT`).
- **Guarded MySQL 8 integration suite (`tests/integration/mysql/mysql8-documents.test.js`):** **Created & ready**, skips automatically until `MYSQL_TEST_URL` points to an approved, migrated **MySQL 8.x** test DB (refuses MariaDB and non-test DB names). **Status: NOT RUN (`BLOCKED`).**

## I. Security review
- **Confirmed protections:** Auth, RBAC, MFA, tenant scope (`404` out-of-scope), internal doc hiding, `client_manager` detach-project `403`, private storage, MIME/magic-byte/size/traversal/symlink checks, `storage_key` omission, `attachment`+`nosniff`+`CSP: sandbox` headers, `ESCAPE '!'` parameterized LIKE search, `forUpdate()` + `ER_DUP_ENTRY` → `409`, rollback cleanup & stream-abort teardown.
- **Remaining risks:** No antivirus/malware scanning (HIGH, pre-prod); in-memory upload buffering (20 MB default); in-memory rate-limit store (single instance); no backup/restore runbook verified on MySQL 8.4; prior `npm audit` reported 4 `high` advisories in `prisma` devDependency chain; `documents.helper.js` shims still exist in SQLite helper.

## J. Files changed
- **Created:** `backend/tests/integration/mysql/mysql8-documents.test.js` (guarded MySQL 8.x integration suite)
- **Created:** `docs/consulting-portal/D3_MP4_MYSQL8_MIGRATION_INTEGRATION_REPORT.md` (this report)
- **Modified:** None (zero Developer 1 or Developer 2 files touched; zero existing code altered)

## K. Database changes
- **Schema changes:** **NONE**
- **Data changes:** **NONE** (existing business/seed records untouched)

## L. Remaining blockers

| Severity | Blocker | Owner | Required Action |
|---|---|---|---|
| **CRITICAL** | Missing credentials / approved dedicated test DB on local MySQL `8.4.11` (`127.0.0.1:3306`) | DBA / User / Dev 1 | Provision dedicated non-prod DB (e.g. `beaumont_test` + `beaumont_dev_mysql8`) on `8.4.11` and supply `MYSQL_TEST_URL` / update `.env` |
| **CRITICAL** | Drifted MariaDB `beaumont_dev` (`127.0.0.1:3307`) has 21 tables with `0` PK/FK/UNIQUE/INDEX | Dev 1 / DBA | Do **not** run `migrate deploy` against it; retire or rebuild cleanly on MySQL 8.4 after backing up any needed demo rows |
| **MEDIUM** | Backup/restore procedure not yet verified on MySQL 8.4 | DBA / Dev 1 | Document & test `mysqldump --single-transaction` (using MySQL 8.4 client, note Homebrew `mysqldump` is MariaDB `13.0.2`) |
| **MEDIUM** | `documents.helper.js` still contains shims (`installProposedPermissions`, `createDocumentTestApp`) | Dev 3 | Clean up to test directly against real `createApp()` |
| **HIGH (pre-prod)** | No antivirus / malware scanning on uploaded documents | Dev 3 + Infra | Integrate ClamAV / cloud AV before production |

## M. Final readiness matrix

| Requirement | Result |
|---|---|
| Actual MySQL 8.x available | **PASS (server detected on `:3306`, `8.4.11`) / BLOCKED (no credentials configured)** |
| Approved non-production DB | **BLOCKED** |
| Dedicated test database | **BLOCKED** |
| Backup/recovery strategy | **NOT VERIFIED** |
| Dependencies installed | **PASS** |
| Prisma validation | **PASS** |
| Migration SQL review | **PASS (offline)** |
| All required migrations applied | **BLOCKED** |
| No unresolved migration failures | **BLOCKED** (drift on MariaDB `beaumont_dev`) |
| All required tables present | **BLOCKED** (on MySQL 8.4) |
| PK/FK/UNIQUE/index verification | **FAIL** on MariaDB `beaumont_dev`; **NOT VERIFIED** on MySQL 8.4 |
| MySQL 8 integration tests | **BLOCKED** (suite prepared, not yet executed) |
| Tenant isolation | **PASS (SQLite)** / **BLOCKED (MySQL 8)** |
| Authorization | **PASS (SQLite)** / **BLOCKED (MySQL 8)** |
| Document/folder tests | **PASS (SQLite)** / **BLOCKED (MySQL 8)** |
| Concurrency tests | **PASS (SQLite)** / **BLOCKED (MySQL 8)** |
| Cross-module integration | **PASS (SQLite)** / **BLOCKED (MySQL 8)** |
| Existing regression tests | **PASS (113/113 SQLite)** |
| Application startup | **PASS (`APP_BOOT_OK`)** |
| Documentation updated | **PARTIAL** (this report created; shared docs left untouched pending live MySQL 8 run) |

## N. Final decision

**`C. BLOCKED`**

**Why:** Even though an actual **MySQL `8.4.11` LTS** server IS listening on `127.0.0.1:3306`, no credentials or approved dedicated non-production test database (`beaumont_test`) are configured for it — and the currently configured target (`127.0.0.1:3307/beaumont_dev`) is **`10.4.28-MariaDB`** with severe constraint drift (`21` tables missing all PK/FK/UNIQUE/INDEX constraints). Executing migrations or claiming D3-MP4 completion without authenticating to a clean MySQL 8.4 database would violate database safety and accuracy requirements.
