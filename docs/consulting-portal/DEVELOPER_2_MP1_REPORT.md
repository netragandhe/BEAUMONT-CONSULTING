# Developer 2 — D2-MP1 Report
## Branding, Frontend Architecture & Shared UI Foundation

**Date:** 23 Dec 2026  
**Branch / HEAD:** `main` @ `564ce59` *(working-tree changes preserved; no commit or push performed)*  
**Owner Scope:** `frontend/**` (`docs/consulting-portal/DEVELOPER_2_MP1_REPORT.md` deliverable)  
**Backend / Database Modified:** **NO**

---

## 1. Initial Repository Inspection

Inspected `README.md`, `docs/consulting-portal/{ARCHITECTURE.md, ROLE_PERMISSIONS.md}`, `frontend/{index.html, package.json, vite.config.js, .env}`, `frontend/src/**`, `frontend/tests/**`, and Git status/diffs.

- **Pre-existing uncommitted changes preserved untouched:** `frontend/.env` (live Railway API URL + `VITE_DEMO_MODE=true`), `frontend/src/api.js` (dev-proxy fix), `frontend/src/App.jsx` (`VITE_DEMO_MODE` toggle), `frontend/public/_redirects`, `frontend/dist.zip`.
- **Actual repository state:** Contrary to outdated notes in `README.md` saying *"not built yet"*, the React `19.1.0` + Vite `7.3.8` frontend is fully built with 20+ integrated feature pages, `tokens.css`, `styles.css`, `Icons.jsx`, `SharedUI.jsx`, `routes.js`, and 9 automated tests.

## 2. Existing Frontend Architecture

- **Framework:** React `^19.1.0`, React DOM `^19.1.0`, Vite `^7.1.2` (installed `v7.3.8`), `@vitejs/plugin-react` `^5.0.0`.
- **Routing:** Custom `history.pushState` routing inside `frontend/src/App.jsx` paired with permission guards in `frontend/src/routes.js`.
- **API Layer:** Centralized `fetch` wrapper in `frontend/src/api.js` (bearer token, `AbortController` timeouts, `401` hook, RFC 5987 safe downloads, dev-proxy routing).
- **Existing UI & Styling:** `tokens.css` (Charcoal + Champagne + Coral design tokens), `styles.css` (Apple-inspired polish + responsive breakpoints `1280/1120/1023/900/860/767/480px` + `100dvh`), `Icons.jsx` (zero-dependency SVG icon set), `SharedUI.jsx`.

## 3. Branding Assets Discovered & Added

- **Pre-existing image assets in repo:** None found (`find` returned zero `.png/.jpg/.svg/.webp` assets).
- **User-supplied logo asset copied:** `frontend/src/assets/branding/beaumont-logo.jpg` (`35.94 kB`).
  - **Honest observation:** The supplied image displays **"BEAUMONT RIDGE COMPLEX CARE"** (blue circular wave emblem on black background) rather than *"Beaumont Consulting & Training"*. It is preserved unmodified with exact aspect ratio (`object-fit: contain`) inside `<BrandLogo />`. Supply a dedicated *"Beaumont Consulting & Training"* SVG/PNG asset (transparent background + light/dark variants) later if desired — `<BrandLogo />` supports swapping it in one line (`beaumontLogoUrl`).
- **Naming standardized:** Updated `frontend/index.html` `<title>` and meta description, `App.jsx` (`LoadingScreen`, `LoginPage`, `Portal` sidebar), and `ForgotPasswordPage` / `ResetPasswordPage` / `AcceptInvitePage` to **`Beaumont Consulting & Training`**.
- **Favicon:** Existing single canonical Charcoal + Champagne + Coral SVG favicon in `frontend/index.html` preserved.

## 4. Design System Created or Updated

- Preserved `frontend/src/tokens.css` **unchanged** — exact approved **Charcoal (`#20232D` / `#171A23` / `#2B303B`) + Champagne (`#D6B77A` / `#F3E9D5`) + Coral (`#EA765C` / `#C94E38` / `#FFF0EB`)** palette, semantic status colours (`#18794E`, `#946200`, `#B42318`, `#315F91`), `Plus Jakarta Sans` + `Inter` fonts, spacing, radius, shadows, transitions, focus ring, and `prefers-reduced-motion`.
- Appended strictly token-based CSS rules to `frontend/src/styles.css` for the new shared foundation components (`BrandLogo`, `Alert` variants, `Toast`, `ConfirmDialog`, `SkeletonLoader`, `FormControls`).
- Verified **`CSS_HEX: 0`** and **`JSX_HEX: 0`** across all `frontend/src/` files.

## 5. Components Created or Standardized

| Component(s) | File Path | Status |
|---|---|---|
| `BrandLogo`, `BrandLoader`, naming constants | `frontend/src/components/branding/BrandLogo.jsx` | Created & wired into `App.jsx` + all 3 auth pages |
| `Alert`, `Toast`, `ConfirmDialog`, `SkeletonLoader` | `frontend/src/components/feedback/FeedbackUI.jsx` | Created (accessible roles, Escape key, reduced-motion safe) |
| `FormField`, `FormError`, `TextInput`, `SelectInput`, `Checkbox`, `RadioGroup`, `FileUpload` | `frontend/src/components/forms/FormControls.jsx` | Created (`aria-invalid` / `aria-describedby` wired) |
| `DataTable`, `StatCard` | `frontend/src/components/data/DataDisplay.jsx` | Created (responsive `.table-scroll`, loading/error/empty states) |
| Barrel export | `frontend/src/components/index.js` | Created (re-exports new + existing `SharedUI.jsx` primitives) |
| Existing `SharedUI.jsx` & `Icons.jsx` | `frontend/src/components/{SharedUI.jsx, Icons.jsx}` | Preserved untouched |

*Existing inline shell (`Portal` sidebar, topbar, breadcrumbs, `ProfileMenu`, `NotificationBell`) in `App.jsx` was preserved in place rather than riskily refactored.*

## 6. Architecture Changes

Added clean, non-disruptive module boundaries alongside the existing working portal (avoiding high-risk mass file moves):
- `frontend/src/assets/branding/` — Official branding asset storage.
- `frontend/src/auth/AuthContext.jsx` — Reusable `AuthProvider`, `useAuth()`, `ProtectedRoute` wrapper (wraps `<Portal />` in `App.jsx`).
- `frontend/src/portals.js` — Documented 3-portal boundary registry (`CONSULTING`, `LEARNER`, `MANAGER`) + `resolvePortalExperience(user)`.
- `frontend/src/components/{branding,feedback,forms,data}/` + `frontend/src/components/index.js`.

## 7. Authentication and Routing Preparation

- Wrapped authenticated `<Portal />` inside `<AuthProvider>` in `App.jsx` — zero changes to token storage, `setUnauthorizedHandler`, login/MFA/invite/reset logic, or `routes.js` guards.
- Zero passwords or MFA tokens persisted in `localStorage` or `sessionStorage`.
- `portals.js` maps only actual backend-supported roles from `ROLE_PERMISSIONS.md` / `authorize.js`; `LEARNER` portal is explicitly flagged `backendReady: false` with `roles: []` so no fake roles are invented.

## 8. Responsive Foundation

- Preserved all existing breakpoints (`1280px`, `1120px`, `1023px`, `900px`, `860px`, `767px`, `480px`, short-landscape `≤520px H`) and `100dvh` mobile safety in `styles.css`.
- New `ConfirmDialog` uses `width: min(100%, 460px); max-height: calc(100dvh - 32px); overflow-y: auto;`.
- New `Toast` uses `max-width: min(420px, calc(100vw - 32px))`.
- New `DataTable` wraps tables inside `.table-scroll` (`-webkit-overflow-scrolling: touch`).

## 9. Files Created

- `frontend/src/assets/branding/beaumont-logo.jpg`
- `frontend/src/components/branding/BrandLogo.jsx`
- `frontend/src/components/feedback/FeedbackUI.jsx`
- `frontend/src/components/forms/FormControls.jsx`
- `frontend/src/components/data/DataDisplay.jsx`
- `frontend/src/components/index.js`
- `frontend/src/auth/AuthContext.jsx`
- `frontend/src/portals.js`
- `docs/consulting-portal/DEVELOPER_2_MP1_REPORT.md`

## 10. Files Modified (by D2-MP1)

- `frontend/index.html` — Updated `<title>` and meta description to `Beaumont Consulting & Training`.
- `frontend/src/App.jsx` — Wired `<AuthProvider>` and `<BrandLogo />` (`LoadingScreen`, `LoginPage`, `Portal` sidebar).
- `frontend/src/components/ForgotPasswordPage.jsx` — Replaced inline brand markup with `<BrandLogo />`.
- `frontend/src/components/ResetPasswordPage.jsx` — Replaced inline brand markup with `<BrandLogo />`.
- `frontend/src/components/AcceptInvitePage.jsx` — Replaced inline brand markup with `<BrandLogo />`.
- `frontend/src/styles.css` — Added token-only styles for D2-MP1 shared UI foundation (`0` hardcoded HEX).
- `frontend/dist/index.html` — Regenerated by `vite build`.

## 11. Dependencies Added

**None.** `frontend/package.json` and `frontend/package-lock.json` are completely untouched.

## 12. Tests Executed and Exact Results

- Command: `node --test BEAUMONT-CONSULTING/frontend/tests/*.test.js`
- Result: **`9 / 9` PASS** (`0` fail, `0` cancelled, `0` skipped, `77.38 ms`)
  - API error handling, RFC 5987 safe filename parsing, upload validation, byte/date formatting, `apiRequest` bearer/401/non-JSON handling
  - Security invariants (zero `dangerouslySetInnerHTML`, `innerHTML`, `/private-storage`, `.storageKey`, forged `CLEAN`, stored password/MFA tokens, or secret patterns)
  - All 4 staff roles & 4 client roles route/nav parity against `backend/src/core/middleware/authorize.js`
- Static token audit: `CSS_HEX: 0`, `JSX_HEX: 0`.
- Lint / typecheck: Not configured in `frontend/package.json` (`NOT RUN`).

## 13. Production Build Results

- Command: `npm --prefix BEAUMONT-CONSULTING/frontend run build`
- Result: **PASS** (`58` modules transformed in `525 ms`)
  - `dist/index.html` — `1.46 kB` (`gzip: 0.75 kB`)
  - `dist/assets/beaumont-logo-DmfivBlo.jpg` — `35.94 kB`
  - `dist/assets/index-BcCAxbXe.css` — `63.97 kB` (`gzip: 11.06 kB`)
  - `dist/assets/index-DscA0UbQ.js` — `458.76 kB` (`gzip: 119.48 kB`)

## 14. Existing Functionality Preserved

- All existing routes, auth/MFA/invite/reset flows, demo mode flag (`VITE_DEMO_MODE`), live Railway `.env` + `api.js` dev proxy, `_redirects`, `RolesPermissionsPage`, `DocumentsPage`, `ProjectsPage`, `DeliverablesPage`, `ActionsPage`, `MeetingsPage`, `TrainingPage`, `MessagesPage`, `NotificationsPanel`, `ReportsPage`, `SettingsSupportPage`, `StaffManagement`, `OrganisationUsersSection`, `OrganisationLogoCard`, and `SecurityMfaSection.jsx` remain intact.

## 15. Known Limitations

- **Logo artwork wording:** The supplied `beaumont-logo.jpg` displays *"Beaumont Ridge Complex Care"* on a solid black square background. A transparent SVG/PNG *"Beaumont Consulting & Training"* asset (light + dark variants) is recommended before final production launch.
- **Live browser QA:** Not executed in this turn (Chrome DevTools access on this macOS host previously returned `EPERM` reading `DevToolsActivePort`).
- **Pre-existing `window.confirm()` calls:** Left unchanged in existing feature pages until D2-MP2+ migration to `<ConfirmDialog>`.

## 16. Developer 1 Dependencies

1. Define backend role/contract for the standalone **Learner / Staff** experience (`learner` portal in `portals.js`): assigned courses, video playback, online quizzes, renewal reminders, and individual training records.
2. Confirm whether `BEAUMONT-CONSULTING` should expose a separate **Consulting & Training** logo asset or share the Beaumont Ridge emblem.
3. Confirm whether existing `admin@demo.beaumont.test` and `trainer@demo.beaumont.test` should be added to `backend/prisma/seed.js` for fresh databases.

## 17. Developer 3 Dependencies

1. Provide approved streaming/download endpoints for future **Training Videos & Learning Materials** in the Learner Portal (reusing existing private-storage signed/authenticated download flow).
2. Confirm virus-scan status DTO behavior when displaying newly uploaded training material states in UI.

## 18. Recommendations for D2-MP2

1. Swap in the final transparent *"Beaumont Consulting & Training"* logo SVG/PNG if provided.
2. Incrementally migrate existing `window.confirm()` flows to `<ConfirmDialog>` and inline feedback to `<Alert>` / `<Toast>`.
3. Adopt `<FormField>` / `<DataTable>` / `<SkeletonLoader>` across new Learner & Manager portal screens built in D2-MP2+.
4. Add unit tests for `portals.js` and `AuthContext.jsx` as new portal routes come online, and re-run live multi-viewport browser QA once Chrome DevTools access is granted.
