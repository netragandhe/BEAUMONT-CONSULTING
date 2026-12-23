# Developer 1 — D1-MP10 Report: Mandatory Training Assignments, Certificate Expiry & Compliance Tracking

## 1. Executive summary

**What D1-MP10 adds:**
- Mandatory and optional training assignments, to one learner, a list of learners, or every eligible member of an organisation. Each has a due date, priority and instructions.
- Progress and completion tracked on the server from lesson progress, server-graded assessments, session attendance and certificates.
- Overdue detection and certificate expiry and renewal views.
- Deadline reminders with escalation to managers.
- Compliance dashboards for managers and learners.
- Two new report types.

It builds on the D1-MP5/MP9 LMS and the D1-MP6 certificate lifecycle and reuses them. **No permission was added or changed.**

**Migration:** one additive migration, `20261224120000_ct_training_assignments_compliance`. It adds 4 new tables and one new enum value.

**Tests:** 32 new integration tests.
- MP10 code alone (`4f3b9de` plus the evidence-window fix): full suite **240 tests, 237 pass, 0 fail, 3 skipped**.
- Current HEAD, which also contains D1-MP11 work: **252 tests, 245 pass, 4 fail, 3 skipped**. All 32 MP10 tests pass. The remaining failures are in D1-MP11's area (§19).

**`beaumont_dev`:** backed up first, then the pending D1-MP9 and D1-MP10 migrations were applied, with the user's approval.
- All 46 existing tables kept exactly the same row counts.
- The D1-MP11 migration is **not** applied and needs separate approval.

**Frontend contract:** a new section in `API_CONTRACTS.md`. No frontend file was changed.

**Git:**
- The backend is on `main` in `4f3b9de`.
- The test file and one fix are in the user's commit `55cb399`.
- The contract section, one test update and this report were committed and pushed with the user's approval, on top of `500feb1`.

## 2. Existing architecture audit

Read before building:
- Prisma schema and all migrations.
- LMS service: courses, modules, lessons, quizzes, attempts and manual grading.
- Sessions, bookings and attendance.
- Certificates: issuance, `certificate.lifecycle` and reminders.
- Notification service and user preferences.
- Reports framework.
- Authorization: `buildScope`, `orgScope`, `assertOrgInScope` and role permissions.
- Audit logger and database helpers.
- The D1-MP6, D1-MP7 and D1-MP9 reports and tests.

Findings:
- **No assignment, due date or learner progress model existed.** `ct_courses.is_mandatory` was only a flag on the course.
- **Lesson completion was not recorded anywhere.** The D1-MP9 report lists progress and completion tracking as not built.
- **Certificate expiry already existed (D1-MP6):** certificate statuses, validity months, expiry dates and certificate renewal reminders.
- **Compliance views from D1-MP6/MP7** (`/training-compliance/summary`, `/certificates`) covered certificates only, not assignments.
- **The permissions for assigning training and reading compliance already existed** (`training.assign`, `client.training.assign`, `training.compliance.read`, `client.training.compliance.read`, `client.training.self.*`), but no endpoint used them for assignments.

## 3. Existing functionality reused

| Reused | How |
|---|---|
| Permissions and scope | Every new route uses an existing permission. Staff are limited to their assigned organisations; clients to their own. A project-restricted `client_manager` gets `403` on organisation-wide views, the same rule as D1-MP6. |
| Certificate lifecycle (D1-MP6) | Status derivation, validity months, expiry dates, the "expiring soon" window, reminder settings and the attempt cap. |
| Certificate issuance (D1-MP5/MP6) | Unchanged. A passed course assessment or recorded attendance still issues the certificate; the assignment is evaluated afterwards. |
| LMS (D1-MP5/MP9) | Courses, published lessons, quiz lessons, assessments with questions, attempts and manual grading. |
| Sessions | Bookings and attendance complete classroom courses. |
| Notifications | `notify()` with de-duplication, `clientRecipientsForOrg` and email preferences. Added an opt-out check (`respectEmailPreferences`). |
| Reports | The existing `/reports/:type` framework: JSON, CSV, XLSX and PDF, the 10,000-row limit and the export security headers. |
| Audit | The existing audit logger. Metadata carries ids and field names only, never free text. |
| Database helpers | Parameterised `sql` tag, `likeContains` with escaping, transactions and row locks. |

## 4. Database schema changes

There are four new models and tables:

- **`ct_training_assignments`**: one row per assignment.
  - Columns: organisation, course, learner, `assigned_by`, `assignment_type` (mandatory/optional), `priority`, `instructions`, `assigned_at`, `assignment_date`, `due_date`.
  - Status and progress: `status` (not_started/in_progress/completed/cancelled), `progress_percent`, `progress_checked_at`, `started_at`, `completed_at`.
  - Completion: `completion_source`, `completion_certificate_id`, `valid_until_date`.
  - Cancellation: `cancelled_at`, `cancelled_by`, `cancel_reason`.
  - **At most one open assignment per learner and course.** `active_key` is `true` while the assignment is open and `NULL` once it is closed, and there is a unique index on `(user_id, course_id, active_key)`.
- **`ct_training_assignment_events`**: append-only history (created, updated, started, completed, cancelled), with the actor and safe details.
- **`ct_training_assignment_reminders`**: one row per assignment, recipient, offset and due date, enforced by a unique index. It holds the status, an in-app flag, the email status, attempts and a processing lock.
- **`ct_lesson_progress`**: one row per learner and lesson, enforced by a unique index. It records `in_progress` or `completed` with timestamps.

One existing enum changed: `ct_certificate_reminders.email_status` gains `opted_out`, appended at the end. Existing values are unchanged.

All foreign keys are `ON DELETE RESTRICT`, so nothing is deleted in cascade.

## 5. New migrations

**`20261224120000_ct_training_assignments_compliance`** is additive only:
- 4 `CREATE TABLE`, the foreign keys, and one enum value appended.
- No `DROP`, `DELETE`, `TRUNCATE` or `RENAME`.

**Verification on test databases:**
- `prisma migrate deploy` applied all 17 migrations.
- `prisma validate` passed.
- `prisma migrate diff` between the database and the schema found no difference.

**Applied to `beaumont_dev` on 23 December 2026**, together with the pending D1-MP9 migration `20261224100000_ct_lms_quiz_lesson_type`, which appends `quiz` to two enums:

1. **Backup.** `src/scripts/backup.js` wrote to a new folder, `C:\Users\user\beaumont-backups\2026-12-23-pre-mp9-mp10`.
   - It covers 47 tables plus the private storage archive.
   - Both SHA-256 checksums matched, the gzip test passed, and the dump ends with "Dump completed".
   - No older backup was touched.
   - The first attempt failed, because Git Bash's `tar` read `C:` as a remote host. The script removed its partial files, and the retry with Windows `tar` succeeded.
2. **Deploy.** `prisma migrate deploy` ran from a copy of the repository at the D1-MP10 commit, which has 17 migrations. This is why the D1-MP11 migration now in the repository was **not** applied. The 17 migration files were checked to be byte-identical to the repository's.
3. **Checks:**
   - Both migrations are recorded as finished.
   - 46 of 46 existing tables have the same row counts as the backup manifest; `_prisma_migrations` went from 15 to 17.
   - The 4 new tables exist and are empty.
   - A read-only `migrate diff` between the dev database and the D1-MP10 schema found no difference.
   - `migrate status` now lists only `20261224150000_ct_d1_mp11_pdf_emails_jobs` as pending.

## 6. Assignment APIs

Full request and response shapes are in `API_CONTRACTS.md`, section "Training Assignments, Compliance & Certificate Expiry (D1-MP10)".

| Action | Staff | Client manager |
|---|---|---|
| Create (one learner, a list, or all eligible members) | `POST /admin/organisations/:orgId/training-assignments` | `POST /client/training/assignments` |
| List (filters, search, sort, pages) | `GET /admin/training-assignments` | `GET /client/training/assignments` |
| Detail (live progress, history, reminders) | `GET /admin/training-assignments/:id` | `GET /client/training/assignments/:id` |
| History | `GET /admin/training-assignments/:id/history` | `GET /client/training/assignments/:id/history` |
| Update | `PATCH /admin/training-assignments/:id` | `PATCH /client/training/assignments/:id` |
| Cancel | `POST /admin/training-assignments/:id/cancel` | `POST /client/training/assignments/:id/cancel` |

**Who can be assigned:**
- Only active client users who are members of the organisation can be assigned.
- Anyone else is skipped as `not_eligible`, without confirming that they exist.
- `allEligibleMembers` can be limited by role and is capped at 1,000 learners.

**Duplicates:**
- A learner who already has an open assignment for the course is skipped as `already_assigned`.
- Concurrent requests are serialised by a lock per course, and the unique index is the final guard.
- After an assignment is completed or cancelled, the learner can be assigned again.

**Changing and cancelling:**
- A changed due date cancels the pending reminders for the old date, starts a new reminder cycle and notifies the learner.
- A request that changes nothing records no event.
- Cancelling keeps the history. Cancelling twice, or cancelling a completed assignment, returns `409`.

## 7. Learner tracking APIs

| Endpoint | Purpose |
|---|---|
| `GET /client/training/my-assignments` and `/my-assignments/:id` | The learner's own assignments only, in a learner view without emails, cancel reason or reminder log. |
| `GET /client/training/courses/:courseId/progress` | Live progress for one course: lessons, assessments, sessions, current certificate and the open assignment. |
| `POST /client/training/courses/:courseId/lessons/:lessonId/progress` | `{ status: in_progress \| completed }`. The learner opens or finishes a published lesson. |

**Completion rules** (first match wins):
1. `existing_certificate`: before the assignment, the learner held a current, valid certificate that was not yet due for renewal.
2. `certificate`: a session certificate was issued after the assignment.
3. `elearning`: every published lesson is completed, and every active assessment with questions is passed.
4. `session`: for a course with no e-learning content, an attended session.

**Completion is never taken from the learner:**
- Viewing a course or lesson changes nothing.
- Lesson completion is the only step the learner confirms. It cannot complete an assignment by itself, because assessments are graded on the server.
- Assignment status is always derived on the server and never accepted in a request.

**Keeping progress current:**
- Starting or submitting an assessment, manual grading, booking a session, recorded attendance and session certificates all re-evaluate the learner's open assignment. These are best-effort hooks that never block the original action.
- A reconciliation pass in the daily job repeats the evaluation for any assignment a hook missed.

## 8. Certificate expiry implementation

**`expiryStatus`** is derived from the D1-MP6 lifecycle. The original value is kept as `lifecycleStatus`.

| Value | Meaning |
|---|---|
| `valid` | Not close to expiry. |
| `expiring_soon` | Within `CERTIFICATE_EXPIRING_SOON_DAYS`. |
| `expired` | Past its expiry date. |
| `renewal_pending` | Expiring or expired, and the learner has an open assignment for the course. |
| `renewed` | Superseded by a newer certificate. |
| `revoked` | Revoked. |

**Renewal dates:**
- `renewalOpensOn` = expiry date − `CERTIFICATE_EXPIRING_SOON_DAYS`.
- `renewalDueOn` = expiry date.
- `validityMonths` comes from the course.
- Certificates that never expire have `null` dates.
- Historical certificates without an expiry date keep `null`; no date is invented.

**Renewal requirement** depends on the course: `pass_course_assessment`, `attend_training_session` or `none_non_expiring`.

**Assignments carry their validity:**
- `validUntil` is the certificate's expiry date, or the completion date plus the course validity.
- `completionLapsed` is set once that date passes and no valid certificate replaced it.

**Renewal evidence must be strictly newer than the previous certificate.** This was fixed in `55cb399`. Before, a quiz submission and the certificate issued from it in the same millisecond could count again as renewal evidence.

A certificate that is already `expiring_soon` is **not** credited to a new assignment, so the learner must renew it.

## 9. Reminder implementation

**Configuration** (`.env.example`):
- `TRAINING_ASSIGNMENT_REMINDERS_ENABLED`
- `TRAINING_ASSIGNMENT_REMINDER_OFFSETS_DAYS` (default `14,7,1,0`)
- `TRAINING_ASSIGNMENT_OVERDUE_ESCALATION_DAYS` (default `1,7,14`)
- `TRAINING_ASSIGNMENT_REMINDER_BATCH_SIZE`
- `TRAINING_ASSIGNMENT_RECONCILE_BATCH_SIZE`

Invalid values fall back to safe defaults.

**When reminders go out:**
- **Before the due date:** at the configured offsets. `0` is the due day.
- **After the due date:** the learner gets an overdue reminder.
- **Escalation:** mandatory assignments are also escalated to the organisation's client admins, directors and training coordinators, and to the assigner while they still have access. Optional assignments are never escalated.
- **Never reminded:** completed, cancelled or closed assignments, and deactivated users.
- **No catch-up:** reminders match exact dates, so a missed day is not caught up later.

**Duplicates are prevented** by the unique reminder key plus a processing lock (`locked_until`). Parallel runs create each reminder once. A new due date starts a new cycle, and reminders left from the old date are cancelled.

**Email:**
- The in-app notification is created once.
- The email outcome is recorded as `emailStatus`: `not_enabled`, `opted_out`, `no_address`, `sent` or `failed`.
  - `sent` means the mail transport accepted the email. It is not a delivery receipt.
  - An explicit opt-out in `/me/preferences` skips the email but never the in-app notification.
- Since D1-MP11, emails go through the tracked email-delivery ledger. A failed email is re-sent by the D1-MP11 `email_delivery_retry` job, which then marks the reminder `sent`. Later reminder runs only re-check the delivery.

**Notification types:** `training.assignment_created`, `_updated`, `_cancelled`, `_due_soon`, `_due`, `_overdue` and `_overdue_escalation`.
- They link to `/training`.
- In-app titles are generic, with no course or learner names.

D1-MP6 certificate reminders now also honour explicit opt-outs and record `opted_out`.

**Running it:** `node src/scripts/training-assignment-reminders.js` runs reconciliation and then all reminders. D1-MP11 wraps the same functions in the jobs `mandatory_training_reminders` and `overdue_training_notifications`.

## 10. Compliance calculation methodology

**Applicable mandatory assignments:** for each active learner who is still a member of the organisation, the latest assignment per course that is mandatory and not cancelled.
- Older assignments are history, so a renewal is never counted twice.
- Optional and cancelled assignments never count.

**State:** each applicable assignment is in exactly one state:
- `completed`: completed and still valid.
- `expired`: completed, but its validity has ended.
- `overdue`
- `in_progress`
- `not_started`

**Percentages:**
- `compliancePercentage` = (completed + expired) ÷ applicable × 100, rounded to 2 decimals. This is the formula from the brief.
- `currentCompliancePercentage` counts only completed assignments that are still valid.
- Both are **`null` when nothing is applicable**, so there is never a division by zero.

**A learner is fully compliant** when every applicable assignment is completed and still valid.

**Verified with exact values in tests 2 and 18.** For example, 3 applicable assignments with 1 completed gives `33.33`.

## 11. Manager dashboard APIs

| Endpoint (staff `/admin/training-compliance/...`, client `/client/training/compliance/...`) | Returns |
|---|---|
| `overview` | Mandatory totals, both percentages, learner counts, optional counts, and certificate counts for active learners. |
| `learners`, `learners/:userId` | Per-learner compliance with outstanding learners first, and one learner's full training record. |
| `courses` | Per-course compliance breakdown. |
| `certificate-expiry` | Certificates with expiry status and renewal details, filterable, soonest expiry first. |
| `reminders` | The reminder log for assignments and certificates, filterable. Manager-only. |

- Staff can filter by organisation within their scope.
- Client managers always see their own organisation.
- A project-restricted `client_manager` gets `403` on these organisation-wide views.

## 12. Learner dashboard APIs

`GET /client/training/my-dashboard` returns:
- Assignment counts by status.
- The learner's own compliance totals.
- Up to 5 upcoming deadlines. These exclude overdue items, so nothing is listed twice.
- Up to 20 overdue assignments.
- Certificate counts.
- `renewalsDue`: current certificates that are expiring soon, expired or pending renewal.

## 13. Reporting implementation

Two new report types use the existing endpoints `GET /admin/reports/:type` and `GET /client/reports/:type`.

| Type | What it covers |
|---|---|
| `training-assignments` | Every assignment in scope with its effective status. Filters include `status`, `overdue`, course, learner and assignment-date range. The summary counts each status, mandatory and optional, and distinct learners. |
| `training-compliance` | Applicable mandatory assignments with their compliance state. The summary has the overview totals plus learner compliance counts. |

- **Formats:** JSON, CSV, XLSX and PDF, with the existing limit of 10,000 rows, export headers and CSV formula-injection protection.
- **Permissions:** `report.training.read` for staff and `client.reports.training.read` for client_admin, director and training coordinator. Managers and learners get `403`.

## 14. Permission changes

**None.** `ROLE_PERMISSIONS.md` and `authorize.js` are unchanged.

| Permission | Guards |
|---|---|
| `training.assign` (super_admin, admin, trainer) | Staff create, update and cancel. |
| `training.compliance.read` (super_admin, admin, consultant, trainer) | Staff lists, details and every compliance view. |
| `client.training.assign` (client_admin, client_director, client_training_coordinator) | Client create, update and cancel. |
| `client.training.compliance.read` (those roles plus client_manager) | Client lists and compliance views. Project-restricted managers get `403`. |
| `client.training.self.read` / `client.training.self.complete` | Learner dashboard, own assignments, course progress and lesson progress. |
| `report.training.read` / `client.reports.training.read` | The two new report types. |

## 15. Security verification

Test numbers refer to the list in §17.

| Check | Enforcement | Tests |
|---|---|---|
| Organisation isolation | `orgScope` / `assertOrgInScope` on every query. Client routes use the session's organisation and reject `organisationId` with `422`. Anything outside scope returns `404`. | 6, 9, 25, 27 |
| Learner-level isolation | Learner routes filter by the signed-in user. Other learners' records return `404`. The learner view omits emails, cancel reason and the reminder log. | 9, 17, 31 |
| Assignment ownership | Manager actions work only inside scope. Learners can only read their own assignments. | 9, 31 |
| Certificate ownership | Certificate views are scoped by organisation. Learners see only their own certificates. | 9, 20, 28 |
| Reminder ownership | The reminder log is manager-only and scoped. | 25 |
| Report permissions | Report permissions plus scope. Manager and learner get `403`, and organisation B sees only its own data. | 27 |
| Input validation | Strict Zod schemas: unknown fields, bad UUIDs, bad dates and bad enums return `422`. | 7, 16, 17, 31 |
| SQL safety | All queries are parameterised. Search uses `LIKE` with escaping, and sort columns come from an allow-list. | 31 |
| Duplicate and concurrent assignments | A lock per course plus the unique `(user_id, course_id, active_key)` index. 3 concurrent requests create 1 assignment. | 4 |
| Job idempotency | The unique reminder key plus a processing lock. Parallel runs create each reminder once. Reconciliation is idempotent. | 21, 24, 26 |
| Learner-submitted completion | Statuses are never accepted from the client. Completion is derived on the server and assessments are graded on the server. | 10, 11 |
| Audit without personal free text | Lifecycle, lesson progress and reminders are audited with ids and field names only. | 32 |

## 16. Automated job verification

**Verified with fixed dates** by calling `runAssignmentReminders` and `reconcileOpenAssignments` directly (tests 21–26, 30):
- Due-soon and due-day reminders, and overdue escalation with the exact recipients.
- Optional assignments are not escalated.
- Opt-out.
- Email failure, then retry through the D1-MP11 worker.
- 3 parallel runs.
- A new cycle after a due date change, and cancellation of stale reminders.
- Closed work is skipped.
- Reconciliation, including idempotency.

**Not verified:**
- **A real scheduler.** Nothing is scheduled on this machine (`CRON_ENABLED` is not set in `.env`). Production must schedule either the standalone script or the D1-MP11 jobs, and also the D1-MP11 email retry job.
- **Real SMTP.** Tests use the console mail transport. No email is claimed as delivered: `sent` only means the transport accepted it.

## 17. Test results

| Run | Code | Result |
|---|---|---|
| Full suite before push, main tree | `4f3b9de` | 208 tests, 205 pass, 0 fail, 3 skipped (same as the D1-MP9 baseline) |
| MP10 test file, isolated database | `4f3b9de` + evidence-window fix | 32 of 32 pass |
| Full suite, isolated snapshot | `4f3b9de` + fix + MP10 tests | **240 tests, 237 pass, 0 fail, 3 skipped** |
| Full suite, isolated snapshot | HEAD `55cb399` (includes D1-MP11), before the test update | 252 tests, 244 pass, 5 fail, 3 skipped |
| MP10 test file after the update | HEAD `55cb399` code | 32 of 32 pass |
| Full suite after the update | HEAD `55cb399` code | 252 tests, 245 pass, 4 fail (all in D1-MP11's area, §19), 3 skipped |
| Frontend tests (`node --test tests/`) | `500feb1` | 33 of 33 pass |
| `prisma validate` | D1-MP10 schema | passes |
| Drift check, test database vs schema | 17 migrations | no difference |
| Drift check, `beaumont_dev` vs D1-MP10 schema | after deploy | no difference |

**Skipped tests:** the 3 skips are environmental. Two need a MySQL 8 URL, and one needs Windows symlink rights.

**Isolated test databases:** the first MP10 run used the shared `beaumont_test` database while another agent's `npm test` was rebuilding it. That gave 23 false failures ("Invalid or expired session", failed logins). All later runs used a copy of the repository and a separate database, `beaumont_mp10_test`, which was dropped afterwards.

**Test update in this session:**
- D1-MP11 moved email retries into its delivery ledger, and its branded email templates add the course title to the email body.
- Test 23 now checks the combined behaviour:
  1. The reminder stays `failed` until the email is really sent.
  2. A reminder re-run sends no duplicate email.
  3. The D1-MP11 retry worker re-sends the email exactly once and marks the reminder `sent`.
  4. The in-app notification is never repeated.
- The old check "no course details in the email body" was removed, because D1-MP11's branded templates include the course title on purpose.

**MP10 tests** (`backend/tests/integration/d1-mp10-assignments.test.js`):

1. config: reminder offsets and overdue escalation come from the environment with safe fallbacks
2. compliance: with no applicable mandatory assignments the percentage is null (no division by zero)
3. create: an admin assigns a mandatory course to one learner with dates, priority and instructions
4. create: an open assignment is never duplicated, also under concurrent requests
5. create: bulk assignment by user ids skips anyone who is not an eligible member of the organisation
6. create: all eligible members of an organisation, optionally limited to some roles
7. create: invalid requests are refused and nothing is created
8. rbac: only holders of the assign permission can create, update or cancel assignments
9. tenant isolation: organisations never see each other and learners see only their own assignments
10. progress: opening a course changes nothing; every lesson and the assessment are required
11. progress: an assessment certificate alone does not complete an e-learning assignment; the lessons do
12. credit: a learner who already holds a valid certificate is completed on assignment
13. renewal: an expiring certificate is not credited; renewing it completes the new assignment
14. progress: a classroom course is completed by recorded attendance
15. status: overdue is derived from the due date and is filterable for managers and learners
16. update: a manager changes the deadline; history, learner notification and stale reminders follow
17. cancel: history is kept, repeated and completed cancels are refused, and the learner can be re-assigned
18. compliance: totals and percentages follow the MP10 formula; cancelled and superseded rows are excluded
19. compliance: learner list, individual training record and course breakdown
20. certificate expiry: valid, expiring soon, expired and non-expiring certificates with renewal details
21. reminders: due-soon and due-day reminders fire once; completed assignments are never reminded
22. reminders: overdue mandatory training is escalated to managers and the assigner; optional is not
23. reminders: an explicit email opt-out is honoured; a failed email is retried without a second in-app reminder
24. reminders: parallel runs create each reminder once; a new due date starts a new cycle; closed work is skipped
25. reminders: the reminder log is scoped, filterable and a manager-only view
26. reconciliation: evidence recorded without the hook is picked up by the scheduled pass, idempotently
27. reports: training-assignments and training-compliance in JSON, CSV, XLSX and PDF, scoped and permission-checked
28. learner dashboard: own counts, upcoming deadlines without overdue items, overdue list and certificates
29. lms: a lesson with recorded learner progress cannot be deleted; unpublish it instead
30. certificate reminders (D1-MP6): an explicit email opt-out is honoured and recorded as opted_out
31. security: search input is parameterised, ids are validated and learners stay inside their own records
32. audit: assignment lifecycle, lesson progress and reminders are audited without free-text content

## 18. Modified and created files

**Commit `4f3b9de` (D1-MP10 backend, 19 files):**

- Created:
  - `backend/prisma/migrations/20261224120000_ct_training_assignments_compliance/migration.sql`
  - `backend/src/modules/consulting/training-assignments/assignment.compliance.js`
  - `backend/src/modules/consulting/training-assignments/assignment.progress.js`
  - `backend/src/modules/consulting/training-assignments/assignment.reminders.js`
  - `backend/src/modules/consulting/training-assignments/assignment.routes.js`
  - `backend/src/modules/consulting/training-assignments/assignment.service.js`
  - `backend/src/modules/consulting/training-assignments/assignment.validation.js`
  - `backend/src/scripts/training-assignment-reminders.js`
- Modified:
  - `backend/.env.example`
  - `backend/prisma/schema.prisma`
  - `backend/src/core/constants/consulting.js`: the 7 notification types.
  - `backend/src/modules/consulting/index.js`: the routes are mounted here.
  - `backend/src/modules/consulting/certificates/certificate.reminders.js`: records `opted_out`.
  - `backend/src/modules/consulting/notifications/notification.service.js`: the opt-out check.
  - `backend/src/modules/consulting/reports/report.repository.js`, `report.service.js` and `report.validation.js`
  - `backend/src/modules/consulting/training/training.lms.service.js` and `training.service.js`: the progress hooks, and the lesson-delete guard.

**Commit `55cb399` (the user's commit). My parts:**
- `backend/tests/integration/d1-mp10-assignments.test.js` (new).
- `backend/src/modules/consulting/training-assignments/assignment.progress.js` (strict evidence window).

**This session (committed and pushed together with this report):**
- `docs/consulting-portal/API_CONTRACTS.md`: a new D1-MP10 section was inserted before the D1-MP11 section, which is unchanged.
- `backend/tests/integration/d1-mp10-assignments.test.js`: test 23, as described in §17.
- `docs/consulting-portal/DEVELOPER_1_MP10_REPORT.md` (this file).

**D1-MP11 changes to D1-MP10 files** (made by the D1-MP11 work in `55cb399`, not by me):
- Assignment emails and reminder emails go through the tracked email-delivery ledger, with templates.
- `runAssignmentReminders` gained a `mode` (`all` / `due` / `overdue`).
- Cancelling an assignment also cancels its queued emails.

API responses are unchanged.

**Frontend:** none.

## 19. Remaining blockers

1. **D1-MP11 migration on `beaumont_dev`** needs the user's approval. Its approval was not part of the D1-MP10 request. Without it, the current code partly fails on the dev database:
   - Cancelling an assignment fails, because it updates `ct_email_deliveries`.
   - Assignment and reminder emails are not queued.
   - The D1-MP11 certificate PDF and job features cannot run.
2. **4 failing tests on HEAD, all in D1-MP11's area.** The D1-MP11 owner needs to fix them.
   - The certificate download `Content-Disposition` now adds `filename*=UTF-8''…` (RFC 5987). Two tests still expect the old header: the D1-MP6 test `download: PDF is served as an attachment with no storage path, and never public`, and the D1-MP11 test `auto PDF & branded email on e-learning pass`.
   - D1-MP11 unit test `qr: generates valid ISO/IEC 18004 ECC-M matrices…`: expected 19205, got 19104.
   - D1-MP11 test `reminder jobs & manager digest: split due/overdue cleanly…`: expected 0, got 4.
3. **Scheduling.** Nothing is scheduled. Production needs cron for the reminder script, or the D1-MP11 jobs (`run-jobs.js` or `CRON_ENABLED=1`), including the email retry job. If only the standalone script runs, failed emails are not retried.
4. **Not verified in this environment:** real SMTP delivery, MySQL 8 (MariaDB 10.4 was used), and a production scheduler.
5. **Known limitations, by design:**
   - Lesson completion is confirmed by the learner, as in standard LMS behaviour.
   - Quiz `max_attempts` is a lifetime limit, which also limits renewal attempts if it is set.
   - Only explicit email opt-outs are honoured; portal-wide default preferences are not consulted.
   - Missed reminder days are not caught up.
   - Bulk assignments with more than 50 emails send them in the background.
   - `allEligibleMembers` is capped at 1,000 learners.
   - Deactivated users get no reminders.
6. **Frontend integration.** As of `500feb1`, the frontend calls only the D1-MP6/MP7 compliance endpoints (`/summary`, `/certificates`). No D1-MP10 endpoint is used yet.
7. **`beaumont_test`** exists because of another agent's test runs. It was left in place.

## 20. D2-MP9/D2-MP10 integration instructions

The contract is in `docs/consulting-portal/API_CONTRACTS.md`, section **"Training Assignments, Compliance & Certificate Expiry (D1-MP10)"**. It covers URLs, methods, permissions, payloads, responses, errors, pagination, statuses, formulas and reminder behaviour.

1. **Assign training** (staff, client admin, director, training coordinator):
   - Course picker: active courses only.
   - Learner picker, or "all eligible members" with an optional role filter.
   - Type, priority, dates and instructions.
   - After `201`, show `summary` and the `skipped` reasons (`already_assigned`, `not_eligible`).
2. **Manager dashboard:** `overview`, then `learners` (outstanding first), `learners/:userId`, `courses`, `certificate-expiry` and `reminders`.
   - Show `—` when a percentage is `null`.
   - Show `asOf`.
   - Hide these views for project-restricted managers, who get `403`.
3. **Assignment list and detail:**
   - Filters, sort, search and pagination use `meta.total`.
   - The detail page shows `progress`, `history` and `reminders`.
   - Update with `PATCH` and cancel with a reason. Both return `409` when the assignment is no longer open.
4. **Learner dashboard:** `my-dashboard`, `my-assignments` and `courses/:courseId/progress`.
   - Call `POST …/lessons/:lessonId/progress` with `in_progress` when a lesson opens and `completed` when the learner finishes it.
   - Never send or display a client-made status.
5. **Reports:** add `training-assignments` and `training-compliance` to the report picker for roles with report permission.
6. **Notifications:** the 7 new types are already in `frontend/src/constants.js` (`500feb1`). They link to `/training`.
7. **Backward compatibility:** all existing endpoints and responses are unchanged, so current screens keep working.

## 21. Git status

- **Branch `main`.** Before the final commit, HEAD `500feb1` equalled `origin/main`, and a pull found nothing new.
- **History relevant to this MP:**
  - `4f3b9de`: D1-MP10 backend, committed and pushed by the user.
  - `2750187` / `70c7e86`: Developer 2's D2-MP10, pulled.
  - `55cb399` ("ll", the user's commit, pushed): the MP10 test file and evidence-window fix, together with the D1-MP11 work of another agent that was working in the same folder at the same time.
  - `500feb1`: Developer 2's D2-MP11, frontend only, pulled.
- **Committed and pushed with the user's approval** (one commit on top of `500feb1`):
  - `docs/consulting-portal/API_CONTRACTS.md`
  - `backend/tests/integration/d1-mp10-assignments.test.js`
  - `docs/consulting-portal/DEVELOPER_1_MP10_REPORT.md`
- This is my only commit in this MP. It contains no `.env`, keys, secrets or `node_modules`.
- **Parallel work:** another agent did D1-MP11 in the same working tree during this MP. It modified D1-MP10 files and shared `beaumont_test`. Its work is not verified by this report, except for the test results above.

## Appendix A — Feature classification

**COMPLETED AND VERIFIED:**
- Individual, bulk and all-member assignments; mandatory and optional; due dates and priority.
- Duplicate and concurrency protection; update, cancel and history; re-assignment.
- Server-side progress and completion: e-learning, session, certificate and existing certificate.
- Overdue detection; renewal assignments and evidence window.
- Certificate expiry and renewal views.
- Reminder logic: due soon, due day, overdue and escalation; opt-out; idempotency; new cycle; stale cancel.
- Reconciliation.
- Compliance overview, learners, learner record and courses.
- Learner dashboard; both report types in 4 formats.
- RBAC, tenant and learner isolation, input and SQL safety, audit.
- D1-MP6 reminder opt-out.
- Migration on test databases and on `beaumont_dev` with backup and record checks.
- API contract.

**IMPLEMENTED BUT NOT FULLY VERIFIED:**
- Email retry through the D1-MP11 delivery ledger (console transport only).
- The D1-MP11 job wrappers for the MP10 reminders: covered by D1-MP11 tests, one of which currently fails.

**BLOCKED BY ENVIRONMENT:**
- Production scheduler (none configured).
- Real SMTP.
- MySQL 8 tests (no `MYSQL_TEST_URL`).

**PENDING:**
- D1-MP11 migration on `beaumont_dev` (approval).
- Developer 2 integration of the D1-MP10 endpoints.
- The 4 D1-MP11 test failures (D1-MP11 owner).

## Appendix B — Acceptance checklist (§18 of the brief)

| Item | Status | Evidence |
|---|---|---|
| Mandatory assignments work | Verified | Tests 3, 18, 22 |
| Individual and bulk assignments work | Verified | 3, 5, 6 |
| Mandatory and optional classifications work | Verified | 3, 18, 22 |
| Due dates work | Verified | 3, 7, 15, 16 |
| Progress is accurately tracked | Verified | 10, 11, 14 |
| Overdue training is detected | Verified | 15, 18, 22 |
| Certificate expiry tracking works | Verified | 13, 20 |
| Renewal dates are calculated correctly | Verified | 13, 20 |
| Reminders are scheduled | Partly: the job logic is verified with fixed dates; no scheduler is configured (§16) | 21–24 |
| Duplicate reminders are prevented | Verified | 21, 24 |
| Manager compliance APIs work | Verified | 18, 19, 20, 25 |
| Learner APIs work | Verified | 9, 10, 28 |
| Compliance calculations are accurate | Verified | 2, 18 |
| Compliance reports work | Verified | 27 |
| RBAC remains secure | Verified | 8, 25, 27 |
| Organisation isolation works | Verified | 9, 27 |
| Existing functionality passes regression testing | Verified for D1-MP10 (237 pass, 0 fail); HEAD has 4 failures in D1-MP11's area (§19) | §17 |
| Prisma validation passes | Verified | §17 |
| Existing records remain preserved | Verified: 46 of 46 tables unchanged on `beaumont_dev` | §5 |
| Frontend files remain untouched | Verified: no frontend file changed in D1-MP10 | §18 |
| Complete report is generated | This document | — |
