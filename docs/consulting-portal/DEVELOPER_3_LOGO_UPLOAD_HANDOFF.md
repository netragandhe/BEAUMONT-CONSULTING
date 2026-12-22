# Developer 3 → Developer 1 Handoff: Organisation Logo Upload Helpers

**Date:** 2026-12-22  
**Status:** Helper layer implemented and tested; Developer 1 organisation-logo API routes and Developer 2 UI remain outside Developer 3 scope.

## 1. Existing Functionality Reused
- Private storage abstraction (`backend/src/config/storage.js` + `LocalStorageDriver` / `S3StorageDriver`).
- Opaque `<orgUuid>/<fileUuid>.<ext>` keys, `0o700`/`0o600` local perms, symlink/traversal containment, SHA-256 checksums.
- Fail-closed antivirus pipeline (`stageScanAndPromote` in `document.service.js`) and `REQUIRE_CLEAN_SCAN` download gate.
- `document.repository.js`: `existsInOrg(c, organisationId, documentId)` and `versionExistsInOrg(c, organisationId, versionId)`.
- Zero-dependency streaming multipart parser `upload.middleware.js`.
- Existing Prisma schema column `ct_organisations.logo_document_id` (`VARCHAR(36) NULL`).

## 2. New Helpers Implemented (Developer 3 Only)

### A. `backend/src/config/storage.js`
- `LOGO_IMAGE_TYPES`: frozen allowlist containing **only** `png`, `jpg`, `jpeg`, `webp` (explicitly excludes `gif`, `svg`, `svgz`, `html`, `pdf`, executables).
- `DEFAULT_MAX_LOGO_UPLOAD_BYTES`: `5 * 1024 * 1024` (`5 MB`).
- `ABSOLUTE_MAX_LOGO_UPLOAD_BYTES`: `10 * 1024 * 1024` (`10 MB` hard ceiling).
- `MAX_LOGO_DIMENSION_PX`: `4096`; `MAX_LOGO_PIXELS`: `16_000_000` (decompression-bomb protection).
- `getMaxLogoUploadBytes()`: reads `process.env.MAX_LOGO_UPLOAD_BYTES` safely with default `5 MB` and ceiling `10 MB`.
- `inspectRasterImage(buffer)`: parses actual PNG `IHDR`, JPEG `SOFn`, and WebP (`VP8 `, `VP8L`, `VP8X`) headers to verify integrity and extract `{ format, mimeType, width, height }`.
- `validateLogoUpload(file, options)`: enforces logo-specific size (`413`), filename/traversal/double-extension (`422`), strict MIME match (rejects `application/octet-stream`!), magic-byte/header integrity, `extension === MIME === detected format`, and dimension/pixel caps (`422`).
- `buildContentDisposition(filename, { disposition = 'attachment' })`: defaults to `'attachment'` (100% backwards-compatible); supports `'inline'` for logo preview.

### B. `backend/src/modules/consulting/documents/upload.middleware.js`
- `parseSingleFileUpload({ fieldName = 'file', maxBytes = null })`: backwards-compatible optional `maxBytes` (number or getter function) enforced **during streaming** via `readBoundedStream()`.
- `parseLogoUpload({ fieldName = 'file' } = {})`: shortcut middleware enforcing `storage.getMaxLogoUploadBytes()` during streaming (aborts immediately with `413 PAYLOAD_TOO_LARGE`).

### C. `backend/src/modules/consulting/documents/document.service.js`
- `upload(req, organisationId, rawFile, body, { validator = storage.validateUpload })`: backwards-compatible optional `validator`.
- `uploadLogo(req, organisationId, rawFile, body = {})`: validates via `storage.validateLogoUpload`, runs AV scan (fail-closed) + private promotion + DB transaction + audit trail, forces `visibility: 'shared'`, returns standard document DTO (`data.id`, `data.organisationId`, `data.mimeType`, `data.sha256Checksum`, etc. — **never** `storageKey`). Does **not** mutate `ct_organisations.logo_document_id`.
- `prepareLogoPreview(req, documentId, { versionId = null, disposition = 'inline' } = {})`: reuses `prepareDownload()` (enforcing auth, tenant scope, `REQUIRE_CLEAN_SCAN`, audit logging), verifies MIME is `image/png`, `image/jpeg`, or `image/webp` (otherwise destroys stream and throws `422`), and returns `{ stream, filename, mimeType, sizeBytes, sha256Checksum, versionNumber, contentDisposition }`.

## 3. Exact Integration Guide for Developer 1

```js
const { parseLogoUpload } = require('../documents/upload.middleware');
const { uploadRateLimit } = require('../documents/uploadRateLimit');
const docService = require('../documents/document.service');
const docRepo = require('../documents/document.repository');

// 1. Upload / replace organisation logo (staff route example):
//    Middleware order: authenticate -> requireUserType('staff') -> attachScope
//                      -> requirePermission('org.update') -> uploadRateLimit -> parseLogoUpload()
const doc = await docService.uploadLogo(req, orgId, req.uploadedFile, req.body);
// Verify doc.organisationId === orgId and update ct_organisations.logo_document_id = doc.id
// (Use docRepo.existsInOrg(tx, orgId, doc.id) if linking an existing documentId.)

// 2. Authorized private preview / download route:
const file = await docService.prepareLogoPreview(req, org.logo_document_id, {
  disposition: req.query.download === '1' ? 'attachment' : 'inline',
});
res.set({
  'Content-Type': file.mimeType,
  'Content-Length': String(file.sizeBytes),
  'Content-Disposition': file.contentDisposition,
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cache-Control': 'private, no-store',
  ETag: `"${file.sha256Checksum}"`,
});
file.stream.once('error', (err) => { file.stream.destroy(); if (!res.headersSent) next(err); });
res.once('close', () => { if (!res.writableEnded) file.stream.destroy(); });
return file.stream.pipe(res);
```

## 4. Validation Contract Summary
- **Allowed extensions:** `.png`, `.jpg`, `.jpeg`, `.webp`
- **Allowed client MIME types:** `image/png` (`.png`), `image/jpeg` / `image/pjpeg` (`.jpg`, `.jpeg`), `image/webp` (`.webp`) — `application/octet-stream` is rejected for logos.
- **Explicitly rejected:** `.svg`, `.svgz`, `.gif`, `.html`, `.htm`, `.xml`, `.pdf`, `.exe`, `.php`, double extensions, traversal/null bytes, empty/corrupt/truncated headers, MIME/extension/content mismatch, width/height > `4096px`, total pixels > `16,000,000`.
- **Size limit env var:** `MAX_LOGO_UPLOAD_BYTES` (default `5242880` bytes / `5 MB`; hard ceiling `10485760` bytes / `10 MB`).
- **Error codes:** `413 PAYLOAD_TOO_LARGE` (oversized), `422 VALIDATION_FAILED` (invalid format/MIME/content/dimensions/non-image doc), `401 UNAUTHENTICATED`, `403 SCAN_REQUIRED` (when `REQUIRE_CLEAN_SCAN=true` blocks unscanned/quarantined file), `404 NOT_FOUND` (cross-tenant/missing), `503 SCANNER_UNAVAILABLE` (AV fail-closed).

## 5. Remaining Dependencies (Outside Developer 3)
1. **Developer 1:** Add organisation-logo upload/replace/remove/preview routes in `organisations/` using the helpers above, and wire `ct_organisations.logo_document_id` updates + cleanup of replaced logo documents if desired.
2. **Developer 1:** Document `MAX_LOGO_UPLOAD_BYTES` in `backend/.env.example` / `environment.js`.
3. **Developer 2:** Build logo upload/preview UI in `frontend/` using authenticated `apiUpload()` and `apiDownload()` (blob URL preview — never public URLs).
4. **Infrastructure:** Live `clamd` (`AV_SCANNER_ENABLED=true`, `REQUIRE_CLEAN_SCAN=true`) and live S3 / MySQL 8.x remain pending.
