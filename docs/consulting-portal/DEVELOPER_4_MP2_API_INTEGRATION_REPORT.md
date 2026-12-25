# Developer 4 — D4-MP2 API Integration & Contract Testing Report

**Date:** 25 December 2026  
**Role:** Developer 4 (strictly additive — zero D1/D2/D3 files modified)  
**Branch / HEAD:** `main` @ `2641794` *(synced with `origin/main`; no changes since D4-MP1)*  
**Pre-existing Uncommitted Files Preserved:** All 11 pre-existing modified files (`backend/package.json`, `backend/package-lock.json`, 5 backend branding/test files, `frontend/.env`, `frontend/index.html`, `MfaSecurityPage.jsx`, `SettingsSupportPage.jsx`), `DEVELOPER_4_MP1_AUDIT_REPORT.md`, `.DS_Store`, and `frontend/dist.zip`.

---

## 1. Executive Summary

Completed programmatic API route/contract auditing across all **279** backend Express routes and **211** frontend API call sites (`126` literal + `85` dynamic), executed live read-only HTTP contract & RBAC/negative checks against `http://127.0.0.1:4000`, created an automated **D4-MP2 API contract test suite**, and re-verified unit suites + isolated production build.

- **Route Parity:** **PASS** — `0` unmatched literal frontend API URLs or HTTP methods across all `126` checked call sites.
- **Automated Tests:** **`63 / 63` PASS** frontend unit + D4-MP2 contract tests (`168.28 ms`, repo root cwd) · **`41 / 41` PASS** backend unit tests (`932.94 ms`, unsandboxed for local TCP ClamAV test).
- **Production Build:** **PASS** (`78` modules, `701 ms`, isolated `/tmp/d4-mp2-dist`, cleaned immediately; tracked `frontend/dist/index.html` untouched).
- **New Contract Mismatches Discovered (beyond D4-MP1):**
  1. **`CertificateCompliancePanel` exports `training-certificates` (`session_only`) instead of `certificate-compliance` (unified session + e-learning lifecycle report)** — and live `GET /admin/reports/certificate-compliance?format=json` already returns **`200`** on `beaumont_dev`!
  2. **`REPORT_DEFINITIONS` in `frontend/src/constants.js` is missing 5 of 12 backend report types** (`organisation-compliance`, `training-assessments`, `certificate-compliance`, `training-assignments`, `training-compliance`).
  3. **`CourseLmsViewer.jsx` blindly POSTs lesson `in_progress` on open without checking `client.training.self.complete`** (and swallows `403`/errors silently).
  4. **Documentation vs Code Drift (`API_CONTRACTS.md`):**
     - `POST /auth/login` returns `{ token, user }` and `GET /auth/me` returns flat Session (frontend handles both correctly), vs envelope rule `{ data: ... }`.
     - Org logo contract docs say `MAX_LOGO_BYTES` (`2 MB`, allows `gif`), whereas actual code (`storage.js` + `OrganisationLogoCard.jsx`) enforces `MAX_LOGO_UPLOAD_BYTES` (`5 MB`, rejects `gif`).
- **Ownership Compliance:** No D1, D2, or D3 source files were edited — all defects belonging to D1/D2/D3 are documented with exact line-level remediation steps.

---

## 2. APIs Audited Module-wise

| Module | Routes Checked | Status | Notes |
|---|---|---|---|
| **A. Auth & User Management** (`/auth/*`, `/me/*`, `/admin/staff`, `/admin/roles-permissions`, `/admin/organisations/:id/users`, `/client/users`) | Login, logout, `/auth/me`, MFA, forgot/reset/invite, role permissions, client users | **PARTIAL** | Live `200`/`401`/`403`/`422` verified (`no token → 401`, bad body → `422`, cross-area → `403`). `d46de6f` removed `client.dashboard`, orphaning `GET /client/dashboard` (`403` for all clients). `ClientOrganisationPage.jsx` omits `client_learner`. |
| **B. Consulting Client Portal** (`/admin|/client` organisations, logo, projects, members, milestones, updates, tasks, deliverables, documents, folders, reviews, actions, meetings, messages, support) | All CRUD + upload/download + member scoping | **PARTIAL** | Live `200` on `/client/organisation`, `/client/projects` (`client_admin`: `2`, `client_manager`: `1`), `/client/deliverables`, `/client/documents`, `/client/folders/tree`, `/admin/projects`, `/admin/deliverables`, `/admin/documents`. Client query with `organisationId` properly returns **`422`**. Blocked at UI layer by `ProjectsPage.jsx` P0 merge crash (`D4-01`) and undefined modal CSS (`D4-04`). |
| **C. LMS, Outcomes, Certificates & Reminders** (`/admin|/client/training*`, `/verify/*`, `/playback/*`, `/admin/certificates*`, `/training-outcomes`) | Courses, modules, lessons, materials, playback-token, quizzes, attempts, progress, assignments, certificates, verify, reminders, outcomes | **PARTIAL** | Static route parity `0` unmatched. Live `200` on `/admin/courses`, `/admin/training-sessions`, `/client/training/courses`, `/client/training/certificates`. `GET /playback/not-a-valid-jwt` → `422`; `GET /verify/certificates/bad` → `422`. **FAIL/BLOCKED:** `GET /verify/certificates/INVALID...` → `500` (stale Prisma client / pending `20261224150000` migration); D1-MP6/10/11 compliance/assignment/renewal/jobs endpoints return `403` on `beaumont_dev` (stale `rbac.role_permissions` in `ct_settings`). **HIGH gap:** `client_learner` not restricted to assigned courses. D1-MP13 outcomes & D1-MP9 playback-token / short-answer grading not yet wired in frontend. |
| **D. Manager Dashboard & Reports** (`/admin/dashboard`, `/admin/reports/:type`, `/client/reports/:type`, `/training-compliance/*`, `/jobs/*`) | 12 report types (`json/csv/xlsx/pdf`), compliance summaries, job/email monitoring | **PARTIAL** | Live `200` on `/admin/dashboard`, `training-attendance?format=csv`, `training-certificates?format=xlsx|pdf`, `certificate-compliance?format=json`, `organisation-compliance?format=json`, `training-assessments?format=json`; `client-activity` → `403` for clients. **`500`** on `training-assignments` & `training-compliance` reports (pending migration `20261224120000`). **Contract mismatch:** frontend `REPORT_DEFINITIONS` omits 5 types; `CertificateCompliancePanel` exports `training-certificates` (`session_only`). |

---

## 3. API Contract Mismatches Discovered

| ID | Severity | Area | Contract Mismatch | Exact Evidence |
|---|---|---|---|---|
| **C4-01** | **HIGH** | Reports / Compliance Export | `CertificateCompliancePanel` exports `/reports/training-certificates` (backend explicitly scopes that legacy report to **`session_only`**), omitting e-learning certs and lifecycle fields. Should use `/reports/certificate-compliance`. | `frontend/src/components/TrainingLifecycleViews.jsx`, `docs/consulting-portal/API_CONTRACTS.md` (D1-MP7) |
| **C4-02** | **HIGH** | Reports Catalogue | Backend `REPORT_TYPES` exposes **12** report types; frontend `REPORT_DEFINITIONS` only lists **7** — missing `organisation-compliance`, `training-assessments`, `certificate-compliance`, `training-assignments`, `training-compliance`. | `backend/src/modules/consulting/reports/report.validation.js:5-19` vs `frontend/src/constants.js` |
| **C4-03** | **MEDIUM** | Lesson Progress Auth | `CourseLmsViewer.jsx` auto-fires `POST .../lessons/:lessonId/progress { status: "in_progress" }` on lesson open without checking `permissions.has("client.training.self.complete")`, swallowing errors silently. | `frontend/src/components/CourseLmsViewer.jsx:257-268` |
| **C4-04** | **MEDIUM** | Auth Route Orphan | `authorize.js` (`d46de6f`) removed `'client.dashboard'` from all 5 client roles, leaving `GET /api/consulting/client/dashboard` unreachable (`403` live for `client_admin`). | `backend/src/core/middleware/authorize.js:70-120`, `backend/src/modules/consulting/index.js:271` |
| **C4-05** | **MEDIUM** | Download Security Headers | `certificate.routes.js` (`d46de6f`) dropped `private` from `Cache-Control` and replaced `storage.buildContentDisposition(safeFilename)` with a raw template literal. | `backend/src/modules/consulting/certificates/certificate.routes.js:16-17` |
| **C4-06** | **LOW** | Docs vs Implementation | `API_CONTRACTS.md` documents `{ data: ... }` for single items and `MAX_LOGO_BYTES` (`2 MB`, allows `gif`). Actual code returns flat `{ token, user }` / flat `Session` on auth routes and enforces `MAX_LOGO_UPLOAD_BYTES` (`5 MB`, rejects `gif`) in both `storage.js:26,299-310` and `OrganisationLogoCard.jsx:4-5`. | `docs/consulting-portal/API_CONTRACTS.md:12,88-91`, `backend/src/config/storage.js:26,299-310`, `frontend/src/components/OrganisationLogoCard.jsx:4-5` |

---

## 4. Issues Fixed (Developer 4 Ownership Only)

1. **Created automated API contract test suite:** `frontend/tests/d4-mp2-api-contracts.test.js` (uses `import.meta.dirname`, works from any cwd):
   - Verifies all `126` static literal frontend API calls match mounted backend Express routes + HTTP methods (`279` routes).
   - Verifies client request builders (`buildDocumentUploadFields`, `buildAssignmentListQuery`, `buildLearnerPickerQuery`, `buildMyAssignmentsQuery`, `buildProjectDeliverablesQuery`) never send `organisationId` or `visibility` overrides.
   - Verifies all frontend `REPORT_DEFINITIONS` exist in backend `REPORT_TYPES`.
   - Verifies `apiRequest()` handling of `401` (with/without `skipUnauthorizedHook`), `403`, `404`, `422` (preserving `details[]`), and `429`.
   - Verifies quiz answer payload deduplication, assignment payload strictness, upload validation (`pdf` pass, `.php.pdf` & `.svg` rejected), public verify code parsing, `Content-Disposition` traversal stripping, and `NOTIFICATION_TYPES` count (`25`).
2. **Created this report:** `docs/consulting-portal/DEVELOPER_4_MP2_API_INTEGRATION_REPORT.md`.

*(Strictly respected `FILE_OWNERSHIP.md` — did NOT modify D1, D2, or D3 source files.)*

---

## 5. Issues Blocked by Other Developers (Actionable Handoff)

- **Developer 1 (`backend/src/core/**`, `index.js`, `reports/`, `training-assignments/`, `training-outcomes/`, DB ops):**
  1. Fix `loadRolePermissionsFromDb()` in `authorize.js:166-178` so stale `ct_settings` rows merge new default permissions instead of stripping them (currently causing `403` on live `beaumont_dev`).
  2. Reconcile orphaned `GET /client/dashboard` (`client.dashboard` removed in `d46de6f`).
  3. Apply the 4 pending migrations (`20261224100000`, `20261224120000`, `20261224150000`, `20261225100000`) + regenerate Prisma Client (`npm run prisma:generate`) to resolve live `500`s on `/verify/certificates/*`, `training-assignments`, and `training-compliance` reports.
  4. Update `API_CONTRACTS.md` envelope & logo size/type sections (`C4-06`).
  5. Confirm policy & design for `client_learner` assigned-course gating and D4-MP5 homework/submission portal.
- **Developer 2 (`frontend/**`):**
  1. **P0:** Fix `ProjectsPage.jsx` merge splices (lines 163–245 & 631–715).
  2. **HIGH:** Switch `CertificateCompliancePanel` export to `/reports/certificate-compliance` (`C4-01`), and add the 5 missing report types to `constants.js` `REPORT_DEFINITIONS` (`C4-02`).
  3. **MEDIUM:** Gate `POST .../lessons/:lessonId/progress` & `markLessonComplete` in `CourseLmsViewer.jsx` on `client.training.self.complete` (`C4-03`).
  4. **P1 (from D4-MP1):** Add 17 missing CSS classes / 4 missing tokens / fix 10 hex fallbacks & 2 duplicate `@media` blocks, fix 4 `cwd`-dependent tests, add `client_learner` to `ClientOrganisationPage.jsx`, remove orphaned `LearnerDashboardPanel.jsx`, update `portals.js`.
- **Developer 3 (`storage.js`, `documents/`, `folders/`, `training/`):**
  1. Restore `Cache-Control: private, no-store` and `storage.buildContentDisposition(safeFilename)` in `certificate.routes.js:16-17` (`C4-05`).
  2. Check missing physical file in `beaumont_dev` private storage causing `404` on first client doc download.
  3. Add optional assigned-course filter in `training.service.js` / `training.lms.service.js` once Developer 1 confirms policy.

---

## 6. Tests Executed & Exact Pass / Fail Counts

| Suite | Command | Result | Details |
|---|---|---|---|
| Frontend Unit + D4-MP2 Contracts | `cd <repo> && node --test frontend/tests/*.test.js` | **PASS (63 / 63)** | `0` fail, `0` skipped, `168.28 ms` *(includes 5 new D4-MP2 contract tests; 1 initial test signature mismatch in `buildProjectDeliverablesQuery` fixed and re-run)* |
| Backend Unit Suite | `node --test backend/tests/unit/*.test.js` | **PASS (41 / 41)** | `0` fail, `0` skipped, `932.94 ms` (unsandboxed so local TCP ClamAV test runs) |
| Live Read-Only API Contract Checks | `node` fetch script against `http://127.0.0.1:4000/api/consulting` (`46` checks) | **PARTIAL** | All unauth `401`, validation `422`, cross-area `403`, core `200`, `certificate-compliance` `200`, `organisation-compliance` `200`, `training-assessments` `200`, `client_manager` scoping (`1` proj vs `2` for `client_admin`) **PASS**. `verify/certificates/INVALID...` & `training-assignments`/`training-compliance` reports returned **`500`** (pending migrations); D1-MP6/10/11 endpoints returned **`403`** (stale `rbac.role_permissions`). `admin@xyz-health.demo.test` login returned no token (live cross-tenant IDOR check **BLOCKED** without retrying lockout). All active test sessions logged out. |
| Backend Integration / Security / Isolation (`37` files) | *Not executed* | **BLOCKED** | Not run to preserve database state and avoid `beaumont_test` mutations without explicit test-DB execution approval. |

---

## 7. Production Build Results

- Command: `frontend/node_modules/.bin/vite build frontend --outDir /tmp/d4-mp2-dist --emptyOutDir && rm -rf /tmp/d4-mp2-dist`
- Status: **PASS** (`78` modules, `701 ms`):
  - `index.html` — `1.02 kB` (`gzip: 0.53 kB`)
  - `assets/beaumont-icon-uaqqxoxl.png` — `51.30 kB`
  - `assets/index-X9Xvzfel.css` — `81.77 kB` (`gzip: 13.57 kB`)
  - `assets/index-Ch5f3upT.js` — `689.32 kB` (`gzip: 169.71 kB`) *(Vite >500 kB chunk notice)*

---

## 8. Security & Tenant-Isolation Findings

- **PASS:** Every single static literal frontend API call maps to a mounted Express route. Unauthenticated requests return `401 UNAUTHENTICATED`, malformed UUIDs/bodies/unknown `organisationId` on client routes return `422 VALIDATION_FAILED`, cross-area `/admin` ↔ `/client` requests return `403 FORBIDDEN`, and `client_manager` sees only assigned project (`1` vs `2` for `client_admin`) and receives `403` on org-wide compliance/assignments/users. All responses include `X-Content-Type-Options: nosniff`.
- **HIGH (Open):** `client_learner` can still access and attempt unassigned active courses (`training.service.js`, `training.lms.service.js`).
- **HIGH (Env/Config):** Stale `rbac.role_permissions` override in `beaumont_dev` strips new default permissions on startup.
- **MEDIUM (Open):** `certificate.routes.js` dropped `private` on `Cache-Control`; `VITE_DEMO_MODE=true` active in `frontend/.env`.
- **BLOCKED:** Live cross-tenant IDOR (`admin@abc-care.demo.test` → XYZ project ID) could not complete because `admin@xyz-health.demo.test` returned no token on first attempt (not retried to prevent account lockout).

---

## 9. Remaining Integration Gaps

1. Unwired frontend UIs: D1-MP9 (`playback-token` video player, material uploads, quiz/question builder, manual grading), D1-MP10 (`overview`, `learners/:userId`, `courses`, `certificate-expiry`, `reminders`), D1-MP11 (`email-deliveries`, `jobs`, `pdf-status`/`retry`), D1-MP13 (`training-outcomes`).
2. Missing 5 report types in `ReportsPage.jsx` (`constants.js`).
3. Missing homework/assignment submission portal & 2D training matrix view/export.
4. `ProjectsPage.jsx` merge corruption & 17 undefined CSS classes / 4 undefined tokens.
5. `backend/tests/{integration,security,tenant-isolation}` (`37` files) pending isolated `beaumont_test` execution.

---

## 10. Files Created / Modified by D4-MP2

- **Created:** `frontend/tests/d4-mp2-api-contracts.test.js`
- **Created:** `docs/consulting-portal/DEVELOPER_4_MP2_API_INTEGRATION_REPORT.md`
- **Modified:** **None** (zero D1/D2/D3 source, config, schema, package, or `tokens.css` files touched).

---

## 11. Git Status & Current HEAD

- **HEAD:** `main` @ `2641794` *(synced with `origin/main`; zero commits/pushes performed).*
- **Added untracked files from D4-MP1/MP2:** `docs/consulting-portal/DEVELOPER_4_MP1_AUDIT_REPORT.md`, `docs/consulting-portal/DEVELOPER_4_MP2_API_INTEGRATION_REPORT.md`, `frontend/tests/d4-mp2-api-contracts.test.js`.
- All 11 pre-existing uncommitted local edits remain intact and untouched.

---

## 12. Production Readiness Assessment

- **Overall Readiness:** **NO (BLOCKED)**
- **API Contract Hygiene:** **PARTIAL** (`0` broken literal URLs, `63/63` & `41/41` unit/contract tests PASS, clean build; blocked by `C4-01`–`C4-05`, `ProjectsPage.jsx` crash, unassigned-course access gap, 4 pending migrations, and stale `rbac.role_permissions`).
- **Next Priority:** Coordinate D2 fixes (`ProjectsPage.jsx`, `C4-01`, `C4-02`, `C4-03`, modal CSS) alongside D1 fixes (`authorize.js` merge, 4 migrations, `prisma generate`, `/client/dashboard` reconciliation) and D3 header fix (`C4-05`), then run all 37 backend integration/security/isolation suites against `beaumont_test`.
