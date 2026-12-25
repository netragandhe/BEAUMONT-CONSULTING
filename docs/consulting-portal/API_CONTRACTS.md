# Consulting Portal — API contracts (v0.1, Developer 1)

Base path: `/api/consulting`. JSON only. Every route except `auth/login` and `auth/accept-invite` needs `Authorization: Bearer <token>`.

## Conventions

| Topic | Rule |
|---|---|
| IDs | UUID strings |
| Field names | camelCase |
| Dates | `YYYY-MM-DD` (calendar dates) |
| Timestamps (`…At`) | ISO 8601 UTC, e.g. `2026-12-21T10:15:00.000Z` |
| Single item | `{ "data": { … } }` |
| Lists | `{ "data": [ … ], "meta": { "page": 1, "pageSize": 25, "total": 42 } }`; query `page` (≥1), `pageSize` (1–100) |
| Unknown fields | Rejected with 422. Send only the fields listed. |
| Clearing a field | Send `null` |
| Errors | `{ "error": { "code", "message", "details"? } }` |

| Status | `code` | Meaning for the UI |
|---|---|---|
| 400 | `BAD_REQUEST` | Malformed request / invalid invite link |
| 401 | `UNAUTHENTICATED` | Send the user to login |
| 403 | `FORBIDDEN` | Role cannot do this — hide the control |
| 404 | `NOT_FOUND` | Does not exist **or belongs to another organisation** (never distinguish) |
| 409 | `CONFLICT` | Business rule, e.g. duplicate reference, not awaiting review |
| 422 | `VALIDATION_FAILED` | `details: [{ field: "body.endDate", message }]` — show next to the field |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Generic; no internals exposed |

**Tenant rule for the frontend:** client routes never take an organisation ID. The server uses the signed-in user's organisation. Do not try to pass one; it is rejected.

## Enums

- `staffRole`: `super_admin | admin | consultant | trainer`
- `clientRole`: `client_admin | client_director | client_manager | client_training_coordinator`
- user `status`: `invited | active | deactivated`
- organisation `status`: `onboarding | active | on_hold | completed | archived`
- project `status`: `not_started | onboarding | in_progress | awaiting_client_information | awaiting_beaumont_review | awaiting_client_approval | completed | on_hold`
- deliverable `status`: `not_started | in_progress | draft | submitted_for_review | awaiting_client_feedback | amendments_required | approved | completed`
- feedback `decision`: `comment | amendments_requested | approved`
- action `status`: `open | in_progress | completed | cancelled` (clients may set `open | in_progress | completed` only)
- meeting `status`: `scheduled | held | cancelled`
- project task `status`: `open | done`
- course `status`: `draft | active | archived`
- training session `status`: `scheduled | completed | cancelled`
- training booking `status`: `booked | cancelled`

## Auth — `/auth`

| Method & path | Body | Response |
|---|---|---|
| `POST /auth/login` | `{ email, password }` | `{ token, user: Session }` |
| `POST /auth/accept-invite` | `{ token, password }` (password ≥12 chars, letters + numbers) | `{ accepted: true }` |
| `POST /auth/forgot-password` | `{ email }` (rate-limited) | Always `200 { message }` (generic, equalized timing) |
| `POST /auth/reset-password` | `{ token, password }` (rate-limited; same strength rules) | `{ reset: true }`. Single-use 1h token, revokes all sessions |
| `GET /auth/me` | — | `Session` |
| `POST /auth/logout` | — | 204. Revokes **all** of this user's sessions. |

```json
// Session
{
  "id": "uuid", "email": "a@b.org", "fullName": "Alex Smith",
  "userType": "client",                 // "staff" | "client"
  "staffRole": null, "clientRole": "client_admin",
  "organisation": { "id": "uuid", "name": "ABC Care Home", "status": "active" },   // null for staff
  "permissions": ["client.dashboard", "client.users.manage", "..."]
}
```

Use `userType` to choose the admin or client area, and `permissions` to show/hide controls. The server enforces both anyway.

Login failures always return the same 401 message. After 5 failures the account is locked for 15 minutes.

## Staff area — `/admin` (userType `staff` only)

### Dashboard & Client Search
- `GET /admin/dashboard` → `{ data: { clients: {total, active, onboarding, onHold, completed, archived}, projects: {active, nearingCompletion, nearingCompletionDays}, deliverables: {overdue, awaitingClientFeedback, amendmentsRequired}, documents: {awaitingReview}, actions: {outstanding, overdue}, meetings: {upcoming}, training: {bookings, attended, certificatesIssued}, recentActivity: [{action, entityType, entityId, organisationId, organisationName, actorName, createdAt}] } }` (last 20 safe audit entries; `pendingModules` removed).
- `GET /admin/clients/search?q=&status=&page=&pageSize=` (`org.read`) → paginated workspace summaries for matching organisations in caller scope.
- `GET /admin/organisations/:orgId/workspace-summary` (`org.read`) → single organisation workspace summary (`404` if out of scope).

Consultants and trainers get figures for their assigned organisations only.

### Organisations
| Method & path | Permission | Notes |
|---|---|---|
| `GET /admin/organisations?status=&search=&page=&pageSize=` | org.read | `search` matches name or account reference |
| `POST /admin/organisations` | org.create | 201. `name`, `accountReference` required |
| `GET /admin/organisations/:orgId` | org.read | |
| `PATCH /admin/organisations/:orgId` | org.update | any subset of fields, including `logoDocumentId` (`uuid \| null`) |
| `POST /admin/organisations/:orgId/archive` | org.archive | soft delete; that organisation's users can no longer sign in |
| `GET /admin/organisations/:orgId/logo` | org.read | streams the organisation logo image inline with `nosniff`, `private, no-store`, and sandbox CSP headers (`404` if none or out of scope) |
| `PUT /admin/organisations/:orgId/logo` | org.update | JSON `{ "logoDocumentId": "uuid" \| null }` — links an existing active, org-wide `shared` raster image document or clears it; returns `{ data: Organisation }` |
| `POST /admin/organisations/:orgId/logo` | org.update | `multipart/form-data` with field `file` (PNG/JPG/JPEG/GIF/WebP, max `MAX_LOGO_BYTES` defaulting to 2 MB, rate-limited); uploads as an org-wide `shared` document and sets `logoDocumentId`; returns `{ data: Organisation }` |
| `DELETE /admin/organisations/:orgId/logo` | org.update | clears `logoDocumentId` (`NULL`); returns `{ data: Organisation }` (underlying document is preserved for audit) |

Organisation fields: `id, name, registeredName, accountReference, addressLine1, addressLine2, town, postcode, contactName, contactEmail, contactPhone, logoDocumentId, contractInfo, servicesPurchased, startDate, endDate, assignedConsultantId, status, createdAt, updatedAt`. Writable: all except `id, createdAt, updatedAt` (`logoDocumentId` is writable on `PATCH` or via the `/logo` endpoints, never on `POST` create). Allowed logo image types: `png`, `jpg`, `jpeg`, `gif`, `webp` (`image/png`, `image/jpeg`, `image/gif`, `image/webp`; SVG is rejected). `logoDocumentId` must reference an active, non-archived, `shared`, org-wide (`projectId = null`) document belonging to the same organisation (`422` otherwise). `accountReference`: letters, digits, `.`, `-`, `_`; unique (409). New organisations default to `onboarding`. Setting `assignedConsultantId` also grants that consultant access.

### Organisation users (client users)
| Method & path | Permission | Body |
|---|---|---|
| `GET /admin/organisations/:orgId/users` | org.read | — |
| `POST /admin/organisations/:orgId/users` | org.users.manage | `{ email, fullName, role, jobTitle?, phone? }` → 201 `{ user, invite }` |
| `PATCH /admin/organisations/:orgId/users/:userId` | org.users.manage | any of `{ fullName, jobTitle, phone, role, status: "active"\|"deactivated" }` |
| `POST /admin/organisations/:orgId/users/:userId/resend-invite` | org.users.manage | → `{ invite }` |

User: `{ id, email, fullName, jobTitle, phone, status, role, lastLoginAt, createdAt }`.
Invite: `{ expiresAt, delivery: "console"\|"smtp", devInviteToken? }`. Sends a generic invite email via `backend/src/core/mail/` (console transport when `MAIL_HOST` is empty, SMTP via `nodemailer` otherwise). `devInviteToken` is returned outside production only, for testing. The accept-invite screen reads `?token=` from its URL.

### Staff assignments
`GET | POST /admin/organisations/:orgId/staff-assignments` (POST body `{ userId }`, permission org.staff.assign), `DELETE /admin/organisations/:orgId/staff-assignments/:userId`. Returns `[{ id, userId, fullName, email, staffRole, createdAt }]`. You can't remove the organisation's lead consultant (409).

### Staff accounts
`GET /admin/staff` (staff.read) · `POST /admin/staff` `{ email, fullName, staffRole, jobTitle?, phone? }` (staff.manage = super_admin only) → `{ user, invite }` · `PATCH /admin/staff/:userId` `{ fullName?, jobTitle?, phone?, staffRole?, status? }`. Users cannot change their own role or status.

### Projects
| Method & path | Permission |
|---|---|
| `GET /admin/projects?organisationId=&status=&search=&page=&pageSize=` | project.read | `search` matches project title or description |
| `POST /admin/organisations/:orgId/projects` | project.write |
| `GET /admin/projects/:projectId` | project.read |
| `PATCH /admin/projects/:projectId` | project.write |
| `PUT /admin/projects/:projectId/members` `{ userIds: [] }` | project.write — replaces the list of client users on the project (controls what client managers see) |
| `POST /admin/projects/:projectId/milestones` | project.write |
| `PATCH /admin/milestones/:milestoneId` | project.write |
| `DELETE /admin/milestones/:milestoneId` | project.write → 204 |
| `GET /admin/projects/:projectId/updates` | project.read — lists all updates (internal + client-visible), newest first |
| `POST /admin/projects/:projectId/updates` | project.write — `{ body, progressPercent?, visibleToClient? }` (default `false`); `progressPercent` also updates `ct_projects.progress_percent` in the same transaction |
| `GET /admin/projects/:projectId/tasks` | project.read — internal staff-only tasks |
| `POST /admin/projects/:projectId/tasks` | project.write — `{ title, assigneeId?, dueDate?, status? }` (`assigneeId` must be active staff assigned to org or admin) |
| `PATCH /admin/tasks/:taskId` | project.write — `{ title?, assigneeId?, dueDate?, status? }` |
| `DELETE /admin/tasks/:taskId` | project.write → 204 |

Project: `{ id, organisationId, organisationName, title, description, scope, agreedServices, consultantId, consultantName, status, progressPercent (0–100), startDate, expectedCompletionDate, completedDate, createdAt, updatedAt }`. Detail adds `milestones[]`, `deliverableCounts { [status]: n }` and, for staff only, `clientMembers[]`. Writable: `title` (required on create), `description, scope, agreedServices, consultantId, status, progressPercent, startDate, expectedCompletionDate, completedDate`. `consultantId` must be an admin or a staff member assigned to that organisation (422). Status `completed` sets `completedDate` to today if empty.

Milestone: `{ id, projectId, title, description, dueDate, completedDate, sortOrder, createdAt, updatedAt }`.

### Deliverables
| Method & path | Permission |
|---|---|
| `GET /admin/deliverables?organisationId=&projectId=&status=&overdue=true\|false&awaitingReview=true\|false&page=&pageSize=` | deliverable.read | `awaitingReview=true` filters `submitted_for_review` and `awaiting_client_feedback` |
| `POST /admin/projects/:projectId/deliverables` | deliverable.write |
| `GET /admin/deliverables/:deliverableId` | deliverable.read |
| `PATCH /admin/deliverables/:deliverableId` | deliverable.write |

Deliverable: `{ id, organisationId, projectId, projectTitle, title, description, consultantId, consultantName, status, dueDate, completedDate, createdAt, updatedAt }`. Detail adds `feedback: [{ id, deliverableId, userId, userName, decision, comment, documentVersionId, createdAt }]` (oldest first, never edited) and `documents: [{ id, title, category, visibility, currentVersionId, currentVersionNumber, originalFilename, extension, mimeType, sizeBytes, updatedAt }]` (visible documents linked to this deliverable; never exposes `storageKey`). Staff **cannot** set `approved`; only a client decision does.

### Audit log
`GET /admin/audit-logs?organisationId=&action=&page=&pageSize=` (audit.read: super_admin, admin) → `[{ id, actorUserId, actorName, actorEmail, organisationId, action, entityType, entityId, ipAddress, metadata, createdAt }]`.

## Client area — `/client` (userType `client` only; the organisation always comes from the session)

| Method & path | Permission | Notes |
|---|---|---|
| `GET /client/dashboard` | client.dashboard | includes `projectsSummary: { active, requiringAttention }`, `recentUpdates[]` (`visibleToClient=true`), and `documents: { total, awaitingReview }` (or `null` when role lacks section read perm) |
| `GET /client/organisation` | client.org.read | no `contractInfo`, `assignedConsultantId`, timestamps |
| `GET /client/organisation/logo` | client.org.read | streams the signed-in user's organisation logo image inline with `nosniff`, `private, no-store`, and sandbox CSP headers (`404` if none) |
| `GET /client/users` | client.users.read | |
| `POST /client/users` | client.users.manage | same body as admin invite; client roles only |
| `PATCH /client/users/:userId` | client.users.manage | not yourself; the organisation keeps ≥1 active client_admin |
| `POST /client/users/:userId/resend-invite` | client.users.manage | |
| `GET /client/projects?status=&search=&page=&pageSize=` | client.projects.read | client_manager: only member projects; `search` matches title or description |
| `GET /client/projects/:projectId` | client.projects.read | |
| `GET /client/projects/:projectId/updates` | client.projects.read | Only updates with `visibleToClient = true` (`404` for out-of-scope projects). Internal tasks are never exposed to clients. |
| `GET /client/deliverables?projectId=&status=&overdue=&awaitingReview=&page=&pageSize=` | client.deliverables.read | |
| `GET /client/deliverables/:deliverableId` | client.deliverables.read | includes `feedback[]` and shared `documents[]` |
| `POST /client/deliverables/:deliverableId/feedback` | client.deliverables.feedback | `{ decision, comment?, documentVersionId? }` → 201 updated deliverable |

Feedback rules: `comment` needs non-empty `comment` and is allowed any time. `amendments_requested` (comment required) and `approved` are allowed only while status is `submitted_for_review` or `awaiting_client_feedback`, otherwise 409. `approved` also needs `client.deliverables.approve` (client_admin, client_director), otherwise 403. The resulting status is `amendments_required` or `approved`. Optional `documentVersionId` is stored on `ct_deliverable_feedback.document_version_id` and must belong to the same organisation and be visible to the caller (otherwise 404).

Client dashboard: `{ welcomeName, organisation: {id, name, status, logoDocumentId}, activeProjects: [{id, title, status, progressPercent, expectedCompletionDate}], deliverablesAwaitingYourReview: [{id, title, projectId, projectTitle, status, dueDate}], upcomingDeadlines: [same], upcomingDeadlinesDays: 30, documents: {awaitingReview}, actions: {outstanding, overdue}, meetings: {upcoming}, training: {bookings, attended, certificatesIssued}, generatedAt }`.

## Example (for Developer 2)

```bash
curl -s -X POST localhost:4000/api/consulting/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@abc-care.demo.test","password":"DemoPassword123"}'
curl -s localhost:4000/api/consulting/client/dashboard -H "Authorization: Bearer $TOKEN"
```

Demo accounts come from the development seed (`npm run db:seed`, refuses to run in production or staging). They all use the password `DemoPassword123`: `superadmin@demo.beaumont.test`, `consultant@demo.beaumont.test`, `admin@abc-care.demo.test` (client admin, ABC), `manager@abc-care.demo.test` (client manager, ABC, one project only), `admin@xyz-health.demo.test` (client admin, XYZ).

## For Developer 3 (documents)

Don't add document routes to other modules' files. Build `src/modules/consulting/documents/` and `folders/`, export routers, and ask Developer 1 to mount them in `modules/consulting/index.js` (Developer 1 owns that file). Reuse these:

- `authenticate`, `requireUserType`, `attachScope`: applied by the parent `/admin` and `/client` routers, so `req.principal` and `req.scope` are already set.
- `requirePermission(...)` from `core/middleware/authorize.js`. Ask Developer 1 to add `document.read`, `document.write` and `client.documents.read`/`client.documents.upload` to the permission map. Don't edit it yourself.
- `orgScope(req.scope, column)` (a parameterised SQL fragment) in every query, and `assertOrgInScope(req.scope, orgId)` for any `:orgId` route. Out-of-scope means 404.
- For project-linked documents, check the project with `projectRepo.findVisible(req.scope, projectId)`, so client-manager project limits apply.
- `audit(req, {...}, trx)` for uploads, downloads, deletes and new versions.
- Use `ct_` table names and add a new migration file. Don't edit `20261221_001_ct_core.js`.
- `ct_organisations.logo_document_id` and `ct_deliverable_feedback.document_version_id` are reserved for your IDs.

## Document version reviews (append-only)

Each row in `ct_document_reviews` binds to one specific `document_version_id`. Approval never modifies or overwrites any `ct_document_versions` row, and staff cannot approve on a client's behalf.

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/documents/:documentId/reviews?versionId=` | `document.read` | Lists review history oldest-first (404 if out of scope) |
| Staff | `POST /admin/documents/:documentId/versions/:versionId/request-review` | `document.write` | Body `{ comment? }`. Fails `409` on `internal` docs or already-approved versions |
| Client | `GET /client/documents/:documentId/reviews?versionId=` | `client.documents.read` | Own org, shared docs only (`internal` and cross-tenant return 404) |
| Client | `POST /client/documents/:documentId/versions/:versionId/reviews` | `client.documents.review` (`approved` also requires `client.documents.approve`) | Body `{ action: "comment"\|"amendment_requested"\|"approved", comment? }`. `comment` and `amendment_requested` require non-empty `comment`. `amendment_requested` and `approved` require prior `review_requested` and fail `409` if already approved |

Review DTO: `{ id, organisationId, documentId, documentVersionId, versionNumber, userId, userName, action, comment, createdAt }` (never exposes `storageKey` or `storageDriver`).

## Actions tracker

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/actions?organisationId=&projectId=&status=&overdue=&search=&page=&pageSize=` | `action.read` | Scoped to assigned orgs for consultants |
| Staff | `POST /admin/organisations/:orgId/actions` | `action.write` | Body `{ title, description?, projectId?, responsibleUserId?, dueDate?, status?, completionNotes?, documentIds? }` → `201` |
| Staff | `GET /admin/actions/:actionId` | `action.read` | Detail adds `documents[]` (linked docs) |
| Staff | `PATCH /admin/actions/:actionId` | `action.write` | Any subset of writable fields; sets/clears `completedAt` |
| Staff | `POST /admin/actions/:actionId/cancel` | `action.write` | Sets `status: "cancelled"` (`409` if already `completed`) |
| Client | `GET /client/actions?projectId=&status=&overdue=&search=&page=&pageSize=` | `client.actions.read` | Own org only; `client_manager` sees only member-project actions (`project_id IS NULL` excluded) |
| Client | `GET /client/actions/:actionId` | `client.actions.read` | `documents[]` omits `internal` documents |
| Client | `PATCH /client/actions/:actionId` | `client.actions.update` | Body `{ status?: "open"\|"in_progress"\|"completed", completionNotes? }` only (`409` if cancelled) |

## Meetings

Incoming `startsAt`/`endsAt` must be ISO 8601 datetimes with explicit timezone (`Z` or `±HH:MM`) and are stored in UTC `DATETIME(3)`.

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/meetings?organisationId=&projectId=&status=&upcoming=&page=&pageSize=` | `meeting.read` | Scoped to assigned orgs for consultants |
| Staff | `POST /admin/organisations/:orgId/meetings` | `meeting.write` | Body `{ title, startsAt, endsAt?, projectId?, locationOrLink?, agendaDocumentId?, minutes?, decisions?, followUpDate?, status?, attendees? }` → `201` |
| Staff | `GET /admin/meetings/:meetingId` | `meeting.read` | Detail adds `attendees[]`, `agendaDocument`, `actions[]` |
| Staff | `PATCH /admin/meetings/:meetingId` | `meeting.write` | Edit details, minutes, decisions, follow-up date, attendees, or status |
| Staff | `POST /admin/meetings/:meetingId/cancel` | `meeting.write` | Sets `status: "cancelled"` (`409` if already `held`) |
| Staff | `POST /admin/meetings/:meetingId/actions` | `meeting.write`, `action.write` | Creates an action linked via `ct_actions.meeting_id` |
| Client | `GET /client/meetings?projectId=&status=&upcoming=&page=&pageSize=` | `client.meetings.read` | Read-only; `client_manager` sees only member-project meetings (`project_id IS NULL` excluded) |
| Client | `GET /client/meetings/:meetingId` | `client.meetings.read` | Read-only; hides internal `agendaDocument` metadata and ID |

## Training (courses, sessions, materials, bookings, attendance, certificates)

Trainers see and manage **only** sessions assigned to them (`trainer_id = req.principal.id`). Certificate numbers (`BC-YYYY-NNNNN`) are generated inside a transaction with `SELECT ... FOR UPDATE` and a unique index. Materials reuse Developer 3's documents service (`parseSingleFileUpload` + `documentService.upload`).

| Area | Method & path | Permission |
|---|---|---|
| Staff | `GET /admin/courses`, `POST /admin/courses`, `PATCH /admin/courses/:courseId` | `training.course.read` / `training.course.manage` |
| Staff | `GET /admin/training-sessions`, `GET /admin/training-sessions/:sessionId` | `training.session.read` |
| Staff | `POST /admin/organisations/:orgId/training-sessions` | `training.session.create` (admins only) |
| Staff | `PATCH /admin/training-sessions/:sessionId` | `training.session.manage` (trainers cannot reassign) |
| Staff | `POST /admin/training-sessions/:sessionId/materials` | `training.session.manage` (link existing `documentId`) |
| Staff | `POST /admin/training-sessions/:sessionId/materials/upload` | `training.session.manage`, `document.write` |
| Staff | `POST /admin/training-sessions/:sessionId/bookings` | `training.session.manage` |
| Staff | `PUT /admin/training-bookings/:bookingId/attendance` | `training.attendance.manage` |
| Staff | `POST /admin/training-bookings/:bookingId/certificate` | `training.certificate.issue` |
| Client | `GET /client/training/courses` (active only; `client_learner` sees only [their own courses](#learner-course-access-d1-mp15)) | `client.training.read` |
| Client | `GET /client/training/sessions`, `GET /client/training/sessions/:sessionId` | `client.training.read` |
| Client | `POST /client/training/sessions/:sessionId/bookings` | `client.training.book` |
| Client | `GET /client/training/certificates` | `client.training.read` |

## Messaging (threads, append-only messages, read receipts)

Messages are strictly append-only (no edit or delete endpoints) and support `utf8mb4` (including emoji), up to 10,000 characters. Consultants may message assigned organisations only. `client_manager` users may list, read, create and reply only on threads linked to their member projects (`projectId` required on create). Threads linked to `internal` or archived documents are hidden from clients (`404`).

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/messages/threads?organisationId=&projectId=&documentId=&page=&pageSize=` | `message.read` | Returns `messageCount`, `unreadCount`, `lastMessageAt`, `lastReadAt` |
| Staff | `POST /admin/organisations/:orgId/messages/threads` | `message.write` | Body `{ subject, body, projectId?, documentId? }` → `201` thread + `messages[0]` |
| Staff | `GET /admin/messages/threads/:threadId` | `message.read` | Single thread summary (`404` out of scope) |
| Staff | `GET /admin/messages/threads/:threadId/messages?page=&pageSize=` | `message.read` | Paginated oldest-first (`createdAt ASC, id ASC`) |
| Staff | `POST /admin/messages/threads/:threadId/messages` | `message.write` | Body `{ body }` (max 10,000 chars) → `201` message |
| Staff | `POST /admin/messages/threads/:threadId/read` | `message.read` | Marks thread read up to server UTC timestamp |
| Client | `GET /client/messages/threads?projectId=&documentId=&page=&pageSize=` | `client.messages.read` | Own org only; `client_manager` member projects only |
| Client | `POST /client/messages/threads` | `client.messages.write` | Rejects `organisationId` (`422`); `projectId` required for `client_manager` |
| Client | `GET /client/messages/threads/:threadId` | `client.messages.read` | `404` if cross-tenant, non-member project, or internal document |
| Client | `GET /client/messages/threads/:threadId/messages?page=&pageSize=` | `client.messages.read` | Paginated oldest-first |
| Client | `POST /client/messages/threads/:threadId/messages` | `client.messages.write` | Body `{ body }` (append-only) → `201` message |
| Client | `POST /client/messages/threads/:threadId/read` | `client.messages.read` | Marks thread read up to server UTC timestamp |

## Notifications (in-app + optional email)

Users see and manage **only their own** notifications (`user_id = req.principal.id`; cross-user IDs return `404`). Titles and optional emails (`NOTIFICATION_EMAIL_TYPES`) contain only a generic message and portal link — never confidential document names, filenames, organisation names, or message bodies.

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/notifications?unreadOnly=&page=&pageSize=` | `notification.read` | Caller's own notifications, newest first |
| Staff | `GET /admin/notifications/unread-count` | `notification.read` | `{ data: { count } }` |
| Staff | `POST /admin/notifications/:notificationId/read` | `notification.read` | Marks one read (`404` if not caller's) |
| Staff | `POST /admin/notifications/read-all` | `notification.read` | Marks all caller's unread notifications read |
| Client | `GET /client/notifications?unreadOnly=&page=&pageSize=` | `client.notifications.read` | Caller's own notifications, newest first |
| Client | `GET /client/notifications/unread-count` | `client.notifications.read` | `{ data: { count } }` |
| Client | `POST /client/notifications/:notificationId/read` | `client.notifications.read` | Marks one read (`404` if not caller's) |
| Client | `POST /client/notifications/read-all` | `client.notifications.read` | Marks all caller's unread notifications read |

Event types: `document.version_uploaded`, `deliverable.submitted_for_review`, `document.review_requested`, `message.new`, `action.assigned`, `meeting.scheduled`, `training.materials_added`, `deadline.deliverable_due`, `deadline.action_due`.

Daily deadline job: `node src/scripts/notify-deadlines.js` (idempotent via unique `(user_id, type, source_id, dedupe_date)`).

## Reports & Exports

All reports support `?format=json|xlsx|pdf|csv&from=YYYY-MM-DD&to=YYYY-MM-DD` (staff also accept `&organisationId=`). File exports stream as attachments with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, never write to disk/public folders, escape spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) with a leading `'`, and are audit-logged (`report.viewed` / `report.exported`).

Report types:
1. `project-progress` — Client project progress
2. `consultancy-completion` — Consultancy completion (`ONLY_FULL_GROUP_BY` safe)
3. `deliverables` — Deliverables
4. `outstanding-actions` — Outstanding actions
5. `training-attendance` — Training attendance (trainers: own sessions only)
6. `training-certificates` — Training certificates (trainers: own sessions only)
7. `client-activity` — Audit log activity (**staff only**; returns `403` on `/client/reports/client-activity`)

| Area | Method & path | Permissions |
|---|---|---|
| Staff | `GET /admin/reports/:type?format=&organisationId=&from=&to=&page=&pageSize=` | `report.read` (1–4), `report.training.read` (5–6), `report.activity.read` (7) |
| Client | `GET /client/reports/:type?format=&from=&to=&page=&pageSize=` | `client.reports.read` (1–4), `client.reports.training.read` (5–6); `7` always `403` |

## Settings & User Preferences

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/settings` | `settings.read` (`super_admin`, `admin` only) | Returns portal defaults merged with stored overrides |
| Staff | `PATCH /admin/settings` | `settings.write` (`super_admin`, `admin` only) | Allowed keys: `portalName`, `supportEmail`, `defaultNotificationPreferences`, `documentUploadLimits`, `sessionLength` (unknown keys `422`) |
| Any user | `GET /me/preferences` | `preferences.manage` / `client.preferences.manage` | Returns caller's per-type email preferences |
| Any user | `PATCH /me/preferences` | `preferences.manage` / `client.preferences.manage` | Body `{ notificationEmail: { [type]: boolean } }` (strict) |

## Help & Support

Replies are append-only (no edit/delete routes). Support events notify via `notify()` using generic non-confidential titles (`support.request_created`, `support.status_changed`, `support.reply_added`).

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Client | `GET /client/help/articles` | `client.support.read` | Static help topics from JSON file (no DB) |
| Client | `GET /client/support/requests` | `client.support.read` | Own organisation only |
| Client | `POST /client/support/requests` | `client.support.write` | Body `{ subject, body, category? }` (`organisationId` rejected `422`) |
| Client | `GET /client/support/requests/:requestId` | `client.support.read` | Detail + `replies[]` (`404` out of scope) |
| Client | `POST /client/support/requests/:requestId/replies` | `client.support.write` | Append-only reply |
| Staff | `GET /admin/support/requests` | `support.read` | Filters: `organisationId`, `status`, `category`, `assignedTo` |
| Staff | `GET /admin/support/requests/:requestId` | `support.read` | Detail + `replies[]` (`404` out of scope) |
| Staff | `PATCH /admin/support/requests/:requestId` | `support.write` | Body `{ status?, assignedTo? }` |
| Staff | `POST /admin/support/requests/:requestId/replies` | `support.write` | Append-only reply |


## Training LMS — Courses, Content & Online Quizzes (D1-MP5)

Extends the existing `/admin` and `/client` training routers additively without breaking any existing course, session, booking, attendance, or certificate contracts. Course `status` keeps `ENUM('draft','active','archived')` (`active` = published).

### Configurable Course Categories
| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/course-categories?activeOnly=&search=&page=&pageSize=` | `training.course.read` | Paginated global categories |
| Staff | `POST /admin/course-categories` | `training.course.manage` | `{ name, slug?, description?, sortOrder?, isActive? }` → `201` (`409` duplicate slug) |
| Staff | `PATCH /admin/course-categories/:categoryId` | `training.course.manage` | Partial update (`409` duplicate slug) |
| Client | `GET /client/training/categories` | `client.training.read` | Active categories only |

### Extended Courses & Lifecycle
Existing `GET /admin/courses`, `POST /admin/courses`, `PATCH /admin/courses/:courseId`, and `GET /client/training/courses` preserve all previous fields and accept optional `code`, `categoryId`, `courseType` (`mandatory|professional_development|compliance|induction|general`), `isMandatory`, `difficultyLevel` (`beginner|intermediate|advanced|all_levels`), and `prerequisiteCourseId` (plus list filters `categoryId`, `courseType`, `isMandatory`, `difficultyLevel`).

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/courses/:courseId` | `training.course.read` | Course detail + `modules[]` (nested `lessons[]`, `materials[]`) + `quizzes[]` summary |
| Staff | `POST /admin/courses/:courseId/publish` | `training.course.manage` | Transitions to `status: "active"` and sets `publishedAt` |
| Staff | `POST /admin/courses/:courseId/unpublish` | `training.course.manage` | Transitions to `status: "draft"` |
| Staff | `POST /admin/courses/:courseId/archive` | `training.course.manage` | Transitions to `status: "archived"`, sets `archivedAt`; preserves all historical records |
| Client | `GET /client/training/courses/:courseId` | `client.training.read` | Published (`active`) courses only (`404` otherwise); published/active modules/lessons, org-safe shared materials, active quizzes without answer keys |

### Modules, Lessons & Learning Materials
External URLs (`externalUrl`) must use `http://` or `https://`. Private file materials reuse Developer 3's `documentService.upload` and `storage.js` (zero duplicate storage engine, full AV scan/quarantine, no `storageKey` exposed). Document-linked lesson materials record the owning `organisationId` and are strictly isolated per tenant.

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/courses/:courseId/modules` | `training.course.read` | Modules with nested lessons & materials |
| Staff | `POST /admin/courses/:courseId/modules` | `training.course.manage` | `{ title, description?, sortOrder?, isPublished?, isActive? }` → `201` |
| Staff | `PATCH /admin/courses/:courseId/modules/:moduleId` | `training.course.manage` | Partial update |
| Staff | `PUT /admin/courses/:courseId/modules/reorder` | `training.course.manage` | `{ moduleIds: [uuid...] }` |
| Staff | `POST /admin/courses/:courseId/modules/:moduleId/lessons` | `training.course.manage` | `{ title, description?, contentType, textContent?, externalUrl?, durationMinutes?, sortOrder?, isPublished?, isActive? }` → `201` |
| Staff | `PATCH /admin/courses/:courseId/lessons/:lessonId` | `training.course.manage` | Partial update |
| Staff | `PUT /admin/courses/:courseId/modules/:moduleId/lessons/reorder` | `training.course.manage` | `{ lessonIds: [uuid...] }` |
| Staff | `POST /admin/courses/:courseId/lessons/:lessonId/materials` | `training.course.manage` | Link existing `documentId` (org-scoped) or `externalUrl`/`text` → `201` |
| Staff | `POST /admin/courses/:courseId/lessons/:lessonId/materials/upload` | `training.course.manage`, `document.write` | Multipart `file` + `{ organisationId, title?, description?, materialType?, visibility?, sortOrder? }` (`uploadRateLimit` applied) → `201` |
| Staff | `PATCH /admin/courses/:courseId/lessons/:lessonId/materials/:materialId` | `training.course.manage` | Partial update |
| Staff | `GET /admin/courses/:courseId/lessons/:lessonId/materials/:materialId/download` | `training.course.read` | Streams private doc with `attachment`, `nosniff`, `sandbox` CSP, `private, no-store` |
| Client | `GET /client/training/courses/:courseId/lessons/:lessonId` | `client.training.read` | Published/active course, module & lesson only; org-safe shared materials |
| Client | `GET /client/training/courses/:courseId/lessons/:lessonId/materials/:materialId/download` | `client.training.read` | Published/active lesson + active shared material in caller's org only (`404` otherwise); honours `REQUIRE_CLEAN_SCAN` |

### Online Quiz Engine
Question types: `single_choice`, `multiple_choice`, `true_false`, `short_answer`. Correct answers (`isCorrect`) and `explanation` are **never** exposed to learners or non-managing staff before submission. Short-answer questions transition attempts to `pending_manual_review` (`percentage: null`, `passed: null`).

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/courses/:courseId/quizzes` | `training.course.read` | List quizzes with `questionCount` and `totalMarks` |
| Staff | `POST /admin/courses/:courseId/quizzes` | `training.course.manage` | `{ title, description?, lessonId?, passingPercentage?, maxAttempts?, timeLimitMinutes?, shuffleQuestions?, showResultsImmediately?, showCorrectAnswersAfterSubmit?, status? }` → `201` |
| Staff | `GET /admin/quizzes/:quizId` | `training.course.read` | Includes `isCorrect`/`explanation` **only** for `training.course.manage` |
| Staff | `PATCH /admin/quizzes/:quizId` | `training.course.manage` | Update config & status (`draft|active|archived`) |
| Staff | `POST /admin/quizzes/:quizId/questions` | `training.course.manage` | `{ questionText, questionType, marks?, sortOrder?, explanation?, isActive?, options? }` → `201` |
| Staff | `PATCH /admin/quizzes/:quizId/questions/:questionId` | `training.course.manage` | Changing type/options after answers exist returns `409` |
| Staff | `PUT /admin/quizzes/:quizId/questions/reorder` | `training.course.manage` | `{ questionIds: [uuid...] }` |
| Staff | `GET /admin/quizzes/:quizId/attempts?organisationId=&userId=&status=&page=&pageSize=` | `training.compliance.read` | Scoped by `orgScope` |
| Client | `GET /client/training/courses/:courseId/quizzes` | `client.training.read` | Active quizzes on published courses |
| Client | `GET /client/training/quizzes/:quizId` | `client.training.read` | Learner-safe quiz + active questions/options (no answer keys) + `attemptsUsed`/`attemptsRemaining` |
| Client | `POST /client/training/quizzes/:quizId/attempts` | `client.training.self.complete` | `{ idempotencyKey? }` → `201` (or `200` on matching idempotency key); serialized per user for `maxAttempts` |
| Client | `POST /client/training/quiz-attempts/:attemptId/submit` | `client.training.self.complete` | `{ answers: [{ questionId, selectedOptionIds?, textAnswer? }] }`; server-side grading, timer check, duplicate/race lock |
| Client | `GET /client/training/quiz-attempts/:attemptId` | `client.training.self.read` | Caller's own attempt in own org only (`404` otherwise); respects result/answer visibility flags |
| Client | `GET /client/training/quizzes/:quizId/attempts` | `client.training.self.read` | Caller's own attempt history (preserved even if course/quiz archived) |
| Client | `GET /client/training/my-quiz-attempts` | `client.training.self.read` | Paginated history across all caller attempts |

## LMS Structure, Safe Deletion, Manual Grading & Protected Playback (D1-MP9)

Builds on the D1-MP5 LMS. Uses existing permissions only (no change to `ROLE_PERMISSIONS.md`). All responses keep the existing D1-MP5 shapes; the items below are additions.

**Lesson types:** `contentType` accepts `video`, `pdf`, `document`, `text`, `external_link` and, new in D1-MP9, `quiz` (a lesson whose content is a quiz linked through `lessonId`). `quiz` is **not** a material type: `materialType` on material link/update stays `video|pdf|document|text|external_link` (`422` otherwise).

**Material URL rule:** a material cannot carry both `documentId` and `externalUrl` (`422`), and a document-backed (private) material can never be given an `externalUrl` later (`422`). Private files are only reachable through the authenticated download or a playback token.

| Area | Method & path | Permission | Notes |
|---|---|---|---|
| Staff | `PATCH /admin/courses/:courseId/lessons/:lessonId` | `training.course.manage` | Now also accepts `moduleId` to move the lesson to another module **of the same course** (`404` for a module of another course) |
| Staff | `DELETE /admin/courses/:courseId/modules/:moduleId` | `training.course.manage` | `409` while the module has lessons → `200 { data: { id, deleted: true } }` |
| Staff | `DELETE /admin/courses/:courseId/lessons/:lessonId` | `training.course.manage` | `409` while the lesson has materials or linked quizzes |
| Staff | `DELETE /admin/courses/:courseId/lessons/:lessonId/materials/:materialId` | `training.course.manage` | Removes the lesson link only; a linked document is kept in the document store |
| Staff | `DELETE /admin/quizzes/:quizId` | `training.course.manage` | `409` once any learner attempt exists (archive instead); otherwise deletes the quiz with its questions and options |
| Staff | `DELETE /admin/quizzes/:quizId/questions/:questionId` | `training.course.manage` | `409` if learners answered it or an attempt is in progress (deactivate instead) |
| Staff | `POST /admin/quiz-attempts/:attemptId/grade` | `training.certificate.issue` (super_admin, admin, trainer) | `{ grades: [{ questionId, awardedMarks }] }` for every `short_answer` answer of an attempt in `pending_manual_review`. `422` for missing, duplicate, unknown or auto-graded questions, or marks above the question's maximum. `404` outside the caller's organisation scope; `409` if not awaiting review (grading is final). Returns `{ id, organisationId, quizId, courseId, userId, attemptNumber, status: "submitted", submittedAt, awardedMarks, totalMarks, percentage, passed }`. A passing course-level attempt issues the e-learning certificate exactly like an auto-graded pass |
| Client | `POST /client/training/courses/:courseId/lessons/:lessonId/materials/:materialId/playback-token` | `client.training.read` | Same access rules as the client download (`404` otherwise). → `201 { data: { url: "/api/consulting/playback/<token>", expiresInSeconds, expiresAt } }` |
| Public (token) | `GET /api/consulting/playback/:token` | the token | Streams the material. No `Authorization` header needed (for `<video>`/`<audio>`/viewers). Token: HS256, audience `beaumont-lms-playback`, bound to one learner, organisation and material, lifetime `LMS_PLAYBACK_TOKEN_TTL_SECONDS` (default 300, 60–3600). Re-checked on every request: user active, same organisation, unchanged session version (logout/password change revokes it), permission held, lesson/module/course still published, document still shared. Invalid/expired/tampered → `401`; malformed → `422`; access lost → `404`. Session tokens are not accepted here, and playback tokens are not accepted as sessions |

**Byte ranges (both the authenticated material downloads and playback):** responses include `Accept-Ranges: bytes`. A single `Range: bytes=a-b`, `bytes=a-` or `bytes=-n` returns `206` with `Content-Range: bytes a-b/size`. A range starting beyond the end returns `416` with `Content-Range: bytes */size`. Multiple ranges, other units or invalid ranges are ignored (full `200`). Without a `Range` header the response is unchanged. Headers stay `attachment`, `nosniff`, `sandbox` CSP and `private, no-store`; playback adds `Referrer-Policy: no-referrer`. One `document.downloaded` audit entry is written per full request or per first range (`start = 0`), not for every seek.

**Video upload:** the document pipeline accepts document types only (no `mp4`/`webm`). Video lessons can use `external_link`/`video` materials with an external URL, or private files once video types are approved for the document store (Developer 3 / security decision). Playback and byte ranges already work for any private file type.

## Certificates, Expiry & Renewal Reminders (D1-MP6)

Permissions use existing roles only (no change to `ROLE_PERMISSIONS.md` permissions). Dates are UTC `YYYY-MM-DD`. Timestamps are UTC ISO strings.

**Status** is derived from dates and fields, never stored: `active` (valid, not expiring soon, or non-expiring), `expiring_soon` (expires within `CERTIFICATE_EXPIRING_SOON_DAYS`, inclusive of today), `expired` (expiry date before today), `revoked` (permanent), `superseded` (replaced by a renewal; kept as history). A certificate is valid through its expiry date.

**Certificate DTO:** `id, certificateNumber, courseId, courseTitle, organisationId, organisationName, holderName, source (session|elearning), status, issuedAt, completedAt, expiresOn (null = does not expire), daysUntilExpiry, isCurrent, supersededByCertificateId, revokedAt`. Learner responses add `verificationCode`. Staff responses add `revokeReason`. Responses never include storage keys, document paths or internal document IDs.

| Who | Method & Path | Permission | Notes |
|---|---|---|---|
| Client | `GET /client/training/certificates` | `client.training.read` | Existing endpoint. Now includes e-learning certificates and `expiresOn`/`status`. Learners see only their own. |
| Client | `GET /client/training/certificates/:certificateId` | `client.training.certificates.self.read` | Own certificate only (`404` otherwise). |
| Client | `GET /client/training/certificates/:certificateId/download` | `client.training.certificates.self.read` | `application/pdf`, `attachment`, `no-store`. Built in memory; nothing stored. `409` if revoked. |
| Client | `GET /client/training/certificates/:certificateId/verification` | `client.training.certificates.self.read` | `{ verificationCode, status, verifyPath }` |
| Client | `GET /client/training/courses/:courseId/certificate-history` | `client.training.certificates.self.read` | Own certificates for one course, oldest first, including superseded and revoked rows. |
| Client | `GET /client/training/renewals` | `client.training.certificates.self.read` | Own current certificates that are `expiring_soon` or `expired`. |
| Client | `GET /client/training/compliance/certificates` | `client.training.compliance.read` | Organisation-wide list (paginated). `client_manager` is `403` (project-restricted). |
| Client | `GET /client/training/compliance/summary` | `client.training.compliance.read` | Totals and per-course breakdown. `client_manager` is `403`. |
| Staff | `GET /admin/training-compliance/certificates` | `training.compliance.read` | Filters: `organisationId, courseId, userId, status, expiryFrom, expiryTo` (`YYYY-MM-DD`), `page, pageSize`. Scope: assigned organisations for consultant/trainer. |
| Staff | `GET /admin/training-compliance/summary` | `training.compliance.read` | `{ asOf, expiringSoonDays, totals: {active, expiringSoon, expired, revoked, superseded, outstandingRenewals}, byCourse[] }`. Same filters (except `status`). |
| Staff | `GET /admin/certificates/:certificateId` | `training.compliance.read` | Scoped; `404` outside scope. |
| Staff | `POST /admin/certificates/:certificateId/revoke` | `training.course.manage` (super_admin, admin) | Body `{ reason }` (3–500 chars). Revoked is final. Cancels pending reminders. `409` if already revoked. |
| Public | `GET /verify/certificates/:code` | none (global API rate limit) | Returns only `{ valid, status, certificateNumber, holderName, courseTitle, issuedAt, expiresOn }`. Malformed code `422`; unknown code `404`. |

**Course field:** `certificateValidityMonths` (1–600, nullable) on `POST/PATCH /admin/courses`. `null` = non-expiring. Expiry = issue date + N calendar months (month end clamped, leap years handled).

**Issuance rules:**
- *E-learning:* a passed attempt on a course-level quiz (`lessonId` null) of an **active** course issues one certificate. A lesson-level quiz never does. Idempotent: one certificate per attempt, and no new certificate while the current one is active and not expiring soon.
- *Session:* the existing `POST /admin/training-bookings/:bookingId/certificate` now also records learner, course, completion and expiry.
- *Renewal:* when the learner's current certificate is expiring soon or expired and they pass again (or a new session certificate is issued), the new certificate supersedes the old one. The old row stays as history, and its pending reminders are cancelled.

**Reminder job:** `node src/scripts/certificate-reminders.js` (daily cron). Recipients: the learner (`recipientRole: learner`) and organisation client admins, directors and training coordinators (`manager`). Notification types: `training.certificate_expiring` (before expiry), `training.certificate_expired` (on expiry day), `training.renewal_overdue` (follow-up after expiry), `training.certificate_issued`, `training.certificate_renewed`, `training.certificate_revoked`. In-app first, then email through the existing mail module when `NOTIFICATION_EMAIL_TYPES` enables the type. Email is recorded as `sent` only if the transport resolved. Duplicate prevention: unique `(certificate, recipient, offset, expiry date)`.

## Manager Reports, Compliance & Security Hardening (D1-MP7)

Reuses existing endpoints `GET /admin/reports/:type` and `GET /client/reports/:type` with existing permissions (`ROLE_PERMISSIONS.md` unchanged). Formats: `json` (default), `csv`, `xlsx`, `pdf`.

**New report types (additive; existing 7 reports preserved verbatim):**

| Type | Staff permission | Client permission | Notes |
|---|---|---|---|
| `organisation-compliance` | `report.read` | `client.reports.read` | Org status + project/deliverable/action totals; training & certificate counts included **only** when caller also holds `report.training.read` / `client.reports.training.read` and is not project-restricted (`client_manager` gets `null` training/cert fields and `trainingIncluded: false`). |
| `training-assessments` | `report.training.read` | `client.reports.training.read` | Real D1-MP5 LMS quiz attempt records (`ct_quiz_attempts` / `ct_quizzes` / `ct_courses`). No invented lesson-completion or enrolment data. Excludes answer keys, `questionOrderJson`, `idempotencyKey`, and learner emails. |
| `certificate-compliance` | `report.training.read` | `client.reports.training.read` | Unified D1-MP6 lifecycle report covering both `session` and `elearning` certificates with derived `status` (`active|expiring_soon|expired|revoked|superseded`), `source`, `isCurrent`, `expiresOn`, `daysUntilExpiry`, `revokedAt`, `supersededAt`. Excludes `verificationCode`, `revokeReason`, internal storage paths, and learner emails. Trainers see own session certificates plus assigned-org e-learning certificates (never another trainer's session certs or unassigned orgs). |

**Existing report compatibility:**
- `training-certificates` intentionally retains its legacy **session-only** semantics (`summary.scope: "session_only"`); use `certificate-compliance` for unified `session` + `elearning` reporting.
- `client-activity` remains restricted to `super_admin` and `consultant` (`report.activity.read`); `admin`, `trainer`, and all client roles receive `403`.
- `outstanding-actions` adds `assigneeType` (`staff|client|""`) to each row.
- JSON responses add a `summary` object computed from the exact same scoped filter (`data`, `meta`, `summary`, `report`).

**Optional validated filters (all validated per report type; unsupported combinations return `422`):**
- `organisationId` (UUID — staff only; rejected with `422` on `/client/reports/*` via `.strict()`, `404` when out of scope for consultant/trainer)
- `from`, `to` (`YYYY-MM-DD`, `from <= to`, UTC day bounds)
- `projectId` (UUID — `project-progress`, `deliverables`, `outstanding-actions`)
- `courseId` (UUID — `training-attendance`, `training-certificates`, `training-assessments`, `certificate-compliance`)
- `userId` (UUID — `project-progress`, `outstanding-actions`, `training-attendance`, `training-certificates`, `training-assessments`, `certificate-compliance`)
- `status` (enum validated per report type)
- `source` (`session|elearning` — `certificate-compliance` only)
- `overdue` (`true|false` — `deliverables`, `outstanding-actions`)
- `assigneeType` (`staff|client` — `outstanding-actions` only)
- `expiringWithinDays` (`0..365` — `certificate-compliance` only; current non-revoked/non-superseded certs expiring between today and today + N UTC days)
- `passed` (`true|false` — `training-assessments` only)

**Export & attachment security headers:**
- `csv`, `xlsx`, and `pdf` exports stream directly with `Cache-Control: no-store`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `X-Export-Truncated: true|false`, and `X-Export-Limit: 10000`.
- `csv` and `xlsx` prefix values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with `'`.
- `GET /client/training/certificates/:certificateId/download` now also sets `Content-Security-Policy: default-src 'none'; sandbox`.

## Training Assignments, Compliance & Certificate Expiry (D1-MP10)

For Developer 2 (D2-MP9 / D2-MP10). Builds on D1-MP5, D1-MP6 and D1-MP9, and changes none of their responses. It uses existing permissions only, so `ROLE_PERMISSIONS.md` is unchanged:
- Staff:
  - `training.assign` (super_admin, admin, trainer) to create, update and cancel.
  - `training.compliance.read` (super_admin, admin, consultant, trainer) to read.
- Client:
  - `client.training.assign` (client_admin, client_director, client_training_coordinator).
  - `client.training.compliance.read` (the same roles plus client_manager). The organisation-wide manager views below return **`403` for project-restricted `client_manager`**, the same rule as the D1-MP6 compliance views.
- Learners (every client role): `client.training.self.read` and `client.training.self.complete`, for their own records only.

Formats and scope:
- Dates are UTC `YYYY-MM-DD`. Timestamps are UTC ISO strings.
- Staff see the organisations they are assigned to; admins see all. Client routes always use the session's organisation and reject an `organisationId` parameter with `422`.
- Anything outside the caller's scope returns `404`, so its existence is never confirmed.

**Pagination:** `page` (default 1) and `pageSize` (1–100, default 25; history defaults to 50). Responses are `{ data: [...], meta: { page, pageSize, total, asOf? } }`. `asOf` is the UTC date used for the derived statuses.

**Errors:** all errors are `{ error: { code, message, details? } }`.

| Status | Meaning |
|---|---|
| `401` | Not signed in. |
| `403` | Missing permission, or a project-restricted manager. |
| `404` | Not found or outside scope. |
| `409` | State conflict: course not active, organisation archived, assignment not open, already cancelled, completed assignment cancelled, or a lesson with learner progress deleted. |
| `422` | Validation error, with `details: [{ field, message }]`. |

### Assignment statuses and progress

Statuses are derived from stored evidence and never accepted from the client.

| `status` | Meaning |
|---|---|
| `not_started` | Open, nothing recorded yet. |
| `in_progress` | Open, and the learner has recorded lesson progress, started an assessment attempt, or been booked on a session of the course. |
| `overdue` | Open, and `dueDate` is before today (UTC). It is derived and not stored: `progressStatus` keeps the stored value (`not_started`/`in_progress`). |
| `completed` | Final. |
| `cancelled` | Final. History is kept. |

**Completion** is the first rule that applies:
1. `existing_certificate`: before the assignment, the learner already held a current certificate for the course that is valid and not yet due for renewal (MP6 `active`).
2. `certificate`: a session certificate was issued after the assignment.
3. `elearning`: every published lesson of the course is completed (quiz-type lessons are represented by their quizzes), and every active course-level or lesson-level assessment that has questions is passed.
4. `session`: for a course with no e-learning content, an attended session.

**How progress is measured:**
- Opening or viewing a course or lesson never changes progress.
- Lesson completion is the learner's explicit confirmation through the lesson-progress endpoint.
- Assessment results are always server-graded.
- `progressPercent` is `floor(completed items / required items × 100)`, and 100 once completed. It is `null` only before the first evaluation.

**Renewals:** evidence must be newer than the learner's previous certificate for the course. Without one, it must fall within the course validity period. `validUntil` is the linked certificate's expiry date, or the completion date plus the course's `certificateValidityMonths` (`null` for a course that does not expire). `completionLapsed` is `true` when `validUntil` has passed and no valid certificate replaced it.

**Duplicates:** one open assignment per learner and course. A second request skips that learner with `already_assigned`. Concurrent requests are serialised. After a completion or cancellation, the learner can be assigned again.

**Assignment DTO:**

```
id, organisationId, organisationName,
course { id, title, courseType, isMandatoryCourse, certificateValidityMonths, status },
learner { id, fullName, email, status }        // learner views: { id, fullName } only
assignedBy { id, fullName } | null,
assignmentType: mandatory|optional, priority: low|normal|high|urgent, instructions | null,
assignedAt, assignmentDate, dueDate | null,
status, progressStatus, isOverdue, daysUntilDue | null,
progressPercent | null, progressCheckedAt, startedAt, completedAt,
completionSource: elearning|session|certificate|existing_certificate | null,
completionCertificateId | null, validUntil | null, completionLapsed,
cancelledAt, createdAt, updatedAt
// manager views only: cancelledBy { id, fullName } | null, cancelReason | null
```

The detail responses add three fields:
- `progress`: the live evaluation below. Open assignments only; otherwise `null`.
- `history`: an array of events.
- `reminders`: the reminder rows, in manager views only.

```
progress: { courseId, courseTitle, courseStatus, completionMethod: elearning|session, evidenceSince | null,
  requiredItems, completedItems, progressPercent, started, complete,
  completion { source, certificateId, evidenceAt, validUntil } | null,
  lessons { required, completed, items: [{ lessonId, title, contentType, completed, completedAt, started }] },
  assessments { required, passed, items: [{ quizId, title, lessonId, passed, passedAt, awaitingGrading, started }] },
  sessions { attended, attendedAt, booked },
  currentCertificate { id, status, issuedAt, expiresOn } | null }
event: { id, eventType: created|updated|started|completed|cancelled, fromStatus, toStatus,
  actor { id, fullName } | null, details | null, createdAt }
  // updated.details = { changes: { dueDate: { from, to }, priority: {...}, ..., instructions: { changed: true } } }
reminder: { id, recipient { id, fullName, role: learner|manager }, offsetDays, dueDate, runDate, notificationType,
  status: processing|sent|failed|cancelled, inAppCreated,
  emailStatus: not_enabled|no_address|sent|failed|opted_out | null, attempts, processedAt, createdAt }
```

### Endpoints

All endpoints below require `Authorization: Bearer <token>`.
- **Scope & access restrictions:** Staff (`consultant`, `trainer`) are scoped to their assigned organisations (`404` outside scope). Client manager/compliance views (`/client/training/assignments*`, `/client/training/compliance/*`) are restricted to the caller's organisation and return `403 FORBIDDEN` for project-restricted `client_manager` users (`denyProjectScoped`). Client endpoints reject `organisationId` (`422`).
- **Common errors:** `401` unauthenticated; `403` missing permission or `client_manager` on org-wide compliance; `404` unknown or out-of-scope `orgId`/`assignmentId`/`userId`/`courseId`/`lessonId`; `422` validation errors (invalid UUID, invalid date range `dueFrom > dueTo`, unknown query/body fields).

| Who | Method & path | Permission | Request → response |
|---|---|---|---|
| Staff | `POST /admin/organisations/:orgId/training-assignments` | `training.assign` | See **Create** below. → `201`. |
| Staff | `GET /admin/training-assignments` | `training.compliance.read` | List filters (below) plus `organisationId`. → `{ data: [Assignment], meta }` |
| Staff | `GET /admin/training-assignments/:assignmentId` | `training.compliance.read` | → `{ data: AssignmentDetail }` (open assignments are re-evaluated first) |
| Staff | `GET /admin/training-assignments/:assignmentId/history` | `training.compliance.read` | `page`, `pageSize` → `{ data: [Event], meta }` (oldest first) |
| Staff | `PATCH /admin/training-assignments/:assignmentId` | `training.assign` | See **Update**. → `{ data: AssignmentDetail }`. `409` unless open. |
| Staff | `POST /admin/training-assignments/:assignmentId/cancel` | `training.assign` | `{ reason }` (3–500 characters) → `{ data: AssignmentDetail }`. `409` if already cancelled or completed. |
| Staff | `GET /admin/training-compliance/overview` | `training.compliance.read` | `organisationId?`, `courseId?` → `{ data: Overview }` |
| Staff | `GET /admin/training-compliance/learners` | `training.compliance.read` | `organisationId?`, `courseId?`, `status?` (`compliant`/`outstanding`/`no_mandatory_training`), `search?`, paging → `{ data: [LearnerRow], meta }`. Outstanding learners first. |
| Staff | `GET /admin/training-compliance/learners/:userId` | `training.compliance.read` | → `{ data: LearnerRecord }` |
| Staff | `GET /admin/training-compliance/courses` | `training.compliance.read` | `organisationId?`, `courseId?`, paging → `{ data: [CourseRow], meta }` |
| Staff | `GET /admin/training-compliance/certificate-expiry` | `training.compliance.read` | See the **Certificate expiry** filters → `{ data: [CertificateExpiry], meta: { …, expiringSoonDays } }` |
| Staff | `GET /admin/training-compliance/reminders` | `training.compliance.read` | `organisationId?`, `kind?` (`assignment`/`certificate`), `status?` (`processing`/`sent`/`failed`/`cancelled`), `assignmentId?`, `certificateId?`, `from?`, `to?` (created date), paging → `{ data: [ReminderLogRow], meta }` |
| Client manager | `POST /client/training/assignments` | `client.training.assign` | Same body as staff. The organisation is the caller's. → `201` |
| Client manager | `GET /client/training/assignments`, `GET /client/training/assignments/:id`, `GET /client/training/assignments/:id/history` | `client.training.compliance.read` | Same as staff, without `organisationId` |
| Client manager | `PATCH /client/training/assignments/:id`, `POST /client/training/assignments/:id/cancel` | `client.training.assign` | Same as staff |
| Client manager | `GET /client/training/compliance/overview`, `/learners`, `/learners/:userId`, `/courses`, `/certificate-expiry`, `/reminders` | `client.training.compliance.read` | Same as staff, without `organisationId` |
| Learner | `GET /client/training/my-dashboard` | `client.training.self.read` | → `{ data: LearnerDashboard }` |
| Learner | `GET /client/training/my-assignments` | `client.training.self.read` | `courseId?`, `status?`, `assignmentType?`, `dueFrom?`, `dueTo?`, `sort` (`due_date`/`assigned_at`/`course`/`priority`), `order`, paging → own assignments only, learner view |
| Learner | `GET /client/training/my-assignments/:assignmentId` | `client.training.self.read` | Own assignment only (`404` otherwise). Learner view: no email, no cancel reason or canceller, no reminder log. |
| Learner | `GET /client/training/courses/:courseId/progress` | `client.training.self.read` | → `{ data: { ...progress, assignmentId } }`. `assignmentId` is the open assignment, or `null`. `404` if the course is not active. |
| Learner | `POST /client/training/courses/:courseId/lessons/:lessonId/progress` | `client.training.self.complete` | See **Lesson progress** below. |

**Lesson progress:** the body is `{ status: "in_progress" | "completed" }`.
- Call `in_progress` when the learner opens a lesson and `completed` when they finish it.
- Completing again refreshes the completion date, which counts as renewal evidence.
- A completed lesson is never downgraded.
- → `200 { data: course progress }`. `404` if the lesson is not published or not part of the course.

**Create body:**

```
{ courseId, userIds?: [uuid] (1–500) | allEligibleMembers?: true, memberRoles?: [clientRole] (only with allEligibleMembers),
  assignmentType?: mandatory (default) | optional, priority?: normal (default) | low | high | urgent,
  assignmentDate?: YYYY-MM-DD (default today, within one year), dueDate?: YYYY-MM-DD (not in the past, ≥ assignmentDate),
  instructions?: string (≤ 5000) }
→ 201 { data: { created: [Assignment], skipped: [{ userId, reason: already_assigned | not_eligible }],
               summary: { requested, created, skipped, alreadyCompleted } } }
```

**Who can be assigned:** active client users who are members of the organisation in a role that can complete training (every client role by default). Staff accounts, other organisations and unknown ids are skipped with `not_eligible`, and existence is never confirmed. `allEligibleMembers` is limited to 1000 learners; above that the request is `422`, so narrow `memberRoles` or send `userIds` in batches.

**Errors on create:**
- Course not found: `422`.
- Course not `active`: `409`.
- Archived organisation: `409`.
- Both `userIds` and `allEligibleMembers`, or neither: `422`.

**Update body:** `{ assignmentType?, priority?, assignmentDate?, dueDate? (null clears it), instructions? (null clears it) }`. At least one field is required, and unknown fields return `422`.
- A changed due date cancels pending reminders for the old date, starts a new reminder cycle and notifies the learner.
- A request that changes nothing records no event.

**List filters** (manager lists):
- Filters: `courseId`, `userId`, `status` (`not_started`/`in_progress`/`overdue`/`completed`/`cancelled`/`open`), `assignmentType`, `priority`, `dueFrom`/`dueTo`, `assignedFrom`/`assignedTo`.
- `search`: learner name or email, or course title; 1–100 characters; the input is escaped.
- Sorting: `sort` is `due_date` (default), `assigned_at`, `learner`, `course` or `priority`, with `order` `asc` (default) or `desc`.
- `open` means not started or in progress, including overdue.

### Compliance calculation

- **Applicable mandatory assignments:** for each active learner who is still a member of the organisation, the latest mandatory assignment that is not cancelled, per course. Older assignments are history, so a renewal never counts twice. Cancelled and optional assignments are never applicable.
- **Each applicable assignment has exactly one state:**
  - `completed`: completed and still valid.
  - `expired`: completed, but its validity ended and no valid certificate replaced it.
  - `overdue`
  - `in_progress`
  - `not_started`
- **`compliancePercentage`** = completed (including expired) ÷ applicable × 100, rounded to 2 decimals. This is the MP10 formula. It is **`null` when applicable is 0**.
- **`currentCompliancePercentage`** = completed and still valid ÷ applicable × 100, also `null` at 0.
- **`pending`** = in progress + not started. Overdue is counted separately.
- **A learner is fully compliant** when every applicable mandatory assignment is completed and still valid.

```
Overview: { asOf, expiringSoonDays, filters { organisationId, courseId },
  mandatory { applicable, completed, completedValid, expired, pending, inProgress, notStarted, overdue,
              compliancePercentage, currentCompliancePercentage },
  learners { withMandatoryTraining, fullyCompliant, outstanding },
  optional { open, completed },
  certificates { valid, expiringSoon, expired, renewalPending } }       // current certificates of active learners
LearnerRow: { learner { id, fullName, email, role }, organisationId, organisationName,
  complianceStatus: compliant|outstanding|no_mandatory_training,
  mandatory { applicable, completed, completedValid, expired, overdue, inProgress, notStarted,
              compliancePercentage, currentCompliancePercentage },
  nextDueDate | null, certificates { expired, expiringSoon } }
LearnerRecord: LearnerRow + { asOf, assignments: [Assignment] (newest 100), assignmentsTotal,
                              certificates: [CertificateExpiry] (100), certificatesTotal }
CourseRow: { course { id, title, courseType, certificateValidityMonths }, applicable, completed, completedValid, expired,
             pending, inProgress, notStarted, overdue, compliancePercentage, currentCompliancePercentage }
```

### Certificate expiry (MP10 vocabulary)

`expiryStatus` is derived and never stored:

| Value | Meaning |
|---|---|
| `valid` | Not expiring soon, or a certificate that never expires. |
| `expiring_soon` | Expires within `CERTIFICATE_EXPIRING_SOON_DAYS` (inclusive of today). |
| `expired` | Past its expiry date. |
| `renewal_pending` | Expiring soon or expired, **and** the learner has an open assignment for the course. |
| `renewed` | Superseded by a newer certificate for the course. |
| `revoked` | Revoked. |

`lifecycleStatus` keeps the D1-MP6 status (`active`/`expiring_soon`/`expired`/`revoked`/`superseded`). Expiry dates are calculated on the server when a certificate is issued. A historical certificate without an expiry date keeps `expiresOn: null`, because the backend never invents one.

```
CertificateExpiry: { id, certificateNumber, organisationId, organisationName, learner { id, fullName }, course { id, title },
  source: session|elearning, expiryStatus, lifecycleStatus, isCurrent, issuedAt, issueDate, expiresOn | null,
  validityMonths | null, renewalOpensOn | null (expiry − expiringSoonDays), renewalDueOn | null (= expiresOn),
  daysUntilExpiry | null, renewalRequirement: pass_course_assessment|attend_training_session|none_non_expiring,
  renewalAssignmentId | null, renewedByCertificateId | null, revokedAt | null }
```

The filters are `organisationId?` (staff only), `courseId?`, `userId?`, `expiryStatus?`, `expiresFrom?`/`expiresTo?` and `currentOnly?` (`true`/`false`; `true` excludes renewed and revoked certificates). Results are sorted soonest expiry first, and certificates that never expire come last.

### Learner dashboard

```
{ asOf, expiringSoonDays,
  assignments { notStarted, inProgress, overdue, completed, cancelled, mandatoryOutstanding },
  compliance { ...same totals as Overview.mandatory, for this learner },
  upcomingDeadlines: [Assignment]     // up to 5, open and NOT overdue, soonest due first
  overdueAssignments: [Assignment]    // up to 20
  certificates { valid, expiringSoon, expired, renewalPending },
  renewalsDue: [CertificateExpiry] }  // current certificates expiring soon, expired or renewal pending
```

### Reminders, notifications and email

**Daily job:** run `node src/scripts/training-assignment-reminders.js` once a day from cron. Each run:
1. Re-evaluates the open assignments that were checked longest ago (`TRAINING_ASSIGNMENT_RECONCILE_BATCH_SIZE`).
2. Sends the deadline reminders and overdue escalations.

D1-MP11 runs the same code as two registered jobs:
- `mandatory_training_reminders`: step 1, plus the reminders before and on the due day.
- `overdue_training_notifications`: step 1, plus the overdue reminders and escalations.

They run inside the server only when `CRON_ENABLED=1` (off by default), or through `node src/scripts/run-jobs.js`. Running the script and the jobs together is safe, because the reminder rows prevent duplicates.

**Timing:**
- Reminders go out `TRAINING_ASSIGNMENT_REMINDER_OFFSETS_DAYS` days before the due date (default `14,7,1,0`; `0` is the due day).
- Overdue reminders go out `TRAINING_ASSIGNMENT_OVERDUE_ESCALATION_DAYS` days after the due date (default `1,7,14`; `0` disables them).
- Missed days are not caught up.

**Recipients:**
- The learner gets every reminder.
- For **mandatory** assignments that are overdue, the escalation also goes to the organisation's client admins, directors and training coordinators (never project-restricted managers), and to the person who assigned the training while they still have access.
- Optional assignments are never escalated.

**Delivery:**
- One reminder row per assignment, recipient, offset and due date, so repeated or parallel runs never duplicate anything.
- The in-app notification is created once.
- Since D1-MP11, emails go through the tracked email-delivery ledger and its templates (see the D1-MP11 section). The outcome is still recorded on the reminder as `emailStatus`:
  - `not_enabled`: the type is not in `NOTIFICATION_EMAIL_TYPES`.
  - `opted_out`: the user turned the type off in `/me/preferences`.
  - `no_address`
  - `sent`: the mail transport accepted it. This is not a delivery receipt.
  - `failed`: not sent yet. The D1-MP11 `email_delivery_retry` job re-sends it with backoff and then marks the reminder `sent`. Later reminder runs re-check the delivery but never send a duplicate, and the in-app notification is never repeated. If only the standalone script is scheduled, failed emails are not retried, so schedule the D1-MP11 jobs as well.

Completed, cancelled and closed assignments are never reminded. A changed due date starts a new cycle. D1-MP6 certificate reminders now also record `opted_out`.

**New notification types:** the link is always `/training`. In-app titles are generic, with no course or learner names; the D1-MP11 email templates add the course title and the recipient's name to the email body.

| Type | Sent when |
|---|---|
| `training.assignment_created` | Assigned. |
| `training.assignment_updated` | The due date changed. |
| `training.assignment_cancelled` | The assignment was cancelled. |
| `training.assignment_due_soon` | Before the due date. |
| `training.assignment_due` | On the due day. |
| `training.assignment_overdue` | The learner, after the due date. |
| `training.assignment_overdue_escalation` | Managers. |

> **Frontend:** Developer 2 added these 7 types to `NOTIFICATION_TYPES` in `frontend/src/constants.js` in D2-MP11 (`500feb1`). The D2-MP9 test `frontend NOTIFICATION_TYPES matches backend consulting constants exactly` passes again.

### Reports

There are two new report types, through the existing `GET /admin/reports/:type` and `GET /client/reports/:type`. They support `format=json|csv|xlsx|pdf` with the existing headers and a 10,000-row export limit. Permissions are `report.training.read` for staff and `client.reports.training.read` for clients (client_admin, director, training coordinator; managers and learners get `403`).

| Type | Rows | `status` values | Extra filters | Summary |
|---|---|---|---|---|
| `training-assignments` | Every assignment in scope, with its effective status | `not_started`, `in_progress`, `overdue`, `completed`, `cancelled` | `overdue=true/false`, `courseId`, `userId`, `from`/`to` on the assignment date | `total`, `notStarted`, `inProgress`, `overdue`, `completed`, `cancelled`, `mandatory`, `optional`, `distinctLearners`, `asOf` |
| `training-compliance` | Applicable mandatory assignments, with `complianceState` | `completed`, `expired`, `overdue`, `in_progress`, `not_started` | `courseId`, `userId`, `from`/`to` | Overview mandatory totals, plus `learners`, `learnersFullyCompliant`, `learnersOutstanding`, `asOf` |

## Certificate PDF Generation, Email Delivery Tracking & Cron Jobs (D1-MP11)

Extends D1-MP6 and D1-MP10 additively. No permissions were added to `ROLE_PERMISSIONS.md` / `authorize.js`.

**Certificate DTO additions (safe; never exposes `documentId`, `storageKey` or filesystem paths):**
`issuerName`, `pdfStatus` (`pending|processing|generated|failed`), `pdfAvailable` (boolean), `pdfGeneratedAt`, `pdfAttempts`.

| Who | Method & Path | Permission | Notes |
|---|---|---|---|
| Staff | `GET /admin/certificates/:certificateId/download` | `training.compliance.read` | Org-scoped branded PDF download from private storage (`attachment`, `private, no-store`, `nosniff`, sandbox CSP, audited `certificate.downloaded`, rate-limited). `409` if revoked, `404` outside scope. |
| Staff | `GET /admin/certificates/:certificateId/pdf-status` | `training.compliance.read` | Safe PDF status metadata including `pdfLastError` (sanitised) and `pdfNextRetryAt`. |
| Staff | `POST /admin/certificates/:certificateId/pdf/retry` | `training.certificate.issue` | Regenerates/retries a non-revoked certificate PDF into private storage (rate-limited, audited). `409` if revoked. |
| Client | `GET /client/training/certificates/:certificateId/pdf-status` | `client.training.certificates.self.read` | Own certificate PDF status only (`404` otherwise). |
| Public | `GET /verify/certificates/:code` | none (`verifyLimiter`) | Unchanged minimal 7-field response, now protected by a dedicated rate limiter. |
| Staff | `GET /admin/training-compliance/email-deliveries` | `training.compliance.read` | Paginated `ct_email_deliveries` ledger (recipient emails masked). Filters: `organisationId, status, notificationType, recipientRole, certificateId, assignmentId, courseId, from, to`. |
| Staff | `GET /admin/training-compliance/email-deliveries/failed` | `training.compliance.read` | Monitors `failed` and `retry_scheduled` email deliveries (org-scoped). |
| Staff | `GET /admin/training-compliance/email-deliveries/:deliveryId` | `training.compliance.read` | Single email delivery detail (`404` outside scope). |
| Staff | `POST /admin/training-compliance/email-deliveries/:deliveryId/retry` | `training.course.manage` | Authorised manual retry (rate-limited, audited). `409` if `sent`, `cancelled`, `skipped`, or actively locked. |
| Staff | `GET /admin/training-compliance/notifications-summary` | `training.compliance.read` | Org-scoped counts for `emailDeliveries`, `certificatePdfs`, `certificateReminders`, `assignmentReminders`, and safe `mailConfiguration` status (no credentials). |
| Staff | `GET /admin/training-compliance/jobs` | `training.compliance.read` | Scheduler state, timezone, configured schedules, and DB-backed lock state for all 6 jobs. |
| Staff | `GET /admin/training-compliance/jobs/runs` | `training.compliance.read` | Paginated `ct_job_runs` history (filters: `jobName`, `status`). No PII. |
| Staff | `POST /admin/training-compliance/jobs/:jobName/run` | `settings.write` | Manually triggers one registered job under DB lock (rate-limited, audited). `409` if already running. |
| Client | `GET /client/training/compliance/email-deliveries` | `client.training.compliance.read` | Own organisation only, recipient emails masked. `client_manager` denied (`403`). |
| Client | `GET /client/training/compliance/email-deliveries/failed` | `client.training.compliance.read` | Own organisation failed/retry-scheduled email deliveries. `client_manager` denied (`403`). |
| Client | `GET /client/training/compliance/notifications-summary` | `client.training.compliance.read` | Own organisation summary (excludes server `mailConfiguration`). `client_manager` denied (`403`). |

**Scheduled jobs (DB-locked via `ct_job_locks`, logged in `ct_job_runs`):**
`certificate_expiry_reminders`, `certificate_renewal_reminders` (includes org-scoped manager compliance digest), `mandatory_training_reminders`, `overdue_training_notifications`, `certificate_pdf_retry`, `email_delivery_retry`. Invoked by in-process scheduler when `CRON_ENABLED=1` (graceful shutdown on SIGTERM/SIGINT) or via `node src/scripts/run-jobs.js [jobName|all]`.




## Learning Outcomes (D1-MP13)

Predefined learning outcomes per course (and optionally per course module/unit) plus tenant-isolated learner outcome progress (`not_started` | `in_progress` | `achieved`). Uses existing permissions (`training.course.read`, `training.course.manage`, `training.compliance.read`, `training.assign`, `client.training.read`, `client.training.self.read`, `client.training.self.complete`, `client.training.compliance.read`).

**Outcome DTO:** `{ id, courseId, moduleId | null, moduleTitle | null, code | null, title, description | null, sortOrder, isActive, createdAt, updatedAt }`
**LearnerOutcome DTO:** `OutcomeDTO + { progress: { status: "not_started"|"in_progress"|"achieved", assignmentId | null, notes | null, assessedBy | null, achievedAt | null, updatedAt | null } }`
**Summary DTO:** `{ total, achieved, inProgress, notStarted, incomplete }`

| Who | Method & path | Permission | Request → response |
|---|---|---|---|
| Staff | `GET /admin/courses/:courseId/outcomes?moduleId=&includeInactive=` | `training.course.read` | → `{ data: [OutcomeDTO] }` (`404` if course missing) |
| Staff | `POST /admin/courses/:courseId/outcomes` | `training.course.manage` | `{ title, description?, code?, moduleId?, sortOrder?, isActive? }` → `201 { data: OutcomeDTO }` (`409` duplicate `code`, `404` invalid `moduleId`) |
| Staff | `PATCH /admin/courses/:courseId/outcomes/:outcomeId` | `training.course.manage` | Partial update → `{ data: OutcomeDTO }` |
| Staff | `DELETE /admin/courses/:courseId/outcomes/:outcomeId` | `training.course.manage` | → `{ data: { id, deleted: true } }` (`409` if learner progress exists) |
| Staff | `GET /admin/organisations/:orgId/learners/:userId/outcomes?courseId=&assignmentId=` | `training.compliance.read` | Org-scoped (`404` outside scope) → `{ data: { items: [LearnerOutcomeDTO], summary } }` |
| Staff | `PUT /admin/organisations/:orgId/learners/:userId/outcomes/:outcomeId` | `training.assign` | `{ status, assignmentId?, notes? }` → `{ data: LearnerOutcomeDTO }` (`404` outside scope) |
| Client | `GET /client/training/courses/:courseId/outcomes?moduleId=` | `client.training.read` | Active outcomes on `active` courses only (`404` otherwise) → `{ data: [OutcomeDTO] }` |
| Learner | `GET /client/training/my-outcomes?courseId=&assignmentId=` | `client.training.self.read` | Own outcomes in caller's org only → `{ data: { items: [LearnerOutcomeDTO], summary } }` |
| Learner | `POST /client/training/courses/:courseId/outcomes/:outcomeId/progress` | `client.training.self.complete` | `{ status: "not_started"|"in_progress"|"achieved", assignmentId?, notes? }` → `{ data: LearnerOutcomeDTO }` (unique per org/user/outcome) |
| Client Manager+ | `GET /client/training/compliance/learners/:userId/outcomes?courseId=` | `client.training.compliance.read` | Caller's org only (`403` for `client_manager` & `client_learner`, `404` cross-org user) → `{ data: { items, summary } }` |

## Assignment Submissions & Training Matrix (D1-MP14)

Existing permissions only; `ROLE_PERMISSIONS.md` is unchanged. Migration: `20261225160000_ct_assignment_submissions`. Anything outside the caller's scope is `404`.

### Assignment submissions

A learner uploads one file (and an optional note) for their own assignment. A trainer approves it or requests changes; after changes are requested the learner submits again as the next numbered submission. Files use the secure upload and malware-scan pipeline, are never listed in the shared document library, and follow `REQUIRE_CLEAN_SCAN` on download. **A review does not change course completion or compliance**, which stay based on lessons, quizzes and sessions.

**Submission DTO:** `{ id, organisationId, organisationName, assignmentId, course { id, title }, learner { id, fullName }, submissionNumber, status: "submitted"|"approved"|"changes_requested", note | null, file { name, mimeType, sizeBytes }, submittedAt, isLate, reviewedBy { id, fullName } | null, reviewedAt | null, feedback | null }`

| Who | Method & path | Permission | Request → response |
|---|---|---|---|
| Learner | `GET /client/training/my-assignments/:assignmentId/submissions` | `client.training.self.read` | → `{ data: { items: [Submission], canSubmit, submitBlockedReason \| null } }` |
| Learner | `POST /client/training/my-assignments/:assignmentId/submissions` | `client.training.self.complete` | multipart `file`, `note?` → `201`, same body as the list (`409` when cancelled, awaiting review or already approved) |
| Learner | `GET /client/training/my-submissions/:submissionId/download` | `client.training.self.read` | Own file |
| Client manager | `GET /client/training/assignments/:assignmentId/submissions` | `client.training.compliance.read` | → `{ data: { items } }`; status and feedback only, no download (`403` for `client_manager`) |
| Staff | `GET /admin/training-submissions?organisationId=&courseId=&status=&page=&pageSize=` | `training.compliance.read` | Review queue → `{ data: [Submission], meta }` (`status=submitted` is oldest first) |
| Staff | `GET /admin/training-assignments/:assignmentId/submissions` | `training.compliance.read` | → `{ data: { items } }` |
| Staff | `GET /admin/training-submissions/:submissionId/download` | `training.compliance.read` | File |
| Staff | `POST /admin/training-submissions/:submissionId/review` | `training.assign` | `{ decision: "approved"\|"changes_requested", feedback? }` → `{ data: Submission }` (feedback required for `changes_requested`; `409` if already reviewed) |

Notifications: `training.submission_received` (trainers assigned to the organisation and the staff member who assigned the course, otherwise admins) and `training.submission_reviewed` (learner).

### Training matrix

- Staff: `GET /admin/training-compliance/matrix?organisationId=` (required), permission `training.compliance.read`
- Client: `GET /client/training/compliance/matrix`, permission `client.training.compliance.read` (`403` for `client_manager`)
- Query: `courseId?`, `search?`, `page`, `pageSize`, `format=json|csv|xlsx|pdf` (default `json`)

```
{ data: { courses: [{ id, title }],
          rows: [{ learner { id, fullName, email, role },
                   cells: [{ courseId, assignmentId, assignmentType, state, progressPercent | null, dueDate | null,
                             completedAt | null, validUntil | null }] }] },
  meta: { page, pageSize, total, asOf } }
```

`state` is `completed | expired | overdue | in_progress | not_started`, the same as the compliance dashboards. Each cell is the learner's latest non-cancelled assignment for the course, mandatory or optional; a missing cell means not assigned. Exports include all matching learners (up to 5,000, see `X-Export-Truncated`). A PDF fits up to 10 courses; wider matrices return `422`.

## Learner Course Access (D1-MP15)

A `client_learner` can open an active course only when, in their own organisation, they have a non-cancelled assignment for it (open or completed) or hold a certificate for it that has not been revoked. Being booked on a session does not open the course itself. All other client roles still see every active course. No permission or migration changes.

- `GET /client/training/courses` lists only those courses (`meta.total` matches).
- Any other course is `404`, the same as a course that does not exist, on: course detail, lesson, material download, playback token and playback link, course quizzes, quiz detail, starting an attempt, course progress, lesson progress, course outcomes, `my-outcomes?courseId=`, and recording outcome progress.
- After an assignment is cancelled, an attempt already started can still be submitted, and the learner's past attempts, certificates and recorded outcomes stay readable.
