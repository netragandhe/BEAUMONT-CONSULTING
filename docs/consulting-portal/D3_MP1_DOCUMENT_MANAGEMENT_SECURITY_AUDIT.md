# D3-MP1 — Complete Document Management, Client Access & Security Audit

**Role:** Developer 3 — Document Management & Backend Security Engineer  
**Date:** 2026-12-25  
**Repository Branch:** `main`  
**HEAD Commit:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`  
**Audit Mode:** Strictly read-only (no source code, UI, config, `.env`, dependency, or database modifications made)

---

## 1. Executive Summary

The Beaumont Consulting & Training platform already has a mature, well-structured document management backend (`documents/`, `folders/`, `document-reviews/`, `config/storage.js`, `config/storage/`, `config/antivirus/`), strict Prisma relational integrity (`ct_projects.organisation_id` NOT NULL, `ct_deliverables.project_id` NOT NULL, `ct_documents.organisation_id` NOT NULL), hardened upload/download middleware, and working frontend views (`DocumentsPage.jsx`, `ProjectsPage.jsx`).

However, several critical verification and authorization gaps remain before claiming full client-requirement compliance or production readiness:

1. **Same-organisation project isolation is enforced for `client_manager`, NOT for `client_admin` / `client_director`.** In `backend/src/core/middleware/authorize.js`, `restrictToProjectMembership` is only `true` for `client_manager`. `client_admin` and `client_director` currently see all projects and all `shared` documents in their own organisation.
2. **Purchased-document entitlement model does not exist.** The only purchase-related column in `backend/prisma/schema.prisma` is `Organisation.servicesPurchased` (free-text `TEXT`). Access to documents is currently governed solely by `organisation_id` scope, `visibility = 'shared'`, and (for `client_manager`) `ct_project_members`.
3. **Antivirus scanning & S3 storage are unconfigured in local `.env`.** `AV_SCANNER_ENABLED`, `REQUIRE_CLEAN_SCAN`, and `STORAGE_DRIVER` are unset in `backend/.env` (defaults: local private disk, AV disabled, unscanned files downloadable).
4. **Live MySQL migration status, live ClamAV/S3 infrastructure, and live browser responsive checks (390/768/1366/1920px) were NOT executed in this read-only sandboxed audit** and must be verified in an authorised staging/test environment.

**Final Decision:** **B. CONDITIONALLY READY FOR D3-MP2** (all reusable foundations exist; proceed once Developer 1 confirms `client_admin`/`client_director` project-scoping rules and live DB/browser verification environment is confirmed).

---

## 2. Current Repository Snapshot

- **Branch:** `main`
- **HEAD:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`
- **Working Tree Before Report Creation:** Clean (`git status --short` returned no modified/untracked files)
- **Latest Relevant Commits:**
  - `2d3f3db` — `aashi` (`StaffManagement.jsx`)
  - `90dd0b2` — `aashi` (`DocumentsPage.jsx`, `ProjectsPage.jsx` — icon buttons for Open/Download on project & org document rows)
  - `3e92b1c` — `aashi` (`ProjectsPage.jsx`)
  - `d46de6f` — `Merge branch 'main' of https://github.com/netragandhe/BEAUMONT-CONSULTING`
  - `95a9a68` — `asdf` (includes `authorize.js` removal of `client.dashboard`)
  - `2c29f27` — `aashi` (`/learner/login` and `defaultRouteForUser` + inline project documents on `ProjectsPage.jsx`)
  - `ee1f225` — `fix(d1-mp11): finalize certificate PDF/email tests, report, and login API calls`
- **Architecture:**
  - **Backend:** Node.js (`>=20`), Express 5, Prisma ORM (`@prisma/client` 6.19.3) targeting MySQL, Zod 4 validation, Helmet, express-rate-limit, Nodemailer, PDFKit, ExcelJS.
  - **Frontend:** React 19 + Vite 7 SPA (`frontend/src/`), client-side path routing in `frontend/src/routes.js`, portal metadata in `frontend/src/portals.js`.
  - **Database:** MySQL schema managed by Prisma (`backend/prisma/schema.prisma`, 18 migration directories on disk from `20261221132800_init_core` through `20261224150000_ct_d1_mp11_pdf_emails_jobs`).
- **Ownership Boundaries (`docs/consulting-portal/FILE_OWNERSHIP.md`):**
  - **Developer 1:** `core/**`, `auth`, `organisations`, `memberships`, `staff`, `projects`, `deliverables`, `dashboard`, `package.json`, `modules/consulting/index.js`, shared migrations.
  - **Developer 2:** `frontend/**`.
  - **Developer 3:** `config/storage.js`, `config/storage/`, `config/antivirus/`, `modules/consulting/{documents,folders,training}/`, document migrations, `private-storage/`, `documents*.test.js`, `regression*.test.js`.
  - *(Note: `FILE_OWNERSHIP.md` still references legacy Knex paths `knexfile.js` / `20261221_001_ct_core.js`, while the actual repo uses Prisma `backend/prisma/`.)*

---

## 3. Client Requirement Verification Matrix

| Client Requirement | Backend Status | UI Status | Test Status | Evidence | Missing Work | Responsible Developer |
|---|---|---|---|---|---|---|
| Consulting clients access only explicitly assigned projects | PARTIALLY IMPLEMENTED | IMPLEMENTED BUT UNVERIFIED | PARTIALLY IMPLEMENTED | `authorize.js:229-236` sets `restrictToProjectMembership: principal.clientRole === 'client_manager'`. `client_admin` & `client_director` see all projects in their org. `project.repository.js:12-18` enforces `ct_project_members` when flag is true. | Clarify & decide if `client_admin`/`client_director` must also be limited to `ct_project_members` (note `denyProjectScoped` in `assignment.routes.js:136`, `certificate.routes.js:125`, `monitoring.routes.js:171`). | Developer 1 (policy & scope) + Developer 3 (regression tests) |
| Consulting clients cannot access global admin dashboard or other orgs' data | VERIFIED AND WORKING | VERIFIED AND WORKING | VERIFIED AND WORKING | `index.js:116` (`requireUserType('staff')`), `authorize.js:70-122` (`client.dashboard` removed from all 5 client roles, immune to stale `ct_settings` override), `routes.js:15-62` (`/overview` restricted to staff). Verified via frontend tests (`6/6`) and Express `supertest` checks (`403`/`404`). | Update older backend integration tests that still assert `GET /client/dashboard` returns `200`. | Developer 1 (legacy tests) |
| Every project belongs to an organisation | VERIFIED AND WORKING | IMPLEMENTED BUT UNVERIFIED | IMPLEMENTED BUT UNVERIFIED | `schema.prisma:460-476` (`organisationId` NOT NULL FK `onDelete: Restrict`). `project.service.js:71-96` validates `assertOrgInScope()` and rejects archived orgs. | Live DB check & isolated browser verification. | Developer 1 / QA |
| Admins can upload organisation-level documents | VERIFIED AND WORKING | IMPLEMENTED BUT UNVERIFIED | IMPLEMENTED BUT UNVERIFIED | `schema.prisma:618-624` (`organisationId` NOT NULL, `projectId` nullable). `document.routes.js:80-91` (`POST /admin/organisations/:orgId/documents`). `DocumentsPage.jsx` supports org-level uploads. | Live browser mutation test in isolated DB. | Developer 3 + Developer 2 |
| Admins can upload project-level documents | VERIFIED AND WORKING | IMPLEMENTED BUT UNVERIFIED | IMPLEMENTED BUT UNVERIFIED | `document.service.js:258-296` (`resolveLinks()` validates `projectId` belongs to `organisationId` and is visible in scope). `ProjectsPage.jsx` includes inline project documents section (commits `2c29f27`, `90dd0b2`). | Live browser mutation test in isolated DB. | Developer 3 + Developer 2 |
| Clients only view/download authorised purchased documents | PARTIALLY IMPLEMENTED | IMPLEMENTED BUT UNVERIFIED | PARTIALLY IMPLEMENTED | `document.repository.js:18-27` enforces `orgScope`, `archived_at IS NULL`, `visibility = 'shared'`, and project membership for `client_manager`. **No payment/entitlement model exists** — only free-text `Organisation.servicesPurchased` (`schema.prisma:363`). | Confirm with client whether `shared` + org/project assignment satisfies "purchased documents" or if an admin-assigned entitlement flag/table is required. | Developer 1 + Client sign-off |
| Deliverables belong to respective projects | VERIFIED AND WORKING | IMPLEMENTED BUT UNVERIFIED | IMPLEMENTED BUT UNVERIFIED | `schema.prisma:532-548` (`projectId` NOT NULL FK `onDelete: Restrict`). `deliverable.service.js:108-120` derives `organisation_id` from parent project. | Confirm inline deliverable creation/display on `ProjectsPage.jsx` if desired; live browser test. | Developer 1 + Developer 2 |
| Documents, folders, versions & deliverables preserve strict tenant isolation | VERIFIED AND WORKING | IMPLEMENTED BUT UNVERIFIED | PARTIALLY IMPLEMENTED | `document.repository.js:18-27`, `folder.repository.js:16-24`, `project.repository.js:12-18`, `deliverable.service.js:33-35`, `document-review.service.js:46-57`. Cross-tenant IDs return `404`. | Run isolated DB cross-tenant integration tests (`documents-cross-tenant.test.js`, `mp7-full-matrix.test.js`). | Developer 3 + Developer 4 |
| Existing secure document storage & download remain operational | IMPLEMENTED BUT UNVERIFIED | IMPLEMENTED BUT UNVERIFIED | PARTIALLY IMPLEMENTED | `storage.js`, `localDriver.js`, `s3Driver.js`, `upload.middleware.js`, `uploadRateLimit.js`, `clamavScanner.js`. Unit tests passed (`20/21`, 1 Windows symlink skip). Live ClamAV/S3 **not** configured in local `.env`. | Configure & test live ClamAV + S3 in staging; verify `REQUIRE_CLEAN_SCAN=true` behaviour. | Developer 3 + Ops/D1 |

---

## 4. Organisation-Level Document Audit

- **Direct org ownership:** `ct_documents.organisation_id` is **NOT NULL** (`schema.prisma:619`), with FK to `ct_organisations` (`onDelete: Restrict`). `project_id` and `deliverable_id` are nullable, so organisation-level documents exist independently of projects.
- **Folders:** `ct_folders` (`folder.repository.js`, `folder.service.js`) supports org-level folders (`project_id = NULL`), hierarchical `parent_id`, cycle detection (`assertNoCycle`), per-org row lock (`lockOrganisation`) preventing duplicate sibling names under concurrency, and soft-archive blocking when active children/documents exist.
- **APIs:**
  - `GET /api/consulting/admin/documents` (`document.read`)
  - `POST /api/consulting/admin/organisations/:orgId/documents` (`document.write`, `uploadRateLimit`, `parseSingleFileUpload`)
  - `GET /api/consulting/admin/documents/:documentId` (`document.read`, returns version history)
  - Download routes stream via `sendDownload()` with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store`, and `ETag`.
- **Logo compatibility:** `Organisation.logoDocumentId` exists (`schema.prisma:361`), and `document.service.js:uploadLogo()` stores logos privately under `ct_documents`/`ct_document_versions` with `projectId: null`, `visibility: 'shared'`, and `storage.validateLogoUpload` (5 MB default, 4096px / 16 MP decompression-bomb guard).
- **Observation on "purchased documents":** No document-level `is_purchased` / `entitlement` / `billing` table exists. All `visibility = 'shared'` org-wide documents (`project_id IS NULL`) are visible to client roles with `client.documents.read` (`client_admin`, `client_director`, `client_manager`, `client_training_coordinator`). `client_learner` does **not** hold `client.documents.read`.

---

## 5. Project-Level Document and Folder Audit

- **Project → Organisation FK:** `ct_projects.organisation_id` is NOT NULL (`schema.prisma:461`).
- **Project folders:** `ct_folders.project_id` is nullable; `folder.service.js:97-105` inherits parent folder's `project_id` and rejects mismatched subfolder `projectId` (`422`).
- **Cross-org / cross-project link protection:** `document.service.js:resolveLinks()` (lines 258–296) verifies:
  1. `deliverableId` belongs to `organisationId` and its parent project is visible in `req.scope`; rejects mismatch with `projectId`.
  2. `folderId` belongs to `organisationId` and is visible in `req.scope`; rejects mismatch with `projectId`.
  3. `projectId` belongs to `organisationId` and is visible in `req.scope`.
  Out-of-scope or cross-tenant references always throw `404` (never `403`, avoiding existence disclosure).
- **Privilege escalation guard:** `document.service.js:485-487` and `folder.service.js:153-155` block `client_manager` from setting `projectId: null` to detach a project record into org-wide scope (`403`).
- **UI:** Commit `90dd0b2` updated both `DocumentsPage.jsx` and `ProjectsPage.jsx` to render Open/Download icon buttons on document rows.

---

## 6. Deliverables and Versioning Audit

- **Deliverable → Project FK:** `ct_deliverables.project_id` is NOT NULL (`schema.prisma:534`). `deliverable.service.js:118` always copies `organisation_id` from the parent project (`project.organisation_id`), ignoring client-supplied values.
- **Deliverable visibility:** `deliverable.service.js:33-35` filters every query through `projectRepo.visibleProjectIds(scope)`.
- **Version history:** `ct_document_versions` preserves immutable versions, ordered `DESC` by `version_number`. Explicit SQL allowlists (`document.repository.js:40-47, 77-85`) **never** select `storage_key` or `storage_driver`.
- **Reviews & approvals:** `document-review.service.js` binds every review/approval strictly to `(document_id, document_version_id, organisation_id)`, prevents staff from approving on a client's behalf (`userType !== 'client'` → `403`), prevents clients from reviewing `internal` docs (`404`), and requires `review_requested` before approval.

---

## 7. Client Access and Tenant Isolation Findings

- **Admin dashboard & cross-org isolation:** Properly enforced server-side (`requireUserType('staff')`, `orgScope`, `assertOrgInScope`). Clients receive `403` on `/admin/dashboard` and `/client/dashboard`, and `404` on other organisations' IDs.
- **Same-organisation project isolation (`client_manager` vs `client_admin`/`client_director`):**
  - `client_manager`: **Isolated** to `ct_project_members` projects + org-wide `shared` documents (`project_id IS NULL`).
  - `client_admin` / `client_director`: **Org-wide** within their own organisation (`restrictToProjectMembership === false`). Changing this naively would trigger `denyProjectScoped` (`403`) on `assignment.routes.js:136`, `certificate.routes.js:125`, and `monitoring.routes.js:171`.
- **Client `document.visibility`:** Clients can **only** see `visibility = 'shared'`. Forced on upload (`document.service.js:331`) and filtered on list/get/download (`document.repository.js:23`).
- **`client_learner` gap (outside D3 document core, noted for D1/D2):** `client_learner` lacks `client.documents.read` (good), so consulting docs are isolated. However, `client_learner` training course catalog routes still return all active courses (tracked separately from D3).

---

## 8. Upload and Download Security Audit

| Control | Status | Verification Type & Evidence |
|---|---|---|
| Auth & Authz before file access | Verified | Source code (`document.routes.js`, `index.js`) |
| Allowed extensions & dangerous extension blocklist | Verified | Unit test PASS (`storage.js:36-42, 80-160`, `documents-storage.test.js`) |
| MIME + magic-byte validation | Verified | Unit test PASS (`storage.js:44-160`, `documents-storage.test.js`) |
| Double-extension & path traversal protection | Verified | Unit test PASS (`documents-storage.test.js`) |
| Max upload size (20 MB default / 100 MB ceiling; 5 MB logo) | Verified | Source code (`upload.middleware.js`, `storage.js:24-27`) |
| Hardened multipart parser (1 file, max 20 fields, no duplicate fields, RFC 5987 filename*) | Verified | Source code (`upload.middleware.js:1-250`) |
| Private storage & server-generated UUID keys | Verified | Unit test PASS (`localDriver.js`, `storage-drivers.test.js`) |
| Symlink escape protection | Partial (Windows skip) | Test #8 skipped on Windows (`EPERM` creating symlink without Admin/Dev Mode) |
| Upload rate limiting & concurrent cap | Verified (single-instance) | Source code (`uploadRateLimit.js`: 60/15m user, 2x org, 4 concurrent; in-memory default) |
| Fail-closed AV scanner & quarantine | Mocked/Unit PASS — **Live Unverified** | `AV_SCANNER_ENABLED` and `REQUIRE_CLEAN_SCAN` **not set** in `backend/.env`; ClamAV unit tests mocked |
| S3 private storage driver | Mocked/Unit PASS — **Live Unverified** | `STORAGE_DRIVER` **not set** in `backend/.env` (defaults to `local`); SigV4 mocked in tests |
| Secure download headers (`attachment`, `nosniff`, CSP sandbox, `no-store`) | Verified | Source code (`document.routes.js:38-46`) |
| DB/Storage cleanup on failure | Verified | Source code (`document.service.js:cleanupStoredFile`, `stageScanAndPromote`) |
| Sensitive key exposure (`storage_key`, `storage_driver`) | Verified | Explicit allowlist in `document.repository.js` + frontend security test PASS |

---

## 9. Database and Migration Verification

- **Prisma Schema:** `backend/prisma/schema.prisma` (`provider = "mysql"`).
- **Migrations Present on Disk (18 total):** `20261221132800_init_core` through `20261224150000_ct_d1_mp11_pdf_emails_jobs` (including `ct_documents`, `ct_document_reviews`, `ct_fk_restrict`).
- **Key Constraints Confirmed in Schema:**
  - `ct_projects.organisation_id` — NOT NULL, FK `Restrict`
  - `ct_deliverables.project_id` & `organisation_id` — NOT NULL, FK `Restrict`
  - `ct_documents.organisation_id` — NOT NULL, FK `Restrict`; `folder_id`, `project_id`, `deliverable_id` nullable
  - `ct_folders.organisation_id` — NOT NULL, FK `Restrict`; `parent_id`, `project_id` nullable
- **Live DB Verification:** **NOT VERIFIED** — `npx prisma migrate status` was cancelled after hanging in the sandboxed environment (no network access to DB). Actual MySQL version, applied migrations, and orphan counts must be verified directly against the target MySQL 8 database.

---

## 10. Browser and Responsive UI Verification

- **Status:** **BLOCKED / NOT EXECUTED** in this read-only sandboxed audit.
- No live browser session was executed against a running local/staging server with the imported database.
- Responsive checks at **390px, 768px, 1366px, and 1920px** and live click-through verification for Admin and Consulting Client screens remain pending for an authorised browser QA pass. Visual verification is **not** claimed from JSX/CSS inspection alone.

---

## 11. Automated Test Results (Safe Read-Only Subset Only)

> `backend` `npm test` was **intentionally NOT run** because `tests/helpers/prepare-test-db.js` targets a database.

| Command | DB Used | Total | Passed | Failed | Skipped | Notes |
|---|---|---:|---:|---:|---:|---|
| `node --test "BEAUMONT-CONSULTING/backend/tests/unit/documents-storage.test.js" "BEAUMONT-CONSULTING/backend/tests/unit/antivirus-scanner.test.js" "BEAUMONT-CONSULTING/backend/tests/unit/storage-drivers.test.js" "BEAUMONT-CONSULTING/backend/tests/unit/permissions.test.js"` | None (in-memory / temp dir) | 21 | 20 | 0 | 1 | Windows symlink assertion skipped (`EPERM`) |
| `node --test "BEAUMONT-CONSULTING/frontend/tests/routes-and-permissions.test.js" "BEAUMONT-CONSULTING/frontend/tests/documents-security-ui.test.js"` | None | 8 | 8 | 0 | 0 | Covers D2-MP7 invariants & client dashboard removal |

---

## 12. Existing Functionality That Must Remain Untouched

- `ct_documents`, `ct_document_versions`, `ct_folders`, `ct_document_reviews` schema and relationships.
- `document.service.js`, `document.repository.js`, `folder.service.js`, `folder.repository.js`, `document-review.service.js`.
- `upload.middleware.js`, `uploadRateLimit.js`, `config/storage.js`, `config/storage/*`, `config/antivirus/*`.
- `document.service.js:uploadLogo()` and `Organisation.logoDocumentId`.
- Staff `/overview` admin dashboard and `requireUserType('staff')` router separation.

---

## 13. Missing Functionality

1. Explicit client decision / model for **"purchased documents" entitlement** (if `shared` + org/project scope is insufficient).
2. Confirmation & implementation (if required) of **`client_admin`/`client_director` project-membership scoping**.
3. Production-configured **live ClamAV (`AV_SCANNER_ENABLED=true`, `REQUIRE_CLEAN_SCAN=true`)** and/or **S3 driver** + Redis/DB store for `uploadRateLimit` in multi-instance deployments.
4. Live **MySQL 8** migration & orphan check.
5. Live **browser & responsive verification** (390/768/1366/1920px).
6. Updating legacy backend integration tests that still assert `GET /client/dashboard` returns `200`.

---

## 14. Security Risks Prioritised (P0–P3)

| Priority | Risk | Details |
|---|---|---|
| **P1** | `AV_SCANNER_ENABLED` & `REQUIRE_CLEAN_SCAN` unset locally | Unscanned files can be uploaded and downloaded unless enabled in deployment env. |
| **P1** | Potential over-broad project visibility for `client_admin` / `client_director` | If client intends *explicit per-project assignment* for all consulting clients, these two roles currently bypass `ct_project_members`. |
| **P2** | In-memory `uploadRateLimit` store | Accurate only on a single Node instance; needs shared store for multi-instance production. |
| **P2** | Symlink escape test skipped on Windows | Must run in Linux CI / container to prove symlink protection end-to-end. |
| **P2** | Legacy backend tests expect `/client/dashboard` `200` | Must be updated to assert `403` after client dashboard removal. |
| **P3** | `FILE_OWNERSHIP.md` references legacy Knex paths | Documentation drift vs actual Prisma structure. |

---

## 15. Developer Coordination Requirements

- **Developer 1:** Confirm `client_admin`/`client_director` project-scoping policy (and decouple `denyProjectScoped` if tightened); confirm whether a purchased-document entitlement flag is required; update legacy `/client/dashboard` tests; run `prisma migrate status` on target MySQL 8 DB.
- **Developer 2:** Support live responsive browser verification (390/768/1366/1920px) of `DocumentsPage.jsx`, `ProjectsPage.jsx`, and client redirect flow.
- **Developer 3:** Own live AV/S3 staging verification, document/folder/deliverable cross-tenant regression on isolated MySQL 8, and any entitlement check if approved.
- **Developer 4 (QA):** Execute full end-to-end acceptance matrix across orgs, roles, and viewports.

---

## 16. Remaining D3-MP2–MP7 Roadmap

| Milestone | Scope | Existing / Reusable | Missing Work | Owner |
|---|---|---|---|---|
| **D3-MP2** | Organisation-level document management | `ct_documents`, `ct_folders`, `document.routes.js`, `DocumentsPage.jsx`, `uploadLogo()` | Confirm entitlement rule; live DB & browser verification for org docs/folders | D3 + D1/D2 |
| **D3-MP3** | Project-level folders & documents | `folder.service.js`, `resolveLinks()`, `ProjectsPage.jsx` inline docs | Live mutation & cross-project link rejection verification in isolated DB | D3 + D2 |
| **D3-MP4** | Project deliverables & document versioning | `ct_deliverables`, `ct_document_versions`, `document-review.service.js` | Live version-history & approval flow verification | D3 + D1/D2 |
| **D3-MP5** | Client access restrictions & tenant isolation | `authorize.js`, `orgScope`, `client.dashboard` removed | Resolve `client_admin`/`client_director` policy; run cross-tenant suite on isolated DB | D1 + D3 |
| **D3-MP6** | Secure upload/download & antivirus verification | `storage.js`, `localDriver`, `s3Driver`, `clamavScanner`, `uploadRateLimit` | Live ClamAV + `REQUIRE_CLEAN_SCAN=true` + Linux symlink test + S3 check | D3 + Ops |
| **D3-MP7** | Final integration, security QA & regression | Existing suites + `D3_MP7_*` templates | Update legacy `/client/dashboard` tests; responsive browser QA (390–1920px); final sign-off | D4 + All |

---

## 17. Git Status & Source Non-Modification Confirmation

- No existing backend, frontend, configuration, `.env`, dependency, or database files were modified during this audit.
- The **only** new file created is `docs/consulting-portal/D3_MP1_DOCUMENT_MANAGEMENT_SECURITY_AUDIT.md`.

---

## 18. Final GO / NO-GO Decision

1. **Is organisation-level document management already working?** Yes in backend code and UI components; live DB/browser mutation testing pending.
2. **Is project-level document management already working?** Yes in backend code (`resolveLinks`, `folder.service.js`) and inline on `ProjectsPage.jsx`; live DB/browser testing pending.
3. **Are deliverables correctly linked to projects?** Yes (`ct_deliverables.project_id` NOT NULL, `organisation_id` derived from parent project).
4. **Are project and organisation restrictions enforced server-side?** Org isolation and admin dashboard blocking are verified server-side. Same-org project isolation is enforced for `client_manager` only.
5. **Can clients access unassigned projects or documents?** `client_manager` cannot; `client_admin` and `client_director` currently can access all projects and `shared` docs within their **own** organisation (never other organisations).
6. **Is private document storage working?** Yes in local driver unit tests (`20/21`, 1 Windows symlink skip). Live S3 is unconfigured/unverified.
7. **Is upload/download security verified?** Source code and unit tests verified; live ClamAV scanning and `REQUIRE_CLEAN_SCAN=true` are **not** yet enabled/verified.
8. **What functionality is missing specifically within Developer 3's scope?** Live ClamAV/S3 verification, Linux symlink verification, shared rate-limit store for multi-instance prod, and isolated MySQL 8 document regression execution.
9. **What changes require Developer 1 or Developer 2 coordination?** D1: `client_admin`/`client_director` scoping decision, entitlement decision, legacy `/client/dashboard` test updates, live MySQL 8 `migrate status`. D2: live responsive browser QA across 4 viewports.
10. **Can Developer 3 proceed with D3-MP2?** **Yes, conditionally.**

### Final Status: **B. CONDITIONALLY READY FOR D3-MP2**

*(Stop here as instructed — awaiting approval before starting D3-MP2.)*
