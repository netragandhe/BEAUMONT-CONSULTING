# Beaumont Consulting & Training Portal

The Consulting & Training module for the Beaumont platform: secure client logins, private organisation workspaces, projects, deliverables and (coming) documents and training.

> **Status:** MVP backend in progress. Not production-ready. Not yet integrated with the existing Beaumont platform, and not yet run against MySQL. See [docs/consulting-portal/ARCHITECTURE.md](docs/consulting-portal/ARCHITECTURE.md) for the known gaps.

## Layout

| Folder | What | Owner |
|---|---|---|
| [`backend/`](backend/) | Node.js / Express API, MySQL migrations, tests | Developer 1 (core, organisations, users, projects, deliverables) |
| [`backend/src/modules/consulting/documents/`](backend/src/modules/consulting/documents/) | Secure document library (not built yet) | Developer 3 |
| [`frontend/`](frontend/) | Admin and client portal UI (not built yet) | Developer 2 |
| [`docs/consulting-portal/`](docs/consulting-portal/) | Architecture, database design, API contracts, roles, file ownership, MySQL DDL | Architect |

## Backend: run the tests

```bash
cd backend
npm install
npm test          # 49 tests on an in-memory database; no MySQL needed
```

To run against MySQL, copy `backend/.env.example` to `backend/.env`, point it at a **non-production** database, then:

```bash
npm run migration:sql   # print the SQL for review (no database connection)
npm run migrate         # create the ct_* tables
npm run seed:dev        # optional demo data (refuses to run in production/staging)
npm run dev
```

## Workflow

One branch: `main`. Pull with `git pull --rebase origin main` before you start, change only the folders you own, make sure `npm test` passes, then push. Never force-push. Details are in [FILE_OWNERSHIP.md](docs/consulting-portal/FILE_OWNERSHIP.md).

Never commit `.env` files, real credentials, or uploaded documents.
