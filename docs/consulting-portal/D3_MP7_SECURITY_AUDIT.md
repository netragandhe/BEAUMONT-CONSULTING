# D3-MP7 Security Audit

**Date:** 2026-12-21  
**Branch / Base Commit:** `main` @ `843587c` (+ uncommitted D3-MP5/D3-MP6/D3-MP7 working tree)

## 1. Controls Verified Passing (Automated Tests + Static Inspection)
- **Authentication & Sessions:** HS256 JWT revocation via `token_version`, lockout (`5` failures / `15 min`), password reset single-use SHA-256 tokens, TOTP MFA encrypted with AES-256-GCM, `MFA_REQUIRED_FOR_STAFF` gate, zero password/MFA persistence in browser storage.
- **Authorization & RBAC:** All 8 roles verified across `backend/src/core/middleware/authorize.js`, `frontend/src/routes.js`, and real `createApp()` routes (`staff`/`client` strictly separated).
- **Document Upload/Download Security:**
  - Extension allow-list, dangerous-extension block-list, double-extension block, MIME + magic-byte checks, size limit (`MAX_UPLOAD_BYTES`, default `20 MB`, ceiling `100 MB`).
  - Opaque UUID storage keys (`<orgUuid>/<fileUuid>.<ext>`), path traversal & symlink-escape checks, `0o700`/`0o600` local perms, `.quarantine/` isolation.
  - Safe download headers (`attachment`, `nosniff`, `default-src 'none'; sandbox`, `private, no-store`), stream-abort FD cleanup, `storageKey` hidden from API & UI.
- **Antivirus Fail-Closed Pipeline (Mocked/Offline Verified):**
  - `CLEAN` → promoted + audited; `INFECTED` → quarantined + `422` (no signature/path leak); `ERROR`/timeout/exception → temp discarded + `503 SCANNER_UNAVAILABLE`; disabled scanner → `PENDING` (never forged `CLEAN`); `REQUIRE_CLEAN_SCAN=true` blocks download (`403 SCAN_REQUIRED`).
  - **Honest status:** Live `clamd` daemon NOT installed locally.
- **S3 Adapter (Mocked/Offline Verified):** Zero-dep SigV4, `x-amz-acl: private`, zero public URLs, zero credential logging. **Live bucket NOT verified.**
- **Frontend Static Security Scan (`frontend/tests/documents-security-ui.test.js`):** Zero `dangerouslySetInnerHTML`, zero `innerHTML`, zero `/private-storage` URLs, zero `storageKey` references, zero `CLEAN` forging, zero secrets.
- **Backend & Frontend Secret Scan:** `NO_SECRETS_IN_SRC`.
- **Frontend Dependency Audit (`cd frontend && npm audit --json`):** **`0` vulnerabilities (`0 critical, 0 high, 0 moderate, 0 low`).**

## 2. Open Security Risks & Findings

| ID | Severity | Finding | Owner | Required Action |
|---|---|---|---|---|
| SEC-01 | **HIGH** | `backend/node_modules/` is stale vs. `202e851` `overrides`: installed `unzipper 0.10.14`, `uuid 8.3.2`, `glob 7.2.3` instead of `0.12.5` / `11.1.1` / `14.0.6`. | Dev 1 / Ops | Run `cd backend && npm ci` and re-run `npm test`. |
| SEC-02 | **HIGH** | `backend` `npm audit --json` reports **`4 high`** (`0 critical, 0 moderate`) in dev/CLI `prisma` → `@prisma/config` → `deepmerge-ts`/`effect`. | Dev 1 | Track Prisma upgrade plan separately; do not run blind `npm audit fix --force`. |
| SEC-03 | **HIGH (prod)** | Live `clamd` daemon not installed/active; uploads while `AV_SCANNER_ENABLED=false` are `PENDING` (unscanned). | Infra / Dev 1 | Deploy private `clamd`, enable `AV_SCANNER_ENABLED=true` & `REQUIRE_CLEAN_SCAN=true`. |
| SEC-04 | **HIGH (prod)** | Active dev DB (`beaumont_dev` on `:3307`) is drifted **MariaDB `10.4.28`** with `0` PK/FK/UQ on document tables. | Dev 1 / DBA | Use clean MySQL `8.4.11` (`:3306`) with all 12 Prisma migrations deployed. |
| SEC-05 | **MEDIUM** | Single-instance in-memory rate-limit store (`rateLimiter.js`, `uploadRateLimit.js`). | Dev 1 / Infra | Plug in Redis/MySQL store before horizontal scaling. |
| SEC-06 | **MEDIUM** | Access JWT persisted in `localStorage` (`beaumont.consulting.token`). | Dev 1 / Dev 2 | Accepted existing design; consider `HttpOnly; Secure; SameSite` cookies for hardening. |
| SEC-07 | **LOW** | `backend/src/app.js` SPA fallback returns `200 text/html` (zero file bytes) on non-`/api` `/private-storage/*` probes when `frontend/dist` exists. | Dev 1 | Exclude `/private-storage`, `/uploads`, `/files`, `/storage` from SPA regex so probes return `404`. |
| SEC-08 | **LOW** | `backend/.env.example` omits the 8 D3-MP5 env vars. | Dev 1 | Document MP5 keys in `.env.example` / `environment.js`. |
