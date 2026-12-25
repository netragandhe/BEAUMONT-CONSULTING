# Developer 4 — D4-MP7: Training Matrix, Compliance Dashboard & Compliance Report Verification Report

- **Date:** 2026-12-25
- **Role:** Developer 4 — QA, Integration Verification & Security Testing
- **Milestone:** D4-MP7 — Training Matrix, Training Compliance Dashboard & Compliance Report E2E Verification
- **Branch / Baseline HEAD:** `main` @ `30e376b` (synced with `origin/main`)
- **Mode:** Comprehensive Functional QA + Security Audit + Strictly Additive Automated Tests (`FILE_OWNERSHIP.md` respected; zero D1/D2/D3 files modified)
- **Final Production-Readiness Decision:** **FAIL** *(Do not deploy to production until open P1 security defect `D4-MP4-03`, pending DB migrations `D4-MP5-02` / `ct_training_submissions`, and blocked isolated-DB / browser E2E checks are resolved.)*

---

## 1. Executive Summary

Developer 4 audited the Beaumont Consulting & Training Portal's newly delivered **Training Matrix**, **Mandatory Training Compliance Dashboard**, **Compliance Monitoring Jobs**, **Certificate Expiry & Renewal Pipeline**, **Learner Course Access Controls**, and **JSON/CSV/XLSX/PDF Compliance Reports** on `main` @ `30e376b` (covering Developer 1's `a9f4137` and Developer 2's `f5f77ad`).

### Key Highlights
- **Major Prior Security/RBAC Blockers Verified FIXED Live & In Automated Regression Tests:**
  - **`D4-MP5-01` (P0 — FIXED):** `backend/src/core/middleware/authorize.js` now tracks `UNTRACKED_LATER_PERMISSIONS` and `knownPermissions`, so stale `ct_settings` role-permission overrides automatically retain newly added compliance/assignment permissions (`training.compliance.read`, `client.training.compliance.read`, `training.assign`, `client.training.assign`). Confirmed live on `127.0.0.1:4000` (`sa_overview: 200`, `sa_assignments: 200`, `ca_matrix: 200`).
  - **`D4-MP4-01` / `D4-02` (P1 — FIXED) & `D4-MP4-05` (P2 — FIXED):** `backend/src/modules/consulting/training/training.access.js` (`learnerCourseFilter` + `assertLearnerCourseAccess`) now restricts `client_learner` to assigned (non-cancelled) courses or non-revoked certificates across courses, LMS lessons/quizzes, progress, and learning outcomes. Confirmed live (`cl_courses: 0`, unassigned course/progress/quizzes/outcomes all return `404`).
- **Training Matrix & Compliance Exports Verified Working End-to-End (Read-Only Live + Automated):**
  - Live `GET /admin/training-compliance/matrix` and `GET /client/training/compliance/matrix` returned valid JSON (`200`, `5ms`), CSV (`200`, `text/csv; charset=utf-8`), XLSX (`200`, valid `PK` ZIP archive, `7,055` bytes), and PDF (`200`, valid `%PDF-` document, `1,802` bytes) with CWE-1236 formula-injection neutralization and `X-Content-Type-Options: nosniff`.
- **Open Blockers Preventing Production Sign-Off (`FAIL`):**
  1. **`D4-MP4-03` (P1 / HIGH — STILL OPEN LIVE):** `GET /api/consulting/client/training/certificates` returns `200 OK` with organisation-wide certificates to project-scoped `client_manager`, bypassing the `denyProjectScoped` (`403`) enforced on compliance/matrix/report routes.
  2. **`D4-MP5-02` & Unapplied Migration (P2 / Ops):** `beaumont_dev` still has 1 unfinished migration (`20261225100000_ct_learning_outcomes`) and lacks the `ct_training_submissions` table introduced in `a9f4137`.
  3. **New D4-MP7 Findings:** `D4-MP7-01` (P2: `report.formatter.js` omits `private` from `Cache-Control: no-store` and bypasses RFC 5987 `Content-Disposition`), `D4-MP7-02` (P2: `GET /admin/training-compliance/jobs` & `/jobs/runs` lack platform-admin role restriction, exposing global scheduler state to org-scoped `consultant`/`trainer`), and `D4-MP7-03` (P3: dangling `aria-labelledby` IDs in `TrainingComplianceDashboard.jsx`).
  4. **Environment Verification Gaps (`BLOCKED`):** No isolated `beaumont_test` MySQL database is provisioned (`4` Part B MySQL E2E tests cleanly skipped as `BLOCKED`), and interactive headless Chrome is blocked by macOS `DevToolsActivePort` `EPERM`.

---

## 2. Initial Git & Workspace Audit

| Check | Result |
|---|---|
| Repository | `/Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING` |
| Active Branch | `main` |
| Baseline Commit | `30e376b` (`test(d4-mp6,d4-mp7): add document/deliverable and training compliance QA suites and reports`) |
| Recent Feature Commits Audited | `a9f4137` (D1: assignment submissions, training matrix, learner course access, stale RBAC merge), `f5f77ad` (D2: `TrainingMatrix.jsx`, `AssignmentSubmissions.jsx`, `SubmissionReviewQueue.jsx`, `trainingSubmissionsUtils.js`) |
| Ownership Compliance | `docs/consulting-portal/FILE_OWNERSHIP.md` strictly observed — **0** D1, D2, D3, Prisma, dependency, `.env`, or `frontend/dist` files modified |
| Git Mutations Performed | **None** (zero commits, pushes, pulls, resets, stashes, or branch switches) |

---

## 3. Environment & Database Safety Confirmation

Read-only inspection of local MySQL (`127.0.0.1:3307`) and live backend (`http://127.0.0.1:4000/api/consulting`) confirmed:

| Check | Verified Observation |
|---|---|
| `beaumont_dev` Mutations | **ZERO** — strictly read-only GET probes + clean `POST /auth/logout` (`204`) on all 6 seeded demo sessions |
| Isolated `beaumont_test` DB | **ABSENT** (`SHOW DATABASES` confirmed `beaumont_dev` only; no `beaumont_test` database exists) |
| `_prisma_migrations` State (`beaumont_dev`) | `20` recorded rows; **1 unfinished migration:** `20261225100000_ct_learning_outcomes` (`finished_at IS NULL`) |
| `ct_training_submissions` Table (`beaumont_dev`) | **MISSING** (`hasSubmissionsTable: false` — new migration from `a9f4137` has not been applied to `beaumont_dev`) |
| Test Database Safety Guard | All D4-MP7 Part B DB tests verify `/_test$/i.test(dbName)` before connecting and cleanly `t.skip('BLOCKED: ...')` when `beaumont_test` is absent |
| Live API Server | Running on `http://127.0.0.1:4000` with latest `a9f4137` code loaded |

---

## 4. Training Matrix Functionality Results

Audited `backend/src/modules/consulting/training-assignments/assignment.matrix.js`, `assignment.routes.js`, `assignment.validation.js`, and `frontend/src/components/TrainingMatrix.jsx`:

| Capability | Verification Method | Status | Evidence |
|---|---|---|---|
| Staff matrix requires `organisationId` UUID | Supertest Part A + Live | **PASS** | Missing or malformed `organisationId` returns `422`; valid Org A UUID returns `200` (`5ms`, `courses: 0`, `rows: 5`) |
| Client matrix binds automatically to `req.principal.organisationId` | Supertest Part A + Live | **PASS** | `client_admin` `GET /client/training/compliance/matrix` returns `200`; passing `?organisationId=<orgB>` returns `422` |
| Includes both mandatory & optional assignments; excludes `cancelled` | Code Audit (`applicableSql` passes `{ includeOptional: true }`) | **PASS** | `assignment.matrix.js:23-30` delegates to `compliance.applicableMandatorySql(..., { includeOptional: true })` |
| Cell state calculation (`completed`, `expired`, `overdue`, `in_progress`, `not_started`) | Code Audit + Frontend Unit | **PASS** | Deterministic state labels & tones verified in backend `STATE_LABELS` and frontend `matrixStateLabel` / `matrixStateTone` |
| Export limit & PDF column guard (`MAX_EXPORT_LEARNERS = 5000`, `MAX_PDF_COURSES = 10`) | Code Audit + Security Test | **PASS** | Oversized PDF course grids return clear `422` directing user to filter or export CSV/XLSX; `X-Export-Truncated` & `X-Export-Limit` headers set |
| Audit trail on matrix export (`report.exported`) | Code Audit (`assignment.matrix.js:119-124`) | **PASS** | Records `organisationId`, `reportType: 'training-matrix'`, `format`, `rowCount`, `truncated` |
| Multi-course populated MySQL matrix aggregation E2E | Part B (`beaumont_test`) | **BLOCKED** | Skipped cleanly because `beaumont_test` DB does not exist |

---

## 5. Compliance Dashboard & Monitoring Results

Audited `assignment.compliance.js`, `jobs/monitoring.routes.js`, and live responses on `http://127.0.0.1:4000`:

| Endpoint | Role Tested Live / Part A | HTTP Status | Notes |
|---|---|---|---|
| `GET /admin/training-compliance/overview` | `super_admin` (live), `consultant`/`trainer` (Part A) | `200` / `404` on unassigned org | `D4-MP5-01` verified FIXED live |
| `GET /admin/training-compliance/learners` | `super_admin` (live) | `200` | Paginated per-learner mandatory compliance + overdue + cert counts |
| `GET /admin/training-compliance/courses` | `super_admin` (live) | `200` | Course-level `applicable`, `completedValid`, `overdue`, `expired`, `currentCompliancePercentage` |
| `GET /admin/training-compliance/summary` | `super_admin` (live) | `200` | Certificate summary rollup operational |
| `GET /admin/training-compliance/notifications-summary` | `super_admin` (live) | `200` | Scoped by `orgScope` when `organisationId` provided |
| `GET /admin/training-compliance/jobs` | `super_admin` (live) | `200` | **Finding `D4-MP7-02`:** also accessible to `consultant`/`trainer` (global schedule/lock state lacks admin-only guard) |
| `POST /admin/training-compliance/jobs/:jobName/run` | `super_admin`/`admin` vs `consultant`/`trainer` (Part A) | `200` vs `403` | Properly restricted via `requireRole('super_admin', 'admin')` |
| `GET /client/training/compliance/overview` | `client_admin` (live) / `client_manager` & `client_learner` (live) | `200` / `403` / `403` | Enforces `requirePermission` + `denyProjectScoped` |
| `GET /client/training/compliance/summary` | `client_admin` (live) | `200` | Tenant-isolated to caller's organisation |

---

## 6. Assignment & Learner Progress Reconciliation

- **Mandatory vs Optional Separation:** `assignment.compliance.js` calculates compliance percentages strictly over mandatory assignments (`assignment_type = 'mandatory'` or mandatory course) excluding `cancelled` assignments. Optional courses are excluded from compliance denominators so optional completions never inflate mandatory compliance %.
- **Zero-Denominator Safety (No Fake `0%` or `NaN%`):** When a learner or organisation has `0` applicable mandatory assignments, backend returns `currentCompliancePercentage: null` and `complianceStatus: 'no_mandatory_training'`. Frontend `formatCompliancePercentage(null)` renders `"No mandatory training"` (verified by unit tests in `frontend/tests/d4-mp7-training-matrix-compliance.test.js`).
- **Live Reconciliation Probe (`beaumont_dev`):** `GET /admin/training-assignments` (`200`), `GET /admin/reports/training-assignments` (`total: 0`), `GET /admin/reports/training-compliance` (`total: 0`), and `GET /admin/training-compliance/overview` (`200`) all returned consistent zero-assignment figures with no invented metrics.
- **Populated Multi-State DB Reconciliation (overdue, expired, completed, cancelled):** **BLOCKED** pending isolated `beaumont_test` database.

---

## 7. Certificate Expiry & Renewal Verification

- **Compliance Certificate Endpoints:** `GET /admin/training-compliance/certificate-expiry`, `GET /admin/training-compliance/reminders`, `GET /client/training/compliance/certificate-expiry`, and `GET /client/training/compliance/reminders` enforce RBAC + `denyProjectScoped` + `organisationId` validation (`422` for client spoofing; `404` for unassigned staff org).
- **Live Certificate Reports (`super_admin`):** `GET /admin/reports/training-certificates` (`200`, `total: 1`, CSV `268` bytes) and `GET /admin/reports/certificate-compliance` (`200`, `total: 1`, CSV `333` bytes) match live certificate records.
- **Certificate Expiry Labels:** Frontend `certificateExpiryLabel` / `certificateExpiryTone` map all 6 backend statuses (`valid`, `expiring_soon`, `renewal_pending`, `expired`, `revoked`, `renewed`).
- **Open Related Defects Retained:**
  - `D4-MP4-03` (P1): Legacy `GET /client/training/certificates` still returns `200` (org-wide certificates) to `client_manager` — confirmed live during D4-MP7 (`cm_legacy_certs: 200`).
  - `D4-07` (P2): `certificate.routes.js` still omits `private` from `Cache-Control: no-store` and bypasses `storage.buildContentDisposition`.

---

## 8. JSON, CSV, XLSX & PDF Report Export Verification

Verified both via **read-only live HTTP calls** (`http://127.0.0.1:4000`, Org A `4508f37a-5ee8-4617-abaa-f0bc80f05444`) and **automated formatter security tests** (`d4-mp7-training-reports-e2e.test.js` & `d4-mp7-training-report-idor.test.js`):

| Report / Matrix | Format | Live HTTP Status | Content-Type / Signature | Size / Verification |
|---|---|---|---|---|
| `training-matrix` (Org A) | `json` | `200` (`5ms`) | `application/json` | `courses: 0`, `rows: 5` |
| `training-matrix` (Org A) | `csv` | `200` | `text/csv; charset=utf-8` | `187` bytes, `nosniff`, `Cache-Control: no-store` *(missing `private` — `D4-MP7-01`)* |
| `training-matrix` (Org A) | `xlsx` | `200` | `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` | `7,055` bytes, valid `PK` ZIP header |
| `training-matrix` (Org A) | `pdf` | `200` | `application/pdf` | `1,802` bytes, valid `%PDF-` header |
| `training-certificates` | `json` / `csv` | `200` / `200` | JSON (`total: 1`) / CSV (`268` bytes) | Verified live (`sa` & `ca`) |
| `training-assignments` | `json` / `csv` | `200` / `200` | JSON (`total: 0`) / CSV (`160` bytes) | Verified live (`sa`) |
| `training-compliance` | `json` / `csv` | `200` / `200` | JSON (`total: 0`) / CSV (`132` bytes) | Verified live (`sa` & `ca`) |
| `certificate-compliance` | `json` / `csv` | `200` / `200` | JSON (`total: 1`) / CSV (`333` bytes) | Verified live (`sa`) |
| Formula Injection (CWE-1236) | `csv` / `xlsx` | Automated PASS | `sanitizeSpreadsheetValue` prefixes `=`, `+`, `-`, `@`, `\t`, `\r` with `'` | Verified across `=CMD|...`, `+1+1`, `-2+3`, `@SUM(...)`, `\t=HYPERLINK(...)` |
| DTO Hygiene | All formats | Automated PASS | Zero `password_hash`, `mfa_secret`, `token_hash`, `storage_key`, `file_key` | Static + unit verified |

---

## 9. RBAC Permission Matrix Verification (All 9 Roles)

Verified via real `createApp()` HTTP `supertest` suites (`d4-mp7-training-matrix-e2e`, `d4-mp7-training-compliance-e2e`, `d4-mp7-training-reports-e2e`, `d4-mp7-training-compliance-isolation`) + live probes on 6 seeded accounts:

| Role | Admin Matrix / Compliance | Client Matrix / Compliance | Client Training Reports | Admin Jobs List (`D4-MP7-02`) | Admin Job Run (`POST`) | Client Legacy Certs (`D4-MP4-03`) | Unassigned Learner Courses |
|---|---|---|---|---|---|---|---|
| `super_admin` | `200` (all orgs) | `403` (cross-area) | `403` (cross-area) | `200` | Allowed | `403` | N/A |
| `admin` | `200` (all orgs) | `403` | `403` | `200` | Allowed | `403` | N/A |
| `consultant` | `200` assigned / `404` unassigned | `403` | `403` | `200` *(OPEN P2)* | `403` | `403` | N/A |
| `trainer` | `200` assigned / `404` unassigned | `403` | `403` | `200` *(OPEN P2)* | `403` | `403` | N/A |
| `client_admin` | `403` (cross-area) | `200` (own org) | `200` (own org) | `403` | `403` | `200` (own org) | Org courses |
| `client_director` | `403` | `200` (own org) | `200` (own org) | `403` | `403` | `200` (own org) | Org courses |
| `client_training_coordinator` | `403` | `200` (own org) | `200` (own org) | `403` | `403` | `200` (own org) | Org courses |
| `client_manager` | `403` | `403` (`denyProjectScoped`) | `403` (`denyProjectScoped`) | `403` | `403` | **`200` (OPEN P1!)** | Project/org |
| `client_learner` | `403` | `403` | `403` | `403` | `403` | Own only | **`404` (FIXED!)** |

---

## 10. Cross-Organisation & Cross-Learner Tenant Isolation / IDOR Matrix

| Attack Vector Tested | Expected | Actual (Live & Part A) | Result |
|---|---|---|---|
| Org A `client_admin`/`director`/`coordinator` passes `?organisationId=<OrgB>` to any client matrix, compliance, assignment, or report route | `422` (rejected by Joi) | `422` across all 11 routes × 3 roles | **PASS** |
| Org A `consultant`/`trainer` queries Org B matrix (`json`/`csv`/`xlsx`/`pdf`), compliance overview/learners/courses/cert-expiry/reminders/notifications/email-deliveries, or reports | `404` (existence hidden) | `404` across all 15 routes × 2 roles (and live on Org B `d86acbd7-...`) | **PASS** |
| Org A `client_admin` or Org A `consultant` requests Org B learner detail `/learners/:orgBLearnerId` | `404` | `404` | **PASS** |
| `client_learner` lists courses or probes unassigned course detail, progress, quizzes, outcomes, or another learner's assignment | `0` courses / `404` | `count: 0`, all unassigned probes `404` (live & Part A) | **PASS (`D4-MP4-01/05` FIXED)** |
| `client_manager` probes `/client/training/compliance/*`, `/matrix`, `/assignments`, `/reports/training-*` | `403` | `403` across all 14 routes | **PASS** |
| `client_manager` probes legacy `GET /client/training/certificates` | `403` or project-scoped | **`200 OK` (org-wide certs leaked)** | **FAIL (`D4-MP4-03` OPEN)** |
| `client_learner` probes `GET /client/support/requests` | `403` or self-only | **`200 OK` (org-wide tickets)** | **FAIL (`D4-MP4-06` OPEN)** |
| Full 2-org populated MySQL isolation check | Zero cross-org leakage | Skipped (`beaumont_test` absent) | **BLOCKED** |

---

## 11. Frontend Integration, Accessibility & Responsive Verification

Audited `TrainingComplianceDashboard.jsx`, `TrainingMatrix.jsx`, `TrainingPage.jsx`, `trainingComplianceUtils.js`, and `trainingSubmissionsUtils.js`:

- **RBAC Visibility Alignment:** `TrainingPage.jsx` gates `<TrainingComplianceDashboard>` behind `canViewTrainingComplianceDashboard(user, permissions)`, explicitly returning `false` for `client_manager` (matching backend `denyProjectScoped`) and `client_learner` so unauthorized 403 fetches never fire on mount.
- **Zero Client Tenant Spoofing:** `buildComplianceOverviewQuery`, `buildComplianceLearnersQuery`, `buildComplianceCoursesQuery`, and `buildMatrixQuery` never append `organisationId` when `isStaff === false`.
- **Resilience & State Hygiene:** Both `TrainingComplianceDashboard.jsx` and `TrainingMatrix.jsx` implement `AbortController` cleanup, `PageLoading`, `ErrorPanel` with retry, `EmptyState`, and duplicate-export button locking (`disabled={Boolean(exporting)}`). Zero `dangerouslySetInnerHTML` or `innerHTML` usage.
- **Accessibility:** `TrainingMatrix.jsx` properly provides `scope="col"`, `scope="row"`, `tabIndex={0}`, and descriptive `aria-label` attributes on learner cells and scroll container. However, `TrainingComplianceDashboard.jsx` has dangling `aria-labelledby` attributes (`D4-MP7-03`).
- **Interactive Multi-Viewport Browser QA:** **BLOCKED** on this macOS host due to headless Chrome `DevToolsActivePort` `EPERM` sandbox/OS restriction; static CSS/component checks passed, and isolated Vite production build compiled cleanly (`91` modules, `792ms`).

---

## 12. Automated Test Execution Results & Isolated Build

| Suite / Check | Command Scope | Total | Passed | Failed | Skipped (BLOCKED) | Status |
|---|---|---|---|---|---|---|
| D4-MP7 Backend Integration & Isolation (4 new files) | `d4-mp7-training-matrix-e2e`, `d4-mp7-training-compliance-e2e`, `d4-mp7-training-reports-e2e`, `d4-mp7-training-compliance-isolation` | 16 | 12 | 0 | 4 *(Part B: `beaumont_test` absent)* | **PASS (Part A) / BLOCKED (Part B)** |
| D4-MP7 & D4-MP5 Backend Security (2 files) | `d4-mp7-training-report-idor` (7) + `d4-mp5-lms-idor-security` (5) | 12 | 12 | 0 | 0 | **PASS** |
| D4-MP7 Frontend Compliance & Matrix (1 new file) | `frontend/tests/d4-mp7-training-matrix-compliance.test.js` | 9 | 9 | 0 | 0 | **PASS** |
| Full Frontend Test Suite (all `frontend/tests/*.test.js`) | All D2 + D4 frontend tests | 108 | 108 | 0 | 0 | **PASS** |
| Existing Backend Unit + D4-MP4 + D4-MP5 + D4-MP6 Regression | `tests/unit/*.test.js`, `d4-mp4-*`, `d4-mp5-lms-e2e`, `d4-mp6-*` | 59 | 54 | 0 | 5 *(Part B: `beaumont_test` absent)* | **PASS (Unit/Part A) / BLOCKED (Part B)** |
| Isolated Production Build | `vite build frontend --outDir /tmp/d4-mp7-dist --emptyOutDir && rm -rf /tmp/d4-mp7-dist` | 1 | 1 | 0 | 0 | **PASS (`91` modules, `792ms`)** |

---

## 13. New Security & QA Findings Discovered in D4-MP7

| ID | Severity | Owner | File & Line | Finding & Evidence | Remediation |
|---|---|---|---|---|---|
| **`D4-MP7-01`** | **P2 (Medium)** | D1 | `backend/src/modules/consulting/reports/report.formatter.js:35-38` | `setAttachmentHeaders` sends `Cache-Control: no-store` (missing `private` directive for learner PII CSV/XLSX/PDF exports — confirmed live `sa_matrix_csv.cc: "no-store"`) and interpolates raw `attachment; filename="${filename}"` instead of RFC 5987 `storage.buildContentDisposition`. | Set `'Cache-Control': 'private, no-store'` and use `buildContentDisposition(filename)` to match secure document/media download headers. |
| **`D4-MP7-02`** | **P2 (Medium)** | D1 | `backend/src/modules/consulting/jobs/monitoring.routes.js:103-131` | `GET /admin/training-compliance/jobs` and `GET /admin/training-compliance/jobs/runs` check only `requirePermission('training.compliance.read')` with no `orgScope` or admin role restriction, allowing org-scoped `consultant` and `trainer` users to view platform-wide scheduler locks, cron intervals, and global run error metadata (unlike `POST .../run` which requires `super_admin`/`admin`). | Add `requireRole('super_admin', 'admin')` to `GET /jobs` and `GET /jobs/runs`, matching `POST /jobs/:jobName/run`. |
| **`D4-MP7-03`** | **P3 (Low)** | D2 | `frontend/src/components/TrainingComplianceDashboard.jsx:379,471,571` | Three `<section>` elements reference `aria-labelledby="mandatory-compliance-heading"`, `aria-labelledby="compliance-by-learner-heading"`, and `aria-labelledby="compliance-by-course-heading"`, but `<PanelHeading>` does not render those `id` attributes (confirmed zero definitions across `frontend/src`), leaving dangling ARIA landmarks for screen readers. | Pass a `headingId` prop to `PanelHeading` (or render matching `id` attributes on the section headings). |

---

## 14. Regression Status of Prior Findings (D4-MP4, D4-MP5, D4-MP6)

| Finding ID | Severity | Owner | Status on `30e376b` | Verification Evidence |
|---|---|---|---|---|
| **`D4-MP5-01`** | P0 | D1 | **VERIFIED FIXED** | `authorize.js:139-192` merges `UNTRACKED_LATER_PERMISSIONS` + `knownPermissions`; confirmed live (`sa_overview: 200`, `sa_assignments: 200`, `ca_matrix: 200`) and locked in automated tests. |
| **`D4-MP4-01` / `D4-02`** | P1 | D1 | **VERIFIED FIXED** | `training.access.js` (`learnerCourseFilter` + `assertLearnerCourseAccess`) gates courses, LMS lessons/quizzes, and progress; confirmed live (`cl_courses: 0`, unassigned probes `404`). |
| **`D4-MP4-05`** | P2 | D1 | **VERIFIED FIXED** | `outcome.service.js` invokes `assertLearnerCourseAccess`; confirmed live (`cl_unassigned_outcomes: 404`, `cl_my_outcomes_courseId: 404`). |
| **`D4-MP4-02`** | P2 | D3 | **VERIFIED FIXED** | `folder.repository.js` passes `visibleFolderFilter(scope, 'cf')` into child & document counts; locked in `d4-mp7-training-report-idor.test.js`. |
| **`D4-01`, `D4-06`, `D4-11`, `D4-16`** | P1–P2 | D1/D2 | **VERIFIED FIXED** | Remain passing across all frontend & backend regression suites. |
| **`D4-MP4-03`** | **P1 (HIGH)** | D1 | **STILL OPEN** | Confirmed live: `client_manager` still gets `200 OK` on `GET /api/consulting/client/training/certificates` (`training.service.js:587-611`), exposing org-wide certificates. |
| **`D4-MP4-04`** | P2 | D1 | **STILL OPEN** | `GET /client/training/sessions*` still lacks `denyProjectScoped` / project scoping for `client_manager`. |
| **`D4-MP4-06`** | P2 | D1 | **STILL OPEN** | Confirmed live: `GET /client/support/requests` returns `200 OK` to `client_learner` & `client_manager` (`cl_support: 200`). |
| **`D4-MP4-07`** | P2 | D1 | **STILL OPEN** | `GET /admin/audit-logs` still lacks `orgScope(req.scope, 'a.organisation_id')` filtering. |
| **`D4-07`** | P2 | D1 | **STILL OPEN** | `certificate.routes.js:15-17` omits `private` from `Cache-Control` and bypasses `storage.buildContentDisposition`. |
| **`D4-MP5-02` + `ct_training_submissions`** | P2 | Ops/D1 | **STILL OPEN** | `beaumont_dev` still has unfinished `20261225100000_ct_learning_outcomes` and missing `ct_training_submissions` table. |
| **`D4-MP6-01`** | P2 | D2 | **STILL OPEN** | `DeliverableFiles.jsx:211` still reads `v.scanStatus || "pending"` instead of actual backend field. |
| **`D4-MP6-02`** | P3 | D3 | **STILL OPEN** | `document.service.upload` and `folder.service.create` do not reject `archived` organisations. |

---

## 15. Developer Remediation Handoffs

- **Developer 1 (Backend — Priority P1/P2):**
  1. **(P1 — Release Blocker)** Fix `D4-MP4-03`: add `denyProjectScoped` (or restrict to caller's own certificates) on `GET /api/consulting/client/training/certificates` and `GET /api/consulting/client/training/certificates/:id*` for `client_manager`.
  2. **(P2)** Fix `D4-MP7-01` & `D4-07`: add `private` to `Cache-Control: private, no-store` and use `buildContentDisposition` in `report.formatter.js` and `certificate.routes.js`.
  3. **(P2)** Fix `D4-MP7-02`: restrict `GET /admin/training-compliance/jobs` and `/jobs/runs` to `super_admin`/`admin`.
  4. **(P2)** Resolve remaining D4-MP4 findings (`D4-MP4-04`, `D4-MP4-06`, `D4-MP4-07`).
- **Developer 2 (Frontend — Priority P2/P3):**
  1. **(P2)** Fix `D4-MP6-01` (`DeliverableFiles.jsx:211` `v.scanStatus`).
  2. **(P3)** Fix `D4-MP7-03` (wire matching heading `id`s for `aria-labelledby` in `TrainingComplianceDashboard.jsx`).
- **Developer 3 (Documents/Folders — Priority P3):**
  1. **(P3)** Fix `D4-MP6-02` (reject uploads/folder creation against `archived` organisations).
- **Ops / DBA (Release Blocker for Final DB E2E Sign-Off):**
  1. Resolve unfinished `20261225100000_ct_learning_outcomes` and apply pending `ct_training_submissions` migration cleanly on target environments.
  2. Provision an isolated `beaumont_test` MySQL schema so all 9 skipped Part B DB E2E tests (D4-MP4, D4-MP6, D4-MP7) execute end-to-end in CI.

---

## 16. Evidence-Based Production-Readiness Decision

### Verdict: **FAIL**

Although the new Training Matrix, Mandatory Compliance Dashboard, CSV/XLSX/PDF export formatters, and critical fixes `D4-MP5-01` and `D4-MP4-01`/`D4-MP4-05` all passed every executed automated and live read-only check, production readiness is **FAIL** for three objective, verified reasons:
1. **Open P1 Tenant/Scope Security Defect (`D4-MP4-03`):** Project-scoped `client_manager` still retrieves organisation-wide certificates via `GET /client/training/certificates` (`200 OK` live).
2. **Database Migration Drift (`D4-MP5-02` & Missing `ct_training_submissions`):** Unfinished migration row in `_prisma_migrations` plus unapplied `ct_training_submissions` migration on `beaumont_dev`.
3. **Unverified DB-Backed & Interactive Browser E2E Coverage (`BLOCKED`):** `4` D4-MP7 Part B MySQL tests and `5` D4-MP4/D4-MP6 Part B MySQL tests could not run without `beaumont_test`, and interactive multi-viewport Chrome QA was blocked by macOS `DevToolsActivePort` `EPERM`.

---

## 17. Exact D4-Owned Files Created & Final Git Safety Status

Only the 7 explicitly D4-owned files below were created/updated (zero modifications to D1, D2, D3, Prisma, dependencies, `.env`, or `frontend/dist`):

1. `backend/tests/integration/d4-mp7-training-matrix-e2e.test.js`
2. `backend/tests/integration/d4-mp7-training-compliance-e2e.test.js`
3. `backend/tests/integration/d4-mp7-training-reports-e2e.test.js`
4. `backend/tests/tenant-isolation/d4-mp7-training-compliance-isolation.test.js`
5. `backend/tests/security/d4-mp7-training-report-idor.test.js`
6. `frontend/tests/d4-mp7-training-matrix-compliance.test.js`
7. `docs/consulting-portal/DEVELOPER_4_MP7_TRAINING_MATRIX_COMPLIANCE_REPORT.md`
