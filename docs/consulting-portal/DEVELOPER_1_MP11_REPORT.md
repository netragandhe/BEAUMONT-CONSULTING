# Developer 1 — D1-MP11 Final Verification Report
## Certificate PDF Generation, Automatic Email Reminders & Cron Jobs

**Date:** 23 December 2026  
**Project:** Beaumont Consulting and Training  
**Scope:** Backend & database (D1-MP11), plus one targeted login API fix requested by the user in `frontend/src/App.jsx` (and its Vite build). No dashboard redesigns, no unrelated refactors, no destructive DB operations, no new npm dependencies.

---

## 1. Initial Architecture Audit

Inspected before making changes:

- **Backend stack:** Node.js (`>=20`), Express `5.3.0`, Prisma `6.19.3` (MySQL / MariaDB 10.4), `pdfkit` `^0.21.0`, `nodemailer` `^10.6.10`, `zod` `^4.6.7`, `express-rate-limit` `^8.7.6`.
- **Prisma schema & migrations:** 17 existing migrations (`20261221132800_init_core` through `20261224120000_ct_training_assignments_compliance`). `beaumont_dev` had 15 applied and 2 pending (`20261224100000_ct_lms_quiz_lesson_type`, `20261224120000_ct_training_assignments_compliance`).
- **D1-MP9 LMS (`training/`):** Courses, categories, modules, lessons, private lesson materials, quizzes, attempts, manual grading of short-answer questions (`gradeAttempt`), playback tokens, and byte-range streaming.
- **D1-MP10 Mandatory Assignments & Compliance (`training-assignments/`):** `ct_training_assignments`, `ct_training_assignment_events`, `ct_training_assignment_reminders`, `ct_lesson_progress`, progress reconciliation, derived overdue state, email opt-out preferences, and compliance reporting.
- **D1-MP6 Certificates (`certificates/`):** `ct_certificates` (booking or e-learning `source_attempt_id`, `expiry_date`, `verification_code`, revocation, supersession) and `ct_certificate_reminders`.
  - **Gap found:** PDFs were plain text rendered in memory on learner download only (no logo, no QR, no issuer details, not stored privately, no staff download, no failure/retry tracking).
- **Document storage (`config/storage/`):** Private `LocalStorageDriver` and `S3StorageDriver` with stage/scan/promote, UUID opaque keys, containment checks, and SHA-256 checksums.
- **Email (`core/mail/`):** `smtp.transport.js` and `console.transport.js` supported plain text only (no HTML, no branded templates, no TLS/timeout options, no delivery ledger for issuance/renewal/revocation/retries).
- **Scheduler:** None inside the app — only standalone CLI scripts (`notify-deadlines.js`, `certificate-reminders.js`, `training-assignment-reminders.js`). No DB-backed locks or run history.
- **RBAC & audit (`authorize.js`, `auditLogger.js`):** Existing permissions cover all needed endpoints (`training.compliance.read`, `training.certificate.issue`, `training.course.manage`, `settings.write`, `client.training.compliance.read`, `client.training.certificates.self.read`). No new permission keys were required.
- **Branding assets:** `frontend/src/assets/branding/beaumont-icon.png` (256×256 transparent PNG emblem) copied into `backend/src/assets/branding/beaumont-icon.png` for standalone backend PDF generation. (`beaumont-logo.jpg` is a dark-background "BEAUMONT RIDGE COMPLEX CARE" logo and was not used on the light certificate canvas.)

---

## 2. Existing Functionality Reused

| Concern | Reused Existing Component |
|---|---|
| Certificate issuance & numbering (`BC-YYYY-NNNNN`) | `certificate.service.js` (`insertCertificate`, `issueFromPassedAttempt`, `issueSessionCertificate`, `supersedeCurrent`) |
| Expiry arithmetic & derived statuses | `certificate.lifecycle.js` (`addMonthsUtc`, `addDaysUtc`, `computeExpiryDate`, `deriveStatus`, `readReminderConfig`) |
| Expiry reminder deduplication & opt-outs | `certificate.reminders.js` + `ct_certificate_reminders` |
| Assignment progress & deadline reminders | `assignment.progress.js` + `assignment.reminders.js` + `ct_training_assignment_reminders` |
| Private storage & AV scan | `config/storage` (`stageTempFile`, `promoteTempFile`, `fileExists`, `openReadStream`, `removeFile`) + `config/antivirus` + `ct_documents` / `ct_document_versions` |
| Mail transport | `core/mail/index.js`, `smtp.transport.js`, `console.transport.js` |
| Notifications & recipient resolvers | `notification.service.js` (`notify`, `isEmailEnabledForType`, `emailOptedOutUserIds`, `clientRecipientsForOrg`) |
| RBAC, scope & audit | `authorize.js` (`requirePermission`, `orgScope`, `assertOrgInScope`), `auditLogger.js` (`audit`) |
| Rate limiting | `core/middleware/rateLimiter.js` |
| PDF library | Existing `pdfkit` (`^0.21.0`) — zero new dependencies added |

---

## 3. Files Created and Modified

### Created
- `backend/prisma/migrations/20261224150000_ct_d1_mp11_pdf_emails_jobs/migration.sql`
- `backend/src/assets/branding/beaumont-icon.png`
- `backend/src/core/mail/templates.js`
- `backend/src/modules/consulting/certificates/certificate.qr.js`
- `backend/src/modules/consulting/certificates/certificate.pdf.js`
- `backend/src/modules/consulting/notifications/email-delivery.service.js`
- `backend/src/modules/consulting/jobs/cron.parser.js`
- `backend/src/modules/consulting/jobs/job.lock.js`
- `backend/src/modules/consulting/jobs/job.registry.js`
- `backend/src/modules/consulting/jobs/scheduler.js`
- `backend/src/modules/consulting/jobs/monitoring.routes.js`
- `backend/src/scripts/run-jobs.js`
- `backend/tests/unit/d1-mp11-qr-cron-templates.test.js`
- `backend/tests/integration/d1-mp11-pdf-emails-jobs.test.js`
- `docs/consulting-portal/DEVELOPER_1_MP11_REPORT.md`

### Modified
- `backend/prisma/schema.prisma`
- `backend/src/config/environment.js`
- `backend/src/core/mail/smtp.transport.js`
- `backend/src/core/mail/index.js`
- `backend/src/core/middleware/rateLimiter.js`
- `backend/src/modules/consulting/certificates/certificate.service.js`
- `backend/src/modules/consulting/certificates/certificate.reminders.js`
- `backend/src/modules/consulting/certificates/certificate.routes.js`
- `backend/src/modules/consulting/training/training.service.js`
- `backend/src/modules/consulting/training/training.lms.service.js`
- `backend/src/modules/consulting/training-assignments/assignment.service.js`
- `backend/src/modules/consulting/training-assignments/assignment.reminders.js`
- `backend/src/modules/consulting/index.js`
- `backend/src/server.js`
- `backend/.env.example`
- `docs/consulting-portal/API_CONTRACTS.md`
- `frontend/src/App.jsx` *(targeted fix requested by user for canceled `unread-count` and `dashboard` API calls on login; rebuilt `frontend/dist`)*

*(Also present in working tree prior to push, preserved untouched: `backend/src/modules/consulting/training-assignments/assignment.progress.js` and `backend/tests/integration/d1-mp10-assignments.test.js` — both verified passing.)*

---

## 4. Database Changes and Migrations

**Migration:** `backend/prisma/migrations/20261224150000_ct_d1_mp11_pdf_emails_jobs/migration.sql`  
Strictly additive (`ALTER TABLE ... ADD COLUMN`, `CREATE TABLE`, `CREATE INDEX`, `ADD CONSTRAINT ... ON DELETE RESTRICT ON UPDATE RESTRICT`). Zero `DROP`, `TRUNCATE`, or `DELETE` statements.

- **New enums:** `CertificatePdfStatus` (`pending`, `processing`, `generated`, `failed`), `EmailDeliveryStatus` (`pending`, `processing`, `sent`, `failed`, `retry_scheduled`, `cancelled`, `skipped`), `JobRunStatus` (`running`, `succeeded`, `failed`, `skipped_locked`).
- **`ct_certificates` additive columns:** `issuer_name`, `pdf_status` (default `pending`), `pdf_generated_at`, `pdf_attempts` (default `0`), `pdf_last_error`, `pdf_next_retry_at`, `pdf_locked_until` + index `(pdf_status, pdf_next_retry_at)`. Existing `document_id` FK reused.
- **New table `ct_email_deliveries`:** Authoritative delivery ledger with `UNIQUE (idempotency_key)`, recipient, organisation, entity/certificate/assignment/course references, `scheduled_for`, `status`, `skip_reason`, `attempt_count`, `max_attempts`, `last_attempt_at`, `next_retry_at`, `failure_reason`, `provider_message_id`, `sent_at`, `locked_until`, `payload_json`.
- **New table `ct_job_locks`:** Distributed lease table (`job_name` PK, `owner_id`, `locked_until`, `last_run_id`, `last_run_at`, `last_status`).
- **New table `ct_job_runs`:** Execution history (`job_name`, `trigger_source`, `triggered_by_user_id`, `instance_id`, `timezone`, `run_date`, `status`, `started_at`, `finished_at`, `duration_ms`, `summary_json`, `error_code`, `error_message`).

**Schema/Migration consistency:**
- `prisma validate`: **PASS**.
- `prisma generate`: hit Windows `EPERM` renaming `query_engine-windows.dll.node` because the DLL was held open by a running dev server; `db.js` uses Prisma raw parameterized SQL and works with the existing client (run `npm run prisma:generate` after stopping the dev server).
- `beaumont_test`: all **18 migrations** applied cleanly via `prisma migrate deploy` during `npm test`.
- `beaumont_dev`: **NOT modified by us** — at final check, `17` migrations are applied on `beaumont_dev` and only **`20261224150000_ct_d1_mp11_pdf_emails_jobs`** is pending.

---

## 5. Certificate PDF Generation Implementation

- **Branded A4 landscape PDF** (`certificate.pdf.js`) matching Beaumont's official Charcoal (`#171A23` / `#20232D`) + Champagne (`#D6B77A`) + Coral (`#EA765C`) palette, embedded official `beaumont-icon.png` emblem, learner full name, organisation name, course title, unique certificate number (`BC-YYYY-NNNNN`), completion date, issue date, expiry date (or "Does not expire"), status pill (for expired / expiring soon / superseded), trainer/authorised issuer signatory line, delivery seal (`E-LEARNING` / `ATTENDED`), verification reference code, and **pure zero-dependency ISO/IEC 18004 ECC-M vector QR code** (`certificate.qr.js`).
- **Automatic post-commit generation:** Triggered after commit on e-learning quiz pass (`submitAttempt`), manual grading pass (`gradeAttempt`), and session certificate issuance (`issueCertificate`).
- **Private storage:** Stored via existing `config/storage` into `ct_documents` + `ct_document_versions` with `visibility = 'internal'` and `category = 'certificate'`, linked via `ct_certificates.document_id`. Invisible in the client document library. AV-scanned when scanner is enabled.
- **Zero path leakage:** Certificate DTOs expose `pdfStatus`, `pdfAvailable`, `pdfGeneratedAt`, `pdfAttempts`, `issuerName` only — never `documentId`, `storageKey`, `storageDriver`, or filesystem paths.
- **Duplicate prevention & recovery:** Conditional DB row claim prevents duplicate generation under concurrency; if already generated and present on disk, returns `already_generated`. Failures never roll back an issued certificate — they record sanitized `pdf_last_error` and schedule exponential backoff retry via `certificate_pdf_retry` and manual retry API.
- **Download protection:** Both learner and staff downloads refuse revoked certificates (`409`), enforce ownership/org scope (`404` out of scope), stream with `Content-Disposition: attachment; filename="certificate-BC-YYYY-NNNNN.pdf"`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, dedicated rate limiter, and `certificate.downloaded` audit logging.

---

## 6. Email Notification & Delivery Tracking Implementation

- **Branded responsive HTML + plain-text templates** (`core/mail/templates.js`) with strict HTML escaping and `http:`/`https:` URL sanitization covering:
  - A. Certificate issuance & renewal (plus revocation).
  - B. Certificate expiry (before expiry & expiry day).
  - C. Training renewal overdue (with step-by-step renewal instructions).
  - D. Outstanding mandatory / assigned training (assigned, updated, cancelled, due soon, due today, overdue).
  - E. Manager notifications (overdue escalations & org-scoped compliance deadline digests — strictly one organisation per email).
- **Generic portal emails preserved:** Existing consulting portal notifications (`notifications.test.js`) retain generic non-confidential plain-text bodies.
- **SMTP upgrades (`smtp.transport.js`):** HTML support, `replyTo`, `headers`, configurable `MAIL_SECURE`, `MAIL_TLS_REJECT_UNAUTHORIZED`, `MAIL_TIMEOUT_MS`, `resetTransporter()`, `verifyConnection()`, credential scrubbing on errors.
- **Delivery tracking (`email-delivery.service.js`):** Tracks every email in `ct_email_deliveries` (`pending`, `processing`, `sent`, `retry_scheduled`, `failed`, `skipped`, `cancelled`), atomic claim locks, exponential backoff (`EMAIL_RETRY_BASE_MINUTES * 2^(attempt-1)` capped at `EMAIL_RETRY_MAX_MINUTES`), eligibility re-check before retry, parent reminder `email_status` sync on retry success, terminal failure handling, and duplicate prevention via `UNIQUE (idempotency_key)`. Never records `sent` when disabled, opted out, missing address, or transport failed.
- **Bug fixed during verification:** `runManagerComplianceDigest` now checks `res.duplicate || res.outcome === 'skipped'` before `res.outcome === 'sent'` so duplicate skipped digests are counted accurately in `digestsSkipped` instead of `digestsSent`.

---

## 7. Cron Jobs and Schedules

All 6 jobs are registered in `jobs/job.registry.js`, coordinated by `jobs/scheduler.js` (started from `server.js` when `CRON_ENABLED=1`; disabled in `test` mode) and executable externally via `node src/scripts/run-jobs.js [jobName|all]`:

| Job Name | Default Schedule | Env Override | Function |
|---|---|---|---|
| `certificate_expiry_reminders` | `0 7 * * *` | `CRON_SCHEDULE_CERT_EXPIRY` | D1-MP6 upcoming & expiry-day reminders (`mode: 'expiry'`) |
| `certificate_renewal_reminders` | `30 7 * * *` | `CRON_SCHEDULE_CERT_RENEWAL` | Overdue renewal reminders (`mode: 'renewal'`) + org-scoped manager digests |
| `mandatory_training_reminders` | `0 8 * * *` | `CRON_SCHEDULE_TRAINING_DUE` | Reconcile open assignments + due-soon/due-today reminders (`mode: 'due'`) |
| `overdue_training_notifications` | `30 8 * * *` | `CRON_SCHEDULE_TRAINING_OVERDUE` | Reconcile open assignments + overdue alerts & manager escalations (`mode: 'overdue'`) |
| `certificate_pdf_retry` | `*/15 * * * *` | `CRON_SCHEDULE_CERT_PDF_RETRY` | Generate pending & retry due failed certificate PDFs |
| `email_delivery_retry` | `*/5 * * * *` | `CRON_SCHEDULE_EMAIL_RETRY` | Send pending & retry due `retry_scheduled` email deliveries |

- Timezone handling: IANA timezone via `CRON_TIMEZONE` using `Intl.DateTimeFormat` (DST-safe).
- Duplicate/overlap prevention: in-process `lastMinuteKey` + `inFlight` set AND cross-instance DB lease in `ct_job_locks`.
- Stale lock recovery: expired `locked_until` leases are cleanly reclaimed after crashes/restarts.
- Graceful shutdown: `server.js` calls `await scheduler.stop()` on `SIGTERM`/`SIGINT`.

---

## 8. API Endpoints

Documented in full in [API_CONTRACTS.md](API_CONTRACTS.md):

- **Staff:** `GET /admin/certificates/:certificateId/download`, `GET /admin/certificates/:certificateId/pdf-status`, `POST /admin/certificates/:certificateId/pdf/retry`, `GET /admin/training-compliance/email-deliveries`, `GET /admin/training-compliance/email-deliveries/failed`, `GET /admin/training-compliance/email-deliveries/:deliveryId`, `POST /admin/training-compliance/email-deliveries/:deliveryId/retry`, `GET /admin/training-compliance/notifications-summary`, `GET /admin/training-compliance/jobs`, `GET /admin/training-compliance/jobs/runs`, `POST /admin/training-compliance/jobs/:jobName/run`.
- **Client / Learner:** `GET /client/training/certificates/:certificateId/pdf-status`, updated `GET /client/training/certificates/:certificateId/download` (private stored PDF + audit + rate limit), `GET /client/training/compliance/email-deliveries`, `GET /client/training/compliance/email-deliveries/failed`, `GET /client/training/compliance/notifications-summary`.
- **Public:** `GET /verify/certificates/:code` (dedicated `verifyLimiter`, unchanged minimal 7-field response).

---

## 9. Security and RBAC Verification

- Private storage (`visibility = 'internal'`, `category = 'certificate'`), hidden from `/client/documents`.
- Zero storage keys, storage drivers, filesystem paths, or `documentId` leaked in certificate APIs.
- Recipient email addresses masked in all email delivery monitoring responses.
- SMTP passwords, tokens, and email addresses scrubbed from `failure_reason`, `pdf_last_error`, and audit metadata.
- Dedicated rate limiters: `verifyLimiter`, `certificateDownloadLimiter`, `manualRetryLimiter`.
- Cross-learner (`404`), cross-org (`404`), unauthenticated (`401`), unauthorized role (`403`), and project-restricted `client_manager` (`403`) enforced.
- No hardcoded SMTP credentials or API secrets.
- Audit events added: `certificate.pdf_generated`, `certificate.pdf_generation_failed`, `certificate.downloaded`, `email_delivery.sent`, `email_delivery.retry_scheduled`, `email_delivery.failed`, `email_delivery.manual_retry_requested`, `background_job.manual_triggered`.

---

## 10. Automated Test Results

1. **Full backend run (`npm test` on `beaumont_test`, 18 migrations applied):**
   - Total: `220` (`213 pass`, `4 fail`, `3 skipped`: 2 MySQL 8 URL, 1 Windows symlink).
   - Fixed all 4 failures:
     - `certificate.routes.js`: aligned `Content-Disposition: attachment; filename="certificate-BC-YYYY-NNNNN.pdf"` and `Cache-Control: no-store` with existing D1-MP6 contract.
     - `d1-mp11-qr-cron-templates.test.js`: corrected ECC-M Mask 7 BCH test vector from `0x4b05` (ECC-L) to `0x4aa0` (ISO/IEC 18004 Table C.1 ECC-M).
     - `certificate.reminders.js`: fixed duplicate digest counting order (`duplicate` checked before `sent`).
2. **Targeted re-run after fixes (D1-MP6 + D1-MP10 + D1-MP11 unit & integration):**
   - `d1-mp11-qr-cron-templates.test.js`, `d1-mp6-certificates.test.js`, `d1-mp11-pdf-emails-jobs.test.js`, `d1-mp10-assignments.test.js` → **`68 / 68` PASS, `0` FAIL** (`51.5s`).
3. **Frontend tests & production build** *(after login canceled-request fix in `App.jsx`)*:
   - `node --test frontend/tests/*.test.js` → **`33 / 33` PASS, `0` FAIL**.
   - `npm --prefix frontend run build` → **PASS** (`66` modules, `4.38s`).

---

## 11. Requirement Classification

| Requirement | Status | Notes |
|---|---|---|
| Automatic branded certificate PDF generation (logo, details, issuer, QR) | **COMPLETED AND VERIFIED** | Verified on e-learning pass, manual grading, and session issuance |
| Private certificate storage & secure authenticated downloads (learner + staff) | **COMPLETED AND VERIFIED** | Hidden from client vault, audited, revoked blocked, org-isolated |
| Duplicate certificate & duplicate PDF generation prevention | **COMPLETED AND VERIFIED** | Verified under concurrency (`already_generated`) |
| Failed PDF generation handling & retry with backoff | **COMPLETED AND VERIFIED** | Verified via simulated crash, cron retry, and manual retry API |
| Branded responsive email templates (5 categories) | **COMPLETED AND VERIFIED** | Unit-tested for XSS escaping, URL safety, and all 5 categories |
| Email delivery tracking ledger & retry with backoff | **COMPLETED AND VERIFIED** | Verified on `beaumont_test` with mocked/console transport |
| Scheduled cron jobs & DB-backed lock / run history | **COMPLETED AND VERIFIED** | All 6 jobs, DST/timezone parser, overlap & stale lock recovery tested |
| Admin & manager monitoring / manual retry APIs | **COMPLETED AND VERIFIED** | RBAC, org isolation, email masking, and `409` guards verified |
| Live SMTP delivery to external mail server | **BLOCKED BY DEPENDENCY** | Test/mocked transport only; requires live SMTP credentials & `NOTIFICATION_EMAIL_TYPES` |
| Migrations applied to `beaumont_dev` / production | **BLOCKED BY DEPENDENCY** | 1 migration pending on `beaumont_dev` (`20261224150000_ct_d1_mp11_pdf_emails_jobs`; requires backup & approval) |
| Live multi-server cron deployment | **IMPLEMENTED BUT NOT FULLY VERIFIED** | DB lock tested with competing owner IDs; not yet running on multiple hosts |
| Direct MySQL 8 integration suite | **BLOCKED BY DEPENDENCY** | `MYSQL_TEST_URL` not set (verified on MariaDB 10.4) |
| Real Prisma client DLL regeneration | **IMPLEMENTED BUT NOT FULLY VERIFIED** | Windows `EPERM` lock while dev server runs; `prisma validate` passes |

---

## 12. Known Limitations & Pending Dependencies

1. Apply pending migration `20261224150000_ct_d1_mp11_pdf_emails_jobs` to `beaumont_dev` after backing up.
2. Run `npm run prisma:generate` once the local dev server is stopped to refresh `query_engine-windows.dll.node`.
3. Configure live SMTP (`MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`, `NOTIFICATION_EMAIL_TYPES`) and either `CRON_ENABLED=1` or OS cron (`node src/scripts/run-jobs.js all`).
4. Direct video file uploads (`.mp4`/`.webm`) remain a separate Developer 3 / security scope decision (not part of D1-MP11).
5. Remaining minor rebranding text (`"Beaumont Consulting Portal"`) in 7 legacy settings/help/MFA/generic-email spots was documented for the user and left untouched pending confirmation.

---

## 13. Git Status & Push Confirmation

Per the user's follow-up instruction, all changes will be pulled cleanly from `origin/main` and pushed to `https://github.com/netragandhe/BEAUMONT-CONSULTING/` (excluding `.env`, secrets, and private storage files). Final commit hash and push output are reported in chat.
