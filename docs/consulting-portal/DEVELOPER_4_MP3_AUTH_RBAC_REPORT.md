# Developer 4 — D4-MP3: Client Login, Learner Login, Authentication & RBAC Integration Report

**Date:** 2026-12-25  
**Role:** Developer 4 — QA, Integration Verification & Security Testing  
**Milestone:** D4-MP3 (Client Login, Learner Login, Authentication & RBAC Integration Testing)  
**Mode:** Audit + Strictly Additive Test Suite (`FILE_OWNERSHIP.md` respected; zero D1/D2/D3 files modified)  
**Branch / HEAD:** `main` @ `2641794` (`d2: add course builder stage 1, training assignments, learner dashboard, deliverable files, project members, and /learner/login`)

---

## 1. Executive Summary

D4-MP3 verified the end-to-end authentication lifecycle, client login, dedicated `/learner/login` route, role-based access control (RBAC) permission matrix, JWT revocation (`token_version`), self-privilege-escalation defences, and organisation/project tenant isolation across the Beaumont Consulting & Training Portal.

| Area | Status | Summary |
|---|---|---|
| **Core Backend Auth & JWT Security** | **PASS** | HS256 enforcement (`jwt.verify` with `algorithms: ['HS256']`), `token_version` server-side logout invalidation, `deleted_at` / `is_active` / archived-org checks on every authenticated request, bcrypt timing mitigation, generic login errors, rate limiting, and lockout controls are all implemented and verified. |
| **Client Login & Staff/Client Separation** | **PASS** | Live `POST /auth/login` + `GET /auth/me` + `POST /auth/logout` verified for `client_admin` and `client_manager`; revoked JWT reuse returned `401`; all 5 client roles are denied every `/admin/*` endpoint and staff-only UI route. |
| **Learner Login (`/learner/login`)** | **PARTIAL / BLOCKED LIVE** | Frontend route `/learner/login` and learner RBAC/redirect guards work in code and unit tests, **but** live learner login (`learner@abc-care.demo.test`) returned `401` against local `beaumont_dev` because `npm run db:seed` has not been re-run since D1-MP12 added the learner seed account. Additionally, `portals.js` still sets `LEARNER.backendReady: false`, `DEMO_ACCOUNTS` omits `Client Learner`, and `/learner/login` posts to shared `POST /auth/login` without restricting non-learner sign-in. |
| **Organisation & Project Isolation** | **PASS (Client Projects) / FAIL (Learner Course Catalog)** | Live `client_manager` received `404 NOT_FOUND` when requesting an unassigned project ID within the same organisation (IDOR blocked) and `422` on cross-org `organisationId` parameter tampering. **However, `D4-02` (P0/HIGH) remains OPEN:** `client_learner` can still list, open, and attempt unassigned active courses via LMS endpoints. |
| **Stale `beaumont_dev` Schema & RBAC Drift** | **FAIL (OPS BLOCKER)** | Local `beaumont_dev` still has 4 unapplied Prisma migrations (`15/19`) and a stale `rbac.role_permissions` row in `ct_settings` that strips newer permissions live (`client_admin`: `24/29`, `client_manager`: `18/22`, `consultant`: `23/24`). |
| **Automated Test Suites** | **PASS (Unit & Contract) / BLOCKED (DB-Integration & Browser)** | Frontend: **70 / 70 PASS** (including **7 / 7** new D4-MP3 tests passing from both repo root and `frontend/` cwd). Backend unit: **41 / 41 PASS**. Live API controlled checks: **38 / 38 executed**. Backend DB-backed integration/security/isolation (**37 files**) and Chrome browser QA (**BLOCKED** by macOS `DevToolsActivePort` `EPERM`) were not claimed as passed. |
| **Production Build** | **PASS** | Isolated Vite production build (`--outDir /tmp/d4-mp3-dist`) succeeded cleanly in `919ms` (`78 modules transformed`, zero errors) without touching tracked `frontend/dist/index.html`. |
| **Production Readiness Verdict** | **NO (BLOCKED)** | Blocked by open P0 defects `D4-01` (`ProjectsPage.jsx` crash), `D4-02` (learner unassigned-course access), `D4-03` (4 pending migrations + stale `ct_settings` RBAC override), and unverified browser/DB-integration QA. |

---

## 2. Client Login Testing Results

### 2.1 Live API Verification (`http://127.0.0.1:4000/api/consulting`)

All live tests were executed cleanly against the local backend connected to `beaumont_dev` without mutating records or triggering lockouts (every authenticated session was logged out immediately after checks):

| Test Case | Account / Input | Endpoint | Observed Result | Verdict |
|---|---|---|---|---|
| Valid client admin login | `admin@abc-care.demo.test` | `POST /auth/login` | `200 OK` (`token` + `user` with `accountType: 'client'`, `clientRole: 'client_admin'`) | **PASS** |
| Session restoration (`/auth/me`) | Bearer JWT (`client_admin`) | `GET /auth/me` | `200 OK` (`clientRole: 'client_admin'`, **24 permissions** vs 29 code defaults due to stale `ct_settings` override — see `D4-03`) | **PARTIAL** (`D4-03`) |
| Client projects access | Bearer JWT (`client_admin`) | `GET /client/projects` | `200 OK` (`2` org projects returned) | **PASS** |
| Orphaned client dashboard endpoint | Bearer JWT (`client_admin`) | `GET /client/dashboard` | `403 FORBIDDEN` (`client.dashboard` removed from all roles in commit `d46de6f` — see `D4-06`) | **FAIL** (`D4-06`) |
| Staff endpoint denial | Bearer JWT (`client_admin`) | `GET /admin/staff` | `403 FORBIDDEN` | **PASS** |
| Logout + token revocation | Bearer JWT (`client_admin`) | `POST /auth/logout` → `GET /auth/me` | `204 No Content` → `401 UNAUTHORIZED` on token reuse | **PASS** |
| Valid client manager login | `manager@abc-care.demo.test` | `POST /auth/login` | `200 OK` (`accountType: 'client'`, `clientRole: 'client_manager'`) | **PASS** |
| Client manager `/auth/me` | Bearer JWT (`client_manager`) | `GET /auth/me` | `200 OK` (**18 permissions** vs 22 code defaults — see `D4-03`) | **PARTIAL** (`D4-03`) |
| Client manager project-scoped list | Bearer JWT (`client_manager`) | `GET /client/projects` | `200 OK` (`1` assigned project returned) | **PASS** |
| Client manager forbidden endpoints | Bearer JWT (`client_manager`) | `GET /client/users`, `GET /client/training/compliance/summary`, `GET /client/training/assignments`, `GET /admin/projects` | All returned `403 FORBIDDEN` | **PASS** |
| Client manager logout + revocation | Bearer JWT (`client_manager`) | `POST /auth/logout` → `GET /auth/me` | `204 No Content` → `401 UNAUTHORIZED` | **PASS** |
| Missing email / password | `{}` | `POST /auth/login` | `422 Unprocessable Entity` | **PASS** |
| Unknown email / invalid credentials | `nonexistent-d4mp3@example.test` | `POST /auth/login` | `401 UNAUTHORIZED` (generic message, no account enumeration) | **PASS** |
| Extra body field injection | `{ email, password, role: 'super_admin' }` | `POST /auth/login` | `422 Unprocessable Entity` (Zod `.strict()` rejects extra keys) | **PASS** |

### 2.2 Frontend Client Auth Code & Unit Verification

- **Separate client login route:** No dedicated `/client/login` route exists; consulting clients share `/login` (`frontend/src/App.jsx:382-386`) with staff, while learners have `/learner/login` (a copy variant of `LoginPage`).
- **Role-based redirect after login:** `defaultRouteForUser()` (`frontend/src/routes.js:184-199`) routes `client_admin`, `client_director`, `client_manager`, and `client_training_coordinator` to `/projects` (never `/overview`, which is staff-only), and routes `client_learner` to `/training`. Verified by `frontend/tests/d4-mp3-auth-rbac.test.js`.
- **Direct navigation to protected routes & refresh persistence:** On boot, `App.jsx:149-185` reads `localStorage.getItem('beaumont.token')` and calls `GET /auth/me` before resolving `matchRoute(pathname, user)`; unauthenticated users render `<LoginPage />`, and authenticated users visiting forbidden paths are redirected to `defaultRouteForUser(user)`.
- **Browser UI end-to-end verification:** **BLOCKED** — macOS Chrome headless/DevTools launch fails with `DevToolsActivePort` `EPERM` in this environment.

---

## 3. Learner Login Testing Results

### 3.1 Implementation Audit

| Check | Source Reference | Status | Findings |
|---|---|---|---|
| `/learner/login` route handling | `frontend/src/App.jsx:382-386`, `frontend/src/routes.js` | **PASS (Routing) / PARTIAL (UX Isolation)** | Unauthenticated `/learner/login` renders `<LoginPage mode="learner" />` with learner-specific heading and subtitle, posting to shared `POST /api/consulting/auth/login`. It does **not** restrict non-learner accounts from signing in through `/learner/login`, and when `VITE_DEMO_MODE=true` it renders the 6 non-learner demo buttons (see `D4-12`, `D4-13`). |
| `client_learner` default redirect | `frontend/src/routes.js:184-199`, `frontend/src/portals.js:103-112` | **PASS** | `defaultRouteForUser()` returns `/training`; `resolvePortalExperience()` resolves `'learner'` for `client_learner` (`accountType: 'client'`). |
| `LEARNER.backendReady` accuracy | `frontend/src/portals.js:47` | **FAIL (`D4-10`)** | Still hardcoded to `backendReady: false` with a stale comment claiming learner auth is not yet available, contradicting D1-MP5/MP9/MP10/MP12 backend implementation and `/learner/login`. |
| Learner dashboard & self-service access | `frontend/src/components/LearnerDashboard.jsx`, `frontend/src/routes.js` | **PASS (Unit) / BLOCKED (Live)** | `canShowLearnerDashboard(user)` allows strictly `client_learner` with `client.training.self.read`; learner is denied `/overview`, `/projects`, `/documents`, `/deliverables`, `/actions`, `/meetings`, `/messages`, `/client-organisation`, `/reports`, `/staff`, `/organisations`, `/roles-permissions`, `/audit-logs`, `/settings`, and `/training/builder/*`. |
| Live `client_learner` login (`learner@abc-care.demo.test`) | `backend/prisma/seed.js:31-48` vs local `beaumont_dev` | **BLOCKED (`D4-16`)** | Single live `POST /auth/login` attempt returned `401 UNAUTHORIZED` because `npm run db:seed` has not been executed on `beaumont_dev` after D1-MP12 added the learner demo account. |
| Learner access to unassigned courses | `backend/src/modules/consulting/training/training.service.js:87-105`, `training.lms.service.js:444-458, 951-963` | **FAIL (`D4-02`, P0/HIGH)** | Active courses remain visible and attemptable by `client_learner` without an active `ct_training_assignments` record. Learner-scoped enforcement is applied to `/client/training/my-assignments`, but not to `/client/training/courses`, course module/lesson reads, or quiz attempts. |
| Learner isolation on assignments & certificates | `assignment.service.js`, `assignment.routes.js`, `certificate.service.js` | **PASS (Code Audit)** | `GET /client/training/my-assignments` scopes strictly to `user.id` + `organisationId`; `GET /client/training/assignments` and `GET /client/training/compliance/summary` require `client.training.assign.read` / `client.training.compliance.read` (not held by `client_learner`); learner certificates are scoped to `user.id`. |

---

## 4. Complete RBAC Permission Matrix

### 4.1 Actual Roles Discovered in Source (`backend/src/core/constants/consulting.js`)

The repository defines **9 concrete roles** across two strictly separated namespaces (`staff` vs `client`). Note that `manager`, `staff`, and `client_user` (referenced in generic prompts) do **not** exist in this codebase.

| Account Type | Actual Role Key | Default Perm Count (`authorize.js`) | Live `beaumont_dev` Perm Count (`ct_settings`) | Default Landing Route | Portal Experience |
|---|---|---|---|---|---|
| `staff` | `super_admin` | 35 (all staff perms) | Untested live in MP3 (D4-03 drift applies) | `/overview` | `staff` |
| `staff` | `admin` | 33 | Untested live in MP3 | `/overview` | `staff` |
| `staff` | `consultant` | 24 | **23** (`D4-03` stale override) | `/overview` | `staff` |
| `staff` | `trainer` | 25 | Untested live in MP3 | `/overview` | `staff` |
| `client` | `client_admin` | 29 | **24** (`D4-03` stale override) | `/projects` | `consulting` |
| `client` | `client_director` | 26 | Unseeded on `beaumont_dev` | `/projects` | `consulting` |
| `client` | `client_manager` | 22 | **18** (`D4-03` stale override) | `/projects` | `consulting` |
| `client` | `client_training_coordinator` | 26 | Unseeded on `beaumont_dev` | `/projects` | `consulting` |
| `client` | `client_learner` | 10 | Unseeded on `beaumont_dev` (`401`) | `/training` | `learner` |

### 4.2 Role-by-Role Route, API & Isolation Matrix

| Role | Permitted Frontend Routes | Forbidden Frontend Routes | Permitted Backend API Families | Forbidden Backend API Families | Data Scope & Isolation |
|---|---|---|---|---|---|
| `super_admin` | All staff routes: `/overview`, `/organisations`, `/staff`, `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/training`, `/training/builder/:id`, `/messages`, `/notifications`, `/reports`, `/audit-logs`, `/roles-permissions`, `/settings`, `/support`, `/security` | `/client-organisation` (client-only) | All `/admin/*`, `/auth/*`, `/notifications/*`, `/support/*` (35 staff perms) | All `/client/*` (`0` client perms; enforced by `requireAccountType('client')` + `authorize`) | Full cross-organisation access |
| `admin` | All staff routes except `/roles-permissions` (`rbac.manage` is `super_admin`-only) | `/roles-permissions`, `/client-organisation` | `/admin/*` except `/admin/roles-permissions` PUT/GET (`rbac.manage`) | `/admin/roles-permissions`, all `/client/*` | Full cross-organisation access |
| `consultant` | `/overview`, `/organisations`, `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/training` (read-only), `/messages`, `/notifications`, `/reports`, `/support`, `/security` | `/staff`, `/training/builder/:id`, `/audit-logs`, `/roles-permissions`, `/settings`, `/client-organisation` | Assigned-org `/admin/organisations`, `/admin/projects`, `/admin/deliverables`, `/admin/documents`, `/admin/actions`, `/admin/meetings`, `/admin/messages`, `/admin/reports`, read-only training | `/admin/staff` (`403` live), `/admin/roles-permissions` (`403` live), `/admin/audit-logs` (`403` live), `/admin/settings`, `/admin/training/courses` write, all `/client/*` (`403` live) | Scoped to `ct_staff_assignments` organisations |
| `trainer` | `/overview`, `/organisations`, `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/training`, `/training/builder/:id`, `/messages`, `/notifications`, `/reports`, `/support`, `/security` | `/staff`, `/audit-logs`, `/roles-permissions`, `/settings`, `/client-organisation` | Assigned-org `/admin/*` consulting reads + full `/admin/training/*` course/session/assignment/compliance management | `/admin/staff`, `/admin/roles-permissions`, `/admin/audit-logs`, `/admin/settings`, all `/client/*` | Scoped to `ct_staff_assignments` organisations |
| `client_admin` | `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/training`, `/messages`, `/notifications`, `/client-organisation`, `/support`, `/security` | `/overview`, `/organisations`, `/staff`, `/reports`, `/audit-logs`, `/roles-permissions`, `/settings`, `/training/builder/:id` | `/client/organisation`, `/client/users`, `/client/projects`, `/client/deliverables`, `/client/documents`, `/client/actions`, `/client/meetings`, `/client/messages`, `/client/training/*` (incl. compliance & assignments) | All `/admin/*` (`403` live), `/client/dashboard` (`403` live — orphaned `D4-06`) | Own `organisationId` (all projects in org) |
| `client_director` | Same as `client_admin` (including `/client-organisation` read, `/training` compliance/assignments read) | All staff-only routes + `/training/builder/:id` | Org-wide `/client/*` reads + deliverable/document reviews + training compliance/assignment reads | All `/admin/*`, `/client/users` write (`client.user.manage` denied), `/client/dashboard` (`D4-06`) | Own `organisationId` (all projects in org) |
| `client_manager` | `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/training` (self/catalog only; no compliance or org assignments tab), `/messages`, `/notifications`, `/support`, `/security` | `/overview`, `/organisations`, `/staff`, `/client-organisation`, `/reports`, `/audit-logs`, `/roles-permissions`, `/settings`, `/training/builder/:id` | Assigned-project `/client/projects`, `/client/deliverables`, `/client/documents`, `/client/actions`, `/client/meetings`, `/client/messages`, self training | All `/admin/*` (`403` live), `/client/users` (`403` live), `/client/training/compliance/summary` (`403` live), `/client/training/assignments` (`403` live), unassigned project IDs (`404` live) | Own `organisationId` **AND** explicit `ct_project_members` membership only |
| `client_training_coordinator` | `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/training` (incl. org compliance & assignments), `/messages`, `/notifications`, `/support`, `/security` | `/overview`, `/organisations`, `/staff`, `/client-organisation`, `/reports`, `/audit-logs`, `/roles-permissions`, `/settings`, `/training/builder/:id` | Org-wide `/client/training/*` (assignments, compliance, bookings, certificates) + assigned-project consulting routes | All `/admin/*`, `/client/users`, `/client/organisation` write, `/client/dashboard` (`D4-06`) | Own `organisationId` (org-wide training; project-scoped consulting) |
| `client_learner` | `/training`, `/notifications`, `/support`, `/security` | `/overview`, `/organisations`, `/staff`, `/projects`, `/deliverables`, `/documents`, `/actions`, `/meetings`, `/messages`, `/client-organisation`, `/reports`, `/audit-logs`, `/roles-permissions`, `/settings`, `/training/builder/:id` | `/client/training/my-assignments`, `/client/training/courses*`, `/client/training/certificates*`, `/client/training/records*`, `/notifications/*`, `/support/*`, `/auth/*` | All `/admin/*`, `/client/projects*`, `/client/documents*`, `/client/deliverables*`, `/client/users*`, `/client/training/compliance/*`, `/client/training/assignments` (manage/list-org) | Own `organisationId` + own `user.id` records (**DEFECT `D4-02`:** active course catalog/LMS endpoints are not yet restricted to assigned courses only) |

---

## 5. Authentication Lifecycle Verification

| Lifecycle Stage | Implementation Reference | Verification Method | Result |
|---|---|---|---|
| **Login (`POST /auth/login`)** | `auth.routes.js:11-26`, `auth.service.js:68-156` | Live API (`client_admin`, `client_manager`, `consultant`) + code audit | **PASS** — Zod `.strict()` validates email/password; bcrypt compares against dummy hash when user not found (timing defence); lockout tracked via `failed_login_attempts` / `locked_until`; returns `{ token, user }` or `{ mfaRequired: true, mfaToken }`. |
| **Invalid Credentials & Malformed Input** | `auth.routes.js:11-26`, `auth.service.js:76-109` | Live API (`{}` → `422`, extra key → `422`, unknown email → `401`) | **PASS** — Generic `401 Invalid email or password.` prevents email enumeration. |
| **Inactive, Deleted & Archived Accounts** | `authenticate.js:50-80`, `auth.service.js:84-99` | Code audit + D4-MP3 static security test | **PASS** — Both login and `authenticate` middleware check `user.deleted_at`, `user.is_active`, and (for client accounts) `membership.organisation.status !== 'archived'`. |
| **JWT Verification & Expiry** | `authenticate.js:24-48`, `auth.service.js:25-44` | Live API (missing header → `401`, `Basic` → `401`, malformed → `401`) + code audit | **PASS** — Enforces `algorithms: ['HS256']`; checks `payload.sub`, `payload.tv === user.token_version`, and rejects MFA-challenge tokens (`payload.purpose === 'mfa_challenge'`) on regular endpoints. |
| **Logout & Token Invalidation (`POST /auth/logout`)** | `auth.service.js:165-177`, `authenticate.js:58-60` | Live API (all 3 tested roles: `204` → `401` on reuse) + mocked frontend test | **PASS** — Increments `ct_users.token_version` in DB so every previously issued JWT is immediately invalidated server-side; frontend `api.js` clears token and supports `204 No Content`. |
| **Session Restoration (`GET /auth/me`)** | `auth.routes.js:35`, `App.jsx:149-185` | Live API + unit test | **PASS** — Rehydrates live permissions from DB/RBAC on every page load; frontend `setUnauthorizedHandler` clears token on `401` (unless `skipUnauthorizedHook: true`) and never wipes session on `403`. |
| **Forgot & Reset Password** | `auth.routes.js:39-47`, `auth.service.js:230-310`, `ForgotPasswordPage.jsx`, `ResetPasswordPage.jsx` | Live API (`POST /auth/reset-password` with invalid token → `400`) + code audit | **PASS** — SHA-256 hashed single-use tokens in `ct_user_tokens` with expiry; `forgot-password` returns generic `200` to prevent enumeration; password reset increments `token_version` to revoke active sessions. |
| **Invitation Acceptance (`POST /auth/accept-invite`)** | `auth.routes.js:51`, `auth.service.js:179-228`, `AcceptInvitePage.jsx` | Live API (invalid token → `400`) + code audit | **PASS** — Validates hashed single-use invite token, enforces password policy, activates user, marks token consumed, and logs audit event. |
| **MFA Enrollment, Verification & Recovery** | `auth.routes.js:29, 55-65`, `auth.service.js:312-455`, `MfaSecurityPage.jsx` | Live API (`POST /auth/mfa/verify` with invalid `mfaToken` → `401`) + code audit | **PASS** — Separate short-lived `mfa_challenge` JWT (`purpose: 'mfa_challenge'`), TOTP secret encrypted at rest, hashed one-time recovery codes, frontend `api.js` security test verifies no MFA secret/password persistence in `localStorage`. *(Dead unused `mfaPendingToken` state noted in `App.jsx:144` — `D4-14`.)* |

---

## 6. Security & Negative Testing Results

| # | Attack / Negative Scenario | Execution Method | Observed Result | Verdict |
|---|---|---|---|---|
| 1 | Missing `Authorization` header on `/auth/me` | Live API | `401 UNAUTHORIZED` | **PASS** |
| 2 | Wrong auth scheme (`Authorization: Basic dGVzdDp0ZXN0`) | Live API | `401 UNAUTHORIZED` | **PASS** |
| 3 | Malformed / forged JWT (`Bearer invalid.jwt.token`) | Live API | `401 UNAUTHORIZED` | **PASS** |
| 4 | Reusing JWT after `POST /auth/logout` | Live API (`client_admin`, `client_manager`, `consultant`) | `204` then `401 UNAUTHORIZED` | **PASS** |
| 5 | Client user calling `/admin/*` staff endpoints | Live API (`client_admin` → `/admin/staff`, `client_manager` → `/admin/projects`) | `403 FORBIDDEN` | **PASS** |
| 6 | Staff consultant calling privileged admin endpoints | Live API (`consultant` → `/admin/staff`, `/admin/roles-permissions`, `/admin/audit-logs`, `/client/organisation`) | All `403 FORBIDDEN` | **PASS** |
| 7 | Client admin self-role-elevation (`PATCH /client/users/:selfId { role: 'client_director' }`) | Live API + `membership.service.js:64-72` | `403 FORBIDDEN` | **PASS** |
| 8 | Client admin creating staff role via client user API (`POST /client/users { role: 'super_admin' }`) | Live API | `422 Unprocessable Entity` | **PASS** |
| 9 | Client tampering with `organisationId` query param (`GET /client/projects?organisationId=0000...`) | Live API + frontend contract tests | `422 Unprocessable Entity` (rejected by strict schema; frontend builders never emit `organisationId` for clients) | **PASS** |
| 10 | Project-scoped `client_manager` accessing unassigned org project ID (IDOR) | Live API (`GET /client/projects/:unassignedProjectId`) | `404 NOT_FOUND` (no existence leak) | **PASS** |
| 11 | Client manager accessing org compliance or assignments | Live API (`GET /client/training/compliance/summary`, `/client/training/assignments`) | `403 FORBIDDEN` | **PASS** |
| 12 | `client_learner` accessing unassigned active courses / quizzes | Code audit (`training.service.js:87-105`, `training.lms.service.js:444-458, 951-963`) | **Unassigned active courses remain accessible and attemptable** | **FAIL (`D4-02`, P0/HIGH)** |
| 13 | Cross-organisation IDOR between Org A and Org B | Code audit (`scope.js`, `membership.service.js`, `project.repository.js`) | Enforced via bound `organisation_id = req.auth.organisationId` in repositories; DB-backed `tenant-isolation/*.test.js` not run (requires isolated test DB) | **PASS (Code) / BLOCKED (DB-Test)** |
| 14 | Brute-force lockout & rate-limit behaviour | Code audit (`auth.service.js`, `rateLimit.js`) | Implemented; deliberately not triggered live to avoid locking shared dev accounts | **PASS (Code) / NOT TRIGGERED LIVE** |

---

## 7. Organisation & Project Isolation Results

1. **Client-to-Organisation Boundary:** `authenticate.js:68-80` loads the active membership from `ct_memberships` and binds `req.auth.organisationId` server-side — never trusting client-supplied `organisationId`. Live test confirmed `GET /client/projects?organisationId=00000000-0000-4000-8000-000000000000` returns `422`.
2. **Project-Scoped Role Isolation (`client_manager`):** Live test proved `client_admin` sees `2` ABC Care Home projects while `client_manager` sees only `1` assigned project, and requesting the 2nd ABC Care Home project ID directly as `client_manager` returns `404 NOT_FOUND`.
3. **Staff-to-Client Namespace Separation:** Verified in both `backend/tests/unit/permissions.test.js` (PASS) and `frontend/tests/d4-mp3-auth-rbac.test.js` (PASS): staff roles hold `0` `client.*` permissions and client roles hold `0` staff permissions. Live `consultant` calling `GET /client/organisation` returned `403`.
4. **Learner Course Isolation Gap (`D4-02`):** While `ct_training_assignments` isolates `/client/training/my-assignments` by `user_id` + `organisation_id`, the underlying course list/detail/LMS/quiz endpoints still expose all active courses to any authenticated `client_learner` regardless of assignment status.

---

## 8. Frontend / Backend Contract Discrepancies

| ID | Area | Frontend / Doc Expectation | Actual Backend Behaviour | File References |
|---|---|---|---|---|
| **C4-04 / D4-06** | Client Dashboard & RBAC Docs | `ROLE_PERMISSIONS.md:51-55` lists `client.dashboard: ✓` for all 5 client roles | Commit `d46de6f` removed `client.dashboard` from `DEFAULT_CLIENT_PERMISSIONS`; `GET /client/dashboard` returns `403` live for `client_admin` | `backend/src/core/middleware/authorize.js:70-120`, `backend/src/modules/consulting/dashboard/dashboard.routes.js`, `docs/consulting-portal/ROLE_PERMISSIONS.md:51-55` |
| **C4-06 / D4-15** | Auth Response Envelope | `API_CONTRACTS.md:12` specifies `{ data, meta }` envelope | `POST /auth/login` returns `{ token, user }` and `GET /auth/me` returns flat Session object (frontend handles actual shape correctly) | `backend/src/modules/consulting/auth/auth.controller.js`, `docs/consulting-portal/API_CONTRACTS.md:12` |
| **D4-10** | Learner Portal Readiness Flag | `PORTAL_EXPERIENCES.learner.backendReady` is `false` | Backend supports `client_learner` auth, LMS modules/lessons/quizzes, certificates, and assignments | `frontend/src/portals.js:47` |
| **D4-12** | Demo Access Accounts | `seed.js:31-48` defines `learner@abc-care.demo.test` | `DEMO_ACCOUNTS` in `App.jsx:64-71` only lists 6 accounts (omits `Client Learner`) and renders them on `/learner/login` | `frontend/src/App.jsx:64-71`, `backend/prisma/seed.js:31-48` |
| **D4-03** | Live Role Permission Counts | `authorize.js` grants `client_admin` 29, `client_manager` 22, `consultant` 24 perms | `beaumont_dev` `ct_settings` row `rbac.role_permissions` overrides live responses to 24, 18, and 23 perms respectively | `backend/src/core/middleware/authorize.js`, `ct_settings` (`beaumont_dev`) |

---

## 9. Previous Findings Status (`D4-01` through `D4-10`)

All 10 findings from D4-MP1 and D4-MP2 were re-verified at HEAD `2641794`. **No D1/D2/D3 commits landed since D4-MP2**, so all 10 remain **OPEN**:

| ID | Severity | Owner | Status at `2641794` | Summary |
|---|---|---|---|---|
| **D4-01** | **P0** | D2 | **OPEN** | `frontend/src/components/ProjectsPage.jsx:163-245, 631-715` merge corruption causes `ReferenceError` runtime crash when rendering ProjectsPage. |
| **D4-02** | **P0 / HIGH** | D1 | **OPEN** | `client_learner` can list, view, and attempt unassigned active courses (`training.service.js:87-105`, `training.lms.service.js:444-458, 951-963`). |
| **D4-03** | **P0** | D1 / Ops | **OPEN** | Local `beaumont_dev` has 4 pending Prisma migrations (`15/19`) and stale `ct_settings` `rbac.role_permissions` override (re-confirmed live in MP3: `client_admin` `24/29`, `client_manager` `18/22`, `consultant` `23/24`). |
| **D4-04** | **P1** | D2 | **OPEN** | 17 undefined CSS classes, 4 undefined CSS custom properties (`--danger`, `--surface-card`, `--surface-hover`, `--brand-primary`), 10 hardcoded HEX values (incl. `#1f4e79`), and 2 duplicate `@media` blocks. |
| **D4-05** | **P1** | D2 | **OPEN** | 4 pre-existing D2 frontend tests fail with `ENOENT` when executed from `frontend/` cwd (our new D4-MP2 & D4-MP3 tests use `import.meta.url` and pass from both cwds). |
| **D4-06** | **P2** | D1 | **OPEN** | `client.dashboard` permission removed in `d46de6f`, leaving `GET /client/dashboard` orphaned (`403` live for `client_admin`). |
| **D4-07** | **P2** | D1 | **OPEN** | `certificate.routes.js:16-17` weakened `Cache-Control: private, no-store` → `no-store` and bypassed `storage.buildContentDisposition`. |
| **D4-08** | **P2** | D2 | **OPEN** | `frontend/src/components/ClientOrganisationPage.jsx:16-21` omits `client_learner` from the `CLIENT_ROLES` invite dropdown. |
| **D4-09** | **P3** | D2 | **OPEN** | Unused dead component `frontend/src/components/LearnerDashboardPanel.jsx` (370 lines). |
| **D4-10** | **P3** | D2 | **OPEN** | `frontend/src/portals.js:47` still hardcodes `LEARNER.backendReady: false` with stale comment. |

---

## 10. New Defects & Discrepancies Discovered in D4-MP3

| ID | Severity | Owner | File Reference | Description |
|---|---|---|---|---|
| **D4-11** | **P2** | D1 | `docs/consulting-portal/ROLE_PERMISSIONS.md:51-55` | Documentation drift: `ROLE_PERMISSIONS.md` still grants `client.dashboard` to all 5 client roles even though `authorize.js` (`d46de6f`) removed it. |
| **D4-12** | **P2** | D2 | `frontend/src/App.jsx:64-71` | `DEMO_ACCOUNTS` omits `Client Learner` (`learner@abc-care.demo.test`) despite `seed.js:31-48` defining it, and `/learner/login` displays the 6 non-learner demo buttons when `VITE_DEMO_MODE=true`. |
| **D4-13** | **P3** | D2 | `frontend/src/App.jsx:382-386` | `/learner/login` is a copy variant of `LoginPage` posting to shared `POST /auth/login` without role-type guidance or separate `/client/login` route; any staff or client user can log in via `/learner/login` and be redirected to their own portal. |
| **D4-14** | **P3** | D2 | `frontend/src/App.jsx:144` | Dead unused React state: `const [mfaPendingToken, setMfaPendingToken] = useState("");` is never read or written. |
| **D4-15** | **P3** | D1 | `docs/consulting-portal/API_CONTRACTS.md:12` | Auth endpoints (`POST /auth/login`, `GET /auth/me`) return flat payloads rather than `{ data, meta }` as described in `API_CONTRACTS.md` (tracked under `C4-06` in D4-MP2; formally logged as D4-15). |
| **D4-16** | **P1 (Env/Ops)** | D1 / Ops | Local `beaumont_dev` vs `backend/prisma/seed.js:31-48` | `learner@abc-care.demo.test` is missing from `beaumont_dev` (`POST /auth/login` returns `401`), blocking live end-to-end learner verification until migrations + `npm run db:seed` are executed. |

---

## 11. Test Execution Results

### 11.1 New Additive D4-MP3 Test Suite

- **File Created:** `frontend/tests/d4-mp3-auth-rbac.test.js` (7 tests, path-resolved via `import.meta.url`, zero external dependencies)
- **Coverage:**
  1. Actual repository roles vs `DEFAULT_STAFF_PERMISSIONS` / `DEFAULT_CLIENT_PERMISSIONS` (4 staff, 5 client, strict zero-overlap namespace separation).
  2. Role-based landing redirects (`defaultRouteForUser`) and portal experience resolution (`resolvePortalExperience`) for all 9 roles.
  3. Strict client-to-staff route denial across all 5 client roles.
  4. Exact staff RBAC route & course-builder boundaries (`super_admin`, `admin`, `consultant`, `trainer`).
  5. Learner self-service isolation (`canShowLearnerDashboard`) & `client_manager` compliance/assignment gating.
  6. Mocked `fetch` auth lifecycle (`Bearer` header, `204` logout, `403` no-session-wipe, `401` session-expiry hook & `skipUnauthorizedHook`).
  7. Backend & frontend auth security invariants (`HS256`, `tokenVersion`, archived-org check, self-role-change guard, `/learner/login` route presence).

### 11.2 Execution Summary Table

| Suite / Command | Working Directory | Passed | Failed | Skipped | Blocked | Notes |
|---|---|---|---|---|---|---|
| `node --test frontend/tests/d4-mp3-auth-rbac.test.js` | Repo root | **7** | 0 | 0 | 0 | `139.7ms` |
| `node --test tests/d4-mp3-auth-rbac.test.js` | `frontend/` | **7** | 0 | 0 | 0 | `197.5ms` — proves cwd independence |
| `node --test frontend/tests/*.test.js` | Repo root | **70** | 0 | 0 | 0 | `308.3ms` (includes D2 regression + 5 D4-MP2 + 7 D4-MP3 tests) |
| `node --test backend/tests/unit/*.test.js` | Repo root (unsandboxed for ClamAV loopback) | **41** | 0 | 0 | 0 | `673.6ms` (in sandbox, 1 ClamAV loopback TCP test errors with `EPERM`; passes cleanly unsandboxed) |
| Controlled live API Auth/RBAC/IDOR checks (`http://127.0.0.1:4000/api/consulting`) | N/A | **35** | **1** (`D4-06` `/client/dashboard` `403`) | 0 | **2** (`D4-16` learner login `401`; `D4-03` stale perm counts noted) | 38 total HTTP checks executed; all sessions logged out cleanly |
| `backend/tests/integration/*.test.js` (27 files), `security/*.test.js` (7 files), `tenant-isolation/*.test.js` (3 files) | N/A | 0 | 0 | 0 | **37 files** | **BLOCKED:** Running requires provisioning/resetting isolated `beaumont_test` DB via `prepare-test-db.js`; D4 strict non-destructive rule prohibits DB mutation. |
| Interactive Browser QA (Chrome DevTools / Playwright) | N/A | 0 | 0 | 0 | **ALL** | **BLOCKED:** macOS Chrome `DevToolsActivePort` returns `EPERM` in this execution environment. |

---

## 12. Production Build Results

- **Command:** `frontend/node_modules/.bin/vite build frontend --outDir /tmp/d4-mp3-dist --emptyOutDir && rm -rf /tmp/d4-mp3-dist`
- **Status:** **PASS** (`919ms`, `78 modules transformed`, exit code `0`)
- **Output Summary:**
  - `index.html`: `1.02 kB` (`gzip: 0.53 kB`)
  - `assets/beaumont-icon-*.png`: `51.30 kB`
  - `assets/index-*.css`: `81.77 kB` (`gzip: 13.57 kB`)
  - `assets/index-*.js`: `689.32 kB` (`gzip: 169.71 kB`, standard Vite >500 kB chunk-size informational warning only)
- **Workspace Safety:** Tracked `frontend/dist/index.html` and all pre-existing workspace files were untouched.

---

## 13. Blockers & Developer Ownership Handoffs

| Owner | Action Items | Tracking IDs |
|---|---|---|
| **Developer 1 (Backend & DB)** | 1. Enforce assigned-course-only access for `client_learner` in `training.service.js` and `training.lms.service.js`.<br>2. Decide whether to restore `client.dashboard` or remove orphaned `GET /client/dashboard` and sync `ROLE_PERMISSIONS.md` & `API_CONTRACTS.md`.<br>3. Restore `Cache-Control: private, no-store` and `storage.buildContentDisposition` in `certificate.routes.js:16-17`.<br>4. Provide clean migration/seed guidance to reconcile `ct_settings` `rbac.role_permissions` after new permissions are added. | `D4-02`, `D4-03`, `D4-06`, `D4-07`, `D4-11`, `D4-15` |
| **Developer 2 (Frontend)** | 1. Fix P0 merge corruption `ReferenceError` in `ProjectsPage.jsx:163-245, 631-715`.<br>2. Update `portals.js:47` (`LEARNER.backendReady: true`), add `Client Learner` to `DEMO_ACCOUNTS` (and align `/learner/login` demo buttons), add `client_learner` to `ClientOrganisationPage.jsx` invite dropdown, remove dead `mfaPendingToken` state (`App.jsx:144`) and unused `LearnerDashboardPanel.jsx`.<br>3. Fix 17 undefined CSS classes / 4 undefined tokens / hardcoded HEX in CSS and fix 4 cwd-sensitive D2 test file paths. | `D4-01`, `D4-04`, `D4-05`, `D4-08`, `D4-09`, `D4-10`, `D4-12`, `D4-13`, `D4-14` |
| **Ops / Environment** | 1. Apply the 4 pending Prisma migrations (`16–19`) to `beaumont_dev`, refresh/clear stale `rbac.role_permissions` in `ct_settings`, and run `npm run db:seed` so `learner@abc-care.demo.test` exists for live learner QA.<br>2. Provision isolated `beaumont_test` database to execute the 37 backend integration/security/tenant-isolation test files.<br>3. Execute live browser E2E QA in an unrestricted browser session (outside macOS `DevToolsActivePort` `EPERM`). | `D4-03`, `D4-16` |

---

## 14. Updated Production-Readiness Assessment

**Production Ready: NO**

While core authentication cryptography (`HS256`), server-side JWT revocation (`token_version`), self-elevation blocks, and project-scoped client IDOR protection (`404` on unassigned project IDs) are solid and verified live, production release remains **BLOCKED** until:
1. **`D4-01` (P0):** `ProjectsPage.jsx` runtime crash is fixed.
2. **`D4-02` (P0/HIGH):** `client_learner` is blocked from viewing/attempting unassigned active courses.
3. **`D4-03` & `D4-16` (P0/P1):** Pending Prisma migrations, stale `ct_settings` RBAC overrides, and learner seed data are reconciled and re-verified live.
4. **Full Verification:** The 37 DB-backed backend integration/security/isolation test files and full browser E2E flows pass cleanly.
