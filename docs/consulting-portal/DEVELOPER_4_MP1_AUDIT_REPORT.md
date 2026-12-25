# Developer 4 — D4-MP1 Complete Existing Project Audit & Test Planning Report

**Date:** 25 December 2026  
**Role:** Developer 4 (Audit-Only — zero existing files modified)  
**Repository Branch / HEAD:** `main` @ `2641794` *(synced with `origin/main`; includes D1-MP1–MP13, D2-MP1–MP11 + `2872f55`–`2641794`, D3-MP1–MP7)*  
**Pre-existing Local Changes Preserved (untouched):** `backend/package.json`, `backend/package-lock.json`, `backend/src/core/mail/index.js`, `backend/src/core/mail/templates.js`, `backend/src/modules/consulting/settings/settings.service.js`, `backend/src/modules/consulting/support/help-articles.json`, `backend/tests/integration/settings-support.test.js`, `frontend/.env`, `frontend/index.html`, `frontend/src/components/MfaSecurityPage.jsx`, `frontend/src/components/SettingsSupportPage.jsx` *(plus `.DS_Store` & `frontend/dist.zip`)*.

---

## 1. Executive Summary

The repository has substantial backend depth (22 consulting modules, 19 Prisma migrations, D1-MP10 assignments/compliance engine, D1-MP11 branded PDF/QR certificates/email ledger/DB-locked jobs, D1-MP13 learning outcomes) and a broad React 19 + Vite frontend, including newly merged Stage 1 **Course Builder** (units & lessons), **Training Assignments**, **Learner Dashboard**, **Deliverable Files**, and **Project Members** panels (`2872f55`–`2641794`).

However, **the application is NOT production-ready and currently contains one P0 runtime crash** in the consulting portal:

1. **P0 Runtime Crash (`ProjectsPage.jsx`):** Bad merge splices placed `ProjectDetail` JSX (referencing undefined variables `deliverableStatusFilter`, `deliverablesState`, `canViewMembers`, `p`, `projectId`, etc.) directly inside `ProjectsPage()` (lines 163–245) and duplicated it inside `ProjectDetail()` (lines 631–715). `vite build` succeeds, but opening `/projects` crashes immediately with a `ReferenceError`.
2. **P0 Security / Business-Rule Gap (Unassigned Course Access):** `training.service.js` (`listCourses`, `getCourseDetail`) and `training.lms.service.js` (`getClientLesson`, `startAttempt`) do **not** restrict `client_learner` accounts to their assigned courses. Any learner can browse, open, and attempt unassigned active courses.
3. **P0 Environment / DB Drift:** Local `beaumont_dev` (`127.0.0.1:3307`) is at **15 / 19** applied migrations (4 pending, including `ct_training_assignments_compliance`, `ct_d1_mp11_pdf_emails_jobs`, and `ct_learning_outcomes`), and prior checks detected a stale `rbac.role_permissions` row in `ct_settings`.
4. **Critical Missing Requirements:**
   - **No Homework / Assignment Submission Portal** (file/work submissions & trainer review) — `ct_training_assignments` is course *allocation/enrollment* only.
   - **Course Builder Stage 2+ missing** in frontend: no UI for course learning outcomes (D1-MP13), lesson text/material/video uploads, quizzes/questions authoring, or short-answer manual grading.
   - **No 2D Organisation Training Matrix UI** (employee × course grid); backend exposes list/rollup endpoints (`overview`, `learners`, `courses`, `certificate-expiry`, `reminders`), and frontend `TrainingAssignments.jsx` only consumes assignment CRUD + learner picker.
   - **17 undefined CSS classes** (including `.modal-backdrop`, `.modal-card`, `.modal-header`, `.modal-body`, `.icon-button`) break modal overlays in `DeliverableFiles.jsx`, `LearnerDashboard.jsx`, and `TrainingAssignments.jsx`.
5. **Recent Auth Regression (`d46de6f`):** `authorize.js` removed `'client.dashboard'` from all 5 client roles, leaving backend route `GET /api/consulting/client/dashboard` orphaned (`403` for all clients).

---

## 2. Requirement-by-Requirement Implementation Status

Status legend: **PASS** (tested & working) · **PARTIAL** (partially implemented) · **FAIL** (tested & broken) · **MISSING** (not implemented) · **BLOCKED** (cannot verify due to DB/env/host constraints).

### A. Consulting Client Portal

| # | Requirement | Status | Evidence & Gaps |
|---|---|---|---|
| A1 | Separate client login | **PARTIAL** | Unified login screen at `/` handles staff & clients with strict role-based redirects; `/learner/login` exists as a themed entry (`App.jsx:275,382`), but **no dedicated `/client/login`** route exists. |
| A2 | Clients access ONLY org-assigned projects | **PARTIAL** | Backend `project.repository.js:12-18` enforces `orgScope` + `restrictToProjectMembership` for `client_manager`. Frontend `ProjectsPage.jsx` **currently crashes on `/projects`** (P0 merge defect). |
| A3 | Never see other orgs, clients, or projects | **BLOCKED** | Static code enforces `orgScope` + `404` concealment across repositories, and cross-tenant suites exist (`tests/tenant-isolation/*`). Integration DB tests **not executed** in this read-only audit. |
| A4 | Organisation-level document uploads & downloads | **PARTIAL** | Backend `document.routes.js` & `folder.routes.js` implemented with strict auth/attachment headers & AV hooks; `DocumentsPage.jsx` supports org-level folder tree & upload. Prior live test saw `404` on first client doc download in `beaumont_dev`. |
| A5 | Project-level document uploads & downloads | **FAIL** | Backend & `DocumentsPage.jsx` support `projectId` linking/filtering (`ea8a5a3`), and `ProjectDetail` added inline project-doc upload/download — **broken at runtime by `ProjectsPage.jsx` merge corruption** (lines 631–715 split `<div className="form-grid-3">` from Visibility select). |
| A6 | Project-specific deliverables under respective projects | **FAIL** | Backend `deliverable.routes.js` + `DeliverableFiles.jsx` exist, and `ProjectDetail` renders project deliverables — **duplicated & corrupted in `ProjectsPage.jsx`** (lines 163–245 & 631–715); `DeliverableFiles.jsx` version-history modal uses undefined `.modal-backdrop` CSS. |
| A7 | Secure org & project-level data isolation | **PARTIAL** | Strong static architecture (`orgScope`, `visibleProjectFilter`, `visibleDocumentFilter`, `denyProjectScoped`); **blocked** from full verification because 37 integration/security/isolation test files were not run on a test DB. |
| A8 | Clients cannot access internal admin dashboards | **PASS** | Verified in `routes-and-permissions.test.js` (`58/58` frontend unit tests PASS from repo root) and `authorize.js` (`client roles hold only client.* permissions` unit test PASS in `backend/tests/unit`). Backend mounts `/admin` and `/client` separately behind `requireUserType`. |

### B. Learner Login & Learning Management System (LMS)

| # | Requirement | Status | Evidence & Gaps |
|---|---|---|---|
| B1 | Separate learner login | **PARTIAL** | Dedicated `/learner/login` UI route added in `App.jsx:382-386` with toggle back to standard login; posts to shared `POST /auth/login`. Note `portals.js:47` still falsely flags `LEARNER.backendReady: false`. |
| B2 | Individual student accounts | **PARTIAL** | `client_learner` role supported in `authorize.js`, `OrganisationUsersSection.jsx:10`, and `seed.js:31-48` (`learner@abc-care.demo.test`). **Missing** from `ClientOrganisationPage.jsx:16-21` (`CLIENT_ROLES` omits `client_learner`), so client admins cannot invite learners. |
| B3 | Admin/manager allocate courses to individual students | **PARTIAL** | Full backend D1-MP10 CRUD in `assignment.routes.js` + frontend `TrainingAssignments.jsx` (create/edit/cancel/bulk). **Blocked** in local DB by pending migration `20261224120000_ct_training_assignments_compliance` and undefined modal CSS classes. |
| B4 | Course builder (title, desc, outcomes, units/modules, videos/materials, doc uploads) | **PARTIAL** | **Stage 1 only:** `CourseBuilderPage.jsx` creates/edits/reorders/publishes/deletes **units & lessons** (title, description, contentType, externalUrl, duration). **Missing UI:** D1-MP13 **learning outcomes** (`outcome.routes.js`), **lesson text content**, **document/video material uploads** (`.../materials/upload`), and **quiz/question builder**. |
| B5 | Students access ONLY their assigned courses | **FAIL** | **Security/RBAC defect:** `training.service.js:87-105` (`listCourses`, `getCourseDetail`) and `training.lms.service.js:444-458, 951-963` (`getClientLesson`, `startAttempt`) **do not check `ct_training_assignments`** or `scope.restrictToSelfTraining`. Learners can access and attempt any active course. |
| B6 | Online quizzes and assessments | **PARTIAL** | Backend full quiz engine + manual grading (D1-MP5/MP9); frontend `CourseLmsViewer.jsx` runs quizzes with `idempotencyKey`, submit lock, countdown, and attempt history. **Missing UI:** quiz/question authoring and short-answer manual grading. Live DB migration `20261224100000` pending. |
| B7 | Assignment submission portal | **MISSING** | Zero homework/file-upload submission tables, routes, or UI exist anywhere in the repo. `ct_training_assignments` only tracks course *allocations/enrollments* (completion via session/quiz/lessons). |
| B8 | Individual training records | **PARTIAL** | Backend D1-MP10 (`my-dashboard`, `my-assignments`, `courses/:id/progress`) + D1-MP13 (`my-outcomes`). Frontend `LearnerDashboard.jsx` & `TrainingPage.jsx` + `CourseLmsViewer.jsx` (lesson progress) wired; **learning outcomes** UI not wired. **Blocked** by 4 pending migrations & undefined modal CSS. |
| B9 | Certificates and expiry tracking | **PARTIAL** | Backend D1-MP6/MP11 (`certificate.routes.js`, `certificate.pdf.js`, `certificate.qr.js`, public `/verify/certificates/:code`). Frontend `CertificateCompliancePanel`, `CertificateDetailModal` (staff + learner PDF), and `VerifyCertificatePage.jsx` wired. **Blocked** by pending migration `20261224150000`. Note `certificate.routes.js:17` dropped `private` from `Cache-Control`. |
| B10 | Automatic renewal reminders | **PARTIAL** | Backend DB-locked cron jobs (`jobs/scheduler.js`, `certificate.reminders.js`, `assignment.reminders.js`, `email-delivery.service.js`, branded templates) implemented. **Blocked** in local env: no `CRON_*`, `MAIL_*`, `SMTP_*`, or reminder env flags configured, and migrations pending. |

### C. Organisation Training Matrix

| # | Requirement | Status | Evidence & Gaps |
|---|---|---|---|
| C1 | Separate training matrix per organisation | **PARTIAL** | Backend compliance engine (`assignment.compliance.js`) scopes every query by `orgScope`. **No 2D employee × course matrix endpoint or frontend grid** exists yet. |
| C2 | Course completion tracking per employee | **PARTIAL** | Backend `GET /{admin\|client}/training-compliance/learners` & `/:userId` exist; frontend `TrainingAssignments.jsx` calls `learners` only as a picker (not a full employee matrix view). |
| C3 | Identify completed and outstanding courses | **PARTIAL** | Computed by `assignment.compliance.js` (`completed`, `completedValid`, `expired`, `in_progress`, `not_started`, `overdue`). Frontend compliance UI currently renders **certificate** statuses only (`CertificateCompliancePanel`), not assignment compliance rollups. |
| C4 | Identify overdue and upcoming training | **PARTIAL** | Backend D1-MP10 `overview`, `certificate-expiry`, `reminders` exist; frontend `LearnerDashboard.jsx` shows learner upcoming/overdue items, but manager **assignment overdue/upcoming rollup panel** is not wired. |
| C5 | Track individual employee progress | **PARTIAL** | Backend `learnerRecord(scope, userId)` + `outcome.service.js` exist; no dedicated manager drill-down UI for an employee's full course + quiz + outcome + cert record. |
| C6 | Organisation-level compliance reporting | **PARTIAL** | Certificate compliance summary/register + attendance/certificate report endpoints exist. Assignment-level `compliance/overview`, `/learners`, `/courses`, `/certificate-expiry`, `/reminders` are **not wired** in frontend. |
| C7 | Export reports where supported | **PASS (backend unit/prior live) / PARTIAL (assignment matrix)** | CSV/XLSX/PDF exports verified in prior live checks (`200`) for `training-attendance` & `training-certificates`. **No export endpoint** for the new D1-MP10 assignment/compliance matrix yet. |

### D. Manager & Admin Functionality

| # | Requirement | Status | Evidence & Gaps |
|---|---|---|---|
| D1 | Manage organisations | **PARTIAL** | Full CRUD + archive + logo upload/delete wired in `App.jsx` & `OrganisationLogoCard.jsx`. Integration tests not re-run in this read-only audit. |
| D2 | Allocate projects to organisations | **FAIL (UI crash)** | Backend `POST /admin/organisations/:orgId/projects` & `PUT /admin/projects/:projectId/members` exist; `ProjectsPage.jsx` currently crashes on `/projects` due to merge corruption. |
| D3 | Upload documents at org and project levels | **PARTIAL** | Org-level works in `DocumentsPage.jsx` (with folder-project linking). Inline project-level upload inside `ProjectDetail` is broken by `ProjectsPage.jsx` merge corruption (lines 631–715). |
| D4 | Manage project deliverables | **PARTIAL** | `DeliverablesPage.jsx` + `DeliverableFiles.jsx` handle deliverables, versions & attachments; `DeliverableFiles.jsx` modal CSS (`.modal-backdrop`, `.modal-card`) is undefined and `ProjectsPage.jsx` duplicates deliverables twice. |
| D5 | Create and manage courses | **PARTIAL** | Basic course CRUD + Stage 1 units/lessons builder (`CourseBuilderPage.jsx`) exist. Missing UI for outcomes, lesson text/file/video uploads, quizzes/questions, and manual short-answer grading. |
| D6 | Allocate courses to individual learners | **PARTIAL** | `TrainingAssignments.jsx` + `assignment.routes.js` implemented (single, multi, all-eligible, edit, cancel, history). Blocked by pending migration `20261224120000` & undefined modal CSS. |
| D7 | Review assignment submissions | **MISSING** | No homework/submission upload or trainer review portal exists (only quiz short-answer manual grading endpoint `POST /admin/quiz-attempts/:attemptId/grade`, which has no frontend UI). |
| D8 | Monitor training compliance | **PARTIAL** | `CertificateCompliancePanel` works for certificates; manager UI lacks D1-MP10 assignment compliance overview, learner rollups, email-delivery ledger, and cron job monitor. |
| D9 | Generate reports | **PASS (existing 7 report types)** | `ReportsPage.jsx` + `report.routes.js` support 7 report types across JSON/CSV/XLSX/PDF (prior live checks `200`). New D1-MP10/MP13 exports not yet added. |

### E. Responsive Design

| Viewport Range | Static CSS Status | Live Browser QA Status |
|---|---|---|
| Mobile (`320px–767px`) | **PARTIAL** — breakpoints exist (`767, 720, 640, 480`), **but 17 undefined CSS classes + 2 dup `@media` blocks + undefined tokens** degrade new components/modals. | **BLOCKED** — macOS `EPERM` reading Chrome `DevToolsActivePort`. |
| Tablet (`768px–1023px`) | **PARTIAL** — breakpoints exist (`960, 900, 860`, landscape). `max-width: 860px` duplicated at lines 3093 & 4722. | **BLOCKED** — same Chrome `EPERM`. |
| Desktop (`1024px–1920px+`) | **PARTIAL** — breakpoints exist (`1280, 1120, 1023`). New `.builder-grid` & `.inset-panel` exist, but `.modal-backdrop`/`.form-grid`/`.field-group` missing. | **BLOCKED** — same Chrome `EPERM`. |

---

## 3. Existing Files & Components Responsible per Feature

- **Auth & Roles:** `backend/src/modules/consulting/auth/auth.routes.js`, `backend/src/core/middleware/{authenticate,authorize}.js`, `frontend/src/App.jsx`, `frontend/src/routes.js`, `frontend/src/portals.js`, `frontend/src/components/{MfaSecurityPage,RolesPermissionsPage,ForgotPasswordPage,ResetPasswordPage,AcceptInvitePage}.jsx`
- **Organisations & Users:** `backend/src/modules/consulting/{organisations,memberships,staff}/`, `frontend/src/components/{ClientOrganisationPage,OrganisationUsersSection,OrganisationLogoCard,StaffManagement,StaffAssignmentsSection}.jsx`
- **Projects & Deliverables:** `backend/src/modules/consulting/{projects,deliverables}/`, `frontend/src/components/{ProjectsPage,ProjectMembersPanel,DeliverablesPage,DeliverableFiles}.jsx`, `frontend/src/{projectMembersUtils,documentLinkUtils}.js`
- **Documents & Folders:** `backend/src/modules/consulting/{documents,folders,document-reviews}/`, `backend/src/config/{storage,antivirus}.js`, `frontend/src/components/DocumentsPage.jsx`
- **LMS, Course Builder & Outcomes:** `backend/src/modules/consulting/{training,training-outcomes}/`, `frontend/src/components/{TrainingPage,CourseLmsViewer}.jsx`, `frontend/src/components/course-builder/{CourseBuilderPage,CourseBuilderUnitsPanel,CourseBuilderLessonsPanel,courseBuilderUtils}.js`, `frontend/src/lmsUtils.js`
- **Assignments & Learner Dashboard:** `backend/src/modules/consulting/training-assignments/`, `frontend/src/components/{TrainingAssignments,LearnerDashboard,LearnerDashboardPanel*}.jsx` *(`*LearnerDashboardPanel.jsx` is **unused/orphaned**)*, `frontend/src/{trainingAssignmentsUtils,learnerDashboardUtils}.js`
- **Certificates, Reminders & Jobs:** `backend/src/modules/consulting/{certificates,jobs,notifications}/`, `backend/src/core/mail/{index,templates,smtp.transport}.js`, `frontend/src/components/{TrainingLifecycleViews,VerifyCertificatePage,NotificationsPanel}.jsx`, `frontend/src/trainingRecordsUtils.js`
- **Reports, Settings, Support & Audit:** `backend/src/modules/consulting/{reports,settings,support,dashboard}/`, `frontend/src/components/{ReportsPage,SettingsSupportPage,ManagerTrainingViews}.jsx`

---

## 4. Frontend / Backend / Database Integration Status

- **Fully wired (code-level):** Organisations, Staff, Roles & Permissions, Projects/Milestones/Updates/Tasks *(blocked by `ProjectsPage.jsx` merge bug)*, Deliverables & Files *(blocked by missing modal CSS)*, Documents & Folders, Actions, Meetings, Messages, Notifications, Support, Settings, Audit Logs, Reports (7 types), Basic Course/Session CRUD, Quiz Runner, Lesson Progress POST, Certificate Lifecycle & Public Verify, Staff/Learner Certificate PDF Download, Training Assignments CRUD, Learner Dashboard, Course Builder Stage 1 (units & lessons).
- **Backend exists, Frontend NOT wired yet:**
  - D1-MP9: `POST .../materials/:materialId/playback-token` & `GET /playback/:token` (private byte-range video), `POST /admin/quiz-attempts/:attemptId/grade` (short-answer manual grading), lesson material upload/link/delete (`.../materials/upload`), quiz/question authoring CRUD.
  - D1-MP10: `GET /{admin|client}/training-compliance/{overview,courses,certificate-expiry,reminders}` and `GET /{admin|client}/training-compliance/learners/:userId`.
  - D1-MP11: `GET /{admin|client}/training-compliance/{email-deliveries,email-deliveries/failed,notifications-summary}`, `POST /admin/training-compliance/email-deliveries/:id/retry`, `GET/POST /admin/training-compliance/jobs*`, `GET /admin/certificates/:id/pdf-status`, `POST /admin/certificates/:id/pdf/retry`.
  - D1-MP13: All 10 routes in `training-outcomes/outcome.routes.js`.
- **Database drift (`beaumont_dev` on `127.0.0.1:3307`):** **15 / 19** migrations applied. Pending:
  1. `20261224100000_ct_lms_quiz_lesson_type`
  2. `20261224120000_ct_training_assignments_compliance`
  3. `20261224150000_ct_d1_mp11_pdf_emails_jobs`
  4. `20261225100000_ct_learning_outcomes`
- **Orphaned Backend Route:** `GET /api/consulting/client/dashboard` (`modules/consulting/index.js:271`) still requires `'client.dashboard'`, which was removed from all 5 client roles in `authorize.js` (`d46de6f`).
- **Orphaned Frontend Component:** `frontend/src/components/LearnerDashboardPanel.jsx` (370 lines) is never imported anywhere; `TrainingPage.jsx` uses `LearnerDashboard.jsx`.

---

## 5. Security Audit Findings

| Severity | Finding | Location |
|---|---|---|
| **HIGH** | **Learners can access & attempt unassigned active courses** — `listCourses`, `getCourseDetail`, `getClientLesson`, and `startAttempt` do not enforce `ct_training_assignments` membership for `client_learner`. | `backend/src/modules/consulting/training/training.service.js:87-105`, `training.lms.service.js:444-458,951-963` |
| **HIGH** | **Stale `rbac.role_permissions` override in DB** *(prior live evidence on `beaumont_dev`)* strips D1-MP6/D1-MP10 permissions from defaults on server startup; `loadRolePermissionsFromDb()` replaces rather than merges defaults. | `backend/src/core/middleware/authorize.js:166-178` |
| **MEDIUM** | **Certificate PDF download header weakened** in `d46de6f` from `Cache-Control: private, no-store` to `no-store`, and `storage.buildContentDisposition(safeFilename)` replaced with raw template literal. | `backend/src/modules/consulting/certificates/certificate.routes.js:16-17` |
| **MEDIUM** | **`VITE_DEMO_MODE=true` enabled in `frontend/.env`** (must be disabled for production builds). | `frontend/.env` |
| **LOW** | **Missing `client_learner` in `ClientOrganisationPage.jsx` invite dropdown** creates role-management inconsistency vs `OrganisationUsersSection.jsx` (not a privilege escalation). | `frontend/src/components/ClientOrganisationPage.jsx:16-21` |
| **PASS** | Zero `dangerouslySetInnerHTML`, `.innerHTML`, `eval(`, `javascript:` URIs, `storageKey`, private path strings, `console.*`, or unsafe `target="_blank"` across all `56` JS/JSX files (`secHits: []`). Strong `orgScope`, `visibleProjectFilter`, `visibleDocumentFilter`, and `denyProjectScoped` middleware patterns. | `frontend/src/**`, `backend/src/modules/consulting/**` |

---

## 6. Test Execution Results

| Suite / Command | Result | Details |
|---|---|---|
| `node --test frontend/tests/*.test.js` *(repo root cwd)* | **PASS (58 / 58)** | `0` fail, `0` skipped, `193.89 ms` |
| `cd frontend && node --test tests/*.test.js` *(frontend cwd)* | **FAIL (54 / 58)** | `4` `ENOENT` failures — 4 new tests hardcode `path.resolve("frontend/src/...")` instead of `import.meta.dirname` (`deliverable-files-and-folders`, `learner-dashboard`, `project-portal`, `training-assignments`). |
| `node --test backend/tests/unit/*.test.js` | **PASS (41 / 41)** | `40/41` inside sandbox (`ClamAVScanner` hit sandbox TCP `EPERM`); re-run unsandboxed passed `4/4` (`566.56 ms`). |
| `npm run migrate:status` *(read-only)* | **DRIFT (15 / 19)** | Connected to `beaumont_dev` (`127.0.0.1:3307`); 4 pending migrations listed above. |
| `backend/tests/{integration,security,tenant-isolation}/*` (`37` files) | **BLOCKED** | Not executed — strict read-only audit prohibits running `prepare-test-db.js` or database writes. |
| Live Browser Responsive QA (`320–1920px+`) | **BLOCKED** | macOS host `EPERM` on Chrome `DevToolsActivePort` (no screenshot QA claimed). |

---

## 7. Production Build Status

- Command: `frontend/node_modules/.bin/vite build frontend --outDir /tmp/d4-mp1-dist --emptyOutDir` *(isolated in `/tmp` so tracked `frontend/dist/index.html` stayed untouched; `/tmp/d4-mp1-dist` removed immediately after verification)*.
- Result: **PASS** (`78` modules transformed, `738 ms`):
  - `index.html` — `1.02 kB` (`gzip: 0.53 kB`)
  - `assets/beaumont-icon-uaqqxoxl.png` — `51.30 kB`
  - `assets/index-X9Xvzfel.css` — `81.77 kB` (`gzip: 13.57 kB`)
  - `assets/index-Ch5f3upT.js` — `689.32 kB` (`gzip: 169.71 kB`) *(informational Vite chunk-size warning > 500 kB)*
- **Critical caveat:** Clean build does **NOT** catch the `ProjectsPage.jsx` runtime `ReferenceError` crash!

---

## 8. Missing & Partially Implemented Features

1. **Missing:** Homework / assignment submission portal & trainer review workflow (DB + API + UI).
2. **Missing:** 2D Organisation Training Matrix (employee × course grid + CSV/XLSX/PDF export).
3. **Missing (Frontend UI only; backend exists):** Course Builder Stage 2+ (D1-MP13 learning outcomes, lesson text content, lesson material/video upload, quizzes/questions builder, short-answer manual grading), D1-MP9 private video `playback-token` player, D1-MP10 manager compliance rollup tabs (`overview`, `learners/:id`, `courses`, `certificate-expiry`, `reminders`), D1-MP11 email-delivery & cron monitoring UI, separate `/client/login` URL (if strictly required).
4. **Partial:** Rebranding/logo sign-off (local uncommitted branding fixes still need commit/push + client logo check); `ClientOrganisationPage.jsx` `client_learner` invite option; `portals.js` `LEARNER.backendReady`.

---

## 9. Blockers & Dependencies on Other Developers

| Owner | Dependency / Blocker |
|---|---|
| **Developer 1** (`authorize.js`, `index.js`, `projects/`, `training-assignments/`, `training-outcomes/`, `jobs/`, `scripts/`) | Confirm whether `client_learner` must be restricted to assigned courses only; fix `loadRolePermissionsFromDb()` default-merge & orphaned `GET /client/dashboard` (`client.dashboard` removed in `d46de6f`); design DB/API for **homework/assignment submission portal** & 2D training matrix export; apply 4 pending migrations & configure SMTP/CRON env. |
| **Developer 2** (`frontend/**`) | Fix `ProjectsPage.jsx` merge corruption (P0 crash); add the 17 missing CSS classes & 4 missing tokens (`--danger`, `--surface-card`, `--surface-hover`, `--brand-primary`), fix 10 hardcoded hex fallbacks (incl. `#1f4e79`), deduplicate 2 `@media` blocks; delete/merge orphaned `LearnerDashboardPanel.jsx`; fix 4 `cwd`-dependent tests; add `client_learner` to `ClientOrganisationPage.jsx`. |
| **Developer 3** (`config/storage.js`, `documents/`, `folders/`, `training/`) | Add assignment-gate option inside `training.service.js` / `training.lms.service.js` once Developer 1 confirms policy; restore `Cache-Control: private, no-store` & `storage.buildContentDisposition` in `certificate.routes.js`; check local `beaumont_dev` missing physical document causing `404` download. |
| **Host / DevOps** | Apply 4 pending Prisma migrations + `prisma generate`, configure SMTP/CRON env vars, disable `VITE_DEMO_MODE` for prod, grant Chrome `DevToolsActivePort` macOS permission (or run Playwright in CI) for real browser QA. |

*(No file-ownership conflicts: Developer 4 should coordinate explicitly with D1/D2/D3 before touching paths listed in `FILE_OWNERSHIP.md`.)*

---

## 10. Prioritized List of Verified Defects

| Priority | ID | Defect | Location |
|---|---|---|---|
| **P0** | D4-01 | Runtime `ReferenceError` crash & duplicate deliverables/members JSX from bad merge splices | `frontend/src/components/ProjectsPage.jsx:163-245, 631-715` |
| **P0** | D4-02 | Learners (`client_learner`) can view, open & attempt unassigned active courses | `backend/src/modules/consulting/training/training.service.js:87-105`, `training.lms.service.js:444-458, 951-963` |
| **P0** | D4-03 | 4 unapplied Prisma migrations on `beaumont_dev` + stale `rbac.role_permissions` DB override | `beaumont_dev` (`15/19`), `authorize.js:166-178` |
| **P1** | D4-04 | 17 undefined CSS classes breaking modals in `DeliverableFiles`, `LearnerDashboard`, `TrainingAssignments` + 4 undefined CSS tokens (`--danger`, `--surface-card`, `--surface-hover`, `--brand-primary`) + 10 hardcoded HEX (incl. legacy blue `#1f4e79`) | `frontend/src/styles.css:4517-4722`, `DeliverableFiles.jsx`, `LearnerDashboard.jsx`, `TrainingAssignments.jsx`, `ProjectMembersPanel.jsx`, `CourseBuilderLessonsPanel.jsx`, `CourseLmsViewer.jsx` |
| **P1** | D4-05 | 4 new frontend tests fail with `ENOENT` when run from `frontend/` cwd | `frontend/tests/{deliverable-files-and-folders,learner-dashboard,project-portal,training-assignments}.test.js` |
| **P2** | D4-06 | Orphaned `GET /client/dashboard` route (`client.dashboard` stripped from all 5 client roles in `d46de6f`) | `authorize.js`, `modules/consulting/index.js:271` |
| **P2** | D4-07 | `certificate.routes.js` dropped `private` from `Cache-Control` and `buildContentDisposition` helper | `backend/src/modules/consulting/certificates/certificate.routes.js:16-17` |
| **P2** | D4-08 | `ClientOrganisationPage.jsx` omits `client_learner` from `CLIENT_ROLES` invite dropdown | `frontend/src/components/ClientOrganisationPage.jsx:16-21` |
| **P3** | D4-09 | Orphaned duplicate `LearnerDashboardPanel.jsx` (370 lines, unused) | `frontend/src/components/LearnerDashboardPanel.jsx` |
| **P3** | D4-10 | 2 duplicate `@media` blocks (`max-width: 860px`, `max-width: 480px`) & stale `portals.js` `LEARNER.backendReady: false` | `frontend/src/styles.css:3093,3317,4615,4722`, `frontend/src/portals.js:47` |

---

## 11. Recommended Developer 4 Milestone Breakdown (MP2 Onwards)

- **D4-MP2 — Emergency Stabilization & Defect Fixes** *(coord w/ D1/D2)*: Fix `ProjectsPage.jsx` P0 merge corruption; define/replace the 17 missing CSS classes, 4 missing tokens, 10 hex fallbacks, and 2 duplicate `@media` blocks; fix 4 `cwd`-dependent test paths; remove orphaned `LearnerDashboardPanel.jsx`; add `client_learner` to `ClientOrganisationPage.jsx`; update `portals.js`.
- **D4-MP3 — Security Hardening & DB/RBAC Alignment** *(coord w/ D1/D3)*: Enforce assigned-course access check for `client_learner` (if confirmed by product/client); fix `loadRolePermissionsFromDb()` default-merge and reconcile orphaned `/client/dashboard`; restore `certificate.routes.js` download headers; apply the 4 migrations & regenerate Prisma client on non-prod/staging; run full 37-file backend integration/security/isolation test suites on `beaumont_test`.
- **D4-MP4 — Course Builder Stage 2 & Private Video Streaming** *(coord w/ D2/D3)*: Add lesson text/material/video upload, D1-MP13 learning outcomes CRUD, quiz/question builder, short-answer manual grading UI, and D1-MP9 `playback-token` video player inside `CourseLmsViewer.jsx`.
- **D4-MP5 — Assignment Submission Portal** *(new DB/API + UI; coord w/ D1/D2/D3)*: Design and build student work submission uploads (using D3 secure upload + AV pipeline), status workflow, and trainer feedback/grading portal.
- **D4-MP6 — Organisation Training Matrix & Monitoring Dashboards** *(coord w/ D1/D2)*: Wire D1-MP10 `overview`, `learners/:userId`, `courses`, `certificate-expiry`, `reminders`, plus a true 2D employee × course matrix view with CSV/XLSX/PDF export and D1-MP11 email-delivery/job monitoring UI.
- **D4-MP7 — Final E2E, Cross-Device Browser QA & Production Release Sign-Off**: Configure SMTP/CRON env, set `VITE_DEMO_MODE=false` for prod, fix missing local doc file, execute Playwright/Chrome responsive QA (`320px–1920px+`) with screenshots, and execute full regression sign-off.

---

## 12. Final Production-Readiness Assessment

- **Ready for Production?** **NO**
- **Ready for Full Client Demo?** **NO** (until `ProjectsPage.jsx` P0 crash, undefined modal CSS, 4 pending DB migrations, and stale `rbac.role_permissions` override are resolved).
- **Strengths:** Mature multi-tenant backend architecture, strong static security hygiene (`secHits: []`), passing unit suites (`58/58` frontend from repo root, `41/41` backend), clean isolated Vite build, and comprehensive D1-MP10/MP11/MP13 foundations ready for frontend completion.
- **Immediate First Action:** Execute **D4-MP2** starting with `ProjectsPage.jsx` and the missing modal/layout CSS classes, alongside Developer 1's DB migration + RBAC override sync.
