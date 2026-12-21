# Frontend: Consulting & Training portal (Developer 2)

Not built yet. This folder holds the admin and client portal UI.

Build against [docs/consulting-portal/API_CONTRACTS.md](../docs/consulting-portal/API_CONTRACTS.md) only. The backend runs at `http://localhost:4000/api/consulting`; use a dev-server proxy for `/api` rather than calling another origin.

- Choose the staff or client area from `userType` in `GET /auth/me`.
- Show or hide controls from `permissions` in the same response. The server enforces them regardless.
- Sections listed in `pendingModules` on the dashboards aren't built yet. Show them as "coming soon", not as zero.
