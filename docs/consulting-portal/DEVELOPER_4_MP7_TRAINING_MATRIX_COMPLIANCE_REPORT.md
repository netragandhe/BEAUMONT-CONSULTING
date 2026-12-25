# Developer 4 — D4-MP7: Training Matrix & Compliance Report Verification

- **Date:** 2026-12-25
- **Role:** Developer 4 — QA, Integration Verification & Security Testing
- **Milestone:** D4-MP7 — Training Matrix, Training Compliance Dashboard & Compliance Report E2E Verification
- **Mode:** Comprehensive Functional QA + Security Audit + Strictly Additive Automated Tests (`FILE_OWNERSHIP.md` respected; zero D1/D2/D3 files modified)
- **Branch / HEAD:** `main` @ `0f2de23` (`feat(frontend): complete course builder, outcomes and compliance UI`)
- **Final Production-Readiness Decision:** **FAIL** (`Production Ready: NO`)

---

## 1. Executive Summary

Developer 4 audited the Beaumont Consulting & Training Portal's **Training Matrix**, **Training Compliance Dashboard**, **Assignment & Learner Progress Reconciliation**, **Certificate Expiry & Renewal Monitoring**, and **Multi-Format Compliance Reporting (`JSON`, `CSV`, `XLSX`, `PDF`)** across backend services, live local API endpoints (`http://127.0.0.1:4000/api/consulting`), and frontend components.

### Key Outcomes

- **Core Compliance Math & Streaming Export Engine Are Solid:**
  - `assignment.compliance.js` calculates mandatory-only compliance strictly from real records, deduplicates to the latest non-cancelled mandatory assignment per `(user, course)`, excludes cancelled assignments, distinguishes valid `completed` vs lapsed `expired` records, and returns `null` (never fabricated `0%` or `100%`) when `mandatoryApplicable === 0`.
  - `report.formatter.js` streams valid `JSON`, `CSV`, `XLSX` (ZIP `PK..`, magic bytes `504b0304`), and `PDF` (`%PDF`, magic bytes `25504446`) directly in memory with zero disk writes, neutralizes spreadsheet formula injection (CWE-1236: `=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`), sets `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`, and emits `X-Export-Truncated` / `X-Export-Limit`.
  - Live `client_admin` (Organisation A) report exports for `training-certificates` and `certificate-compliance` returned `0` rows while `super_admin` returned `1` row (belonging to Organisation B), confirming live tenant isolation in report queries.
  - `monitoring.routes.js` masks email addresses (`maskEmail: true`) and omits mail server configuration (`includeMailStatus: false`) for client compliance summary endpoints.
- **Critical P0 Blocker Remains Active (`D4-MP5-01`):**
  - Live read-only probes against `http://127.0.0.1:4000/api/consulting` confirmed that **all 7 `/admin/training-compliance/*` endpoints** (`/summary`, `/certificates`, `/overview`, `/learners`, `/courses`, `/jobs`, `/notifications-summary`) return **`403 FORBIDDEN`** even for **`super_admin`** because a stale `ct_settings` row (`rbac.role_permissions`) overrides default role permissions and strips `training.compliance.read`.
- **4 New D4-MP7 Defects Identified (`D4-MP7-01` through `D4-MP7-04`, all P2 / MEDIUM):**
  1. `D4-MP7-01` (D1): `GET /admin/training-compliance/jobs` and `/jobs/runs` (`monitoring.routes.js:116-143`) check only `training.compliance.read` (held by org-scoped `consultant` and `trainer`) without checking `req.scope.all`, exposing global scheduler lock state, cross-tenant job run summaries, and error logs to org-scoped staff.
  2. `D4-MP7-02` (D1 — Live Reproduced): `report.formatter.js:32-43` sets `Cache-Control: no-store` without `private` on all `CSV`, `XLSX`, and `PDF` exports.
  3. `D4-MP7-03` (D2): `TrainingComplianceDashboard.jsx:379, 463, 560` references dangling `aria-labelledby` IDs (`mandatory-compliance-heading`, `compliance-by-learner-heading`, `compliance-by-course-heading`) absent from the DOM, and line `523` uses undefined CSS token `var(--danger, #c62828)` with a hardcoded non-brand HEX fallback.
  4. `D4-MP7-04` (D2): `frontend/src/constants.js:108-116` (`REPORT_DEFINITIONS`) exposes only 7 of the backend's 12 report types, omitting downloadable UI access to 5 implemented compliance/assessment reports (`training-assessments`, `certificate-compliance`, `training-assignments`, `training-compliance`, `organisation-compliance`).
- **Verification Environment Blockers:**
  - `beaumont_test` MySQL database does not exist on `127.0.0.1:3307`, blocking all Part B DB-backed integration tests (`4` D4-MP7 Part B tests + `37` existing backend DB suites).
  - macOS sandbox blocks Chrome headless `DevToolsActivePort` (`EPERM`), keeping interactive browser-rendered E2E verification `BLOCKED`.
- **Automated Verification Summary:**
  - **New D4-MP7 Automated Suites:** `18 PASS`, `0 FAIL`, `4 SKIPPED/BLOCKED` (`beaumont_test` missing) across 6 new D4-owned test files (`5` backend + `1` frontend).
  - **Existing Backend Unit Tests (`backend/tests/unit/*.test.js`):** `43 / 43 PASS` (`42` sandboxed + `4/4` `antivirus-scanner.test.js` unsandboxed for loopback mock ClamAV TCP socket).
  - **Full Frontend Test Suite (`frontend/tests/*.test.js`):** `101 / 101 PASS`, `0 FAIL`, `0 SKIPPED` (`1179.9 ms`).
  - **Isolated Frontend Production Build (`vite build --outDir /tmp/d4-mp7-dist`):** `PASS` (`884 ms`, `87 modules transformed`, zero tracked build artifacts modified).

---

## 2. Initial Git and Workspace Audit

Inspected at start of D4-MP7:

- **Branch:** `main`
- **HEAD:** `0f2de23` (`feat(frontend): complete course builder, outcomes and compliance UI`)
- **Tracked Modifications (`git diff --stat`):** None (clean tracked working tree).
- **Pre-Existing Untracked Files Preserved Untouched:**
  - `.DS_Store`, `backend/.DS_Store`, `frontend/.DS_Store`, `frontend/dist.zip`
  - `backend/tests/tenant-isolation/d4-mp6-document-deliverable-regression.test.js`
  - `frontend/tests/d4-mp6-document-deliverable-regression.test.js`
  - `docs/consulting-portal/DEVELOPER_4_MP6_DOCUMENT_DELIVERABLE_REGRESSION_REPORT.md`
- **Ownership Verification (`docs/consulting-portal/FILE_OWNERSHIP.md`):**
  - Strictly additive D4-owned test files and D4 audit report only.
  - Zero D1, D2, D3, Prisma, migration, seed, dependency, or `.env` files modified.

---

## 3. Environment and Database Safety Confirmation

| Check | Observed State | Safety Status |
|---|---|---|
| Live Backend Server | Running on `http://127.0.0.1:4000/api/consulting` | Read-only GET/login/logout probes only |
| Local Database (`beaumont_dev`) | MariaDB `10.4.28` on `127.0.0.1:3307`, `55` `ct_*` tables | **Zero mutations**, zero migrations, zero seeds executed |
| Isolated Test Database (`beaumont_test`) | **Does not exist** (`Database beaumont_test does not exist`) | Part B DB-backed suites skipped cleanly without touching `beaumont_dev` |
| Live Probe Sessions | 6 existing dev accounts (`super_admin`, `consultant`, `trainer`, `client_admin`, `client_manager`, `client_learner`) | All 6 logged out (`204 No Content`); zero lockouts triggered |
| Production Build Output | Built to `/tmp/d4-mp7-dist` and immediately removed | Tracked `frontend/dist/index.html` untouched |

---

## 4. Training Matrix Functionality Results

Audited `backend/src/modules/consulting/training-assignments/assignment.compliance.js` (lines 1–520), `assignment.routes.js`, `assignment.validation.js`, and live responses.

| Capability | Verification Method | Result | Notes / Evidence |
|---|---|---|---|
| Mandatory vs optional classification | Unit + Code Audit (`assignment.compliance.js:46-115`) | **PASS** | Mandatory assignments isolated for compliance rate; optional assignments tracked separately without skewing mandatory percentages |
| Assignment deduplication per `(user, course)` | Code Audit (`assignment.compliance.js:116-168`) | **PASS** | Keeps latest non-cancelled assignment per `(userId, courseId)` so re-assignments do not double-count |
| Cancelled assignment exclusion | Code Audit + Unit (`d4-mp7-training-matrix-e2e.test.js` A1) | **PASS** | Cancelled records excluded from `applicable`, `completed`, `outstanding`, and `overdue` totals |
| Zero-denominator protection | Unit (`totalsFromAggregate`) | **PASS** | Returns `compliancePercentage: null` and `currentCompliancePercentage: null` when `applicable === 0` (never fabricates `0%` or `100%`) |
| Valid vs lapsed completion distinction | Unit (`totalsFromAggregate`) | **PASS** | Tracks `completed` (ever completed / currently valid) separately from `expired` (lapsed certificate requiring renewal) via `currentCompliancePercentage` |
| Filter validation (status, dates, IDs) | HTTP Integration (`d4-mp7-training-matrix-e2e.test.js` A2) | **PASS** | Rejects invalid enum values, malformed UUIDs, reversed date ranges, and client `organisationId` spoofing (`422`) |
| Learner self-service matrix isolation | Live + HTTP (`GET /client/training/my-dashboard`) | **PASS** | Live `client_learner` received `200 OK`; denied admin/org-wide endpoints (`403`) |
| Live Admin Matrix endpoints (`/admin/training-compliance/{overview,learners,courses}`) | Live Local API (`super_admin`) | **FAIL (P0)** | All 3 returned `403 FORBIDDEN` (`1–2 ms`) due to stale `ct_settings` `rbac.role_permissions` (`D4-MP5-01`) |
| Full MySQL DB reconciliation | Part B (`d4-mp7-training-matrix-e2e.test.js` B1) | **BLOCKED** | `beaumont_test` does not exist |

---

## 5. Compliance Dashboard Results

Audited `backend/src/modules/consulting/jobs/monitoring.routes.js` (lines 1–207) and `assignment.compliance.js`.

| Endpoint / Feature | Verification Method | Result | Notes / Evidence |
|---|---|---|---|
| `GET /admin/training-compliance/summary` | Live Local API (`super_admin`) | **FAIL (P0)** | `403 FORBIDDEN` (`2 ms`) — `D4-MP5-01` stale `ct_settings` override |
| `GET /admin/training-compliance/certificates` | Live Local API (`super_admin`) | **FAIL (P0)** | `403 FORBIDDEN` (`1 ms`) — `D4-MP5-01` stale `ct_settings` override |
| `GET /admin/training-compliance/jobs` & `/jobs/runs` | Code Audit + Security Test (`d4-mp7-training-report-idor.test.js` S4) | **FAIL (P2)** | `monitoring.routes.js:116-143` omits `req.scope.all` check, exposing global job state & cross-org error logs to org-scoped `consultant`/`trainer` (`D4-MP7-01`) |
| `POST /admin/training-compliance/jobs/:jobName/run` | HTTP Integration (`d4-mp7-training-compliance-e2e.test.js` A1) | **PASS** | Strictly gated on `settings.write`; `consultant`, `trainer`, and all client roles receive `403`; unknown `jobName` rejected (`422`) |
| `GET /admin/training-compliance/notifications-summary` | Live Local API (`super_admin`) | **FAIL (P0)** | `403 FORBIDDEN` (`1 ms`) — `D4-MP5-01` |
| `GET /client/training/compliance/notifications-summary` | Live + Code Audit (`monitoring.routes.js:186-205`) | **PASS** | Masks email addresses (`maskEmail: true`), omits mail server config (`includeMailStatus: false`), denies `client_manager` (`403`) and `client_learner` (`403`) |
| Reversed date range & unknown filter rejection | HTTP Integration (`d4-mp7-training-compliance-e2e.test.js` A2) | **PASS** | Returns `422` cleanly |
| Full MySQL DB reconciliation | Part B (`d4-mp7-training-compliance-e2e.test.js` B1) | **BLOCKED** | `beaumont_test` does not exist |

---

## 6. Assignment and Learner Progress Reconciliation

- **Assignment States & Lifecycle:** `assignment.compliance.js` reconciles assignment records (`assigned`, `in_progress`, `completed`, `overdue`, `cancelled`) against latest active certificate records per `(userId, courseId)`.
- **Live Assignment & Compliance Report Counts (`beaumont_dev`, 2026-12-25):**
  - `GET /admin/reports/training-assignments` (`super_admin`): `200 OK`, `total: 0` (no training assignments seeded yet in `beaumont_dev`).
  - `GET /admin/reports/training-compliance` (`super_admin`): `200 OK`, `total: 0`.
  - `GET /admin/reports/training-attendance` (`super_admin`): `200 OK`, `total: 2`.
  - `GET /admin/reports/training-assessments` (`super_admin`): `200 OK`, `total: 0`.
  - `GET /client/reports/training-assignments` (`client_admin`, Org A): `200 OK`, `total: 0`.
  - `GET /client/reports/training-compliance` (`client_admin`, Org A): `200 OK`, `total: 0`.
- **Reconciliation Limitation:** Because `beaumont_dev` has `0` seeded `ct_training_assignments` rows and `beaumont_test` does not exist, full multi-learner stateful DB reconciliation (assign -> partial progress -> quiz pass -> certificate issuance -> expiry -> overdue escalation) remains **BLOCKED** pending isolated `beaumont_test` provisioning.

---

## 7. Certificate Expiry and Renewal Verification

- **6-State Expiry Vocabulary Verified (`assignment.compliance.js` + `trainingComplianceUtils.js`):**
  - `active`, `expiring_soon`, `expired`, `renewal_pending`, `revoked`, `superseded` — matched consistently between backend computation and frontend `certificateExpiryLabel` / `certificateExpiryTone`.
- **Live Certificate Compliance Isolation (`beaumont_dev`):**
  - `GET /admin/reports/certificate-compliance` (`super_admin`): `200 OK`, `total: 1` (Org B certificate).
  - `GET /client/reports/certificate-compliance` (`client_admin`, Org A): `200 OK`, `total: 0` (Org B certificate strictly excluded).
- **Previously Identified Expiry/Certificate Issues Still Open:**
  - `D4-MP4-03` (P1): `client_manager` still holds `client.training.read` and can query org-wide `/client/training/certificates`, bypassing project-scoped compliance restrictions.
  - `D4-07` / `C4-05` (P2): `certificate.routes.js` still omits `private` on `Cache-Control: no-store`.

---

## 8. JSON / CSV / XLSX / PDF Report Verification

### Live Read-Only Export Matrix (`http://127.0.0.1:4000/api/consulting`)

| Endpoint | Role | Format | HTTP | Size | Leading Magic Bytes (Hex) | Latency | Security Headers Observed |
|---|---|---|---:|---:|---|---:|---|
| `/admin/reports/training-certificates` | `super_admin` | `json` | `200` | `624 B` | `7b226461` (`{"da`) | `8 ms` | `X-Content-Type-Options: nosniff` |
| `/admin/reports/training-certificates` | `super_admin` | `csv` | `200` | `268 B` | `4f726761` (`Orga`) | `5 ms` | `Cache-Control: no-store` (**missing `private` — `D4-MP7-02`**), `nosniff` |
| `/admin/reports/training-certificates` | `super_admin` | `xlsx` | `200` | `7194 B` | `504b0304` (`PK..`) | `18 ms` | `Cache-Control: no-store` (**missing `private` — `D4-MP7-02`**), `nosniff` |
| `/admin/reports/training-certificates` | `super_admin` | `pdf` | `200` | `1923 B` | `25504446` (`%PDF`) | `11 ms` | `Cache-Control: no-store` (**missing `private` — `D4-MP7-02`**), `nosniff` |
| `/client/reports/training-certificates` | `client_admin` | `json` | `200` | `303 B` | `7b226461` (`{"da`) | `6 ms` | `X-Content-Type-Options: nosniff` |
| `/client/reports/training-certificates` | `client_admin` | `csv` | `200` | `96 B` | `4f726761` (`Orga`) | `5 ms` | `Cache-Control: no-store` (**missing `private` — `D4-MP7-02`**), `nosniff` |
| `/client/reports/training-certificates` | `client_admin` | `xlsx` | `200` | `7023 B` | `504b0304` (`PK..`) | `15 ms` | `Cache-Control: no-store` (**missing `private` — `D4-MP7-02`**), `nosniff` |
| `/client/reports/training-certificates` | `client_admin` | `pdf` | `200` | `1813 B` | `25504446` (`%PDF`) | `10 ms` | `Cache-Control: no-store` (**missing `private` — `D4-MP7-02`**), `nosniff` |

### Formatter Security & Reliability Verification (`d4-mp7-training-reports-e2e.test.js` A1)

- **CWE-1236 Formula Injection Protection:** Verified payloads starting with `=CMD(...)`, `+1+1`, `-2+3`, `@SUM(A1:A2)`, `\t=1`, `\r=1` are neutralized with a leading `'` in both `CSV` and `XLSX` outputs.
- **Streaming & Zero Disk Persistence:** `report.formatter.js` streams directly to HTTP response buffers without writing temporary files to disk.
- **Empty Dataset Handling:** Verified `CSV`, `XLSX`, and `PDF` formatters return valid, well-formed empty reports without throwing exceptions.
- **Truncation Signaling:** Emits `X-Export-Truncated` and `X-Export-Limit` headers when export caps apply.

---

## 9. RBAC Verification

### Live & Automated RBAC Matrix

| Role | `/admin/training-compliance/*` | `/admin/reports/training-compliance` | `/admin/reports/client-activity` | `/client/reports/training-compliance` | `/client/training/compliance/notifications-summary` | `/client/training/my-dashboard` | `POST .../jobs/:name/run` |
|---|---|---|---|---|---|---|---|
| `super_admin` | **403 FAIL (`D4-MP5-01`)** | `200 PASS` | `200 PASS` | `403 PASS` (staff-only) | `403 PASS` | `403 PASS` | `settings.write` allowed |
| `consultant` | Scope-limited (`D4-MP7-01` jobs leak!) | `200 PASS` (live) | `403 PASS` | `403 PASS` | `403 PASS` | `403 PASS` | `403 PASS` |
| `trainer` | Scope-limited (`D4-MP7-01` jobs leak!) | `200 PASS` (live) | `403 PASS` | `403 PASS` | `403 PASS` | `403 PASS` | `403 PASS` |
| `client_admin` | `403 PASS` | `403 PASS` | `403 PASS` (`clientPermission: null`) | `200 PASS` (live, Org A only) | `200 PASS` (masked) | `403 PASS` | `403 PASS` |
| `client_training_coordinator` | `403 PASS` | `403 PASS` | `403 PASS` | Permitted (training reports only; consulting reports `403`) | Permitted (masked) | `403 PASS` | `403 PASS` |
| `client_manager` | `403 PASS` | `403 PASS` | `403 PASS` | `403 PASS` (live) | `403 PASS` (live) | `403 PASS` | `403 PASS` |
| `client_learner` | `403 PASS` | `403 PASS` | `403 PASS` | `403 PASS` (live) | `403 PASS` | `200 PASS` (live) | `403 PASS` |

Additional RBAC checks confirmed:
- `organisation-compliance` report repository (`report.repository.js`) nulls training compliance columns when queried by `client_manager` without `client.reports.training.read`.
- `client_admin` attempting `?organisationId=<orgB>` on `/client/reports/training-certificates` returned **`422`** live (strict schema rejection of client `organisationId` parameter).

---

## 10. Cross-Organisation and Cross-Learner IDOR Matrix

Verified via `backend/tests/tenant-isolation/d4-mp7-training-compliance-isolation.test.js`, `backend/tests/security/d4-mp7-training-report-idor.test.js`, and live probes:

| Attack Vector | Actor | Target | Expected | Observed | Result |
|---|---|---|---|---|---|
| Spoof `?organisationId=<OrgB>` on `/client/reports/training-*` | `client_admin` (Org A) | Org B reports | `422` / ignored | `422` (live + unit) | **PASS** |
| Spoof `?organisationId=<OrgB>` on `/client/training/compliance/*` | `client_admin` (Org A) | Org B compliance | `422` | `422` (integration) | **PASS** |
| Query `/client/reports/certificate-compliance` when only Org B has certs | `client_admin` (Org A) | Org B certificate | `0` rows | `200`, `total: 0` (live) | **PASS** |
| Access `/client/reports/client-activity` | `client_admin` | Staff activity report | `403` | `403` (unit + integration) | **PASS** |
| Access `/client/reports/training-*` as project-scoped manager | `client_manager` | Org-wide training data | `403` | `403` (live + integration) | **PASS** |
| Access `/client/training/compliance/learners/:otherUserId` | `client_learner` | Peer learner record | `403` | `403` (integration) | **PASS** |
| Access `/admin/training-compliance/jobs` & `/jobs/runs` | Org-scoped `consultant` / `trainer` | Global cross-org job runs & errors | `403` / org-scoped | **Permitted without `req.scope.all` check (`monitoring.routes.js:116-143`)** | **FAIL (`D4-MP7-01`)** |
| Access `/client/training/certificates` as `client_manager` | `client_manager` | Org-wide certificates | `403` / project-scoped | **Permitted (`D4-MP4-03` still open)** | **FAIL (Prior P1)** |
| DB-backed multi-org cross-tenant IDOR matrix | Org A vs Org B seeded rows | `beaumont_test` | Zero cross-org leakage | Skipped (`beaumont_test` missing) | **BLOCKED** |

---

## 11. Frontend Integration Results

Audited `frontend/src/components/TrainingComplianceDashboard.jsx` (630 lines), `frontend/src/trainingComplianceUtils.js` (104 lines), `frontend/src/constants.js`, and `frontend/src/routes.js`.

| Area | Verification Result | Details |
|---|---|---|
| Role-based dashboard visibility (`canViewTrainingComplianceDashboard`) | **PASS** | Strictly hides compliance dashboard from `client_manager` and `client_learner` |
| Client query hygiene (`trainingComplianceUtils.js`) | **PASS** | Client query builders never emit `organisationId`; pagination safely clamps `page >= 1` and `pageSize <= 100` |
| Metric honesty on empty / null mandatory training | **PASS** | `formatCompliancePercentage(null)` renders `"No mandatory training"` (never fabricated `0%` or `100%`) |
| Explicit API failure handling | **PASS** | Renders `ErrorPanel` for `overviewState`, `learnersState`, and `coursesState` errors; does not show stale/misleading percentages on failure |
| XSS / storage key safety | **PASS** | Zero `dangerouslySetInnerHTML`, zero `storageKey` / `storage_key` references |
| Screen-reader ARIA headings (`TrainingComplianceDashboard.jsx`) | **FAIL (`D4-MP7-03`, P2)** | Lines `379`, `463`, `560` reference dangling `aria-labelledby` IDs (`mandatory-compliance-heading`, `compliance-by-learner-heading`, `compliance-by-course-heading`) that do not exist in the DOM |
| Brand design token compliance (`TrainingComplianceDashboard.jsx`) | **FAIL (`D4-MP7-03`, P2)** | Line `523` uses undefined CSS custom property `var(--danger, #c62828)` with hardcoded non-brand HEX |
| Reports selector parity with backend (`constants.js:108-116`) | **FAIL (`D4-MP7-04`, P2)** | `REPORT_DEFINITIONS` omits 5 implemented backend reports (`training-assessments`, `certificate-compliance`, `training-assignments`, `training-compliance`, `organisation-compliance`) |
| Interactive browser E2E (320px–1920px) | **BLOCKED** | macOS sandbox blocks Chrome `DevToolsActivePort` (`EPERM`) |

---

## 12. Automated Test Execution Results

| Suite | Working Directory | Command | Pass | Fail | Skipped / Blocked | Duration |
|---|---|---|---:|---:|---:|---:|
| D4-MP7 Backend Tenant Isolation + Security IDOR | `backend/` | `node --test tests/tenant-isolation/d4-mp7-training-compliance-isolation.test.js tests/security/d4-mp7-training-report-idor.test.js` | `7` | `0` | `1` (`beaumont_test` missing) | `840.5 ms` |
| D4-MP7 Backend HTTP E2E (Matrix, Compliance, Reports) | `backend/` (unsandboxed for `supertest` loopback) | `node --test --test-concurrency=1 tests/integration/d4-mp7-training-matrix-e2e.test.js tests/integration/d4-mp7-training-compliance-e2e.test.js tests/integration/d4-mp7-training-reports-e2e.test.js` | `6` | `0` | `3` (`beaumont_test` missing) | `1855.4 ms` |
| D4-MP7 Frontend Matrix & Compliance Suite | `frontend/` | `node --test tests/d4-mp7-training-matrix-compliance.test.js` | `5` | `0` | `0` | `43.4 ms` |
| Existing Backend Unit Tests (non-loopback) | `backend/` | `node --test tests/unit/*.test.js` (42/43 sandboxed + 4/4 `antivirus-scanner.test.js` unsandboxed) | `43` | `0` | `0` | `665.9 ms` + `571.9 ms` |
| Full Frontend Test Suite (all tests incl. D4-MP2..MP7) | repo root | `node --test frontend/tests/*.test.js` | `101` | `0` | `0` | `1179.9 ms` |
| Isolated Frontend Production Build | repo root | `npx --prefix frontend vite build frontend --outDir /tmp/d4-mp7-dist --emptyOutDir && rm -rf /tmp/d4-mp7-dist` | `PASS` | `0` | `0` | `884 ms` |
| Existing DB-Backed Backend Integration Suites (37 files) | `backend/` | Not run — `beaumont_test` DB does not exist | `0` | `0` | `37 files` (**BLOCKED**) | — |

---

## 13. New Vulnerabilities & Defects Discovered

### Finding `D4-MP7-01`
1. **Finding ID:** `D4-MP7-01`
2. **Severity:** **P2 — Medium** (Cross-Tenant Operational Data Exposure)
3. **Responsible Developer:** Developer 1 (Backend)
4. **Affected Endpoint/Component:** `GET /api/consulting/admin/training-compliance/jobs` and `GET /api/consulting/admin/training-compliance/jobs/runs`
5. **File and Line References:** `backend/src/modules/consulting/jobs/monitoring.routes.js:116-143`
6. **Preconditions:** Authenticated org-scoped staff user (`consultant` or `trainer`, where `req.scope.all === false`) holding `training.compliance.read`.
7. **Reproduction Steps:** Authenticate as `consultant` or `trainer` (once `D4-MP5-01` is resolved) and send `GET /api/consulting/admin/training-compliance/jobs` or `GET /api/consulting/admin/training-compliance/jobs/runs`.
8. **Expected Behaviour:** Global scheduler lock status, cross-organisation run summaries, and error logs must be restricted to full-scope administrators (`req.scope.all === true` or `settings.read` / `audit.read`), denying org-scoped staff (`403 FORBIDDEN`).
9. **Actual Behaviour:** Both routes only enforce `requirePermission("training.compliance.read")` without checking `req.scope.all`, returning global job runs across all organisations (including error messages and counts).
10. **Business/Security Impact:** Leaks operational metadata, job execution summaries, and potential error traces belonging to unassigned client organisations to org-scoped consultants/trainers.
11. **Recommended Remediation:** Guard `/admin/training-compliance/jobs` and `/admin/training-compliance/jobs/runs` with a full-scope check (`if (!req.scope?.all) return next(forbidden(...))`) or require `settings.read` / `audit.read`.
12. **Test Coverage:** Documented and asserted in `backend/tests/security/d4-mp7-training-report-idor.test.js` (S4).
13. **Status:** **OPEN**

### Finding `D4-MP7-02`
1. **Finding ID:** `D4-MP7-02`
2. **Severity:** **P2 — Medium** (Sensitive Report Cache-Control Hardening)
3. **Responsible Developer:** Developer 1 (Backend)
4. **Affected Endpoint/Component:** All `CSV`, `XLSX`, and `PDF` report exports under `/api/consulting/admin/reports/*` and `/api/consulting/client/reports/*`
5. **File and Line References:** `backend/src/modules/consulting/reports/report.formatter.js:32-43`
6. **Preconditions:** Authenticated user permitted to export any report in `csv`, `xlsx`, or `pdf` format.
7. **Reproduction Steps:** Request `GET /api/consulting/admin/reports/training-certificates?format=csv` (or `xlsx`/`pdf`) and inspect the HTTP `Cache-Control` response header.
8. **Expected Behaviour:** Sensitive personal/compliance exports should set `Cache-Control: private, no-store` (matching document download hardening and preventing intermediate proxy caching).
9. **Actual Behaviour:** Live response returns `Cache-Control: no-store` (omitting `private`).
10. **Business/Security Impact:** Inconsistent defense-in-depth caching directives on PII-bearing compliance exports across shared proxies/CDNs (same pattern as `D4-07` on `certificate.routes.js`).
11. **Recommended Remediation:** Update `report.formatter.js:32-43` to set `res.setHeader("Cache-Control", "private, no-store")`.
12. **Test Coverage:** Live-reproduced across all 6 `CSV`/`XLSX`/`PDF` responses (`super_admin` & `client_admin`) and checked in `backend/tests/security/d4-mp7-training-report-idor.test.js`.
13. **Status:** **OPEN**

### Finding `D4-MP7-03`
1. **Finding ID:** `D4-MP7-03`
2. **Severity:** **P2 — Medium** (Accessibility & Design Token Regression)
3. **Responsible Developer:** Developer 2 (Frontend)
4. **Affected Endpoint/Component:** `TrainingComplianceDashboard.jsx`
5. **File and Line References:** `frontend/src/components/TrainingComplianceDashboard.jsx:379, 463, 523, 560`
6. **Preconditions:** Render `TrainingComplianceDashboard` as an authorized staff or client compliance viewer.
7. **Reproduction Steps:** Inspect `<section aria-labelledby="mandatory-compliance-heading">` (line 379), `aria-labelledby="compliance-by-learner-heading"` (line 463), `aria-labelledby="compliance-by-course-heading"` (line 560), and inline style `var(--danger, #c62828)` (line 523).
8. **Expected Behaviour:** Every `aria-labelledby` attribute must reference a matching `id` present in the rendered DOM (WCAG 2.1 AA), and danger text colors must use approved Beaumont design tokens from `tokens.css` without undefined CSS variables or non-brand fallback HEX values.
9. **Actual Behaviour:** `PanelHeading` does not receive or render those `id` attributes, leaving 3 dangling ARIA references; line 523 references undefined `--danger` CSS variable and falls back to non-brand `#c62828`.
10. **Business/Security Impact:** Screen readers lose landmark section labels on the compliance dashboard, and overdue highlights diverge from the approved Beaumont color palette.
11. **Recommended Remediation:** Pass `id` to `PanelHeading` (or attach the `id` to its heading element) for all three sections, and replace `var(--danger, #c62828)` with the approved error/coral token from `tokens.css`.
12. **Test Coverage:** Verified via static source audit (`TrainingComplianceDashboard.jsx:379-560`).
13. **Status:** **OPEN**

### Finding `D4-MP7-04`
1. **Finding ID:** `D4-MP7-04`
2. **Severity:** **P2 — Medium** (Incomplete Frontend-Backend Compliance Report Integration)
3. **Responsible Developer:** Developer 2 (Frontend)
4. **Affected Endpoint/Component:** Reports Page selector (`REPORT_DEFINITIONS`)
5. **File and Line References:** `frontend/src/constants.js:108-116` (compared against `backend/src/modules/consulting/reports/report.service.js`)
6. **Preconditions:** Log in as `super_admin`, `admin`, `trainer`, `client_admin`, or `client_training_coordinator` and open `/reports`.
7. **Reproduction Steps:** Compare `REPORT_DEFINITIONS` in `frontend/src/constants.js:108-116` with backend `REPORT_TYPES` in `report.service.js`.
8. **Expected Behaviour:** Authorized staff and client administrators/training coordinators should be able to view and export all implemented training compliance reports (`training-compliance`, `training-assignments`, `certificate-compliance`, `training-assessments`, `organisation-compliance`) in JSON/CSV/XLSX/PDF from the UI.
9. **Actual Behaviour:** `REPORT_DEFINITIONS` contains only 7 legacy report types (`project-progress`, `consultancy-completion`, `deliverables`, `outstanding-actions`, `training-attendance`, `training-certificates`, `client-activity`). None of the 5 newer compliance/assessment reports are reachable from the frontend UI despite returning `200 OK` live on the backend.
10. **Business/Security Impact:** Managers and administrators cannot export the mandatory Training Matrix (`training-compliance`), Training Assignments (`training-assignments`), Certificate Compliance (`certificate-compliance`), or Assessment (`training-assessments`) CSV/XLSX/PDF reports through the portal UI.
11. **Recommended Remediation:** Register `training-compliance`, `training-assignments`, `certificate-compliance`, `training-assessments`, and `organisation-compliance` in `REPORT_DEFINITIONS` with matching `staffPerm`/`clientPerm` gates (and/or add direct export actions inside `TrainingComplianceDashboard.jsx`).
12. **Test Coverage:** Verified via `grep` across `frontend/src/`, live `200 OK` backend verification of all 5 endpoints, and `frontend/tests/d4-mp7-training-matrix-compliance.test.js` (test 4).
13. **Status:** **OPEN**

---

## 14. Previous D4-MP4, D4-MP5 and D4-MP6 Findings Status (at `0f2de23`)

| Finding ID | Severity | Owner | Summary | Current Status |
|---|---|---|---|---|
| `D4-MP5-01` | **P0** | D1 / Ops | Stale `ct_settings` `rbac.role_permissions` denies all `/admin/training-compliance/*` even for `super_admin` (`403`) | **OPEN** (live reproduced in D4-MP7 across all 7 endpoints) |
| `D4-MP4-01` / `D4-02` | **P1** | D1 | Learner can access unassigned courses directly | **OPEN** |
| `D4-MP4-03` | **P1** | D1 | `client_manager` org-wide certificate bypass via `/client/training/certificates` | **OPEN** |
| `D4-04`, `D4-05` | **P1** | D1 | Prior P1 auth/scoping gaps documented in D4-MP1–MP4 | **OPEN** |
| `D4-07` / `C4-05` | **P2** | D1 | `certificate.routes.js` omits `private` on `Cache-Control: no-store` | **OPEN** |
| `D4-MP4-04..07` | **P2** | D1 / D3 | Prior P2 tenant/project isolation findings | **OPEN** |
| `D4-MP5-02` | **P2** | D1 | Prior P2 LMS E2E finding | **OPEN** |
| `D4-MP6-01` | **P2** | D1 / D3 | Prior P2 document/deliverable regression finding | **OPEN** |
| `D4-08`, `D4-12` | **P2** | D1 / D2 | Prior P2 findings | **OPEN** |
| `D4-MP6-02`, `D4-09`, `D4-10`, `D4-13..15` | **P3** | D1 / D2 | Prior P3 findings | **OPEN** |
| `D4-01`, `D4-06`/`C4-04`, `D4-11`, `D4-MP4-02`, `D4-16` | Resolved | D1 / D2 | Verified fixed in prior milestones and still passing at `0f2de23` | **FIXED** |

---

## 15. Developer Remediation Handoffs

### Developer 1 (Backend)
1. **P0 (`D4-MP5-01`):** Reconcile/refresh `ct_settings` `rbac.role_permissions` merge logic so newly added default permissions (`training.compliance.read`, `training.assignment.*`, etc.) are never stripped from `super_admin` or default roles when a persisted override row exists.
2. **P1 (`D4-MP4-01`, `D4-MP4-03`):** Enforce assignment/enrolment scoping on learner course/lesson endpoints and prevent project-scoped `client_manager` from enumerating org-wide certificates.
3. **P2 (`D4-MP7-01`):** Restrict `GET /admin/training-compliance/jobs` and `/jobs/runs` (`monitoring.routes.js:116-143`) to full-scope staff (`req.scope.all === true`) or `settings.read`/`audit.read`.
4. **P2 (`D4-MP7-02`, `D4-07`):** Set `Cache-Control: private, no-store` in `report.formatter.js:32-43` and `certificate.routes.js`.

### Developer 2 (Frontend)
1. **P2 (`D4-MP7-04`):** Add `training-compliance`, `training-assignments`, `certificate-compliance`, `training-assessments`, and `organisation-compliance` to `REPORT_DEFINITIONS` (`frontend/src/constants.js:108-116`) with exact RBAC permissions (and optional direct export actions in `TrainingComplianceDashboard.jsx`).
2. **P2 (`D4-MP7-03`):** Fix the 3 dangling `aria-labelledby` IDs (`379`, `463`, `560`) and replace undefined `var(--danger, #c62828)` (`523`) with an approved `tokens.css` semantic variable in `TrainingComplianceDashboard.jsx`.

### DevOps / QA Infrastructure
1. Provision isolated `beaumont_test` MySQL schema on `127.0.0.1:3307` and apply Prisma migrations so all 4 D4-MP7 Part B suites and 37 existing DB-backed backend suites can execute end-to-end.
2. Run interactive Chromium/Playwright browser QA across 320px–1920px viewports in an environment where Chrome `DevToolsActivePort` is permitted.

---

## 16. Production-Readiness Decision

### Decision: **FAIL** (`Production Ready: NO`)

**Justification (Evidence-Based):**
1. **Unresolved P0 Blocker (`D4-MP5-01`):** All 7 live `/admin/training-compliance/*` endpoints return `403 FORBIDDEN` even for `super_admin`, rendering the Admin Training Matrix & Compliance Dashboard completely inoperable in the running environment.
2. **Unresolved P1 Security Defects (`D4-MP4-01`, `D4-MP4-03`):** Learner unassigned-course access and `client_manager` org-wide certificate enumeration remain open.
3. **4 New P2 Defects (`D4-MP7-01`..`04`):** Org-scoped staff access to global job monitoring logs, missing `private` Cache-Control on report exports, missing UI wiring for 5 new compliance/assessment reports, and dangling ARIA/token issues in `TrainingComplianceDashboard.jsx`.
4. **Critical Verification Blockers:** `beaumont_test` database does not exist (blocking DB-backed reconciliation across 4 D4-MP7 Part B tests and 37 existing backend suites), and Chrome browser E2E verification is blocked by sandbox `DevToolsActivePort` `EPERM`.

---

## 17. Exact Files Created and Final Git Status

### Strictly Additive D4-Owned Files Created in D4-MP7
1. `backend/tests/integration/d4-mp7-training-matrix-e2e.test.js`
2. `backend/tests/integration/d4-mp7-training-compliance-e2e.test.js`
3. `backend/tests/integration/d4-mp7-training-reports-e2e.test.js`
4. `backend/tests/tenant-isolation/d4-mp7-training-compliance-isolation.test.js`
5. `backend/tests/security/d4-mp7-training-report-idor.test.js`
6. `frontend/tests/d4-mp7-training-matrix-compliance.test.js`
7. `docs/consulting-portal/DEVELOPER_4_MP7_TRAINING_MATRIX_COMPLIANCE_REPORT.md`

### Git Safety Confirmation
- **Branch:** `main`
- **HEAD:** `0f2de23` (unchanged)
- **Tracked Modifications (`git diff --stat`):** None (zero D1/D2/D3/Prisma/config files modified)
- **Git Mutations:** Zero commits, zero pushes, zero resets, zero stashes
- **Pre-existing Untracked Files:** All preserved intact (including D4-MP6 deliverables, `.DS_Store`, `frontend/dist.zip`)

```text
?? .DS_Store
?? backend/.DS_Store
?? backend/tests/integration/d4-mp7-training-compliance-e2e.test.js
?? backend/tests/integration/d4-mp7-training-matrix-e2e.test.js
?? backend/tests/integration/d4-mp7-training-reports-e2e.test.js
?? backend/tests/security/d4-mp7-training-report-idor.test.js
?? backend/tests/tenant-isolation/d4-mp6-document-deliverable-regression.test.js
?? backend/tests/tenant-isolation/d4-mp7-training-compliance-isolation.test.js
?? docs/.DS_Store
?? docs/consulting-portal/DEVELOPER_4_MP6_DOCUMENT_DELIVERABLE_REGRESSION_REPORT.md
?? docs/consulting-portal/DEVELOPER_4_MP7_TRAINING_MATRIX_COMPLIANCE_REPORT.md
?? frontend/.DS_Store
?? frontend/dist.zip
?? frontend/tests/d4-mp6-document-deliverable-regression.test.js
?? frontend/tests/d4-mp7-training-matrix-compliance.test.js
```
