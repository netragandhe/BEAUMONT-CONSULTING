# D3-MP7 Regression & Performance Results

**Date:** 2026-12-21  
**Branch / Base Commit:** `main` @ `843587c`

## 1. Automated Test Execution Summary

| Suite | Command | Total | Pass | Fail | Skip | Notes |
|---|---|---|---|---|---|---|
| **Backend full suite** | `cd backend && npm test` | **134** | **132** | **0** | **2** | `20.00s`; `0` failures |
| **Frontend tests** | `cd frontend && node --test "tests/**/*.test.js"` | **9** | **9** | **0** | **0** | `89.78ms` |
| **Frontend production build** | `cd frontend && npm run build` | — | **PASS** | — | — | `520ms`, 49 modules, `index-DK0PDjRQ.js 428.30 kB` |
| **Prisma schema validation** | `cd backend && ./node_modules/.bin/prisma validate` | — | **PASS** | — | — | Schema valid |
| **Frontend → Backend API route match** | Automated AST/regex check vs. 125 mounted route paths | **67** | **67** | **0** | **0** | `ACTUAL_MISMATCHES: 0` |
| **Backend `npm audit`** | `cd backend && npm audit --json` | **4** | — | — | — | `4 high, 0 moderate, 0 critical` (`prisma` CLI deps) |
| **Frontend `npm audit`** | `cd frontend && npm audit --json` | **0** | — | — | — | `0 critical, 0 high, 0 moderate, 0 low` |
| **Playwright browser E2E** | N/A | — | — | — | — | **NOT CONFIGURED** |
| **ESLint / TypeScript** | N/A | — | — | — | — | **NOT CONFIGURED** |

## 2. Skipped Tests Explained
- `backend/tests/integration/mysql/mysql8-documents.test.js` (**2 tests skipped**):
  1. `mysql8: all expected tables exist with PKs, FKs, UNIQUE constraints and InnoDB utf8mb4`
  2. `mysql8: folders, utf8mb4 names, LIKE ESCAPE !, upload, BIGINT size, DATETIME(3), versioning & concurrency`
  - **Exact reason:** `MYSQL_TEST_URL is not configured (set it to an approved, migrated MySQL 8.x test database)`.
  - **Classification:** **UNVERIFIED / BLOCKED** (never counted as passed).

## 3. Isolated Performance & Reliability Measurements
Measured on isolated in-memory SQLite + temp `STORAGE_ROOT` (`mp7-full-matrix.test.js`):
- **60 sequential authenticated PDF multipart uploads** (validation + staging + SHA-256 + promotion + DB txn + audit): **`299 ms`** (~5 ms/upload locally).
- **Paginated document metadata query** (`page=1&pageSize=20` across 60+ rows): **`3 ms`**.
- **Literal search query** (`search=Perf Document 042`): exact match `1` row returned.
- **Retention dry-run check** on active org docs: `eligibleCount: 0`, `purgedCount: 0`.
- **Client abort download stream cleanup**, **concurrent version uploads**, **upload rate limit & concurrency cap**, and **DB rollback orphan-file cleanup**: all passing in `documents.test.js` & `documents-mp5.test.js`.

> **Note:** Performance values above are local SQLite/tmpfs smoke benchmarks only — not production MySQL 8.x / S3 / ClamAV load-test benchmarks.
