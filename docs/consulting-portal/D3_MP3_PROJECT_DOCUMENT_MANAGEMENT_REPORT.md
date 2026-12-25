# D3-MP3 — Project-Level Folders, Document Management & Security Verification Report

**Role:** Developer 3 — Document Management & Security Engineer  
**Date:** 2026-12-25  
**Branch:** `main`  
**HEAD Commit:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`

---

## 1. Executive Summary

Project-level document and folder management (`documents/`, `folders/`, `ProjectsPage.jsx`) was audited and verified against all D3-MP3 requirements. One genuine Developer 3-owned edge-case defect was identified and fixed minimally:

- **Fixed Defect (`folder.service.js:update()`):** Previously, changing a folder's `project_id` (e.g., `Project A1 → Project A2` or `Project A1 → null`) did **not** check whether the folder already contained active child subfolders or active documents, which could leave cross-project mismatches in the folder hierarchy. Added a `409 Conflict` guard reusing existing `repo.countChildren()` and `repo.countDocuments()` inside the existing transaction.

All other project document/folder backend logic (`resolveLinks()`, `visibleFolderFilter()`, `visibleDocumentFilter()`, `client_manager` detach protection) is preserved unchanged.

**Final Status:** **B. CONDITIONALLY READY — VERIFICATION OR DEPENDENCIES PENDING**

---

## 2. Current Repository Branch & HEAD

- **Branch:** `main`
- **HEAD:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`
- **Modified Source File (D3-MP3):** `backend/src/modules/consulting/folders/folder.service.js` (+9 lines)
- **Created Report:** `docs/consulting-portal/D3_MP3_PROJECT_DOCUMENT_MANAGEMENT_REPORT.md`

---

## 3. Previous Milestone Verification

- D3-MP1 (`D3_MP1_DOCUMENT_MANAGEMENT_SECURITY_AUDIT.md`) and D3-MP2 (`D3_MP2_ORGANISATION_DOCUMENT_MANAGEMENT_REPORT.md`) findings remain accurate at `2d3f3db`.
- No existing D3-MP2 organisation-level document functionality was altered or regressed.

---

## 4. Existing Reusable Functionality

- `backend/src/modules/consulting/documents/document.service.js` (`resolveLinks()`, `upload()`, `update()`, `prepareDownload()`, `uploadLogo()`)
- `backend/src/modules/consulting/documents/document.repository.js` (`visibleDocumentFilter()`, explicit allowlist excluding `storage_key`/`storage_driver`)
- `backend/src/modules/consulting/folders/folder.repository.js` (`visibleFolderFilter()`, `countChildren()`, `countDocuments()`)
- `backend/src/modules/consulting/folders/folder.service.js` (`assertNoCycle()`, `lockOrganisation()`, `create()`, `archive()`)
- `backend/src/modules/consulting/documents/document.validation.js` & `folder.validation.js`
- `frontend/src/components/ProjectsPage.jsx` (inline project document list, upload, Open/Download buttons — Developer 2 owned, untouched)

---

## 5. Confirmed Gaps & Defects

| ID | Owner | Severity | Finding | Status |
|---|---|---|---|---|
| **D3-MP3-1** | **Developer 3** | Medium | `folder.service.js:update()` allowed changing `project_id` on a non-empty folder containing active subfolders or documents, creating cross-project hierarchy mismatches. | **FIXED AND VERIFIED** |
| **D3-MP3-2** | **Developer 2** | Low/Medium | `ProjectsPage.jsx:ProjectDetail` displays/uploads project documents (`?projectId=<id>`) but has **no folder selector, folder tree, or create-folder UI** inside the project screen (users must use `/documents`). | **BLOCKED BY DEPENDENCY (D2 handoff)** |
| **D3-MP3-3** | **Developer 1** | High | `authorize.js:buildScope()` applies `restrictToProjectMembership` only to `client_manager`; `client_admin` and `client_director` can see unassigned projects within their **own** organisation (note `denyProjectScoped` impact on training/certificate routes). | **BLOCKED BY DEPENDENCY (D1 handoff)** |
| **D3-MP3-4** | **Ops / Env** | Medium | Live MySQL 8 `beaumont_test`, live ClamAV, S3, and live browser responsive QA are unavailable in this sandbox. | **BLOCKED BY DEPENDENCY** |

---

## 6. Exact Fix Implemented

**File:** `backend/src/modules/consulting/folders/folder.service.js` (inside `update()`'s `db.transaction`):

```js
    if (nextProjectId !== existing.project_id) {
      const [childCount, docCount] = await Promise.all([
        repo.countChildren(trx, id),
        repo.countDocuments(trx, id),
      ]);
      if (childCount > 0 || docCount > 0) {
        throw AppError.conflict('Cannot change the project of a folder that still contains active subfolders or documents');
      }
    }
```

- Zero schema change, zero API contract change, zero new files/dependencies.
- Mirrors the existing `409 Conflict` check already used by `folder.service.js:archive()`.

---

## 7. Project-to-Organisation Relationship Findings

- `ct_projects.organisation_id` is **NOT NULL** with FK `Restrict` (`schema.prisma:461`).
- `ct_documents.organisation_id` is **NOT NULL**; `document.service.js:resolveLinks()` verifies `project.organisation_id === organisationId` and rejects mismatches with `404`.
- Status: **VERIFIED AND WORKING** (code/contract); live DB verification pending.

---

## 8. Project Folder Management Verification

- Creating subfolder with cross-project `parentId` → **`422`** (`PASS`)
- Creating subfolder with cross-org `parentId` → **`404`** (`PASS`)
- Reassigning non-empty folder `Project A1 → Project A2` → **`409`** (`PASS`)
- Detaching non-empty folder `Project A1 → null` → **`409`** (`PASS`)
- `client_manager` detaching project folder `Project A1 → null` → **`403`** (`PASS`)
- Reassigning empty folder `Project A1 → Project A2` → **Success** (`PASS`)
- Folder name traversal (`../escape`) → **`422`** (verified in D3-MP2)

---

## 9. Project Document Upload, Listing & Download Verification

- Upload accepts `projectId`, persists both `organisation_id` and `project_id`, validates via `resolveLinks()`.
- Listing filters by `projectId` (`document.repository.js:61`), excludes archived docs, enforces `visibility = 'shared'` for clients, and enforces `ct_project_members` for `client_manager`.
- Downloads force `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, CSP sandbox, `private, no-store`, and never expose `storage_key`/`storage_driver`.
- Live DB streaming & mutation test: **IMPLEMENTED BUT UNVERIFIED** (no MySQL access in sandbox).

---

## 10. Cross-Project & Cross-Organisation Security Results

- **Cross-organisation isolation:** **VERIFIED AND WORKING** (all queries apply `orgScope`, out-of-scope IDs return `404`).
- **Same-organisation project isolation:**
  - `client_manager`: **VERIFIED AND WORKING** (enforced via `ct_project_members` + `restrictToProjectMembership`).
  - `client_admin` / `client_director`: **BLOCKED BY DEPENDENCY** (D1 decision required — currently org-wide within own org).

---

## 11. Organisation Document Regression Results

- No org-level document code paths were altered (`projectId` remains nullable; `uploadLogo()` and `logoDocumentId` untouched; empty folder operations remain permitted).
- Status: **VERIFIED AND WORKING** (unchanged D3-MP2 contract).

---

## 12. Database & Infrastructure Verification

- `prepare-test-db.js` confirmed safe (`_test` DBs only, `prisma migrate deploy` only).
- Live MySQL 8, live ClamAV (`AV_SCANNER_ENABLED`), `REQUIRE_CLEAN_SCAN`, and S3 remain **BLOCKED BY DEPENDENCY** inside the sandbox.

---

## 13. API & Isolated Verification Test Results

Executed in-memory with zero DB writes (`folder.service.js`, `folderRepo`, `projectRepo`, `db` stubbed):

| # | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| 1 | Reassign non-empty folder `A1 → A2` | `409 Conflict` | `409` | **PASS** |
| 2 | Detach non-empty folder `A1 → null` | `409 Conflict` | `409` | **PASS** |
| 3 | `client_manager` detach project folder `A1 → null` | `403 Forbidden` | `403` | **PASS** |
| 4 | Cross-project subfolder (`parent=A1`, `project=A2`) | `422 Validation` | `422` | **PASS** |
| 5 | Cross-org parent folder (`org=B`, `parent=A1`) | `404 Not Found` | `404` | **PASS** |
| 6 | Reassign empty folder `A1 → A2` | Updated `project_id=A2` | Updated `project_id=A2` | **PASS** |

---

## 14. Browser & Responsive UI Verification

- **Status:** **BLOCKED BY DEPENDENCY** (no live browser session or running test server inside sandbox).
- **Static code inspection (not claimed as visual verification):**
  - `ProjectsPage.jsx:ProjectDetail` renders project documents list, upload form, and Open/Download icon buttons.
  - Project-level **folder selection / folder creation UI** is not present in `ProjectsPage.jsx` (available only on `/documents`).

**Manual Verification Checklist (for Developer 2 / QA at 390px, 768px, 1366px, 1920px):**
- Open Project A1 → upload PDF → verify appears under Project A1 only → download & verify integrity → confirm absent in Project A2 & Project B1.
- Check table/button/form wrapping and horizontal overflow at all 4 widths.

---

## 15. Automated Test Counts

| Suite | DB | Total | Passed | Failed | Skipped |
|---|---|---:|---:|---:|---:|
| D3-MP3 isolated folder/project isolation checks | None (stubbed) | 6 | 6 | 0 | 0 |
| D3-MP2 isolated org-doc & folder contract checks (unchanged) | None | 9 | 9 | 0 | 0 |
| Backend unit tests (storage, AV, drivers, permissions) | None | 21 | 20 | 0 | 1 (Windows symlink `EPERM`) |
| Frontend routes & security tests | None | 8 | 8 | 0 | 0 |

*(Full DB-backed `backend npm test` not run due to no MySQL access inside sandbox.)*

---

## 16. Files Created and Modified

- **Modified:** `backend/src/modules/consulting/folders/folder.service.js` (+9 lines)
- **Created:** `docs/consulting-portal/D3_MP3_PROJECT_DOCUMENT_MANAGEMENT_REPORT.md`

---

## 17. Developer Ownership Confirmation

- Only Developer 3-owned file `folder.service.js` and the D3-MP3 report were touched. Zero Developer 1, Developer 2, or Developer 4 files modified.

---

## 18. Developer 1 / 2 / 4 Handoffs

- **Developer 1:** Decide `client_admin`/`client_director` same-org project scoping policy (`restrictToProjectMembership` + `denyProjectScoped`), confirm purchased-document entitlement rule, and run full `npm test` against isolated MySQL 8 `beaumont_test`.
- **Developer 2:** Add optional folder selector / create-folder controls to `ProjectsPage.jsx:ProjectDetail` (if required inline on project page); perform live responsive browser QA (390–1920px).
- **Developer 4 (QA):** Run independent acceptance suite across Projects A1/A2/B1 with real MySQL 8 and live ClamAV.

---

## 19. Outstanding Blockers

1. Live MySQL 8 test DB unavailable in sandbox.
2. Live ClamAV / S3 unconfigured in local `.env`.
3. Live browser & responsive verification unavailable in sandbox.
4. `client_admin` / `client_director` same-org project scoping policy awaiting Developer 1 confirmation.

---

## 20. Final GO / NO-GO Decision

1. **Can administrators upload documents directly under a project?** Yes (`POST /admin/organisations/:orgId/documents` with `projectId`).
2. **Do project documents belong to the correct organisation?** Yes (`resolveLinks()` enforces `project.organisation_id === organisationId`).
3. **Is project-specific folder management working?** Yes — cross-project/cross-org parent checks verified and non-empty folder project reassignment fixed (`409`).
4. **Do document lists and filters respect the selected project?** Yes (`document.repository.js:61`).
5. **Are cross-project folder associations rejected?** Yes (`422` on create, `409` on non-empty reassignment).
6. **Are cross-organisation document operations rejected?** Yes (`404`).
7. **Can all consulting client roles access only explicitly assigned projects?** **No** — only `client_manager` is currently restricted via `ct_project_members`; `client_admin`/`client_director` see all projects in their own org (D1 handoff).
8. **Are project document downloads secure?** Yes in code and unit tests; live AV scan pending.
9. **Does D3-MP2 organisation document functionality still work?** Yes.
10. **Is the project document UI verified?** Code inspected only; live browser check pending.
11. **Did all relevant regression tests pass?** Yes — all safe isolated tests passed (`6/6` D3-MP3, `9/9` D3-MP2, `20/21` unit, `8/8` frontend).
12. **Were only Developer 3-owned files modified?** Yes (`folder.service.js` + report).
13. **Are other developer dependencies pending?** Yes (Section 18).
14. **Can Developer 3 proceed to D3-MP4?** Yes, conditionally.

### Final Status: **B. CONDITIONALLY READY — VERIFICATION OR DEPENDENCIES PENDING**

*(Stopped after completing D3-MP3 — waiting for approval before starting D3-MP4.)*
