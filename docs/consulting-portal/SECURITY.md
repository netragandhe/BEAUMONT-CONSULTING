# Consulting Portal — Security & Retention Policy

## 1. Authentication, Sessions & MFA

- Passwords hashed with `bcryptjs` (cost 12); minimum 12 characters with letters and numbers.
- Account lockout for 15 minutes after 5 consecutive failed logins or 5 failed MFA checks.
- Access tokens are HS256 JWTs (`aud: 'beaumont-consulting'`), revocable immediately via `ct_users.token_version` (logout, deactivation, role change, password reset, MFA disable).
- Password-reset and invite tokens are single-use random tokens stored solely as SHA-256 hashes in `ct_user_tokens`.
- TOTP secrets (`RFC 6238`) are encrypted at rest with **AES-256-GCM** using `MFA_ENCRYPTION_KEY`. Recovery codes are single-use SHA-256 hashes in `ct_mfa_recovery_codes`.
- MFA login issues a 5-minute `mfa_pending` token (`aud: 'beaumont-consulting-mfa'`, `typ: 'mfa_pending'`) rejected by every endpoint except `POST /api/consulting/auth/mfa/verify`.
- Setting `MFA_REQUIRED_FOR_STAFF=1` blocks staff without MFA from `/api/consulting/admin/*` (`403 MFA_REQUIRED`) while leaving `/auth/mfa/setup`, `/auth/mfa/confirm`, `/auth/me`, and `/auth/logout` reachable. MFA is optional for client users.

## 1b. Production Startup Checks

When `NODE_ENV=production`, `backend/src/config/environment.js` validates and refuses startup (listing one line per problem) if any of the following fail:
- `MAIL_HOST`, `MAIL_FROM`, or `APP_BASE_URL` is missing (console mail transport is never permitted in production).
- `APP_BASE_URL` does not start with `https://`.
- `JWT_SECRET` is missing, shorter than 32 chars, or contains `"replace-with"`.
- `MFA_ENCRYPTION_KEY` is missing, contains `"replace-with"`, or is not exactly 32 bytes.
- `MFA_REQUIRED_FOR_STAFF` is not `1`/`true` (unless explicitly overridden with `ALLOW_STAFF_WITHOUT_MFA=1`, which logs a warning).
- `CORS_ORIGINS` contains `*` or any `http://` origin.
- `MAIL_CONSOLE_SHOW_BODY` is enabled (`1`/`true`).
- `RATE_LIMIT_STORE=memory` logs a warning (acceptable for a single instance only).

Outside test mode, `console.transport.js` masks recipient local parts (`j***@domain`) and prints `(body hidden)` unless `MAIL_CONSOLE_SHOW_BODY=1` is explicitly set in development.

## 2. CORS

- Enforced by `backend/src/core/middleware/cors.js` on `/api/*`.
- Configured via comma-separated exact origins in `CORS_ORIGINS`.
- **Default: empty** (no cross-origin requests allowed).
- `Access-Control-Allow-Credentials: true` is sent **only** for origins present in `CORS_ORIGINS`. Wildcard `*` is never emitted.

## 3. Rate Limiting

- Auth routes: 20 requests / 15 minutes / IP (outside tests). API routes: 300 requests / minute / IP.
- Default store is **in-memory** (`RATE_LIMIT_STORE=memory`) — suitable for a **single server instance only**.
- Whenever **more than one server instance** runs, configure a shared store (such as Redis or a MySQL-backed store) via `configureRateLimitStore()` in `backend/src/core/middleware/rateLimiter.js` before serving traffic.

## 4. Data Retention Policy

No business records are hard-deleted automatically. All retention actions preserve foreign-key integrity and append-only auditability.

| Data Category | Policy | Enforcement |
|---|---|---|
| **Deactivated users** (`ct_users.status = 'deactivated'`) | Anonymise personal fields (`email`, `full_name`, `job_title`, `phone`, `password_hash`, `mfa_secret_encrypted`, `mfa_enabled_at`) after `RETENTION_USER_DAYS` days (default `365`). Invalidate open tokens/recovery codes and bump `token_version`. Retain user ID stub so audit, feedback, review, and update history remain intact. | `node src/scripts/retention-report.js` (report-only default). `--apply` requires typed confirmation (`ANONYMISE <N> USERS`) and executes in a single transaction. |
| **Archived organisations** (`ct_organisations.status = 'archived'`) | Retain all records, immediately block all client authentication, and list organisations (with record counts) for **manual review and approved deletion** by the data owner / DBA. | Reported by `node src/scripts/retention-report.js`; never auto-deleted. |
| **Audit logs** (`ct_audit_log`) | Append-only; never updated or deleted by the application. Secrets, passwords, tokens, and hashes are stripped prior to write. | Enforced in `auditLogger.js`. |
| **Deliverable feedback, document versions, document reviews, project updates** | Append-only; never overwritten or deleted by the application. | Enforced at service/route layer. |
| **Documents in private storage** | Stored outside public web roots under opaque UUID keys (`<orgUuid>/<fileUuid>.<ext>`). Soft-archived via `ct_documents.archived_at`; files retained until an approved manual purge procedure is ratified. | Enforced in `storage.js`. |

## 5. Known Production Gaps

- **No antivirus / malware scanning** on uploaded documents (magic-byte checks do not detect malicious macros or embedded PDF exploits).
- **Default rate-limit store is in-memory** (must swap to Redis/MySQL before multi-instance deployment).
- **Local dev DB note:** `127.0.0.1:3307/beaumont_dev` is `10.4.32-MariaDB` without `STRICT_TRANS_TABLES` and with `time_zone = SYSTEM` (`Asia/Calcutta`); production must run MySQL 8 with strict SQL mode and UTC `time_zone`.
- **In-memory multipart upload buffering** (bounded by `MAX_UPLOAD_BYTES`, default 20 MB).
- **Manual deletion workflow** for archived organisations and physical files requires owner sign-off and backup verification.

## 6. D3-MP5 Document Storage, Antivirus & Upload Hardening Additions

Implemented by Developer 3 without altering existing auth, schema, or dependency files (see detailed docs linked below):

- **Pluggable private storage:** `LocalStorageDriver` (default, atomic staging + `.quarantine/` isolation) and zero-dependency AWS SigV4 `S3StorageDriver` (offline-tested; live cloud integration pending infrastructure). See [STORAGE_ARCHITECTURE.md](./STORAGE_ARCHITECTURE.md).
- **Pluggable malware scanning:** `ClamAVScanner` over TCP `zINSTREAM\0` (offline-tested against mock `clamd`; live daemon pending infrastructure) and test-only `MockMalwareScanner`. Fails closed (`503`) on scanner error/timeout, quarantines infected payloads (`422`), never marks unscanned files as `CLEAN` (`PENDING`), and enforces `REQUIRE_CLEAN_SCAN=true` on downloads via `ct_audit_log`. See [ANTIVIRUS_SETUP.md](./ANTIVIRUS_SETUP.md).
- **Upload rate limiting & concurrency guard:** Per-user, per-organisation (2×), and per-user concurrent upload caps via `backend/src/modules/consulting/documents/uploadRateLimit.js` (single-instance in-memory default; pluggable store hook ready for multi-instance Redis/MySQL).
- **Retention & safe purge:** Dry-run-by-default `retention.service.js` requiring exact `PURGE <N> DOCUMENTS` confirmation phrase, storage-before-metadata deletion, and FK referential safety checks. See [RETENTION_AND_PURGE.md](./RETENTION_AND_PURGE.md) and [UPLOAD_SECURITY_CHECKLIST.md](./UPLOAD_SECURITY_CHECKLIST.md).
