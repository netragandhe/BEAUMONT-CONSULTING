# Consulting Portal — Architecture

## Status and constraint

This repository (`BEAUMONT-CONSULTING`) holds the Consulting & Training module only. The existing Beaumont platform's code has not been provided (as of 21 Dec 2026). So this module is built **standalone, in the agreed layout, ready to be merged into the platform later**. Nothing here has been checked against the existing platform's code, auth or database.

Assumed from the brief: Node.js, Express and MySQL. The backend uses **Prisma** as its only database library: it owns the schema and migrations (`backend/prisma/`) and runs every query through `src/database/db.js` (parameterised `Prisma.sql` statements). Zod (validation), bcrypt and JWT complete the stack. If the platform turns out to use different tools (for example Sequelize, or session cookies), the repository layer and `authenticate.js` are what change. Routes, services, permissions and tests stay the same.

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
- **Repositories** apply the scope inside every query (`orgScope`, `visibleProjectFilter`, `visibleDeliverableFilter`, `visibleDocumentFilter` and the other `visible…Filter` fragments). There's no lookup by ID alone.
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
      db.js            data-access helpers on Prisma Client (query, insert, update, transaction, paginate)
  prisma/
    schema.prisma      the schema (36 ct_* tables)
    migrations/        12 Prisma migrations (the only migrations)
    seed.js            development demo data (refuses to run in production or staging)
    modules/consulting/
      index.js         mounts every consulting router
      auth/  organisations/  memberships/  staff/  projects/ (incl. milestones)  deliverables/  dashboard/
      documents/ folders/        ← Developer 3
    scripts/           create-super-admin.js, notify-deadlines.js, retention-report.js, backup.js, restore-check.js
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
- Tests run against a separate MySQL/MariaDB database whose name must end in `_test` (default `beaumont_test`); `npm test` applies the Prisma migrations to it first.
- Prisma cannot set a per-connection `sql_mode`, so strict mode is not forced by the app: it relies on Zod validation and on the server's own setting (MySQL 8 is strict by default). Prisma reads and writes DATETIME values as UTC.
- Not integrated with the existing platform's auth or users.
