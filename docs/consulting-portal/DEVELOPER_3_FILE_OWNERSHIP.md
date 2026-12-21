# Developer 3 — File Ownership & Coordination Matrix (Updated in D3-MP2)

Reflects `docs/consulting-portal/FILE_OWNERSHIP.md` (`0cde2ff` single-branch `main` workflow) and Prisma introduction (`a13c8f3`).

---

## 1. Exact File Ownership

### Developer 1 (`main` — shared core & database architecture)
- `backend/package.json`, `backend/package-lock.json`
- `backend/prisma/**` *(newly introduced in `a13c8f3`; explicit ownership update pending in `FILE_OWNERSHIP.md`)*
- `backend/src/app.js`, `backend/src/server.js`, `backend/src/routes/`
- `backend/src/config/environment.js`, `backend/src/config/database.js`
- `backend/src/core/**` (`authenticate.js`, `authorize.js`, `validate.js`, `auditLogger.js`, `rateLimiter.js`, `errors/`, `constants/`, `utils/`)
- `backend/src/database/knexfile.js`, `migrations/20261221_001_ct_core.js`, `seeds/01_dev_demo.js`
- `backend/src/modules/consulting/index.js` *(router mounting)*
- `backend/src/modules/consulting/{common.validation.js,auth,organisations,memberships,staff,projects,deliverables,dashboard}/`
- `backend/src/scripts/`
- `backend/tests/helpers/setup.js` and existing core test files

### Developer 2 (`main` — frontend)
- `frontend/**` *(currently placeholder `frontend/README.md` only)*

### Developer 3 (`main` — documents, folders, storage & QA)
- `backend/src/config/storage.js`
- `backend/src/modules/consulting/documents/**` *(excluding tracked placeholder `README.md` update pending mount)*
- `backend/src/modules/consulting/folders/**`
- `backend/src/modules/consulting/training/**` *(future phase; not started)*
- `backend/src/database/migrations/20261221_002_ct_documents.js` *(for SQLite test harness)*
- `backend/private-storage/` *(contents never committed)*
- `backend/tests/helpers/documents.helper.js`
- `backend/tests/**/documents*.test.js`, `backend/tests/**/regression*.test.js`
- `docs/consulting-portal/DEVELOPER_3_*.md`

---

## 2. Open Dependencies on Developer 1
1. Add `document.read`, `document.write`, `client.documents.read`, `client.documents.upload` to `core/middleware/authorize.js`.
2. Mount `folders.{adminRouter,clientRouter}` and `documents.{adminRouter,clientRouter}` in `modules/consulting/index.js`.
3. Remove `'documents'` from `PENDING_MODULES` in `dashboard/dashboard.service.js`.
4. Confirm Prisma ownership and add `ct_folders`, `ct_documents`, `ct_document_versions` to `backend/prisma/schema.prisma` + Prisma migration.
5. Coordinate `npm install` to install `prisma` / `@prisma/client` and review the 4 high devDependency `npm audit` advisories.
6. Surface `MAX_UPLOAD_BYTES` in `environment.js` / `.env.example`, confirm upload parser & rate limiter, and wire `logo_document_id` / `document_version_id`.
7. Confirm retiring stale local branch `feature/beaumont-documents`.

## 3. Open Dependencies on Developer 2
1. Build `frontend/` against ratified `API_CONTRACTS.md` (with `/api` dev proxy).
2. Implement authenticated `fetch()` + `Blob` downloads (no `<a href>` bearer tokens in URLs).
3. Ensure client UI never submits `organisationId` or `visibility`.
4. Deliver document library UI before Playwright E2E tests can start.
