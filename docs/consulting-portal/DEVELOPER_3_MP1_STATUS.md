# Developer 3 — MP1 / MP2 Status & Known Limitations

**Date:** 2026-12-21  
**Branch:** `main` (`a13c8f3`, synced with `origin/main`)  
**D3-MP1 Status:** `COMPLETE` (review docs updated for single-branch `main` + Prisma + `10.4.28-MariaDB`)  
**D3-MP2 Status:** **PARTIAL / READY FOR REVIEW** (all Developer 3 code hardening & SQLite test coverage completed; live MariaDB tests and core router mounting remain `BLOCKED` on Developer 1)

---

## 1. D3-MP2 Changes Completed (Dev 3 Files Only)
- Fixed `ESCAPE '\\'` → portable `ESCAPE '!'` in `folder.repository.js` and `document.repository.js` (parameterized).
- Hardened `storage.js#removeFile()` to return structured `{ removed, reason?, errorCode? }` and log failures safely without exposing filesystem paths.
- Hardened `document.service.js#uploadVersion()` with dialect-aware `.forUpdate()` (for `mysql`/`mysql2`), `ER_DUP_ENTRY`/`SQLITE_CONSTRAINT_UNIQUE` → `409 CONFLICT`, and safe orphan-file cleanup logging.
- Prevented `client_manager` from detaching member-project documents or folders (`projectId: null` → `403`).
- Fixed `folder.service.js#update()` bug that silently reassigned a folder's `project_id` when moved under a project-scoped parent with a mismatched project.
- Moved folder sibling duplicate check inside transaction in `folder.service.js#create()`.
- Hardened `document.routes.js#sendDownload()` to destroy `fs.ReadStream` immediately on client abort/close/error while preserving `attachment`, `nosniff`, and `CSP: sandbox` headers.
- Expanded tests from 74 → **81 tests** (all passing on in-memory SQLite).

---

## 2. Test Execution Summary (SQLite In-Memory Only)
- **Focused suite** (`documents-storage`, `documents`, `documents-cross-tenant`, `regression-portal`): **32 passed, 0 failed, 0 skipped** (`2.60s`)
- **Full suite** (`npm test`): **81 passed, 0 failed, 0 skipped** (`5.74s`)
- **MariaDB (`beaumont_dev`, `10.4.28-MariaDB`):** **NOT RUN** (no migrations executed; no writes performed on `beaumont_dev`).
- **Playwright / Frontend E2E:** **NOT RUN** (`frontend/` has only `README.md`).

---

## 3. Known Limitations & Pending Decisions
1. **No antivirus / malware scanning** — magic-byte validation does not scan macros or embedded PDF exploits (production security dependency).
2. **In-memory multipart buffering** — bounded at `MAX_UPLOAD_BYTES` (20 MB default); migrate to temp-file streaming or private object storage for scale.
3. **Unmounted routers & missing permissions** — waiting on Developer 1 (`modules/consulting/index.js`, `core/middleware/authorize.js`).
4. **Prisma alignment pending** — `beaumont_dev` is Prisma-managed; `ct_folders`, `ct_documents`, `ct_document_versions` must be added to `backend/prisma/schema.prisma` by agreement with Developer 1. `prisma` / `@prisma/client` are not yet installed in `backend/node_modules/`.
5. **Unresolved business policies:**
   - `trainer` & `client_training_coordinator` read-only vs upload rights.
   - `client_manager` access to org-wide shared docs (`project_id IS NULL`) — currently permitted under implemented policy; tested and flagged pending confirmation.
   - Whether staff-only (`internal`) folders (`ct_folders.visibility`) are required.
   - Root folder DB-level unique constraint (`NULL != NULL` on SQL).
   - Canonical route path confirmation (`:orgId`-scoped vs `/admin/documents/folders`).
6. **Inherited core limits:** No MFA, email delivery, password reset, CORS config, or distributed rate-limit store.
7. **Prisma devDependency advisories:** `npm audit` previously reported 4 `high` advisories in `prisma` → `@prisma/config` (`deepmerge-ts`, `effect`); dev tooling only, not runtime.
