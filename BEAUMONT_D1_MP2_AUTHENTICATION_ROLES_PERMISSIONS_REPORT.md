# BEAUMONT_D1_MP2_AUTHENTICATION_ROLES_PERMISSIONS_REPORT.md

**Task:** D1-MP2 — Authentication, Role-Based Access Control & Permission Foundation  
**Repository:** `d:\Kiaan Project\BEAUMONT CONSULTIN` (`BEAUMONT-CONSULTING`)  
**Date:** 2026-12-23  
**Base Commit:** `564ce59` (`Complete Apple-inspired UI verification, Roles & Permissions styling, responsive fixes, and dev auth rate limit`)  
**Reference Blueprint:** `BEAUMONT_BACKEND_ARCHITECTURE_AND_IMPLEMENTATION_BLUEPRINT.md` (D1-MP1)  
**Git Actions:** No commits or pushes made.  
**Frontend Changes:** **None** (`frontend/**` untouched).

---

## 1. Executive Summary

The existing Beaumont Consulting & Training backend already implements a hardened, production-oriented authentication, MFA, lockout, token-revocation, RBAC, and tenant-isolation architecture. **No second auth system, no duplicate user/role/permission tables, and no existing permission removals were introduced.**

After auditing all authentication, membership, RBAC, and training access paths against the client's expanded **Consulting Portal + Online Training / LMS** requirements, **two genuine gaps** were identified and fixed with minimal, strictly additive changes:

1. **Missing least-privilege LMS learner role & foundation permissions:** Existing client roles (`client_admin`, `client_director`, `client_manager`, `client_training_coordinator`) all carry consulting or org-wide training administration access and cannot safely serve as frontline learners. Added `client_learner` to the existing `ClientRole` enum (`ct_memberships.role`), plus additive LMS foundation permission keys on staff and client roles (`training.assign`, `training.compliance.read`, `client.training.assign`, `client.training.compliance.read`, `client.training.self.read`, `client.training.self.complete`, `client.training.certificates.self.read`).
2. **In-org learner privacy leak on existing training endpoints:** `GET /client/training/sessions/:sessionId`, `GET /client/training/certificates`, and `clientDashboard().training` returned org-wide sessions, attendee names/emails, and certificates to every client role holding `client.training.read`. Added `scope.restrictToSelfTraining` (`client_learner` only) to `authorize.js` and enforced it in `training.repository.js` and `training.service.js` — leaving all existing 8 roles' behaviour 100% unchanged.

All verification tests pass: **156 passed** on the initial full-suite run (+ **1** assertion update in `mp7-full-matrix.test.js` from 8 roles → 9 roles, subsequently re-run and passed **3/3**; **3** env/OS-dependent tests skipped — disclosed in Section 17).

---

## 2. Existing Authentication Architecture

| Component | Classification | File Path | Evidence |
|---|---|---|---|
| Password login | **EXISTING** | `backend/src/modules/consulting/auth/auth.routes.js`, `auth.service.js` | `POST /api/consulting/auth/login` (case-insensitive email lookup, bcrypt cost `12`, timing-equalised via `DUMMY_HASH`) |
| Logout / session invalidation | **EXISTING** | `auth.routes.js`, `auth.service.js` (`logoutEverywhere`) | `POST /api/consulting/auth/logout` increments `ct_users.token_version`, revoking all devices immediately |
| User invitation & onboarding | **EXISTING** | `memberships/membership.service.js`, `staff/staff.service.js`, `auth/token.service.js`, `auth.service.js` (`acceptInvite`) | Single-use SHA-256 hashed 7-day token in `ct_user_tokens` (`purpose='invite'`). `devInviteToken` returned only outside production |
| Password reset | **EXISTING** | `auth.routes.js`, `auth.service.js` (`forgotPassword`, `resetPassword`) | Timing-equalised (`MIN_FORGOT_PASSWORD_MS=100`), generic 200 message, single-use SHA-256 hashed 1-hour token, bumps `token_version` & clears lockout |
| Access JWT & verification | **EXISTING** | `backend/src/core/middleware/authenticate.js` | `HS256`, audience `'beaumont-consulting'`, default expiry `8h` (`JWT_EXPIRES_IN`). Re-reads `ct_users` + `ct_memberships` + `ct_organisations` on **every request** |
| Refresh tokens | **MISSING (by design)** | `authenticate.js` | Stateless 8h access JWT only (no refresh-token rotation table). Not added in D1-MP2 to avoid unnecessary auth redesign |
| Email verification | **PARTIALLY IMPLEMENTED (implicit via invite)** | `auth.service.js` (`acceptInvite`) | Invite link proves mailbox possession when activating account; no separate post-signup verification flag |
| MFA (TOTP + recovery codes) | **EXISTING** | `backend/src/core/security/mfa.js`, `auth.service.js` | RFC 6238 SHA1 6-digit TOTP, AES-256-GCM secret encryption (`v1:iv:tag:ct`), 10 SHA-256 hashed single-use recovery codes (`ct_mfa_recovery_codes`), 5-min `mfa_pending` token (`aud='beaumont-consulting-mfa'`), `MFA_REQUIRED_FOR_STAFF` guard |
| Account activation / deactivation | **EXISTING** | `membership.service.js`, `staff.service.js`, `authenticate.js` | Deactivation sets `status='deactivated'` + bumps `token_version`; `loadPrincipal()` blocks `invited`, `deactivated`, and archived-org users immediately |
| Failed login & lockout | **EXISTING** | `auth.service.js` | Locks account after `5` failed login or MFA attempts for `15` minutes (`failed_login_count`, `locked_until`) |
| Rate limiting | **EXISTING** | `backend/src/core/middleware/rateLimiter.js` | `apiLimiter` (`300/min`, `10000` in test) and `authLimiter` (`20/15m` prod, `200/15m` dev, `1000` in test); pluggable store factory (`memory` default) |
| Error handling & audit | **EXISTING** | `core/errors/errorHandler.js`, `core/middleware/auditLogger.js` | Safe `{ error: { code, message, details? } }`; no SQL/stack leaks; `audit()` strips `password|token|secret|hash` metadata keys |
| Platform SSO integration hook | **EXISTING (placeholder)** | `authenticate.js` (`verifyCredentialToken`), `ct_users.platform_user_id` | Reserved for future Beaumont Connect SSO integration |

---

## 3. Existing Login & Session Implementation

- **Database tables reused (no new auth tables):**
  - `ct_users` (credentials, `user_type`, `staff_role`, `status`, `token_version`, lockout fields, `mfa_secret_encrypted`, `mfa_enabled_at`, `platform_user_id`)
  - `ct_memberships` (`user_id` UNIQUE → single organisation per client user, `role` = `ClientRole`)
  - `ct_staff_assignments` (`(organisation_id, user_id)` UNIQUE → staff org access)
  - `ct_user_tokens` (SHA-256 `token_hash` UNIQUE, `purpose`, `expires_at`, `used_at`)
  - `ct_mfa_recovery_codes` (SHA-256 `code_hash`, `used_at`)
  - `ct_settings` (`key = 'rbac.role_permissions'` for live RBAC overrides loaded at server start)
- **Request authentication flow:**
  1. `authenticate()` verifies Bearer `HS256` token and audience `'beaumont-consulting'`.
  2. `loadPrincipal(claims.sub)` queries `ct_users` (must be `active`), plus `ct_memberships` joined to `ct_organisations` for clients (org must not be `archived`).
  3. Checks `principal.tokenVersion === claims.tv` (rejects revoked/logged-out/role-changed tokens with `401`).
  4. `enforceStaffMfa` blocks staff without MFA on `/admin/*` and `/me/*` with `403 MFA_REQUIRED` when `MFA_REQUIRED_FOR_STAFF=1|true`.
  5. `requireUserType('staff' | 'client')` enforces hard separation between `/admin/*` and `/client/*`.
  6. `attachScope` computes `req.scope` per request from `ct_staff_assignments` (staff) or `ct_memberships` (client).
  7. `requirePermission(...)` checks live permissions via `permissionsFor(req.principal)`.

---

## 4. Existing Roles & Permissions (Verified Before & After)

All 8 pre-existing roles were verified in `backend/prisma/schema.prisma`, `backend/src/core/constants/consulting.js`, `backend/src/core/middleware/authorize.js`, `backend/src/modules/consulting/index.js`, and `docs/consulting-portal/ROLE_PERMISSIONS.md`:

- **Staff roles (4 — unchanged):** `super_admin`, `admin`, `consultant`, `trainer`.
- **Client roles (4 existing + 1 additive = 5):** `client_admin`, `client_director`, `client_manager`, `client_training_coordinator`, **`client_learner` (new)**.
- **Invariants verified by `backend/tests/unit/permissions.test.js`:**
  - Every role in `C.STAFF_ROLES` and `C.CLIENT_ROLES` has a matching entry in `STAFF_PERMISSIONS` / `CLIENT_PERMISSIONS`, with none extra.
  - All client roles hold **only** `client.*` permissions; staff roles hold **no** `client.*` permissions.
  - Malformed or unknown principals receive `[]`.

---

## 5. Role–Permission Matrix (Post D1-MP2)

### 5.1 Staff Roles (`/api/consulting/admin`)

| Functional Area | `super_admin` (40) | `admin` (38) | `consultant` (24) | `trainer` (13) |
|---|---|---|---|---|
| Dashboard | `dashboard.admin` | `dashboard.admin` | `dashboard.admin` (assigned) | `dashboard.admin` (assigned) |
| Organisations | `org.read/create/update/archive`, `org.users.manage`, `org.staff.assign` | same | `org.read` (assigned) | `org.read` (assigned) |
| Staff & RBAC Matrix | `staff.read`, `staff.manage` | `staff.read` | — | — |
| Projects | `project.read`, `project.write` | same | same (assigned) | — |
| Deliverables | `deliverable.read`, `deliverable.write` | same | same (assigned) | — |
| Documents | `document.read`, `document.write` | same | same (assigned) | `document.read` (assigned) |
| Actions & Meetings | `action.read/write`, `meeting.read/write` | same | same (assigned) | — |
| Training (existing) | `course.read/manage`, `session.read/create/manage`, `attendance.manage`, `certificate.issue` | same | `course.read`, `session.read` | `course.read`, `session.read/manage`, `attendance.manage`, `certificate.issue` (own sessions) |
| **LMS Foundation (NEW)** | **`training.assign`, `training.compliance.read`** | **`training.assign`, `training.compliance.read`** | **`training.compliance.read`** (assigned) | **`training.assign`, `training.compliance.read`** (assigned) |
| Messages / Notifications | `message.read/write`, `notification.read` | same | same | `notification.read` |
| Reports | `report.read`, `report.training.read`, `report.activity.read` | `report.read`, `report.training.read` | `report.read`, `report.training.read`, `report.activity.read` | `report.training.read` |
| Settings / Support / Audit | `settings.read/write`, `preferences.manage`, `support.read/write`, `audit.read` | same | `preferences.manage`, `support.read/write` | `preferences.manage` |

### 5.2 Client Roles (`/api/consulting/client`)

| Functional Area | `client_admin` (31) | `client_director` (30) | `client_manager` (23) | `client_training_coordinator` (14) | `client_learner` (10, NEW) |
|---|---|---|---|---|---|
| Dashboard / Org | `client.dashboard`, `client.org.read` | same | same | same | same |
| Client Users | `client.users.read`, `client.users.manage` | `client.users.read` | — | — | — |
| Projects | `client.projects.read` | same | `client.projects.read` (member projects) | — | — |
| Deliverables | `read`, `feedback`, `approve` | `read`, `feedback`, `approve` | `read`, `feedback` | — | — |
| Documents | `read`, `upload`, `review`, `approve` | `read`, `upload`, `review`, `approve` | `read`, `upload`, `review` | `read` | — |
| Actions & Meetings | `actions.read/update`, `meetings.read` | same | same | — | — |
| Training (existing) | `client.training.read`, `client.training.book` | same | `client.training.read` | `client.training.read`, `client.training.book` | `client.training.read` *(own booked sessions only)* |
| **LMS Management (NEW)** | **`client.training.assign`, `client.training.compliance.read`** | **`client.training.assign`, `client.training.compliance.read`** | **`client.training.compliance.read`** | **`client.training.assign`, `client.training.compliance.read`** | — |
| **LMS Self-Service (NEW)** | **`self.read`, `self.complete`, `certificates.self.read`** | same | same | same | **`client.training.self.read`, `client.training.self.complete`, `client.training.certificates.self.read`** |
| Messages / Notifications | `messages.read/write`, `notifications.read` | same | same | `notifications.read` | `notifications.read` |
| Reports | `client.reports.read`, `client.reports.training.read` | same | `client.reports.read` | `client.reports.training.read` | — |
| Preferences & Support | `preferences.manage`, `support.read/write` | same | same | same | same |

*(Note: Full permission names for `self.*` are `client.training.self.read`, `client.training.self.complete`, and `client.training.certificates.self.read`.)*

---

## 6. Learner Account Architecture Decision

**Selected Option:** **Option B — Dedicated `client_learner` role inside the existing `ClientRole` enum / `ct_memberships` table.**

**Why existing roles were insufficient:**
- `client_admin`, `client_director`, and `client_manager` hold consulting portal permissions (`projects`, `deliverables`, `documents`, `actions`, `meetings`, `messages`). Granting frontline training learners those roles would violate least privilege.
- `client_training_coordinator` holds org-wide `client.training.book` and `client.reports.training.read` and sees every booking/email and certificate in the organisation.

**Why a new `UserType` or second auth system was rejected:**
- Would duplicate `ct_users`, `ct_user_tokens`, MFA, lockout, login, password reset, invite flows, and risk inconsistent revocation or tenant-scoping bugs.

**Why `client_learner` in `ct_memberships` is the safest minimal design:**
- Reuses 100% of existing auth, MFA, password reset, invite onboarding (`POST /admin/organisations/:orgId/users` and `POST /client/users`), deactivation, and org-archive enforcement.
- Enforces strict 1-organisation tenant isolation via `ct_memberships.user_id` UNIQUE.
- Existing client users (`client_admin`, `client_director`, `client_manager`, `client_training_coordinator`) also received `client.training.self.*` so a manager can take mandatory courses **without duplicate user records**.
- Future internal Beaumont staff learners can reuse `ct_users.id` directly when LMS enrolment tables are introduced in later phases.

---

## 7. Consulting Client Access Analysis

- Existing client roles (`client_admin`, `client_director`, `client_manager`, `client_training_coordinator`) retain **every single existing permission** unchanged.
- All Consulting Portal endpoints (`/client/dashboard`, `/client/organisation`, `/client/organisation/logo`, `/client/users`, `/client/projects`, `/client/deliverables`, `/client/folders`, `/client/documents`, `/client/actions`, `/client/meetings`, `/client/messages`, `/client/notifications`, `/client/reports`, `/client/support`) remain intact and enforced server-side.
- `client_manager` remains restricted to `ct_project_members` projects and org-wide/member-project shared documents.
- `client_learner` receives `403 FORBIDDEN` on all consulting endpoints (`projects`, `deliverables`, `documents`, `actions`, `meetings`, `messages`, `users`, `reports`).

---

## 8. LMS Access Analysis

- **Manager / Trainer / Coordinator access:**
  - `super_admin`, `admin`, `trainer` (assigned orgs), `client_admin`, `client_director`, `client_training_coordinator` hold `assign` + `compliance.read` permissions for upcoming LMS assignment and compliance endpoints.
  - `consultant` (assigned orgs) and `client_manager` (own org) hold `compliance.read` permissions without course-creation privileges.
- **Learner access:**
  - `client_learner` can view `/client/dashboard` (consulting sections return `null`), `/client/organisation`, active `/client/training/courses`, **only their own booked sessions** on `/client/training/sessions`, **only their own booking** inside session detail (no other attendees' names/emails), and **only their own certificates** on `/client/training/certificates`.
  - `client_learner` cannot book others, cannot assign courses, cannot read org-wide training reports, and cannot administer courses (`403`).
- **Notifications:** Verified in `notification.service.js`: `clientRecipientsForOrg()` excludes `client_learner` from consulting notifications, while `trainingSessionRecipients()` notifies booked learners only for their own session.

---

## 9. Organisation & Learner Isolation Analysis

| Isolation Layer | Mechanism | Verified By |
|---|---|---|
| Area separation | `requireUserType('staff')` on `/admin`, `requireUserType('client')` on `/client` | `cross-tenant.test.js`, `mp7-full-matrix.test.js`, `learner-rbac.test.js` |
| Tenant scoping | `buildScope()` → `orgScope()` / `assertOrgInScope()` returning `404` on cross-tenant IDs | `cross-tenant.test.js`, `documents-cross-tenant.test.js`, `mp7-full-matrix.test.js` |
| Project scoping (`client_manager`) | `scope.restrictToProjectMembership` in `project.repository.js` | `cross-tenant.test.js` |
| Trainer scoping (`trainer`) | `s.trainer_id = principal.id` in `training.repository.js` | `training.test.js` |
| **Learner scoping (`client_learner`, NEW)** | `scope.restrictToSelfTraining` in `authorize.js`, enforced in `training.repository.js` (`visibleSessionFilter`, `visibleBookingFilter`, `listBookingsForSession`) and `training.service.js` (`getSession`, `listClientCertificates`), automatically scoping `dashboard.service.js` `trainingCounts()` | **`learner-rbac.test.js`** |
| Client request spoofing | Zod `.strict()` rejects `organisationId`, `userType`, `staffRole`, etc. (`422`) | `privilege.test.js`, `cross-tenant.test.js`, `learner-rbac.test.js` |

---

## 10. Security Vulnerabilities Identified

| ID | Finding | Severity | Status in D1-MP2 |
|---|---|---|---|
| **V-1** | Org-wide exposure of session bookings (`attendeeName`/`attendeeEmail`), unbooked sessions, certificates, and dashboard training counts if a learner role holds `client.training.read` | **HIGH** | **FIXED** via `scope.restrictToSelfTraining` |
| **V-2** | Lack of least-privilege `client_learner` role would force overloading consulting or coordinator roles for LMS learners | **HIGH** | **FIXED** via additive `client_learner` role & LMS permission keys |
| **V-3** | `POST /admin/training-sessions/:sessionId/materials/upload` lacks `uploadRateLimit` (noted in D1-MP1) | **MEDIUM** | **Left unchanged** (outside auth/RBAC scope; recommended for Phase 1/training pass) |
| **V-4** | `authenticate.js` / `localStorage` JWT storage on frontend (`frontend/src/api.js`) | **MEDIUM** | **Left unchanged** (requires coordinated frontend + backend cookie/CSRF migration) |
| **V-5** | Process-local RBAC override cache (`authorize.js`) & in-memory rate-limit stores (`rateLimiter.js`, `uploadRateLimit.js`) | **MEDIUM** (multi-instance) | **Left unchanged** (documented for horizontal scaling) |
| **V-6** | `auth.service.js` `acceptInvite()` activates `ct_users.status='active'` even if the user's organisation was archived after invite (still blocked from login by `loadPrincipal()`) | **INFORMATIONAL** | **Left unchanged** (safe; no login bypass possible) |

---

## 11. Features Already Implemented (Preserved Untouched)

- Login, logout-everywhere, JWT `HS256` verification, per-request `token_version` / status / org-archive checks (`authenticate.js`, `auth.service.js`).
- Invite creation/resend/acceptance, timing-equalised forgot-password and single-use password reset (`token.service.js`, `auth.service.js`).
- TOTP MFA setup/confirm/verify/disable/recovery-code regeneration with AES-256-GCM encryption and `MFA_REQUIRED_FOR_STAFF` (`core/security/mfa.js`).
- Brute-force lockout (5 attempts / 15 min) and rate limiting (`rateLimiter.js`).
- Dynamic Roles & Permissions persistence (`ct_settings.rbac.role_permissions`) restricted to `staff.manage` (`super_admin` only) with locked core permissions.
- Staff account management (`staff.routes.js`, `staff.service.js`), client user management (`membership.routes.js`, `membership.service.js`), last-admin protection, self-role/status edit prevention.
- Audit logging with secret-key stripping (`auditLogger.js`).
- Full Consulting Portal tenant isolation and resource authorization.

---

## 12. Features Newly Implemented (D1-MP2)

1. Added `client_learner` to `CLIENT_ROLES` (`consulting.js`), Prisma `enum ClientRole` (`schema.prisma`), and additive migration `20261223112000_ct_client_learner_role/migration.sql`.
2. Added additive LMS foundation permissions in `authorize.js` (`training.assign`, `training.compliance.read`, `client.training.assign`, `client.training.compliance.read`, `client.training.self.read`, `client.training.self.complete`, `client.training.certificates.self.read`) and `client_learner` role mapping.
3. Added `client_learner` entry to `buildRolesPermissionsPayload()` in `backend/src/modules/consulting/index.js` (so `GET /admin/roles-permissions` stays accurate).
4. Added `restrictToSelfTraining: principal.clientRole === 'client_learner'` to `buildScope()` in `authorize.js`.
5. Enforced learner-only isolation in `training.repository.js` (`visibleSessionFilter`, `visibleBookingFilter`, `listBookingsForSession`) and `training.service.js` (`getSession`, `listClientCertificates`), automatically securing `dashboard.service.js` `trainingCounts()`.
6. Updated `docs/consulting-portal/ROLE_PERMISSIONS.md` to mirror `authorize.js`.
7. Added `backend/tests/security/learner-rbac.test.js` (5 test cases) and updated the hardcoded role-count assertion in `backend/tests/tenant-isolation/mp7-full-matrix.test.js` (8 roles → 9 roles).

---

## 13. Features Intentionally Left Unchanged

- `auth.routes.js`, `auth.service.js`, `authenticate.js`, `token.service.js`, `mfa.js`, `rateLimiter.js`, `cors.js`, `validate.js`, `errorHandler.js`, `auditLogger.js`.
- `membership.routes.js`, `membership.service.js`, `membership.validation.js` (already derive valid client roles dynamically from `C.CLIENT_ROLES`).
- `staff.routes.js`, `staff.service.js`.
- All existing consulting modules (`organisations`, `projects`, `deliverables`, `folders`, `documents`, `document-reviews`, `actions`, `meetings`, `messages`, `notifications`, `reports`, `settings`, `support`).
- Course builder, video streaming, quiz engine, automated PDF certificates, and renewal reminder scheduler (deferred to later D1 tasks as instructed).
- All `frontend/**` files.

---

## 14. Database Modifications

- **Schema:** `backend/prisma/schema.prisma` — added `client_learner` to `enum ClientRole`.
- **Migration:** `backend/prisma/migrations/20261223112000_ct_client_learner_role/migration.sql` — single additive `ALTER TABLE ct_memberships MODIFY COLUMN role ENUM(..., 'client_learner') NOT NULL`.
- **Backward compatibility & reversibility:** Zero existing rows dropped or modified; all 4 existing enum values retained in identical order. Rollback SQL is included as a header comment in the migration file (safe whenever no `ct_memberships` rows use `client_learner`).
- **Applied to:** `beaumont_test` only (via `npm test` / `prepare-test-db.js`). **Not** applied to `beaumont_dev` or production.
- **Prisma client generation note:** `prisma validate` succeeded. `prisma generate` encountered Windows `EPERM` renaming `query_engine-windows.dll.node` because an external running backend Node process holds the DLL locked. Runtime queries use `Prisma.$queryRaw`/`$executeRaw` (`db.js`), so tests ran cleanly; stop the dev server and re-run `npm run prisma:generate` and `npm run migrate:deploy` when ready to update `beaumont_dev`.

---

## 15. API Modifications

- **No breaking API changes.** Every existing endpoint path, HTTP method, request body, and response shape is preserved.
- **Additive enum value:** `POST/PATCH /admin/organisations/:orgId/users` and `POST/PATCH /client/users` now accept `role: "client_learner"`.
- **Additive payload data:**
  - `GET /admin/roles-permissions` now returns `clientRoles` with **5** roles (including `client_learner`) and the additive LMS permission keys.
  - `/auth/login`, `/auth/mfa/verify`, and `/auth/me` include the new LMS permission keys in `user.permissions[]` for respective roles.
- **Security scoping tightening (learners only):** For `clientRole === 'client_learner'`, `GET /client/training/sessions`, `GET /client/training/sessions/:sessionId`, `GET /client/training/certificates`, and `GET /client/dashboard` (`training` counts) now return only the learner's own records. All other roles receive identical output to before.

---

## 16. Files Modified & Reasons

| File | Change Type | Reason & Backward Compatibility |
|---|---|---|
| `backend/prisma/schema.prisma` | Edit (+1 line) | Add `client_learner` to `enum ClientRole` |
| `backend/prisma/migrations/20261223112000_ct_client_learner_role/migration.sql` | New | Additive MySQL enum migration; preserves all existing rows |
| `backend/src/core/constants/consulting.js` | Edit (+1 line) | Add `'client_learner'` to `CLIENT_ROLES` (propagates to Zod schemas automatically) |
| `backend/src/core/middleware/authorize.js` | Edit | Add LMS foundation permissions + `client_learner` role + `scope.restrictToSelfTraining` |
| `backend/src/modules/consulting/index.js` | Edit (+1 line) | Expose `client_learner` in `buildRolesPermissionsPayload()` |
| `backend/src/modules/consulting/training/training.repository.js` | Edit | Enforce `scope.restrictToSelfTraining` on session, booking, and attendee queries |
| `backend/src/modules/consulting/training/training.service.js` | Edit | Pass `onlyUserId` in `getSession()` and filter `listClientCertificates()` for `client_learner` |
| `docs/consulting-portal/ROLE_PERMISSIONS.md` | Edit | Keep documentation in sync with `authorize.js` |
| `backend/tests/security/learner-rbac.test.js` | New | 5 security, least-privilege, privacy, and revocation tests for `client_learner` |
| `backend/tests/tenant-isolation/mp7-full-matrix.test.js` | Edit | Update hardcoded 8-role assertion to 9 roles (4 staff + 5 client) |
| `BEAUMONT_D1_MP2_AUTHENTICATION_ROLES_PERMISSIONS_REPORT.md` | New | This final report |

---

## 17. Tests Executed & Exact Results

### 17.1 Prisma Validation
- `npm run prisma:validate` → **PASSED** (`The schema at prisma\schema.prisma is valid`).
- `npm run prisma:generate` → **FAILED (env lock)**: `EPERM: operation not permitted, rename ... query_engine-windows.dll.node` due to running Windows Node process holding the DLL.

### 17.2 Full Backend Test Suite (`npm test` against `beaumont_test`)
- Migration deployment: **13/13 migrations applied** to `beaumont_test` (including `20261223112000_ct_client_learner_role`).
- Total reported by `node --test`: **160 tests** → **156 passed, 1 failed, 3 skipped** (`duration_ms: 125673.4944`).
- **Single failure (expected):** `tests/tenant-isolation/mp7-full-matrix.test.js:124` — asserted the pre-MP2 hardcoded 4-role `CLIENT_PERMISSIONS` key list (`client_learner` was the exact diff).
- **3 skipped (disclosed):**
  1. `mysql8: all expected tables exist...` — `MYSQL_TEST_URL is not configured`.
  2. `mysql8: folders, utf8mb4 names...` — `MYSQL_TEST_URL is not configured`.
  3. `resolveSafePath blocks traversal... symlink escapes` — symlink creation requires Administrator rights or Developer Mode on Windows (`EPERM`).
- **All 5 new `tests/security/learner-rbac.test.js` tests PASSED** (invite onboarding, least-privilege 403 matrix, dashboard null gating, in-org learner privacy & cross-tenant 404, 5-client-role matrix endpoint, deactivation JWT revocation).
- **All existing auth, MFA, password-reset, privilege, permissions, roles-permissions, cross-tenant, training, dashboard, documents, reports, actions, meetings, messages, notifications, settings/support, backup/restore, AV, and logo tests PASSED.**

### 17.3 Re-run After Updating `mp7-full-matrix.test.js`
- `node --test --test-concurrency=1 "tests/tenant-isolation/mp7-full-matrix.test.js"` → **3/3 PASSED, 0 failed, 0 skipped** (`duration_ms: 11225.7321`).

---

## 18. Backward Compatibility Verification

- Existing 4 staff roles (`super_admin`, `admin`, `consultant`, `trainer`) retain 100% of prior permissions and scope rules.
- Existing 4 client roles (`client_admin`, `client_director`, `client_manager`, `client_training_coordinator`) retain 100% of prior permissions, scope rules, and full org-wide training booking/certificate visibility.
- All existing integration, security, and tenant-isolation tests pass with zero contract changes.
- Existing `ct_settings.rbac.role_permissions` JSON rows remain valid (`client_learner` safely falls back to defaults when absent from older stored overrides).

---

## 19. Developer 2 Integration Contracts

Base URL: `/api/consulting`. All authenticated routes require `Authorization: Bearer <token>`.

| Flow | Method & Endpoint | Request Body | Key Response Fields |
|---|---|---|---|
| **Login** | `POST /auth/login` | `{ email, password }` | `{ token, user }` **or** `{ mfaRequired: true, mfaToken, expiresIn: 300 }` |
| **MFA Verify** | `POST /auth/mfa/verify` | `{ mfaToken, code }` | `{ token, user }` |
| **Current User** | `GET /auth/me` | — | `{ id, email, fullName, userType, staffRole, clientRole, mfaEnabled, mfaEnrollmentRequired, organisation: { id, name, status } \| null, permissions: string[] }` |
| **Logout** | `POST /auth/logout` | — | `204` (revokes all sessions) |
| **Accept Invite** | `POST /auth/accept-invite` | `{ token, password }` (≥12 chars, letters + digits) | `{ accepted: true }` |
| **Forgot Password** | `POST /auth/forgot-password` | `{ email }` | `200 { message }` (always generic) |
| **Reset Password** | `POST /auth/reset-password` | `{ token, password }` | `{ reset: true }` |
| **MFA Management** | `POST /auth/mfa/{setup,confirm,disable,recovery-codes/regenerate}` | per `API_CONTRACTS.md` | `otpauthUri` / `{ mfaEnabled, recoveryCodes }` |
| **Invite Client User / Learner** | `POST /admin/organisations/:orgId/users` or `POST /client/users` | `{ email, fullName, role, jobTitle?, phone? }` (`role` now accepts `"client_learner"`) | `201 { data: { user, invite: { expiresAt, delivery, devInviteToken? } } }` |
| **Roles Matrix** | `GET /admin/roles-permissions` (`staff.manage`) | — | `{ data: { canEdit, lockedSuperAdminPermissions, staffRoles[4], clientRoles[5] } }` |
| **Update / Reset Matrix** | `PUT /admin/roles-permissions`, `POST /admin/roles-permissions/reset` (`staff.manage`) | `{ roleType, roleKey, permissions[] }` | updated matrix |

**Frontend gating guidance for Developer 2:**
- **Learner UI:** Check `user.clientRole === 'client_learner'` (or absence of `client.projects.read` / `client.training.assign`). Show Overview (training counts only — other sections are `null`), My Organisation, Training (own booked sessions & own certificates), Notifications, Settings/Preferences, and Support.
- **Manager / Compliance UI:** Gate assignment controls on `training.assign` / `client.training.assign`, and compliance dashboard views on `training.compliance.read` / `client.training.compliance.read`.
- **Protected error handling:** `401` → redirect to login; `403` (`MFA_REQUIRED`) → redirect to `/security` MFA setup; `403` → hide control / show restricted screen; `404` → not found / out of scope.

---

## 20. Remaining Limitations & Recommendations

1. **Apply migration & regenerate Prisma client on dev DB:** Stop the running backend server holding `query_engine-windows.dll.node`, then run `npm run prisma:generate` and `npm run migrate:deploy` against `beaumont_dev` so `client_learner` is available in live dev.
2. **Next Developer 1 milestones (not built in D1-MP2):**
   - **D1-MP3:** LMS course types (`mandatory`/`professional_development`), modules, lessons, video delivery (`Range` / external HTTPS), and `ct_training_enrolments`.
   - **D1-MP4:** Lesson progress, quizzes, questions, options, and server-side grading (`ct_quiz_attempts`).
   - **D1-MP5:** Automated `pdfkit` certificates, `expires_at`, renewal chains, and `notify-training-renewals.js`.
   - **D1-MP6:** Manager compliance dashboard API, per-user training transcript, and 4 new training report types.
3. **Security & ops hardening backlog:** Add `uploadRateLimit` to `POST /admin/training-sessions/:sessionId/materials/upload`, honor `ct_user_preferences` in `notification.service.js`, align D1↔D3 logo helpers, adopt shared stores for rate limits & RBAC cache before multi-instance deployment, and run `MYSQL_TEST_URL` tests + ClamAV/S3 staging smoke checks prior to production.
4. **Update `frontend/src/routes.js` (Developer 2):** Verify sidebar/route handling when a `client_learner` logs in so they land cleanly on `/overview` with training-only navigation.
