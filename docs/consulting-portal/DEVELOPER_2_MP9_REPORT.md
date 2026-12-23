# Developer 2 — D2-MP9 Report
## Learner Dashboard, Course Assignments & Individual Training Records

**Date:** 23 Dec 2026  
**Branch / HEAD:** `main` @ `6f430d9` *(no commit or push performed)*  
**Owner Scope:** `frontend/**` (+ `docs/consulting-portal/DEVELOPER_2_MP9_REPORT.md`)  
**Backend / Database / `tokens.css` / `package.json` Modified:** **NO**

---

## 1. Executive Summary

Audited Developer 1's latest D1-MP5/D1-MP6 backend contracts (`certificate.service.js`, `certificate.validation.js`, `certificate.routes.js`, `consulting.js`, and live `beaumont_dev` API responses), then completed the real-data **D2-MP9** integration strictly inside `frontend/**` — preserving all completed D2-MP2 through D2-MP8 functionality.

Zero mock data, fake assignments, fabricated progress percentages, invented quiz scores, or fake expiry dates were introduced.

---

## 2. Files Created & Modified

### Created
- `frontend/src/trainingRecordsUtils.js` — pure helpers (`certStatusTone`, `certStatusLabel`, `formatExpiryCountdown`, `splitCoursesByMandatory`, `canAccessOrgCompliance`).
- `frontend/src/components/TrainingLifecycleViews.jsx` — `LearnerRenewalsPanel`, `LearnerQuizHistoryPanel`, `CertificateCompliancePanel`, and `RevokeCertificateModal`.
- `frontend/tests/d2-mp9-records.test.js` — 5 unit tests covering certificate status mapping, expiry countdown formatting, mandatory/optional separation, `client_manager`/`client_learner` compliance RBAC parity, and exact `NOTIFICATION_TYPES` parity with `backend/src/core/constants/consulting.js`.
- `docs/consulting-portal/DEVELOPER_2_MP9_REPORT.md` — this report.

### Modified (`frontend/**` only)
- `frontend/src/constants.js` — added `CERTIFICATE_LIFECYCLE_STATUSES` and the 6 real D1-MP6 `NOTIFICATION_TYPES` (`training.certificate_issued`, `training.certificate_renewed`, `training.certificate_revoked`, `training.certificate_expiring`, `training.certificate_expired`, `training.renewal_overdue`).
- `frontend/src/components/TrainingPage.jsx` — wired real renewal reminders into Learner Overview, added Mandatory vs Optional course filter/badge & overview counts, added `LearnerQuizHistoryPanel` to Training Records, upgraded Learner Certificates with `source`, `status`, `expiresOn`, real PDF download, and verification code lookup, and wired `CertificateCompliancePanel` into Compliance tab for authorized staff and non-project-restricted clients.
- `frontend/src/styles.css` — added `.compliance-section { min-width: 0; }`.
- `frontend/dist/*` — rebuilt cleanly via `vite build`.

---

## 3. Backend Endpoints Integrated (Real Contracts)

| Endpoint | Permission | Purpose |
|---|---|---|
| `GET /client/training/renewals` | `client.training.certificates.self.read` | Learner renewal reminders (`expiring_soon` / `expired`) |
| `GET /client/training/my-quiz-attempts?page=&pageSize=20` | `client.training.self.read` | Individual quiz attempt history & backend-calculated scores |
| `GET /client/training/certificates/:certificateId/download` | `client.training.certificates.self.read` | In-memory generated certificate PDF download (works without uploaded `documentId`, works for `client_learner`) |
| `GET /client/training/certificates/:certificateId/verification` | `client.training.certificates.self.read` | Displays real `verificationCode` |
| `GET /admin/training-compliance/summary` | `training.compliance.read` | Manager/staff certificate compliance totals & `byCourse` breakdown |
| `GET /admin/training-compliance/certificates` | `training.compliance.read` | Server-filtered & paginated certificate lifecycle register |
| `GET /client/training/compliance/summary` | `client.training.compliance.read` *(denied for `client_manager`)* | Client org-wide certificate compliance summary |
| `GET /client/training/compliance/certificates` | `client.training.compliance.read` *(denied for `client_manager`)* | Client org-wide certificate lifecycle register |
| `POST /admin/certificates/:certificateId/revoke` | `training.course.manage` | Certificate revocation with mandatory reason (`>= 3` chars), cancelling pending reminders |

*(Notification preferences in `SettingsPage` automatically include all 6 real D1-MP6 notification types via `NOTIFICATION_TYPES`.)*

---

## 4. Features Completed vs Blocked by Backend Dependencies

### Completed (Code, Unit Tests, Production Build)
- **Learner Dashboard:** Real mandatory vs optional course breakdown, renewal reminders panel (`expiring_soon` / `expired`), upcoming sessions, attendance counts, certificates earned.
- **Course Catalogue Filtering:** Mandatory / Optional filter & badge using real `course.isMandatory`.
- **Individual Training Records:** Real session attendance history + real server-graded quiz attempts & results (`LearnerQuizHistoryPanel`) + resume/open links.
- **Certificates & Verification:** Real `source` (`session` / `elearning`), lifecycle status (`active`, `expiring_soon`, `expired`, `revoked`, `superseded`), expiry date, real `pdfkit` PDF download, and on-demand verification code lookup.
- **Manager Certificate Compliance Dashboard:** Real `StatGrid`, `byCourse` breakdown table, server-filtered/paginated lifecycle register (`organisationId`, `courseId`, `status`, `expiryFrom`, `expiryTo`), and `RevokeCertificateModal` (`Escape` close, backdrop-safe while saving, `autoFocus`).
- **Notification Preferences:** Exact 18/18 parity with `backend/src/core/constants/consulting.js`.

### Blocked by Backend / Database Dependencies (Documented Honestly — Zero Workarounds)
- **Per-user course assignment CRUD (`assigned`, `in-progress`, `overdue` per employee):** `grep` confirmed **zero** assignment tables or endpoints exist in `backend/src/` or `backend/prisma/schema.prisma`. Only course-level `is_mandatory` exists today.
- **Live end-to-end DB verification of D1-MP5/D1-MP6 endpoints on `beaumont_dev`:** Migrations `20261223112000_ct_client_learner_role`, `20261223123000_ct_training_lms_quizzes`, and `20261223150000_ct_certificate_lifecycle_reminders` remain unapplied to local `beaumont_dev`.
- **Seeded demo accounts:** `client_learner`, `client_director`, and `client_training_coordinator` are not yet seeded in `beaumont_dev`.
- **Interactive browser screenshot QA:** Blocked on macOS host (`EPERM` on Chrome `DevToolsActivePort`).
- **Automatic email / cron execution:** Depends on server env (`NOTIFICATION_EMAIL_TYPES`, `CERTIFICATE_REMINDER_ENABLED`) and scheduled execution of `src/scripts/certificate-reminders.js`.

---

## 5. Live API Verification Results (`http://127.0.0.1:4000`)

| Role | Endpoint | Status | Notes |
|---|---|---|---|
| `super_admin` | `GET /admin/courses?page=1&pageSize=10` | `500 INTERNAL_ERROR` | Pending D1-MP5 migration on `beaumont_dev` |
| `super_admin` | `GET /admin/training-compliance/summary` | `500 INTERNAL_ERROR` | Pending D1-MP6 migration on `beaumont_dev` |
| `super_admin` | `GET /admin/training-compliance/certificates?page=1&pageSize=10` | `500 INTERNAL_ERROR` | Pending D1-MP6 migration on `beaumont_dev` |
| `client_admin` | `GET /client/training/courses?page=1&pageSize=10` | `500 INTERNAL_ERROR` | Pending D1-MP5 migration on `beaumont_dev` |
| `client_admin` | `GET /client/training/certificates` | `500 INTERNAL_ERROR` | Pending D1-MP6 migration on `beaumont_dev` |
| `client_admin` | `GET /client/training/renewals` | `500 INTERNAL_ERROR` | Pending D1-MP6 migration on `beaumont_dev` |
| `client_admin` | `GET /client/training/my-quiz-attempts?page=1&pageSize=10` | `500 INTERNAL_ERROR` | Pending D1-MP5 migration on `beaumont_dev` |
| `client_admin` | `GET /client/training/compliance/summary` | `500 INTERNAL_ERROR` | Pending D1-MP6 migration on `beaumont_dev` |
| `client_admin` | `GET /client/training/compliance/certificates?page=1&pageSize=10` | `500 INTERNAL_ERROR` | Pending D1-MP6 migration on `beaumont_dev` |
| `client_manager` | `GET /client/training/compliance/summary` | **`403 FORBIDDEN`** | Expected RBAC denial (project-restricted role) |

---

## 6. Test, Build, Security & Responsive Audit Results

- **Unit & Regression Tests:** `node --test frontend/tests/*.test.js` → **`29 / 29` PASS** (`0` fail, `0` skipped, `85.89 ms`).
- **Production Build:** `npm --prefix frontend run build` → **`PASS`** (`65` modules, `585 ms`):
  - `dist/index.html` — `1.48 kB` (`gzip: 0.76 kB`)
  - `dist/assets/beaumont-icon-uaqqxoxl.png` — `51.30 kB`
  - `dist/assets/index-BaFwi38v.css` — `78.43 kB` (`gzip: 13.04 kB`)
  - `dist/assets/index-cqbs-QRA.js` — `575.83 kB` (`gzip: 146.15 kB`) *(informational Vite chunk-size warning)*
- **Security & CSS Integrity Audit:**
  - `missingTokens: []`, `missingClasses: []`, `dupMedias: []` (`11` unique `@media` rules), `cssHex: 0`.
  - `documents-security-ui.test.js` PASS (zero raw HTML, zero private storage paths, zero `storageKey`, zero `console.*`, zero `javascript:` URIs, zero secrets).
- **Responsive Design:** Static CSS PASS across `320px–1920px+` (reuses `.stat-grid`, `.table-scroll`, `.training-filters`, `.confirm-backdrop`, `.confirm-dialog`). Live browser screenshot QA **BLOCKED** (`EPERM` on Chrome `DevToolsActivePort`).

---

## 7. Scope & Git Confirmation

Confirmed via `git status --short`:
- **Modified:** `frontend/src/components/TrainingPage.jsx`, `frontend/src/constants.js`, `frontend/src/styles.css`, `frontend/dist/index.html` *(plus pre-existing Vite cache `_metadata.json`)*.
- **Created:** `frontend/src/components/TrainingLifecycleViews.jsx`, `frontend/src/trainingRecordsUtils.js`, `frontend/tests/d2-mp9-records.test.js`, `docs/consulting-portal/DEVELOPER_2_MP9_REPORT.md` *(plus pre-existing `.DS_Store` & `frontend/dist.zip`)*.
- **Zero changes** to `backend/**`, Prisma schemas, migrations, `tokens.css`, `package.json`, or `package-lock.json`.
- **No Git commit or push performed.**
