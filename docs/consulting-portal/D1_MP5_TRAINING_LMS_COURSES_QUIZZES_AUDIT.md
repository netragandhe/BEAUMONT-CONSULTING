# D1-MP5 — Training LMS Backend, Courses & Quizzes Audit (Phase 1)

**Status:** Complete (Read-Only Analysis Deliverable Produced Before Implementation)  
**Branch / Base Commit:** `main` @ `c6d70b67ac56b9a98327aec4efec4765c7f18310` (`c6d70b6`)  
**Initial `git status`:** Clean (`nothing to commit, working tree clean`)  

---

## 1. Existing Training Architecture

The existing training module lives at `backend/src/modules/consulting/training/`:
- `training.routes.js` — mounts `adminRouter` under `/api/consulting/admin` and `clientRouter` under `/api/consulting/client` via `backend/src/modules/consulting/index.js`.
- `training.service.js` — course catalogue CRUD, training sessions, session materials (delegated to `documentService.upload` and `documentRepo.existsInOrg`), bookings, attendance, unique sequential certificate issuance (`BC-YYYY-NNNNN`), and client certificate listing.
- `training.repository.js` — SQL visibility scoping (`visibleSessionFilter`, `visibleBookingFilter`), course/session pagination, session materials query (using `documentRepo.visibleDocumentFilter`), and booking joins.
- `training.validation.js` — strict Zod schemas for courses, sessions, materials, bookings, attendance, and certificates.

All routes inherit `authenticate`, `requireUserType('staff'|'client')`, `enforceStaffMfa` (staff), `attachScope`, `validate`, `audit`, and `AppError` handling.

---

## 2. Existing Database Entities

From `backend/prisma/schema.prisma` and `backend/prisma/migrations/20261221155700_ct_training/migration.sql` (+ FK restrict migration `20261221170200_ct_fk_restrict`):
- `ct_courses` (global catalogue): `id`, `title`, `description`, `learning_objectives`, `category` (`VARCHAR(100)`), `duration_minutes`, `status` (`ENUM('draft','active','archived')` default `'active'`), `created_by`, `created_at`, `updated_at`. Index: `(status, category)`.
- `ct_training_sessions` (org-scoped): `id`, `organisation_id`, `course_id`, `trainer_id`, `starts_at`, `ends_at`, `location`, `capacity`, `status` (`scheduled|completed|cancelled`), `created_by`, `created_at`, `updated_at`.
- `ct_session_materials`: composite PK `(session_id, document_id)` linking sessions to `ct_documents`.
- `ct_training_bookings`: `id`, `organisation_id`, `session_id`, `user_id`, `attendee_name`, `attendee_email`, `status` (`booked|cancelled`), `created_by`, `created_at`, `updated_at`.
- `ct_attendance`: unique `booking_id`, `organisation_id`, `attended`, `recorded_by`, `recorded_at`.
- `ct_certificates`: unique `booking_id`, unique `certificate_number`, `organisation_id`, `issued_at`, `document_id`.

**Quiz / LMS Content Tables:** None exist yet.

---

## 3. Existing API Endpoints

### Staff (`/api/consulting/admin`)
| Method & Path | Permission | Classification |
|---|---|---|
| `GET /courses` | `training.course.read` | ALREADY IMPLEMENTED — preserve |
| `POST /courses` | `training.course.manage` | PARTIALLY IMPLEMENTED — extend additively |
| `PATCH /courses/:courseId` | `training.course.manage` | PARTIALLY IMPLEMENTED — extend additively |
| `GET /training-sessions` | `training.session.read` | ALREADY IMPLEMENTED — preserve |
| `POST /organisations/:orgId/training-sessions` | `training.session.create` | ALREADY IMPLEMENTED — preserve |
| `GET /training-sessions/:sessionId` | `training.session.read` | ALREADY IMPLEMENTED — preserve |
| `PATCH /training-sessions/:sessionId` | `training.session.manage` | ALREADY IMPLEMENTED — preserve |
| `POST /training-sessions/:sessionId/materials` | `training.session.manage` | ALREADY IMPLEMENTED — preserve |
| `POST /training-sessions/:sessionId/materials/upload` | `training.session.manage`, `document.write` | ALREADY IMPLEMENTED — preserve |
| `POST /training-sessions/:sessionId/bookings` | `training.session.manage` | ALREADY IMPLEMENTED — preserve |
| `PUT /training-bookings/:bookingId/attendance` | `training.attendance.manage` | ALREADY IMPLEMENTED — preserve |
| `POST /training-bookings/:bookingId/certificate` | `training.certificate.issue` | ALREADY IMPLEMENTED — preserve |

### Client (`/api/consulting/client`)
| Method & Path | Permission | Classification |
|---|---|---|
| `GET /training/courses` (`activeOnly: true`) | `client.training.read` | PARTIALLY IMPLEMENTED — extend filters/fields additively |
| `GET /training/sessions` | `client.training.read` | ALREADY IMPLEMENTED — preserve |
| `GET /training/sessions/:sessionId` | `client.training.read` | ALREADY IMPLEMENTED — preserve |
| `POST /training/sessions/:sessionId/bookings` | `client.training.book` | ALREADY IMPLEMENTED — preserve |
| `GET /training/certificates` | `client.training.read` | ALREADY IMPLEMENTED — preserve |

---

## 4. Existing Course-Related Functionality

| Requirement | Classification | Notes |
|---|---|---|
| Create / list / update course (`title`, `description`, `learningObjectives`, `category`, `durationMinutes`, `status`) | ALREADY IMPLEMENTED — preserve & extend | Uses `ct_courses` with `ENUM('draft','active','archived')` |
| Single course detail (`GET /admin/courses/:courseId`, `GET /client/training/courses/:courseId`) | NOT IMPLEMENTED — implement | Missing detail & published curriculum routes |
| Course `code`, `course_type`, `is_mandatory`, `difficulty_level`, `prerequisite_course_id`, `updated_by`, `published_at`, `archived_at` | NOT IMPLEMENTED — implement | Additive nullable/default columns on `ct_courses` |
| Dedicated configurable course categories (`ct_course_categories`) | NOT IMPLEMENTED — implement | Keep existing `category` string column for backward compatibility |
| Explicit publish / unpublish / archive lifecycle endpoints | NOT IMPLEMENTED — implement | Preserve `active` enum value so `TrainingPage.jsx` & existing tests never break; `publish` transitions to `'active'` |
| Structured `Course → Modules → Lessons → Learning Materials` | NOT IMPLEMENTED — implement | Reuse `documentService.upload` / `storage.js` for private files |

---

## 5. Existing Quiz-Related Functionality

| Requirement | Classification | Notes |
|---|---|---|
| Quizzes, questions, options (`single_choice`, `multiple_choice`, `true_false`, `short_answer`) | NOT IMPLEMENTED — implement | No quiz tables or APIs exist |
| Quiz configuration (passing %, max attempts, time limit, shuffle, result/answer visibility) | NOT IMPLEMENTED — implement | |
| Learner quiz attempts, server-side timer & grading, duplicate/concurrency guards | NOT IMPLEMENTED — implement | Must use DB locks + unique constraints |
| Short-answer manual-review state (`pending_manual_review`) | NOT IMPLEMENTED — implement | Never fake automated grading of free-text answers |
| Answer-key secrecy prior to submission | NOT IMPLEMENTED — implement | Strict learner-safe DTO allowlists |

---

## 6. Existing Role Permissions (No Changes Required to `authorize.js`)

From `backend/src/core/middleware/authorize.js`:
- **Staff:**
  - `training.course.read`: `super_admin`, `admin`, `consultant`, `trainer`
  - `training.course.manage`: `super_admin`, `admin`
  - `training.compliance.read`: `super_admin`, `admin`, `consultant`, `trainer`
  - `document.write`: `super_admin`, `admin`, `consultant`
- **Client:**
  - `client.training.read`: `client_admin`, `client_director`, `client_manager`, `client_training_coordinator`, `client_learner`
  - `client.training.self.read` / `client.training.self.complete`: all 5 client roles

These existing permissions cleanly cover all D1-MP5 LMS & quiz boundaries without modifying `authorize.js`.

---

## 7. Existing Tenant Isolation

- Global courses are shared across organisations (`ct_courses` has no `organisation_id`), with client reads restricted to `status = 'active'`.
- `ct_documents` is strictly org-scoped (`organisation_id NOT NULL`). Therefore any `ct_lesson_materials` row linked to a `ct_documents` record MUST store `organisation_id = doc.organisation_id` and restrict client visibility/downloads to `lm.organisation_id = req.principal.organisationId` and `d.visibility = 'shared'`.
- All `ct_quiz_attempts` and `ct_quiz_answers` MUST store `organisation_id` and enforce both `organisation_id = req.principal.organisationId` AND `user_id = req.principal.id` for learner operations.

---

## 8. Existing Frontend API Dependencies (Read-Only)

From `frontend/src/components/TrainingPage.jsx` and `frontend/src/api.js`:
- Calls `GET /(admin|client/training)/courses?page=1&pageSize=100` expecting `{ data: [{ id, title, description, category, durationMinutes, status, ... }], meta }`.
- Uses `COURSE_STATUSES = ['draft', 'active', 'archived']` (`frontend/src/constants.js`).
- Calls session, booking, material upload, and certificate endpoints.

Preserving `status: 'draft' | 'active' | 'archived'` and existing DTO field names ensures zero breakage in `TrainingPage.jsx`.

---

## 9. Existing Test Coverage

`backend/tests/integration/training.test.js` covers:
- Course creation, trainer `403`, session creation, material upload via `documentService.upload`, bookings & capacity `409`, attendance, unique sequential certificates, dashboard counts, trainer isolation, and cross-tenant `404`.
`backend/tests/security/learner-rbac.test.js` covers:
- `client_learner` invite/auth, least-privilege boundaries, in-org learner privacy, cross-tenant isolation, deactivation revocation.

---

## 10. Missing Functionality & 11. Identified Defects

- **Missing:** Extended course metadata, configurable categories, course detail/publish/unpublish/archive routes, module/lesson/material hierarchy, secure lesson-material download scoped to published course access, full quiz engine (CRUD, options, learner-safe retrieval, server-side attempts/timer/grading, concurrency locks, attempt history, manager read of org quiz attempts).
- **Pre-existing non-blocking defect noted (not altered in D1-MP5 scope):** `POST /admin/training-sessions/:sessionId/materials/upload` lacks `uploadRateLimit`, and `TrainingPage.jsx` calls `/client/documents/:docId/download` which blocks `client_learner`. D1-MP5 will include `uploadRateLimit` on the **new** lesson material upload route and a dedicated training-scoped material download route for lesson materials without modifying unrelated session/document files.

---

## 12. Exact Files Requiring Modifications / Additions

### Modified Existing Files (Minimal & Additive)
- `backend/prisma/schema.prisma` (additive fields on `Course` + new LMS/Quiz models + relations)
- `backend/src/modules/consulting/training/training.routes.js` (mount new LMS & quiz routes)
- `backend/src/modules/consulting/training/training.validation.js` (extend course validation additively)
- `backend/src/modules/consulting/training/training.repository.js` (support new course filters additively)
- `backend/src/modules/consulting/training/training.service.js` (support extended course columns & lifecycle actions while preserving existing contract)
- `docs/consulting-portal/API_CONTRACTS.md` (append Training LMS Courses, Content & Quizzes contracts)

### New Files
- `backend/prisma/migrations/20261223123000_ct_training_lms_quizzes/migration.sql` (strictly additive SQL migration)
- `backend/src/modules/consulting/training/training.lms.validation.js`
- `backend/src/modules/consulting/training/training.lms.repository.js`
- `backend/src/modules/consulting/training/training.lms.service.js`
- `backend/tests/integration/d1-mp5-training-lms.test.js`
- `docs/consulting-portal/D1_MP5_TRAINING_LMS_COURSES_QUIZZES_AUDIT.md` (this file)
- `docs/consulting-portal/D1_MP5_TRAINING_LMS_FINAL_REPORT.md` (final deliverable)

---

## 13. Proposed Additive Database Changes

- Alter `ct_courses` (additive only, preserving all rows): `code`, `category_id`, `course_type`, `is_mandatory`, `difficulty_level`, `prerequisite_course_id`, `updated_by`, `published_at`, `archived_at`.
- New tables (`InnoDB`, `utf8mb4_unicode_ci`, `ON DELETE RESTRICT ON UPDATE RESTRICT`):
  1. `ct_course_categories`
  2. `ct_course_modules`
  3. `ct_course_lessons`
  4. `ct_lesson_materials`
  5. `ct_quizzes`
  6. `ct_quiz_questions`
  7. `ct_quiz_question_options`
  8. `ct_quiz_attempts`
  9. `ct_quiz_answers`

---

## 14. Backward Compatibility Risks & Mitigation

- **Risk:** Renaming `'active'` course status to `'published'` would break `TrainingPage.jsx`, `training.test.js`, and `constants.js`.  
  **Mitigation:** Preserve `ENUM('draft','active','archived')`. Expose `publish`/`unpublish`/`archive` endpoints mapped cleanly to `'active'`/`'draft'`/`'archived'` plus `publishedAt`/`archivedAt` timestamps.
- **Risk:** Existing courses have `code = NULL` and `category_id = NULL`.  
  **Mitigation:** Make all added columns nullable or safely defaulted; retain `category` string column.
- **Risk:** Document uploads linked to global courses could leak across client orgs.  
  **Mitigation:** Persist owning `organisation_id` on `ct_lesson_materials` and filter client views/downloads by `organisation_id = req.principal.organisationId` and `visibility = 'shared'`.

---

## 15. Implementation Plan

1. Add additive models & fields to `schema.prisma` and create `20261223123000_ct_training_lms_quizzes/migration.sql` (manual SQL review for zero destructive statements).
2. Implement `training.lms.{validation,repository,service}.js` and extend `training.{validation,repository,service,routes}.js` minimally.
3. Update `docs/consulting-portal/API_CONTRACTS.md` (append D1-MP5 LMS & quiz section).
4. Add focused integration/security/concurrency test suite `backend/tests/integration/d1-mp5-training-lms.test.js`.
5. Run `prisma validate`, apply migration to `beaumont_test` only via `npm test` (or `prepare-test-db.js`), execute D1-MP5 tests + full backend regression suite, confirm clean `git status` diff boundaries (no `frontend/**`, `authorize.js`, `package.json`), and generate `D1_MP5_TRAINING_LMS_FINAL_REPORT.md`.
