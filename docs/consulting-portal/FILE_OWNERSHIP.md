# Consulting Portal — File ownership

Each path has one owner. To change a file you don't own, ask its owner.

## Workflow: one branch

Everyone works on `main`. There are no feature branches.

- Before starting work: `git pull --rebase origin main`.
- Change only the folders you own (table below). That keeps commits from colliding.
- Before pushing: run `npm test` in `backend/`; all tests must pass.
- Push small, frequent commits: `git pull --rebase origin main && git push origin main`.
- Never force-push `main`, and never rewrite commits that are already pushed.
- If a pull shows a conflict in a file you don't own, stop and ask its owner.

## Ownership

| Path | Owner |
|---|---|
| `backend/package.json`, `package-lock.json` | Developer 1 (others request dependencies) |
| `backend/src/app.js`, `server.js`, `routes/` | Developer 1 |
| `backend/src/config/environment.js`, `config/database.js` | Developer 1 |
| `backend/src/core/**` (auth, permissions, validation, audit, errors) | Developer 1 |
| `backend/src/database/knexfile.js`, `migrations/20261221_001_ct_core.js`, `seeds/01_dev_demo.js` | Developer 1 |
| `backend/src/modules/consulting/index.js` (router mounting) | Developer 1 |
| `backend/src/modules/consulting/{common.validation.js, auth, organisations, memberships, staff, projects, deliverables, dashboard}/` | Developer 1 |
| `backend/src/scripts/` | Developer 1 |
| `backend/tests/{unit,integration,security,tenant-isolation}/` (existing files), `tests/helpers/setup.js` | Developer 1 |
| `backend/src/config/storage.js` | Developer 3 |
| `backend/src/modules/consulting/{documents,folders,training}/` | Developer 3 |
| `backend/src/database/migrations/2026xxxx_002_ct_documents.js` (new file) | Developer 3 |
| `backend/private-storage/` (contents never committed) | Developer 3 |
| `backend/tests/**/documents*.test.js`, `tests/**/regression*.test.js` (new files) | Developer 3 |
| `frontend/**` (consulting area) | Developer 2 |
| `docs/consulting-portal/**` | Architect (Claude); developers propose changes |

Rules:

- Developer 2 builds only against `API_CONTRACTS.md`. Request contract changes from Developer 1; don't work around them in the UI.
- Developer 3 asks Developer 1 to add new permissions to `core/middleware/authorize.js` and to mount the document routers in `modules/consulting/index.js`.
- Never edit a migration that has already been shared. Add a new one instead.
- Never commit `.env`, real credentials, or anything in `private-storage/`.
