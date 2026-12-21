# Consulting Portal — File ownership

Each path has one owner. To change a file you don't own, ask its owner.

## Branches

```
main
  └── feature/beaumont-consulting-portal     integration branch (shared docs and contracts)
          ├── feature/beaumont-backend       Developer 1
          ├── feature/beaumont-frontend      Developer 2
          └── feature/beaumont-documents     Developer 3
```

- Each developer branches from `feature/beaumont-consulting-portal` and opens pull requests back into it.
- Merge order: backend first (it owns the shared core), then documents, then frontend.
- Only the reviewed integration branch is merged into `main`, with approval.
- Before opening a pull request, rebase on or merge the latest `feature/beaumont-consulting-portal`.

## Ownership

| Path | Owner | Branch |
|---|---|---|
| `backend/package.json`, `package-lock.json` | Developer 1 (others request dependencies) | `feature/beaumont-backend` |
| `backend/src/app.js`, `server.js`, `routes/` | Developer 1 | |
| `backend/src/config/environment.js`, `config/database.js` | Developer 1 | |
| `backend/src/core/**` (auth, permissions, validation, audit, errors) | Developer 1 | |
| `backend/src/database/knexfile.js`, `migrations/20261221_001_ct_core.js`, `seeds/01_dev_demo.js` | Developer 1 | |
| `backend/src/modules/consulting/index.js` (router mounting) | Developer 1 | |
| `backend/src/modules/consulting/{common.validation.js, auth, organisations, memberships, staff, projects, deliverables, dashboard}/` | Developer 1 | |
| `backend/src/scripts/` | Developer 1 | |
| `backend/tests/{unit,integration,security,tenant-isolation}/` (existing files), `tests/helpers/setup.js` | Developer 1 | |
| `backend/src/config/storage.js` | Developer 3 | `feature/beaumont-documents` |
| `backend/src/modules/consulting/{documents,folders,training}/` | Developer 3 | |
| `backend/src/database/migrations/2026xxxx_002_ct_documents.js` (new file) | Developer 3 | |
| `backend/private-storage/` (contents never committed) | Developer 3 | |
| `backend/tests/**/documents*.test.js`, `tests/**/regression*.test.js` (new files) | Developer 3 | |
| `frontend/**` (consulting area) | Developer 2 | `feature/beaumont-frontend` |
| `docs/consulting-portal/**` | Architect (Claude); developers propose changes | |

Rules:

- Developer 2 builds only against `API_CONTRACTS.md`. Request contract changes from Developer 1; don't work around them in the UI.
- Developer 3 asks Developer 1 to add new permissions to `core/middleware/authorize.js` and to mount the document routers in `modules/consulting/index.js`.
- Never edit a migration that has already been shared. Add a new one instead.
- Never commit `.env`, real credentials, or anything in `private-storage/`.
