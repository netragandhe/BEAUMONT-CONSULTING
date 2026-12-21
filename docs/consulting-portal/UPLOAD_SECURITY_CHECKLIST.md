# Upload Security Checklist (D3-MP5)

**Owner:** Developer 3  
**Scope:** Document & version uploads/downloads across `/api/consulting/admin` and `/api/consulting/client`

| Control | Status | Evidence / Notes |
|---|---|---|
| Authentication required on all upload/download routes | IMPLEMENTED | `authenticate` + `requireUserType` + `attachScope` in real `createApp()` |
| Role-based permission checks (`document.read/write`, `client.documents.read/upload`) | IMPLEMENTED | Verified in `authorize.js` and `document.routes.js` |
| Tenant isolation on uploads, downloads, versions, folders | IMPLEMENTED | Scoped via `req.scope`; cross-tenant IDs return `404` |
| Client users forced to `visibility = 'shared'` on upload | IMPLEMENTED | Enforced in `document.service.js#upload` |
| File size limit (`MAX_UPLOAD_BYTES`, default 20 MB, ceiling 100 MB) | IMPLEMENTED | Enforced in `upload.middleware.js` and `storage.js` |
| File extension allow-list & dangerous extension block-list | IMPLEMENTED | Blocks `.exe`, `.php`, `.js`, `.sh`, `.html`, `.svg`, `.xml`, etc. |
| Double-extension rejection (e.g. `invoice.php.pdf`) | IMPLEMENTED | `extractAndCheckExtension()` in `storage.js` |
| MIME type + magic-byte content signature validation | IMPLEMENTED | PDF, OLE2, ZIP-Office/ODF, RTF, PNG, JPEG, GIF, WEBP, safe text/CSV |
| Filename sanitization & path traversal prevention | IMPLEMENTED | Basename stripping, null-byte/dot-dot rejection, `STORAGE_KEY_RE` |
| Server-generated opaque storage keys (`<orgUuid>/<fileUuid>.<ext>`) | IMPLEMENTED | Never uses user filename on filesystem or S3 |
| Storage keys & internal paths hidden from API responses | IMPLEMENTED | DTO projection in `document.service.js` |
| Symlink escape protection on local storage | IMPLEMENTED | `lstat` + `realpath` containment in `storage.js` & `localDriver.js` |
| Safe download headers (`attachment`, `nosniff`, CSP sandbox, `private, no-store`) | IMPLEMENTED | `sendDownload()` in `document.routes.js` |
| Stream abort / descriptor cleanup on client disconnect | IMPLEMENTED | `res.once('close')` & `stream.once('error')` in `document.routes.js` |
| Orphaned file cleanup on DB transaction failure | IMPLEMENTED | `cleanupStoredFile()` + `document.storage_failed` audit |
| Concurrent version upload protection | IMPLEMENTED | `forUpdate()` on MySQL + optimistic `WHERE current_version_number = ?` + `ER_DUP_ENTRY` → `409` |
| Temp staging → AV scan → promote pipeline | IMPLEMENTED | `stageScanAndPromote()` in `document.service.js` |
| Fail-closed antivirus scanning (`ERROR`/timeout → `503`, `INFECTED` → `422` + quarantine) | IMPLEMENTED (OFFLINE VERIFIED) | Verified via `MockMalwareScanner` & local TCP mock `clamd`; live `clamd` pending infra |
| Unscanned files never marked `CLEAN` (`PENDING` when AV disabled) | IMPLEMENTED | Verified in `documents-mp5.test.js` |
| `REQUIRE_CLEAN_SCAN=true` blocks download of unscanned/quarantined versions | IMPLEMENTED | Checked against `ct_audit_log` in `prepareDownload()` |
| Upload-specific rate limiting & concurrent upload cap | IMPLEMENTED | `uploadRateLimit.js` (per-user, per-org 2×, per-user concurrency cap) |
| Shared multi-instance rate-limit store (Redis/MySQL) | PENDING INFRA | `configureUploadLimitStore()` hook ready; default is single-instance in-memory |
| Live S3-compatible private bucket integration | PENDING INFRA | `S3StorageDriver` verified offline with mocked SigV4 `fetch` |
| Live MySQL 8.x migration & integration test run | PENDING INFRA | `mysql8-documents.test.js` ready; local `beaumont_dev` is MariaDB `10.4.28` |
| Streaming multipart parser (replace in-memory upload buffering) | BACKLOG | Currently bounded by `MAX_UPLOAD_BYTES` (20 MB default) |
| Dedicated `av_scan_status` column on `ct_document_versions` | PENDING DEV 1 | Currently tracked safely via `ct_audit_log` to avoid unauthorized schema edits |
| Resolve transitive `npm audit` findings (`exceljs`/`prisma`) | PENDING DEV 1 | Reported read-only; no unapproved dependency changes made |
