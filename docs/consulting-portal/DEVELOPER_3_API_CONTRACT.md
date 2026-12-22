# Developer 3 — Proposed Document & Folder API Contract (D3-MP1)

**Base path:** `/api/consulting`  
**Status:** `PARTIAL` — Draft aligned to existing `API_CONTRACTS.md` conventions. **Requires Developer 1 & Developer 2 approval before mounting.**  
**Authentication:** Every route requires `Authorization: Bearer <token>` (applied by parent `/admin` and `/client` routers in `modules/consulting/index.js`).  
**Tenant rule:** Client routes **never** accept `organisationId` (taken strictly from `req.principal.organisationId`). Unknown fields return `422 VALIDATION_FAILED` (Zod `.strict()`). Out-of-scope or cross-tenant IDs always return `404 NOT_FOUND`.

---

## 1. Route Path Alignment Note (Brief vs Existing Convention)

The D3-MP1 brief listed proposed admin paths under `/admin/documents/folders` and `/admin/documents/upload`. Existing repository modules (`organisations`, `memberships`, `projects`, `deliverables`, `staff`) use RESTful resource scoping:
- Org-scoped creation/listing: `POST /admin/organisations/:orgId/<resource>`
- Direct item routes: `GET|PATCH|DELETE /admin/<resource>/:id`
- Client routes (no `:orgId`): `GET|POST /client/<resource>`, `GET|PATCH /client/<resource>/:id`

Below maps both so Developer 1 & Developer 2 can ratify **one** canonical path set before D3-MP2/D3-MP3:

| Operation | Proposed Brief Path | Existing Code / Repo Convention (Recommended) |
|---|---|---|
| Admin list org folders | `GET /admin/documents/folders` | `GET /admin/organisations/:orgId/folders` |
| Admin folder tree | *(not listed)* | `GET /admin/organisations/:orgId/folders/tree` |
| Admin create folder | `POST /admin/documents/folders` | `POST /admin/organisations/:orgId/folders` |
| Admin get/rename/move/archive folder | `GET\|PATCH\|DELETE /admin/documents/folders/:folderId` | `GET\|PATCH\|DELETE /admin/folders/:folderId` |
| Admin list documents | `GET /admin/documents` | `GET /admin/documents` |
| Admin upload document | `POST /admin/documents/upload` | `POST /admin/organisations/:orgId/documents` |
| Admin get/rename/move/archive doc | `GET\|PATCH\|DELETE /admin/documents/:documentId` | `GET\|PATCH\|DELETE /admin/documents/:documentId` |
| Admin download latest | `GET /admin/documents/:documentId/download` | `GET /admin/documents/:documentId/download` |
| Admin list/upload versions | `GET\|POST /admin/documents/:documentId/versions` | `GET\|POST /admin/documents/:documentId/versions` |
| Admin download version | `GET /admin/documents/:documentId/versions/:versionId/download` | `GET /admin/documents/:documentId/versions/:versionId/download` |

> **Recommendation:** Keep the existing `/organisations/:orgId/...` pattern to match `projects`, `users`, and `staff-assignments` (zero `:orgId` smuggling in JSON/multipart bodies). Confirm with Dev 1 & Dev 2.

---

## 2. Proposed Permissions (Requires Developer 1 Edit to `core/middleware/authorize.js`)

| Permission | Staff Roles | Client Roles |
|---|---|---|
| `document.read` | `super_admin`, `admin`, `consultant` (assigned), `trainer` (assigned) | — |
| `document.write` | `super_admin`, `admin`, `consultant` (assigned) | — |
| `client.documents.read` | — | `client_admin`, `client_director`, `client_manager` (org-wide shared + member projects), `client_training_coordinator` |
| `client.documents.upload` | — | `client_admin`, `client_director`, `client_manager` |

*Open confirmation:* confirm whether `trainer` and `client_training_coordinator` remain read-only, and whether `client_manager` may see org-wide shared docs (`project_id IS NULL`).

---

## 3. Enums & Upload Constraints

- `visibility`: `'internal' | 'shared'` (**staff only**; clients always receive `'shared'` and cannot pass `visibility`)
- `category`: `'policy' | 'report' | 'contract' | 'evidence' | 'training' | 'deliverable' | 'general'`
- **Allowed extensions (19):** `pdf`, `doc`, `docx`, `xls`, `xlsx`, `ppt`, `pptx`, `odt`, `ods`, `odp`, `rtf`, `csv`, `txt`, `md`, `png`, `jpg`, `jpeg`, `gif`, `webp`
- **Blocked:** executables/scripts/HTML/SVG/XML and dangerous double extensions (e.g. `invoice.php.pdf`)
- **Size:** `> 0` bytes and `<= MAX_UPLOAD_BYTES` (default `20 MiB`, hard cap `100 MiB`); oversize → `413 PAYLOAD_TOO_LARGE`
- **Multipart:** `Content-Type: multipart/form-data`, single file field named `file`, max 20 text fields (8 KB each), no duplicate text fields.

---

## 4. Folder Endpoints

### Staff (`/api/consulting/admin`)
| Method & Path | Permission | Scope | Params / Query / Body | Response | Errors |
|---|---|---|---|---|---|
| `GET /organisations/:orgId/folders` | `document.read` | `assertOrgInScope(orgId)` | Query: `parentId` (`uuid\|'root'`), `projectId`, `search` (max 100), `page`, `pageSize` | `200 { data: Folder[], meta }` | `401, 403, 404, 422` |
| `GET /organisations/:orgId/folders/tree` | `document.read` | `assertOrgInScope(orgId)` | Param: `orgId` (uuid) | `200 { data: FolderNode[] }` (with `children[]`) | `401, 403, 404, 422` |
| `POST /organisations/:orgId/folders` | `document.write` | `assertOrgInScope(orgId)` | Body: `{ name, description?, parentId?, projectId? }` | `201 { data: FolderDetail }` | `401, 403, 404, 409` (duplicate sibling), `422` |
| `GET /folders/:folderId` | `document.read` | `visibleFolders(scope)` | Param: `folderId` (uuid) | `200 { data: FolderDetail }` (adds `breadcrumbs[]`, `subfolderCount`, `documentCount`) | `401, 403, 404, 422` |
| `PATCH /folders/:folderId` | `document.write` | `visibleFolders(scope)` | Body (≥1): `{ name?, description?, parentId?, projectId? }` | `200 { data: FolderDetail }` | `401, 403, 404, 409` (cycle or dup), `422` |
| `DELETE /folders/:folderId` | `document.write` | `visibleFolders(scope)` | Param: `folderId` (uuid) | `204` (soft-archives) | `401, 403, 404, 409` (non-empty) |

### Client (`/api/consulting/client`) — organisation always from session
| Method & Path | Permission | Notes |
|---|---|---|
| `GET /folders` | `client.documents.read` | Same query params as admin; `organisationId` rejected (`422`). |
| `GET /folders/tree` | `client.documents.read` | Own org tree; `client_manager` filtered by project membership. |
| `POST /folders` | `client.documents.upload` | Body `{ name, description?, parentId?, projectId? }`. |
| `GET /folders/:folderId` | `client.documents.read` | Out-of-org returns `404`. |
| `PATCH /folders/:folderId` | `client.documents.upload` | Rename / move within own org only. |
| *(no client DELETE)* | — | Soft-archive is staff-only (`document.write`). |

**Folder validation rules:** `name` trimmed 1–150 chars, no `/`, `\`, `\0`, `.`, or `..`. `parentId` and `projectId` must exist in the **same** organisation. Moving into self or descendant returns `409`. Subfolder project must match parent folder's `projectId`.

**Folder DTO:**
```json
{
  "id": "uuid", "organisationId": "uuid", "parentId": "uuid|null",
  "projectId": "uuid|null", "projectTitle": "string|null",
  "name": "Governance Policies", "description": "string|null",
  "createdBy": "uuid", "createdByName": "string",
  "createdAt": "ISO-8601 UTC", "updatedAt": "ISO-8601 UTC"
}
```

---

## 5. Document & Version Endpoints

### Staff (`/api/consulting/admin`)
| Method & Path | Permission | Params / Query / Body | Response | Errors |
|---|---|---|---|---|
| `GET /documents` | `document.read` | Query: `organisationId?`, `folderId?` (`uuid\|'root'`), `projectId?`, `deliverableId?`, `category?`, `visibility?`, `search?`, `page`, `pageSize` | `200 { data: Document[], meta }` | `401, 403, 422` |
| `POST /organisations/:orgId/documents` | `document.write` | `multipart/form-data`: `file` (required) + `{ title?, description?, category?, folderId?, projectId?, deliverableId?, visibility?, changeNote? }` | `201 { data: DocumentDetail }` | `400, 401, 403, 404, 413, 422` |
| `GET /documents/:documentId` | `document.read` | Param: `documentId` (uuid) | `200 { data: DocumentDetail }` (adds `versions[]`) | `401, 403, 404, 422` |
| `PATCH /documents/:documentId` | `document.write` | Body (≥1): `{ title?, description?, category?, folderId?, projectId?, deliverableId?, visibility? }` | `200 { data: DocumentDetail }` | `401, 403, 404, 422` |
| `DELETE /documents/:documentId` | `document.write` | Param: `documentId` (uuid) | `204` (soft-archives; preserves versions & files) | `401, 403, 404, 422` |
| `GET /documents/:documentId/download` | `document.read` | Param: `documentId` (uuid) | `200` binary stream (see headers below) | `401, 403, 404, 422` |
| `GET /documents/:documentId/versions` | `document.read` | Param: `documentId` (uuid) | `200 { data: DocumentVersion[] }` (newest first) | `401, 403, 404, 422` |
| `POST /documents/:documentId/versions` | `document.write` | `multipart/form-data`: `file` (required) + `{ changeNote? }` | `201 { data: DocumentDetail }` | `400, 401, 403, 404, 409` (concurrency), `413, 422` |
| `GET /documents/:documentId/versions/:versionId/download` | `document.read` | Params: `documentId`, `versionId` (both uuid) | `200` binary stream | `401, 403, 404, 422` |

### Client (`/api/consulting/client`) — organisation always from session; `visibility='shared'` enforced
| Method & Path | Permission | Notes |
|---|---|---|
| `GET /documents` | `client.documents.read` | No `organisationId` or `visibility` query params (rejected `422`). |
| `POST /documents` | `client.documents.upload` | Multipart `file` + optional metadata (no `organisationId`, no `visibility`). |
| `GET /documents/:documentId` | `client.documents.read` | `internal` docs return `404`. |
| `PATCH /documents/:documentId` | `client.documents.upload` | Rename / move / relink within own org (no `visibility`). |
| `GET /documents/:documentId/download` | `client.documents.read` | Binary stream with security headers. |
| `GET /documents/:documentId/versions` | `client.documents.read` | `internal` docs return `404`. |
| `POST /documents/:documentId/versions` | `client.documents.upload` | Appends next version (`v+1`); never overwrites prior files. |
| `GET /documents/:documentId/versions/:versionId/download` | `client.documents.read` | Verifies `versionId` belongs to both `documentId` and caller's org. |
| *(no client DELETE)* | — | Soft-archive is staff-only (`document.write`). |

### Download Response Headers
```http
Content-Type: <allowlisted canonical MIME from DB>
Content-Length: <exact byte length>
Content-Disposition: attachment; filename="<ascii>"; filename*=UTF-8''<encoded>
X-Content-Type-Options: nosniff
Content-Security-Policy: default-src 'none'; sandbox
Cache-Control: private, no-store
X-Document-Version: <versionNumber>
ETag: "<sha256>"
```
*Frontend integration note (Developer 2):* Downloads require `Authorization: Bearer <token>`, so use `fetch()` with the token and trigger a `Blob` download — do **not** use unauthenticated `<a href="...">` links or query-string tokens.

**Document DTO (never exposes `storageKey` or `storageDriver`):**
```json
{
  "id": "uuid", "organisationId": "uuid", "organisationName": "string",
  "folderId": "uuid|null", "folderName": "string|null",
  "projectId": "uuid|null", "projectTitle": "string|null",
  "deliverableId": "uuid|null", "deliverableTitle": "string|null",
  "title": "Safeguarding Policy", "description": "string|null",
  "category": "policy", "visibility": "shared",
  "currentVersionId": "uuid", "currentVersionNumber": 2,
  "originalFilename": "Safeguarding Policy v2.pdf", "extension": "pdf",
  "mimeType": "application/pdf", "sizeBytes": 124560, "sha256Checksum": "64-hex",
  "currentChangeNote": "string|null",
  "lastUploadedBy": "uuid", "lastUploadedByName": "string", "lastUploadedAt": "ISO-8601 UTC",
  "createdBy": "uuid", "createdByName": "string", "updatedBy": "uuid",
  "createdAt": "ISO-8601 UTC", "updatedAt": "ISO-8601 UTC",
  "versions": []
}
```

---

## 6. Dependencies on Developer 1 Middleware & Integration
- Parent router middleware (`authenticate`, `requireUserType`, `attachScope`) in `modules/consulting/index.js` — **do not duplicate**.
- Permission additions in `core/middleware/authorize.js`.
- Existing `orgScope` (formerly `applyOrgScope`), `assertOrgInScope`, `validate`, `audit`, `AppError`, `errorHandler`, and `projectRepo.findVisible`.
- Optional wiring by Dev 1: `logoDocumentId` (`organisations`) and `documentVersionId` (`deliverables` feedback) using `document.repository.js` helpers (`existsInOrg`, `versionExistsInOrg`).
