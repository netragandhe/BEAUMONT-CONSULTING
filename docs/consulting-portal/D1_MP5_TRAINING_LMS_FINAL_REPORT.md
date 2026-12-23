# D1-MP5 — Training LMS Backend, Courses & Quizzes — Final Technical Report

**Phase:** D1-MP5 (Developer 1 — Backend)  
**Branch / Base Commit:** `main` @ `c6d70b67ac56b9a98327aec4efec4765c7f18310` (`c6d70b6`)  
**Status:** Implemented, migrated on `beaumont_test`, verified (`164 pass, 0 fail, 3 skipped`), and explicitly committed & pushed to `origin/main` per user instruction appended to the D1-MP5 request.

---

## 1. Executive Summary

D1-MP5 extends the existing Beaumont Consulting & Training backend Training module (`backend/src/modules/consulting/training/`) additively with:
- Configurable course categories (`ct_course_categories`).
- Extended course metadata (`code`, `category_id`, `course_type`, `is_mandatory`, `difficulty_level`, `prerequisite_course_id`, `updated_by`, `published_at`, `archived_at`) and explicit publish/unpublish/archive lifecycle endpoints preserving existing `ENUM('draft','active','archived')` compatibility.
- Structured learning curriculum hierarchy: **Course → Modules → Lessons → Learning Materials** (`ct_course_modules`, `ct_course_lessons`, `ct_lesson_materials`), reusing Developer 3's private document storage, validation, antivirus scanning, and quarantine pipeline (`documentService.upload` + `uploadRateLimit`) with strict per-tenant isolation for document-linked materials.
- Full backend Online Quiz Engine (`ct_quizzes`, `ct_quiz_questions`, `ct_quiz_question_options`, `ct_quiz_attempts`, `ct_quiz_answers`) supporting `single_choice`, `multiple_choice`, `true_false`, and honest manual-review `short_answer` (`pending_manual_review`), strict answer-key secrecy, server-side grading, server-side expiry enforcement, idempotency keys, per-user locking against attempt-limit race conditions, concurrent submission locking, and strict learner/organisation isolation.

No existing `frontend/**`, `authorize.js`, `authenticate.js`, `package.json`, `package-lock.json`, document storage, consulting client portal, or unrelated backend modules were modified.

---

## 2. Initial Architecture Findings

See Phase 1 deliverable: `docs/consulting-portal/D1_MP5_TRAINING_LMS_COURSES_QUIZZES_AUDIT.md`.

Key findings at `c6d70b6`:
- Existing `ct_courses` used `ENUM('draft','active','archived')` (`active` = published), consumed by `frontend/src/components/TrainingPage.jsx` and `frontend/src/constants.js`.
- Existing sessions, bookings, attendance, session materials, and unique certificate issuance (`BC-YYYY-NNNNN`) were fully functional and tested.
- Existing `authorize.js` permissions (`training.course.read`, `training.course.manage`, `training.compliance.read`, `document.write`, `client.training.read`, `client.training.self.read`, `client.training.self.complete`) already matched all D1-MP5 access boundaries without changing RBAC definitions.

---

## 3. Existing Functionality Preserved (Already Existed)

- `GET /admin/courses`, `POST /admin/courses`, `PATCH /admin/courses/:courseId`, `GET /client/training/courses` (backward-compatible fields & `active` status preserved).
- All session, session material, booking, attendance, and certificate APIs (`training.test.js` passes unchanged).
- All authentication, MFA, RBAC, consulting client portal (D1-MP3), document library, folder hierarchy, reviews, actions, meetings, messages, notifications, reports, settings, support, and frontend files (`c6d70b6`).

---

## 4. Missing Functionality Identified

1. Configurable course categories (`ct_course_categories`) and extended course fields (`code`, `category_id`, `course_type`, `is_mandatory`, `difficulty_level`, `prerequisite_course_id`, `published_at`, `archived_at`).
2. Course detail, publish, unpublish, and archive endpoints.
3. Structured `Course → Modules → Lessons → Learning Materials` hierarchy with safe external links and org-isolated private material downloads.
4. Full online quiz engine (quiz/question/option management, answer-key protection, learner attempts, server-side evaluation, timers, attempt limits, concurrency safety, and history privacy).

---

## 5. Implemented Features (Implemented & Verified)

- **Configurable categories:** `GET/POST/PATCH /admin/course-categories`, `GET /client/training/categories`.
- **Extended courses & lifecycle:** `code` (unique `409`), `categoryId` (active FK + optional auto-sync of `category` text), `courseType`, `isMandatory`, `difficultyLevel`, `prerequisiteCourseId` (self-check `422`, circular dependency `409`), `GET /admin/courses/:courseId`, `POST /admin/courses/:courseId/publish|unpublish|archive`, `GET /client/training/courses/:courseId` (`active` only).
- **Modules, lessons & materials:** CRUD, atomic reorder (`PUT .../reorder`), URL protocol allowlist (`http:`/`https:` only, blocking `javascript:`/`data:`), private file upload via `uploadRateLimit` + `parseSingleFileUpload` + `documentService.upload`, and dedicated secure download endpoints enforcing tenant isolation, published visibility, `REQUIRE_CLEAN_SCAN`, and hardened headers (`attachment`, `nosniff`, `default-src 'none'; sandbox`, `private, no-store`).
- **Online quiz engine:** Full staff CRUD & reorder, strict option validation, answer-key stripping for learners and non-managing staff (`trainer`), shuffling via `crypto.randomInt`, idempotency keys, serialized attempt-limit enforcement (`FOR UPDATE` on `ct_users`), row-locked single-submit evaluation (`FOR UPDATE` on `ct_quiz_attempts`), server-side expiry transition (`expired`), immutable question options once answers exist (`409`), `showResultsImmediately` & `showCorrectAnswersAfterSubmit` enforcement, `short_answer` honest `pending_manual_review` state, and preserved historical attempt visibility after course/quiz archiving.

---

## 6. Course Management Implementation

- Implemented additively inside `training.validation.js`, `training.repository.js`, `training.service.js`, and `training.routes.js`.
- `publish` sets `status = 'active'` and `published_at`; `unpublish` sets `status = 'draft'`; `archive` sets `status = 'archived'` and `archived_at` (all historical sessions, bookings, certificates, and quiz attempts remain intact).
- Draft and archived courses return `404` on client course detail and are excluded from `GET /client/training/courses`.

---

## 7. Module and Lesson Implementation

- Implemented in `training.lms.{validation,repository,service}.js`.
- Supports multiple ordered modules per course, multiple ordered lessons per module (`video`, `pdf`, `document`, `text`, `external_link`), `isPublished` / `isActive` flags, and atomic transactional reordering (`sort_order = 0..n-1`).
- Clients receive only lessons where the course is `active`, module is `is_published & is_active`, and lesson is `is_published & is_active`.

---

## 8. Learning-Material Handling

- Reuses Developer 3's `documentService.upload`, `documentRepo.findVisible`, `documentRepo.findVersionForDownload`, `storage.openReadStream`, `storage.buildContentDisposition`, `uploadRateLimit`, and `av.isCleanScanRequiredForDownload()`—**no second storage engine was created**.
- Because `ct_documents` is strictly org-scoped (`organisation_id NOT NULL`), document-linked `ct_lesson_materials` rows store `organisation_id = doc.organisation_id`. Global `external_link`/`text` materials store `organisation_id = NULL`.
- Clients see and download only their own organisation's `shared`, non-archived, active document materials (plus global `external_link`/`text` items). `storage_key` and `storage_driver` are never returned.

---

## 9. Quiz Engine Implementation

- Implemented in `training.lms.{validation,repository,service}.js`.
- Supports `single_choice` (>=2 options, exactly 1 correct), `multiple_choice` (>=2 options, >=1 correct), `true_false` (exactly 2 options, exactly 1 correct), and `short_answer` (0 options, manual review state).
- Draft and archived quizzes return `404` on client quiz retrieval and `startAttempt`.
- Options/type cannot be mutated once any `ct_quiz_answers` row references the question (`409`).

---

## 10. Quiz Evaluation Logic

- Server-only evaluation against `ct_quiz_question_options.is_correct` inside a `db.transaction` locking `ct_quiz_attempts` (`FOR UPDATE`).
- `single_choice` / `true_false`: exact match -> full question marks, else `0`.
- `multiple_choice`: order-insensitive exact set equality -> full question marks, else `0`.
- `short_answer`: sets `requires_manual_review = true`, `is_correct = null`, `awarded_marks = null`, and transitions attempt to `pending_manual_review` (`percentage = null`, `passed = null`).
- Empty submissions (`{ answers: [] }`) score `0 / totalMarks`.
- Duplicate `questionId`, duplicate option IDs, cross-question option IDs, extra options on single/bool/short questions, and mass-assignment fields (`passed`, `awardedMarks`, `organisationId`) are rejected with `422`.
- Expired attempts transition cleanly to `status = 'expired'` (committed outside rollback) and return `409`.
- `percentage = totalMarks > 0 ? Math.round((awardedMarks / totalMarks) * 10000) / 100 : 0`; `passed = percentage >= quiz.passing_percentage`.

---

## 11. Database Changes & Migrations

- **Schema:** `backend/prisma/schema.prisma` (additive enums `CourseType`, `CourseDifficulty`, `LessonContentType`, `QuizStatus`, `QuizQuestionType`, `QuizAttemptStatus`, 9 additive columns on `ct_courses`, 9 new models).
- **Migration:** `backend/prisma/migrations/20261223123000_ct_training_lms_quizzes/migration.sql` (strictly additive DDL: zero `DROP`, `TRUNCATE`, or destructive `ALTER`; all FKs `ON DELETE RESTRICT ON UPDATE RESTRICT`; `InnoDB` `utf8mb4_unicode_ci`).
- **Verification:** `prisma validate` passed; `node tests/helpers/prepare-test-db.js` applied migration cleanly to `beaumont_test` (`14 migrations found`).
- **Dev/Prod Safety:** Migration was NOT executed against `beaumont_dev` or production.

---

## 12. API Endpoints & Contracts

Appended cleanly to `docs/consulting-portal/API_CONTRACTS.md` under **Training LMS — Courses, Content & Online Quizzes (D1-MP5)** covering:
- Categories: `GET/POST/PATCH /admin/course-categories*`, `GET /client/training/categories`
- Courses: `GET /admin/courses/:courseId`, `POST /admin/courses/:courseId/{publish,unpublish,archive}`, `GET /client/training/courses/:courseId` (plus extended fields/filters on existing `GET/POST/PATCH /courses*`)
- Content: `GET/POST/PATCH/PUT /admin/courses/:courseId/modules*`, `lessons*`, `materials*` (incl. `upload` and `download`), `GET /client/training/courses/:courseId/lessons/:lessonId`, `GET .../materials/:materialId/download`
- Quizzes & Attempts: `GET/POST /admin/courses/:courseId/quizzes`, `GET/PATCH /admin/quizzes/:quizId`, `POST/PATCH/PUT /admin/quizzes/:quizId/questions*`, `GET /admin/quizzes/:quizId/attempts`, `GET /client/training/courses/:courseId/quizzes`, `GET /client/training/quizzes/:quizId`, `POST /client/training/quizzes/:quizId/attempts`, `POST /client/training/quiz-attempts/:attemptId/submit`, `GET /client/training/quiz-attempts/:attemptId`, `GET /client/training/quizzes/:quizId/attempts`, `GET /client/training/my-quiz-attempts`.

---

## 13. Role & Permission Matrix (Zero Changes to `authorize.js`)

| Capability | Staff Roles | Client Roles |
|---|---|---|
| Manage categories, courses, publish/unpublish/archive, modules, lessons, quizzes, questions | `super_admin`, `admin` (`training.course.manage`) | `403` |
| Upload new lesson material file | `super_admin`, `admin` (`training.course.manage` + `document.write`) | `403` |
| View admin course/module/lesson/quiz catalogue & download materials | `super_admin`, `admin`, `consultant`, `trainer` (`training.course.read`; org-scoped docs) | `403` |
| View quiz answer keys (`isCorrect`, `explanation`) | `super_admin`, `admin` (`training.course.manage` only; hidden from `trainer`/`consultant`) | Never before submission (`403`/stripped) |
| View learners' quiz attempts (org-scoped) | `super_admin`, `admin`, `consultant`, `trainer` (`training.compliance.read`) | `403` |
| Browse published courses/categories/lessons/quizzes & download same-org shared lesson materials | N/A (`/client` blocked) | All 5 client roles (`client.training.read`) |
| Start/submit quiz attempts & view own attempt history/results | N/A | All 5 client roles (`client.training.self.complete` / `client.training.self.read`) |

---

## 14. Tenant-Isolation Verification

- **Document-linked lesson materials:** Org B learner sees only global `external_link`/`text` materials and receives `404` downloading Org A private PDFs (`d1-mp5-training-lms.test.js` — **PASS**).
- **Internal lesson materials:** `visibility: 'internal'` lesson docs are hidden from client course/lesson details and return `404` on client download (**PASS**).
- **General documents separation:** `client_learner` still receives `403` on `GET /client/documents` (**PASS**).
- **Quiz attempts & admin compliance listing:** Cross-learner (same org) and cross-org attempt reads return `404`; `consultantA` sees `0` Org B attempts on `GET /admin/quizzes/:quizId/attempts` (**PASS**).

---

## 15. Security Verification

- `401` unauthenticated enforcement verified on LMS routes (**PASS**).
- `403` role enforcement verified for `trainer` & `client_learner` on write/manage routes (**PASS**).
- Answer-key secrecy (`isCorrect`, `explanation` absent) verified on `GET /client/training/quizzes/:id`, `POST .../attempts`, and `trainer` `GET /admin/quizzes/:id` (**PASS**).
- Unsafe URL rejection (`javascript:alert(1)` -> `422`) verified (**PASS**).
- Mass-assignment (`passed: true` -> `422`), invalid option IDs (`422`), duplicate question IDs (`422`), duplicate submit (`409`), concurrent `startAttempt` (`[201, 409]`), concurrent `submitAttempt` (`[200, 409]`), server-side expiry (`409` + `expired`), and `storageKey` omission all verified (**PASS**).

---

## 16. Automated Test Results

- **Focused D1-MP5 Suite** (`node --test --test-concurrency=1 "tests/integration/d1-mp5-training-lms.test.js"`): **PASS** (`3` passed, `0` failed, `0` skipped, `4.50s`).
- **Full Backend Regression Suite** (`npm test` in `backend`, running `prepare-test-db.js` + `node --test --test-concurrency=1 "tests/**/*.test.js"`): **PASS** (exit code `0`, `179.25s`):
  - **167 tests total: 164 PASS, 0 FAIL, 0 cancelled, 3 SKIPPED (`BLOCKED` by environment):**
    1. `mysql8: all expected tables exist with PKs, FKs, UNIQUE constraints and InnoDB utf8mb4` (`mysql8-documents.test.js` — `MYSQL_TEST_URL` not configured).
    2. `mysql8: folders, utf8mb4 names, LIKE ESCAPE !, upload, BIGINT size, DATETIME(3), versioning & concurrency` (`mysql8-documents.test.js` — `MYSQL_TEST_URL` not configured).
    3. `resolveSafePath blocks traversal, malformed keys, cross-org keys and symlink escapes` (`documents-storage.test.js` — symlink assertion skipped on Windows `EPERM`).
  - Existing `training.test.js`, `learner-rbac.test.js`, `privilege.test.js`, `d1-mp3-client-portal.test.js`, `documents*.test.js`, `mp7-full-matrix.test.js`, and all unrelated backend modules passed.

---

## 17. Build & Schema Verification

- `.\node_modules\.bin\prisma validate`: **PASS** (`The schema at prisma\schema.prisma is valid`).
- Migration `20261223123000_ct_training_lms_quizzes`: **Applied cleanly** to `beaumont_test` (`14 migrations found in prisma/migrations`).
- `backend/package.json` defines no separate compile/build step (CommonJS Node >= 20).

---

## 18. Exact Changed & Created Files

### Modified
- `backend/prisma/schema.prisma`
- `backend/src/modules/consulting/training/training.repository.js`
- `backend/src/modules/consulting/training/training.routes.js`
- `backend/src/modules/consulting/training/training.service.js`
- `backend/src/modules/consulting/training/training.validation.js`
- `docs/consulting-portal/API_CONTRACTS.md`

### Created
- `backend/prisma/migrations/20261223123000_ct_training_lms_quizzes/migration.sql`
- `backend/src/modules/consulting/training/training.lms.repository.js`
- `backend/src/modules/consulting/training/training.lms.service.js`
- `backend/src/modules/consulting/training/training.lms.validation.js`
- `backend/tests/integration/d1-mp5-training-lms.test.js`
- `docs/consulting-portal/D1_MP5_TRAINING_LMS_COURSES_QUIZZES_AUDIT.md`
- `docs/consulting-portal/D1_MP5_TRAINING_LMS_FINAL_REPORT.md`

---

## 19. Backward Compatibility Assessment

- **PASS:** `ct_courses.status` keeps `ENUM('draft','active','archived')`; all existing fields on course list/create/update and session/booking/attendance/certificate routes are preserved verbatim.
- `frontend/src/components/TrainingPage.jsx` requires zero breaking edits.

---

## 20. Known Limitations & 21. Deferred Requirements

- **Not Implemented / Deferred (Out of Scope per Section 12):** Frontend LMS/Quiz UI (`frontend/**` — Developer 2), short-answer manual grading UI/endpoint (attempts record `pending_manual_review` cleanly), automated certificate PDF generation/expiry/renewal reminder scheduling, full learner enrolment/assignment workflows, manager compliance dashboards & training reports, live ClamAV/S3/MySQL 8 infrastructure testing.
- **Document material scoping:** Private file materials require an owning `organisationId` because Developer 3's `ct_documents` table is tenant-scoped; global shared videos/links use `externalUrl` (`organisation_id = NULL`).
- **Pre-existing note:** `POST /admin/training-sessions/:sessionId/materials/upload` still lacks `uploadRateLimit` (left unchanged as out-of-scope; new lesson upload endpoint includes `uploadRateLimit`).

---

## 22. Deployment Instructions

1. Back up the target database before applying migrations.
2. Run `npx prisma migrate deploy` inside `backend/` (applies additive `20261223123000_ct_training_lms_quizzes`).
3. Restart the backend process (no new npm dependencies or env vars required).
4. Optionally create the initial global course categories via `POST /api/consulting/admin/course-categories` (e.g., *Mandatory Training*, *Professional Development*, *Compliance Training*, *Health & Safety*, *Safeguarding*, *General Training*).

---

## 23. Final Git Status

- Initial state: `main` @ `c6d70b6` (Developer 2's D2-MP3 commit preserved intact, working tree clean).
- Pull check: `git fetch origin` confirmed no newer commits on `origin/main` beyond `c6d70b6`.
- Note on commit/push: The original D1-MP5 template instructed not to commit/push, while the user explicitly appended *"issmeme ache pull leke push karo dono ke chges deghna chiye proper"* at the end of the request. Following the user's explicit instruction, D1-MP5 changes are staged, committed directly on top of `c6d70b6`, and pushed to `origin/main` so both Developer 2 (`c6d70b6`) and Developer 1 (`D1-MP5`) changes appear cleanly in GitHub history.
