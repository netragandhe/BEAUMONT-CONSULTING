# Consulting Portal — Architecture

## Status and constraint

This repository (`BEAUMONT-CONSULTING`) holds the Consulting & Training module only. The existing Beaumont platform's code has not been provided (as of 21 Dec 2026). So this module is built **standalone, in the agreed layout, ready to be merged into the platform later**. Nothing here has been checked against the existing platform's code, auth or database.

Assumed from the brief: Node.js, Express and MySQL. Developer 1 chose Knex (migrations and query builder), Zod (validation), bcrypt and JWT. If the platform turns out to use different tools (for example Sequelize or Prisma, or session cookies), the repository layer and `authenticate.js` are what change. Routes, services, permissions and tests stay the same.

## Platform areas

| Area | In this repository? |
|---|---|
| Mental Health Care Management | No (existing, not provided) |
| Management & Administration | No (existing, not provided) |
| Family Portal | No (existing, not provided) |
| **Consulting & Training Portal** | **Yes: `backend/src/modules/consulting`** |

The consulting module never queries tables outside `ct_*`. Care, HR and family data are out of its reach by design, not just by the menu.

## Request flow

```
/api/consulting/auth/*      public: login, accept-invite (rate limited); me, logout
/api/consulting/admin/*     authenticate → requireUserType('staff')  → attachScope → requirePermission → validate → service → repository (scoped)
/api/consulting/client/*    authenticate → requireUserType('client') → attachScope → requirePermission → validate → service → repository (scoped)
```

- **authenticate** verifies the JWT, then reloads the user on every request. Deactivation, archiving and logout therefore take effect immediately. This is the **only** file to change when the platform's own auth is integrated.
- **attachScope** works out which organisations the caller may touch (see `ROLE_PERMISSIONS.md`).
- **Repositories** apply the scope inside every query (`applyOrgScope`, `visibleProjects`, `visibleDeliverables`). There's no lookup by ID alone.
- **Client routes** never accept an organisation ID. It always comes from the session.
- **Errors**: out-of-scope records return 404. Unknown errors return a generic 500, with details logged on the server only.
- **Audit**: administrative changes and logins are written in the same transaction as the change.

## Backend layout

```
backend/
  src/
    app.js, server.js, routes/index.js
    config/            environment.js, database.js
    core/
      constants/       consulting.js (enums, roles)
      errors/          AppError.js, errorHandler.js
      middleware/      authenticate.js, authorize.js, validate.js, auditLogger.js, rateLimiter.js
      utils/           ids, timestamps, DTO mapping, pagination
    database/
      knexfile.js
      migrations/      20261221_001_ct_core.js
      seeds/           01_dev_demo.js (development only)
    modules/consulting/
      index.js         mounts every consulting router
      auth/  organisations/  memberships/  staff/  projects/ (incl. milestones)  deliverables/  dashboard/
      documents/ folders/        ← Developer 3
    scripts/           create-super-admin.js, print-migration-sql.js
  tests/               unit/  integration/  security/  tenant-isolation/  helpers/
```

Changes from the proposed tree: `config/database.js` is the only DB entry point (no duplicate `database/database.js`); milestones live in `projects/`; staff accounts and assignments are in `staff/` (the proposed `roles/`); the audit-log reader is in `modules/consulting/index.js`. `config/storage.js` is left for Developer 3.

## Security controls in place

- **Passwords:** bcrypt (cost 12); minimum 12 characters with letters and numbers.
- **Login:** rate limited (20 per 15 minutes per IP). Accounts lock for 15 minutes after 5 failures. The response doesn't reveal whether an email exists.
- **Tokens:** JWT pinned to HS256 with an audience claim, and revocable through `token_version`. Invite tokens are single-use, valid for 7 days, and stored only as hashes.
- **HTTP:** Helmet headers, `Cache-Control: no-store` on all API responses, 200 KB JSON limit, no `x-powered-by`. `TRUST_PROXY` is off by default so clients can't spoof their IP.
- **Input:** strict validation. Unknown fields are rejected, and `LIKE` searches escape wildcards.

## Known gaps (not production-ready)

- No MFA (required by the brief).
- No email delivery for invites or password reset, and no password-reset endpoint yet.
- Tokens are bearer JWTs held by the frontend. Using httpOnly cookies and CSRF protection depends on how the platform's auth works.
- The rate-limit store is in memory, so it's only correct for a single instance.
- Never run against MySQL. Tests use SQLite.
- Not integrated with the existing platform's auth or users.
