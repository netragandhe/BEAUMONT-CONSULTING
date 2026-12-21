# Developer 3 — D3-MP3 Status & Blocker Report

**Date:** 2026-12-21  
**Branch / HEAD:** `main` at `f66da8f` (synced with `origin/main`)  
**Phase 0 Readiness Gate:** **`C. NOT READY`**  
**Execution Rule Applied:** Stopped at Phase 0 gate. No blocked integration/MySQL tests were executed, no Developer 1 files were modified, no migrations or DB writes occurred, and nothing was committed or pushed.

---

## 1. Executive Summary

D3-MP3 (Backend Integration Verification, Debugging & Stabilization) **cannot execute yet**. All 7 prerequisites from the prior audit remain unresolved in commit `f66da8f`:
1. Configured database (`127.0.0.1:3307/beaumont_dev`) is **`10.4.28-MariaDB`**, not actual MySQL.
2. The 4 document permissions (`document.read`, `document.write`, `client.documents.read`, `client.documents.upload`) are missing from `backend/src/core/middleware/authorize.js`.
3. None of the 4 routers (`folders.adminRouter`, `folders.clientRouter`, `documents.adminRouter`, `documents.clientRouter`) are imported or mounted in `backend/src/modules/consulting/index.js`.
4. `Folder`, `Document`, and `DocumentVersion` models do not exist in `backend/prisma/schema.prisma`.
5. No Prisma migration exists for the 3 document tables (and `prisma` CLI is not installed in `backend/node_modules/`).
6. Live `beaumont_dev` contains none of `ct_folders`, `ct_documents`, `ct_document_versions`.
7. Canonical docs (`API_CONTRACTS.md`, `ROLE_PERMISSIONS.md`, `DATABASE_DESIGN.md`) are not yet reconciled with the document module.

Developer 3's implementation remains intact and preserved from commit `93e707a`.

---

## 2. Initial Readiness Decision

**`C. NOT READY`** — Stopped before Phases 3–8 (integration, functional, and MySQL test execution).

---

## 3. Git Status

| Check | Status | Evidence |
|---|---|---|
| Current branch | `COMPLETE` | `main` (tracking `origin/main`, up to date) |
| HEAD commit | `COMPLETE` | `f66da8f` (`ll` — updates `backend/src/server.js` startup `SELECT 1` + `EADDRINUSE` and `frontend/node_modules/.vite/deps/_metadata.json`) |
| Developer 3 commit preserved | `COMPLETE` | `93e707a` (`feat(documents): add secure document library, folders, storage, tests and review docs`) |
| Leftover local branch | `PARTIAL` | `feature/beaumont-documents` at `b94b885` (stale; untouched) |
| Working tree (prior to this report) | `COMPLETE` | Clean (`git diff --stat` empty) |
| Changes made in D3-MP3 | `COMPLETE` | Created only `docs/consulting-portal/DEVELOPER_3_MP3_STATUS.md` (no code/DB/Git mutations) |

---

## 4. Database Verification

| Check | Status | Evidence |
|---|---|---|
| Knex & Prisma target match | `COMPLETE` | Both target `127.0.0.1:3307/beaumont_dev` (no credentials printed) |
| Actual MySQL engine | **`BLOCKED`** | `SELECT VERSION()` → **`10.4.28-MariaDB`** (`@@version_comment`: `Source distribution`). MariaDB is NOT accepted as proof of MySQL compatibility. |
| `sql_mode` | `COMPLETE` (read-only) | `IGNORE_SPACE,STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION` (`NO_BACKSLASH_ESCAPES` not enabled) |
| Dedicated non-prod MySQL test DB | **`BLOCKED`** | Unavailable / not configured in `backend/.env` |
| MySQL integration tests | **`BLOCKED`** | Not run |

---

## 5. Permission Verification

**File:** `backend/src/core/middleware/authorize.js` (`STAFF_PERMISSIONS` lines 17–30, `CLIENT_PERMISSIONS` lines 32–46)

| Permission | Status | Evidence |
|---|---|---|
| `document.read` | **`BLOCKED`** | Not present in `STAFF_PERMISSIONS` |
| `document.write` | **`BLOCKED`** | Not present in `STAFF_PERMISSIONS` |
| `client.documents.read` | **`BLOCKED`** | Not present in `CLIENT_PERMISSIONS` |
| `client.documents.upload` | **`BLOCKED`** | Not present in `CLIENT_PERMISSIONS` |

---

## 6. Router Integration

**File:** `backend/src/modules/consulting/index.js`

| Router | Status | Evidence |
|---|---|---|
| `folders.adminRouter` | **`BLOCKED`** | Not imported or mounted |
| `folders.clientRouter` | **`BLOCKED`** | Not imported or mounted |
| `documents.adminRouter` | **`BLOCKED`** | Not imported or mounted |
| `documents.clientRouter` | **`BLOCKED`** | Not imported or mounted |
| Real `createApp()` reachability | **`BLOCKED`** | Document/folder endpoints return `404 Route not found` |

**Dashboard registration:** `backend/src/modules/consulting/dashboard/dashboard.service.js:18` keeps `'documents'` in `PENDING_MODULES` (`COMPLETE` / accurate while unmounted).

---

## 7. Prisma Schema and Migration

| Check | Status | Evidence |
|---|---|---|
| `Folder` / `Document` / `DocumentVersion` models in `backend/prisma/schema.prisma` | **`BLOCKED`** | 0 matches found |
| Prisma migration for document tables | **`BLOCKED`** | `backend/prisma/migrations/` contains only `20261221132800_init_core/` and `migration_lock.toml` |
| Prisma CLI installed | **`BLOCKED`** | `backend/node_modules/.bin/prisma` does not exist |
| Legacy Knex migration (SQLite tests only) | `COMPLETE` | `backend/src/database/migrations/20261221_002_ct_documents.js` preserved |

---

## 8. Live MySQL Table Verification

Read-only `SHOW TABLES;` on `beaumont_dev` (`10.4.28-MariaDB`):
- **Present (12):** `_prisma_migrations`, `ct_audit_log`, `ct_deliverable_feedback`, `ct_deliverables`, `ct_memberships`, `ct_milestones`, `ct_organisations`, `ct_project_members`, `ct_projects`, `ct_staff_assignments`, `ct_user_tokens`, `ct_users`.
- `ct_folders`: **`BLOCKED`** (does not exist)
- `ct_documents`: **`BLOCKED`** (does not exist)
- `ct_document_versions`: **`BLOCKED`** (does not exist)
- `SHOW CREATE TABLE` / FK / index inspection: **`BLOCKED`** (tables do not exist)

---

## 9. Storage Verification

- **Status:** `PARTIAL` (code intact at `93e707a`; **live integrated verification `BLOCKED`**)
- **File:** `backend/src/config/storage.js` — private root, UUID keys, 19-type allowlist, MIME + magic-byte validation, traversal/symlink defense, atomic writes, SHA-256, safe `removeFile()`.
- **Not re-tested in D3-MP3** (stopped at Phase 0 gate).

---

## 10. Folder Verification

- **Status:** **`BLOCKED`** (unmounted on `createApp()` and tables absent from DB; code intact in `backend/src/modules/consulting/folders/` including `ESCAPE '!'`, in-transaction dup check, project-mismatch move `422`, and `client_manager` detach-project `403`).

---

## 11. Document Verification

- **Status:** **`BLOCKED`** (unmounted on `createApp()` and tables absent from DB; code intact in `backend/src/modules/consulting/documents/` including `ESCAPE '!'`, `forUpdate()` for `mysql`/`mysql2`, `ER_DUP_ENTRY` → `409`, rollback cleanup, stream-abort teardown, `internal`/`shared` visibility, `client_manager` detach-project `403`, and `storage_key` omission).

---

## 12. API Contract Verification

- **Status:** `PARTIAL`
- `docs/consulting-portal/API_CONTRACTS.md`, `ROLE_PERMISSIONS.md`, and `DATABASE_DESIGN.md` still describe documents as pending/future.
- `docs/consulting-portal/DEVELOPER_3_API_CONTRACT.md` matches the implemented router definitions and awaits ratification by Developer 1 / Architect.

---

## 13. Tenant Isolation Results

- **Real `createApp()` + MySQL:** **`BLOCKED`** (not run — Phase 0 gate failed).
- **Prior SQLite harness status (historical, NOT re-run in D3-MP3):** 81/81 passed at `93e707a` via test-only shim `backend/tests/helpers/documents.helper.js`.

---

## 14. Regression Test Results

- **D3-MP3 Stage A–G execution:** **`UNVERIFIED` / NOT RUN** (stopped at Phase 0 gate; did not run blocked integration or MySQL tests against incomplete app).
- **Test-only shims still present:** `installProposedPermissions()` (`documents.helper.js:48`) and `createDocumentTestApp()` (`documents.helper.js:61`).

---

## 15. Bugs Identified

- **No new source bugs executed/reproduced in D3-MP3** (Phase 0 stopped execution before running integration stages).
- Previously fixed in D3-MP2 (`93e707a`): `ESCAPE '!'`, `folder.service.js#update()` silent project reassignment, `uploadVersion()` `ER_DUP_ENTRY` → `409`, `client_manager` `projectId: null` detach guard, safe `removeFile()` logging, stream-abort teardown.

---

## 16. Root Causes

1. Developer 1's recent commits (`a13c8f3`, `0f17997`, `f66da8f`) added Prisma core setup, static `frontend/dist` serving, and `server.js` DB startup ping — they did **not** include document permissions, router mounting, or Prisma document models/migrations.
2. Local `backend/.env` and `backend/.env.example` both point to `127.0.0.1:3307`, which serves `10.4.28-MariaDB` instead of actual MySQL.
3. `npm install` has not been run locally after `a13c8f3` pulled `prisma` / `@prisma/client`.

---

## 17. Files Modified

- **Created:** `docs/consulting-portal/DEVELOPER_3_MP3_STATUS.md` (this blocker report only).
- **Modified:** **None.** (Zero Developer 1, Developer 2, or Developer 3 source files changed.)

---

## 18. Fixes Implemented

- **None** (all blockers reside in Developer 1 / DBA / infra ownership boundaries).

---

## 19. Outstanding Issues — Exact Corrective Instructions

### Developer 1 / DBA (Required Before Re-running D3-MP3)
1. **Provide & configure actual MySQL target (non-production dedicated DB):**
   - Update `backend/.env` (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DATABASE_URL`) to point to actual MySQL (not `10.4.28-MariaDB` on port `3307`), and update `backend/.env.example` if port/defaults changed.
   - Verify with `SELECT VERSION();` (must report MySQL, not MariaDB).
2. **Install dependencies:**
   - Run `npm install` in `backend/` so `prisma` and `@prisma/client` are present in `node_modules/`.
3. **Register permissions in `backend/src/core/middleware/authorize.js`** (and mirror in `docs/consulting-portal/ROLE_PERMISSIONS.md`):
   - `super_admin`, `admin`, `consultant`: add `'document.read'`, `'document.write'`
   - `trainer`: add `'document.read'` *(confirm read-only policy)*
   - `client_admin`, `client_director`, `client_manager`: add `'client.documents.read'`, `'client.documents.upload'`
   - `client_training_coordinator`: add `'client.documents.read'` *(confirm read-only policy)*
4. **Mount routers in `backend/src/modules/consulting/index.js`:**
   ```js
   const folders = require('./folders/folder.routes');
   const documents = require('./documents/document.routes');

   // inside /admin router (after authenticate, requireUserType('staff'), attachScope)
   admin.use(folders.adminRouter);
   admin.use(documents.adminRouter);

   // inside /client router (after authenticate, requireUserType('client'), attachScope)
   client.use(folders.clientRouter);
   client.use(documents.clientRouter);
   ```
5. **Add `Folder`, `Document`, and `DocumentVersion` models to `backend/prisma/schema.prisma`** mapping to `ct_folders`, `ct_documents`, `ct_document_versions` (matching `20261221_002_ct_documents.js` columns, `varchar(36)` UUID PKs, `datetime(3)`, `bigint` `size_bytes`, `UNIQUE(storage_key)`, `UNIQUE(document_id, version_number)`, `utf8mb4_unicode_ci`, and explicit `ON DELETE` / `ON UPDATE` rules), generate an additive Prisma migration, and apply it with `prisma migrate deploy` on the approved non-prod MySQL DB.
6. **Reconcile canonical docs:** update `docs/consulting-portal/API_CONTRACTS.md`, `ROLE_PERMISSIONS.md`, and `DATABASE_DESIGN.md`; remove `'documents'` from `PENDING_MODULES` in `backend/src/modules/consulting/dashboard/dashboard.service.js:18` only after verification passes.
7. **Optional core wiring:** validate `logo_document_id` (`organisation.service.js`) and `document_version_id` (`deliverable.service.js:145`) using `document.repository.js` helpers (`existsInOrg`, `versionExistsInOrg`), and surface `MAX_UPLOAD_BYTES` in `environment.js` / `.env.example`.

### Developer 2 (Non-blocking for D3-MP3)
- Remove accidentally tracked `frontend/.env`, `frontend/dist/`, and `frontend/node_modules/` in a coordinated cleanup commit.
- Build document UI against the ratified contract using `fetch()` + `Authorization: Bearer` → `Blob` downloads.

---

## 20. Security Assessment

- **HIGH (Open):** No antivirus / malware scanning on uploaded files; 4 `high` `npm audit` advisories previously reported in `prisma` devDependency chain (`@prisma/config` → `deepmerge-ts`, `effect`).
- **MEDIUM (Open):** In-memory multipart buffering up to `MAX_UPLOAD_BYTES` (20 MB default); live MySQL verification (`FOR UPDATE`, `LIKE ESCAPE '!'`, `bigInteger`) unexecuted; core platform gaps (no MFA, email delivery, password reset, distributed rate-limit store).
- **LOW–MEDIUM (Open):** No `ct_folders.visibility` column; pending policy confirmation for `trainer`, `client_training_coordinator`, and `client_manager` org-wide shared docs (`project_id IS NULL`).
- **Preserved controls in Dev 3 code:** Private storage outside `frontend/dist`, UUID storage keys, 19-type allowlist, MIME + magic-byte validation, traversal/symlink defense, `attachment` + `nosniff` + `CSP: sandbox` headers, `storage_key` omission, cross-tenant `404`, `client_manager` detach-project `403`.

---

## 21. Final D3-MP3 Decision

**`BLOCKED — NOT READY FOR D3-MP3`**

**Next step:** Once Developer 1 / DBA completes items 1–5 in Section 19 and confirms the approved non-production MySQL test database, re-run D3-MP3 starting from Phase 0.
