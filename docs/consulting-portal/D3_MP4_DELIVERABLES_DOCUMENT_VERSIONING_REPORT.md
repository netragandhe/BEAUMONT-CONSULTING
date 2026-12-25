# D3-MP4 — Project-wise Deliverables, Document Linking, Versioning & Security Verification Report

**Role:** Developer 3 — Document Management & Security Engineer  
**Date:** 2026-12-25  
**Branch:** `main`  
**HEAD Commit:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`

---

## 1. Executive Summary

Project-wise deliverables, document-to-deliverable linking, immutable document versioning, version downloads, and document-review integration were audited and verified. **Zero confirmed defects were found in Developer 3-owned backend files**, so **no production source files were modified** in D3-MP4 (the D3-MP3 fix in `folder.service.js` remains intact).

Key cross-team gaps / pending verifications:

1. **Developer 2 UI Gaps:** `DeliverablesPage.jsx:DeliverableDetail` displays deliverable metadata and feedback history only — it does **not** render the linked `d.documents` array returned by `GET /deliverables/:id`, nor inline document upload/linking/version-history controls. `ProjectsPage.jsx:ProjectDetail` also does not show inline project deliverables.
2. **Developer 1 Coordination:** `deliverable.service.js:addFeedback()` verifies `documentVersionId` belongs to the same organisation and is visible in scope, but does not strictly require `doc.deliverable_id === id`. `client_admin`/`client_director` same-org project scoping policy (`restrictToProjectMembership`) remains pending.
3. **Environment Verification Pending:** Live MySQL 8 integration tests, live ClamAV/S3, and live browser responsive QA (390/768/1366/1920px) are unavailable in this sandbox.

**Final Status:** **B. CONDITIONALLY READY — VERIFICATION OR DEPENDENCIES PENDING**

---

## 2. Repository Branch & HEAD

- **Branch:** `main`
- **HEAD:** `2d3f3db47009f6d33f5505a8f5a0b6e969ab1bd8`

---

## 3. Current Working-Tree Status

- Modified (from D3-MP3, preserved): `backend/src/modules/consulting/folders/folder.service.js`
- Pre-existing Vite cache: `frontend/node_modules/.vite/deps/_metadata.json`
- Untracked reports: `D3_MP1_DOCUMENT_MANAGEMENT_SECURITY_AUDIT.md`, `D3_MP2_ORGANISATION_DOCUMENT_MANAGEMENT_REPORT.md`, `D3_MP3_PROJECT_DOCUMENT_MANAGEMENT_REPORT.md`, and this report.

---

## 4. Previous Milestone Verification

- D3-MP1, D3-MP2, and D3-MP3 findings remain valid at `2d3f3db`.
- D3-MP3 non-empty folder project-reassignment protection (`folder.service.js:186-195`) is preserved untouched.

---

## 5. Existing Functionality Preserved

- `backend/src/modules/consulting/documents/document.service.js` (`resolveLinks()`, `upload()`, `uploadVersion()`, `prepareDownload()`, `cleanupStoredFile()`)
- `backend/src/modules/consulting/documents/document.repository.js` (immutable versions, explicit SQL allowlists)
- `backend/src/modules/consulting/deliverables/deliverable.service.js` (D1-owned, read-only verified)
- `backend/src/modules/consulting/document-reviews/document-review.service.js` (D1-owned, read-only verified)
- `backend/src/modules/consulting/folders/folder.service.js` (D3-MP3 fix preserved)

---

## 6. Actual Client Requirement Coverage

| Requirement Area | Status | Evidence |
|---|---|---|
| Deliverables belong to valid projects | VERIFIED AND WORKING | `schema.prisma:532-548`, `deliverable.service.js:108-120` |
| Documents link securely to project deliverables | VERIFIED AND WORKING | `document.service.js:258-296`, isolated tests #1–3 |
| Cross-project & cross-org deliverable links rejected | VERIFIED AND WORKING | `422` cross-project, `404` cross-org (`PASS`) |
| Immutable document versioning & version history | VERIFIED AND WORKING | `document.service.js:340-475` |
| Concurrent version upload safety & rollback cleanup | VERIFIED AND WORKING | `forUpdate: true` + optimistic `current_version_number` guard, isolated tests #6–7 |
| Secure current & historical version downloads | VERIFIED AND WORKING | `findVersionForDownload`, isolated tests #4–5 |
| Document review & approval integration | VERIFIED AND WORKING (code) | `document-review.service.js` |
| Inline deliverable documents & versions UI | BLOCKED BY DEPENDENCY (D2) | Not rendered in `DeliverablesPage.jsx` |
| Live DB, AV/S3, and responsive browser QA | BLOCKED BY DEPENDENCY | No MySQL/AV/S3/browser in sandbox |

---

## 7. Deliverable-to-Project Relationship Verification

- `ct_deliverables.project_id` and `organisation_id` are **NOT NULL** with `Restrict` FKs.
- `deliverable.service.js:create()` derives `organisation_id` from the parent project (`project.organisation_id`), ignoring client input.
- `deliverable.validation.js` uses `.strict()` and omits `projectId` from `updateDeliverable` — deliverables cannot be reassigned to another project.
- `deliverable.service.js:visibleDeliverableFilter()` scopes every deliverable read through `projectRepo.visibleProjectIds(scope)`.

---

## 8. Document-to-Deliverable Linking Verification

- `document.service.js:resolveLinks()` verifies:
  1. `deliverableId` exists in `organisationId` and its parent project is visible in `req.scope`.
  2. Explicit `projectId` matches `deliverable.project_id` (`422` on mismatch).
  3. `resolvedProjectId` is set to `deliverable.project_id`.
  4. Any `folderId` belongs to `organisationId`, is visible in scope, and matches `resolvedProjectId` when project-scoped.

---

## 9. Versioning & Version-History Verification

- Initial upload creates `version_number: 1` and updates `current_version_id` / `current_version_number: 1` inside `db.transaction`.
- `uploadVersion()` locks the document row (`forUpdate: true`), increments `version_number`, and updates `ct_documents` with an optimistic concurrency condition (`WHERE id = documentId AND current_version_number = current.current_version_number`). Conflict returns `409` and cleans up the promoted file.
- Previous `ct_document_versions` rows are never overwritten.
- `listVersions()` orders `version_number DESC` and never selects `storage_key` or `storage_driver`.

---

## 10. Secure Download Verification

- `prepareDownload()` calls `findVersionForDownload(null, documentId, existing.organisation_id, targetVersionId)`.
- Substituting a `versionId` from another document or organisation returns **`404`**.
- Download DTO omits `storageKey` / `storage_key` / `storage_driver`.
- `REQUIRE_CLEAN_SCAN` gate remains enforced when enabled (`assertCleanScanForDownload()`).
- Response headers force `attachment`, `nosniff`, CSP sandbox, and `private, no-store`.

---

## 11. Review & Approval Verification

- `document-review.service.js` (D1-owned, read-only audited):
  - Binds every review/approval to `(document_id, document_version_id, organisation_id)`.
  - `findVersionOr404()` rejects unrelated `versionId` (`404`).
  - Staff cannot submit client reviews/approvals (`403`).
  - Clients cannot review `internal` documents (`404`).
  - Approvals require `client.documents.approve` and a prior `review_requested` record.
  - Append-only table preserves review history across new versions.

---

## 12. Confirmed Defects

- **Developer 3 Backend Defects:** **None confirmed.**
- **Cross-Team Gaps (handoffs only, NOT modified):**
  - **UI-1 (Developer 2):** `DeliverablesPage.jsx:DeliverableDetail` does not display linked `d.documents`, upload/link controls, or version history.
  - **UI-2 (Developer 2):** `ProjectsPage.jsx:ProjectDetail` does not display inline project deliverables.
  - **D1-1 (Developer 1):** `deliverable.service.js:addFeedback()` verifies `documentVersionId` is in the same org and visible in scope, but does not strictly assert `doc.deliverable_id === id`.
  - **D1-2 (Developer 1):** `client_admin`/`client_director` same-org project scoping decision remains pending.

---

## 13. Exact Fixes Implemented

None. Zero production defects were confirmed within Developer 3 ownership.

---

## 14. Files Created and Modified

- **Created:** `docs/consulting-portal/D3_MP4_DELIVERABLES_DOCUMENT_VERSIONING_REPORT.md`
- **Modified in D3-MP4:** None (D3-MP3 fix in `folder.service.js` preserved untouched).

---

## 15. API & Isolated Verification Test Results

Executed in-memory (stubbed `db`, `storage`, `projectRepo`, `folderRepo`, `docRepo` — zero real DB writes):

| # | Scenario | Expected | Actual | Result |
|---|---|---|---|---|
| 1 | Cross-project deliverable link (`PROJ_A1` + `DEL_D2` in `PROJ_A2`) | `422` | `422` | **PASS** |
| 2 | Cross-org deliverable link (`ORG_A` + `DEL_D3` in `ORG_B`) | `404` | `404` | **PASS** |
| 3 | Nonexistent deliverable link | `404` | `404` | **PASS** |
| 4 | Download with unrelated `versionId` | `404` | `404` | **PASS** |
| 5 | Valid version download hides `storageKey` | `versionNumber: 1`, no key | `versionNumber: 1`, no key | **PASS** |
| 6 | Concurrent `uploadVersion` conflict | `409` + file cleanup | `409`, 1 file removed | **PASS** |
| 7 | DB failure during `uploadVersion` | Error thrown + file cleanup | Thrown, 1 file removed | **PASS** |

*(Clearly classified as mocked/isolated unit-level service checks — NOT live MySQL integration tests.)*

---

## 16. Database & Storage Verification

- `prepare-test-db.js` confirmed safe (`_test` DBs only, `prisma migrate deploy` only).
- Live MySQL 8, live ClamAV (`AV_SCANNER_ENABLED`), `REQUIRE_CLEAN_SCAN`, and S3 remain **BLOCKED BY DEPENDENCY** in this sandbox.

---

## 17. Browser & Responsive UI Verification

- **Status:** **BLOCKED BY DEPENDENCY** (no live browser session or running server with isolated DB inside sandbox).
- **Static code inspection (not claimed as visual verification):**
  - `DeliverablesPage.jsx:DeliverableDetail` renders details + append-only feedback history only; linked documents (`d.documents`) and version history are not shown inline.
- **Manual Verification Checklist (for Developer 2 / QA at 390px, 768px, 1366px, 1920px):**
  - Open Deliverable D1 → link/upload PDF via `/documents` → upload v2 → open version history → download v1 and v2 and confirm integrity → verify absent in Project A2 → check horizontal overflow across all 4 widths.

---

## 18. Previous Milestone Regression Results

- D3-MP3 fix (`folder.service.js:186-195`) preserved untouched (`6/6` passed in D3-MP3).
- D3-MP2 org-doc checks (`9/9` passed in D3-MP2).
- Backend unit tests (`20/21` passed, 1 Windows symlink skip `EPERM`).
- Frontend route & security tests (`8/8` passed).
- Full DB-backed `backend npm test` not run due to no MySQL access inside sandbox.

---

## 19. Developer 1 / 2 / 4 Handoffs

- **Developer 1:** Confirm whether `deliverable.service.js:addFeedback()` should restrict `documentVersionId` strictly to `doc.deliverable_id === id`; confirm `client_admin`/`client_director` project-membership scoping; run full `npm test` on isolated MySQL 8 `beaumont_test`.
- **Developer 2:** Render linked `d.documents` (with Open/Download/Version links) inside `DeliverablesPage.jsx:DeliverableDetail`, and optional inline deliverables inside `ProjectsPage.jsx:ProjectDetail`; run live responsive browser QA (390–1920px).
- **Developer 4 (QA):** Run independent acceptance tests for Deliverables D1/D2/D3, v1/v2 downloads, concurrent uploads, and review approvals on live MySQL 8 + ClamAV.

---

## 20. Remaining Blockers & Security Risks

1. Live MySQL 8 test DB unavailable in sandbox.
2. Live ClamAV & S3 unconfigured in local `.env`.
3. Live browser & responsive QA unavailable in sandbox.
4. `client_admin`/`client_director` same-org project scoping policy awaiting D1 confirmation.
5. Inline linked-documents UI missing on `DeliverablesPage.jsx` (D2).

---

## 21. Git Diff & Ownership Confirmation

- Zero source files modified during D3-MP4.
- Only `docs/consulting-portal/D3_MP4_DELIVERABLES_DOCUMENT_VERSIONING_REPORT.md` was created.
- Zero Developer 1, Developer 2, or Developer 4 files touched.

---

## 22. Final GO / NO-GO Decision

1. **Does every deliverable belong to its correct project?** Yes (`ct_deliverables.project_id` NOT NULL, `organisation_id` derived from project).
2. **Are linked documents correctly associated with the deliverable?** Yes (`resolveLinks()` enforces org/project/deliverable consistency).
3. **Are invalid cross-project relationships rejected?** Yes (`422`).
4. **Are cross-organisation document links rejected?** Yes (`404`).
5. **Does document versioning work correctly?** Yes (`upload()` creates v1, `uploadVersion()` increments monotonically).
6. **Are previous versions safely preserved?** Yes (immutable `ct_document_versions`, distinct storage keys).
7. **Does concurrent version upload preserve consistent data?** Yes (`forUpdate: true` + optimistic `current_version_number` guard + cleanup).
8. **Are historical and current-version downloads secure?** Yes (`findVersionForDownload`, no `storageKey` leak, attachment/nosniff/CSP headers).
9. **Is document-review integration working?** Yes in code (`document-review.service.js`); live DB verification pending.
10. **Is the existing deliverables UI verified?** Code inspected only; inline linked-documents panel missing (D2 handoff); live browser check pending.
11. **Are previous milestone regression tests passing?** Yes (`7/7` D3-MP4, `6/6` D3-MP3, `9/9` D3-MP2, `20/21` unit, `8/8` frontend).
12. **Were only Developer 3-owned files modified?** Yes (only the D3-MP4 report was created).
13. **Are Developer 1 or Developer 2 dependencies pending?** Yes (Section 19).
14. **Can Developer 3 proceed to D3-MP5?** Yes, conditionally.

### Final Status: **B. CONDITIONALLY READY — VERIFICATION OR DEPENDENCIES PENDING**

*(Stopped after completing D3-MP4 — waiting for approval before starting D3-MP5.)*
