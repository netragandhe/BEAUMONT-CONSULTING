# BEAUMONT_BACKEND_ARCHITECTURE_AND_IMPLEMENTATION_BLUEPRINT.md

**Document Type:** Read-Only Architecture, Database, API, Security & LMS Blueprint (D1-MP1)  
**Repository:** `d:\Kiaan Project\BEAUMONT CONSULTIN` (`BEAUMONT-CONSULTING`)  
**Audit Date:** 2026-12-23  
**Git HEAD:** `564ce59` (`Complete Apple-inspired UI verification, Roles & Permissions styling, responsive fixes, and dev auth rate limit`)  
**Mode:** **STRICT READ-ONLY** — zero source files, schemas, migrations, tests, dependencies, `.env` files, or database records were modified.

---

## 1. Executive Summary

The **Beaumont Consulting & Training Portal** already has a mature, well-structured, multi-tenant **Node.js (>=20) + Express 5 + MySQL 8 + Prisma 6** backend (`backend/`) with **36 `ct_*` tables**, **18 Prisma enums**, **12 applied migrations**, **15 consulting modules**, **90+ authenticated API endpoints**, **strict tenant scoping**, **TOTP MFA**, **pluggable private storage (`local_private` / `s3_private`)**, **pluggable antivirus scanning (`clamav` / `mock`)**, **audit logging**, **in-app notifications**, **daily deadline script**, **backup/restore scripts**, and **34 test files**.

### High-Level Verdict Against Client Requirements

| Requirement Area | Status | Summary |
|---|---|---|
| **Module A — Consulting Client Portal** | **EXISTING (~95% complete)** | Client login, dashboard, projects, milestones, progress updates, deliverables + client feedback/approval, documents + folders + versions + reviews, actions, meetings, messages, support tickets, notifications, reports (`json`/`csv`/`xlsx`/`pdf`), settings, MFA, and audit logs are all implemented and tested. |
| **Module B — Online Training / LMS** | **PARTIALLY IMPLEMENTED (~25% complete)** | Classroom/session-based training exists (`ct_courses`, `ct_training_sessions`, `ct_session_materials`, `ct_training_bookings`, `ct_attendance`, `ct_certificates`, training reports). **Missing:** dedicated `learner` role & self-scoped access, mandatory vs professional development classification, course modules/lessons & video streaming/progress, online quizzes/assessments & attempts, certificate expiry dates, renewal history, automatic renewal reminders, individual learner transcript, and manager compliance dashboard. |
| **Cross-Cutting Gaps Found** | **REQUIRES TARGETED ALIGNMENT** | (1) D1 vs D3 organisation logo validation mismatch (`gif` / 2 MB vs 5 MB / dimensions), (2) `notification.service.js` ignores `ct_user_preferences` / `ct_settings.defaultNotificationPreferences` when gating email delivery, (3) `settings.service.js` `documentUploadLimits` & `sessionLength` are not wired to `storage.js` / `environment.js`, (4) in-memory RBAC override cache & rate-limit stores are single-instance only, (5) `GET /client/training/sessions/:sessionId` & `GET /client/training/certificates` expose org-wide attendee/certificate data rather than learner-scoped records, (6) untracked duplicate files exist under `backend/prisma/`. |

> **Core architectural rule:** Preserve all existing Consulting Portal tables, routes, middleware, and contracts. Extend training additively for LMS capabilities using the smallest safe set of schema additions, role/permission additions, and new routes.

---

## 2. Repository Architecture

### 2.1 Top-Level Layout

| Path | Responsibility | Notes |
|---|---|---|
| `backend/` | Express 5 REST API, Prisma schema & migrations, private storage, operational scripts, Node built-in test runner suite | Primary Developer 1 area (plus Developer 3 document storage/AV/logo helpers) |
| `frontend/` | React + Vite SPA (`frontend/src/`, `frontend/dist/`) | Developer 2 ownership — inspected read-only |
| `docs/consulting-portal/` | Architecture, API contracts, role matrix, DB design, storage/AV/backup docs, D3 QA reports, reference SQL (`sql/001_ct_core.mysql.sql`) | Verified reference docs |
| `backend/prisma/` | `schema.prisma`, `seed.js`, `migrations/` (12 migrations) | **Hygiene disclosure:** contains untracked duplicate directories (`prisma/`, `src/`, `tests/`, `private-storage/`, `package.json`, `package-lock.json`, `.env.example`, `.gitignore`) — see Section 12 & 20 |

### 2.2 Runtime Stack & Key Dependencies

Source: `backend/package.json`

| Concern | Implementation | Reference |
|---|---|---|
| Runtime | Node.js `>=20` (CommonJS, `'use strict'`) | `backend/package.json` |
| HTTP framework | `express` `^5.3.0` | `backend/src/app.js` |
| Security headers | `helmet` `^9.0.0` | `backend/src/app.js` lines 20–32 |
| Database ORM / driver | `@prisma/client` `^6.19.3` + `prisma` `^6.19.3` (MySQL) | `backend/src/config/database.js`, `backend/src/database/db.js` |
| Password hashing | `bcryptjs` `^3.0.3` (`BCRYPT_ROUNDS = 12`) | `backend/src/modules/consulting/auth/auth.service.js` line 20 |
| Auth tokens | `jsonwebtoken` `^9.0.3` (`HS256`, audience `beaumont-consulting` & `beaumont-consulting-mfa`) | `backend/src/core/middleware/authenticate.js` lines 20–22 |
| Validation | `zod` `^4.6.7` (`.strict()` on all bodies/queries/params) | `backend/src/core/middleware/validate.js`, `backend/src/modules/consulting/common.validation.js` |
| Rate limiting | `express-rate-limit` `^8.7.6` (pluggable store factory) | `backend/src/core/middleware/rateLimiter.js` |
| Email | `nodemailer` `^10.6.10` (`smtp` transport) + built-in `console` transport | `backend/src/core/mail/index.js`, `smtp.transport.js`, `console.transport.js` |
| Report exports | `exceljs` `^4.4.0` (XLSX), `pdfkit` `^0.21.0` (PDF), streaming CSV | `backend/src/modules/consulting/reports/report.formatter.js` |
| MFA / crypto / multipart / S3 | Pure Node `node:crypto`, `node:fs`, `fetch` (zero extra deps) | `backend/src/core/security/mfa.js`, `backend/src/modules/consulting/documents/upload.middleware.js`, `backend/src/config/storage/s3Driver.js` |
| Testing | Node built-in `node --test --test-concurrency=1` + `supertest` `^7.3.2` | `backend/package.json` (`test`, `test:db:prepare`) |

### 2.3 Application Initialization & Request Pipeline

1. **Startup (`backend/src/server.js`):**
   - Loads `backend/src/config/environment.js` (uses Node `process.loadEnvFile()` if `backend/.env` exists; runs `validateProductionConfig()` when `NODE_ENV=production`).
   - Tests MySQL connectivity (`getPrisma().$queryRaw\`SELECT 1\``).
   - Loads dynamic RBAC overrides from `ct_settings` (`key = 'rbac.role_permissions'`) via `loadRolePermissionsFromDb()`.
   - Starts HTTP server via `createApp().listen(env.port)` with graceful `SIGTERM`/`SIGINT` shutdown calling `closeDb()`.
2. **Express app (`backend/src/app.js`):**
   - Disables `x-powered-by`; optional single-proxy `trust proxy` when `TRUST_PROXY=1`.
   - Applies `helmet(...)` (relaxes `upgradeInsecureRequests` only outside production).
   - Parses JSON with `200kb` limit.
   - Mounts `/api` with `corsAllowList` + `Cache-Control: no-store` + `apiLimiter` + `backend/src/routes/index.js`.
   - Serves built SPA from `frontend/dist` for non-`/api` routes when present.
   - Terminates with `notFoundHandler` and `errorHandler` (`backend/src/core/errors/errorHandler.js`).
3. **Top-level API router (`backend/src/routes/index.js`):**
   - `GET /api/health` → `{ status: 'ok' }`.
   - `/api/consulting` → `backend/src/modules/consulting/index.js` (sub-routers: `/auth`, `/me`, `/admin`, `/client`).
   - Note: `routes/index.js` explicitly documents that existing platform routes (`care`, `admin`, `family portal`) are not yet integrated in this standalone repository.
4. **Database access layer (`backend/src/database/db.js`):**
   - Thin parameterised wrapper around Prisma `$queryRaw` / `$executeRaw` using `Prisma.sql`, `join`, `empty`, and strict identifier validation (`IDENT` regex in `id()`).
   - Normalises snake_case rows, `DATE` (`*_date` → `'YYYY-MM-DD'`), `DATETIME` (UTC `'YYYY-MM-DD HH:MM:SS.mmm'`), and `BigInt`/`Decimal` → JS `number`.
   - Provides `insert`, `update`, `increment`, `remove` (refuses empty `WHERE`), `findOne` (supports `forUpdate`), `findMany`, `count`, `transaction` (`prisma.$transaction`), `paginate`, `isDuplicateKeyError`, `likeContains` (`ESCAPE '!'`).
5. **Validation, Error Handling & DTO mapping:**
   - `validate()` (`backend/src/core/middleware/validate.js`) parses `params`, `query`, `body` with Zod into `req.valid.*` so handlers never read unvalidated raw inputs.
   - `AppError` (`backend/src/core/errors/AppError.js`) + `errorHandler` produce `{ error: { code, message, details? } }` and hide SQL/stack traces from clients.
   - `toDto(row, allowList)` (`backend/src/core/utils/index.js`) maps snake_case → camelCase and converts `*_at` timestamps to ISO 8601 UTC.

---

## 3. Existing Backend Modules

All modules live under `backend/src/modules/consulting/` and follow the consistent **routes → validation → service → repository** pattern (no separate controller files; thin async Express route handlers call services directly).

| Module | Directory | Files Present | Primary Responsibility |
|---|---|---|---|
| **Router Hub** | `modules/consulting/` | `index.js`, `common.validation.js` | Mounts `/auth`, `/me`, `/admin`, `/client`; enforces `enforceStaffMfa`, `notifyOnDocumentVersion` hook, `/roles-permissions`, `/clients/search`, `/workspace-summary`, `/audit-logs` |
| **Auth & MFA** | `modules/consulting/auth/` | `auth.routes.js`, `auth.service.js`, `token.service.js` | Login, lockout, JWT issuance, invite accept, forgot/reset password, TOTP MFA setup/confirm/verify/disable/recovery codes, `/me`, logout-everywhere |
| **Dashboard** | `modules/consulting/dashboard/` | `dashboard.service.js` | Scoped, permission-gated `adminDashboard`, `clientDashboard`, `workspaceSummary`, `searchClients` |
| **Organisations** | `modules/consulting/organisations/` | `organisation.routes.js`, `organisation.service.js`, `organisation.repository.js`, `organisation.validation.js` | Org CRUD, soft archive, logo set/upload/remove/download (D1 implementation) |
| **Staff & Assignments** | `modules/consulting/staff/` | `staff.routes.js`, `staff.service.js` | Staff account list/invite/update and `ct_staff_assignments` mapping |
| **Memberships** | `modules/consulting/memberships/` | `membership.routes.js`, `membership.service.js`, `membership.validation.js` | Client user invite/list/update/resend-invite (admin + client self-management) |
| **Projects** | `modules/consulting/projects/` | `project.routes.js`, `project.service.js`, `project.repository.js`, `project.validation.js` | Projects CRUD, `ct_project_members`, milestones, client-visible/internal updates, staff-only internal tasks |
| **Deliverables** | `modules/consulting/deliverables/` | `deliverable.routes.js`, `deliverable.service.js`, `deliverable.validation.js` | Deliverables CRUD, append-only client feedback/amendments/approval |
| **Folders** | `modules/consulting/folders/` | `folder.routes.js`, `folder.service.js`, `folder.repository.js`, `folder.validation.js` | Hierarchical tenant folders (flat, tree, CRUD, archive) |
| **Documents** | `modules/consulting/documents/` | `document.routes.js`, `document.service.js`, `document.repository.js`, `document.validation.js`, `upload.middleware.js`, `uploadRateLimit.js`, `retention.service.js`, `README.md` | Multipart upload parser, upload rate/concurrency guard, AV scan staging/quarantine, versioning, authorized downloads, retention dry-run/purge, D3 logo helpers (`uploadLogo`, `prepareLogoPreview`) |
| **Document Reviews** | `modules/consulting/document-reviews/` | `document-review.routes.js`, `document-review.service.js`, `document-review.validation.js` | Staff review requests & client append-only version-bound reviews/approvals |
| **Actions** | `modules/consulting/actions/` | `action.routes.js`, `action.service.js`, `action.repository.js`, `action.validation.js` | Action items linked to org/project/meeting/documents; staff & client status updates |
| **Meetings** | `modules/consulting/meetings/` | `meeting.routes.js`, `meeting.service.js`, `meeting.repository.js`, `meeting.validation.js` | Scheduling, attendees, agenda doc link, minutes, decisions, creating actions from meetings |
| **Training** | `modules/consulting/training/` | `training.routes.js`, `training.service.js`, `training.repository.js`, `training.validation.js` | Global courses, org training sessions, linked/uploaded materials, bookings, attendance, certificates |
| **Messages** | `modules/consulting/messages/` | `message.routes.js`, `message.service.js`, `message.repository.js`, `message.validation.js` | Org/project/document-linked threads, append-only messages, read tracking |
| **Notifications** | `modules/consulting/notifications/` | `notification.routes.js`, `notification.service.js`, `notification.repository.js`, `notification.validation.js` | Deduplicated in-app notifications, recipient resolvers, best-effort email dispatch |
| **Reports** | `modules/consulting/reports/` | `report.routes.js`, `report.service.js`, `report.repository.js`, `report.validation.js`, `report.formatter.js` | 7 live SQL reports with pagination & streaming `json`/`csv`/`xlsx`/`pdf` export |
| **Settings** | `modules/consulting/settings/` | `settings.routes.js`, `settings.service.js`, `settings.repository.js`, `settings.validation.js` | Global portal settings (`ct_settings`) & per-user email preferences (`ct_user_preferences`) |
| **Support** | `modules/consulting/support/` | `support.routes.js`, `support.service.js`, `support.repository.js`, `support.validation.js`, `help-articles.json` | Client help articles (static JSON), support tickets, append-only replies |

**Operational Scripts (`backend/src/scripts/`):**
- `create-super-admin.js` — CLI bootstrap for first super admin.
- `notify-deadlines.js` — idempotent daily deadline notification runner (deliverables & actions due within 3 UTC days).
- `retention-report.js` — read-only retention report & interactive `--apply` user anonymisation (`RETENTION_USER_DAYS`).
- `backup.js` & `restore-check.js` — non-destructive `mysqldump` + private storage backup/verification with manifests.

---

## 4. Existing Database Schema Inventory

**Source of Truth:** `backend/prisma/schema.prisma` (935 lines) + **12 Prisma migrations** under `backend/prisma/migrations/`:
1. `20261221132800_init_core`
2. `20261221152500_ct_documents`
3. `20261221153200_ct_document_reviews`
4. `20261221153800_ct_actions`
5. `20261221154200_ct_meetings`
6. `20261221154600_ct_project_updates_tasks`
7. `20261221155200_ct_mfa`
8. `20261221155700_ct_training`
9. `20261221160200_ct_messages`
10. `20261221161500_ct_notifications`
11. `20261221170200_ct_fk_restrict` (enforces `ON DELETE RESTRICT ON UPDATE RESTRICT` across FKs)
12. `20261221172200_ct_settings_support`

**Enums (18 total):** `UserType`, `StaffRole`, `UserStatus`, `ClientRole`, `OrganisationStatus`, `TokenPurpose`, `ProjectStatus`, `DeliverableStatus`, `FeedbackDecision`, `DocumentVisibility`, `DocumentReviewAction`, `ActionStatus`, `MeetingStatus`, `ProjectTaskStatus`, `CourseStatus`, `TrainingSessionStatus`, `TrainingBookingStatus`, `SupportStatus`.

**Global integrity patterns:**
- UUID `VARCHAR(36)` primary keys (application-generated via `crypto.randomUUID()`).
- Foreign keys use `onDelete: Restrict, onUpdate: Restrict` (no cascading deletes of regulated records).
- Tenant tables carry `organisation_id` (`VARCHAR(36)`) indexed for scoped filtering.
- Soft-delete via `status = 'archived'` (`ct_organisations`), `status = 'deactivated'` (`ct_users`), or `archived_at` (`ct_folders`, `ct_documents`).
- Append-only tables (no edit/delete APIs): `ct_audit_log`, `ct_deliverable_feedback`, `ct_document_reviews`, `ct_project_updates`, `ct_messages`, `ct_support_replies`.

### 4.1 Complete Inventory of All 36 `ct_*` Tables

| # | Table (Prisma Model) | Key Columns | PK / Unique / Key Indexes | FKs & Isolation / Soft-Delete |
|---|---|---|---|---|
| 1 | `ct_users` (`User`) | `email`, `password_hash`, `full_name`, `job_title`, `phone`, `user_type`, `staff_role`, `status`, `platform_user_id`, `token_version`, `failed_login_count`, `locked_until`, `last_login_at`, `mfa_secret_encrypted`, `mfa_enabled_at`, timestamps | PK `id`; UQ `email`; IDX `platform_user_id` | Global user table; soft-deactivated (`status='deactivated'`). `platform_user_id` reserved for future SSO link. |
| 2 | `ct_organisations` (`Organisation`) | `name`, `registered_name`, `account_reference`, address cols, contact cols, `logo_document_id`, `contract_info`, `services_purchased`, `start_date`, `end_date`, `assigned_consultant_id`, `status`, `created_by`, timestamps | PK `id`; UQ `account_reference`; IDX `status` | FK `assigned_consultant_id`, `created_by` → `ct_users`. Note: `logo_document_id` has **no DB FK** (validated in app code). Soft-archived (`status='archived'`). |
| 3 | `ct_memberships` (`Membership`) | `organisation_id`, `user_id`, `role` (`ClientRole`), `created_by`, timestamps | PK `id`; UQ `user_id` (1 org per client user); IDX `organisation_id` | FKs → `ct_organisations`, `ct_users`. Enforces single-tenant client membership. |
| 4 | `ct_staff_assignments` (`StaffAssignment`) | `organisation_id`, `user_id`, `created_by`, `created_at` | PK `id`; UQ `(organisation_id, user_id)`; IDX `user_id` | Maps staff (`consultant`/`trainer`) to accessible orgs. |
| 5 | `ct_user_tokens` (`UserToken`) | `user_id`, `purpose` (`invite`/`password_reset`), `token_hash`, `expires_at`, `used_at`, `created_at` | PK `id`; UQ `token_hash`; IDX `user_id` | SHA-256 hashed single-use expiring tokens. |
| 6 | `ct_mfa_recovery_codes` (`MfaRecoveryCode`) | `user_id`, `code_hash`, `used_at` | PK `id`; IDX `user_id`, `(user_id, code_hash)` | SHA-256 hashed recovery codes; single-use. |
| 7 | `ct_projects` (`Project`) | `organisation_id`, `title`, `description`, `scope`, `agreed_services`, `consultant_id`, `status`, `progress_percent`, `start_date`, `expected_completion_date`, `completed_date`, `created_by`, timestamps | PK `id`; IDX `(organisation_id, status)` | Tenant-scoped via `organisation_id`. |
| 8 | `ct_project_members` (`ProjectMember`) | `organisation_id`, `project_id`, `user_id`, `created_at` | PK `id`; UQ `(project_id, user_id)`; IDX `organisation_id`, `user_id` | Controls `client_manager` project visibility. |
| 9 | `ct_milestones` (`Milestone`) | `organisation_id`, `project_id`, `title`, `description`, `due_date`, `completed_date`, `sort_order`, timestamps | PK `id`; IDX `organisation_id`, `project_id` | Tenant-scoped child of `ct_projects`. |
| 10 | `ct_project_updates` (`ProjectUpdate`) | `organisation_id`, `project_id`, `author_id`, `body`, `progress_percent`, `visible_to_client`, `created_at` | PK `id`; IDX `organisation_id`, `(project_id, created_at)`, `(project_id, visible_to_client, created_at)` | Append-only; updating `progress_percent` also updates `ct_projects.progress_percent`. |
| 11 | `ct_project_tasks` (`ProjectTask`) | `organisation_id`, `project_id`, `title`, `assignee_id`, `due_date`, `status`, timestamps | PK `id`; IDX `(organisation_id, status)`, `(project_id, status)`, `assignee_id` | Staff-only internal tasks (never exposed on `/client`). |
| 12 | `ct_deliverables` (`Deliverable`) | `organisation_id`, `project_id`, `title`, `description`, `consultant_id`, `status`, `due_date`, `completed_date`, `created_by`, timestamps | PK `id`; IDX `(organisation_id, status)`, `project_id` | Tenant-scoped; `approved` set only by client feedback. |
| 13 | `ct_deliverable_feedback` (`DeliverableFeedback`) | `organisation_id`, `deliverable_id`, `user_id`, `decision`, `comment`, `document_version_id`, `created_at` | PK `id`; IDX `organisation_id`, `deliverable_id` | Append-only. Note: `document_version_id` has **no DB FK** (app-validated). |
| 14 | `ct_folders` (`Folder`) | `organisation_id`, `parent_id`, `project_id`, `name`, `description`, `created_by`, `archived_at`, timestamps | PK `id`; IDX `(organisation_id, parent_id)`, `(organisation_id, project_id)`, `(organisation_id, archived_at)` | Self-referencing hierarchy; soft-archived via `archived_at`. |
| 15 | `ct_documents` (`Document`) | `organisation_id`, `folder_id`, `project_id`, `deliverable_id`, `title`, `description`, `category`, `visibility`, `current_version_id`, `current_version_number`, `created_by`, `updated_by`, `archived_at`, timestamps | PK `id`; IDX `(organisation_id, folder_id)`, `(organisation_id, project_id)`, `(organisation_id, deliverable_id)`, `(organisation_id, visibility, archived_at)` | Tenant-scoped; `internal` hidden from clients; soft-archived via `archived_at`. `current_version_id` has no DB FK (avoids circular FK with `ct_document_versions`). |
| 16 | `ct_document_versions` (`DocumentVersion`) | `organisation_id`, `document_id`, `version_number`, `original_filename`, `extension`, `mime_type`, `size_bytes`, `sha256_checksum`, `storage_driver`, `storage_key`, `change_note`, `uploaded_by`, `created_at` | PK `id`; UQ `(document_id, version_number)`, UQ `storage_key`; IDX `organisation_id`, `document_id` | Stores private key metadata (`storage_key` never exposed in DTOs). |
| 17 | `ct_document_reviews` (`DocumentReview`) | `organisation_id`, `document_id`, `document_version_id`, `user_id`, `action`, `comment`, `created_at` | PK `id`; IDX `organisation_id`, `(document_id, created_at)`, `document_version_id` | Append-only version-bound review/approval history. |
| 18 | `ct_actions` (`Action`) | `organisation_id`, `project_id`, `meeting_id`, `title`, `description`, `responsible_user_id`, `due_date`, `status`, `completion_notes`, `created_by`, `completed_at`, timestamps | PK `id`; IDX `(organisation_id, status, due_date)`, `project_id`, `meeting_id`, `responsible_user_id` | Tenant-scoped follow-up actions. |
| 19 | `ct_action_documents` (`ActionDocument`) | `action_id`, `document_id` | Composite PK `(action_id, document_id)`; IDX `document_id` | Join table linking actions to documents. |
| 20 | `ct_meetings` (`Meeting`) | `organisation_id`, `project_id`, `title`, `starts_at`, `ends_at`, `location_or_link`, `agenda_document_id`, `minutes`, `decisions`, `follow_up_date`, `status`, `created_by`, timestamps | PK `id`; IDX `(organisation_id, status, starts_at)`, `project_id`, `agenda_document_id` | Tenant-scoped meetings (client read-only). |
| 21 | `ct_meeting_attendees` (`MeetingAttendee`) | `meeting_id`, `user_id`, `attended` | Composite PK `(meeting_id, user_id)`; IDX `user_id` | Join table for attendees. |
| 22 | `ct_courses` (`Course`) | `title`, `description`, `learning_objectives`, `category`, `duration_minutes`, `status`, `created_by`, timestamps | PK `id`; IDX `(status, category)` | **Global catalogue** (not org-scoped). Lacks `course_type` (mandatory/CPD), `validity_months`, `pass_score_percent`, modules/lessons. |
| 23 | `ct_training_sessions` (`TrainingSession`) | `organisation_id`, `course_id`, `trainer_id`, `starts_at`, `ends_at`, `location`, `capacity`, `status`, `created_by`, timestamps | PK `id`; IDX `(organisation_id, status, starts_at)`, `(trainer_id, starts_at)`, `course_id` | Org-scoped scheduled training session (instructor-led model). |
| 24 | `ct_session_materials` (`SessionMaterial`) | `session_id`, `document_id` | Composite PK `(session_id, document_id)`; IDX `document_id` | Reuses `ct_documents` for materials. |
| 25 | `ct_training_bookings` (`TrainingBooking`) | `organisation_id`, `session_id`, `user_id`, `attendee_name`, `attendee_email`, `status`, `created_by`, timestamps | PK `id`; IDX `(organisation_id, status)`, `(session_id, status)`, `user_id` | Supports either registered `user_id` or external name/email. **No unique constraint** preventing duplicate active bookings for same `(session_id, user_id)`. |
| 26 | `ct_attendance` (`Attendance`) | `organisation_id`, `booking_id`, `attended`, `recorded_by`, `recorded_at` | PK `id`; UQ `booking_id`; IDX `organisation_id` | One attendance record per booking. |
| 27 | `ct_certificates` (`Certificate`) | `organisation_id`, `booking_id`, `certificate_number`, `issued_at`, `document_id` | PK `id`; UQ `booking_id`, UQ `certificate_number`; IDX `organisation_id` | **No `expires_at`, `course_id`, `user_id`, `verification_code`, or `renewal_of_certificate_id`.** Tied strictly to `booking_id`. |
| 28 | `ct_message_threads` (`MessageThread`) | `organisation_id`, `project_id`, `document_id`, `subject`, `created_by`, timestamps | PK `id`; IDX `(organisation_id, updated_at)`, `project_id`, `document_id` | Tenant-scoped threads. |
| 29 | `ct_messages` (`Message`) | `thread_id`, `organisation_id`, `sender_id`, `body`, `created_at` | PK `id`; IDX `(thread_id, created_at)`, `organisation_id` | Append-only messages. |
| 30 | `ct_message_reads` (`MessageRead`) | `user_id`, `thread_id`, `last_read_at` | Composite PK `(user_id, thread_id)`; IDX `thread_id` | Read cursor per user/thread. |
| 31 | `ct_notifications` (`Notification`) | `user_id`, `organisation_id`, `type`, `source_id`, `title`, `link_path`, `dedupe_date`, `read_at`, `created_at` | PK `id`; UQ `(user_id, type, source_id, dedupe_date)`; IDX `(user_id, read_at)`, `organisation_id` | Note: `organisation_id` is **NOT NULL**, so notifications are always tied to an organisation. |
| 32 | `ct_settings` (`Setting`) | `key`, `value_json`, `updated_by`, `updated_at` | PK `key` | Stores global portal settings **and** `rbac.role_permissions` override JSON. |
| 33 | `ct_user_preferences` (`UserPreference`) | `user_id`, `notification_email_json`, `updated_at` | PK `user_id` | Per-user notification email preference map (not yet checked by `notification.service.js`). |
| 34 | `ct_support_requests` (`SupportRequest`) | `organisation_id`, `created_by`, `subject`, `body`, `category`, `status`, `assigned_to`, timestamps | PK `id`; IDX `(organisation_id, status)`, `assigned_to`, `created_at` | Client-created support tickets. |
| 35 | `ct_support_replies` (`SupportReply`) | `request_id`, `organisation_id`, `author_id`, `body`, `created_at` | PK `id`; IDX `(request_id, created_at)`, `organisation_id` | Append-only support replies. |
| 36 | `ct_audit_log` (`AuditLog`) | `actor_user_id`, `organisation_id`, `action`, `entity_type`, `entity_id`, `ip_address`, `metadata`, `created_at` | PK `id`; IDX `(organisation_id, created_at)`, `actor_user_id` | Append-only security & activity trail. No DB FK on `actor_user_id`/`organisation_id` so logs survive anonymisation/archival. |

### 4.2 Notable Missing Relationships / Constraints (Audit Findings)

1. `ct_organisations.logo_document_id` and `ct_deliverable_feedback.document_version_id` have no DB-level foreign keys (app-layer validated).
2. `ct_training_bookings` has no unique constraint preventing duplicate `booked` rows for the same `(session_id, user_id)` or `(session_id, attendee_email)`.
3. `ct_certificates` is tightly coupled to `booking_id` (session-based only) — self-paced online courses without a live session cannot issue certificates without an enrolment/completion entity.
4. `ct_courses` lacks mandatory/CPD classification, validity/expiry duration, passing score, thumbnail/metadata, and org visibility/scoping (if clients ever upload org-private courses).
5. `ct_audit_log` lacks an index on `action` (currently `GET /admin/audit-logs?action=...` filters without an index on `action`).
6. No DB tables exist for: course modules/lessons, video progress, course assignments/enrolments, quizzes/questions/attempts/results, certificate expiry/renewals, or reminder schedules.

---

## 5. Existing API Endpoint Inventory

Base URL: `/api/consulting` (plus `GET /api/health`). Handlers are inline Express async functions in each `*.routes.js` file (no separate controller layer). Every route except `/auth/login`, `/auth/accept-invite`, `/auth/forgot-password`, `/auth/reset-password`, and `/auth/mfa/verify` requires `Authorization: Bearer <token>`.

### 5.1 Health & Authentication (`/api/health`, `/api/consulting/auth`)

| Method | Endpoint | Handler File | Auth | Permission | Request / Notes | Response | DB Tables | Status |
|---|---|---|---|---|---|---|---|---|
| GET | `/api/health` | `routes/index.js` | No | — | — | `{ status: 'ok' }` | — | Existing |
| POST | `/auth/login` | `auth.routes.js` | No | `authLimiter` | `{ email, password }` | `{ token, user }` or `{ mfaRequired, mfaToken, expiresIn }` | `ct_users`, `ct_memberships`, `ct_organisations`, `ct_audit_log` | Existing |
| POST | `/auth/accept-invite` | `auth.routes.js` | No | `authLimiter` | `{ token, password }` (≥12 chars, letters+digits) | `{ accepted: true }` | `ct_user_tokens`, `ct_users`, `ct_audit_log` | Existing |
| POST | `/auth/forgot-password` | `auth.routes.js` | No | `authLimiter` | `{ email }` | Always `200 { message }` (timing-equalised) | `ct_users`, `ct_user_tokens`, `ct_audit_log` | Existing |
| POST | `/auth/reset-password` | `auth.routes.js` | No | `authLimiter` | `{ token, password }` | `{ reset: true }` (revokes all sessions) | `ct_user_tokens`, `ct_users`, `ct_audit_log` | Existing |
| POST | `/auth/mfa/setup` | `auth.routes.js` | Yes | Authenticated | — | `{ otpauthUri }` | `ct_users`, `ct_audit_log` | Existing |
| POST | `/auth/mfa/confirm` | `auth.routes.js` | Yes | Authenticated | `{ code }` (6 digits) | `{ mfaEnabled, recoveryCodes }` | `ct_users`, `ct_mfa_recovery_codes`, `ct_audit_log` | Existing |
| POST | `/auth/mfa/verify` | `auth.routes.js` | MFA JWT | `authLimiter` | `{ mfaToken, code }` | `{ token, user }` | `ct_users`, `ct_mfa_recovery_codes`, `ct_audit_log` | Existing |
| POST | `/auth/mfa/disable` | `auth.routes.js` | Yes | Authenticated | `{ password, code }` | `{ mfaEnabled: false }` | `ct_users`, `ct_mfa_recovery_codes`, `ct_audit_log` | Existing |
| POST | `/auth/mfa/recovery-codes/regenerate` | `auth.routes.js` | Yes | Authenticated | `{ password, code }` | `{ recoveryCodes }` | `ct_users`, `ct_mfa_recovery_codes`, `ct_audit_log` | Existing |
| GET | `/auth/me` | `auth.routes.js` | Yes | Authenticated | — | Session DTO incl. `permissions[]`, `mfaEnabled` | `ct_users`, `ct_memberships`, `ct_organisations` | Existing |
| POST | `/auth/logout` | `auth.routes.js` | Yes | Authenticated | — | `204` (`token_version + 1`) | `ct_users`, `ct_audit_log` | Existing |

### 5.2 User Preferences (`/me`), Dashboard & Audit (`/admin`)

| Method | Endpoint | Handler File | Auth | Permission | Request / Notes | Response | DB Tables | Status |
|---|---|---|---|---|---|---|---|---|
| GET | `/me/preferences` | `settings.routes.js` | Yes | `preferences.manage` / `client.preferences.manage` | — | `{ data: { userId, notificationEmail, updatedAt } }` | `ct_user_preferences`, `ct_settings` | Existing |
| PATCH | `/me/preferences` | `settings.routes.js` | Yes | same | `{ notificationEmail }` | updated preferences | `ct_user_preferences`, `ct_audit_log` | Partial (email delivery ignores prefs) |
| GET | `/admin/dashboard` | `consulting/index.js` | Staff | `dashboard.admin` | — | `{ data: { clients, projects, deliverables, documents, actions, meetings, training, recentActivity } }` | multi-table scoped counts | Existing |
| GET | `/admin/clients/search` | `consulting/index.js` | Staff | `org.read` | `q`, `status`, pagination | paginated workspace summaries | `ct_organisations` + scoped counts | Existing |
| GET | `/admin/organisations/:orgId/workspace-summary` | `consulting/index.js` | Staff | `org.read` | `orgId` | single org workspace summary | `ct_organisations` + scoped counts | Existing |
| GET | `/admin/audit-logs` | `consulting/index.js` | Staff | `audit.read` | `organisationId`, `action`, pagination | paginated logs + parsed `metadata` | `ct_audit_log`, `ct_users` | Existing |
| GET | `/admin/settings` | `settings.routes.js` | Staff | `settings.read` | — | `{ data: { portalName, supportEmail, defaultNotificationPreferences, documentUploadLimits, sessionLength, ... } }` | `ct_settings` | Partial (some keys unused) |
| PATCH | `/admin/settings` | `settings.routes.js` | Staff | `settings.write` | subset of settings keys | updated settings | `ct_settings`, `ct_audit_log` | Partial (some keys unused) |
| GET | `/admin/roles-permissions` | `consulting/index.js` | Staff | `staff.manage` | — | `{ data: { canEdit, lockedSuperAdminPermissions, staffRoles, clientRoles } }` | live memory / `ct_settings` | Existing |
| PUT | `/admin/roles-permissions` | `consulting/index.js` | Staff | `staff.manage` | `{ roleType, roleKey, permissions[] }` | updated matrix | `ct_settings`, `ct_audit_log` | Existing |
| POST | `/admin/roles-permissions/reset` | `consulting/index.js` | Staff | `staff.manage` | — | default matrix | `ct_settings`, `ct_audit_log` | Existing |

### 5.3 Organisations, Staff & Users

| Method | Endpoint | Handler File | Auth | Permission | Request / Notes | Response | DB Tables | Status |
|---|---|---|---|---|---|---|---|---|
| GET | `/admin/organisations` | `organisation.routes.js` | Staff | `org.read` | `status`, `search`, pagination | paginated orgs | `ct_organisations` | Existing |
| POST | `/admin/organisations` | `organisation.routes.js` | Staff | `org.create` | org fields (`name`, `accountReference` req.) | `201 { data: Org }` | `ct_organisations`, `ct_staff_assignments`, `ct_audit_log` | Existing |
| GET | `/admin/organisations/:orgId` | `organisation.routes.js` | Staff | `org.read` | `orgId` | `{ data: Org }` | `ct_organisations` | Existing |
| PATCH | `/admin/organisations/:orgId` | `organisation.routes.js` | Staff | `org.update` | partial org fields incl. `logoDocumentId` | `{ data: Org }` | `ct_organisations`, `ct_documents`, `ct_audit_log` | Existing (logo validation drift vs D3) |
| POST | `/admin/organisations/:orgId/archive` | `organisation.routes.js` | Staff | `org.archive` | `orgId` | `{ data: Org }` (`status='archived'`) | `ct_organisations`, `ct_audit_log` | Existing |
| GET | `/admin/organisations/:orgId/logo` | `organisation.routes.js` | Staff | `org.read` | `orgId` | inline raster stream (`nosniff`, `private, no-store`, sandbox CSP) | `ct_organisations`, `ct_documents`, `ct_document_versions` | Existing |
| PUT | `/admin/organisations/:orgId/logo` | `organisation.routes.js` | Staff | `org.update` | `{ logoDocumentId: uuid \| null }` | `{ data: Org }` | `ct_organisations`, `ct_documents`, `ct_audit_log` | Existing (drift vs D3) |
| POST | `/admin/organisations/:orgId/logo` | `organisation.routes.js` | Staff | `org.update` | multipart `file` (`uploadRateLimit`, `parseSingleFileUpload`) | `{ data: Org }` | `ct_organisations`, `ct_documents`, `ct_document_versions`, `ct_audit_log` | Existing (drift vs D3) |
| DELETE | `/admin/organisations/:orgId/logo` | `organisation.routes.js` | Staff | `org.update` | `orgId` | `{ data: Org }` (`logoDocumentId: null`) | `ct_organisations`, `ct_audit_log` | Existing |
| GET | `/admin/staff` | `staff.routes.js` | Staff | `staff.read` | — | `{ data: Staff[] }` | `ct_users` | Existing |
| POST | `/admin/staff` | `staff.routes.js` | Staff | `staff.manage` | `{ email, fullName, staffRole, jobTitle?, phone? }` | `201 { data: { user, invite } }` | `ct_users`, `ct_user_tokens`, `ct_audit_log` | Existing |
| PATCH | `/admin/staff/:userId` | `staff.routes.js` | Staff | `staff.manage` | partial staff fields (cannot edit self role/status) | `{ data: Staff }` | `ct_users`, `ct_audit_log` | Existing |
| GET | `/admin/organisations/:orgId/staff-assignments` | `staff.routes.js` | Staff | `org.read` | `orgId` | `{ data: Assignment[] }` | `ct_staff_assignments`, `ct_users` | Existing |
| POST | `/admin/organisations/:orgId/staff-assignments` | `staff.routes.js` | Staff | `org.staff.assign` | `{ userId }` | `201 { data: Assignment[] }` | `ct_staff_assignments`, `ct_audit_log` | Existing |
| DELETE | `/admin/organisations/:orgId/staff-assignments/:userId` | `staff.routes.js` | Staff | `org.staff.assign` | protects lead consultant (409) | `204` | `ct_staff_assignments`, `ct_audit_log` | Existing |
| GET | `/admin/organisations/:orgId/users` | `membership.routes.js` | Staff | `org.read` | `orgId` | `{ data: ClientUser[] }` | `ct_memberships`, `ct_users` | Existing |
| POST | `/admin/organisations/:orgId/users` | `membership.routes.js` | Staff | `org.users.manage` | `{ email, fullName, role, jobTitle?, phone? }` | `201 { data: { user, invite } }` | `ct_users`, `ct_memberships`, `ct_user_tokens`, `ct_audit_log` | Existing |
| PATCH | `/admin/organisations/:orgId/users/:userId` | `membership.routes.js` | Staff | `org.users.manage` | partial client user fields | `{ data: ClientUser }` | `ct_users`, `ct_memberships`, `ct_audit_log` | Existing |
| POST | `/admin/organisations/:orgId/users/:userId/resend-invite` | `membership.routes.js` | Staff | `org.users.manage` | — | `{ data: { invite } }` | `ct_user_tokens`, `ct_audit_log` | Existing |
| GET | `/client/dashboard` | `consulting/index.js` | Client | `client.dashboard` | — | scoped client dashboard DTO | multi-table scoped counts | Existing |
| GET | `/client/organisation` | `consulting/index.js` | Client | `client.org.read` | — | client-safe org DTO | `ct_organisations` | Existing |
| GET | `/client/organisation/logo` | `consulting/index.js` | Client | `client.org.read` | — | inline raster stream | `ct_organisations`, `ct_documents`, `ct_document_versions` | Existing |
| GET | `/client/users` | `membership.routes.js` | Client | `client.users.read` | — | `{ data: ClientUser[] }` (own org) | `ct_memberships`, `ct_users` | Existing |
| POST | `/client/users` | `membership.routes.js` | Client | `client.users.manage` | invite user (client roles only) | `201 { data: { user, invite } }` | `ct_users`, `ct_memberships`, `ct_user_tokens`, `ct_audit_log` | Existing |
| PATCH | `/client/users/:userId` | `membership.routes.js` | Client | `client.users.manage` | keeps ≥1 active `client_admin`; cannot edit self | `{ data: ClientUser }` | `ct_users`, `ct_memberships`, `ct_audit_log` | Existing |
| POST | `/client/users/:userId/resend-invite` | `membership.routes.js` | Client | `client.users.manage` | — | `{ data: { invite } }` | `ct_user_tokens`, `ct_audit_log` | Existing |

### 5.4 Projects, Deliverables, Folders, Documents & Reviews

| Area | Admin Endpoints (`/admin/...`) | Client Endpoints (`/client/...`) | Handler Files | Key Tables | Status |
|---|---|---|---|---|---|
| **Projects** | `GET /projects`, `POST /organisations/:orgId/projects`, `GET /projects/:projectId`, `PATCH /projects/:projectId`, `PUT /projects/:projectId/members`, `POST /projects/:projectId/milestones`, `PATCH /milestones/:milestoneId`, `DELETE /milestones/:milestoneId`, `GET/POST /projects/:projectId/updates`, `GET/POST /projects/:projectId/tasks`, `PATCH/DELETE /tasks/:taskId` | `GET /projects`, `GET /projects/:projectId`, `GET /projects/:projectId/updates` (`visible_to_client = true` only) | `project.routes.js` | `ct_projects`, `ct_project_members`, `ct_milestones`, `ct_project_updates`, `ct_project_tasks` | Existing |
| **Deliverables** | `GET /deliverables`, `POST /projects/:projectId/deliverables`, `GET /deliverables/:deliverableId`, `PATCH /deliverables/:deliverableId` | `GET /deliverables`, `GET /deliverables/:deliverableId`, `POST /deliverables/:deliverableId/feedback` (`client.deliverables.feedback`; `approved` requires `approve`) | `deliverable.routes.js` | `ct_deliverables`, `ct_deliverable_feedback` | Existing |
| **Folders** | `GET /organisations/:orgId/folders`, `GET /organisations/:orgId/folders/tree`, `POST /organisations/:orgId/folders`, `GET/PATCH/DELETE /folders/:folderId` | `GET /folders`, `GET /folders/tree`, `POST /folders`, `GET/PATCH /folders/:folderId` | `folder.routes.js` | `ct_folders` | Existing |
| **Documents** | `GET /documents`, `POST /organisations/:orgId/documents`, `GET/PATCH/DELETE /documents/:documentId`, `GET /documents/:documentId/download`, `GET/POST /documents/:documentId/versions`, `GET /documents/:documentId/versions/:versionId/download` | `GET /documents`, `POST /documents`, `GET/PATCH /documents/:documentId`, `GET /documents/:documentId/download`, `GET/POST /documents/:documentId/versions`, `GET /documents/:documentId/versions/:versionId/download` | `document.routes.js` | `ct_documents`, `ct_document_versions` | Existing |
| **Document Reviews** | `GET /documents/:documentId/reviews`, `POST /documents/:documentId/versions/:versionId/request-review` | `GET /documents/:documentId/reviews`, `POST /documents/:documentId/versions/:versionId/reviews` | `document-review.routes.js` | `ct_document_reviews` | Existing |

### 5.5 Actions, Meetings, Messages, Notifications, Support & Reports

| Area | Admin Endpoints (`/admin/...`) | Client Endpoints (`/client/...`) | Handler Files | Key Tables | Status |
|---|---|---|---|---|---|
| **Actions** | `GET /actions`, `POST /organisations/:orgId/actions`, `GET/PATCH /actions/:actionId`, `POST /actions/:actionId/cancel` | `GET /actions`, `GET/PATCH /actions/:actionId` (`open`/`in_progress`/`completed` only) | `action.routes.js` | `ct_actions`, `ct_action_documents` | Existing |
| **Meetings** | `GET /meetings`, `POST /organisations/:orgId/meetings`, `GET/PATCH /meetings/:meetingId`, `POST /meetings/:meetingId/cancel`, `POST /meetings/:meetingId/actions` | `GET /meetings`, `GET /meetings/:meetingId` (read-only) | `meeting.routes.js` | `ct_meetings`, `ct_meeting_attendees`, `ct_actions` | Existing |
| **Messages** | `GET /messages/threads`, `POST /organisations/:orgId/messages/threads`, `GET /messages/threads/:threadId`, `GET/POST /messages/threads/:threadId/messages`, `POST /messages/threads/:threadId/read` | `GET/POST /messages/threads`, `GET /messages/threads/:threadId`, `GET/POST /messages/threads/:threadId/messages`, `POST /messages/threads/:threadId/read` | `message.routes.js` | `ct_message_threads`, `ct_messages`, `ct_message_reads` | Existing |
| **Notifications** | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read-all`, `POST /notifications/:notificationId/read` | same under `/client/notifications*` | `notification.routes.js` | `ct_notifications` | Existing |
| **Support** | `GET/GET:id/PATCH /support/requests`, `POST /support/requests/:requestId/replies` | `GET /help/articles`, `GET/POST/GET:id /support/requests`, `POST /support/requests/:requestId/replies` | `support.routes.js` | `ct_support_requests`, `ct_support_replies` (+ static `help-articles.json`) | Existing |
| **Reports** | `GET /reports/:type` (`project-progress`, `consultancy-completion`, `deliverables`, `outstanding-actions`, `training-attendance`, `training-certificates`, `client-activity`; `format=json\|csv\|xlsx\|pdf`) | `GET /reports/:type` (all except `client-activity`; rejects `organisationId` query param) | `report.routes.js` | live read-only SQL + `ct_audit_log` | Existing |

### 5.6 Training (`/admin` & `/client`)

| Method | Endpoint | Handler File | Auth | Permission | Request / Notes | Response | DB Tables | Status |
|---|---|---|---|---|---|---|---|---|
| GET | `/admin/courses` | `training.routes.js` | Staff | `training.course.read` | `status`, `category`, `search`, pagination | paginated courses | `ct_courses` | Existing |
| POST | `/admin/courses` | `training.routes.js` | Staff | `training.course.manage` | `{ title, description?, learningObjectives?, category?, durationMinutes?, status? }` | `201 { data: Course }` | `ct_courses`, `ct_audit_log` | Partial (no course type/validity/modules) |
| PATCH | `/admin/courses/:courseId` | `training.routes.js` | Staff | `training.course.manage` | partial course fields | `{ data: Course }` | `ct_courses`, `ct_audit_log` | Partial |
| GET | `/admin/training-sessions` | `training.routes.js` | Staff | `training.session.read` | `organisationId`, `courseId`, `status`, pagination (trainer sees own only) | paginated sessions | `ct_training_sessions`, `ct_courses`, `ct_organisations` | Existing |
| POST | `/admin/organisations/:orgId/training-sessions` | `training.routes.js` | Staff | `training.session.create` | `{ courseId, trainerId?, startsAt, endsAt?, location?, capacity?, status? }` | `201 { data: Session }` | `ct_training_sessions`, `ct_audit_log` | Existing |
| GET | `/admin/training-sessions/:sessionId` | `training.routes.js` | Staff | `training.session.read` | includes `materials[]`, `bookings[]` | `{ data: SessionDetail }` | `ct_training_sessions`, `ct_session_materials`, `ct_training_bookings`, `ct_attendance`, `ct_certificates` | Existing |
| PATCH | `/admin/training-sessions/:sessionId` | `training.routes.js` | Staff | `training.session.manage` | trainer cannot reassign away from self | `{ data: SessionDetail }` | `ct_training_sessions`, `ct_audit_log` | Existing |
| POST | `/admin/training-sessions/:sessionId/materials` | `training.routes.js` | Staff | `training.session.manage` | `{ documentId }` | `201 { data: SessionDetail }` | `ct_session_materials`, `ct_notifications`, `ct_audit_log` | Existing |
| POST | `/admin/training-sessions/:sessionId/materials/upload` | `training.routes.js` | Staff | `training.session.manage` + `document.write` | multipart `file` (**missing `uploadRateLimit`**) | `201 { data: Document }` | `ct_documents`, `ct_document_versions`, `ct_session_materials`, `ct_notifications` | Existing (minor gap: no rate limit) |
| POST | `/admin/training-sessions/:sessionId/bookings` | `training.routes.js` | Staff | `training.session.manage` | `{ userId }` OR `{ attendeeName, attendeeEmail }` | `201 { data: Booking }` | `ct_training_bookings`, `ct_audit_log` | Existing |
| PUT | `/admin/training-bookings/:bookingId/attendance` | `training.routes.js` | Staff | `training.attendance.manage` | `{ attended: boolean }` | `{ data: Booking }` | `ct_attendance`, `ct_audit_log` | Existing |
| POST | `/admin/training-bookings/:bookingId/certificate` | `training.routes.js` | Staff | `training.certificate.issue` | `{ documentId? }` (requires `attended=true`) | `201 { data: Booking }` (`BC-YYYY-00001`) | `ct_certificates`, `ct_audit_log` | Partial (no expiry/PDF auto-gen) |
| GET | `/client/training/courses` | `training.routes.js` | Client | `client.training.read` | active courses only | paginated courses | `ct_courses` | Existing |
| GET | `/client/training/sessions` | `training.routes.js` | Client | `client.training.read` | own org only | paginated sessions | `ct_training_sessions` | Existing |
| GET | `/client/training/sessions/:sessionId` | `training.routes.js` | Client | `client.training.read` | **returns ALL org bookings incl. attendee emails** | `{ data: SessionDetail }` | `ct_training_sessions`, `ct_session_materials`, `ct_training_bookings` | Partial (privacy gap for learner role) |
| POST | `/client/training/sessions/:sessionId/bookings` | `training.routes.js` | Client | `client.training.book` | `{ userId }` OR `{ attendeeName, attendeeEmail }` | `201 { data: Booking }` | `ct_training_bookings`, `ct_audit_log` | Existing |
| GET | `/client/training/certificates` | `training.routes.js` | Client | `client.training.read` | **returns ALL org certificates** | `{ data: Cert[] }` | `ct_certificates`, `ct_training_bookings` | Partial (privacy gap for learner role) |

---

## 6. Existing Authentication & Authorization

- **JWT authentication (`backend/src/core/middleware/authenticate.js`):**
  - `HS256`, audience `'beaumont-consulting'`, default expiry `8h` (`JWT_EXPIRES_IN`).
  - `authenticate()` re-reads `ct_users` + `ct_memberships` + `ct_organisations` on **every request** and checks `user.status === 'active'`, `org_status !== 'archived'`, and `principal.tokenVersion === claims.tv` → immediate deactivation, archive, role-change, and logout-everywhere revocation.
  - Platform SSO integration point is ready via `ct_users.platform_user_id` and `verifyCredentialToken()`.
- **Password & Lockout (`backend/src/modules/consulting/auth/auth.service.js`):**
  - `bcryptjs` cost factor `12`; password policy requires ≥12 chars, letters + numbers (`common.validation.js`).
  - Timing-equalised login via `DUMMY_HASH` and `forgotPassword` (`MIN_FORGOT_PASSWORD_MS = 100`).
  - Lockout after `5` failed attempts for `15` minutes (`failed_login_count`, `locked_until`).
  - Single-use SHA-256 hashed tokens in `ct_user_tokens`: invite (`7 days`), password reset (`60 minutes`). `devInviteToken` returned only when `NODE_ENV !== 'production'`.
- **MFA (`backend/src/core/security/mfa.js`, `auth.service.js`):**
  - Pure Node RFC 6238 TOTP (`SHA1`, 6 digits, 30s step, ±1 window, `crypto.timingSafeEqual`).
  - Secrets encrypted with `AES-256-GCM` (`MFA_ENCRYPTION_KEY`, validated 32 bytes in production).
  - 10 single-use SHA-256 hashed recovery codes in `ct_mfa_recovery_codes`.
  - `MFA_REQUIRED_FOR_STAFF` enforced via `enforceStaffMfa` on `/admin` and `/me` (can return `403 MFA_REQUIRED`).
  - Production config validator (`backend/src/config/environment.js`) refuses missing/placeholder `JWT_SECRET`, `MFA_ENCRYPTION_KEY`, `MAIL_HOST`, `MAIL_FROM`, non-HTTPS `APP_BASE_URL`, wildcard/`http://` `CORS_ORIGINS`, or `MAIL_CONSOLE_SHOW_BODY=1`.
- **Authorization & Tenant Scope (`backend/src/core/middleware/authorize.js`):**
  - Area separation: `/admin/*` requires `userType === 'staff'`; `/client/*` requires `userType === 'client'`.
  - Dynamic RBAC overrides stored in `ct_settings` (`key = 'rbac.role_permissions'`), loaded on boot via `loadRolePermissionsFromDb()` and mutated live via `PUT /admin/roles-permissions` / `POST /admin/roles-permissions/reset`.
  - Core `super_admin` permissions locked: `dashboard.admin`, `staff.read`, `staff.manage`, `settings.read`, `settings.write`.
  - `buildScope(principal)`:
    - `super_admin` / `admin`: `{ all: true }`.
    - `consultant` / `trainer`: `{ all: false, organisationIds: [...assigned] }`. Trainers additionally filtered to `s.trainer_id = principal.id`.
    - Client users: `{ all: false, organisationIds: [own], clientUserId, restrictToProjectMembership: clientRole === 'client_manager' }`.
  - Out-of-scope tenant IDs always throw `404 NOT_FOUND` (never `403`) to prevent tenant enumeration.

---

## 7. Existing Role & Permission Matrix

Source: `backend/src/core/middleware/authorize.js` (defaults — note live overrides may exist in `ct_settings.rbac.role_permissions` in a running database).

### 7.1 Staff Roles (4)

| Permission Group | `super_admin` (38) | `admin` (36) | `consultant` (23) | `trainer` (11) |
|---|---|---|---|---|
| Dashboard | `dashboard.admin` | `dashboard.admin` | `dashboard.admin` | `dashboard.admin` |
| Organisations | `org.read`, `org.create`, `org.update`, `org.archive`, `org.users.manage`, `org.staff.assign` | same | `org.read` | `org.read` |
| Staff | `staff.read`, `staff.manage` | `staff.read` | — | — |
| Projects | `project.read`, `project.write` | same | same | — |
| Deliverables | `deliverable.read`, `deliverable.write` | same | same | — |
| Documents | `document.read`, `document.write` | same | same | `document.read` |
| Actions | `action.read`, `action.write` | same | same | — |
| Meetings | `meeting.read`, `meeting.write` | same | same | — |
| Training | `course.read/manage`, `session.read/create/manage`, `attendance.manage`, `certificate.issue` | same | `course.read`, `session.read` | `course.read`, `session.read/manage`, `attendance.manage`, `certificate.issue` |
| Messages / Notifications | `message.read/write`, `notification.read` | same | same | `notification.read` |
| Reports | `report.read`, `report.training.read`, `report.activity.read` | `report.read`, `report.training.read` *(note: `report.activity.read` absent in current default)* | `report.read`, `report.training.read`, `report.activity.read` | `report.training.read` |
| Settings / Support / Audit | `settings.read/write`, `preferences.manage`, `support.read/write`, `audit.read` | same | `preferences.manage`, `support.read/write` | `preferences.manage` |

### 7.2 Client Roles (4)

| Permission Group | `client_admin` (26) | `client_director` (25) | `client_manager` (19) | `client_training_coordinator` (9) |
|---|---|---|---|---|
| Dashboard / Org | `client.dashboard`, `client.org.read` | same | same | same |
| Client Users | `client.users.read`, `client.users.manage` | `client.users.read` | — | — |
| Projects | `client.projects.read` | same | `client.projects.read` *(member projects only)* | — |
| Deliverables | `read`, `feedback`, `approve` | `read`, `feedback`, `approve` | `read`, `feedback` *(no approve)* | — |
| Documents | `read`, `upload`, `review`, `approve` | `read`, `upload`, `review`, `approve` | `read`, `upload`, `review` *(org-wide shared + member project docs; no approve)* | `read` |
| Actions / Meetings | `actions.read/update`, `meetings.read` | same | same | — |
| Training | `client.training.read`, `client.training.book` | same | `client.training.read` | `client.training.read`, `client.training.book` |
| Messages / Notifications | `messages.read/write`, `notifications.read` | same | same | `notifications.read` |
| Reports | `client.reports.read`, `client.reports.training.read` | same | `client.reports.read` | `client.reports.training.read` |
| Preferences / Support | `preferences.manage`, `support.read/write` | same | same | same |

### 7.3 Permission Gaps for New Client LMS Requirements

1. **No `learner` role** (either a new `ClientRole` `client_learner` — recommended so learners stay tenant-scoped inside `ct_memberships` — or a separate learner user type if internal Beaumont staff also take courses as learners).
2. **No learner-specific permissions:** e.g. `lms.self.read`, `lms.self.enrol`, `lms.self.complete`, `lms.quiz.attempt`, `lms.certificates.self.read`, `lms.history.self.read`.
3. **No LMS manager/compliance permissions:** e.g. `training.assign`, `training.compliance.read`, `client.training.assign`, `client.training.compliance.read`, `client.training.courses.upload` (if client managers must upload org-specific courses).
4. **No document/certificate ownership isolation** inside `client.training.read` — currently any client role with `client.training.read` sees every booking and certificate in the organisation.

---

## 8. Consulting Portal Requirements Audit (Module A)

| # | Client Requirement | Status | Existing Implementation Evidence | Gaps / Notes |
|---|---|---|---|---|
| 1 | Secure client login | **EXISTING** | `POST /api/consulting/auth/login`, `authenticate.js`, `auth.service.js`, lockout, MFA, password reset, invite accept | No gap. Token stored in `localStorage` on frontend (`frontend/src/api.js` `TOKEN_KEY`) — noted as security consideration in Section 12. |
| 2 | Client-specific dashboard | **EXISTING** | `GET /api/consulting/client/dashboard` (`dashboard.service.js` `clientDashboard()`) | Includes `organisation` (with `logoDocumentId`), `activeProjects`, `deliverablesAwaitingYourReview`, `upcomingDeadlines`, `documents`, `actions`, `meetings`, `training`. |
| 3 | View assigned projects | **EXISTING** | `GET /api/consulting/client/projects`, `GET /client/projects/:projectId` (`project.routes.js`, `project.repository.js`) | `client_manager` restricted to `ct_project_members`; `client_admin`/`client_director` see all org projects. |
| 4 | Track project progress | **EXISTING** | `ct_projects.progress_percent`, `ct_projects.status`, `ct_milestones[]`, `ct_project_updates` (`visible_to_client=true`) | No gap. |
| 5 | View deliverables & project updates | **EXISTING** | `GET /client/deliverables`, `GET /client/deliverables/:id`, `GET /client/projects/:id/updates` | Internal staff tasks (`ct_project_tasks`) and internal updates (`visible_to_client=false`) are never exposed. |
| 6 | Access organisation-specific documents | **EXISTING** | `GET /client/documents`, `GET /client/folders`, `GET /client/folders/tree` (`document.repository.js` `visibleDocumentFilter()`) | `internal` docs strictly excluded; `client_manager` restricted to org-wide or member-project docs. |
| 7 | Download permitted documents | **EXISTING** | `GET /client/documents/:documentId/download`, `GET /client/documents/:documentId/versions/:versionId/download` (`document.routes.js`, `document.service.js`) | Forced `attachment`, `nosniff`, `private, no-store`, sandbox CSP, optional `REQUIRE_CLEAN_SCAN`. |
| 8 | View document versions | **EXISTING** | `GET /client/documents/:documentId/versions`, `POST /client/documents/:documentId/versions` | Full version history with SHA-256 checksums; `storage_key` never exposed. |
| 9 | Review & provide feedback | **EXISTING** | `POST /client/deliverables/:deliverableId/feedback`, `POST /client/documents/:documentId/versions/:versionId/reviews`, `GET /client/documents/:documentId/reviews` | Append-only audit-linked approvals/amendments. |
| 10 | Receive relevant notifications | **EXISTING / PARTIAL** | `GET /client/notifications*`, `notification.service.js`, `notify-deadlines.js` | In-app notifications work fully. **Gap:** optional email dispatch checks only `NOTIFICATION_EMAIL_TYPES` env var and ignores `ct_user_preferences`. |
| 11 | Organisation logo upload/preview (supporting requirement) | **PARTIALLY ALIGNED** | D1 endpoints in `organisation.routes.js` + `organisation.service.js`; D3 helpers in `storage.js` + `document.service.js` | Works end-to-end, but D1 does **not** yet delegate to D3's stricter `validateLogoUpload` / `parseLogoUpload` / `uploadLogo` / `prepareLogoPreview` (GIF & dimension/MIME mismatch). |

**Additional Verified Brand/Config Check (Read-Only):**
- Frontend `frontend/index.html` `<title>` is `Beaumont | Consulting Portal` and sidebar brand subtitle in `frontend/src/App.jsx` line 641 is `CONSULTING` (while login screen says `CONSULTING & TRAINING`). `backend/src/core/mail/index.js` and `settings.service.js` defaults also say `Beaumont Consulting Portal`. These are branding updates (out of scope for this read-only audit).

---

## 9. LMS / Online Training Requirements Audit (Module B)

The repository **already includes** a working instructor-led session training module (`backend/src/modules/consulting/training/` + `frontend/src/components/TrainingPage.jsx`). However, most self-paced online LMS features requested by the client are **not yet implemented**.

| # | Client Requirement | Status | Existing Implementation / Gap |
|---|---|---|---|
| 1 | Learner login | **PARTIALLY IMPLEMENTED** | Users can log in via `POST /auth/login` with existing staff/client roles, **but no dedicated `learner` role** exists (`ClientRole` has only 4 roles; `StaffRole` has 4 roles). |
| 2 | Assigned courses | **NOT IMPLEMENTED** | `ct_courses` is a global catalogue; `ct_training_bookings` only books a live session (`session_id` required). No course-assignment/enrolment table exists. |
| 3 | Mandatory vs professional development courses | **NOT IMPLEMENTED** | `ct_courses` has free-text `category` (`VARCHAR(100)`) only — no `course_type` enum (`mandatory` / `professional_development` / `optional`), no mandatory flag, no due-date rule. |
| 4 | Training videos | **NOT IMPLEMENTED** | `storage.js` `ALLOWED_FILE_TYPES` allows PDF, Office, text, and images (`png/jpg/jpeg/gif/webp`) — **no `mp4`/`webm` video support**, no HTTP `Range` streaming endpoint, no external video embed metadata, no chunked/resumable upload (`20 MB` default cap). |
| 5 | PDFs and learning materials | **PARTIALLY IMPLEMENTED** | `ct_session_materials` links `ct_documents` to live sessions (`POST /training-sessions/:sessionId/materials` and `/materials/upload`). Not structured into course modules/lessons for self-paced learning. |
| 6 | Course progress tracking | **NOT IMPLEMENTED** | Only binary live-session `ct_attendance.attended` exists. No lesson completion, video watch position, `% complete`, or `in_progress`/`completed` enrolment lifecycle. |
| 7 | Online quizzes | **NOT IMPLEMENTED** | Zero quiz/question/option/answer tables, routes, or services. |
| 8 | Assessment results | **NOT IMPLEMENTED** | Zero attempt history, scoring, pass/fail thresholds, or retake limits. |
| 9 | Certificates | **PARTIALLY IMPLEMENTED** | `ct_certificates` issues unique `BC-YYYY-00001` records linked to `booking_id` and optional manually uploaded `document_id`. **Missing:** automatic PDF certificate generation (though `pdfkit` is already installed!), public/QR verification code, self-paced completion trigger, learner-only download scope. |
| 10 | Individual training records | **PARTIALLY IMPLEMENTED** | `GET /admin/reports/training-attendance` & `training-certificates` show session rows org-wide, **but** no per-user transcript endpoint exists (combining mandatory, CPD, in-progress, overdue, quiz scores, completed, expired). |
| 11 | Course completion records | **PARTIALLY IMPLEMENTED** | Exists only as `ct_attendance.attended = true` for live sessions. No completion timestamp on a course-level enrolment. |
| 12 | Expiry dates | **NOT IMPLEMENTED** | Neither `ct_courses` (validity period) nor `ct_certificates` (`expires_at`) nor enrolments store expiry dates. |
| 13 | Automatic renewal reminders | **NOT IMPLEMENTED** | `notify-deadlines.js` checks only `ct_deliverables` and `ct_actions` (`deadline.deliverable_due`, `deadline.action_due`). Zero training expiry notification types, cron wiring, or renewal history. |
| 14 | Manager dashboard data | **PARTIALLY IMPLEMENTED** | `dashboard.service.js` returns basic `{ bookings, attended, certificatesIssued }`. **Missing:** staff progress %, mandatory completion %, overdue/expiring counts, compliance breakdown by course/user/org. |
| 15 | Course creation & uploading | **PARTIALLY IMPLEMENTED** | Staff (`training.course.manage`) can create/edit `ct_courses` metadata and upload PDFs/docs to sessions. **Missing:** structured lesson/video/quiz authoring; client managers cannot upload org-specific courses. |
| 16 | Course assignment | **NOT IMPLEMENTED** | No bulk or individual assignment endpoint or due date / recurrence rules. |
| 17 | Training reports | **PARTIALLY IMPLEMENTED** | `training-attendance` and `training-certificates` exist in `json`/`csv`/`xlsx`/`pdf`. **Missing:** compliance report, overdue/outstanding training report, expiry/renewal forecast report, quiz results report. |
| 18 | Certificate & expiry monitoring | **NOT IMPLEMENTED** | No expiry status (`valid` / `expiring_soon` / `expired` / `renewed`) or monitoring query. |
| 19 | Mobile / tablet / computer API compatibility | **EXISTING** | Stateless REST JSON API with Bearer JWT and responsive React UI works across devices; video playback will need HTTP `Range` (206 Partial Content) support for mobile Safari/Chrome. |

---

## 10. Database Enhancement Proposal (Additive Only — No Migrations Executed)

### A. Existing Entities Requiring NO Modification
`ct_users`, `ct_organisations`, `ct_staff_assignments`, `ct_user_tokens`, `ct_mfa_recovery_codes`, `ct_projects`, `ct_project_members`, `ct_milestones`, `ct_project_updates`, `ct_project_tasks`, `ct_deliverables`, `ct_deliverable_feedback`, `ct_folders`, `ct_documents`, `ct_document_versions`, `ct_document_reviews`, `ct_actions`, `ct_action_documents`, `ct_meetings`, `ct_meeting_attendees`, `ct_message_threads`, `ct_messages`, `ct_message_reads`, `ct_notifications`, `ct_settings`, `ct_user_preferences`, `ct_support_requests`, `ct_support_replies`, `ct_session_materials`, `ct_attendance`, `ct_audit_log` *(optional: add index on `action`)*.

> **Note on `ClientRole` enum:** Add `client_learner` to `enum ClientRole` (or confirm whether internal Beaumont staff also need learner access — if so, allow `ct_training_enrolments` to reference any `ct_users.id` with optional `organisation_id` or a Beaumont internal org record).

### B. Existing Entities Requiring Additive Columns / Constraints

| Table | Proposed Addition | Purpose / Rules |
|---|---|---|
| `ct_courses` | `course_type` ENUM(`'mandatory'`, `'professional_development'`, `'optional'`) DEFAULT `'professional_development'`; `validity_months` INT NULL; `renewal_lead_days` INT NULL DEFAULT `30`; `pass_score_percent` INT NULL; `organisation_id` VARCHAR(36) NULL (FK `ct_organisations`, NULL = global Beaumont course, non-NULL = org-private course); `is_self_paced` BOOLEAN DEFAULT `false`; `published_at` DATETIME(3) NULL | Supports mandatory vs CPD, expiry calculation, org-uploaded private courses without breaking global courses. Add index `(organisation_id, status, course_type)`. |
| `ct_training_bookings` | Unique/partial check (or app lock + generated key) for active `(session_id, user_id)` when `status='booked'` | Prevents duplicate live-session bookings. Keep existing rows untouched. |
| `ct_certificates` | `enrolment_id` VARCHAR(36) NULL (UQ, FK `ct_training_enrolments`); `course_id` VARCHAR(36) NULL (FK `ct_courses`); `user_id` VARCHAR(36) NULL (FK `ct_users`); `expires_at` DATE NULL; `verification_code` VARCHAR(64) NULL (UQ); `renewal_of_certificate_id` VARCHAR(36) NULL (self-FK); make `booking_id` nullable **only** when `enrolment_id` is set (CHECK/app invariant) | Preserves 100% of existing session certificates while enabling self-paced certificates, expiry dates, verification, and renewal chains. Add index `(organisation_id, expires_at)` and `(user_id, course_id)`. |
| `ct_audit_log` | Add index `ct_audit_log_action_created_idx (action, created_at)` | Speeds up `GET /admin/audit-logs?action=...` filtering at scale. |

### C. Genuinely New Proposed LMS Tables (Minimal Set)

All new tables use `VARCHAR(36)` UUID PKs, `ON DELETE RESTRICT ON UPDATE RESTRICT`, UTC `DATETIME(3)`, and `organisation_id` wherever tenant-scoped.

| Proposed Table | Purpose | Key Columns & Types | Keys / Indexes / Unique Constraints | Tenant Isolation & Audit |
|---|---|---|---|---|
| `ct_course_modules` | Ordered sections within a course | `id`, `course_id`, `title VARCHAR(200)`, `description TEXT NULL`, `sort_order INT`, timestamps | PK `id`; FK `course_id → ct_courses`; IDX `(course_id, sort_order)` | Inherits scope from `ct_courses` (`organisation_id NULL` = global, else org-only). |
| `ct_course_lessons` | Individual videos, PDFs, links, text, or quiz placeholders | `id`, `module_id`, `course_id`, `title VARCHAR(200)`, `lesson_type ENUM('video','document','text','quiz','external_link')`, `document_id VARCHAR(36) NULL`, `external_url VARCHAR(500) NULL`, `content_markdown TEXT NULL`, `duration_seconds INT NULL`, `is_required BOOLEAN DEFAULT true`, `sort_order INT`, `archived_at DATETIME(3) NULL`, timestamps | PK `id`; FKs `module_id`, `course_id`, `document_id → ct_documents`; IDX `(course_id, module_id, sort_order)` | Video/PDF bytes stored privately via `ct_documents` (or approved video provider URL validated `https://` allow-list). |
| `ct_training_enrolments` | Course assignment & learner enrolment lifecycle (self-paced OR live-required) | `id`, `organisation_id VARCHAR(36)`, `course_id VARCHAR(36)`, `user_id VARCHAR(36)`, `assigned_by VARCHAR(36) NULL`, `source ENUM('assigned','self_enroled','session_booking')`, `is_mandatory BOOLEAN`, `status ENUM('not_started','in_progress','completed','expired','overdue','cancelled')`, `progress_percent INT DEFAULT 0`, `due_date DATE NULL`, `started_at DATETIME(3) NULL`, `completed_at DATETIME(3) NULL`, `expires_at DATE NULL`, `renewal_of_enrolment_id VARCHAR(36) NULL`, timestamps | PK `id`; FKs `organisation_id`, `course_id`, `user_id`, `assigned_by`, self-FK `renewal_of_enrolment_id`; IDX `(organisation_id, user_id, status)`, `(organisation_id, course_id, status)`, `(organisation_id, due_date)`, `(organisation_id, expires_at)` | Strictly tenant-scoped; learners read only `user_id = principal.id`. Audit `training.enrolment_created/completed/renewed`. |
| `ct_lesson_progress` | Per-enrolment lesson completion & resume timestamp | `id`, `organisation_id VARCHAR(36)`, `enrolment_id VARCHAR(36)`, `lesson_id VARCHAR(36)`, `user_id VARCHAR(36)`, `status ENUM('not_started','in_progress','completed')`, `watch_seconds INT DEFAULT 0`, `last_position_seconds INT DEFAULT 0`, `completed_at DATETIME(3) NULL`, `updated_at DATETIME(3)` | PK `id`; UQ `(enrolment_id, lesson_id)`; IDX `(organisation_id, user_id)`, `lesson_id` | Strictly scoped to owner + org managers/staff. |
| `ct_quizzes` | Quiz definition attached to a course/lesson | `id`, `course_id VARCHAR(36)`, `lesson_id VARCHAR(36) NULL`, `title VARCHAR(200)`, `description TEXT NULL`, `pass_score_percent INT DEFAULT 80`, `max_attempts INT NULL`, `time_limit_minutes INT NULL`, `shuffle_questions BOOLEAN DEFAULT false`, `status ENUM('draft','active','archived')`, `created_by`, timestamps | PK `id`; FKs `course_id`, `lesson_id`, `created_by`; IDX `(course_id, status)` | Never return correct answers to learner DTOs. |
| `ct_quiz_questions` | Questions & options inside a quiz | `id`, `quiz_id VARCHAR(36)`, `prompt TEXT`, `question_type ENUM('single_choice','multiple_choice','true_false')`, `points INT DEFAULT 1`, `sort_order INT`, `explanation TEXT NULL`, `archived_at DATETIME(3) NULL`, timestamps | PK `id`; FK `quiz_id → ct_quizzes`; IDX `(quiz_id, sort_order)` | Soft-archive preserves historical attempt integrity. |
| `ct_quiz_options` | Answer choices (`is_correct` server-side only) | `id`, `question_id VARCHAR(36)`, `label VARCHAR(500)`, `is_correct BOOLEAN DEFAULT false`, `sort_order INT` | PK `id`; FK `question_id`; IDX `(question_id, sort_order)` | `is_correct` stripped from learner responses via `toDto` allow-list. |
| `ct_quiz_attempts` | Append-only submitted assessment attempts & scores | `id`, `organisation_id VARCHAR(36)`, `enrolment_id VARCHAR(36)`, `quiz_id VARCHAR(36)`, `user_id VARCHAR(36)`, `attempt_number INT`, `score_points INT`, `max_points INT`, `score_percent INT`, `passed BOOLEAN`, `answers_json TEXT`, `started_at DATETIME(3)`, `submitted_at DATETIME(3) NULL` | PK `id`; UQ `(enrolment_id, quiz_id, attempt_number)`; IDX `(organisation_id, user_id, quiz_id)`, `enrolment_id` | Append-only after submission; server grades exclusively. Audit `training.quiz_submitted`. |
| `ct_training_reminders_log` *(optional — reuse `ct_notifications` first!)* | **Recommendation:** Reuse `ct_notifications` with `dedupe_date` + new notification types (`training.course_assigned`, `training.expiring_soon`, `training.overdue`, `training.completed`, `training.certificate_issued`, `training.compliance_alert`) instead of adding a new reminder table unless multi-stage offset rules (e.g. 60/30/7/1 days) need explicit per-stage tracking. | *(If needed later)* `enrolment_id`/`certificate_id`, `stage_days`, `sent_at` | UQ `(target_type, target_id, stage_days)` | Minimizes schema bloat; existing `ct_notifications` already guarantees idempotent daily deduplication. |

---

## 11. API Implementation Blueprint (Additive Only — Preserve Existing Contracts)

### 11.1 Consulting Portal Extensions (Small Fixes Only)

| Type | Method & Path | Purpose | Permission | Notes |
|---|---|---|---|---|
| **Extension** | `POST/PUT/DELETE/GET /admin/organisations/:orgId/logo` & `GET /client/organisation/logo` | Align D1 `organisation.service.js` with D3's `parseLogoUpload`, `storage.validateLogoUpload`, `documentService.uploadLogo`, `documentService.prepareLogoPreview` | existing (`org.update` / `org.read` / `client.org.read`) | Coordinate GIF support & 2 MB vs 5 MB limit with Developer 2 before changing contract. |
| **Internal Fix** | `notification.service.js` | Honor `ct_user_preferences.notification_email_json` (falling back to `ct_settings.defaultNotificationPreferences`) when `NOTIFICATION_EMAIL_TYPES` allows email | internal | Zero API contract change. |
| **Extension** | `POST /admin/training-sessions/:sessionId/materials/upload` | Attach existing `uploadRateLimit` middleware | existing | Zero API contract change. |

### 11.2 Proposed LMS APIs — Course Authoring & Content

| Type | Method & Path | Purpose | Permission | Request / Response Highlights | Tenant & Security Rules |
|---|---|---|---|---|---|
| **Extension** | `POST /admin/courses`, `PATCH /admin/courses/:courseId` | Accept `courseType`, `validityMonths`, `renewalLeadDays`, `passScorePercent`, `organisationId`, `isSelfPaced` | `training.course.manage` | Existing fields unchanged (optional additive fields) | If `organisationId` set, `assertOrgInScope`. |
| **New** | `POST /admin/courses/:courseId/modules` / `PATCH /admin/course-modules/:moduleId` / `DELETE /admin/course-modules/:moduleId` | Create, reorder, rename, archive modules | `training.course.manage` | `{ title, description?, sortOrder }` | Org-scoped if course belongs to org. |
| **New** | `POST /admin/course-modules/:moduleId/lessons` / `PATCH /admin/course-lessons/:lessonId` / `DELETE /admin/course-lessons/:lessonId` | Attach PDF/doc (`documentId`), video, text, quiz, or HTTPS link | `training.course.manage` | validates `documentId` via `documentRepo.existsInOrg` (or global course store); validates `externalUrl` is `https://` | Reject `javascript:`, `http:`, private IPs. |
| **New** | `GET /admin/courses/:courseId/content` | Full course tree (modules, lessons, quiz summaries) | `training.course.read` | `{ data: { course, modules: [{ ..., lessons }] } }` | Includes staff authoring metadata. |
| **New** | `POST /admin/courses/:courseId/quizzes` / `PATCH /admin/quizzes/:quizId` / `POST /admin/quizzes/:quizId/questions` / `PATCH/DELETE /admin/quiz-questions/:questionId` | Quiz & question authoring | `training.course.manage` | `{ title, passScorePercent, maxAttempts?, questions }` | Strictly staff-only (or `client.training.courses.upload` if approved for org-private courses). |
| **New** | `POST /client/training/courses` *(optional — only if clients upload own courses)* | Upload org-private course | `client.training.courses.upload` | Forced `organisationId = req.principal.organisationId` | Never creates global courses. |

### 11.3 Proposed LMS APIs — Assignments, Learner Workspace, Progress, Quizzes & Certificates

| Type | Method & Path | Purpose | Permission | Request / Response Highlights | Isolation / Validation Rules |
|---|---|---|---|---|---|
| **New** | `POST /admin/organisations/:orgId/training/enrolments` | Assign course to 1 or many org users | `training.assign` | `{ courseId, userIds[], dueDate?, isMandatory? }` → `201 { created, skipped }` | Every `userId` verified in `ct_memberships` for `orgId`. Triggers `training.course_assigned`. |
| **New** | `POST /client/training/enrolments` | Client manager/admin assigns course to own org staff | `client.training.assign` | `{ courseId, userIds[], dueDate?, isMandatory? }` | Org strictly from session; `userIds` verified in same org. |
| **New** | `GET /client/training/my/enrolments` | Learner's **own** assigned/self-enroled courses (mandatory + CPD + progress + due/expiry) | `lms.self.read` | `{ data: Enrolment[], meta }` | Strictly `WHERE e.user_id = req.principal.id AND e.organisation_id = req.principal.organisationId`. |
| **New** | `POST /client/training/my/enrolments` | Self-enrol in optional/CPD course | `lms.self.enrol` | `{ courseId }` | Allowed only for active `is_self_paced` global or own-org courses. |
| **New** | `GET /client/training/my/enrolments/:enrolmentId` | Course player view (modules, lessons, own progress, quiz summary — **no `is_correct`**) | `lms.self.read` | `{ data: EnrolmentDetail }` | `404` if not owner or wrong org. |
| **New** | `GET /client/training/lessons/:lessonId/media` | Authenticated media/video stream with HTTP **`Range` (206)** support | `lms.self.read` | binary stream (`Accept-Ranges: bytes`, `nosniff`, `private, no-store`) | Verifies active enrolment for lesson's course & org. Never exposes `storage_key`. |
| **New** | `PUT /client/training/my/enrolments/:enrolmentId/lessons/:lessonId/progress` | Save video watch position / mark lesson complete; recalculates `progress_percent` & triggers completion/cert | `lms.self.complete` | `{ status, watchSeconds?, lastPositionSeconds? }` | Strictly owner; monotonic completion rules. |
| **New** | `GET /client/training/my/enrolments/:enrolmentId/quizzes/:quizId` | Fetch quiz questions for attempt (**strips `is_correct` & `explanation`**) | `lms.quiz.attempt` | `{ data: SafeQuiz }` | Checks `maxAttempts` & active enrolment. |
| **New** | `POST /client/training/my/enrolments/:enrolmentId/quizzes/:quizId/attempts` | Submit answers; server grades atomically, stores attempt, updates enrolment/completion, issues cert if passed & all required lessons done | `lms.quiz.attempt` | `{ answers: [{ questionId, optionIds[] }] }` → `201 { scorePercent, passed, attemptNumber, certificate? }` | Server-side grading only; transactional `FOR UPDATE` on attempt count. |
| **New** | `GET /client/training/my/certificates` | Learner's **own** certificates (incl. `expiresAt`, `status`, `verificationCode`) | `lms.certificates.self.read` | `{ data: Certificate[] }` | Strictly `WHERE c.user_id = req.principal.id`. |
| **New** | `GET /client/training/my/history` | Learner's individual training transcript (courses, sessions, quiz scores, certs, expiry) | `lms.history.self.read` | `{ data: TrainingRecord[] }` | Strictly `user_id = req.principal.id`. |
| **New** | `GET /client/training/certificates/:certificateId/download` & `/admin/certificates/:certificateId/download` | Authorized PDF certificate download (generated via `pdfkit` or stored in `ct_documents`) | `lms.certificates.self.read` (owner) / `client.training.compliance.read` / `training.session.read` | PDF stream (`attachment`, `nosniff`, `private, no-store`) | `404` across tenants or unauthorized learner. |
| **New (Public optional)** | `GET /training/certificates/verify/:verificationCode` | Minimal tamper-proof verification (status, course title, issue/expiry date, masked initials — **no email/org internals**) | Public + strict `authLimiter` | `{ valid, status, courseTitle, issuedAt, expiresAt }` | Only if client explicitly wants external QR verification; confirm with D2/client. |

### 11.4 Proposed LMS APIs — Manager Compliance Dashboard & Reports

| Type | Method & Path | Purpose | Permission | Response / Query Highlights |
|---|---|---|---|---|
| **New** | `GET /admin/training/compliance` & `GET /client/training/compliance` | Manager compliance dashboard summary | `training.compliance.read` / `client.training.compliance.read` | `{ overallCompliancePercent, mandatoryAssigned, mandatoryCompleted, overdueCount, expiringWithin30Days, expiredCount, byCourse[], byUser[] }` |
| **New** | `GET /admin/training/users/:userId/record` & `GET /client/training/users/:userId/record` | Manager view of one staff member's full training transcript | `training.compliance.read` / `client.training.compliance.read` | Org-scoped `404` if user not in org/scope. |
| **Extension** | `GET /admin/reports/:type` & `GET /client/reports/:type` | Add report types: `training-compliance`, `training-overdue`, `training-expiry`, `training-quiz-results` | `report.training.read` / `client.reports.training.read` | Reuses existing `report.formatter.js` (`json`/`csv`/`xlsx`/`pdf`). |
| **Existing (tighten scope for learners)** | `GET /client/training/sessions/:sessionId` & `GET /client/training/certificates` | **Preserve** full view for `client_admin`, `client_director`, `client_training_coordinator`; **for `client_learner`**, restrict returned bookings/certificates to `user_id = principal.id` | existing | Backwards-compatible for existing manager/admin roles; closes learner privacy gap. |

---

## 12. Security & Data Protection Audit

| # | Finding | Severity | Evidence | Impact & Remediation |
|---|---|---|---|---|
| **S-1** | **In-org PII exposure for future learner role** — `GET /client/training/sessions/:sessionId` returns all org bookings (`attendeeName`, `attendeeEmail`) and `GET /client/training/certificates` returns all org certificates | **HIGH** *(when learner role is added)* | `training.repository.js:80–93`, `training.service.js:448–464` | Learners must only see their own bookings/certificates. Filter by `user_id = req.principal.id` for learner role; keep org-wide view for managers/admins/coordinators. |
| **S-2** | **D1 vs D3 organisation logo validation drift** — D1 accepts `gif`, allows `application/octet-stream`, defaults to 2 MB (`MAX_LOGO_BYTES`), skips pixel dimension checks; D3 rejects `gif` & `octet-stream`, defaults to 5 MB (`MAX_LOGO_UPLOAD_BYTES`), enforces 4096px / 16 MP | **MEDIUM** | `organisation.service.js:13–22, 84–101` vs `storage.js:273–384`, `document.service.js:593–634` | Unify `organisation.routes.js` & `organisation.service.js` onto D3's `parseLogoUpload`, `documentService.uploadLogo`, and `documentService.prepareLogoPreview` (after confirming GIF expectation with D2). |
| **S-3** | **Missing `uploadRateLimit` on training material upload** | **MEDIUM** | `training.routes.js:60–69` (compare `document.routes.js:83`) | Authenticated staff could bypass upload sliding-window and concurrency caps via `/training-sessions/:sessionId/materials/upload`. Add `uploadRateLimit`. |
| **S-4** | **JWT stored in `localStorage`** | **MEDIUM** | `frontend/src/api.js:6` (`TOKEN_KEY = "beaumont.consulting.token"`) | Any XSS vulnerability could exfiltrate bearer tokens. CSP via `helmet` mitigates risk; consider `HttpOnly; Secure; SameSite=Lax` cookie migration in a coordinated future hardening pass. (CSRF not applicable while using `Authorization: Bearer` headers.) |
| **S-5** | **Single-instance in-memory state** — `rateLimiter.js`, `uploadRateLimit.js`, and dynamic RBAC cache in `authorize.js` (`STAFF_PERMISSIONS`/`CLIENT_PERMISSIONS`) are process-local | **MEDIUM** *(multi-instance deployments)* | `rateLimiter.js`, `uploadRateLimit.js`, `authorize.js:131–166` | Horizontal scaling causes rate-limit multiplication and stale RBAC toggles across nodes. Use Redis/MySQL-backed stores and periodic/versioned RBAC cache reload before multi-instance rollout. |
| **S-6** | **Notification email preferences ignored** — `notification.service.js` checks only `process.env.NOTIFICATION_EMAIL_TYPES`, never `ct_user_preferences` or `ct_settings.defaultNotificationPreferences` | **MEDIUM** | `notification.service.js:28–33, 97` vs `settings.service.js:81–110` | Users who toggle email checkboxes on `/settings` do not get per-user email opt-in/opt-out behavior. |
| **S-7** | **`settings.service.js` limits disconnected from runtime** — `documentUploadLimits` (`25 MB`, `5 files`) and `sessionLength` (`8h`) are stored in `ct_settings` but never read by `storage.js` (`20 MB`), `upload.middleware.js` (1 file), or `environment.js` (`JWT_EXPIRES_IN`) | **LOW** | `settings.service.js:18–19` vs `storage.js`, `upload.middleware.js`, `environment.js` | Admin UI values can mislead operators; align defaults or clarify read-only status. |
| **S-8** | **Unprotected `JSON.parse(r.metadata)` in audit log endpoint** | **LOW** | `consulting/index.js:248` | A single malformed metadata row would return `500` for the page of audit logs. Wrap in safe parse helper. |
| **S-9** | **Non-atomic logo upload + link** — `organisation.service.js:203–223` commits `ct_documents` before updating `ct_organisations.logo_document_id` in a separate transaction | **LOW** | `organisation.service.js:198–225` | Failure on the second step leaves an unlinked logo document. Acceptable with cleanup or manual retry, or handle via rollback cleanup. |
| **S-10** | **`AV_SCANNER_ENABLED` and `REQUIRE_CLEAN_SCAN` default to `false`**, and `S3StorageDriver` live cloud integration is marked `UNVERIFIED` in source | **INFORMATIONAL** *(HIGH if deployed to production without ClamAV/AV)* | `backend/src/config/antivirus/index.js:21–27`, `s3Driver.js:13–14` | Enable `AV_SCANNER_ENABLED=true` + `REQUIRE_CLEAN_SCAN=true` and verify ClamAV/S3 in staging before production launch. |
| **S-11** | **Duplicate untracked source tree under `backend/prisma/`** | **INFORMATIONAL** | `git status --short` (`backend/prisma/src/`, `prisma/`, `tests/`, `package.json`, `private-storage/`) | Risk of accidental edits/imports or committing `.env`/uploads. Clean up separately with explicit user consent. |
| **S-12** | **Verified strong controls (no issues found)** | **PASS** | `db.js`, `validate.js`, `authenticate.js`, `authorize.js`, `mfa.js`, `storage.js`, `errorHandler.js` | Parameterised SQL (`Prisma.sql` + `IDENT` allowlist), Zod `.strict()` mass-assignment defense, bcrypt cost 12, timing-equalised login/reset, TOTP AES-256-GCM MFA, lockout, `404`-on-cross-tenant IDOR defense, double-extension & magic-byte upload checks, symlink-safe canonical paths, `nosniff` + sandbox CSP downloads, secret-redacted audit logs. |

*(Additional note: `backend/src/modules/consulting/index.js:160` guards `GET /admin/roles-permissions` with `staff.manage` — tighter than earlier `staff.read`, which is safer for admin separation.)*

---

## 13. File Storage & Certificate Architecture

### 13.1 Existing Document & Media Storage (`backend/src/config/storage.js`, `storage/*.js`)

- **Drivers:** `local_private` (default, `STORAGE_ROOT=./private-storage`, refuses public segments `public/static/www/htdocs/webroot` and symlinks) and `s3_private` (AWS SigV4 via native `fetch` + `crypto`, private ACL; live cloud test pending credentials).
- **Keys:** Server-generated `<orgUuid>/<fileUuid>.<ext>`; original filenames sanitized strictly for display and RFC 5987 `Content-Disposition`.
- **Upload pipeline:** `uploadRateLimit` → `parseSingleFileUpload` (streaming byte cap + 1 file + max 20 fields) → `storage.validateUpload` (extension + double-extension + MIME + magic bytes) → `stageTempFile` → optional `av.getMalwareScanner().scanBuffer()` (quarantine on infected, 503 fail-closed on scanner error) → atomic `promoteTempFile` → DB transaction for `ct_documents` + `ct_document_versions`.
- **Limits:** General documents `MAX_UPLOAD_BYTES` (default `20 MB`, hard ceiling `100 MB`); D3 logos `MAX_LOGO_UPLOAD_BYTES` (default `5 MB`, hard ceiling `10 MB`).
- **Downloads:** Always streamed through authenticated Express handlers; never served statically; sets `Content-Disposition`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: private, no-store`, `ETag`.

### 13.2 Extending Storage Safely for LMS Videos, Materials & Certificates

- **PDFs / slide decks / handouts:** Reuse `ct_documents` + `ct_document_versions` directly (zero new storage engine).
- **Training videos:**
  - *Option A (recommended for MVP / cost & scale):* Store external HTTPS video references (Vimeo/Cloudflare Stream/S3 presigned CDN URLs) in `ct_course_lessons.external_url` with strict domain allow-list + signed/domain-restricted embeds — avoids buffering 200 MB–1 GB MP4s in Node memory!
  - *Option B (private self-hosted videos):* Do **not** buffer full videos in `parseSingleFileUpload` (current middleware uses `Buffer.concat` in memory). Instead, extend storage with streaming upload directly to disk/S3 multipart + `mp4`/`webm` magic-byte checks (`ftyp` / EBML) + separate `MAX_VIDEO_UPLOAD_BYTES` + authenticated HTTP `Range` (`206 Partial Content`) reader in `localDriver.js` / `s3Driver.js`.
- **Certificates:**
  - Generate branded PDFs on issuance using the **already-installed `pdfkit`** library, store them through the existing private storage driver as a `ct_documents` row (`category: 'training'`, `visibility: 'shared'`), and link `ct_certificates.document_id`.
  - Serve downloads strictly via authorized `/certificates/:id/download` checking owner or org-scoped manager/staff permissions.

---

## 14. Notifications & Scheduler Audit

### 14.1 Existing Infrastructure

- **In-app notifications:** `ct_notifications` with composite unique `(user_id, type, source_id, dedupe_date)` enabling safe idempotent daily runs.
- **12 existing notification types (`backend/src/core/constants/consulting.js`):** `document.version_uploaded`, `deliverable.submitted_for_review`, `document.review_requested`, `message.new`, `action.assigned`, `meeting.scheduled`, `training.materials_added`, `deadline.deliverable_due`, `deadline.action_due`, `support.request_created`, `support.reply_added`, `support.status_changed`.
- **Email transport:** `console.transport.js` (dev/test only; masked email; refuses production) and `smtp.transport.js` (`nodemailer`, required in production). Generic non-confidential body + deep link only.
- **Transaction safety:** `notify(trx, ...)` returns `pendingEmails`, dispatched only **after** DB commit via `dispatchEmails(pendingEmails)`.
- **Scheduler / worker:** **No in-process cron or queue worker exists.** Only the standalone CLI script `backend/src/scripts/notify-deadlines.js` exists (must be invoked externally by OS cron / Windows Task Scheduler / container CronJob).

### 14.2 Smallest Safe Extension for LMS Reminders

1. Add 6 notification types to `NOTIFICATION_TYPES` in `consulting.js`:
   - `training.course_assigned`
   - `training.completed`
   - `training.certificate_issued`
   - `training.expiring_soon`
   - `training.overdue`
   - `training.compliance_alert`
2. Create `backend/src/scripts/notify-training-renewals.js` mirroring `notify-deadlines.js` (idempotent via `dedupe_date = today`, transaction-safe):
   - Checks `ct_training_enrolments` due within 7/3/0 days and past-due (`overdue`).
   - Checks `ct_certificates` expiring within configurable lead windows (e.g. `60`, `30`, `7`, `0` days — defaulting to course `renewal_lead_days`).
   - Notifies the learner + org `client_training_coordinator` / `client_admin` / assigned consultant (configurable, no PII in emails).
3. Update `notification.service.js` to respect `ct_user_preferences.notification_email_json` (with fallback to `ct_settings.defaultNotificationPreferences`) when `NOTIFICATION_EMAIL_TYPES` is enabled.
4. Schedule both `notify-deadlines.js` and `notify-training-renewals.js` daily via infrastructure cron (avoid putting duplicate cron timers inside Node web workers if scaling horizontally).

---

## 15. Developer 1 / Developer 2 Ownership & Integration Plan

| Area | Developer 1 (Backend / DB / Security) | Developer 2 (Frontend / UI / UX) | Coordination Required |
|---|---|---|---|
| **Existing Consulting Portal** | Bugfixes, logo D1↔D3 alignment, preference-aware emails, `uploadRateLimit` on training upload | Branding text (`Beaumont Consulting & Training`) + Beaumont Connect logo asset integration | Confirm logo MIME (`gif` yes/no) & size limit (`2 MB` vs `5 MB`) |
| **RBAC & Roles** | Add `client_learner` role + LMS permissions, learner-scoped filters on existing training endpoints | Role-based navigation/route guards for Learner vs Manager vs Trainer | Agree exact permission keys & `GET /auth/me` shape (backwards-compatible) |
| **LMS Courses & Content** | Schema additions (`ct_courses` cols, `ct_course_modules`, `ct_course_lessons`), CRUD + media streaming APIs | Course builder UI, lesson ordering, video/PDF player (mobile/tablet/desktop) | Decide video hosting strategy: external HTTPS stream (Option A) vs private MP4 upload (Option B) |
| **Enrolments, Quizzes & Progress** | `ct_training_enrolments`, `ct_lesson_progress`, `ct_quizzes*`, server-side grading, completion triggers | Learner dashboard, "My Courses", quiz runner, instant result feedback | Agree quiz JSON schema, attempt limit UX, and resume-timestamp debounce |
| **Certificates & Expiry** | `ct_certificates` additive cols, `pdfkit` PDF generation, verification code, `notify-training-renewals.js` | Certificate cards, download button, expiry badges (`valid`/`expiring`/`expired`), renewal flow | Confirm whether public QR verification route is required |
| **Manager Compliance & Reports** | Compliance aggregation API, per-user transcript API, 4 new report types (`report.formatter.js`) | Manager compliance dashboard (KPI cards, charts, overdue list, bulk assign modal, report export) | Lock JSON response contracts in `docs/consulting-portal/API_CONTRACTS.md` before UI wiring |

**Hard boundary:** Developer 1 never edits `frontend/**` and never breaks existing `/api/consulting/*` response shapes without coordinated versioning/notice.

---

## 16. Missing Functionality Matrix

| Capability | Consulting / LMS | Priority | Backend Effort | Dependencies |
|---|---|---|---|---|
| Align D1 logo upload/preview with D3 helpers | Consulting | High (quick win) | Small | Confirm `gif` + 2/5 MB |
| Wire `uploadRateLimit` on training material upload | Consulting | High (quick win) | Trivial | None |
| Honor `ct_user_preferences` in email dispatcher | Cross-cutting | Medium | Small | None |
| Wrap `JSON.parse(r.metadata)` safely in audit logs | Cross-cutting | Low (quick win) | Trivial | None |
| Dedicated `client_learner` role + learner permissions | LMS | High | Small | Decide if internal staff also take courses |
| Learner-scoped filtering on sessions/certs | LMS Security | High | Small | `client_learner` role |
| Course type (`mandatory`/`CPD`), `validity_months`, `org_id` | LMS | High | Small | Migration approval |
| Course modules & lessons + video delivery (`Range`/embed) | LMS | High | Large | Video storage decision |
| Enrolments, assignments & lesson progress tracking | LMS | High | Medium | Modules/lessons |
| Quizzes, questions, options & server-side grading | LMS | High | Large | Enrolments |
| Automated PDF certificates (`pdfkit`) + expiry + renewal chain | LMS | High | Medium | Enrolments & quizzes |
| Automatic expiry & renewal reminder script | LMS | Medium | Small–Medium | `ct_certificates.expires_at` + cron |
| Manager compliance dashboard API + per-user transcript | LMS | High | Medium | Enrolments, progress, expiry |
| New training reports (compliance, overdue, expiry, quiz) | LMS | Medium | Medium | Compliance queries |
| Multi-instance rate-limit & RBAC cache store | Production Ops | Medium (pre-scale) | Medium | Redis / shared DB decision |

---

## 17. Dependency & Integration Risks

1. **Video storage & bandwidth risk:** Self-hosting large MP4s inside Node/local disk risks memory exhaustion (current multipart parser buffers whole file in RAM) and disk exhaustion in backups (`backup.js` backs up `private-storage`). Recommend external HTTPS video hosting or direct-to-S3 presigned multipart upload.
2. **Existing platform auth integration:** `authenticate.js` currently uses standalone JWTs; when merging into the main Beaumont Connect platform, map `ct_users.platform_user_id` and swap `verifyCredentialToken()` without changing repository logic.
3. **Production AV / SMTP / MFA enforcement:** `environment.js` enforces SMTP, MFA, and HTTPS in production, while ClamAV defaults to `false` — production launch must provision ClamAV or explicitly document alternative malware scanning.
4. **Live S3 driver unverified:** `s3Driver.js` passes offline contract tests only; must run smoke test against real bucket credentials before switching `STORAGE_DRIVER=s3`.
5. **Single-instance in-memory RBAC & rate limits:** Running >1 backend replica without a shared store causes inconsistent permission toggles and rate-limit drift.
6. **External cron dependency:** `notify-deadlines.js` and future `notify-training-renewals.js` do not run automatically unless scheduled externally by ops/infra.
7. **Schema compatibility:** Existing `ct_certificates` rows reference `booking_id` (`NOT NULL` today); making `booking_id` nullable for self-paced enrolments requires careful Prisma migration + `CHECK`/app invariant verification so existing MySQL rows and tests remain intact.
8. **Duplicate files under `backend/prisma/`:** Untracked copies risk confusion during development or deployments.

---

## 18. Phased Backend Implementation Roadmap

| Phase | Scope | Reuse Existing | Key Additions / Files | Complexity | Verification / Testing |
|---|---|---|---|---|---|
| **Phase 1: Quick Alignment & Hygiene** | Align logo helpers (D1↔D3), add `uploadRateLimit` on training material upload, safe `JSON.parse` on audit logs, wire `ct_user_preferences` into email dispatch, reconcile settings docs | `storage.js`, `upload.middleware.js`, `document.service.js`, `notification.service.js` | `organisation.routes.js`, `organisation.service.js`, `training.routes.js`, `consulting/index.js`, `notification.service.js` | **Low** | Existing logo, training, notification, settings tests + new regression cases |
| **Phase 2: Roles, Learner Privacy & Auth Scope** | Add `client_learner` enum/role & LMS permissions; scope `sessions`/`certificates` for learners; decide internal-staff learner support | `authorize.js`, `common.validation.js`, `membership.*`, `training.repository.js` | Prisma migration (enum), `consulting.js`, `authorize.js`, `training.repository.js`, `training.service.js` | **Low–Medium** | Unit permission tests + cross-learner privacy & cross-tenant isolation tests |
| **Phase 3: Consulting Portal Verification** | Confirm remaining edge cases (branding copy in emails/settings defaults coordinated with D2) | All Consulting modules (already ~95% complete) | `core/mail/index.js`, `settings.service.js` defaults (if requested) | **Low** | Full regression + smoke test across all 8 existing roles |
| **Phase 4: LMS Courses, Modules, Lessons & Enrolments** | Extend `ct_courses`; add `ct_course_modules`, `ct_course_lessons`, `ct_training_enrolments`; video strategy (HTTPS embed or streaming `Range`) | `ct_courses`, `ct_documents`, `training.*` | Prisma migration, new LMS sub-modules or extensions under `training/`, `API_CONTRACTS.md` | **High** | Integration tests for global vs org-private courses, bulk assignment, cross-tenant `404` |
| **Phase 5: Progress Tracking, Quizzes & Server-Side Grading** | Add `ct_lesson_progress`, `ct_quizzes`, `ct_quiz_questions`, `ct_quiz_options`, `ct_quiz_attempts`; atomic grading & completion roll-up | `db.transaction`, `forUpdate`, `audit()` | Quiz authoring & learner attempt routes/services/validation | **High** | Verify `is_correct` never leaks, max-attempt race safety, pass/fail completion triggers |
| **Phase 6: Certificates, Expiry Dates & Renewal Reminders** | Extend `ct_certificates` (`enrolment_id`, `course_id`, `user_id`, `expires_at`, `verification_code`, renewal chain); `pdfkit` PDF generator; `notify-training-renewals.js` | `pdfkit`, `document.service.js`, `notification.service.js`, `notify-deadlines.js` | Migration, certificate generator service, renewal notification script, 6 new notification types | **Medium** | PDF generation, expiry calc, renewal chain, idempotent daily reminder dedupe tests |
| **Phase 7: Manager Compliance Dashboard & Reports** | Compliance KPI endpoint, per-user transcript endpoint, 4 new report types (`compliance`, `overdue`, `expiry`, `quiz-results`) | `dashboard.service.js`, `report.service.js`, `report.repository.js`, `report.formatter.js` | `report.validation.js`, `report.repository.js`, `report.service.js`, compliance service | **Medium** | `ONLY_FULL_GROUP_BY` MySQL tests, CSV/XLSX/PDF export tests, org & role scope tests |
| **Phase 8: Security, Multi-Instance & Integration QA** | Full regression, tenant isolation matrix extension, optional shared rate-limit/RBAC store, AV & S3 staging verification | `tests/tenant-isolation/mp7-full-matrix.test.js`, `tests/security/*` | New LMS integration/security/tenant-isolation test suites | **Medium** | Full `npm test`, security audit, staging cron + backup/restore drill |

---

## 19. Testing Strategy

Existing test suite already contains **34 test files** under `backend/tests/` (`unit/`, `integration/`, `security/`, `tenant-isolation/`, `integration/mysql/`).

For upcoming LMS & alignment phases, add targeted tests covering:
1. **Unit tests:** quiz grading accuracy, expiry date calculation (leap years, UTC boundaries), renewal window selection, `client_learner` permission matrix, video URL allow-list validator.
2. **Integration tests:** full lifecycle (`create course → add modules/lessons/quiz → assign learner → watch/complete lessons → fail attempt → pass attempt → auto-generate PDF cert with expiry → renewal reminder dry-run/idempotency → renew → compliance dashboard & CSV/XLSX/PDF report`).
3. **Tenant-isolation & learner-privacy tests:**
   - Learner A cannot read Learner B's enrolments, quiz attempts, progress, transcript, or certificates — **even inside the same organisation**.
   - Org B manager/admin cannot assign, view, or download Org A's private courses, enrolments, certificates, or compliance stats (`404`).
   - Quiz learner endpoints never serialize `is_correct` or `explanation` prior to submission.
4. **Security & regression tests:** existing `organisations-users`, `organisation-logo`, `documents-logo`, `projects-deliverables`, `documents`, `document-reviews`, `training`, `reports`, `mfa`, `auth`, `privilege`, and `mp7-full-matrix` must remain 100% green.
5. **Concurrency & operational tests:** parallel quiz submissions respect `max_attempts`, parallel bookings respect `capacity` & uniqueness, `notify-training-renewals.js` produces zero duplicate rows/emails when run twice on the same UTC day.

---

## 20. Final Recommendations & Decisions Needed Before Phase 1/2 Coding

1. **Keep everything that works:** Module A (Consulting Client Portal) is ~95% complete — do not rebuild or refactor it.
2. **Start with quick wins (Phase 1):** Align D1/D3 logo validation, add `uploadRateLimit` to training material uploads, protect `JSON.parse` in audit logs, and wire `ct_user_preferences` into email notifications.
3. **Lock 4 product decisions with Client + Developer 2 before LMS coding:**
   - **Decision 1 (Learner scope):** Are learners strictly client-organisation staff (`client_learner` inside `ct_memberships`), or do internal Beaumont staff also take courses as learners?
   - **Decision 2 (Video hosting):** External HTTPS streaming provider (recommended MVP) vs self-hosted MP4/WebM streaming with HTTP `Range`?
   - **Decision 3 (Org-private courses & client uploading):** Should only Beaumont staff create/upload courses, or can client admins/training coordinators upload their own organisation's courses?
   - **Decision 4 (Public certificate verification):** Is an unauthenticated QR/verification-code check required, or authenticated downloads only?
4. **Clean up untracked duplicate files** under `backend/prisma/` (with explicit confirmation before deleting anything).
5. **Fix pre-production blockers** before go-live: enable ClamAV (`AV_SCANNER_ENABLED=true`, `REQUIRE_CLEAN_SCAN=true`), verify real S3 (if used), schedule daily cron for `notify-deadlines.js` and `notify-training-renewals.js`, and configure shared rate-limit/RBAC stores before horizontal scaling.

---

## Appendix — Verification & Git State Disclosure

- **Report path:** `BEAUMONT_BACKEND_ARCHITECTURE_AND_IMPLEMENTATION_BLUEPRINT.md` (did not previously exist at repo root or `docs/consulting-portal/`).
- **Files modified:** **None** (strictly read-only audit; only this single new blueprint report file was created).
- **Database migrations executed:** **None**.
- **Database records modified:** **None**.
- **Dependencies installed:** **None**.
- **Environment variables changed:** **None**.
- **Git commits / pushes:** **None**.
- **Initial `git status --short` (before creating this report):**
  - `M frontend/node_modules/.vite/deps/_metadata.json`
  - `?? backend/prisma/.env.example`
  - `?? backend/prisma/.gitignore`
  - `?? backend/prisma/package-lock.json`
  - `?? backend/prisma/package.json`
  - `?? backend/prisma/prisma/`
  - `?? backend/prisma/private-storage/`
  - `?? backend/prisma/src/`
  - `?? backend/prisma/tests/`
- **Limitations disclosed:**
  - Live database rows (`ct_settings.rbac.role_permissions`, seeded accounts) were not queried during this audit; role permissions reported in Section 7 reflect source defaults in `backend/src/core/middleware/authorize.js`.
  - Live cloud S3 and ClamAV daemons are not provisioned in this workspace and were audited statically from source only.
  - Existing Beaumont Connect core platform code (`care`, `admin`, `family portal`) is not present in this repository (noted in `backend/src/routes/index.js`).
  - Individual non-training repository/service internals (e.g. `action.service.js`, `meeting.service.js`, `message.service.js`, `project.service.js`) were audited via their routes, Prisma schema, and dashboard/permission integrations rather than re-reading every line.
