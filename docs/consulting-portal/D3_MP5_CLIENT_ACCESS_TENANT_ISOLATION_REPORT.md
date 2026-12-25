# D3-MP5 — Client Document Access Restrictions, Project Isolation & Tenant Security Report

**Role:** Developer 3 — Document Management & Security Engineer  
**Date:** 2026-12-25  
**Branch:** `main`  
**HEAD Commit:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`

---

## 1. Executive Summary

A security-focused audit of client document access, folder isolation, version downloads, review authorization, and metadata leakage was executed. **One genuine Developer 3-owned metadata-leakage defect was confirmed and fixed minimally**:

- **Fixed Defect (`folder.repository.js` + `folder.service.js:get()`):** `countChildren()` and `countDocuments()` inside `GET /client/folders/:folderId` did **not** apply `restrictToProjectMembership` (`ct_project_members`) when counting subfolders and shared documents inside an org-level folder (`project_id IS NULL`), leaking counts of unassigned projects' subfolders/documents to `client_manager`. Both helpers now accept an optional `{ scope }` parameter applied by `folder.service.js:get()`, while preserving unscoped counts for internal `archive()` / `update()` integrity checks.

Critical **non-Developer-3 security dependencies remain open** (specifically: `client_admin` and `client_director` still hold org-wide project access without `ct_project_members` restriction, and purchased-document entitlement rules remain undefined in the DB).

**Milestone Status:** **B. CONDITIONALLY READY — INDEPENDENT D3-MP6 WORK MAY PROCEED; SECURITY ACCEPTANCE PENDING**  
**Production Release Readiness:** **NO-GO** (pending Developer 1 scoping decision, entitlement rule, live MySQL 8 integration suite, live ClamAV/S3, and browser QA).

---

## 2. Repository Branch & HEAD

- **Branch:** `main`
- **HEAD:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`

---

## 3. Current Working-Tree Status

- Modified (D3-MP3, preserved): `backend/src/modules/consulting/folders/folder.service.js`
- Modified (D3-MP5): `backend/src/modules/consulting/folders/folder.repository.js`, `backend/src/modules/consulting/folders/folder.service.js`
- Pre-existing Vite cache: `frontend/node_modules/.vite/deps/_metadata.json`
- Untracked D3 reports: `D3_MP1`–`D3_MP5`.

---

## 4. Previous Milestone Findings Reverified

- `client.dashboard` removed from all 5 client roles in `authorize.js` (committed at `95a9a68`); immune to stale `ct_settings` overrides.
- `folder.service.js:update()` D3-MP3 non-empty folder project reassignment guard (`409`) preserved.
- `document.service.js:resolveLinks()` and `findVersionForDownload()` verified intact.

---

## 5. Current Role & Project Scope Matrix

| Role | `orgScope` | `restrictToProjectMembership` | `document.read` / `client.documents.read` | Write / Upload | Dashboard |
|---|---|---|---|---|---|
| `super_admin` | All orgs | No | Yes | Yes | Staff `/overview` |
| `admin` | All orgs | No | Yes | Yes | Staff `/overview` |
| `consultant` | Assigned orgs (`ct_staff_assignments`) | No | Yes | Yes | Staff `/overview` |
| `trainer` | Assigned orgs (`ct_staff_assignments`) | No | Yes | **No** | Staff `/overview` |
| `client_admin` | Own org | **No** *(D1 handoff)* | Yes (`shared` only) | Yes (`shared` only) | **Blocked** |
| `client_director` | Own org | **No** *(D1 handoff)* | Yes (`shared` only) | Yes (`shared` only) | **Blocked** |
| `client_manager` | Own org | **Yes** (`ct_project_members`) | Yes (`shared` + org-wide) | Yes (`shared` + member projects) | **Blocked** |
| `client_training_coordinator` | Own org | No | Yes (`shared` only) | **No** | **Blocked** |
| `client_learner` | Own org | No (`restrictToSelfTraining: true`) | **No** | **No** | **Blocked** |

---

## 6. Effective Runtime Permission Configuration

- `authorize.js:loadRolePermissionsFromDb()` loads `ct_settings` key `rbac.role_permissions` and filters through `ALL_CLIENT_PERMISSION_KEYS` / `ALL_STAFF_PERMISSION_KEYS`.
- Because `client.dashboard` was removed from `DEFAULT_CLIENT_PERMISSIONS`, stale DB overrides cannot re-grant `client.dashboard`.
- Live DB row inspection of `ct_settings` was **not** executed in this sandbox (no MySQL access).

---

## 7. Cross-Organisation Tenant Isolation Results

- All document, folder, project, deliverable, and review queries enforce `orgScope()` / `assertOrgInScope()`.
- Out-of-scope or cross-organisation IDs return `404` (never `403`, preventing existence leakage).
- Status: **VERIFIED AND WORKING** (source + isolated checks); live MySQL verification pending.

---

## 8. Same-Organisation Project Isolation Results

- **`client_manager`:** **VERIFIED AND WORKING** — enforced via `visibleProjectIds(scope)` in `document.repository.js`, `folder.repository.js`, `deliverable.service.js`, and (now) `folder.service.js:get()` counts (`subfolderCount`, `documentCount`).
- **`client_admin` / `client_director`:** **BLOCKED BY DEPENDENCY** — `authorize.js:buildScope()` does **not** set `restrictToProjectMembership` for these roles, so they currently see unassigned projects and project documents inside their own organisation. (Changing this also impacts `denyProjectScoped` in D1-owned training/certificate/jobs routes.)

---

## 9. Organisation Document Entitlement Findings

- Only `Organisation.servicesPurchased` (free-text `TEXT`) exists in `schema.prisma`; **no document-level payment/entitlement model exists**.
- Existing access relies on `organisation_id` + `visibility = 'shared'` (+ `ct_project_members` for `client_manager`).
- `servicesPurchased` is **never** parsed for authorization (safe).
- Exact entitlement semantics require **Developer 1 / client sign-off**; no parallel entitlement system was invented.

---

## 10. Document & Folder Access Verification

- `visibleDocumentFilter()` enforces `orgScope`, `archived_at IS NULL`, `visibility = 'shared'` for clients, and project membership for `client_manager`.
- `visibleFolderFilter()` enforces `orgScope`, `archived_at IS NULL`, and project membership for `client_manager`.
- `client_manager` cannot detach project documents or folders into org-wide scope (`403`).

---

## 11. Document-Version Download Verification

- `findVersionForDownload(c, documentId, existing.organisation_id, targetVersionId)` rejects any unrelated `versionId` or cross-org `versionId` (`404`).
- `storage_key` and `storage_driver` are excluded from all download and metadata DTOs.
- Status: **VERIFIED AND WORKING** (isolated checks in D3-MP4 + code audit).

---

## 12. Document-Review Authorization Results

- `document-review.service.js` (D1-owned, read-only audited):
  - Rejects staff attempts to submit client review/approval (`403`).
  - Rejects client reviews on `internal` documents (`404`).
  - Rejects unrelated `versionId` (`404`).
  - Requires `client.documents.approve` for approvals and prior `review_requested`.

---

## 13. Direct Identifier Substitution Test Results

- `organisationId`: `404` on cross-org, `422` on invalid UUID (`PASS`, D3-MP2).
- `projectId`: `422` on cross-project mismatch, `404` on cross-org/inaccessible (`PASS`, D3-MP3/MP4).
- `folderId`: `404` on cross-org parent, `422` on cross-project parent, `422` on traversal name (`PASS`, D3-MP2/MP3).
- `deliverableId`: `422` on cross-project, `404` on cross-org/nonexistent (`PASS`, D3-MP4).
- `versionId`: `404` on unrelated document version (`PASS`, D3-MP4).

---

## 14. Search, Metadata & Pagination Leakage Checks

- **Defect Found & Fixed:** `folder.service.js:get()` returned unscoped `subfolderCount` and `documentCount` (including unassigned project subfolders/docs inside org-level folders) to `client_manager`. Fixed via optional `{ scope }` filter in `folder.repository.js`.
- `document.repository.js:list()` and `folder.repository.js:list()` apply `visibleDocumentFilter()` / `visibleFolderFilter()` **before** `db.paginate()`, so pagination totals never include unauthorised records.
- Explicit allowlists exclude `storage_key` and `storage_driver`.

---

## 15. Confirmed Security Defects

| ID | Owner | Severity | Defect | Status |
|---|---|---|---|---|
| **D3-MP5-1** | **Developer 3** | Medium | `folder.repository.js:countChildren` / `countDocuments` called from `folder.service.js:get()` leaked counts of unassigned project subfolders & shared docs inside org-level folders to `client_manager`. | **FIXED AND VERIFIED** |
| **D3-MP5-2** | **Developer 1** | High | `client_admin` and `client_director` bypass `ct_project_members` (`restrictToProjectMembership` applies only to `client_manager`). | **BLOCKED BY DEPENDENCY** |
| **D3-MP5-3** | **Developer 1** | Medium | Purchased-document entitlement rule is undefined in DB (`servicesPurchased` is free-text only). | **BLOCKED BY DEPENDENCY** |

---

## 16. Exact Developer 3 Fixes Implemented

1. `backend/src/modules/consulting/folders/folder.repository.js`: Added optional `{ scope = null }` parameter to `countChildren()` and `countDocuments()`, applying `visibleFolderFilter` / `orgScope` / `visibility = 'shared'` / `visibleProjectIds(scope)` when `scope` is passed. Unscoped internal calls (`archive()`, `update()`) remain unchanged.
2. `backend/src/modules/consulting/folders/folder.service.js`: Passed `{ scope }` into `repo.countChildren()` and `repo.countDocuments()` inside `get()`.

---

## 17. Persistent Regression Tests & Isolated Checks

- Zero new files created (strictly minimal change). Isolated verification script confirmed all 4 D3-MP5 checks pass:
  - `PASS 1`: scoped `countChildren` emits `ct_project_members` filter.
  - `PASS 2`: scoped `countDocuments` emits `visibility = 'shared'` AND `ct_project_members` filter.
  - `PASS 3`: unscoped `archive()`/`update()` integrity counts remain preserved.
  - `PASS 4`: role matrix invariants verified (`client_learner` has no consulting doc perms, `trainer` has no `document.write`, no client role has `client.dashboard`).

---

## 18. Database & Storage Verification

- Live MySQL 8 integration suite (`documents-cross-tenant.test.js`, `mp7-full-matrix.test.js`) was **not** executed in this sandbox (no DB TCP access).
- `AV_SCANNER_ENABLED` / `REQUIRE_CLEAN_SCAN` / `STORAGE_DRIVER` remain unset in local `backend/.env` (addressed in D3-MP6).

---

## 19. Browser & Responsive UI Verification

- **Status:** **BLOCKED BY DEPENDENCY** — no live browser session or running test server inside this sandbox.
- Live checks for admin/client workflows, post-logout/account-switch state clearing, and 390/768/1366/1920px viewports remain pending for Developer 2 / QA.

---

## 20. Exact Commands & Test Results

| Check | DB | Total | Passed | Failed | Skipped |
|---|---|---:|---:|---:|---:|
| D3-MP5 isolated folder count scoping & role matrix script | None (stubbed) | 4 | 4 | 0 | 0 |
| D3-MP4 isolated versioning & deliverable link checks | None (stubbed) | 7 | 7 | 0 | 0 |
| D3-MP3 isolated folder/project isolation checks | None (stubbed) | 6 | 6 | 0 | 0 |
| D3-MP2 isolated org-doc contract checks | None | 9 | 9 | 0 | 0 |
| Backend unit tests (storage, AV, drivers, permissions) | None | 21 | 20 | 0 | 1 (Windows symlink `EPERM`) |
| Frontend routes & security tests | None | 8 | 8 | 0 | 0 |

---

## 21. Files Created and Modified

- **Modified (D3-MP5):** `backend/src/modules/consulting/folders/folder.repository.js`, `backend/src/modules/consulting/folders/folder.service.js`
- **Created:** `docs/consulting-portal/D3_MP5_CLIENT_ACCESS_TENANT_ISOLATION_REPORT.md`

---

## 22. Previous Milestone Regression Results

- D3-MP3 `folder.service.js:update()` non-empty project reassignment check (`409`) remains intact.
- D3-MP2 org-level uploads and `uploadLogo()` untouched.
- D3-MP4 versioning and `resolveLinks()` untouched.

---

## 23. Developer 1 / 2 / 4 Handoffs

- **Developer 1:** Decide `client_admin`/`client_director` `ct_project_members` policy (and decouple `denyProjectScoped`); define purchased-document entitlement rule; verify live `ct_settings` (`rbac.role_permissions`) row; run cross-tenant suite on isolated MySQL 8 `beaumont_test`.
- **Developer 2:** Verify client browser state clearing on logout/account switch, confirm inline org/project/deliverable document panels (D3-MP2/MP3/MP4 handoffs), and execute responsive QA (390–1920px).
- **Developer 4 (QA):** Execute independent multi-role, cross-tenant, and same-org project isolation acceptance suite on live MySQL 8 + browser.

---

## 24. Remaining Security Risks Prioritised (P0–P3)

| Priority | Risk | Owner |
|---|---|---|
| **P1** | `client_admin` / `client_director` bypass `ct_project_members` in same org | Developer 1 |
| **P1** | `AV_SCANNER_ENABLED` / `REQUIRE_CLEAN_SCAN` unset in local `.env` | Ops / D3-MP6 |
| **P2** | No purchased-document entitlement model beyond `shared` visibility | Developer 1 |
| **P2** | In-memory `uploadRateLimit` store (single-instance only) | Developer 3 / Ops |
| **P2** | Symlink escape test skipped on Windows (`EPERM`) | CI / Linux |
| **P2** | Legacy backend tests still expect `/client/dashboard` `200` | Developer 1 |

---

## 25. Git Diff & Ownership Confirmation

- Only Developer 3-owned files (`folder.repository.js`, `folder.service.js`) and the D3-MP5 report were modified/created.
- Zero Developer 1, Developer 2, or Developer 4 files touched.

---

## 26. Readiness for D3-MP6

Independent **D3-MP6** work (secure upload/download, ClamAV, S3, Linux symlink verification, and rate-limit readiness) **may proceed** without waiting for Developer 1's `client_admin`/`client_director` policy decision.

---

## 27. Final GO / NO-GO Decision

1. **Are all consulting client roles restricted to assigned projects?** **No** — only `client_manager`; `client_admin`/`client_director` remain org-wide (D1 dependency).
2. **Is cross-organisation document access prevented?** Yes (source + isolated checks; live DB pending).
3. **Is same-organisation unassigned project access prevented?** For `client_manager` yes (including fixed folder counts); for `client_admin`/`client_director` **no** (D1 dependency).
4. **Are document listing and search results securely scoped?** Yes (`db.paginate()` runs after visibility filters).
5. **Are folder operations securely scoped?** Yes (including D3-MP5 count leakage fix).
6. **Are document version downloads secure?** Yes.
7. **Are unauthorised review operations rejected?** Yes in code (`document-review.service.js`).
8. **Is organisation-level document entitlement clearly defined?** **No** (D1 clarification needed).
9. **Are legitimate administrative workflows preserved?** Yes.
10. **Are previous milestone regression tests passing?** Yes (all isolated checks passed).
11. **Was actual browser verification completed?** **No** (sandbox blocked).
12. **Was actual database integration verification completed?** **No** (sandbox blocked).
13. **Were only Developer 3-owned files modified?** Yes.
14. **Are Developer 1 or Developer 2 security dependencies pending?** Yes.
15. **Can Developer 3 safely proceed with independent D3-MP6 work?** **Yes.**
16. **Is the application safe for production release?** **No** (pending D1 scoping, entitlement, live AV/S3, MySQL 8, and browser QA).

### Final Milestone Status: **B. CONDITIONALLY READY — INDEPENDENT D3-MP6 WORK MAY PROCEED; SECURITY ACCEPTANCE PENDING**

*(Stopped after completing D3-MP5 — waiting for approval before starting D3-MP6.)*
