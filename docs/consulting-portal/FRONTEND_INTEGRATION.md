# Frontend Integration Architecture (D3-MP6)

**Framework:** React 19.1 + Vite 7.1 (zero additional UI or router dependencies)  
**Design System:** Existing Beaumont Consulting Portal tokens (`DM Sans` / `Manrope`, `--ink: #17233b`, `--blue: #4669e8`, `--navy: #101e37`, `--surface: #ffffff`, `--line: #e8ebf2`).  
**API Base URL:** Configured via `VITE_API_BASE_URL` (default `/api/consulting`, proxied in dev via `frontend/vite.config.js` to `VITE_PROXY_TARGET` or auto-detected `../backend/.env` `PORT`).

## 1. Authentication & Session Flow
- **Login:** `POST /auth/login` handles both direct `{ token, user }` and MFA challenge `{ mfaRequired: true, mfaToken }`. Pending `mfaToken` is kept **strictly in React memory** (never persisted to `localStorage`/`sessionStorage`).
- **MFA Verification:** `POST /auth/mfa/verify` completes login and enforces `mfaEnrollmentRequired` redirect to `/security` when staff MFA is mandated.
- **Session Restoration:** `GET /auth/me` validates stored token on load. No refresh-token endpoint exists in the backend; `401` triggers `setUnauthorizedHandler()` to clear the token and redirect cleanly to login.
- **Password Recovery:** `/forgot-password` (`POST /auth/forgot-password`) and `/reset-password?token=...` (`POST /auth/reset-password`).
- **Logout:** `POST /auth/logout` revokes JWTs server-side via `token_version` and clears browser token state.

## 2. Document Upload & Download Integration
- **Upload (`apiUpload`):** Uses `XMLHttpRequest` for real upload progress (`0%–100%`), sends `Authorization: Bearer`, validates extension/size/double-extension client-side before sending, and surfaces backend responses verbatim:
  - `422` security scan rejection → displays malware/security rejection without exposing signatures or quarantine paths.
  - `503 SCANNER_UNAVAILABLE` → displays fail-closed scanner unavailable message.
  - `413` → oversized file message.
  - `429` → upload rate/concurrency limit message.
- **Download (`apiDownload`):** Fetches bytes with `Authorization: Bearer` header (never public URLs), parses RFC 5987 `Content-Disposition` filenames safely, creates an ephemeral blob URL, triggers save, and revokes the URL immediately. Surfaces `403 SCAN_REQUIRED` cleanly when `REQUIRE_CLEAN_SCAN=true` blocks unscanned/quarantined versions.
- **Privacy:** Internal `storageKey` / `storage_key` values and server filesystem paths are never rendered anywhere in the UI.

## 3. Environment Variables (`frontend/.env.example`)
| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/consulting` | Base URL for consulting API requests |
| `VITE_PROXY_TARGET` | auto from `../backend/.env` or `http://127.0.0.1:4000` | Dev proxy target in `vite.config.js` |

Never place secrets, tokens, or credentials in any `VITE_*` variable.
