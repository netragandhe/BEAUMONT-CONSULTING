# Documents module (Developer 3)

Not built yet: the secure document library, folders, uploads and downloads, and version history.

Read the "For Developer 3" section at the end of [API_CONTRACTS.md](../../../../../docs/consulting-portal/API_CONTRACTS.md) before starting. In short:

- Files go in private storage and are only ever served through an authenticated, permission-checked endpoint. No public URLs.
- Scope every query with `req.scope`. Another organisation's records must return 404.
- Add a new migration file. Don't edit `20261221_001_ct_core.js`.
- Ask Developer 1 to add permissions and to mount your routers.
