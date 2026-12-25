# Developer 4 — D4-MP5: LMS Course, Quiz & Training Assignment E2E Report

**Date:** 2026-12-25  
**Role:** Developer 4 — QA, Integration Verification & Security Testing  
**Milestone:** D4-MP5 — LMS Course, Quiz, Training Assignment & Learner End-to-End Verification  
**Mode:** Comprehensive E2E Verification + Security Regression + Strictly Additive Automated Tests  
**Branch / HEAD:** `main` @ `9d5f424` (synced with `origin/main`, includes `925c390` + D4-MP1..MP4)  
**Final Decision:** **FAIL** (**Production Ready: NO**)

---

## 1. Executive Summary

D4-MP5 audited and verified the complete Beaumont Consulting & Training LMS lifecycle across **117 mounted LMS endpoints**, 6 live user accounts on `http://127.0.0.1:4000`, 6 newly authored additive D4-MP5 automated test suites, and full backend/frontend regression runs.

- **Major Verified Fixes Since D4-MP4 (`925c390` & `beaumont_dev` updates):**
  - **`D4-01` (P0, D2) VERIFIED FIXED:** `ProjectsPage.jsx` duplicate merge-corrupted JSX removed (`d4-mp5-lms-e2e-contracts.test.js` Contract 4 PASS).
  - **`D4-MP4-02` (P2, D3) VERIFIED FIXED:** `folder.repository.js` `countChildren`/`countDocuments` now enforce `scope` + `ct_project_members`, and `folder.service.js` blocks changing `projectId` on non-empty folders (`d4-mp5-lms-tenant-isolation.test.js` + `d4-mp5-lms-idor-security.test.js` S2 PASS).
  - **`D4-06` / `D4-11` (P2, D1) VERIFIED FIXED (Code & Live):** `client.dashboard` restored across all 5 client roles; live `GET /client/dashboard` returned `200 OK` for `client_admin`.
  - **`D4-16` RESOLVED IN `beaumont_dev`:** `learner@abc-care.demo.test` is now seeded and active (`POST /auth/login` → `200 OK` live), and all 19 Prisma migrations (`55` `ct_*` tables, including `20261223123000_ct_training_lms_quizzes`, `20261223150000_ct_certificate_lifecycle_reminders`, `20261224120000_ct_training_assignments_compliance`, and `20261225100000_ct_learning_outcomes`) are applied.
- **Critical & High-Severity Blockers Driving `FAIL` Decision:**
  1. **NEW `D4-MP5-01` (P0 / CRITICAL, D1 & Ops — LIVE REPRODUCED):** `applyRolePermissionsOverride()` in `backend/src/core/middleware/authorize.js:146-159` replaces entire role permission arrays with stale `ct_settings` (`rbac.role_permissions`) snapshots without merging newly added permissions, and `LOCKED_SUPER_ADMIN_PERMISSIONS` protects only 5 keys. On live `beaumont_dev`, **`super_admin`, `trainer`, `consultant`, and `client_admin` ALL receive `403 FORBIDDEN`** on `/admin/training-assignments`, `/admin/training-compliance/overview`, `/client/training/assignments`, `/client/training/compliance/overview`, and `/client/training/compliance/summary`!
  2. **`D4-MP4-01` / `D4-02` (P1 / HIGH, D1 — LIVE REPRODUCED WITH `client_learner`):** `learner@abc-care.demo.test` has **`0` training assignments** (`GET /client/training/my-assignments` → `count: 0`), yet live `GET /client/training/courses` returned **`200 OK` (`count: 2`)**, and live `GET /client/training/courses/:id`, `/progress`, `/quizzes`, and `/outcomes` ALL returned **`200 OK`** on unassigned courses!
  3. **`D4-MP4-03` (P1 / HIGH, D1 — STILL OPEN):** `GET /client/training/certificates` still permits project-restricted `client_manager` to list all org certificates (`200 OK`).
  4. **`D4-MP4-04`, `D4-MP4-05`, `D4-MP4-06` (P2 / MEDIUM, D1 — ALL LIVE REPRODUCED):** Live `client_learner` reproduced `GET /client/training/my-outcomes?courseId=<unassigned>` (`200 OK` vs bare `total: 0`) and `GET /client/support/requests` (`200 OK`, `count: 1`).
  5. **Infrastructure Blockers (`BLOCKED`):** Isolated `beaumont_test` database still does not exist (`SHOW DATABASES` returns only `['beaumont_dev']`), blocking all DB-backed MySQL E2E tests (Part B of D4-MP4/MP5 + 37 existing backend DB suites). Interactive Chrome browser E2E remains blocked by macOS `DevToolsActivePort` `EPERM`.

---

## 2. Initial Git Status

- **Branch:** `main`
- **Baseline HEAD:** `9d5f424` (`chore: sync branding, prisma build config, and D4-MP1..MP4 QA suites & reports`)
- **Initial tracked modifications:** `0` (clean working tree)
- **Initial untracked files (preserved untouched):** `.DS_Store`, `backend/.DS_Store`, `docs/.DS_Store`, `frontend/.DS_Store`, `frontend/dist.zip`.

---

## 3. File Ownership Verification

Strict compliance with `docs/consulting-portal/FILE_OWNERSHIP.md`:
- **Developer 1 files modified:** `0`
- **Developer 2 files modified:** `0`
- **Developer 3 files modified:** `0`
- **Prisma schema / migrations / `package.json` / `.env` modified:** `0`
- **Only D4-MP5 additive test files and report were created** (listed in Section 20).

---

## 4. Environment & Database Safety

- **Running API Server:** `http://127.0.0.1:4000/api/health` → `200 OK` (`{"status":"ok"}`).
- **Development DB (`beaumont_dev` @ `127.0.0.1:3307`, MariaDB `10.4.28`):**
  - Read-only inspection only — **zero writes, migrations, seeds, or mutations performed**.
  - Tables: **`55` `ct_*` tables**; `_prisma_migrations`: **20 rows (19 finished + 1 unfinished retry entry for `20261225100000_ct_learning_outcomes` — logged as `D4-MP5-02`)**.
  - LMS seed state: `ct_courses: 2`, `ct_training_assignments: 0`, `ct_quizzes: 0`, `ct_learning_outcomes: 0`.
  - `learner@abc-care.demo.test`: **PRESENT & ACTIVE** (`id: eeda7fe5-99c9-4b5d-8f23-56bd10aa3292`).
  - `ct_settings` `rbac.role_permissions`: **PRESENT (`4036` bytes — stale override causing `D4-MP5-01`)**.
- **Isolated Test DB (`beaumont_test`):** **NOT PRESENT** (`SHOW DATABASES` returned only `beaumont_dev`). All MySQL-backed E2E tests are honestly reported as `BLOCKED / SKIPPED`.

---

## 5. Actual LMS Architecture & Endpoint Inventory

Extracted directly from mounted routers (`backend/src/modules/consulting/index.js`): **117 LMS endpoints total**:

| Module | File | Admin (`/admin/*`) | Client (`/client/*`) | Special (`/playback`, `/verify`) | Total |
|---|---|---|---|---|---|
| **Training & LMS Core** | `training/training.routes.js` | 44 (courses, categories, modules, lessons, materials, quizzes, questions, manual grading, sessions, bookings, attendance, certificates) | 17 (courses, categories, lessons, downloads, playback-token, quizzes, attempts, submit, sessions, bookings, certificates) | 1 (`GET /playback/:token`) | **62** |
| **Training Assignments & Compliance** | `training-assignments/assignment.routes.js` | 12 (assign, list/detail/history/update/cancel, overview, learners, learner detail, courses, cert-expiry, reminders) | 17 (12 org-manager assignment/compliance + 5 learner self-service `my-dashboard`, `my-assignments*`, `progress`) | 0 | **29** |
| **Learning Outcomes** | `training-outcomes/outcome.routes.js` | 6 (course outcomes CRUD + admin learner outcomes read/assess) | 4 (course outcomes, `my-outcomes`, `progress`, compliance learner outcomes) | 0 | **10** |
| **Certificates & Verification** | `certificates/certificate.routes.js` | 7 (compliance list/summary, detail, PDF download, pdf-status, retry, revoke) | 8 (renewals, detail, pdf-status, PDF download, verification, history, compliance list/summary) | 1 (`GET /verify/certificates/:code`) | **16** |
| **Total** | | **69** | **46** | **2** | **117** |

---

## 6. Course Management Results

- **HTTP RBAC & Validation (`d4-mp5-lms-course-e2e.test.js` Part A — PASS):**
  - Course/module/lesson/outcome authoring (`POST/PATCH /admin/courses*`, `publish`, `unpublish`, `archive`, `modules`, `reorder`, `lessons`, `outcomes`) requires `training.course.manage` (`super_admin` and `admin` only). `consultant`, `trainer` (note: `trainer` holds `training.course.read` and `training.session.manage`, NOT `training.course.manage`), `client_admin`, and `client_learner` are all denied with `403`.
  - Zod `.strict()` rejects empty titles, malformed UUIDs, and unknown mass-assignment fields (e.g. `organisationId` on global courses) with `422`.
- **Live Read-Only Checks (`127.0.0.1:4000`):** `GET /admin/courses` (`200`, `count: 2` for `super_admin`, `trainer`, `consultant`), `GET /admin/course-categories` (`200`), `GET /admin/courses/:id` (`200`), `/outcomes` (`200`), `/quizzes` (`200`).
- **Full MySQL CRUD Persistence (`Part B`):** **BLOCKED** (`Database beaumont_test does not exist`).

---

## 7. Assignment Lifecycle Results

- **HTTP RBAC & Validation (`d4-mp5-training-assignment-e2e.test.js` Part A — PASS):**
  - `consultant` denied `403` on `POST /admin/organisations/:orgId/training-assignments` (lacks `training.assign`).
  - `client_manager` and `client_learner` denied `403` on all org assignment CRUD and compliance routes via `requirePermission` + `denyProjectScoped`.
  - Zod rejects missing `userIds`/`allEligibleMembers`, spoofed `organisationId`, invalid `dueDate`, and empty `cancel` reason with `422`.
- **Live Read-Only Checks (`127.0.0.1:4000`) — CRITICAL FAILURE (`D4-MP5-01`):**
  - `GET /admin/training-assignments` (`super_admin`) → **`403`**
  - `GET /admin/training-compliance/overview` (`super_admin`, `trainer`, `consultant`) → **`403`**
  - `GET /client/training/assignments`, `/compliance/overview`, `/compliance/summary` (`client_admin`) → **`403`**
  - Caused by stale `ct_settings` `rbac.role_permissions` override stripping newly introduced D1-MP10 permissions.
  - Meanwhile, `client_learner` `GET /client/training/my-assignments` → `200` (`count: 0`) and `GET /client/training/my-dashboard` → `200`.
- **Full MySQL Create/Duplicate/Cancel/Reassign/Audit Persistence (`Part B`):** **BLOCKED** (`beaumont_test` missing).

---

## 8. Learner Course Access Results

- **Live `client_learner` Verification (`learner@abc-care.demo.test`, `0` assignments):**
  - `POST /auth/login` → `200 OK`; `GET /auth/me` → `200 OK` (`clientRole: 'client_learner'`, `10` perms).
  - Consulting boundaries PASS live: `GET /client/projects` (`403`), `GET /client/documents` (`403`), `GET /client/training/assignments` (`403`), `GET /client/training/compliance/overview` (`403`), `?organisationId=...` spoofing (`422`).
  - **CRITICAL REGRESSION FAILURE — `D4-MP4-01` / `D4-02` LIVE REPRODUCED:**
    - `GET /client/training/my-assignments` → `200` (`count: 0`)
    - `GET /client/training/courses` → **`200` (`count: 2` unassigned active courses!)**
    - `GET /client/training/courses/4545c63d-2f60-4f59-af6d-fd4ecbbccc5b` → **`200`**
    - `GET /client/training/courses/4545c63d-.../progress` → **`200`**
    - `GET /client/training/courses/4545c63d-.../quizzes` → **`200`**
    - `GET /client/training/courses/4545c63d-.../outcomes` → **`200`**

---

## 9. Lesson & Material Results

- Lesson materials isolate document-backed files strictly by `lm.organisation_id = scope.organisationIds[0]`, `d.archived_at IS NULL`, `d.visibility = 'shared'` (`training.lms.repository.js:56-93`).
- DTO allowlists never select `storage_key` or `storage_driver` (`d4-mp5-lms-idor-security.test.js` S3 PASS).
- **Open Vulnerability (`D4-MP4-01`):** `getClientLesson`, `prepareLessonMaterialDownload`, and `recordLessonProgress` still do not verify an active assignment for `client_learner`.
- Full MySQL lesson/material download persistence: **BLOCKED** (`beaumont_test` missing).

---

## 10. Playback Security Results

- **Automated HTTP Tests (`d4-mp5-lms-tenant-isolation.test.js` Part A — PASS):**
  - Real `GET /api/consulting/playback/:token` verified to reject with `401` on: cross-org `org` claim mismatch, revoked `token_version` (`tv`), deactivated learner (`status: 'inactive'`), revoked organisation membership, expired token, wrong secret, and regular session-JWT audience confusion (`beaumont-consulting` vs `beaumont-lms-playback`).
- **Live API Check:** `GET /api/consulting/playback/not-a-valid-jwt-token` → `401`.
- **Security Headers Verified (`d4-mp5-lms-idor-security.test.js` S5 — PASS):** `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Referrer-Policy: no-referrer`, RFC 5987 `Content-Disposition: attachment`.
- **Gap (`D4-MP4-01`):** `issuePlaybackToken` / `preparePlayback` do not check active `ct_training_assignments`, so assignment cancellation does not revoke playback access while the course stays active.

---

## 11. Quiz & Grading Results

- **HTTP RBAC & Validation (`d4-mp5-lms-quiz-e2e.test.js` Part A — PASS):**
  - `consultant` and `client_learner` denied `403` on quiz authoring and `POST /admin/quiz-attempts/:id/grade`.
  - Zod rejects `passingPercentage > 100`, spoofed `userId` on start, spoofed `passed`/`percentage` on submit, and empty `grades` array on manual grading with `422`.
- **Code Audit of Grading & Isolation (`training.lms.service.js:880-1565`):**
  - `in_progress` attempt responses omit `isCorrect` (`includeAnswerKey: false`); `getClientAttempt` & `submitAttempt` strictly bind `(id, organisation_id, user_id)` (`404` on another learner's attempt); `max_attempts` enforced under `FOR UPDATE` user row lock; duplicate submit returns `409`; server computes score & pass/fail.
- **Open Vulnerability (`D4-MP4-01`):** `startAttempt` does not verify an active `ct_training_assignments` record for `client_learner`.
- **Live Read-Only Checks:** `GET /client/training/my-quiz-attempts` (`200`), `GET /admin/courses/:id/quizzes` (`200`, `0` seeded quizzes in `beaumont_dev`).
- **Full MySQL Quiz Attempt & Grading Persistence (`Part B`):** **BLOCKED** (`beaumont_test` missing).

---

## 12. Learning Outcomes Results

- **D4-MP4-05 LIVE REPRODUCED:**
  - `GET /client/training/my-outcomes` (no `courseId`) → `200` (`summary.total: 0` — respects zero assignments).
  - `GET /client/training/my-outcomes?courseId=4545c63d-...` → **`200 OK`** — bypasses the assignment filter completely (`outcome.service.js:206-215`).
  - `POST /client/training/courses/:courseId/outcomes/:outcomeId/progress` still allows `client_learner` to self-record `status: 'achieved'` on unassigned active courses without an assignment or assessor check (`outcome.service.js:244-269`).
- **Validation Verified:** `GET /client/training/my-outcomes?userId=<other>` rejected with `422` (`d4-mp5-lms-tenant-isolation.test.js` PASS).

---

## 13. Certificate Lifecycle Results

- **Working Controls:** Learner certificate reads/downloads/renewals bind `(user_id, organisation_id)`; public `/verify/certificates/:code` rejects malformed codes (`422`); revoked certificates block downloads (`409`); live `GET /client/training/renewals` (`200`) and `GET /client/training/certificates` (`200`) succeeded for `client_learner`.
- **Still OPEN:**
  - **`D4-MP4-03` (P1 / HIGH, D1):** `GET /client/training/certificates` still exposes org-wide certificates to project-restricted `client_manager`.
  - **`D4-07` (P2 / MEDIUM, D1):** `certificate.routes.js:15-17` still sends `Cache-Control: no-store` (missing `private`) and bypasses `storage.buildContentDisposition`.
- **Full MySQL Issuance/Expiry/Revocation Persistence:** **BLOCKED** (`beaumont_test` missing).

---

## 14. Frontend E2E Results

- **Automated Frontend E2E Contracts & Full Regression (`81 / 81 PASS`, `211.9ms`):**
  - New [d4-mp5-lms-e2e-contracts.test.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/frontend/tests/d4-mp5-lms-e2e-contracts.test.js): **5 / 5 PASS** from both `frontend/` cwd and repo root.
  - Verified `/training/courses/:id/builder` route guard (`super_admin`/`admin` allowed; `consultant`/`trainer`/`client_learner` → `unauthorized`), learner dashboard & compliance/assignment UI gates, `apiRequest` surfacing `500` & `403` errors without swallowing them into empty states, `D4-01` (`ProjectsPage.jsx`) fix, and zero `dangerouslySetInnerHTML` across all LMS components.
- **Production Frontend Build:** `vite build --outDir /tmp/d4-mp5-dist --emptyOutDir && rm -rf /tmp/d4-mp5-dist` → **PASS** (`731ms`, `81 modules transformed`, tracked `frontend/dist/index.html` untouched).
- **Interactive Chrome Browser E2E:** **BLOCKED** — macOS Chrome headless/DevTools fails with `DevToolsActivePort` `EPERM` in this environment.

---

## 15. Tenant-Isolation & IDOR Results

- **`D4-MP4-02` VERIFIED FIXED:** `folder.repository.js` & `folder.service.js` now filter `countChildren` & `countDocuments` by `scope` and block moving non-empty folders across projects (`d4-mp5-lms-tenant-isolation.test.js` + `d4-mp5-lms-idor-security.test.js` S2 + `documents-d3-mp3-mp5-regression.test.js` ALL PASS).
- **`D4-MP4-06` LIVE REPRODUCED AS `client_learner`:** `GET /client/support/requests` returned `200 OK` (`count: 1`) for `learner@abc-care.demo.test`, exposing org support tickets created by other users.
- **`D4-MP4-04` (training sessions/bookings exposed to `client_manager`) & `D4-MP4-07` (`GET /admin/audit-logs` missing `orgScope`)** remain **OPEN**.

---

## 16. Automated Test Results

| Suite | CWD | Passed | Failed | Skipped / Blocked | Duration |
|---|---|---|---|---|---|
| `d4-mp5-lms-course-e2e.test.js` | `backend/` | **2** (Part A) | 0 | **1** (Part B BLOCKED: no `beaumont_test`) | `75.6ms` |
| `d4-mp5-lms-quiz-e2e.test.js` | `backend/` | **2** (Part A) | 0 | **1** (Part B BLOCKED: no `beaumont_test`) | `44.8ms` |
| `d4-mp5-training-assignment-e2e.test.js` | `backend/` | **2** (Part A) | 0 | **1** (Part B BLOCKED: no `beaumont_test`) | `51.3ms` |
| `d4-mp5-lms-tenant-isolation.test.js` | `backend/` | **3** (Part A) | 0 | **1** (Part B BLOCKED: no `beaumont_test`) | `71.9ms` |
| `d4-mp5-lms-idor-security.test.js` | Repo root | **5** | 0 | 0 | `88.0ms` |
| `d4-mp4-cross-organisation-project-isolation.test.js` | `backend/` | **6** (Part A) | 0 | **3** (Part B BLOCKED: no `beaumont_test`) | `125.2ms` |
| `backend/tests/unit/*.test.js` (9 files) | `backend/` | **43** | 0 | 0 | `617.5ms` |
| `frontend/tests/d4-mp5-lms-e2e-contracts.test.js` | `frontend/` | **5** | 0 | 0 | `63.8ms` |
| `frontend/tests/*.test.js` (full frontend suite) | Repo root | **81** | 0 | 0 | `211.9ms` |
| Isolated Vite build (`/tmp/d4-mp5-dist`) | Repo root | **PASS** | 0 | 0 | `731ms` |
| Existing DB-backed backend suites (`27` integration, `7` security, `3` tenant-isolation) | `backend/` | 0 | 0 | **37 files BLOCKED** (no `beaumont_test`) | N/A |
| Interactive Chrome Browser E2E | N/A | 0 | 0 | **BLOCKED** (`DevToolsActivePort` `EPERM`) | N/A |

---

## 17. Previous D4-MP4 & D4-MP1..MP3 Defect Regression Status

| ID | Severity | Owner | Status at `9d5f424` | Verification Evidence |
|---|---|---|---|---|
| **D4-01** | P0 | D2 | **VERIFIED FIXED** | Fixed in `925c390`; verified by `d4-mp5-lms-e2e-contracts.test.js` Contract 4. |
| **D4-06 / C4-04** | P2 | D1 | **VERIFIED FIXED** | Fixed in `43f9d29`; live `GET /client/dashboard` returned `200 OK` + `d4-mp5-lms-idor-security.test.js` S1 PASS. |
| **D4-11** | P2 | D1 | **VERIFIED FIXED** | `authorize.js` synced with `ROLE_PERMISSIONS.md` (`d4-mp5-lms-idor-security.test.js` S1 PASS). |
| **D4-16** | P1 | Ops | **RESOLVED IN DEV** | `learner@abc-care.demo.test` now exists & logs in (`200 OK`) on `beaumont_dev`. |
| **D4-MP4-02** | P2 | D3 | **VERIFIED FIXED** | Fixed in `925c390`; verified by `d4-mp5-lms-tenant-isolation.test.js`, `d4-mp5-lms-idor-security.test.js` S2, and D3 unit test. |
| **D4-MP4-01 / D4-02** | **P1 / HIGH** | D1 | **OPEN (LIVE REPRODUCED)** | Live `learner@abc-care.demo.test` (`0` assignments) accessed 2 unassigned courses, detail, progress, quizzes & outcomes (`200 OK`). |
| **D4-MP4-03** | **P1 / HIGH** | D1 | **OPEN** | `GET /client/training/certificates` still exposes all org certificates to `client_manager`. |
| **D4-MP4-04** | P2 | D1 | **OPEN** | `GET /client/training/sessions*` still exposes org sessions/bookings to `client_manager`. |
| **D4-MP4-05** | P2 | D1 | **OPEN (LIVE REPRODUCED)** | Live `GET /client/training/my-outcomes?courseId=...` returned `200` for unassigned course (`bare` returned `0`). |
| **D4-MP4-06** | P2 | D1 | **OPEN (LIVE REPRODUCED)** | Live `GET /client/support/requests` returned `200` (`count: 1`) for `client_learner`. |
| **D4-MP4-07** | P2 | D1 | **OPEN** | `GET /admin/audit-logs` (`index.js:250-269`) still lacks `orgScope`. |
| **D4-03** | **P0** | D1 / Ops | **PARTIAL / ESCALATED (`D4-MP5-01`)** | 19 migrations applied, but stale `ct_settings` `rbac.role_permissions` still active and breaks live assignments/compliance (`403`). |
| **D4-04, D4-05, D4-07..10, D4-12..15** | P1–P3 | D1 / D2 | **OPEN** | Unchanged since D4-MP4. |

---

## 18. Newly Discovered Defects (`D4-MP5-01` – `D4-MP5-02`)

### `D4-MP5-01` — Stale `ct_settings` `rbac.role_permissions` Override Strips Newly Added Permissions Even From `super_admin`
- **Severity:** **P0 / CRITICAL**
- **Owner:** Developer 1 (+ Ops immediate reset on `beaumont_dev`)
- **Affected Endpoints:** `/admin/training-assignments*`, `/admin/training-compliance/*`, `/client/training/assignments*`, `/client/training/compliance/*`, and any future permission introduced after a role-permission save.
- **File & Lines:** `backend/src/core/middleware/authorize.js:129, 146-159`
- **Preconditions:** `ct_settings` contains a saved `rbac.role_permissions` JSON row from before new permissions (e.g., `training.assign`, `training.compliance.read`, `client.training.assign`, `client.training.compliance.read`, `client.training.self.read`) were added to `DEFAULT_STAFF_PERMISSIONS`/`DEFAULT_CLIENT_PERMISSIONS`.
- **Reproduction Steps:** Authenticate as `superadmin@demo.beaumont.test` or `admin@abc-care.demo.test` on `http://127.0.0.1:4000` and call `GET /api/consulting/admin/training-assignments` or `GET /api/consulting/client/training/assignments`.
- **Expected Behaviour:** `200 OK` (both `super_admin` and `client_admin` hold these permissions in `DEFAULT_*_PERMISSIONS`, and `super_admin` should never silently lose core capabilities due to a schema upgrade).
- **Actual Behaviour:** `403 FORBIDDEN` across `super_admin`, `trainer`, `consultant`, and `client_admin` live on `beaumont_dev`.
- **Evidence:** Live API log (`sa_assignments: 403`, `sa_compliance_overview: 403`, `tr_compliance_overview: 403`, `ca_assignments: 403`, `ca_compliance_overview: 403`, `me_sa.permCount: 38` vs default `40`, `me_ca.hasSelfRead: false`) + automated reproduction in `backend/tests/security/d4-mp5-lms-idor-security.test.js` (S4).
- **Impact:** Completely disables Training Assignments and Manager Compliance dashboards in any environment with a pre-existing `rbac.role_permissions` setting.
- **Remediation:** (1) Ensure `super_admin` always retains all `ALL_STAFF_PERMISSION_KEYS` (or store deltas/versioned override schema so newly introduced permissions auto-merge onto existing roles rather than being dropped). (2) Ops: call `POST /api/consulting/admin/roles-permissions/reset` (or clear `rbac.role_permissions` in `ct_settings`) on `beaumont_dev`.
- **Regression Test Reference:** `backend/tests/security/d4-mp5-lms-idor-security.test.js` (`S4`).
- **Status:** **OPEN**.

### `D4-MP5-02` — Unfinished Duplicate Entry in `_prisma_migrations` (`20261225100000_ct_learning_outcomes`) on `beaumont_dev`
- **Severity:** **P2 / MEDIUM**
- **Owner:** Ops / Developer 1
- **Affected Component:** `beaumont_dev._prisma_migrations`
- **Preconditions:** Earlier migration failure (`ct_learning_outcomes` index name length fixed in `43f9d29`) left an unfinished row (`finished_at IS NULL`) alongside the later succeeded row.
- **Evidence:** Read-only query returned `DEV_MIGRATIONS_COUNT: 20, UNFINISHED: 1` with `20261225100000_ct_learning_outcomes` appearing twice.
- **Impact:** Future `prisma migrate deploy` runs may fail with `P3009` ("migrate found failed migrations in the target database") until resolved via `prisma migrate resolve`.
- **Remediation:** Run `npx prisma migrate resolve --applied 20261225100000_ct_learning_outcomes` (or clean the failed row in controlled Ops maintenance) and verify `npm run migrate:status`.
- **Status:** **OPEN**.

---

## 19. Developer Remediation Handoffs

- **Developer 1 (P0/P1 Priority):**
  1. Fix **`D4-MP5-01`** (`authorize.js` versioned/delta override merge so `super_admin` & existing roles do not lose newly introduced permissions).
  2. Fix **`D4-MP4-01` / `D4-02`** (enforce active `ct_training_assignments` check for `client_learner` across all 12 LMS/outcome/playback endpoints).
  3. Fix **`D4-MP4-03`** (`GET /client/training/certificates` self-scoping or `denyProjectScoped` for `client_manager`).
  4. Fix **`D4-MP4-04`** (session roster restriction for `client_manager`), **`D4-MP4-05`** (outcome assignment guard), **`D4-MP4-06`** (support ticket self-scoping), **`D4-MP4-07`** (`orgScope` on `/admin/audit-logs`), and **`D4-07`** (`certificate.routes.js` download headers).
- **Developer 2 (P1–P3 Priority):** Fix `D4-04`, `D4-05`, `D4-08`, `D4-09`, `D4-10`, `D4-12`, `D4-13`, `D4-14`.
- **Developer 3:** No remaining open P0–P2 D4 defects (`D4-MP4-02` verified fixed).
- **Ops / Environment (P0/P1 Priority):**
  1. Reset stale `rbac.role_permissions` in `beaumont_dev` (`D4-MP5-01`) and resolve the duplicate unfinished `_prisma_migrations` row (`D4-MP5-02`).
  2. Provision isolated `beaumont_test` MySQL database (`CREATE DATABASE beaumont_test;`) and run `cd backend && npm test` to execute all 37 existing DB suites + D4-MP4/MP5 Part B MySQL E2E tests.
  3. Execute live Chrome browser E2E walkthrough in an unrestricted browser environment.

---

## 20. Final Git Status & Exact Files Created

- **Files Created (Strictly Additive — D4-Owned Only):**
  1. `backend/tests/integration/d4-mp5-lms-course-e2e.test.js`
  2. `backend/tests/integration/d4-mp5-lms-quiz-e2e.test.js`
  3. `backend/tests/integration/d4-mp5-training-assignment-e2e.test.js`
  4. `backend/tests/tenant-isolation/d4-mp5-lms-tenant-isolation.test.js`
  5. `backend/tests/security/d4-mp5-lms-idor-security.test.js`
  6. `frontend/tests/d4-mp5-lms-e2e-contracts.test.js`
  7. `docs/consulting-portal/DEVELOPER_4_MP5_LMS_E2E_REPORT.md`
- **Existing Files Modified:** `0`
- **Commits / Pushes / Stashes / Resets Performed:** `0`
- **Temporary Build Artifacts Cleaned:** `/tmp/d4-mp5-dist` removed.
- **Branch / HEAD:** `main` @ `9d5f424`.

---

## 21. Production-Readiness Decision

- **Decision:** **FAIL**
- **Production Ready:** **NO**
- **Criteria Failed:**
  - Open P0 defect **`D4-MP5-01`** breaks Training Assignments & Manager Compliance endpoints live (`403`) across `super_admin`, `trainer`, `consultant`, and `client_admin`.
  - Open P1 security vulnerabilities **`D4-MP4-01` / `D4-02`** (live reproduced with `client_learner`) and **`D4-MP4-03`** (`client_manager` org-wide certificate bypass) remain unresolved.
  - Database-backed E2E suites (`beaumont_test` missing) and interactive Chrome browser E2E (`DevToolsActivePort` `EPERM`) remain **BLOCKED**.
