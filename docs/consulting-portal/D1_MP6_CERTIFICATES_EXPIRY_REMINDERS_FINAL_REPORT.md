# D1-MP6 — Certificates, Expiry Management & Renewal Reminders: Final Report

**Scope:** backend only (Developer 1). No frontend, `authorize.js`, `package.json`, existing migration or `ROLE_PERMISSIONS.md` permission changes.
**Status:** Core lifecycle, expiry, renewal, revocation, verification, learner and compliance APIs, and the reminder job are implemented and tested. Several items are blocked on external infrastructure or on decisions listed in section V. Nothing has been committed or pushed.

---

## A. Executive Summary

- Certificates now have a full lifecycle: issued (session or e-learning), valid for a course-defined period or non-expiring, renewed (old row superseded, kept as history), revoked (final), and verifiable through a random code.
- Expiry is calculated from the course's `certificateValidityMonths` with calendar-month arithmetic (month-end clamp, leap years).
- A daily job (`src/scripts/certificate-reminders.js`) sends reminders at configurable offsets (default 30, 14, 7 days before, on the expiry day, and one overdue follow-up 14 days after). Duplicates are prevented by a unique database key, so repeated or parallel runs create each reminder once.
- Learners see only their own certificates and can download a PDF generated in memory. Managers see compliance data only within their authorised organisations.
- Full backend suite: **191 tests, 188 pass, 0 fail, 3 skipped** (2 need a MySQL 8 URL, 1 needs Windows symlink rights — these skipped before this work too). D1-MP6 file: **24/24 pass**.

## B. Initial Project Architecture (as analysed)

- Training lives in `backend/src/modules/consulting/training/` (D1-MP5 LMS: courses, categories, modules, lessons, lesson materials, quizzes, attempts, answers, session bookings, attendance, certificates).
- Certificates before this work: `ct_certificates` rows linked only to a booking (`BC-YYYY-NNNNN` numbers), issued by a trainer after attendance.
- Auth/RBAC: `authorize.js` (permissions per role, `req.scope` tenant scope), `authenticate`, `enforceStaffMfa`.
- Notifications: `notification.service.js` (`notify()`, `dispatchEmails()`, recipient resolvers), mail module (`core/mail`, SMTP in production, console in development).
- Audit: `core/middleware/auditLogger.js` (`audit(req, …, trx)`), metadata filtered for password/token/secret/hash keys.
- Scheduling: no scheduler inside the app. Daily jobs are standalone scripts run by cron (`notify-deadlines.js`, `backup.js`, `retention-report.js`). D1-MP6 follows the same pattern and adds no scheduler.
- PDF: `pdfkit` was already a dependency (used by report exports). No new dependency was added.

## C. Existing D1-MP5 Integration Analysis

- **Completion event.** D1-MP5 has no enrolment, lesson-progress or course-completion model. The only "passing" event is a quiz attempt with `passed = true` (`training.lms.service.js → submitAttempt`). D1-MP6 uses that event, restricted to **course-level** quizzes (`lessonId` null) of an **active** course. Lesson-level quizzes never issue certificates.
- **Session path.** `training.service.js → issueCertificate` (attendance required; one certificate per booking) is unchanged in its rules. It now also records learner, course, completion time and expiry.
- **Tenant isolation.** Certificates carry `organisation_id`. Learner and staff queries add the organisation and user (or scope) filters.
- **Regression.** All D1-MP5 tests (courses, modules, lessons, materials, quizzes, attempts, grading, concurrency) still pass unchanged.

## D. Existing Functionality Reused

| Need | Reused |
|---|---|
| Certificate numbering | Same `BC-YYYY-NNNNN` sequence (moved into `certificate.service.js`, still locked `FOR UPDATE`) |
| Learner/session/course data | Existing tables and joins |
| Notifications | `notificationService.notify()` with new type names; `dispatchEmails()` after commit |
| Emails | Existing `core/mail` (`sendNotificationEmail`) and `NOTIFICATION_EMAIL_TYPES` switch |
| Audit | Existing `audit()` with trx |
| Permissions | Existing permission names only (`training.compliance.read`, `training.course.manage`, `client.training.compliance.read`, `client.training.certificates.self.read`) |
| Compliance query shape | `db.paginate`, `orgScope`, `isDuplicateKeyError` |
| PDF | `pdfkit` (already a dependency) |

## E. Missing Functionality Identified

- Learner enrolment and assignment (who *must* take which course) — not in the project.
- Lesson/module progress tracking and "all lessons complete" check — not in the project.
- Mandatory-training due dates and "overdue mandatory training" — no due-date model exists, so only certificate-based overdue renewals are reported.
- Manager compliance dashboards in the UI — frontend scope (not done here).

## F. Certificate Architecture

- `ct_certificates` gained nullable columns: `user_id`, `course_id`, `source` (`session`|`elearning`), `source_attempt_id` (unique, one certificate per attempt), `completed_at`, `expiry_date` (DATE), `verification_code` (unique), `revoked_at`, `revoked_by`, `revoke_reason`, `superseded_by_certificate_id`, `superseded_at`. `booking_id` is now nullable (e-learning certificates have no booking).
- `ct_courses.certificate_validity_months` (nullable; null = non-expiring).
- Verification code: 32 random bytes, base64url (43 chars), generated with `crypto.randomBytes`.
- Stored status: none. Status is derived from dates and fields (`certificate.lifecycle.js → deriveStatus`).

## G. Certificate Lifecycle

1. **Issue (e-learning):** learner passes a course-level quiz of an active course → one certificate. Idempotent by `source_attempt_id`. If the learner already holds a current certificate that is `active` (not expiring soon), no new certificate is issued (`already_certified`).
2. **Issue (session):** attendance + certificate request, as before, now with learner, course, completion and expiry.
3. **Renewal:** if the current certificate is `expiring_soon` or `expired`, a new certificate is issued and the old one is `superseded` (kept, linked forward). Pending reminders for the old certificate are cancelled.
4. **Revocation:** `training.course.manage` (super_admin, admin). Revoked is final. Pending reminders are cancelled. A later pass issues a *new* certificate; the revoked one stays revoked.
5. **Expiry:** derived each time it is read. The reminder job records `certificate.expiry_detected` (audit) when the expiry-day reminder is created.

## H. Expiry Management

- Expiry date = issue date (UTC) + N calendar months. If the target month is shorter, the day is clamped to its last day (31 Jan + 1 month = 28/29 Feb; 29 Feb + 12 months = 28 Feb). Leap years are handled by the calendar.
- A certificate is valid through its expiry date and `expired` from the next day.
- `expiring_soon` window: `CERTIFICATE_EXPIRING_SOON_DAYS` (default 30).
- Dates are UTC calendar dates. No timezone setting was added (`CERTIFICATE_EXPIRY_TIMEZONE` was not needed because all dates are UTC).
- Non-expiring courses: `expiresOn` is `null`, status stays `active`.

## I. Automatic Reminder Architecture

- **Job:** `node src/scripts/certificate-reminders.js` (run once a day from cron; disabled when `CERTIFICATE_REMINDER_ENABLED=0`).
- **Per run:**
  1. Cancel pending reminders of revoked or superseded certificates.
  2. Snapshot the retry set (failed rows with attempts < 3; stale processing rows). Retries happen on the *next* run, not in the same run.
  3. For each configured offset (and the overdue follow-up), select at most `CERTIFICATE_REMINDER_BATCH_SIZE` current certificates whose expiry date matches, and create one reminder per recipient.
  4. Deliver each reminder: in-app notification, then email if enabled. Record outcome.
- **Offsets** (env, never hardcoded in logic): `CERTIFICATE_REMINDER_OFFSETS_DAYS` (default `30,14,7,0`), `CERTIFICATE_OVERDUE_FOLLOWUP_DAYS` (default 14, 0 disables).
- **Recipients:** learner (`recipientRole: learner`) and the organisation's client admins, directors and training coordinators (`manager`). Client managers are excluded from reminders (no project context is passed, so the org-wide manager rule applies), matching existing notification rules.
- **Notification types:** `training.certificate_expiring` (before expiry), `training.certificate_expired` (expiry day), `training.renewal_overdue` (follow-up), `training.certificate_issued`, `training.certificate_renewed`, `training.certificate_revoked`.
- **Notification source:** one notification per reminder row (`sourceId` = reminder row ID), so two reminders for one certificate never suppress each other.
- **Failure isolation:** each candidate and each retry runs in its own try/catch. One failure is recorded and the batch continues.
- **Structured output:** one JSON line per run with counts only (no names, emails or IDs).

## J. Notification and Email Integration

- Uses `notify()` and `dispatchEmails()` from the existing notification service; no new notification or mail system.
- Email outcome per reminder: `not_enabled` (type not in `NOTIFICATION_EMAIL_TYPES`), `no_address`, `sent` (transport resolved), or `failed` (transport threw). The status is `sent` only when the mail transport resolved without error.
- A failed email never removes the in-app reminder. It is recorded as `emailStatus: failed`, and the reminder is not retried, so the in-app notice is not duplicated.
- **Caveat:** in development the console transport resolves, which means "accepted by console", not "delivered". In production `MAIL_HOST` is required (SMTP), and real delivery has not been verified in this environment.

## K. Database Schema Changes

- New table `ct_certificate_reminders` (`id`, `organisation_id`, `certificate_id`, `recipient_user_id`, `recipient_role`, `offset_days`, `expiry_date`, `due_date`, `notification_type`, `status`, `in_app_created`, `email_status`, `attempts`, `last_error`, `locked_until`, `processed_at`, `created_at`, `updated_at`).
  - `UNIQUE (certificate_id, recipient_user_id, offset_days, expiry_date)` — duplicate prevention.
  - Indexes: `(status, locked_until)`, `organisation_id`, `recipient_user_id`.
- `ct_certificates` new nullable columns and indexes listed in section F; FKs `ON DELETE/UPDATE RESTRICT`.
- `ct_courses.certificate_validity_months` (nullable).
- New enums: `CertificateSource`, `CertificateReminderRecipient`, `CertificateReminderStatus`, `CertificateReminderEmailStatus`.

## L. Migration Details

- File: `backend/prisma/migrations/20261223150000_ct_certificate_lifecycle_reminders/migration.sql`.
- Additive only: no `DROP`, `TRUNCATE` or `DELETE` (checked by grep). No historical migration was edited.
- `ct_certificates.booking_id` changed from NOT NULL to NULL. Existing rows keep their bookings.
- Backfill (data-preserving `UPDATE`): existing session certificates get `user_id`, `course_id` and `completed_at` from their booking and session. Their `expiry_date` stays NULL (non-expiring), because they predate course validity.
- Verified: `prisma validate` passes; after `migrate deploy` on the test database, `prisma migrate diff` against the schema is **empty** (no drift).
- **Not applied to `beaumont_dev`** (`prisma migrate status` reports 1 pending migration, by design). Apply with `npx prisma migrate deploy` only after a backup and your approval.

## M. API Endpoints

Full contract: [API_CONTRACTS.md](API_CONTRACTS.md), section "Certificates, Expiry & Renewal Reminders (D1-MP6)".

Learner: `GET /client/training/certificates` (existing, extended), `GET /client/training/certificates/:id`, `/:id/download` (PDF), `/:id/verification`, `GET /client/training/courses/:courseId/certificate-history`, `GET /client/training/renewals`, `GET /client/training/compliance/certificates|summary`.
Staff: `GET /admin/training-compliance/certificates|summary`, `GET /admin/certificates/:id`, `POST /admin/certificates/:id/revoke`.
Public: `GET /verify/certificates/:code`.
Course: `certificateValidityMonths` on `POST/PATCH /admin/courses`.

## N. RBAC and Permissions

| Action | Roles allowed (existing permission) |
|---|---|
| Compliance views (staff) | super_admin, admin, consultant, trainer (`training.compliance.read`), within assigned organisations for consultant/trainer |
| Revoke | super_admin, admin (`training.course.manage`) |
| Compliance views (client) | client_admin, client_director, client_training_coordinator (`client.training.compliance.read`), organisation-wide. **client_manager is denied** (project-restricted) |
| Own certificates, download, verification | client roles with `client.training.certificates.self.read`, self only |
| Public verification | anyone with the code (global API rate limit) |

No permission was added or removed, so `ROLE_PERMISSIONS.md` was not changed.

## O. Tenant Isolation and Security

- Staff queries use `orgScope(req.scope, 'c.organisation_id')`. Out-of-scope records return `404`, not `403`.
- Learner queries require `user_id = principal.id` **and** `organisation_id = principal.organisationId`. Another learner's certificate returns `404` (tested for same-org and cross-org learners).
- Downloads: PDF built in memory, `Content-Disposition: attachment`, `Cache-Control: no-store`, `nosniff`. Filename uses the certificate number (fixed during testing: it had briefly used the internal ID). No file is stored, no storage path or document ID is exposed.
- Verification codes: 256-bit random, validated by regex before lookup. Public response contains only: `valid, status, certificateNumber, holderName, courseTitle, issuedAt, expiresOn` (tested: no user, organisation or email data).
- Revoked certificates are never valid and never download. Revocation is protected by permission, organisation scope and a `409` on repeat.
- Reminders: duplicate prevention by unique key; per-learner locks (`SELECT … FOR UPDATE` on the user row) serialise issuance so two passes cannot create two current certificates.
- Client request bodies are strict (`.strict()`), so no `organisationId` or `userId` can be injected to change ownership.

## P. Audit Logging

Recorded: `training.certificate_issued`, `training.certificate_renewed`, `training.certificate_superseded`, `training.certificate_revoked`, `certificate.expiry_detected`, `certificate.reminder_sent` (with email outcome), `certificate.reminder_failed` (error code only). Metadata contains no tokens, secrets, passwords or verification codes (tested).

Not recorded: **certificate downloads.** The project has no written download-audit policy, so this was not added. Confirm with Beaumont if required.

## Q. Automated Tests

File: `backend/tests/integration/d1-mp6-certificates.test.js` (24 tests, all passing).

- **Lifecycle (pure):** month clamp, leap year, non-expiring, status derivation, environment-driven reminder config with bad-input fallbacks.
- **Issuance:** e-learning issued with course validity; duplicate prevention; failed attempt issues nothing; lesson-quiz pass issues nothing; non-expiring course; session certificate gets validity and links learner/course.
- **Renewal and revocation:** supersession keeps history and cancels pending reminders; revocation permissions (consultant, trainer, learner → 403; admin → 200); repeat revoke → 409; revoked download → 409; a new pass after revocation issues a new certificate and the revoked one stays revoked; cross-organisation revoke/read → 404.
- **Verification and download:** valid vs revoked result; minimal public fields; malformed code → 422; unknown → 404; PDF headers and `%PDF` content.
- **Access control:** learner isolation; compliance denied to learners; organisation scoping for admin, consultant, client admin; client manager denied; invalid filters → 422.
- **Reminders:** 30/14/7/on-expiry/overdue each once per recipient; repeated run adds nothing; **parallel runs (3 at once) create each reminder exactly once**; email failure recorded without claiming delivery; transient failure retried on the next run while other learners still get reminders; revoked and superseded certificates never reminded; recipients never cross organisations; disabled by configuration.
- **Audit:** lifecycle events recorded; no secret-like metadata.

Full regression: 191 tests, 188 pass, 0 fail, 3 skipped (pre-existing skips). Test database `beaumont_test` was dropped afterwards.

## R. Full Backend Regression Results

Ran `npm test` (includes `prepare-test-db`, which applies all 15 migrations to `beaumont_test`). Result: 191 / 188 pass / 0 fail / 3 skip. The three skips are unchanged from before: two need `MYSQL_TEST_URL` (MySQL 8), one needs Windows symlink permission.

Frontend tests were not part of this change and were not re-run.

## S. Files Created

- `backend/prisma/migrations/20261223150000_ct_certificate_lifecycle_reminders/migration.sql`
- `backend/src/modules/consulting/certificates/certificate.lifecycle.js`
- `backend/src/modules/consulting/certificates/certificate.service.js`
- `backend/src/modules/consulting/certificates/certificate.reminders.js`
- `backend/src/modules/consulting/certificates/certificate.routes.js`
- `backend/src/modules/consulting/certificates/certificate.validation.js`
- `backend/src/scripts/certificate-reminders.js`
- `backend/tests/integration/d1-mp6-certificates.test.js`
- `docs/consulting-portal/D1_MP6_CERTIFICATES_EXPIRY_REMINDERS_FINAL_REPORT.md` (this file)

## T. Files Modified

- `backend/prisma/schema.prisma` (new enums, reminder model, certificate and course fields; relations)
- `backend/src/core/constants/consulting.js` (six certificate notification types)
- `backend/src/modules/consulting/index.js` (mounts the certificate routers, public `/verify`)
- `backend/src/modules/consulting/training/training.service.js` (session certificate path uses the new service; `listClientCertificates` covers e-learning certificates with a LEFT JOIN; course validity field; `nextCertificateNumber` moved out)
- `backend/src/modules/consulting/training/training.lms.service.js` (quiz submit issues e-learning certificates inside the transaction; emails dispatched after commit)
- `backend/src/modules/consulting/training/training.validation.js` (`certificateValidityMonths` on create and update)
- `docs/consulting-portal/API_CONTRACTS.md` (new D1-MP6 section)
- `backend/.env.example` (`CERTIFICATE_*` settings, safe defaults)

Not modified: frontend (any file), `authorize.js`, `package.json`, existing migrations, `ROLE_PERMISSIONS.md`.

## U. Dependencies Added

None. `pdfkit` was already a dependency.

## V. Known Limitations

1. **No completion model.** Certificates come only from passing a course-level assessment. "All lessons completed" is not checked, because D1-MP5 does not track lesson progress.
2. **Training certificates report.** `reports/report.repository.js` still joins certificates to bookings with an inner join, so **e-learning certificates do not appear in the Training Certificates report** (session certificates do). Fixing this touches the report module and needs your approval.
3. **Legacy verification codes.** Certificates issued before D1-MP6 get a verification code the first time the learner opens the certificate. Until then they cannot be verified by code.
4. **External attendees** (no user account) get certificates but no reminders, because there is no learner to notify.
5. **Client managers** cannot use the client compliance views (project-restricted). Confirm whether they should see project-linked learners.
6. **Overdue mandatory training** is not implemented. Only certificate-based overdue renewals are reported; no mandatory due dates or assignments exist.
7. **Downloads are not audit-logged** (no written policy).
8. **Public verification** returns the holder's name, needed to match a paper certificate. Confirm with Beaumont. Rate limiting is the global `/api` limiter (300 requests per minute per IP); there is no dedicated verification limiter.
9. **Email delivery** is not verified end to end. Development uses the console transport; SMTP was not exercised here.
10. **Scheduler** is not deployed. The job is a script for cron; the app does not start it.
11. **Multi-instance** safety was tested with parallel runs against one database, which exercises the same unique-key guarantees that protect several servers. Several real servers were not tested.
12. **MySQL 8** was not tested; the suite ran on MariaDB 10.4 (XAMPP).
13. **Certificate PDF** is a plain layout (no logo, signature or template). It is generated on request, so changing the design needs no migration.

## W. Deployment Requirements

1. Back up `beaumont_*` before deploying.
2. `cd backend && npx prisma migrate deploy` (applies `20261223150000_ct_certificate_lifecycle_reminders`). Expected: additive change, no data removed, one backfill `UPDATE` on existing session certificates.
3. Set `.env` values from `.env.example` (`CERTIFICATE_*`). For real emails set `NOTIFICATION_EMAIL_TYPES` to include the certificate types (or `*`) and `MAIL_HOST`.
4. Schedule the job daily, for example: `node src/scripts/certificate-reminders.js` (working directory `backend/`). Check its JSON output and the `certificate.reminder_*` audit rows.
5. Restart the backend so the new routes load.
6. Smoke test: log in as a learner, open `/client/training/certificates`, download a PDF, open `/verify/certificates/<code>`.

## X. Final Git Status

Nothing committed or pushed (per instruction). Expected uncommitted set for this work:

```
M  backend/prisma/schema.prisma
M  backend/src/core/constants/consulting.js
M  backend/src/modules/consulting/index.js
M  backend/src/modules/consulting/training/training.lms.service.js
M  backend/src/modules/consulting/training/training.service.js
M  backend/src/modules/consulting/training/training.validation.js
M  backend/.env.example
M  docs/consulting-portal/API_CONTRACTS.md
?? backend/prisma/migrations/20261223150000_ct_certificate_lifecycle_reminders/
?? backend/src/modules/consulting/certificates/
?? backend/src/scripts/certificate-reminders.js
?? backend/tests/integration/d1-mp6-certificates.test.js
?? docs/consulting-portal/D1_MP6_CERTIFICATES_EXPIRY_REMINDERS_FINAL_REPORT.md
```

## Y. Developer 2 / Developer 3 Integration Notes

**Developer 2 (frontend):**
- `TrainingPage.jsx` shows "Certificate expiry & renewals — pending". It can now use `expiresOn`, `status` and `daysUntilExpiry` from `GET /client/training/certificates`, `GET /client/training/renewals`, and the compliance endpoints.
- Use `status` values: `active`, `expiring_soon`, `expired`, `revoked`, `superseded`. `superseded` is history, not a valid certificate.
- Download via `GET /client/training/certificates/:id/download` with the bearer token (fetch as a blob; the endpoint is not a public URL).
- Public verification page: `GET /verify/certificates/:code` (no login).

**Developer 3 (documents, storage):**
- `ct_certificates.document_id` is unchanged. This work does not store certificate PDFs and does not add files to storage.
- Certificate downloads are generated in memory and do not use `storage.js`.
- If certificate PDFs should later be stored in the secure document store, that needs Developer 3's approval for the document service.

## Decisions Needed from Beaumont

1. Which courses issue certificates, and does passing the course assessment count as completion? (Section V.1)
2. Certificate validity per course (`certificateValidityMonths`), and whether existing session certificates should get an expiry.
3. Should the Training Certificates report include e-learning certificates? (Section V.2)
4. Should client managers see compliance data for their projects? (Section V.5)
5. Should certificate downloads be audit-logged? (Section V.7)
6. Should the public verification page show the holder's name? (Section V.8)
7. Who receives expiry reminders: client admins, directors and training coordinators as now, or also Beaumont consultants?
