# Storage Architecture (D3-MP5)

**Owner:** Developer 3  
**Entry point:** [storage.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/storage.js)  
**Drivers:** [storage/index.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/storage/index.js), [localDriver.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/storage/localDriver.js), [s3Driver.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/storage/s3Driver.js)

## 1. Pluggable Driver Interface

All document persistence operations route through a single `StorageDriver` interface selected by `STORAGE_DRIVER`:

| Method | Purpose |
|---|---|
| `stageTemp(organisationId, buffer)` | Stage uploaded bytes before antivirus scanning so unscanned payloads never enter permanent storage. |
| `promoteTemp(staged, storageKey, expectedOrganisationId, options)` | Move/upload verified bytes to the permanent private key after scanning passes. |
| `discardTemp(staged)` | Delete/clear staged payload on scan error, timeout, or promotion failure. |
| `quarantineTemp(staged, organisationId, reasonCode)` | Isolate infected payloads away from permanent storage (in `.quarantine/` locally; discarded in S3 mode without uploading to permanent prefix). |
| `write(storageKey, expectedOrganisationId, buffer, options)` | Atomic direct write (backwards-compatible helper). |
| `exists(storageKey, expectedOrganisationId)` | Check existence while enforcing UUID key syntax and tenant prefix. |
| `openReadStream(storageKey, expectedOrganisationId)` | Stream bytes strictly for authenticated, authorized backend downloads. |
| `remove(storageKey, expectedOrganisationId)` | Safe cleanup/purge helper returning `{ removed, reason?, errorCode? }` without throwing over primary DB errors. |

## 2. Supported Drivers

### A. `LocalStorageDriver` (`STORAGE_DRIVER=local`, default)
- Stores files under `STORAGE_ROOT` (default `backend/private-storage`, resolved outside `public/`, `static/`, `www/`, `htdocs/`, `webroot/`).
- Enforces `0o700` directory mode and `0o600` file mode.
- Rejects symlinked storage roots, symlinked tenant directories, symlinked target files, and canonical-path escapes.
- Stages uploads as hidden `.staging-<uuid>` files inside `<STORAGE_ROOT>/<orgUuid>/`, then atomically renames to `<orgUuid>/<fileUuid>.<ext>` after AV verification.
- Quarantines infected files under `<STORAGE_ROOT>/.quarantine/<orgUuid>/<uuid>.quarantined`, which is strictly unreachable by `openReadStream()` because `STORAGE_KEY_RE` rejects dot-prefixed segments.

### B. `S3StorageDriver` (`STORAGE_DRIVER=s3`)
- Zero-dependency AWS Signature Version 4 implementation using Node built-in `node:crypto`, `node:stream`, and `fetch`.
- Sends `x-amz-acl: private` on every `PUT` request.
- Never generates public or unrestricted URLs.
- Never logs or returns `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, or `Authorization` headers.
- Validates `storageKey` syntax and tenant prefix before every remote operation.
- Supports injectable `fetchImpl` for offline contract tests.
- **Verification status:** Verified offline via mocked SigV4 unit tests (`tests/unit/storage-drivers.test.js`). **Live cloud S3 integration is UNVERIFIED** pending infrastructure bucket provisioning and credentials.

## 3. Environment Variables (Coordinate with Developer 1 / Infrastructure)

| Variable | Default | Notes |
|---|---|---|
| `STORAGE_DRIVER` | `local` | `local` or `s3` |
| `STORAGE_ROOT` | `./private-storage` | Local private storage path (must be outside public web roots) |
| `MAX_UPLOAD_BYTES` | `20971520` (20 MB) | Hard ceiling enforced at 100 MB |
| `S3_BUCKET` | _(required for s3)_ | Private bucket name (public access blocked) |
| `S3_REGION` | `eu-west-2` | AWS/S3 region |
| `S3_ENDPOINT` | _(empty)_ | Optional S3-compatible endpoint (`https://...` or `http://...`) |
| `S3_ACCESS_KEY_ID` | _(required for s3)_ | Secret — never commit or log |
| `S3_SECRET_ACCESS_KEY` | _(required for s3)_ | Secret — never commit or log |
| `S3_PREFIX` | _(empty)_ | Optional object key prefix (e.g. `consulting`) |
| `S3_TIMEOUT_MS` | `30000` | Upstream HTTP timeout (ms) |

> **Note:** `backend/.env.example` and `backend/src/config/environment.js` are owned by Developer 1 and were intentionally not edited in D3-MP5. Please add the keys above during infrastructure integration.

## 4. Production Deployment Recommendations
- For multi-instance production, use a private S3-compatible bucket with **Block Public Access** enabled, server-side encryption (SSE-S3 or SSE-KMS), versioning enabled, and lifecycle rules for incomplete multipart uploads.
- Keep `STORAGE_ROOT` on encrypted persistent storage with restrictive OS permissions if running single-instance local storage.
- Never mount `STORAGE_ROOT` or `.quarantine/` under Express static middleware or reverse-proxy public paths.
