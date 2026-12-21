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

## Auth — `/auth`

| Method & path | Body | Response |
|---|---|---|
| `POST /auth/login` | `{ email, password }` | `{ token, user: Session }` |
| `POST /auth/accept-invite` | `{ token, password }` (password ≥12 chars, letters + numbers) | `{ accepted: true }` |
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

### Dashboard
`GET /admin/dashboard` → `{ data: { clients: {total, active, onboarding, onHold, completed, archived}, projects: {active, nearingCompletion, nearingCompletionDays}, deliverables: {overdue, awaitingClientFeedback, amendmentsRequired}, recentActivity: [{action, entityType, entityId, organisationId, organisationName, actorName, createdAt}], pendingModules: [..] } }`

Consultants and trainers get figures for their assigned organisations only. `pendingModules` lists sections not built yet (documents, actions, meetings, training, messages, notifications). Show them as "coming soon", not as zero.

### Organisations
| Method & path | Permission | Notes |
|---|---|---|
| `GET /admin/organisations?status=&search=&page=&pageSize=` | org.read | `search` matches name or account reference |
| `POST /admin/organisations` | org.create | 201. `name`, `accountReference` required |
| `GET /admin/organisations/:orgId` | org.read | |
| `PATCH /admin/organisations/:orgId` | org.update | any subset of fields |
| `POST /admin/organisations/:orgId/archive` | org.archive | soft delete; that organisation's users can no longer sign in |

Organisation fields: `id, name, registeredName, accountReference, addressLine1, addressLine2, town, postcode, contactName, contactEmail, contactPhone, logoDocumentId, contractInfo, servicesPurchased, startDate, endDate, assignedConsultantId, status, createdAt, updatedAt`. Writable: all except `id, logoDocumentId, createdAt, updatedAt`. `accountReference`: letters, digits, `.`, `-`, `_`; unique (409). New organisations default to `onboarding`. Setting `assignedConsultantId` also grants that consultant access.

### Organisation users (client users)
| Method & path | Permission | Body |
|---|---|---|
| `GET /admin/organisations/:orgId/users` | org.read | — |
| `POST /admin/organisations/:orgId/users` | org.users.manage | `{ email, fullName, role, jobTitle?, phone? }` → 201 `{ user, invite }` |
| `PATCH /admin/organisations/:orgId/users/:userId` | org.users.manage | any of `{ fullName, jobTitle, phone, role, status: "active"\|"deactivated" }` |
| `POST /admin/organisations/:orgId/users/:userId/resend-invite` | org.users.manage | → `{ invite }` |

User: `{ id, email, fullName, jobTitle, phone, status, role, lastLoginAt, createdAt }`.
Invite: `{ expiresAt, delivery: "not_sent_email_service_pending", devInviteToken? }`. **Email sending is not built.** `devInviteToken` is returned outside production only, for testing. The accept-invite screen reads `?token=` from its URL.

### Staff assignments
`GET | POST /admin/organisations/:orgId/staff-assignments` (POST body `{ userId }`, permission org.staff.assign), `DELETE /admin/organisations/:orgId/staff-assignments/:userId`. Returns `[{ id, userId, fullName, email, staffRole, createdAt }]`. You can't remove the organisation's lead consultant (409).

### Staff accounts
`GET /admin/staff` (staff.read) · `POST /admin/staff` `{ email, fullName, staffRole, jobTitle?, phone? }` (staff.manage = super_admin only) → `{ user, invite }` · `PATCH /admin/staff/:userId` `{ fullName?, jobTitle?, phone?, staffRole?, status? }`. Users cannot change their own role or status.

### Projects
| Method & path | Permission |
|---|---|
| `GET /admin/projects?organisationId=&status=&page=&pageSize=` | project.read |
| `POST /admin/organisations/:orgId/projects` | project.write |
| `GET /admin/projects/:projectId` | project.read |
| `PATCH /admin/projects/:projectId` | project.write |
| `PUT /admin/projects/:projectId/members` `{ userIds: [] }` | project.write — replaces the list of client users on the project (controls what client managers see) |
| `POST /admin/projects/:projectId/milestones` | project.write |
| `PATCH /admin/milestones/:milestoneId` | project.write |
| `DELETE /admin/milestones/:milestoneId` | project.write → 204 |

Project: `{ id, organisationId, organisationName, title, description, scope, agreedServices, consultantId, consultantName, status, progressPercent (0–100), startDate, expectedCompletionDate, completedDate, createdAt, updatedAt }`. Detail adds `milestones[]`, `deliverableCounts { [status]: n }` and, for staff only, `clientMembers[]`. Writable: `title` (required on create), `description, scope, agreedServices, consultantId, status, progressPercent, startDate, expectedCompletionDate, completedDate`. `consultantId` must be an admin or a staff member assigned to that organisation (422). Status `completed` sets `completedDate` to today if empty.

Milestone: `{ id, projectId, title, description, dueDate, completedDate, sortOrder, createdAt, updatedAt }`.

### Deliverables
| Method & path | Permission |
|---|---|
| `GET /admin/deliverables?organisationId=&projectId=&status=&overdue=true\|false&page=&pageSize=` | deliverable.read |
| `POST /admin/projects/:projectId/deliverables` | deliverable.write |
| `GET /admin/deliverables/:deliverableId` | deliverable.read |
| `PATCH /admin/deliverables/:deliverableId` | deliverable.write |

Deliverable: `{ id, organisationId, projectId, projectTitle, title, description, consultantId, consultantName, status, dueDate, completedDate, createdAt, updatedAt }`. Detail adds `feedback: [{ id, deliverableId, userId, userName, decision, comment, createdAt }]` (oldest first, never edited). Staff **cannot** set `approved`; only a client decision does.

### Audit log
`GET /admin/audit-logs?organisationId=&action=&page=&pageSize=` (audit.read: super_admin, admin) → `[{ id, actorUserId, actorName, actorEmail, organisationId, action, entityType, entityId, ipAddress, metadata, createdAt }]`.

## Client area — `/client` (userType `client` only; the organisation always comes from the session)

| Method & path | Permission | Notes |
|---|---|---|
| `GET /client/dashboard` | client.dashboard | see below |
| `GET /client/organisation` | client.org.read | no `contractInfo`, `assignedConsultantId`, timestamps |
| `GET /client/users` | client.users.read | |
| `POST /client/users` | client.users.manage | same body as admin invite; client roles only |
| `PATCH /client/users/:userId` | client.users.manage | not yourself; the organisation keeps ≥1 active client_admin |
| `POST /client/users/:userId/resend-invite` | client.users.manage | |
| `GET /client/projects?status=&page=&pageSize=` | client.projects.read | client_manager: only member projects |
| `GET /client/projects/:projectId` | client.projects.read | |
| `GET /client/deliverables?projectId=&status=&overdue=&page=&pageSize=` | client.deliverables.read | |
| `GET /client/deliverables/:deliverableId` | client.deliverables.read | includes `feedback[]` |
| `POST /client/deliverables/:deliverableId/feedback` | client.deliverables.feedback | `{ decision, comment? }` → 201 updated deliverable |

Feedback rules: `comment` needs non-empty `comment` and is allowed any time. `amendments_requested` (comment required) and `approved` are allowed only while status is `submitted_for_review` or `awaiting_client_feedback`, otherwise 409. `approved` also needs `client.deliverables.approve` (client_admin, client_director), otherwise 403. The resulting status is `amendments_required` or `approved`.

Client dashboard: `{ welcomeName, organisation: {id, name, status, logoDocumentId}, activeProjects: [{id, title, status, progressPercent, expectedCompletionDate}], deliverablesAwaitingYourReview: [{id, title, projectId, projectTitle, status, dueDate}], upcomingDeadlines: [same], upcomingDeadlinesDays: 30, pendingModules: [..], generatedAt }`.

## Example (for Developer 2)

```bash
curl -s -X POST localhost:4000/api/consulting/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@abc-care.demo.test","password":"DemoPassword123"}'
curl -s localhost:4000/api/consulting/client/dashboard -H "Authorization: Bearer $TOKEN"
```

Demo accounts come from the development seed (`npm run seed:dev`, refuses to run in production or staging). They all use the password `DemoPassword123`: `superadmin@demo.beaumont.test`, `consultant@demo.beaumont.test`, `admin@abc-care.demo.test` (client admin, ABC), `manager@abc-care.demo.test` (client manager, ABC, one project only), `admin@xyz-health.demo.test` (client admin, XYZ).

## For Developer 3 (documents)

Don't add document routes to other modules' files. Build `src/modules/consulting/documents/` and `folders/`, export routers, and ask Developer 1 to mount them in `modules/consulting/index.js` (Developer 1 owns that file). Reuse these:

- `authenticate`, `requireUserType`, `attachScope`: applied by the parent `/admin` and `/client` routers, so `req.principal` and `req.scope` are already set.
- `requirePermission(...)` from `core/middleware/authorize.js`. Ask Developer 1 to add `document.read`, `document.write` and `client.documents.read`/`client.documents.upload` to the permission map. Don't edit it yourself.
- `applyOrgScope(query, req.scope)` on every query, and `assertOrgInScope(req.scope, orgId)` for any `:orgId` route. Out-of-scope means 404.
- For project-linked documents, check the project with `projectRepo.findVisible(req.scope, projectId)`, so client-manager project limits apply.
- `audit(req, {...}, trx)` for uploads, downloads, deletes and new versions.
- Use `ct_` table names and add a new migration file. Don't edit `20261221_001_ct_core.js`.
- `ct_organisations.logo_document_id` and `ct_deliverable_feedback.document_version_id` are reserved for your IDs.
