# Developer 3 — MariaDB / MySQL DDL & Database Review (Updated in D3-MP2)

**Date:** 2026-12-21  
**Live Local Server (inspected read-only):** `10.4.28-MariaDB` (`beaumont_dev`, `127.0.0.1:3307`)  
**Migration Status:** **Prisma manages `beaumont_dev`** (`_prisma_migrations` has `20261221132800_init_core`); **Knex manages runtime queries & the SQLite test harness only.**  
**Safety Rule:** Do **not** run Knex migrations against `beaumont_dev` (`DATABASE_DESIGN.md`). Zero migrations or writes were executed in D3-MP2.

---

## 1. Live `beaumont_dev` Schema State (Read-Only Snapshot)
- **Tables (12):** `_prisma_migrations` (1 row) + 11 empty `ct_*` core tables (`InnoDB`, `utf8mb4_unicode_ci`).
- **Database default:** `charset: utf8mb4`, `collation: utf8mb4_general_ci`.
- **`sql_mode`:** `IGNORE_SPACE,STRICT_TRANS_TABLES,ERROR_FOR_DIVISION_BY_ZERO,NO_AUTO_CREATE_USER,NO_ENGINE_SUBSTITUTION` (`NO_BACKSLASH_ESCAPES` is **NOT** enabled).
- **Document tables (`ct_folders`, `ct_documents`, `ct_document_versions`):** **Not present** in `beaumont_dev` or `backend/prisma/schema.prisma` yet.
- **Prisma CLI status:** `prisma` and `@prisma/client` (`^6.19.3`) are declared in `backend/package.json` but **not installed** in `backend/node_modules/`.

---

## 2. D3-MP2 Portability & Concurrency Fixes Applied (Dev 3 Code Only)

1. **`ESCAPE '!'` fix (`folder.repository.js`, `document.repository.js`):**  
   Replaced `ESCAPE '\\'` with portable `ESCAPE '!'` (matching `organisation.repository.js`), keeping queries parameterized.
   - Tested on SQLite for `%`, `_`, `!`, `\`, and case-insensitive search.
   - **Note:** MariaDB live search execution has **NOT** been run yet (document tables not migrated in `beaumont_dev`).
2. **Version upload concurrency (`document.service.js#uploadVersion()`):**  
   Uses `.forUpdate()` row locking when running on `mysql`/`mysql2`, plus maps `ER_DUP_ENTRY` (`1062`) and `SQLITE_CONSTRAINT_UNIQUE` to `409 CONFLICT`, with orphaned file cleanup on rollback.
3. **Folder sibling duplicate check (`folder.service.js#create()`):**  
   Moved inside the DB transaction to narrow races. *(Schema limitation remains: SQL `NULL != NULL` prevents a simple unique index on `(organisation_id, parent_id, name)` for root folders without a sentinel column.)*
4. **Folder project-mismatch move guard (`folder.service.js#update()`):**  
   Prevented silently reassigning a folder from one `project_id` to another when moving under a project-scoped parent without matching `projectId`.
5. **`client_manager` project-detach guard (`document.service.js`, `folder.service.js`):**  
   Blocked `client_manager` from sending `{ projectId: null }` on member-project documents or folders (`403`).

---

## 3. Remaining Database Work (Requires Developer 1 / DBA Approval)
- Clarify ownership of `backend/prisma/schema.prisma` and `backend/prisma/migrations/`.
- Add `Folder`, `Document`, and `DocumentVersion` models to `schema.prisma` with explicit `utf8mb4_unicode_ci` and `ON DELETE` / `ON UPDATE` rules matching `20261221132800_init_core`.
- Install `prisma` / `@prisma/client` and run the additive Prisma migration against an approved non-production MariaDB/MySQL instance.
- Verify `bigInteger` (`size_bytes`), `LIKE ESCAPE '!'`, and row-locking (`FOR UPDATE`) directly on `10.4.28-MariaDB` (or target production MySQL version).
- Decide whether `ct_folders` requires a `visibility` column or DB-level composite tenant FKs.
- Wire `ct_organisations.logo_document_id` and `ct_deliverable_feedback.document_version_id`.
