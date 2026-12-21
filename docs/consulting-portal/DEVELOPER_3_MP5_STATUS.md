# Developer 3 — D3-MP5 Status

**Phase:** D3-MP5 — Production Storage, Security Hardening, Antivirus & Upload Protection  
**Branch:** `main` (HEAD `2ec2f68`, uncommitted D3-MP5 working tree — not committed/pushed)  
**Decision:** **B — CONDITIONALLY READY (Code Complete; Live Infrastructure Pending)**

## Completed in D3-MP5
- Pluggable `StorageDriver` architecture: `LocalStorageDriver` (atomic staging + `.quarantine/` isolation) and zero-dependency AWS SigV4 `S3StorageDriver` (`tests/unit/storage-drivers.test.js`).
- Pluggable `MalwareScanner` architecture: `ClamAVScanner` over TCP `zINSTREAM\0` and test-only `MockMalwareScanner` (`tests/unit/antivirus-scanner.test.js`).
- Fail-closed upload pipeline (`stage -> scan -> promote -> DB txn -> audit`) wired into `document.service.js` (`upload`, `uploadVersion`) and `prepareDownload()` (`REQUIRE_CLEAN_SCAN=true`).
- Upload-specific rate limiting and concurrency cap (`uploadRateLimit.js`) mounted on all 4 upload routes in `document.routes.js`.
- Dry-run-by-default document retention and safe purge service (`retention.service.js`) with explicit `PURGE <N> DOCUMENTS` confirmation guard and referential safety checks.
- Legacy test shims (`installProposedPermissions`, `createDocumentTestApp`) removed from `backend/tests/helpers/documents.helper.js`; all document/folder/MP5 tests now run against real `createApp()`.
- Full backend suite passing: **129 total — 127 passed, 0 failed, 2 skipped** (`mysql8-documents.test.js` skipped pending `MYSQL_TEST_URL`).
- Prisma schema validated cleanly (`prisma validate`).
- Documentation created/updated: `STORAGE_ARCHITECTURE.md`, `ANTIVIRUS_SETUP.md`, `RETENTION_AND_PURGE.md`, `UPLOAD_SECURITY_CHECKLIST.md`, `SECURITY.md` (Section 6 appended), `documents/README.md`, `D3_MP5_SECURITY_STORAGE_FINAL_REPORT.md`.

## Pending Infrastructure / External Dependencies
1. **Live ClamAV daemon (`clamd`)** — not installed locally; tested against local TCP mock `clamd`.
2. **Live S3-compatible private bucket** — no credentials/bucket provisioned; tested offline with mocked SigV4 `fetch`.
3. **Live MySQL 8.x migration & integration test run** — local `beaumont_dev` (`127.0.0.1:3307`) is MariaDB `10.4.28` with drifted tables; MySQL `8.4.11` listens on `127.0.0.1:3306` without credentials/approved test DB configured.
4. **Shared multi-instance upload rate-limit store** — Redis/MySQL adapter needed via `configureUploadLimitStore()` before scaling beyond 1 instance.
5. **Developer 1 follow-ups** — add MP5 env vars to `.env.example` / `environment.js`, consider adding `av_scan_status` column on `ct_document_versions`, exclude `/private-storage`, `/uploads`, `/files` from the `app.js` SPA fallback regex, and review `npm audit` findings (`12 total: 6 high, 6 moderate, 0 critical` in transitive deps `exceljs`/`prisma`).
