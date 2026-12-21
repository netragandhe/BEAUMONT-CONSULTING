# D3-MP7 Release Readiness Checklist

| Gate | Status | Notes |
|---|---|---|
| Full backend regression suite passing (SQLite) | **PASS** | `132/132` runnable pass (`2` MySQL 8 skipped) |
| Frontend unit / role / security tests passing | **PASS** | `9/9` pass |
| Frontend production build passing | **PASS** | `vite build` clean (`520ms`) |
| Frontend → Backend API routes verified | **PASS** | `67/67` calls match `125` mounted route patterns |
| All 8 actual roles verified against `authorize.js` | **PASS** | Fixed `FRONTEND_ROLE_PERMISSIONS.md` `admin /settings` doc mismatch |
| Tenant isolation verified across all modules (SQLite) | **PASS** | `mp7-full-matrix.test.js` + existing isolation suites |
| Document upload/download security & AV fail-closed | **PASS (offline)** | Live `clamd` & live S3 pending |
| Prisma schema valid (`prisma validate`) | **PASS** | Valid |
| Frontend `npm audit` clean | **PASS** | `0` vulnerabilities |
| Retention dry-run & safety phrase guard verified | **PASS** | Tested on isolated SQLite only |
| Backend `npm ci` synced with `202e851` `overrides` | **PENDING (P0)** | `node_modules/` still has `unzipper 0.10.14`, `uuid 8.3.2`, `glob 7.2.3` |
| D3-MP5 / D3-MP6 / D3-MP7 committed to Git | **PENDING (P0)** | Working tree uncommitted; coordinate `frontend/**` review with Dev 2 |
| Live MySQL `8.4.11` migrations & integration tests | **BLOCKED (P1)** | Needs approved MySQL 8.4 test DB credentials |
| Live ClamAV (`clamd`) + `freshclam` verification | **BLOCKED (P1)** | Not installed locally |
| Live S3-compatible private bucket verification | **BLOCKED (P1)** | Not provisioned locally |
| Playwright browser E2E suite | **NOT CONFIGURED** | Not installed in repo |
| ESLint configuration | **NOT CONFIGURED** | Not installed in repo |
| Multi-instance rate-limit store (Redis/MySQL) | **PENDING (P2)** | Required before horizontal scaling |
| Backend `npm audit` `4 high` (`prisma` CLI deps) | **OPEN (P2)** | Coordinate Prisma upgrade with Dev 1 |
| `backend/.env.example` MP5 env vars added | **PENDING (P1)** | Coordinate with Dev 1 |
| `app.js` SPA fallback excludes storage-like paths | **PENDING (P2)** | Coordinate with Dev 1 |
