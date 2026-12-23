# Developer 1 — D1-MP9 Report: LMS Modules, Lessons, Video Learning & Online Quiz Backend

## 1. Executive summary

- Most of the D1-MP9 brief was **already built in D1-MP5**: course structure, modules, lessons, ordering, publishing, private file materials (with Developer 3's validation, antivirus scan and private storage), quizzes, questions, attempts and server-side scoring. Those parts were audited and left unchanged.
- D1-MP9 adds only the missing pieces: safe deletion, lesson moves within a course, a `quiz` lesson type, manual grading of short-answer questions (which can issue the certificate), protected playback with short-lived tokens, and HTTP byte ranges for media seeking. It also fixes one security gap: a private document material could be given a public URL.
- Full backend suite: **208 tests, 205 pass, 0 fail, 3 skipped** (the same 3 environment skips as before). 9 new tests, all passing.
- One new additive migration, `20261224100000_ct_lms_quiz_lesson_type`. Verified on the test database. **Not applied to `beaumont_dev`** (needs your approval).
- **Training video file uploads are not enabled.** The document pipeline accepts document types only (no mp4/webm). Enabling them is a Developer 3 / security decision. Playback and byte ranges already work for any private file, so videos will play once the type is allowed.
- **The master prompt was cut off** after "Associate quizzes" in section 7. Requirements after that point were not received and are not covered here.
- Committed and pushed to `main` with the user's approval, on top of Developer 2's D2-MP8 (`6f430d9`). No frontend file was changed.

## 2. Scope and inputs

- Branch `main`, HEAD `54c34a4` at the start. Working tree was clean.
- Read before changing anything: Prisma schema and all migrations, `training.lms.service.js` (1,324 lines), `training.lms.repository.js`, `training.lms.validation.js`, `training.routes.js`, document upload and storage drivers, authentication (`loadPrincipal`), authorization (`buildScope`, `orgScope`, permissions), the certificate issuance path, and the D1-MP5/D1-MP8 reports and tests.
- Frontend checked read-only: it does not call lesson, material or `externalUrl` APIs yet, so the additions do not affect current screens.

## 3. Brief vs implementation

| Requirement | Status | Where |
|---|---|---|
| Course title, description, category, learning objectives, status (draft/active/archived), duration | Already present (D1-MP5) | `ct_courses` |
| Course thumbnail ("where supported") | **Not implemented** — no image field or upload path for courses | Pending decision |
| Ordered modules: title, description, order, publish status | Already present | `ct_course_modules` |
| Module create/view/edit/reorder/publish/unpublish | Already present (publish via `isPublished`) | existing routes |
| Module delete (safe) | **New** | `DELETE /admin/courses/:courseId/modules/:moduleId` |
| Lesson title, description, type, order, content, duration, publish status | Already present | `ct_course_lessons` |
| Lesson types: video, text, document | Already present | `LessonContentType` |
| Lesson type: quiz | **New** (`quiz` enum value) | migration `20261224100000_...` |
| Lesson create/retrieve/update/reorder/publish | Already present | existing routes |
| Lesson delete (safe) | **New** | `DELETE /admin/courses/:courseId/lessons/:lessonId` |
| Associate lessons with modules; never across courses | Create already checked. **New:** move between modules of the same course (`moduleId` on PATCH); other course → 404 | `updateLesson` |
| PDF and document uploads with type/size validation, AV scan, private storage | Already present (reuses Developer 3's pipeline) | `uploadLessonMaterial` |
| Training video uploads | **Blocked** — document pipeline does not accept video types | §12 |
| Material metadata, title, description, visibility (internal/shared) | Already present (visibility from the linked document) | existing |
| Secure download with org isolation | Already present; **new** byte-range support | `sendMaterialDownload` |
| Protected video playback / streaming | **New:** short-lived playback token + byte ranges | §6 |
| Never expose storage keys/paths/permanent public URLs for private files | Already enforced for keys/paths. **Fixed:** private materials can no longer get an `externalUrl` | §7 |
| Material removal | **New** (removes the link, keeps the document) | `DELETE .../materials/:materialId` |
| Create/edit quizzes, associate with lessons | Already present (`lessonId`, unlink with `null`) | existing |
| Delete quizzes safely | **New** (refused once attempts exist) | `DELETE /admin/quizzes/:quizId` |
| Delete questions safely | **New** (refused once answered or while an attempt runs) | `DELETE /admin/quizzes/:quizId/questions/:questionId` |
| Grade short-answer questions | **New** — before this, `pending_manual_review` attempts could never be finished | `POST /admin/quiz-attempts/:attemptId/grade` |
| Rest of section 7 and later sections | **Not received** (prompt truncated) | — |

## 4. Database and migration

- Schema change: `enum LessonContentType` gains `quiz`. No other model changed.
- Migration `backend/prisma/migrations/20261224100000_ct_lms_quiz_lesson_type/migration.sql`: two `ALTER TABLE ... MODIFY` statements that add `'quiz'` to the `content_type` and `material_type` enums. Additive: no `DROP`, no data change. Existing values stay valid.
- `quiz` is accepted for lessons only. API validation keeps it out of material types (`MATERIAL_TYPES`).
- Verified:
  - `npx prisma validate` passes.
  - On a freshly built `beaumont_test` with all 16 migrations, `prisma migrate diff` against the schema: **empty migration** (no drift).
  - On `beaumont_dev` (read-only diff), the only difference from the schema is exactly the SQL in the new migration. Prisma's generated SQL matches the handwritten migration line for line.
  - `prisma migrate status` on `beaumont_dev`: 1 pending migration (`20261224100000_ct_lms_quiz_lesson_type`). **Not applied.**
- Effect until applied on `beaumont_dev`: everything works as before. Creating a lesson with `contentType: "quiz"` on the dev database fails until the migration is applied.

## 5. Safe deletion

- Deletes run in a transaction with the row locked (`FOR UPDATE`), and are refused with `409` while anything depends on the row:

| Item | Refused when |
|---|---|
| Module | it still has lessons |
| Lesson | it has materials or linked quizzes |
| Quiz | any learner attempt exists (archive instead). Otherwise its questions and options are deleted with it |
| Question | learners answered it, or an attempt of the quiz is in progress (deactivate instead) |
| Material | never refused. Removes the lesson link only; a linked document stays in the document store. Out-of-scope organisation → 404 |

- Every delete is audited (`training.module_deleted`, `training.lesson_deleted`, `training.lesson_material_removed`, `training.quiz_deleted`, `training.quiz_question_deleted`).
- Permission: existing `training.course.manage` (super_admin, admin).

## 6. Protected playback and byte ranges

- Problem: a `<video>` element cannot send the `Authorization` header, so authenticated downloads cannot play directly.
- Solution:
  1. The learner calls `POST /client/training/courses/:courseId/lessons/:lessonId/materials/:materialId/playback-token` (same access rules as the client download).
  2. They get `{ url: "/api/consulting/playback/<token>", expiresInSeconds, expiresAt }`.
  3. `GET /api/consulting/playback/<token>` streams the file with no session header.
- Token: HS256 JWT signed with the existing `JWT_SECRET`, separate audience (`beaumont-lms-playback`), bound to one learner, organisation, course, lesson and material. Lifetime `LMS_PLAYBACK_TOKEN_TTL_SECONDS` (default 300, allowed 60–3600).
- Re-checked on **every** request through the existing `loadPrincipal`: user still active, same organisation, same session version (logout or password change revokes the link), still holds `client.training.read`, and the lesson, module and course are still published and the document still shared.
- Session tokens are rejected on the playback route, and playback tokens are rejected as sessions (different audiences).
- Byte ranges (`206`/`416`) on both the playback route and the existing authenticated downloads. Without a `Range` header, downloads behave exactly as before (plus `Accept-Ranges: bytes`).
- Storage drivers got an optional `{ start, end }` read. Local uses `fs.createReadStream`; S3 sends a signed `Range` header. Callers that pass no range are unchanged.
- Headers stay `attachment`, `nosniff`, `sandbox` CSP and `private, no-store`, matching Developer 3's document policy. Playback adds `Referrer-Policy: no-referrer`.
- Audit: one `document.downloaded` (source `lesson_material_playback`) per playback or first range, not per seek. Token issue is audited as `training.material_playback_issued`. The token itself is never logged.
- Limitations: the link carries the token in the URL, so proxies that log full URLs can record it (mitigated by the short lifetime and live re-checks). There is no DRM, no transcoding and no CDN.

## 7. Security fix

- **Issue:** a document-backed (private) material could be given an `externalUrl` through `PATCH`, and a material could be linked with both a `documentId` and an `externalUrl`. Learners would then receive a public link next to a private file.
- **Fix:** both are now rejected with `422`.

## 8. Manual grading

- `POST /admin/quiz-attempts/:attemptId/grade` with `{ grades: [{ questionId, awardedMarks }] }`.
- Only for attempts in `pending_manual_review`. Every short-answer answer must be graded exactly once, with marks between 0 and the question's maximum. Missing, duplicate, unknown or auto-graded questions → `422`.
- The server recomputes the total from the stored auto-graded marks plus the new grades, then sets `status: submitted`, `percentage` and `passed`. A second grade is refused (`409`). Grading is final.
- A passing **course-level** attempt issues the e-learning certificate through the same D1-MP6 path as an auto-graded pass (idempotent, renewal-aware). Certificate emails are sent only after the commit.
- Permission: existing `training.certificate.issue` (super_admin, admin, trainer), because grading can issue a certificate. Consultants cannot grade. Trainers only see attempts of organisations they are assigned to; others → `404`. No permission was added or changed.
- Audited as `training.quiz_attempt_graded`.

## 9. Files

Created:
- `backend/prisma/migrations/20261224100000_ct_lms_quiz_lesson_type/migration.sql`
- `backend/src/modules/consulting/training/training.media.js` (pure byte-range parser)
- `backend/tests/integration/d1-mp9-lms.test.js` (6 tests)
- `backend/tests/unit/d1-mp9-media.test.js` (3 tests)
- `docs/consulting-portal/DEVELOPER_1_MP9_REPORT.md` (this file)

Modified:
- `backend/prisma/schema.prisma` (`quiz` lesson type)
- `backend/src/modules/consulting/training/training.lms.service.js` (deletes, lesson move, URL rule, grading, playback, ranged download)
- `backend/src/modules/consulting/training/training.lms.repository.js` (`findAttemptForStaff`)
- `backend/src/modules/consulting/training/training.lms.validation.js` (`MATERIAL_TYPES`, `quiz` lesson type, `moduleId`, URL rule, `gradeAttempt`, `playbackTokenParam`)
- `backend/src/modules/consulting/training/training.routes.js` (shared range-aware streaming, new routes, `playbackRouter`)
- `backend/src/modules/consulting/index.js` (mounts `/playback`)
- `backend/src/config/storage.js`, `backend/src/config/storage/localDriver.js`, `backend/src/config/storage/s3Driver.js` (optional byte range; unchanged without it)
- `backend/.env.example` (`LMS_PLAYBACK_TOKEN_TTL_SECONDS`)
- `docs/consulting-portal/API_CONTRACTS.md` (new D1-MP9 section)

Not modified: `frontend/**`, `authorize.js` permissions, existing migrations, `package.json`. No dependency added (`jsonwebtoken` was already used).

## 10. Tests

New integration tests (`d1-mp9-lms.test.js`), all passing:
1. Structure: `quiz` lesson type accepted; `quiz` rejected as a material type; `documentId` + `externalUrl` rejected; `externalUrl` on a private material rejected; lesson move to another course's module → 404; move within the course works and the curriculum shows it.
2. Safe deletion: 409 with dependents; trainer, consultant and learner → 403; material removal keeps the document; deletes succeed once empty; repeat delete → 404; another course's module → 404; audit rows written.
3. Quiz deletion: empty quiz deleted with questions and options; question delete refused while an attempt runs and once answered; quiz with attempts refused; unused question deleted (trainer → 403).
4. Manual grading: consultant 403, unassigned trainer 404, learner 403; five validation cases → 422 with the attempt unchanged; grade → 100%, passed, certificate issued once; second grade → 409; learner sees the final result; assigned trainer grades a failing attempt (25%, no certificate); trainer → 404 for another organisation's attempt.
5. Playback: token issued; full file matches the upload byte for byte; `206` for `bytes=0-9` and `bytes=-5`; `416` beyond the end; no storage details in headers; one audit per playback; other-organisation learner and internal document → 404; no session → 401; session token on playback and playback token as session → 401; tampered and expired → 401; malformed → 422; unpublished lesson → 404 at once, then 200 again; session version change → 401.
6. Downloads: authenticated admin download unchanged without a range; learner download `206`; multi-range → full `200`.

New unit tests (`d1-mp9-media.test.js`): range parser edge cases; local driver ranged reads and tenant isolation; S3 driver sends a **signed** `Range` header only when asked.

Mutation check: removing the token-version check from playback made the playback test fail, as it should. The code was restored and re-verified.

Regression: D1-MP5 LMS (3), D1-MP6 certificates (24) and storage unit tests all pass unchanged. Full suite: **208 / 205 pass / 0 fail / 3 skipped** (2 need a MySQL 8 URL, 1 needs Windows symlink rights).

## 11. Database record preservation

- `beaumont_dev` before and after: certificates 1, courses 2, users 16, organisations 6, migrations 15. Unchanged.
- No migration, reset, push, `DROP` or `DELETE` was run on `beaumont_dev`.
- `beaumont_test` was rebuilt by `npm test` and dropped afterwards.

## 12. Remaining blockers and dependencies

- **Apply the migration to `beaumont_dev`** (approval needed): back up, then `cd backend && npx prisma migrate deploy`.
- **Video file uploads:** add video types (mp4/webm with signature checks) to the document pipeline, decide the size limit (current hard ceiling is 100 MB), and confirm ClamAV handles large files. Developer 3 and Beaumont to decide. Until then, video lessons use external links.
- **Course thumbnails:** not built. Needs an image field and upload path (the organisation logo flow could be reused).
- **Learner progress and completion tracking, mandatory assignments and due dates:** not in scope here and not built.
- **Frontend:** the learner and manager screens still show "pending" for modules, lessons, video and quizzes. Developer 2 can now use these APIs (see API_CONTRACTS.md).
- **Not verified in this environment:** real browser `<video>` playback, real S3 (mock only), MySQL 8 (MariaDB 10.4 used), real SMTP.
- **Truncated prompt:** the requirements after "Associate quizzes" in section 7 need to be sent again if anything more is expected.

## 13. Incident during this MP

While appending documentation, a stray command (`node backend/../backend/`) started a second copy of the backend server against `beaumont_dev` for a moment. Its startup only reads from the database (`SELECT 1` and the role-permission settings). It wrote nothing and it is no longer running. The process on port 4100 is your own `node --watch src/server.js` dev server, which restarted itself because source files changed. Nothing else was affected.

## 14. Classification

- **COMPLETED AND VERIFIED:** safe deletion (module, lesson, material, quiz, question); lesson move within course; `quiz` lesson type (test DB); private-material URL fix; manual grading with scope, validation, finality and certificate issuance; playback tokens with live re-checks and revocation; byte ranges on playback and downloads; local storage ranged reads; migration on the test database with no drift; full regression suite.
- **IMPLEMENTED BUT NOT FULLY VERIFIED:** S3 ranged reads (mocked S3 only); browser playback in a real `<video>` element; `quiz` lesson type on `beaumont_dev` (migration pending).
- **BLOCKED BY ENVIRONMENT / DECISION:** video file uploads (document pipeline types); MySQL 8 tests; SMTP.
- **PENDING:** apply migration to `beaumont_dev`; course thumbnails; progress/completion tracking; assignments; frontend integration (Developer 2); missing part of the master prompt.

## 15. Git status

- Branch `main`. Developer 2's D2-MP8 (`6f430d9`, frontend and docs only, no file overlap with this work) was pulled by fast-forward first. These changes were then committed and pushed with the user's approval.
- Compatibility with D2-MP8: the new `CourseLmsViewer` plays video from the lesson-level `externalUrl` and downloads materials without a `Range` header. Both behave exactly as before. It never sets `externalUrl` on a private material or uses `quiz` as a material type. Frontend tests after the pull: 24/24 pass.
- The new migration is still **not applied** to `beaumont_dev`.

