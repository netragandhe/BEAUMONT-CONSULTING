# BEAUMONT CONSULTING & TRAINING — D1-MP3 COMPLETION REPORT
## Consulting Client Portal APIs — Backend Audit, Minimal Extensions & Verification

**Phase:** D1-MP3 (Developer 1 — Backend)  
**Repository:** `d:\Kiaan Project\BEAUMONT CONSULTIN`  
**Git Base Commit Inspectable Before Edits:** `afb84a0` (`git log -n 2`: `afb84a0 kk`, `85610d4 Complete D2-MP1 branding, shared UI foundation, icon-only logo, and Railway/SPA config`)  
**Status:** Backend changes implemented, documented, and verified against automated tests (no commits or pushes performed).

---

## 1. Executive Summary

A full backend and frontend-contract audit confirmed that the Beaumont Consulting & Training backend already implemented the core Consulting Client Portal APIs under `/api/consulting/client/*` (authentication, tenant-scoped `req.scope`, client dashboard, organisation summary and logo streaming, consulting projects and milestones, client-visible project updates, deliverable review and approval workflows, folders and document library with immutable versioning and secure file downloads, versioned document reviews, client actions, read-only meetings, messages, notifications, reports, support, and client user management).

Following the D1-MP3 rule of preserving existing working endpoints and avoiding duplicate controllers, routes, or database schemas, **no duplicate endpoints and no database migrations were introduced**. Only four genuine, high-value backend gaps identified during the Phase 1–2 gap analysis were implemented minimally and additively:

1. **Client Dashboard enhancements (`GET /api/consulting/client/dashboard`):** Added `projectsSummary: { active, requiringAttention }`, `recentUpdates` (last 10 client-visible project updates `visible_to_client = TRUE` across scoped projects), and `documents.total` alongside `documents.awaitingReview`, each permission-gated (`null` when the role lacks read access).
2. **Project search (`GET /api/consulting/client/projects?search=` and `GET /api/consulting/admin/projects?search=`):** Added validated case-insensitive literal search across project `title` and `description` with SQL `LIKE` wildcard escaping (`ESCAPE '!'` via `db.likeContains`).
3. **Deliverable review-queue filter (`GET /api/consulting/client/deliverables?awaitingReview=true|false` and `/admin/deliverables`):** Filtered deliverables matching `C.DELIVERABLE_CLIENT_REVIEWABLE` (`submitted_for_review`, `awaiting_client_feedback`).
4. **Deliverable linked documents (`GET /api/consulting/client/deliverables/:deliverableId` and `/admin/deliverables/:deliverableId`):** Added sanitized `documents[]` filtered by `documentRepo.visibleDocumentFilter(scope, 'd')` (so clients receive only active, non-archived `shared` documents within scope and never `internal` docs or `storageKey`/`storageDriver`).

Four new end-to-end integration tests were added in `backend/tests/integration/d1-mp3-client-portal.test.js` (`4/4 PASS`), and the full backend test suite (`npm test`) executed after all code and documentation edits (`161 pass, 0 fail, 3 skipped` due to unconfigured `MYSQL_TEST_URL` and non-elevated Windows symlink privileges).

---

## 2. Existing Backend Functionality Discovered

The existing backend in `backend/src/` is a modular Express 5 + Prisma/MySQL application mounted under `/api/consulting` via `backend/src/modules/consulting/index.js`:

- **Auth & Session Layer (`/api/consulting/auth/*`):** JWT bearer auth (`authenticate.js`), role/permission resolution + tenant scoping (`authorize.js`), brute-force lockout (5 failures -> 15 min lock), token revocation on logout/deactivation/password-reset/org-archive, invite onboarding, password reset, and optional/enforced MFA.
- **Role & Permission Middleware (`backend/src/core/middleware/authorize.js`):** Strictly separates `staff` (`super_admin`, `admin`, `consultant`, `trainer`) and `client` (`client_admin`, `client_director`, `client_manager`, `client_training_coordinator`, plus `client_learner` introduced in D1-MP2) on `/admin/*` vs `/client/*`.
- **Tenant & Object Scope (`buildScope` & repository filters):** Derives organisation scope exclusively from the authenticated session (`req.principal.organisationId`) for clients; `client_manager` is further restricted to assigned member projects via `ct_project_members`.
- **Consulting & Collaboration Modules (`backend/src/modules/consulting/`):**
  - `dashboard/` (`dashboard.service.js`)
  - `organisations/` & `memberships/`
  - `projects/` (`project.routes.js`, `project.service.js`, `project.repository.js`, `project.validation.js`)
  - `deliverables/` (`deliverable.routes.js`, `deliverable.service.js`, `deliverable.validation.js`)
  - `folders/` (`folder.routes.js`, `folder.service.js`, `folder.repository.js`)
  - `documents/` (`document.routes.js`, `document.service.js`, `document.repository.js`, `document.validation.js`) + private storage driver (`local` / `s3`) + malware scanning abstraction
  - `document-reviews/` (`document-review.routes.js`, `document-review.service.js`)
  - `actions/`, `meetings/`, `messages/`, `notifications/`, `reports/`, `support/`, `settings/`, `training/`

---

## 3. D1-MP3 Requirements Already Implemented (Pre-Existing)

Before any D1-MP3 code edits, the following requirements were already verified present and tested:

| Capability | Pre-Existing Implementation Status | Location / Reuse Decision |
|---|---|---|
| Client authentication & session identity | **Already complete** | `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` |
| Client dashboard base metrics & upcoming deadlines | **Already complete** (enhanced additively for `projectsSummary`, `recentUpdates`, `documents.total`) | `backend/src/modules/consulting/dashboard/dashboard.service.js` |
| Client organisation read & logo stream | **Already complete** | `GET /client/organisation`, `GET /client/organisation/logo` |
| Client project list, detail, milestones, deliverable counts, status filter, pagination | **Already complete** (`search` added in D1-MP3) | `backend/src/modules/consulting/projects/` |
| Client-visible project updates (internal updates & internal tasks excluded) | **Already complete** (`recentUpdates` added to dashboard) | `GET /client/projects/:projectId/updates` (`visibleToClient = true` enforced) |
| Deliverable list, detail, status/overdue filters, feedback & approval workflow | **Already complete** (`awaitingReview` filter & linked `documents[]` added) | `backend/src/modules/consulting/deliverables/` |
| Folder list, folder tree, folder create/rename/move, project scoping | **Already complete** | `backend/src/modules/consulting/folders/` |
| Document library list, search, category/project/folder filters, metadata, versions, upload | **Already complete** | `backend/src/modules/consulting/documents/` |
| Secure document & version downloads (tenant checks, visibility checks, headers) | **Already complete** | `GET /client/documents/:documentId/download`, `/versions/:versionId/download` |
| Version-scoped document reviews & client approvals | **Already complete** | `backend/src/modules/consulting/document-reviews/` |
| Client-facing notifications (in-app unread count, list, mark read) | **Already complete** | `backend/src/modules/consulting/notifications/` |
| Client user management, actions, meetings (read-only), messaging, reports, support | **Already complete** | Respective modules under `backend/src/modules/consulting/` |

---

## 4. Newly Implemented Functionality

All D1-MP3 additions were minimal, backward-compatible extensions to existing services, repositories, and validators:

1. **Client Dashboard (`backend/src/modules/consulting/dashboard/dashboard.service.js` -> `clientDashboard`)**
   - Added `projectsSummary: { active, requiringAttention }` (or `null` if caller lacks `client.projects.read`):
     - `active`: count of scoped visible projects with `p.status NOT IN ('completed', 'on_hold')`.
     - `requiringAttention`: count of scoped visible projects where `p.status IN ('awaiting_client_information', 'awaiting_client_approval')` OR (`p.expected_completion_date < today` AND `p.status NOT IN ('completed', 'on_hold')`).
   - Added `recentUpdates` (or `null` if caller lacks `client.projects.read`):
     - Latest 10 `ct_project_updates` rows joined with `ct_projects dp` and `ct_users u`, enforcing `projectRepo.visibleProjectFilter(scope, 'dp')` AND `pu.visible_to_client = TRUE`, ordered by `pu.created_at DESC, pu.id DESC`.
     - Mapped to `{ id, projectId, projectTitle, authorId, authorName, body, progressPercent, createdAt }`.
   - Extended `documents` (when caller holds `client.documents.read`) from `{ awaitingReview }` to `{ total, awaitingReview }`, where `total` counts visible non-archived shared documents via `documentRepo.visibleDocumentFilter(scope)`.
2. **Project Search (`backend/src/modules/consulting/projects/project.validation.js` & `project.repository.js`)**
   - Added optional `search: z.string().trim().min(1).max(100).optional()` to strict Zod schemas `listProjects` (`/admin/projects`) and `listClientProjects` (`/client/projects`).
   - Escaped search terms using `db.likeContains(search.toLowerCase())` and matched `(LOWER(p.title) LIKE ${pattern} ESCAPE '!' OR LOWER(COALESCE(p.description, '')) LIKE ${pattern} ESCAPE '!')` within `visibleProjectFilter(scope)`.
3. **Deliverable `awaitingReview` Filter & Linked Documents (`backend/src/modules/consulting/deliverables/deliverable.validation.js` & `deliverable.service.js`)**
   - Added optional `awaitingReview: z.enum(['true', 'false']).transform((s) => s === 'true').optional()` to `listFilters` (shared by `/admin/deliverables` and `/client/deliverables`), filtering `d.status IN / NOT IN (${db.join(C.DELIVERABLE_CLIENT_REVIEWABLE)})`.
   - Extended `deliverable.service.get(scope, id)` to query `ct_documents d LEFT JOIN ct_document_versions cv ON cv.id = d.current_version_id` where `${documentRepo.visibleDocumentFilter(scope, 'd')} AND d.deliverable_id = ${id}`, returning `documents: [{ id, title, category, visibility, currentVersionId, currentVersionNumber, originalFilename, extension, mimeType, sizeBytes, updatedAt }]` (never selecting or returning `storage_key` or `storage_driver`; coercing `sizeBytes` to `Number`).

---

## 5. Modified Files (Exact Paths)

1. `d:\Kiaan Project\BEAUMONT CONSULTIN\backend\src\modules\consulting\dashboard\dashboard.service.js`
2. `d:\Kiaan Project\BEAUMONT CONSULTIN\backend\src\modules\consulting\projects\project.validation.js`
3. `d:\Kiaan Project\BEAUMONT CONSULTIN\backend\src\modules\consulting\projects\project.repository.js`
4. `d:\Kiaan Project\BEAUMONT CONSULTIN\backend\src\modules\consulting\deliverables\deliverable.validation.js`
5. `d:\Kiaan Project\BEAUMONT CONSULTIN\backend\src\modules\consulting\deliverables\deliverable.service.js`
6. `d:\Kiaan Project\BEAUMONT CONSULTIN\docs\consulting-portal\API_CONTRACTS.md`

---

## 6. Newly Created Files (Exact Paths)

1. `d:\Kiaan Project\BEAUMONT CONSULTIN\backend\tests\integration\d1-mp3-client-portal.test.js`
2. `d:\Kiaan Project\BEAUMONT CONSULTIN\BEAUMONT_D1_MP3_CONSULTING_CLIENT_PORTAL_REPORT.md` (this report)

*(Zero `frontend/**` files, zero migration files, and zero unrelated backend files were modified or created.)*

---

## 7. API Endpoint Inventory (Consulting Client Portal + Extended Admin Filters)

All routes are mounted under `/api/consulting`. All `/client/*` routes enforce `authenticate` + `requireUserType('client')` + `attachScope`. Client requests never accept `organisationId`; tenant scope is derived solely from `req.principal.organisationId`.

### Core Consulting Client Portal Endpoints (D1-MP3 Focus)

| Endpoint | Method | Purpose | Auth | Required Permission | Organisation-Scoping Rules | Response Structure |
|---|---|---|---|---|---|---|
| `/api/consulting/client/dashboard` | `GET` | Client dashboard summary, active projects, client-visible updates, deliverables awaiting review, deadlines, doc/action/meeting/training counts | Bearer JWT (`client`) | `client.dashboard` | `req.principal.organisationId`; `client_manager` sees only member projects; sections lacking role permission return `null` | `{ data: { welcomeName, organisation, projectsSummary, activeProjects, recentUpdates, deliverablesAwaitingYourReview, upcomingDeadlines, upcomingDeadlinesDays, documents, actions, meetings, training, generatedAt } }` |
| `/api/consulting/client/organisation` | `GET` | Client view of own organisation (sanitized) | Bearer JWT (`client`) | `client.org.read` | `req.principal.organisationId` only | `{ data: OrganisationClientDTO }` (omits `contractInfo`, `assignedConsultantId`, timestamps) |
| `/api/consulting/client/organisation/logo` | `GET` | Stream organisation logo image inline | Bearer JWT (`client`) | `client.org.read` | `req.principal.organisationId` + active shared org-wide logo doc | Binary image stream (`nosniff`, `private, no-store`, sandbox CSP; `404` if unset) |
| `/api/consulting/client/projects` | `GET` | List client projects with `status`, `search`, `page`, `pageSize` | Bearer JWT (`client`) | `client.projects.read` | Own org; `client_manager` restricted to `ct_project_members` | `{ data: [Project], meta: { page, pageSize, total } }` |
| `/api/consulting/client/projects/:projectId` | `GET` | View single project detail with milestones & deliverable counts | Bearer JWT (`client`) | `client.projects.read` | Own org + project membership (`client_manager`); `404` otherwise | `{ data: { ...Project, milestones[], deliverableCounts } }` (`clientMembers` omitted) |
| `/api/consulting/client/projects/:projectId/updates` | `GET` | List client-visible project updates | Bearer JWT (`client`) | `client.projects.read` | Own org + membership + `visible_to_client = TRUE` (`404` out of scope) | `{ data: [{ id, projectId, authorId, authorName, body, progressPercent, visibleToClient, createdAt }], meta }` |
| `/api/consulting/client/deliverables` | `GET` | List deliverables with `projectId`, `status`, `overdue`, `awaitingReview`, pagination | Bearer JWT (`client`) | `client.deliverables.read` | Own org; `client_manager` member projects only | `{ data: [Deliverable], meta: { page, pageSize, total } }` |
| `/api/consulting/client/deliverables/:deliverableId` | `GET` | View deliverable detail, feedback trail & linked shared documents | Bearer JWT (`client`) | `client.deliverables.read` | Own org + project membership; `documents[]` filtered via `visibleDocumentFilter` (`shared` only) | `{ data: { ...Deliverable, feedback[], documents[] } }` |
| `/api/consulting/client/deliverables/:deliverableId/feedback` | `POST` | Submit comment, amendment request, or approval | Bearer JWT (`client`) | `client.deliverables.feedback` (`client.deliverables.approve` required for `approved`) | Own org + project membership; optional `documentVersionId` verified visible in same org | `201 { data: DeliverableDetail }` |
| `/api/consulting/client/folders` | `GET` | List folders in caller scope | Bearer JWT (`client`) | `client.documents.read` | Own org (`archived_at IS NULL`); `client_manager` member projects only | `{ data: [Folder], meta? }` |
| `/api/consulting/client/folders/tree` | `GET` | Folder hierarchy tree for UI navigation | Bearer JWT (`client`) | `client.documents.read` | Same as `/client/folders` | `{ data: [FolderTreeNode] }` |
| `/api/consulting/client/folders` | `POST` | Create folder within org/permitted project | Bearer JWT (`client`) | `client.documents.upload` | Derived `req.principal.organisationId`; project visibility checked | `201 { data: Folder }` |
| `/api/consulting/client/folders/:folderId` | `GET` | Single folder details & breadcrumbs | Bearer JWT (`client`) | `client.documents.read` | `visibleFolderFilter(scope)` (`404` out of scope) | `{ data: Folder }` |
| `/api/consulting/client/folders/:folderId` | `PATCH` | Rename or move folder | Bearer JWT (`client`) | `client.documents.upload` | `visibleFolderFilter(scope)` + cycle/project check | `{ data: Folder }` |
| `/api/consulting/client/documents` | `GET` | List/search/filter shared documents (`folderId`, `projectId`, `category`, `search`, pagination) | Bearer JWT (`client`) | `client.documents.read` | `visibleDocumentFilter` (`visibility = 'shared'`, non-archived, own org/member projects) | `{ data: [DocumentDTO], meta }` (excludes `storageKey`, `storageDriver`) |
| `/api/consulting/client/documents` | `POST` | Upload new shared document (multipart) | Bearer JWT (`client`) | `client.documents.upload` | Forced `shared` visibility, derived org, verified folder/project/deliverable in scope | `201 { data: DocumentDTO }` |
| `/api/consulting/client/documents/:documentId` | `GET` | Document metadata & current version summary | Bearer JWT (`client`) | `client.documents.read` | `visibleDocumentFilter(scope)` (`internal`/cross-org -> `404`) | `{ data: DocumentDTO }` |
| `/api/consulting/client/documents/:documentId` | `PATCH` | Update permitted metadata (e.g., rename/move; client cannot alter visibility) | Bearer JWT (`client`) | `client.documents.upload` | `visibleDocumentFilter(scope)` | `{ data: DocumentDTO }` |
| `/api/consulting/client/documents/:documentId/download` | `GET` | Download current document version binary | Bearer JWT (`client`) | `client.documents.read` | `visibleDocumentFilter(scope)` + optional clean AV check | Binary stream with strict attachment & security headers + audit row |
| `/api/consulting/client/documents/:documentId/versions` | `GET` | List immutable version history for document | Bearer JWT (`client`) | `client.documents.read` | `visibleDocumentFilter(scope)` | `{ data: [DocumentVersionDTO] }` |
| `/api/consulting/client/documents/:documentId/versions` | `POST` | Upload new immutable version (multipart) | Bearer JWT (`client`) | `client.documents.upload` | `visibleDocumentFilter(scope)` | `201 { data: DocumentDTO }` |
| `/api/consulting/client/documents/:documentId/versions/:versionId/download` | `GET` | Download specific document version binary | Bearer JWT (`client`) | `client.documents.read` | `visibleDocumentFilter(scope)` + version-to-document ownership + optional clean AV check | Binary stream with strict attachment & security headers + audit row |
| `/api/consulting/client/documents/:documentId/reviews` | `GET` | List version review history | Bearer JWT (`client`) | `client.documents.read` | `visibleDocumentFilter(scope)` (`404` for internal or other org) | `{ data: [DocumentReviewDTO] }` |
| `/api/consulting/client/documents/:documentId/versions/:versionId/reviews` | `POST` | Post review comment, amendment request, or version approval | Bearer JWT (`client`) | `client.documents.review` (`client.documents.approve` for `approved`) | `visibleDocumentFilter(scope)` + prior `review_requested` gate for `amendment_requested`/`approved` | `201 { data: DocumentReviewDTO }` |
| `/api/consulting/client/notifications` | `GET` | List caller's own notifications (`unreadOnly`, pagination) | Bearer JWT (`client`) | `client.notifications.read` | `user_id = req.principal.id` | `{ data: [Notification], meta }` |
| `/api/consulting/client/notifications/unread-count` | `GET` | Unread notification counter | Bearer JWT (`client`) | `client.notifications.read` | `user_id = req.principal.id` | `{ data: { count } }` |
| `/api/consulting/client/notifications/read-all` | `POST` | Mark all caller notifications read | Bearer JWT (`client`) | `client.notifications.read` | `user_id = req.principal.id` | `{ data: { updated } }` |
| `/api/consulting/client/notifications/:notificationId/read` | `POST` | Mark single caller notification read | Bearer JWT (`client`) | `client.notifications.read` | `user_id = req.principal.id` (`404` otherwise) | `{ data: Notification }` |

### Adjacent Pre-Existing `/client/*` Endpoints (Verified Preserved)

- **Users (`/client/users`):** `GET /` (`client.users.read`), `POST /`, `PATCH /:userId`, `POST /:userId/resend-invite` (`client.users.manage`).
- **Actions (`/client/actions`):** `GET /actions`, `GET /actions/:actionId` (`client.actions.read`), `PATCH /actions/:actionId` (`client.actions.update`).
- **Meetings (`/client/meetings`):** `GET /meetings`, `GET /meetings/:meetingId` (`client.meetings.read`; read-only, internal `agendaDocument` hidden).
- **Messages (`/client/messages/threads*`):** `GET`, `POST` (`client.messages.read`, `client.messages.write`), `read` receipt (`client.messages.read`).
- **Reports (`/client/reports/:type`):** `GET` (`client.reports.read` for consulting reports 1–4, `client.reports.training.read` for 5–6; `client-activity` blocked with `403`).
- **Support & Help (`/client/help/articles`, `/client/support/requests*`):** `GET`, `POST` (`client.support.read`, `client.support.write`).
- **Training (`/client/training/*`):** `courses`, `sessions`, `sessions/:sessionId`, `bookings`, `certificates` (`client.training.read`, `client.training.book`).
- **Staff query filters added alongside D1-MP3:** `GET /admin/projects?search=` (`project.read`), `GET /admin/deliverables?awaitingReview=` (`deliverable.read`), `GET /admin/deliverables/:deliverableId` (`documents[]` added).

---

## 8. HTTP Methods and Request/Response Structures

Conventions verified across all Consulting Client Portal endpoints (per `docs/consulting-portal/API_CONTRACTS.md`):
- **Single-entity responses:** `{ "data": { ... } }`
- **Paginated lists:** `{ "data": [ ... ], "meta": { "page": number, "pageSize": number, "total": number } }`
- **Error envelope:** `{ "error": { "code": string, "message": string, "details"?: [...] } }` (`400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`)

Specific contracts updated/verified in D1-MP3:
- **`GET /api/consulting/client/dashboard` (`200`):**
  - `data.projectsSummary`: `{ active: number, requiringAttention: number } | null`
  - `data.activeProjects`: `Array<{ id, title, status, progressPercent, expectedCompletionDate }> | null`
  - `data.recentUpdates`: `Array<{ id, projectId, projectTitle, authorId, authorName, body, progressPercent, createdAt }> | null`
  - `data.deliverablesAwaitingYourReview`: `Array<{ id, title, projectId, projectTitle, status, dueDate }> | null`
  - `data.upcomingDeadlines`: same item shape (`null` if lacking `client.deliverables.read`)
  - `data.documents`: `{ total: number, awaitingReview: number } | null`
- **`GET /api/consulting/client/projects` (`200`):**
  - Query: `status?`, `search?` (`string`, trimmed 1–100 chars), `page?`, `pageSize?` (strict `.strict()` rejects unknown params with `422`).
- **`GET /api/consulting/client/deliverables` (`200`):**
  - Query: `projectId?`, `status?`, `overdue?` (`"true"|"false"`), `awaitingReview?` (`"true"|"false"`), `page?`, `pageSize?`.
- **`GET /api/consulting/client/deliverables/:deliverableId` (`200`):**
  - Adds `documents: Array<{ id, title, category, visibility, currentVersionId, currentVersionNumber, originalFilename, extension, mimeType, sizeBytes, updatedAt }>` alongside `feedback[]`.

---

## 9. Authentication and Permission Requirements

- All `/client/*` endpoints sit behind `authenticate` (`Bearer` JWT validated against active user, non-archived organisation, and `token_version` / session validity), `requireUserType('client')` (`403` for `staff`), and `attachScope`.
- Endpoint access is governed by fine-grained permissions:
  - `client_admin` / `client_director`: read & feedback/approval across consulting dashboard, organisation, projects, deliverables, documents, actions, meetings, messages, reports, support, and notifications.
  - `client_manager`: scoped to assigned projects (`ct_project_members`) via `scope.restrictToProjectMembership`; may comment or request deliverable amendments (`client.deliverables.feedback`) and review comments, but lacks `client.deliverables.approve` (`403` on approval).
  - `client_training_coordinator`: dashboard + training/user coordination; receives `null` on consulting dashboard sections (`projectsSummary`, `activeProjects`, `recentUpdates`, `deliverablesAwaitingYourReview`, `documents`, `actions`, `meetings`) and `403` on consulting project/deliverable/document endpoints.
  - `client_learner`: restricted to learner-scoped training/preferences/notifications/profile; receives `null` on consulting dashboard sections and `403` on consulting project, deliverable, and document routes (`d1-mp3-client-portal.test.js` + `learner-rbac.test.js`).

---

## 10. Organisation-Level Isolation Verification

- **Dashboard:** `clientDashboard()` passes `req.scope` to `projectRepo.visibleProjectFilter`, `visibleDeliverableFilter`, `documentRepo.visibleDocumentFilter`, and org-scoped counters. Cross-org updates (`ORG B SECRET UPDATE`) and `visible_to_client = FALSE` internal notes (`INTERNAL ONLY`) are excluded (**PASS** — `d1-mp3-client-portal.test.js`, `cross-tenant.test.js`).
- **Projects & Deliverables:** Cross-organisation IDs on `/client/projects/:id`, `/client/projects/:id/updates`, `/client/deliverables/:id`, and `/client/deliverables/:id/feedback` return `404` without distinguishing non-existent vs unauthorized resources; spoofed `organisationId` query/body fields are rejected (`422`) (**PASS**).
- **Documents & Folders:** Cross-organisation documents, folders, versions, and reviews return `404`; `client_manager` cannot access documents or deliverables on non-member projects or internal visibility items (**PASS** — `d1-mp3-client-portal.test.js`, `documents-cross-tenant.test.js`, `mp7-full-matrix.test.js`).

---

## 11. Document Download Security Verification

- **Authorization before streaming:** Both `GET /client/documents/:documentId/download` and `GET /client/documents/:documentId/versions/:versionId/download` resolve the document through `documentRepo.visibleDocumentFilter(scope)` before touching storage (`404` on cross-org, non-member project, archived, or `internal` documents).
- **Security headers verified on downloaded streams (`d1-mp3-client-portal.test.js`, `documents.test.js`):**
  - `Content-Disposition: attachment; filename*=UTF-8''...`
  - `X-Content-Type-Options: nosniff`
  - `Cache-Control: private, no-store`
  - `Content-Security-Policy` containing `sandbox`
  - `ETag`, `X-Document-Version`
- **No private storage exposure:** `storageKey`, `storageDriver`, and local filesystem paths are omitted from all list/detail/deliverable-linked DTOs (`PASS` — verified in `d1-mp3-client-portal.test.js`).
- **Malware scan enforcement:** When `REQUIRE_CLEAN_SCAN` is enabled, un-scanned/non-`CLEAN` documents cannot be downloaded (`PASS` — verified in `documents-mp5.test.js`).

---

## 12. Database Modifications

**None.** All required tables (`ct_organisations`, `ct_users`, `ct_memberships`, `ct_projects`, `ct_project_members`, `ct_project_milestones`, `ct_project_updates`, `ct_deliverables`, `ct_deliverable_feedback`, `ct_folders`, `ct_documents`, `ct_document_versions`, `ct_document_reviews`, `ct_audit_logs`, etc.) and columns already existed in the Prisma schema and applied migrations.

---

## 13. Migration Details

- **New migrations created:** None.
- **Database migration verification on test DB:** `node tests/helpers/prepare-test-db.js` executed `prisma migrate deploy` against `beaumont_test` (`127.0.0.1:3307`): `13 migrations found in prisma/migrations`, `No pending migrations to apply` (**PASS**).
- Production/dev data was not altered or reset.

---

## 14. Automated Test Results (D1-MP3 Specific)

Executed after final edits:

```powershell
Set-Location backend; node --test --test-concurrency=1 "tests/integration/d1-mp3-client-portal.test.js"
```

- **Status:** **PASS** (`4/4` tests passed, `0` failed, `0` skipped, exit code `0`, `duration_ms 3870.4478`).
- **Cases verified:**
  1. `client dashboard: live metrics, projectsSummary, recentUpdates, documents.total, empty org, and scoping` — **PASS**
  2. `projects: search (incl. escaped wildcards), status filter, pagination, and field sanitization` — **PASS**
  3. `deliverables: awaitingReview filter and linked shared documents (excluding internal & storage keys)` — **PASS**
  4. `documents & downloads: folder tree, authorized download headers, IDOR & internal document protection` — **PASS**

---

## 15. Existing Regression Test Results

Executed full backend suite after all edits (`Set-Location backend; npm test` -> `node tests/helpers/prepare-test-db.js && node --test --test-concurrency=1 "tests/**/*.test.js"`):

- **Exit Code:** `0` (`duration_ms 184285.2698`)
- **Summary Counts:** **164** tests discovered, **161 PASS**, **0 FAIL**, **0 cancelled**, **3 SKIPPED** (`BLOCKED` / environment-gated), **0 todo**.
- **Modules verified passing (including D1-MP3 additions + full regression suite):**
  - **Integration:** `actions.test.js`, `d1-mp3-client-portal.test.js`, `dashboard.test.js`, `document-reviews.test.js`, `documents-logo.test.js`, `documents-mp5.test.js`, `documents.test.js`, `meetings.test.js`, `messages.test.js`, `notifications.test.js`, `organisation-logo.test.js`, `organisations-users.test.js`, `project-updates-tasks.test.js`, `projects-deliverables.test.js`, `regression-portal.test.js`, `reports.test.js`, `roles-permissions.test.js`, `settings-support.test.js`, `training.test.js` — **PASS**.
  - **Security:** `auth.test.js`, `cors-retention.test.js`, `learner-rbac.test.js`, `mfa.test.js`, `password-reset.test.js`, `privilege.test.js`, `production-config.test.js` — **PASS**.
  - **Tenant Isolation:** `cross-tenant.test.js`, `documents-cross-tenant.test.js`, `mp7-full-matrix.test.js` — **PASS**.
  - **Unit:** `antivirus-scanner.test.js`, `backup-restore.test.js`, `documents-storage.test.js` (partial skip noted below), `permissions.test.js`, `storage-drivers.test.js` — **PASS**.
- **Exact Skipped Tests (`3` total — `BLOCKED` by environment/privileges):**
  1. `mysql8: all expected tables exist with PKs, FKs, UNIQUE constraints and InnoDB utf8mb4` (`backend/tests/integration/mysql/mysql8-documents.test.js`) — `MYSQL_TEST_URL` is not configured.
  2. `mysql8: folders, utf8mb4 names, LIKE ESCAPE !, upload, BIGINT size, DATETIME(3), versioning & concurrency` (`backend/tests/integration/mysql/mysql8-documents.test.js`) — `MYSQL_TEST_URL` is not configured.
  3. `resolveSafePath blocks traversal, malformed keys, cross-org keys and symlink escapes` (`backend/tests/unit/documents-storage.test.js`) — Symlink creation assertion skipped on Windows without Administrator rights or Developer Mode (`EPERM`); path traversal, malformed keys, and cross-org key assertions ran and passed.

---

## 16. Frontend API Compatibility Results

- **Static compatibility check against `frontend/src/**`:** **PASS** (read-only inspection only; zero frontend files modified).
  - `frontend/src/App.jsx` calls `GET /client/dashboard`, `GET /client/organisation`, and `/client/organisation/logo`; all existing fields remain unchanged, while `projectsSummary`, `recentUpdates`, and `documents.total` were added non-destructively.
  - `frontend/src/components/ProjectsPage.jsx` calls `GET /client/projects?...`, `GET /client/projects/:projectId`, `GET /client/projects/:projectId/updates`. Adding optional `?search=` is backward-compatible and supports client-side or server-side search cleanly.
  - `frontend/src/components/DeliverablesPage.jsx` calls `GET /client/deliverables?...`, `GET /client/deliverables/:deliverableId`, `POST /client/deliverables/:deliverableId/feedback`. Adding optional `?awaitingReview=` and `documents[]` on detail is backward-compatible.
  - `frontend/src/components/DocumentsPage.jsx` calls `/client/folders/tree`, `/client/folders`, `/client/folders/:id`, `/client/documents`, `/client/documents/:id`, `/client/documents/:id/download`, `/client/documents/:id/versions`, `/client/documents/:id/versions/:versionId/download`, and `/client/documents/:id/reviews` — all preserved verbatim.
- **Browser / Live Frontend Build & E2E Run:** **NOT TESTED** (out of scope for backend-only D1-MP3; frontend codebase untouched).
- **`npm run db:seed` execution:** **NOT TESTED** during D1-MP3 (`beaumont_test` was migrated and seeded deterministically by test helpers only).

---

## 17. Known Issues and Limitations

1. **MySQL 8 dedicated test suite not executed (`BLOCKED`):** `mysql8-documents.test.js` skipped 2 tests because `MYSQL_TEST_URL` was not set in the environment (note that `npm test` ran against the configured MySQL test database `beaumont_test` at `127.0.0.1:3307`).
2. **Windows symlink test (`BLOCKED` on non-admin host):** The symlink escape sub-check inside `documents-storage.test.js` requires Windows Developer Mode or elevated privileges (`EPERM` otherwise).
3. **Frontend adoption optional for Developer 2:** The new `projectsSummary`, `recentUpdates`, `documents.total`, `projects?search=`, `deliverables?awaitingReview=`, and `deliverable.documents[]` fields are live in the backend and documented in `docs/consulting-portal/API_CONTRACTS.md`; Developer 2 can surface them in the UI when ready without breaking existing views.

---

## 18. Deferred Functionality (Out of Scope for D1-MP3)

Per Section 14 of the D1-MP3 specification, the following items remain deferred to subsequent phases:
- Frontend UI components, responsive styling updates, and rendering newly added `recentUpdates` / `deliverable.documents[]` controls (Developer 2).
- Online LMS course content/video modules, quiz & assessment engine, automated training certificates, expiry reminder scheduler jobs, and manager compliance reporting UI/APIs (future Training/LMS phases).

---

## 19. Confirmation of Unrelated Functionality Preserved

- **Frontend (`frontend/**`):** Untouched (`git status` shows zero modified/untracked files under `frontend/`).
- **Authentication, MFA & Core RBAC (`core/middleware/authenticate.js`, `core/middleware/authorize.js`, `auth/`):** Untouched; existing login, invite, reset, MFA, `client_learner` boundaries, and staff roles verified intact (`auth.test.js`, `mfa.test.js`, `password-reset.test.js`, `learner-rbac.test.js`, `privilege.test.js`).
- **Training / LMS module (`modules/consulting/training/`):** Untouched; verified passing (`training.test.js`).
- **Reports, Actions, Meetings, Messages, Notifications, Settings & Support:** Untouched; all existing integration tests pass.

---

## 20. Git Status & No-Commit / No-Push Confirmation

Verified via `git status --short`:

- `M backend/src/modules/consulting/dashboard/dashboard.service.js`
- `M backend/src/modules/consulting/deliverables/deliverable.service.js`
- `M backend/src/modules/consulting/deliverables/deliverable.validation.js`
- `M backend/src/modules/consulting/projects/project.repository.js`
- `M backend/src/modules/consulting/projects/project.validation.js`
- `M docs/consulting-portal/API_CONTRACTS.md`
- `?? backend/tests/integration/d1-mp3-client-portal.test.js`
- `?? BEAUMONT_D1_MP3_CONSULTING_CLIENT_PORTAL_REPORT.md`

- **Git Commit Performed:** **No**
- **Git Push Performed:** **No**
- **Package Dependencies Installed/Changed:** **No** (`package.json` / `package-lock.json` untouched)
