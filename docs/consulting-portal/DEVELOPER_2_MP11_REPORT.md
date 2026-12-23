# Developer 2 — D2-MP11 Report
## Final API Integration, Responsive Browser QA & Regression Testing

**Date:** 23 Dec 2026  
**Branch / HEAD:** `main` @ `55cb399` *(includes Developer 1's D1-MP9 `b60a19b`, D1-MP10 `4f3b9de`, and D1-MP11 `55cb399`; no commit or push performed)*  
**Owner Scope:** `frontend/**` + `docs/consulting-portal/DEVELOPER_2_MP11_REPORT.md`  
**Backend / Database / Prisma / `tokens.css` / `package.json` / `package-lock.json` Modified:** **NO**

---

## 1. Executive Summary

Completed final API integration verification, static/security auditing, regression testing, and stabilization across **D2-MP2 through D2-MP10**.

- **Initially failing regression test caught & fixed:** `frontend/tests/d2-mp9-records.test.js` failed (`32/33`) after pulling D1-MP10 (`4f3b9de`) because `frontend/src/constants.js` was missing the 7 new `training.assignment_*` entries in `NOTIFICATION_TYPES`. Syncing them restored exact `25/25` parity and **`33/33` PASS**.
- **Newly unblocked staff PDF download wired:** D1-MP11 (`55cb399`) added `GET /admin/certificates/:certificateId/download`, so `CertificateDetailModal` now supports PDF download for **both** authorised staff and learners (hidden on `revoked` certificates).
- **Other confirmed defects fixed:** Corrected `ApiError` argument order in `apiFetchBlobUrl()` and updated stale "awaiting backend" UI copy in `CourseLmsViewer.jsx`, `TrainingLifecycleViews.jsx`, `TrainingPage.jsx`, and `ManagerTrainingViews.jsx` to accurately reflect D1-MP9/MP10/MP11 backend readiness.
- **Critical live-environment P0 finding (outside frontend scope):** `ct_settings` (`rbac.role_permissions` override) in local `beaumont_dev` is stale and overrides `authorize.js` defaults on startup, stripping `training.assign`, `training.compliance.read`, `client.training.assign`, `client.training.compliance.read`, `client.training.self.read`, `client.training.self.complete`, and `client.training.certificates.self.read` from live `/auth/me` responses — causing `403 FORBIDDEN` across D1-MP6/D1-MP10/D1-MP11 endpoints even for `super_admin` and `client_admin`.
- **Interactive browser screenshot QA:** **BLOCKED** on this macOS host (`EPERM` reading Chrome `DevToolsActivePort`). Not claimed as passed.

No mock APIs, fake scores, fabricated certificates, simulated progress, or unnecessary redesigns were introduced.

---

## 2. Files Modified & Created

### Created
- `docs/consulting-portal/DEVELOPER_2_MP11_REPORT.md` — this report.

### Modified (`frontend/**` only)
- `frontend/src/constants.js` — added the 7 D1-MP10 `NOTIFICATION_TYPES` (`training.assignment_created`, `training.assignment_updated`, `training.assignment_cancelled`, `training.assignment_due_soon`, `training.assignment_due`, `training.assignment_overdue`, `training.assignment_overdue_escalation`).
- `frontend/src/api.js` — fixed `apiFetchBlobUrl()` passing `"ABORTED"` / `"NETWORK_ERROR"` as `details` (3rd arg) instead of `code` (4th arg) in `new ApiError(...)`.
- `frontend/src/components/TrainingLifecycleViews.jsx` — wired staff PDF download (`GET /admin/certificates/:certificateId/download`) in `CertificateDetailModal` (hidden when `status === "revoked"`), removed the obsolete "staff PDF not exposed" note, and updated the stale assignment note in `CertificateCompliancePanel`.
- `frontend/src/components/CourseLmsViewer.jsx` — updated the stale note regarding backend lesson-progress APIs (D1-MP10 now exists; frontend checkboxes and video resume remain pending).
- `frontend/src/components/TrainingPage.jsx` — updated `LMS_PENDING_CAPABILITIES` copy and card subtitle/badge to accurately reflect D1-MP9/MP10/MP11 backend state vs pending UI/migrations.
- `frontend/src/components/ManagerTrainingViews.jsx` — updated `COMPLIANCE_BACKEND_DEPENDENCIES` cards and `ComplianceDependenciesPanel` subtitle to match actual backend implementation (`isMandatory`, compliance APIs, PDF/QR/cron, quiz APIs, assignment APIs).
- `frontend/tests/d2-mp10-certificates.test.js` — added assertions locking in staff `/admin/certificates/:id/download` and learner `/client/training/certificates/:id/download` wiring in `CertificateDetailModal`.
- `frontend/dist/index.html` *(and gitignored `frontend/dist/assets/*`)* — rebuilt cleanly via `vite build`.

---

## 3. APIs Verified (`http://127.0.0.1:4000/api/consulting`)

### Static Contract Audit
- Audited all routes across `backend/src/modules/consulting/certificates/certificate.routes.js`, `training-assignments/assignment.routes.js`, `jobs/monitoring.routes.js`, `training/training.routes.js`, `docs/consulting-portal/API_CONTRACTS.md`, and `frontend/src/`.
- Confirmed route guards, deep links (`frontend/src/routes.js`), notification event sync (`NOTIFICATION_TYPES` `25/25`), safe URL validation (`isSafeHttpUrl`, `isSafeInternalPath`), and duplicate-submit protection (`submitLockRef` + `idempotencyKey` in `CourseLmsViewer.jsx`, `downloading` / `busyId` / `markingAll` / `saving` locks).

### Live Read-Only Endpoint Verification
Tested against live backend (`http://127.0.0.1:4000`, `beaumont_dev` on `127.0.0.1:3307`):

| Role | Endpoint | Status | Result / Root Cause |
|---|---|---|---|
| Public | `GET /api/health` | **`200`** | PASS (`{"status":"ok"}`) |
| Public | `GET /verify/certificates/INVALIDCODE1234567890` | `500` | `INTERNAL_ERROR` (see note: earlier returned `404` before `55cb399` auto-reloaded with stale Prisma client / pending `20261224150000` migration) |
| `super_admin` | `POST /auth/login` | **`200`** | PASS |
| `super_admin` | `GET /auth/me` | **`200`** | PASS — *revealed only `38` perms (missing `training.assign`, `training.compliance.read` due to stale `ct_settings` `rbac.role_permissions`)* |
| `super_admin` | `GET /admin/dashboard` | **`200`** | PASS |
| `super_admin` | `GET /admin/organisations?page=1&pageSize=10` | **`200`** | PASS |
| `super_admin` | `GET /admin/courses?page=1&pageSize=10` | **`200`** | PASS |
| `super_admin` | `GET /admin/training-sessions?page=1&pageSize=10` | **`200`** | PASS |
| `super_admin` | `GET /admin/notifications/unread-count` | **`200`** | PASS |
| `super_admin` | `GET /admin/reports/training-certificates?format=json&page=1&pageSize=10` | **`200`** | PASS (`application/json`) |
| `super_admin` | `GET /admin/reports/training-certificates?format=csv` | **`200`** | PASS (`text/csv`) |
| `super_admin` | `GET /admin/reports/training-certificates?format=xlsx` | **`200`** | PASS (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) |
| `super_admin` | `GET /admin/reports/training-certificates?format=pdf` | **`200`** | PASS (`application/pdf`) |
| `super_admin` | `GET /admin/training-compliance/summary` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions` in DB) |
| `super_admin` | `GET /admin/training-compliance/certificates?page=1&pageSize=10` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions` in DB) |
| `super_admin` | `GET /admin/training-assignments?page=1&pageSize=10` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions` in DB + pending migration) |
| `super_admin` | `GET /admin/training-compliance/jobs` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions` in DB + pending migration) |
| `super_admin` | `GET /admin/training-compliance/notifications-summary` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions` in DB + pending migration) |
| `client_admin` | `POST /auth/login` | **`200`** | PASS |
| `client_admin` | `GET /client/dashboard` | **`200`** | PASS |
| `client_admin` | `GET /client/organisation` | **`200`** | PASS |
| `client_admin` | `GET /client/training/courses?page=1&pageSize=10` | **`200`** | PASS |
| `client_admin` | `GET /client/training/sessions?page=1&pageSize=10` | **`200`** | PASS |
| `client_admin` | `GET /client/training/certificates` | **`200`** | PASS |
| `client_admin` | `GET /client/notifications/unread-count` | **`200`** | PASS |
| `client_admin` | `GET /client/reports/training-certificates?format=json&page=1&pageSize=10` | **`200`** | PASS |
| `client_admin` | `GET /client/training/renewals` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions`, only `25` perms returned) |
| `client_admin` | `GET /client/training/my-quiz-attempts?page=1&pageSize=10` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions`) |
| `client_admin` | `GET /client/training/my-dashboard` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions` + pending migration) |
| `client_admin` | `GET /client/training/compliance/summary` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions`) |
| `client_admin` | `GET /client/training/compliance/certificates?page=1&pageSize=10` | `403` | BLOCKED (`FORBIDDEN` — stale `rbac.role_permissions`) |
| `client_manager` | `POST /auth/login` | **`200`** | PASS |
| `client_manager` | `GET /client/dashboard` | **`200`** | PASS |
| `client_manager` | `GET /client/notifications/unread-count` | **`200`** | PASS |
| `client_manager` | `GET /client/training/compliance/summary` | **`403`** | PASS (expected — project-restricted `client_manager` denied) |
| `client_manager` | `GET /client/training/assignments` | **`403`** | PASS (expected — project-restricted `client_manager` denied) |
| Unseeded | `learner@abc-care.demo.test` / `director@abc-care.demo.test` / `coordinator@abc-care.demo.test` | `401` | BLOCKED (accounts not present in `backend/prisma/seed.js` or `beaumont_dev`) |

*(All temporary login sessions created during live testing were closed via `POST /auth/logout`.)*

---

## 4. Bugs Found & Fixed

| # | Severity | File | Defect | Fix Applied |
|---|---|---|---|---|
| 1 | High | `frontend/src/constants.js` | `NOTIFICATION_TYPES` missing 7 D1-MP10 `training.assignment_*` event types, failing `d2-mp9-records.test.js` (`32/33`) and omitting them from `SettingsSupportPage` email preference toggles. | Added all 7 exact backend constants (`25/25` parity restored). |
| 2 | Medium | `frontend/src/components/TrainingLifecycleViews.jsx` | `CertificateDetailModal` blocked staff PDF download and displayed an outdated note saying `GET /admin/certificates/:id/download` did not exist (added in D1-MP11 `55cb399`). | Wired `isStaff ? /admin/certificates/:id/download : /client/training/certificates/:id/download` (hidden when `status === "revoked"`) and removed the obsolete note. *(Also caught and restored missing closing `</div>` / `)}` immediately flagged by `vite build`.)* |
| 3 | Low | `frontend/src/api.js` | `apiFetchBlobUrl()` passed `"ABORTED"` and `"NETWORK_ERROR"` as the 3rd constructor arg (`details`) instead of the 4th arg (`code`) in `new ApiError(...)`. | Corrected both calls to pass `null` for `details` and the code string as 4th arg. |
| 4 | Low | `frontend/src/components/CourseLmsViewer.jsx` & `TrainingLifecycleViews.jsx` | Stale inline notes stated lesson-completion and assignment APIs did not exist on the backend (added in D1-MP10 `4f3b9de`). | Updated notes to reflect backend availability vs pending frontend UI. |
| 5 | Low | `frontend/src/components/TrainingPage.jsx` & `ManagerTrainingViews.jsx` | `LMS_PENDING_CAPABILITIES` and `COMPLIANCE_BACKEND_DEPENDENCIES` still described D1-MP5–MP11 capabilities (`isMandatory`, compliance summary, certificate expiry/PDFs, quiz APIs, playback tokens, assignment APIs) as absent from the backend. | Updated descriptions, status pills, and panel subtitles to match actual backend state and pending migrations/RBAC sync. |

*(No unrelated redesigns or component refactors were performed.)*

---

## 5. Unit & Regression Test Results

- **Pre-fix baseline:** `node --test frontend/tests/*.test.js` → `32 / 33` PASS, **`1` FAIL** (`d2-mp9-records.test.js:54` — `NOTIFICATION_TYPES` mismatch after pull `4f3b9de`).
- **Post-fix final run:** `node --test frontend/tests/*.test.js` → **`33 / 33` PASS** (`0` fail, `0` cancelled, `0` skipped, `112.66 ms`).

---

## 6. Production Build Results

- **Initial check after edit:** Caught missing JSX closing tags in `TrainingLifecycleViews.jsx` (`vite:esbuild` error) — fixed immediately.
- **Final build:** `npm --prefix frontend run build` → **`PASS`** (`66` modules, `630 ms`):
  - `dist/index.html` — `1.48 kB` (`gzip: 0.76 kB`)
  - `dist/assets/beaumont-icon-uaqqxoxl.png` — `51.30 kB`
  - `dist/assets/index-BaFwi38v.css` — `78.43 kB` (`gzip: 13.04 kB`)
  - `dist/assets/index-CM31vzYN.js` — `588.24 kB` (`gzip: 149.03 kB`) *(informational Vite chunk-size notice > 500 kB)*

---

## 7. Responsive Browser QA & Screenshot Status

**Status: BLOCKED (NOT EXECUTED — zero screenshots captured).**

Invoked fresh browser subagent (`D2-MP11 Responsive QA Tester`) targeting `http://127.0.0.1:5173` across all required viewports (`320, 375, 390, 430, 768, 820, 1024, 1280, 1440, 1920`). First tool call (`mcp_chrome_devtools_list_pages`) failed with:

```text
Could not connect to Chrome: macOS blocked reading DevToolsActivePort. Grant the host application (such as your terminal or IDE) access to Google Chrome in System Settings > Privacy & Security > Files & Folders, then try again.
Cause: Could not read DevToolsActivePort for chrome at /Users/shivamahirwar/Library/Application Support/Google/Chrome/DevToolsActivePort: permission denied
Cause: EPERM: operation not permitted, open '/Users/shivamahirwar/Library/Application Support/Google/Chrome/DevToolsActivePort'
```

All 10 viewport checks, Login/Demo Access visual checks, modals, tables, mobile drawer, and `/verify-certificate/:code` visual QA remain **BLOCKED / UNTESTED** until macOS file access to Chrome `DevToolsActivePort` is granted. Static CSS integrity passed (11 unique `@media` rules, `missingTokens: []`, `missingClasses: []`, `dupMedias: []`).

---

## 8. Security & CSS Integrity Audit

Scanned all `43` JS/JSX source files under `frontend/src/` plus `src/tokens.css` and `src/styles.css`:

| Check | Result |
|---|---|
| `missingTokens` (`var(--*)` vs `tokens.css`) | **`[]` (PASS)** |
| `missingClasses` (static JSX `className` vs CSS) | **`[]` (`424` CSS classes, PASS)** |
| `dupMedias` (`@media` blocks) | **`[]` (`11` unique rules, PASS)** |
| `cssHex` (hardcoded hex values in `styles.css`) | **`0` (PASS)** |
| `dangerouslySetInnerHTML` / `.innerHTML` / `eval(` | **`0` hits (PASS)** |
| `javascript:` links / unsafe `target="_blank"` without `noopener` | **`0` hits (PASS)** |
| `storageKey` / private storage paths (`/private/uploads`, `/var/`, `backend/storage`) | **`0` hits (PASS)** |
| `console.log/warn/error/debug/info` calls | **`0` hits (PASS)** |
| Duplicate submission guards (`submitLockRef`, `idempotencyKey`, busy locks) | **PASS** (also covered by `lms-integration.test.js` & `d2-mp10-certificates.test.js`) |

---

## 9. Remaining Developer 1 / Backend Dependencies

### Previously Documented Blockers Now **RESOLVED in Backend Code**
*(Frontend feature UIs for D1-MP9/MP10/MP11 additions beyond D2-MP10 remain future scope unless scheduled.)*
- **Staff certificate PDF download endpoint:** Resolved in `55cb399` (`GET /admin/certificates/:certificateId/download`, plus `pdf-status` & `pdf/retry`) — **now wired in `CertificateDetailModal`**.
- **Per-user course assignment APIs:** Resolved in `4f3b9de` (`assignment.routes.js`).
- **Lesson completion tracking APIs:** Resolved in `4f3b9de` (`GET /training/courses/:courseId/progress`, `POST /training/courses/:courseId/lessons/:lessonId/progress`).
- **Private video byte-range playback:** Resolved in `b60a19b` (`POST .../playback-token` + `GET /api/consulting/playback/:token` with HTTP `206`).
- **Certificate reminder scheduler & email delivery:** Resolved in `55cb399` (`jobs/scheduler.js`, `jobs/monitoring.routes.js`, `email-delivery.service.js`, `core/mail/templates.js`).
- **D1-MP5 & D1-MP6 migrations in local `beaumont_dev`:** Now applied (`15/18` total applied).

### Still **BLOCKED / Action Required (Developer 1 / Ops)**
1. **Stale `rbac.role_permissions` override in `beaumont_dev` (`ct_settings`) — P0:** Overrides `authorize.js` defaults on server startup, stripping new D1-MP6/D1-MP10 permissions from `super_admin` (`38` perms) and `client_admin` (`25` perms) and causing `403 FORBIDDEN` on live compliance/renewal/assignment/job endpoints. Developer 1 should reset or merge newly added default permissions in `loadRolePermissionsFromDb()`.
2. **3 Pending Prisma Migrations on local `beaumont_dev`:**
   - `20261224100000_ct_lms_quiz_lesson_type`
   - `20261224120000_ct_training_assignments_compliance`
   - `20261224150000_ct_d1_mp11_pdf_emails_jobs`
3. **Stale Prisma Client:** `backend/node_modules/.prisma/client/schema.prisma` (`2026-12-22 11:06:56`) lags behind `backend/prisma/schema.prisma` (`2026-12-23`); requires `npx prisma generate` after migrations.
4. **Scheduler & SMTP Env Vars:** No `CRON_*`, `MAIL_*`, `SMTP_*`, `CERTIFICATE_REMINDER_*`, `TRAINING_REMINDER_*`, or `NOTIFICATION_EMAIL_*` keys are configured in local `backend/.env`.
5. **Unseeded Demo Roles:** `client_learner`, `client_director`, and `client_training_coordinator` remain absent from `backend/prisma/seed.js` and `beaumont_dev` (`401`).
6. **Railway Prod Client Demo Passwords:** Unchanged from prior reports (`admin@abc-care.demo.test` / `manager@abc-care.demo.test` return `401` on Railway with `DemoPassword123`; local `:5173` returns `200`).
7. **Interactive Browser QA:** Blocked by macOS Chrome `DevToolsActivePort` `EPERM`.

---

## 10. Git Status & Scope Confirmation

Confirmed via `git status --short`:
- **Modified (`frontend/**` only):** `frontend/src/api.js`, `frontend/src/constants.js`, `frontend/src/components/CourseLmsViewer.jsx`, `frontend/src/components/ManagerTrainingViews.jsx`, `frontend/src/components/TrainingLifecycleViews.jsx`, `frontend/src/components/TrainingPage.jsx`, `frontend/tests/d2-mp10-certificates.test.js`, `frontend/dist/index.html` *(plus pre-existing Vite cache `frontend/node_modules/.vite/deps/_metadata.json`)*.
- **Created:** `docs/consulting-portal/DEVELOPER_2_MP11_REPORT.md` *(plus pre-existing untracked `.DS_Store` files and `frontend/dist.zip`)*.
- **Zero changes** to `backend/**`, Prisma schemas, migrations, database records, `frontend/src/tokens.css`, `package.json`, or `package-lock.json`.
- **No Git commit, push, merge, or reset performed.**
