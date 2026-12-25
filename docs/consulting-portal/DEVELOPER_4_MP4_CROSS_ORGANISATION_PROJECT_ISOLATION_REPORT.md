# Developer 4 — D4-MP4: Cross-Organisation & Project Isolation Security Report

**Date:** 2026-12-25  
**Role:** Developer 4 — QA, Integration Verification & Security Testing  
**Milestone:** D4-MP4 — Cross-Organisation, Cross-Project, Tenant Isolation & IDOR Security Audit  
**Mode:** Security Audit + Strictly Additive Automated Tests (`FILE_OWNERSHIP.md` respected; zero D1/D2/D3 files modified)  
**Branch / HEAD:** `main` @ `7a2d932` (`feat(frontend): add learning outcomes panel in course builder (part A)`)  
**Final Readiness Decision:** **FAIL — Security vulnerabilities remain** (**Production Ready: NO**)

---

## 1. Executive Summary

D4-MP4 audited cross-organisation tenant isolation, project-level membership isolation (`client_manager`), private document storage security, learner/training isolation, and staff/client RBAC boundaries across the Beaumont Consulting & Training Portal at HEAD `7a2d932`.

- **Strong Foundational Controls Verified:** Cross-organisation isolation for consulting projects, deliverables, documents, folders, actions, meetings, message threads, reviews, reports, and staff assignments (`consultant` / `trainer`) is enforced at the SQL repository layer via bound `orgScope(scope)` and `ct_project_members` subqueries. Live read-only checks against `127.0.0.1:4000` confirmed `404 NOT_FOUND` on cross-org and unassigned-project IDOR probes, `422` on `organisationId`/`organisation_id` spoofing, `403` on staff/client boundary crossings, and `204` clean logout across 5 accounts. Private storage enforces org-prefixed keys, path-traversal guards, RFC 5987 attachment disposition, and zero public/static byte exposure.
- **Confirmed Open Security Vulnerabilities Blocking Production:**
  1. **`D4-MP4-01` / `D4-02` (P1 / HIGH, D1):** `client_learner` can still list, open, stream, record lesson progress, attempt quizzes, and self-report learning outcomes on **unassigned active courses** (and after assignment cancellation) across 12 client LMS/outcome endpoints.
  2. **`D4-MP4-03` (P1 / HIGH, D1 — LIVE REPRODUCED):** `GET /client/training/certificates` returns `200` with **all organisation employees' certificates** to project-restricted `client_manager`, directly bypassing the `denyProjectScopedCompliance` (`403`) barrier enforced on `/client/training/compliance/certificates`.
  3. **`D4-MP4-02` (P2 / MEDIUM, D3):** `GET /client/folders/:folderId` leaks aggregate `subfolderCount` and `documentCount` of **unassigned-project** subfolders and documents inside org-wide folders to `client_manager`.
  4. **`D4-MP4-04` (P2 / MEDIUM, D1 — LIVE REPRODUCED):** `GET /client/training/sessions` and `GET /client/training/sessions/:sessionId` expose org-wide training sessions and all colleague attendee names/emails/bookings to project-restricted `client_manager`.
  5. **`D4-MP4-05` (P2 / MEDIUM, D1):** `GET /client/training/my-outcomes?courseId=...` bypasses the assignment filter when `courseId` is explicitly supplied, and `POST /client/training/courses/:courseId/outcomes/:outcomeId/progress` allows learners to self-report `status: 'achieved'` on unassigned active courses without assessor verification.
  6. **`D4-MP4-06` (P2 / MEDIUM, D1 — LIVE REPRODUCED):** `GET /client/support/requests` and `POST /client/support/requests/:id/replies` scope only by `organisation_id` — allowing `client_learner` and project-restricted `client_manager` to read and reply to all organisation support tickets submitted by `client_admin`/`client_director`.
  7. **`D4-MP4-07` (P2 / MEDIUM, D1):** `GET /admin/audit-logs` (`index.js:250-269`) lacks `orgScope(req.scope, 'a.organisation_id')`, creating a cross-tenant audit-log exposure risk if `audit.read` is granted to an org-scoped staff role via dynamic RBAC (`PUT /admin/roles-permissions`).
- **Resolved Since D4-MP3:** Commit `43f9d29` (merged at `8ba34b7`, pulled into `7a2d932`) restored `client.dashboard` in `backend/src/core/middleware/authorize.js` for all 5 client roles — resolving **`D4-06` (`C4-04`)** and **`D4-11`** in source code (stale `beaumont_dev` `ct_settings` override `D4-03` still requires Ops reconciliation).

---

## 2. Initial Git & Workspace Audit

- **Branch:** `main`
- **Baseline HEAD:** `7a2d932` (pulled cleanly from `origin/main` via fast-forward prior to D4-MP4)
- **Pre-existing uncommitted tracked modifications (11 files — preserved 100% untouched):**
  - `backend/package.json`, `backend/package-lock.json`
  - `backend/src/core/mail/index.js`, `backend/src/core/mail/templates.js`
  - `backend/src/modules/consulting/settings/settings.service.js`, `backend/src/modules/consulting/support/help-articles.json`
  - `backend/tests/integration/settings-support.test.js`
  - `frontend/.env`, `frontend/index.html`, `frontend/src/components/MfaSecurityPage.jsx`, `frontend/src/components/SettingsSupportPage.jsx`
- **Pre-existing untracked files (preserved untouched):** `DEVELOPER_4_MP1_AUDIT_REPORT.md`, `DEVELOPER_4_MP2_API_INTEGRATION_REPORT.md`, `DEVELOPER_4_MP3_AUTH_RBAC_REPORT.md`, `frontend/tests/d4-mp2-api-contracts.test.js`, `frontend/tests/d4-mp3-auth-rbac.test.js`, `.DS_Store` files, `frontend/dist.zip`.

---

## 3. Test Environment & Database Safety Confirmation

- **Development Database (`backend/.env`):** `mysql://root@127.0.0.1:3307/beaumont_dev` — **NEVER migrated, seeded, truncated, or mutated.**
- **Isolated Test Database Check (`NODE_ENV=test`):**
  - `backend/src/config/database.js` resolves `127.0.0.1:3307/beaumont_test` and enforces `assertSafeTestDatabase` (`/_test$/i`).
  - Read-only probe confirmed: **`Database beaumont_test does not exist`** on `127.0.0.1:3307`.
  - No SQLite driver exists in `backend/package.json` (and dependencies were not altered).
  - Consequently, `npm test` (which invokes `prepare-test-db.js` / `prisma migrate deploy`) and the 37 MySQL-backed existing integration/security/isolation test files + Part B of the new D4-MP4 suite are explicitly reported as **BLOCKED** — never claimed as passed.
- **Isolated Storage Used in Tests:** Part A of the new D4-MP4 suite created an isolated `os.tmpdir()` `STORAGE_ROOT` (`beaumont-d4-mp4-storage-*`) and deleted it completely in `after()`. Real `backend/private-storage/` was never touched.

---

## 4. Organisation-Level Tenant Isolation Results

| Resource | Isolation Mechanism Verified | List / Detail / Write / Export Scope | Status |
|---|---|---|---|
| **Organisations** | `orgScope(scope, 'id')`, `assertOrgInScope` (throws `404`) | Client sees own `organisationId` via `CLIENT_COLUMNS`; consultant/trainer see assigned orgs only (`404` on unassigned org live) | **PASS** |
| **Organisation Users & Memberships** | `membership.service.js` binds `req.principal.organisationId`; self-role-change blocked (`403`); staff roles rejected (`422`) | Client cannot list/edit/invite foreign org users (`404`); invite conflict (`409`) hides foreign org identity | **PASS** |
| **Projects, Milestones, Updates, Tasks** | `project.repository.js:visibleProjectFilter` (`orgScope` + `ct_project_members`) | Live `client_admin` got `404` on Org B project; `organisation_id`/`organisationId` query params rejected (`422`); tasks strictly `/admin/*` | **PASS** |
| **Deliverables & Feedback** | `deliverable.service.js:visibleDeliverableFilter` (`project_id IN visibleProjectIds`); feedback checks `documentRepo.versionExistsInOrg` + `findVisible` | Cross-org deliverable read/feedback denied (`404`); cross-org or internal `documentVersionId` attachment blocked (`404`) | **PASS** |
| **Documents & Versions** | `document.repository.js:visibleDocumentFilter`; `findVersionForDownload` filters `id`, `document_id`, `organisation_id` | Live `client_admin` got `404` on Org B doc & download; `storage_key`/`storage_driver` omitted from DTOs; internal docs invisible to clients | **PASS** |
| **Folders & Hierarchies** | `folder.repository.js:visibleFolderFilter`; `folder.service.js` validates parent/project org match + cycle check | Cross-org folder access/move/subfolder creation returns `404`. **Defect `D4-MP4-02`:** `countChildren`/`countDocuments` leak unassigned-project counts inside org-wide folders to `client_manager`. | **PARTIAL (`D4-MP4-02`)** |
| **Actions & Meetings** | `action.repository.js:visibleActionFilter`, `meeting.repository.js:visibleMeetingFilter` | Cross-org access denied (`404`); `client_manager` restricted strictly to member projects (excludes `project_id IS NULL`) | **PASS** |
| **Messages & Threads** | `message.repository.js:visibleThreadFilter` | Cross-org threads/replies denied (`404`); clients blocked from threads linked to internal/archived docs; `client_manager` project-scoped | **PASS** |
| **Document Reviews** | `document-review.service.js` gates via `documentRepo.findVisible` + `findVersionOr404` | Cross-org/internal reviews denied (`404`); staff cannot submit client approvals (`403`) | **PASS** |
| **Training Assignments & Compliance** | `assignment.service.js:findAssignmentInScope`, `orgScope` | Cross-org assignments & compliance denied (`404`); `client_manager` blocked via `denyProjectScoped` (`403`) | **PASS** |
| **Training Certificates & Sessions** | `certificate.service.js` scopes staff by `orgScope` and learner by `user_id + organisation_id` | Cross-org denied (`404`). **Defects `D4-MP4-03` & `D4-MP4-04`:** `client_manager` bypasses project restriction on `GET /client/training/certificates` and `GET /client/training/sessions*`. | **FAIL (`D4-MP4-03`, `D4-MP4-04`)** |
| **Courses, LMS & Learning Outcomes** | Global `ct_courses` catalog; lesson materials isolate org-linked docs via `lm.organisation_id` | Cross-org doc-backed materials blocked. **Defects `D4-MP4-01` / `D4-02` & `D4-MP4-05`:** learners can access/attempt unassigned active courses and self-report outcomes. | **FAIL (`D4-MP4-01`, `D4-MP4-05`)** |
| **Reports & Exports** | `report.service.js` forces `organisationId = req.principal.organisationId` for clients; `client-activity` staff-only (`403`) | Live `?organisationId=<orgB>` rejected (`422`); `/client/reports/client-activity` rejected (`403`); `client_manager` training columns nulled in `organisation-compliance` | **PASS** |
| **Notifications** | `notification.repository.js` filters strictly by `user_id = req.principal.id` | Users can only list/read/mark their own notifications | **PASS** |
| **Support Requests & Replies** | `support.repository.js:visibleRequestFilter` (`orgScope`) | Cross-org blocked (`404`). **Defect `D4-MP4-06`:** `client_learner` & `client_manager` can read/reply to peer org-wide support tickets. | **PARTIAL (`D4-MP4-06`)** |

---

## 5. Project-Level Isolation Results

- **Assigned vs Unassigned Same-Org Project (`client_manager`):** Verified live on `127.0.0.1:4000` (`manager@abc-care.demo.test`):
  - `GET /client/projects` returned only `1` assigned project (vs `2` for `client_admin`).
  - `GET /client/projects/27294409-ce0f-47ba-af24-3c9a320ea8e2` (unassigned Org A project) → **`404 NOT_FOUND`**.
  - `GET /client/projects/27294409-ce0f-47ba-af24-3c9a320ea8e2/updates` → **`404 NOT_FOUND`**.
  - `GET /client/projects/783ac91c-f189-429e-8913-aebb02be3a9e` (Org B project) → **`404 NOT_FOUND`**.
- **Project Reassignment & Detach Attacks (Code & SQL Scope Audit):**
  - `document.service.js:490-492` and `folder.service.js:152-154` explicitly block `client_manager` from setting `projectId: null` (`403 FORBIDDEN`).
  - `document.service.js:resolveLinks` and `folder.service.js:create/update` verify target `folderId`, `projectId`, `deliverableId`, and `parentId` are visible in `req.scope` and belong to the same organisation (`404` on foreign/unassigned project; `422` on mismatched subfolder/project).
  - `project.service.js:setMembers` verifies all `userIds` hold a membership in `project.organisation_id` (`422` on foreign user) and is staff-only (`project.write`).
- **Remaining Project-Level Gaps:**
  - **`D4-MP4-02`:** `GET /client/folders/:id` counts unassigned-project child folders and documents inside org-wide folders.
  - **`D4-MP4-03` & `D4-MP4-04`:** `client_manager` can enumerate all org certificates (`GET /client/training/certificates`) and org training sessions/bookings (`GET /client/training/sessions*`).
  - **Documented Business Policy Note:** Under current D3 policy (`document.repository.js:24`), org-wide shared documents (`project_id IS NULL`) remain visible to `client_manager`.

---

## 6. Document & File Security Results

- **Storage Isolation (`d4-mp4-cross-organisation-project-isolation.test.js` A5 — PASS):**
  - Org-prefixed keys (`<orgId>/<uuid>.<ext>`); `storage.openReadStream(orgBKey, orgAId)` and `storage.resolveSafePath(orgBKey, orgAId)` reject cleanly.
  - Path traversal (`../`, `orgA/../../etc/passwd`), dangerous extensions (`.php`, `.svg`, `.exe.pdf`), spoofed magic bytes, and empty files are all rejected before persistence.
  - Multipart upload with spoofed `organisationId` rejected with `422` and wrote zero bytes to isolated `tempStorageDir`.
  - Unauthenticated direct storage probes (`/api/private-storage/*` → `404`; `/private-storage/*`, `/uploads/*`, `/files/*` → `404` or SPA HTML shell) never return private file bytes (verified both in `supertest` and live on `127.0.0.1:4000`).
- **Download Security Headers:**
  - `document.routes.js:35-44` and `training.routes.js:33-43` set `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, RFC 5987 `Content-Disposition: attachment; ...`, and disconnect/error stream cleanup.
  - **Open Finding `D4-07` (`C4-05`, P2, D1):** `certificate.routes.js:15-17` still uses `Cache-Control: no-store` (missing `private`) and custom regex filename sanitization instead of `storage.buildContentDisposition`.
- **Metadata Hygiene:** Verified live on `GET /client/documents` (`has_storageKey: false`, `has_internal: false`).

---

## 7. Learner & Training Isolation Results

- **Working Controls:**
  - `GET /client/training/my-assignments`, `GET /client/training/my-assignments/:id`, `GET /client/training/my-quiz-attempts`, `GET /client/training/quiz-attempts/:id`, `POST /client/training/quiz-attempts/:id/submit`, `GET /client/training/renewals`, and `GET /client/training/certificates/:id*` strictly bind `user_id = req.principal.id` and `organisation_id = req.principal.organisationId`.
  - Playback tokens (`training.lms.service.js:1579-1623`) bind `sub`, `tv`, `org`, `cid`, `lid`, `mid` with `HS256` and re-validate active user + `tokenVersion` + `organisationId` on every playback request.
  - `client_learner` is blocked (`403`) from all consulting routes (`/client/projects`, `/client/documents`, `/client/deliverables`, `/client/users`, `/client/actions`, `/client/meetings`, `/client/messages/*`, `/client/reports/*`, `/client/training/compliance/*`, `/client/training/assignments`).
- **Confirmed Open Vulnerabilities (FAIL):**
  - **`D4-MP4-01` / `D4-02` (P1 / HIGH):** None of the 12 course/lesson/material/playback/quiz/progress/outcome client endpoints verify an active (`active_key = TRUE`) `ct_training_assignments` row for `client_learner` — allowing access to unassigned active courses and continued access even after assignment cancellation.
  - **`D4-MP4-05` (P2 / MEDIUM):** `GET /client/training/my-outcomes?courseId=<unassigned>` bypasses the assignment filter (`outcome.service.js:206-215`), and `POST /client/training/courses/:courseId/outcomes/:outcomeId/progress` allows learners to self-mark outcomes `'achieved'` without an active assignment (`outcome.service.js:244-269`).
  - **`D4-MP4-06` (P2 / MEDIUM):** `client_learner` can read/reply to all organisation support tickets via `GET /client/support/requests`.
  - **Live Learner E2E Status:** Still **BLOCKED (`D4-16`)** because `learner@abc-care.demo.test` is not seeded in local `beaumont_dev`.

---

## 8. Staff & Client RBAC Boundary Results

- **All 9 Repository Roles Verified (`d4-mp4` A2, A3, A6 — PASS):**
  - Staff (4): `super_admin`, `admin`, `consultant`, `trainer`. Zero `client.*` permissions; every `/client/*` route returns `403`.
  - Client (5): `client_admin`, `client_director`, `client_manager`, `client_training_coordinator`, `client_learner`. Zero staff permissions; every `/admin/*` route returns `403`.
- **Staff Organisation Boundaries Verified Live (`127.0.0.1:4000`):**
  - `consultant` (`2` assigned orgs of `6`) received `404` on unassigned org detail & `/users`, `403` on `/admin/audit-logs`, `/admin/settings`, `/client/projects`.
  - `trainer` (`2` assigned orgs of `6`) received `404` on unassigned org detail, `403` on `/admin/audit-logs`, `/client/training/courses`.
  - `admin` denied `403` on `/admin/roles-permissions` (`staff.manage` is `super_admin`-only).
- **Dynamic RBAC Defence-in-Depth Gap (`D4-MP4-07`):** `GET /admin/audit-logs` (`index.js:250-269`) does not apply `orgScope(req.scope, 'a.organisation_id')`.

---

## 9. Complete IDOR & Security Attack Matrix

| # | Attack Scenario | Verification Mode | Expected | Observed | Status |
|---|---|---|---|---|---|
| 1 | Org A accesses Org B project | Live API + Part A SQL | `404` | `404` live; Part B `beaumont_test` skipped | **PASS (Live & SQL) / BLOCKED (MySQL Test)** |
| 2 | Org A downloads Org B document | Live API + Part A Storage | `404` / reject | `404` live; `openReadStream` rejected in A5 | **PASS** |
| 3 | `client_manager` accesses unassigned project | Live API + Part A SQL | `404` | `404` live on unassigned Org A project & `/updates` | **PASS** |
| 4 | `client_manager` changes project ID in URL | Live API + Part A SQL | `404` | `404` live on Org A2 & Org B1 project IDs | **PASS** |
| 5 | Client spoofs `organisationId` | Live API + Part A HTTP | `422` | `422` live & A4 (query + multipart) | **PASS** |
| 6 | Client spoofs `organisation_id` | Live API + Part A HTTP | `422` | `422` live & A4 | **PASS** |
| 7 | Client changes `userId` to another learner | Code audit (`assignment.service.js`, `certificate.service.js`, `training.lms.service.js`) | `403`/`404` | Own endpoints derive `req.principal.id`; compliance `learners/:userId` blocked `403` for `client_manager`/`client_learner` (A3) | **PASS (Code & A3) / BLOCKED (MySQL Test)** |
| 8 | Learner accesses unassigned course | Code audit (`training.service.js`, `training.lms.service.js`, `assignment.service.js`, `outcome.service.js`) | `403`/`404` | **Active unassigned courses accessible across 12 endpoints** | **FAIL (`D4-MP4-01` / `D4-02`)** |
| 9 | Learner submits another learner's quiz | Code audit (`training.lms.service.js:1079-1084`) | `404` | Query binds `user_id = req.principal.id` & `organisation_id = req.principal.organisationId` | **PASS (Code) / BLOCKED (MySQL Test)** |
| 10 | Client creates staff account (`role: 'super_admin'`) | Part A HTTP (A4) + D4-MP3 Live | `422` | `422` | **PASS** |
| 11 | Client self-promotes role | D4-MP3 Live + `membership.service.js:64-72` | `403` | `403` | **PASS** |
| 12 | Consultant accesses unassigned organisation | Live API + Part A SQL | `404` | `404` live on unassigned org & `/users` | **PASS** |
| 13 | Trainer crosses organisation boundary | Live API + Part A SQL | `404` | `404` live on unassigned org; `trainer_id` bound in `visibleSessionFilter` | **PASS** |
| 14 | Archived organisation resource access | Part A HTTP (A1) | `401` | `401` (`authenticate.js:84`) | **PASS** |
| 15 | Revoked membership access | Part A HTTP (A1) | `401` | `401` (`authenticate.js:84`) | **PASS** |
| 16 | Deleted/inactive user reuses existing JWT | Part A HTTP (A1) | `401` | `401` (`authenticate.js:64`) | **PASS** |
| 17 | Revoked JWT (`token_version` bumped) reused | Part A HTTP (A1) + D4-MP3 Live | `401` | `401` | **PASS** |
| 18 | Foreign folder used as parent | Code audit (`folder.service.js:90-96, 157-166`) | `404` | `findVisible` + `organisation_id` match enforced | **PASS (Code) / BLOCKED (MySQL Test)** |
| 19 | Foreign document version ID substituted | Code audit (`document.repository.js:90-98`) | `404` | `findVersionForDownload` binds `id`, `document_id`, `organisation_id` | **PASS (Code) / BLOCKED (MySQL Test)** |
| 20 | `projectId: null` used by `client_manager` to detach scope | Code audit (`document.service.js:490`, `folder.service.js:152`) | `403` | Explicitly throws `403 FORBIDDEN` | **PASS (Code) / BLOCKED (MySQL Test)** |
| 21 | `client_manager` reads org-wide certificates via legacy endpoint | Live API + Code audit | `403` / own-only | **`200 OK` returns all org certificates** | **FAIL (`D4-MP4-03`)** |
| 22 | `client_manager` reads org-wide training sessions & bookings | Live API + Code audit | `403` / own-only | **`200 OK` (`count: 1`) exposes org sessions & attendee bookings** | **FAIL (`D4-MP4-04`)** |
| 23 | `client_manager` / `client_learner` reads org-wide support tickets | Live API + Code audit | Own-only | **`200 OK` (`count: 1`) returns all org support tickets** | **FAIL (`D4-MP4-06`)** |
| 24 | Aggregate count leak on `GET /client/folders/:id` | Code audit (`folder.service.js:73-75`) | Scoped count | **Counts unassigned-project children & docs** | **FAIL (`D4-MP4-02`)** |

---

## 10. Live API Verification Results (`http://127.0.0.1:4000/api/consulting`)

Executed strictly read-only against `beaumont_dev` (zero writes/uploads/mutations; all 5 authenticated sessions logged out with `204`):
- **Accounts authenticated:** `super_admin` (`200`), `client_admin` (`200`, ABC Care Home), `client_manager` (`200`, ABC Care Home), `consultant` (`200`), `trainer` (`200`).
- **Cross-Org Targets Identified:** Org A (`4508f37a-5ee8-4617-abaa-f0bc80f05444`) vs Org B (`d86acbd7-c9a4-4f52-b35c-5ca38225f176`, Coffeva); Org B Project (`783ac91c-...`), Org B Doc (`1cbad1e0-...`), Unassigned Org A Project (`27294409-...`).
- **Key Live Results:**
  - Cross-org & unassigned-project IDORs: `ca_get_orgB_proj: 404`, `ca_get_orgB_doc: 404`, `ca_dl_orgB_doc: 404`, `cm_get_unassignedA_proj: 404`, `cm_get_unassignedA_updates: 404`, `cm_get_orgB_proj: 404`, `co_get_unassigned_org: 404`, `co_get_unassigned_org_users: 404`, `tr_get_unassigned_org: 404`.
  - Parameter spoofing & RBAC: `ca_spoof_orgId_docs: 422`, `ca_spoof_org_id_projs: 422`, `ca_spoof_orgId_reports: 422`, `ca_bad_uuid_proj: 422`, `ca_client_activity_report: 403`, `ca_admin_orgs: 403`, `ca_admin_docs: 403`, `cm_compliance_summary: 403`, `cm_compliance_certs: 403`, `cm_assignments: 403`, `co_audit_logs: 403`, `tr_audit_logs: 403`.
  - **Live Confirmed Defects:** `cm_training_certificates: { status: 200, count: 0 }` (`D4-MP4-03`), `cm_training_sessions: { status: 200, count: 1 }` (`D4-MP4-04`), `cm_support_requests: { status: 200, count: 1 }` (`D4-MP4-06`).
  - Direct storage probes: `/api/private-storage/probe.pdf` → `404`; `/private-storage/probe.pdf` → `200 text/html` (SPA fallback, zero file bytes).
  - All 5 sessions logged out cleanly (`{ sa: 204, ca: 204, cm: 204, co: 204, tr: 204 }`).

---

## 11. Frontend Security Verification

Verified via code inspection (`App.jsx`, `routes.js`, `api.js`, `portals.js`, `d4-mp2-api-contracts.test.js`, `d4-mp3-auth-rbac.test.js`, `frontend-security-invariants.test.js`):
- Direct URL navigation resolves through `matchRoute(pathname, user)` after `GET /auth/me` session hydration; unauthorized paths redirect to `defaultRouteForUser(user)`.
- `401` invokes `setUnauthorizedHandler` (clears token/session unless `skipUnauthorizedHook: true`); `403` surfaces permission error without clearing a valid session.
- Client API builders never emit spoofed `organisationId` or `visibility` overrides (verified by `d4-mp2-api-contracts.test.js`, `training-assignments.test.js`, `deliverables-documents.test.js`).
- Zero raw HTML injection (`dangerouslySetInnerHTML`), zero `storageKey` exposure, zero MFA secret/password storage in `localStorage`.
- Interactive Chrome browser QA remains **BLOCKED** by macOS `DevToolsActivePort` `EPERM`.

---

## 12. Automated Test & Regression Execution Results

| Suite / Command | CWD | Passed | Failed | Skipped / Blocked | Notes |
|---|---|---|---|---|---|
| `node --test --test-concurrency=1 tests/tenant-isolation/d4-mp4-cross-organisation-project-isolation.test.js` | `backend/` | **6** | 0 | **3** (Part B BLOCKED) | `682.7ms` (unsandboxed for `supertest` loopback); Part B skipped cleanly: `Database beaumont_test does not exist` |
| `node --test --test-concurrency=1 backend/tests/tenant-isolation/d4-mp4-cross-organisation-project-isolation.test.js` | Repo root | **6** | 0 | **3** (Part B BLOCKED) | `691.9ms` — proves cwd independence |
| `node --test backend/tests/unit/*.test.js` | Repo root | **41** | 0 | 0 | `740.7ms` (unsandboxed for ClamAV loopback) |
| `node --test frontend/tests/*.test.js` | Repo root | **76** | 0 | 0 | `305.0ms` (includes 6 new Stage 2 / Learning Outcomes tests from `7a2d932` + D4-MP2 & D4-MP3 suites) |
| `frontend/node_modules/.bin/vite build frontend --outDir /tmp/d4-mp4-dist --emptyOutDir && rm -rf /tmp/d4-mp4-dist` | Repo root | **PASS** | 0 | 0 | `784ms`, `81 modules transformed`, tracked `frontend/dist/index.html` untouched |
| `npm test` (in `backend/`) & 37 existing DB-backed test files (`27` integration, `7` security, `3` tenant-isolation) | `backend/` | 0 | 0 | **37 files BLOCKED** | Not run: `npm test` runs `prepare-test-db.js` (`prisma migrate deploy`), and isolated `beaumont_test` does not exist on `127.0.0.1:3307` |

---

## 13. New Vulnerabilities Discovered (`D4-MP4-01` – `D4-MP4-07`)

### `D4-MP4-01` — `client_learner` Can Access, Attempt Quizzes & Record Progress on Unassigned Active Courses (Expansion of `D4-02`)
1. **Severity:** **P1 / HIGH**
2. **Owner:** Developer 1
3. **Affected Endpoints:** `GET /client/training/courses`, `GET /client/training/courses/:courseId`, `GET /client/training/courses/:courseId/lessons/:lessonId`, `GET .../materials/:materialId/download`, `POST .../playback-token`, `GET .../quizzes`, `GET /client/training/quizzes/:quizId`, `POST .../quizzes/:quizId/attempts`, `GET .../courses/:courseId/progress`, `POST .../lessons/:lessonId/progress`, `GET .../courses/:courseId/outcomes`, `POST .../outcomes/:outcomeId/progress`
4. **Files & Lines:** `backend/src/modules/consulting/training/training.service.js:87-105`, `training.lms.service.js:444-458, 560, 612, 951-965, 1580`, `training-assignments/assignment.service.js:762-772, 814-832`, `training-outcomes/outcome.service.js:70, 244-269`
5. **Preconditions:** Authenticated `client_learner` with zero (or cancelled) `ct_training_assignments` for an active course `C`.
6. **Reproduction:** Authenticate as `client_learner` and call `GET /api/consulting/client/training/courses`, `GET /api/consulting/client/training/courses/:C`, `POST /api/consulting/client/training/quizzes/:Q/attempts`, or `POST /api/consulting/client/training/courses/:C/lessons/:L/progress`.
7. **Actual Response:** `200` / `201` — returns course/lesson/material/quiz content and records progress/attempts.
8. **Expected Secure Response:** When `req.scope.restrictToSelfTraining === true`, return only courses with an active (`active_key = TRUE`, `status <> 'cancelled'`) assignment for `(organisation_id, user_id)` and return `404 NOT_FOUND` for unassigned/cancelled courses.
9. **Impact:** Learners bypass course allocation controls, access training content not allocated to them, and continue accessing courses after assignment cancellation.
10. **Remediation:** Add a shared `assertLearnerAssignedCourse(scope, courseId)` guard and `EXISTS (SELECT 1 FROM ct_training_assignments ... WHERE active_key = TRUE)` filter for `scope.restrictToSelfTraining` across all 12 client LMS/outcome endpoints.
11. **Test Coverage / Status:** Verified by code audit; **OPEN**.

### `D4-MP4-02` — Aggregate `subfolderCount` & `documentCount` Leakage on `GET /client/folders/:folderId`
1. **Severity:** **P2 / MEDIUM**
2. **Owner:** Developer 3
3. **Affected Endpoint:** `GET /api/consulting/client/folders/:folderId`
4. **Files & Lines:** `backend/src/modules/consulting/folders/folder.service.js:68-78`, `backend/src/modules/consulting/folders/folder.repository.js:69-75`
5. **Preconditions:** Org-wide root folder `F` (`project_id = NULL`) contains a subfolder or shared document linked to unassigned `Project A2`.
6. **Reproduction:** Authenticate as `client_manager` (member of `Project A1` only) and call `GET /api/consulting/client/folders/:F`.
7. **Actual Response:** `subfolderCount` and `documentCount` include items belonging to `Project A2` because `countChildren()` and `countDocuments()` do not apply `visibleFolderFilter(scope)` / `visibleDocumentFilter(scope)`.
8. **Expected Secure Response:** Counts reflect strictly items visible within `req.scope`.
9. **Impact:** Existence and volume of unassigned-project folders/documents leak to project-restricted managers.
10. **Remediation:** Pass `scope` into `repo.countChildren(null, row.id, scope)` and `repo.countDocuments(null, row.id, scope)` and filter using `visibleFolderFilter(scope)` / `visibleDocumentFilter(scope)`.
11. **Test Coverage / Status:** Verified by code audit; **OPEN**.

### `D4-MP4-03` — `client_manager` Bypasses Compliance Restriction via `GET /client/training/certificates`
1. **Severity:** **P1 / HIGH**
2. **Owner:** Developer 1
3. **Affected Endpoint:** `GET /api/consulting/client/training/certificates`
4. **Files & Lines:** `backend/src/modules/consulting/training/training.routes.js:387-389`, `backend/src/modules/consulting/training/training.service.js:587-611`
5. **Preconditions:** Authenticated `client_manager` (`restrictToProjectMembership: true`, `restrictToSelfTraining: false`).
6. **Reproduction:** Call `GET /api/consulting/client/training/compliance/certificates` (returns `403`), then call `GET /api/consulting/client/training/certificates`.
7. **Actual Response:** **Live reproduced:** `200 OK` — SQL filters only `c.organisation_id = orgId` (no `c.user_id` restriction because `restrictToSelfTraining` is `false`), exposing every organisation employee's certificate number, holder name, course, expiry, and status.
8. **Expected Secure Response:** Either enforce `denyProjectScopedCompliance` (`403`) or restrict `client_manager` to `c.user_id = scope.clientUserId` (own certificates only).
9. **Impact:** Project-restricted managers bypass `denyProjectScopedCompliance` and read org-wide employee training/certification PII.
10. **Remediation:** Apply `c.user_id = scope.clientUserId` whenever `scope.restrictToSelfTraining || scope.restrictToProjectMembership` (or guard with `denyProjectScoped`).
11. **Test Coverage / Status:** Verified by code audit + **live reproduced on `127.0.0.1:4000`**; **OPEN**.

### `D4-MP4-04` — Project-Restricted `client_manager` Can Read Org-Wide Training Sessions & Colleague Attendee Bookings
1. **Severity:** **P2 / MEDIUM**
2. **Owner:** Developer 1
3. **Affected Endpoints:** `GET /api/consulting/client/training/sessions`, `GET /api/consulting/client/training/sessions/:sessionId`
4. **Files & Lines:** `backend/src/modules/consulting/training/training.repository.js:21-29`, `backend/src/modules/consulting/training/training.service.js:244-260`
5. **Preconditions:** Authenticated `client_manager` in an organisation with scheduled training sessions and bookings for other employees.
6. **Reproduction:** Call `GET /api/consulting/client/training/sessions` and `GET /api/consulting/client/training/sessions/:sessionId`.
7. **Actual Response:** **Live reproduced:** `200 OK` (`count: 1`) — `getSession` passes `onlyUserId: scope.restrictToSelfTraining ? scope.clientUserId : null`, returning all colleagues' `attendeeName`, `attendeeEmail`, attendance, and certificate numbers.
8. **Expected Secure Response:** Restrict `client_manager` bookings to own `user_id` (same as `client_learner`) or deny org-wide session rosters for project-restricted roles.
9. **Impact:** Exposure of organisation-wide employee emails, attendance, and certificate details to project-restricted managers.
10. **Remediation:** Scope `visibleSessionFilter` and `listBookingsForSession` `onlyUserId` for `scope.restrictToProjectMembership` as well as `scope.restrictToSelfTraining`.
11. **Test Coverage / Status:** Verified by code audit + **live reproduced on `127.0.0.1:4000`**; **OPEN**.

### `D4-MP4-05` — Learning Outcomes `courseId` Filter Bypass & Unverified Learner Self-Achievement on Unassigned Courses
1. **Severity:** **P2 / MEDIUM**
2. **Owner:** Developer 1
3. **Affected Endpoints:** `GET /api/consulting/client/training/my-outcomes?courseId=:id`, `POST /api/consulting/client/training/courses/:courseId/outcomes/:outcomeId/progress`
4. **Files & Lines:** `backend/src/modules/consulting/training-outcomes/outcome.service.js:187-273`, `outcome.routes.js:107-131`
5. **Preconditions:** Active course `C` with active outcomes; learner has no assignment for `C`.
6. **Reproduction:** Call `GET /api/consulting/client/training/my-outcomes?courseId=:C` or `POST /api/consulting/client/training/courses/:C/outcomes/:O/progress` with `{ "status": "achieved" }`.
7. **Actual Response:** Returns outcomes for unassigned course `C` and writes `ct_learner_outcome_progress` with `status = 'achieved'`.
8. **Expected Secure Response:** Require an active non-cancelled assignment for `(organisationId, userId, courseId)` before reading/recording learner outcome progress, and verify whether learner self-marking `'achieved'` is intended vs assessor-only.
9. **Impact:** Learners can fabricate outcome achievement records on unassigned courses.
10. **Remediation:** Enforce active assignment check inside both `getLearnerOutcomes` (even when `courseId` is supplied) and `upsertOutcomeProgress` when `assessedBy === null`.
11. **Test Coverage / Status:** Verified by code audit; **OPEN**.

### `D4-MP4-06` — `client_learner` & `client_manager` Can Read and Reply to All Organisation Support Tickets
1. **Severity:** **P2 / MEDIUM**
2. **Owner:** Developer 1
3. **Affected Endpoints:** `GET /api/consulting/client/support/requests`, `GET /api/consulting/client/support/requests/:id`, `POST /api/consulting/client/support/requests/:id/replies`
4. **Files & Lines:** `backend/src/modules/consulting/support/support.repository.js:10-13`, `support.routes.js:34-49`
5. **Preconditions:** `client_admin` submits a support ticket containing sensitive org/billing/HR context; `client_learner` or `client_manager` belongs to the same organisation.
6. **Reproduction:** Authenticate as `client_manager` (or `client_learner`) and call `GET /api/consulting/client/support/requests`.
7. **Actual Response:** **Live reproduced as `client_manager`:** `200 OK` (`count: 1`) — returns all organisation tickets because `visibleRequestFilter` checks only `orgScope(scope, 'sr.organisation_id')`.
8. **Expected Secure Response:** Restrict `client_learner` (and optionally `client_manager`) to `sr.created_by = scope.clientUserId`.
9. **Impact:** Individual learners and project-scoped managers can read and post replies to private executive/admin support tickets.
10. **Remediation:** Add `scope.restrictToSelfTraining || scope.restrictToProjectMembership ? sql\`sr.created_by = ${scope.clientUserId}\` : empty` to `visibleRequestFilter`.
11. **Test Coverage / Status:** Verified by code audit + **live reproduced on `127.0.0.1:4000`**; **OPEN**.

### `D4-MP4-07` — `GET /admin/audit-logs` Missing `orgScope` Defence-in-Depth Guard
1. **Severity:** **P2 / MEDIUM**
2. **Owner:** Developer 1
3. **Affected Endpoint:** `GET /api/consulting/admin/audit-logs`
4. **Files & Lines:** `backend/src/modules/consulting/index.js:250-269`
5. **Preconditions:** `super_admin` assigns `audit.read` to `consultant` or `trainer` via `PUT /api/consulting/admin/roles-permissions`.
6. **Reproduction:** Grant `audit.read` to `consultant`, then call `GET /api/consulting/admin/audit-logs`.
7. **Actual Response:** Query filter omits `orgScope(req.scope, 'a.organisation_id')`, returning audit rows for all organisations (including unassigned ones).
8. **Expected Secure Response:** Apply `orgScope(req.scope, 'a.organisation_id')` so org-scoped staff roles can never read audit logs outside their assigned organisations.
9. **Impact:** Cross-organisation audit log disclosure if dynamic RBAC grants `audit.read` to non-global staff roles.
10. **Remediation:** Add `orgScope(req.scope, 'a.organisation_id')` to `filter` in `index.js:253` (no-op for `super_admin`/`admin` whose scope is `{ all: true }`).
11. **Test Coverage / Status:** Verified by code audit; **OPEN**.

---

## 14. Previous Findings Status (`D4-01` through `D4-16`)

| ID | Severity | Owner | Status at `7a2d932` | Notes |
|---|---|---|---|---|
| **D4-01** | **P0** | D2 | **OPEN** | `ProjectsPage.jsx:163-245, 631-715` merge corruption `ReferenceError` crash. |
| **D4-02** | **P1 / HIGH** | D1 | **OPEN** | Expanded & confirmed across 12 LMS/outcome endpoints as `D4-MP4-01`. |
| **D4-03** | **P0** | D1 / Ops | **OPEN** | `beaumont_dev` still has pending migrations (`15/19`+) and stale `ct_settings` RBAC override. |
| **D4-04** | **P1** | D2 | **OPEN** | 17 undefined CSS classes, 4 undefined CSS tokens, hardcoded HEX, dup `@media`. |
| **D4-05** | **P1** | D2 | **OPEN** | 4 pre-existing D2 frontend tests still fail with `ENOENT` from `frontend/` cwd. |
| **D4-06 / C4-04** | **P2** | D1 | **RESOLVED IN CODE (`43f9d29`)** | `client.dashboard` restored in `backend/src/core/middleware/authorize.js` for all 5 client roles (`beaumont_dev` still needs `ct_settings` reset per `D4-03`). |
| **D4-07 / C4-05** | **P2** | D1 | **OPEN** | `certificate.routes.js:15-17` still uses `Cache-Control: no-store` (not `private, no-store`) and bypasses `storage.buildContentDisposition`. |
| **D4-08** | **P2** | D2 | **OPEN** | `ClientOrganisationPage.jsx:16-21` omits `client_learner` from invite dropdown. |
| **D4-09** | **P3** | D2 | **OPEN** | Unused `LearnerDashboardPanel.jsx`. |
| **D4-10** | **P3** | D2 | **OPEN** | `frontend/src/portals.js:47` still sets `LEARNER.backendReady: false`. |
| **D4-11** | **P2** | D1 | **RESOLVED IN CODE (`43f9d29`)** | `authorize.js` now matches `ROLE_PERMISSIONS.md` for `client.dashboard`. |
| **D4-12** | **P2** | D2 | **OPEN** | `App.jsx:64-71` `DEMO_ACCOUNTS` omits `Client Learner` & shows non-learner buttons on `/learner/login`. |
| **D4-13** | **P3** | D2 | **OPEN** | `/learner/login` shares `POST /auth/login` without role-type guidance/restriction. |
| **D4-14** | **P3** | D2 | **OPEN** | Dead `mfaPendingToken` state in `App.jsx:144`. |
| **D4-15 / C4-06** | **P3** | D1 | **OPEN** | Auth response envelope doc drift in `API_CONTRACTS.md:12`. |
| **D4-16** | **P1 (Ops)** | D1 / Ops | **OPEN** | `learner@abc-care.demo.test` still unseeded on `beaumont_dev`. |

---

## 15. Developer Remediation Handoffs

- **Developer 1 (Backend — Priority P1):** Fix `D4-MP4-01` (`D4-02`, learner unassigned course access across 12 endpoints), `D4-MP4-03` (`GET /client/training/certificates` bypass for `client_manager`), `D4-MP4-04` (session roster exposure to `client_manager`), `D4-MP4-05` (learning outcomes assignment guard), `D4-MP4-06` (support ticket self-scoping for `client_learner`/`client_manager`), `D4-MP4-07` (`orgScope` on `/admin/audit-logs`), and `D4-07` (`certificate.routes.js` download headers).
- **Developer 2 (Frontend — Priority P0):** Fix `D4-01` (`ProjectsPage.jsx` crash), `D4-04` (CSS classes/tokens), `D4-05` (cwd-sensitive D2 tests), `D4-08`, `D4-09`, `D4-10`, `D4-12`, `D4-13`, `D4-14`.
- **Developer 3 (Documents & Folders — Priority P2):** Fix `D4-MP4-02` (`folder.repository.js` `countChildren`/`countDocuments` scope filtering for `client_manager`).
- **Ops / Environment (Priority P0/P1):** Create isolated `beaumont_test` database and run `npm test` (37 DB-backed backend suites + D4-MP4 Part B); apply pending Prisma migrations + clear stale `ct_settings` `rbac.role_permissions` + run `npm run db:seed` on `beaumont_dev` (`D4-03`, `D4-16`); run interactive Chrome E2E QA outside the restricted `DevToolsActivePort` environment.

---

## 16. Production-Readiness Assessment & Final Decision

- **Final Decision:** **FAIL — Security vulnerabilities remain**
- **Production Ready:** **NO**
- **Rationale:** Confirmed high-severity isolation gaps (`D4-MP4-01`/`D4-02` learner unassigned-course access, `D4-MP4-03` `client_manager` org-wide certificate bypass) plus medium-severity leakage (`D4-MP4-02`, `D4-MP4-04`, `D4-MP4-05`, `D4-MP4-06`, `D4-MP4-07`), P0 frontend crash (`D4-01`), and unexecuted DB-backed/browser QA (`beaumont_test` not provisioned; Chrome `EPERM`) block production sign-off.

---

## 17. Exact Files Created / Modified & Final Git State

- **Files Created (Strictly Additive — D4-Owned):**
  1. `backend/tests/tenant-isolation/d4-mp4-cross-organisation-project-isolation.test.js`
  2. `docs/consulting-portal/DEVELOPER_4_MP4_CROSS_ORGANISATION_PROJECT_ISOLATION_REPORT.md`
- **Existing Files Modified by D4-MP4:** **0** (all 11 pre-existing uncommitted local modifications preserved verbatim; zero D1/D2/D3 files touched).
- **Migrations / Seeds / Shared DB Mutations Executed:** **None**.
- **Dependencies Changed:** **None**.
- **Temporary Resources:** `/tmp/d4-mp4-dist` and `os.tmpdir()/beaumont-d4-mp4-storage-*` verified removed.
- **Git Branch / HEAD:** `main` @ `7a2d932` (zero commits, pushes, stashes, or resets executed).
