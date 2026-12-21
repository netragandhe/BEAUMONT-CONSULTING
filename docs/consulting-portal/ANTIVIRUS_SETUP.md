# Antivirus & Malware Scanning Setup (D3-MP5)

**Owner:** Developer 3  
**Modules:** [antivirus/index.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/antivirus/index.js), [clamavScanner.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/antivirus/clamavScanner.js), [mockScanner.js](file:///Users/shivamahirwar/Desktop/BEAUMONT-CONSULTING/BEAUMONT-CONSULTING/backend/src/config/antivirus/mockScanner.js)

> [!IMPORTANT]
> **Current environment status:** `clamd` / `clamscan` / `clamdscan` are **not installed** in the local development environment. Antivirus integration is **implemented and verified offline against a local TCP mock `clamd` server**, **not yet verified against a live ClamAV daemon**.

## 1. Upload Scan Lifecycle States

Explicit states defined in `SCAN_STATUSES`:
- `PENDING` — File uploaded while `AV_SCANNER_ENABLED=false` (never marked `CLEAN`).
- `SCANNING` — In-flight scan state.
- `CLEAN` — Scanner explicitly returned `OK`.
- `INFECTED` — Scanner explicitly returned `<signature> FOUND`.
- `ERROR` — Scanner unavailable, timed out, threw an exception, or returned an unexpected response (**fail closed**).
- `QUARANTINED` — Infected payload isolated away from permanent storage and blocked from download.

## 2. Fail-Closed Upload Flow

1. Upload validation runs first (size, extension, double-extension check, MIME check, magic bytes).
2. Payload is written to temporary staging via `storage.stageTempFile()`.
3. If `AV_SCANNER_ENABLED=true`:
   - `CLEAN` → file is promoted to permanent private storage; DB transaction writes metadata and audit log with `avScanStatus: 'CLEAN'` and `avEngine`.
   - `INFECTED` → file is moved to quarantine via `storage.quarantineTempFile()`; audits `document.malware_detected` + `document.quarantined`; returns `422` (`File rejected by security scan`) without leaking signature names or quarantine paths.
   - `ERROR` / timeout / exception / unexpected response → staged file is deleted via `storage.discardTempFile()`; audits `document.scanner_unavailable` + `document.rejected`; returns `503 SCANNER_UNAVAILABLE`.
4. If `AV_SCANNER_ENABLED=false`:
   - File is promoted with `avScanStatus: 'PENDING'` and `avEngine: null` (**never** marked `'CLEAN'`).
5. When `REQUIRE_CLEAN_SCAN=true`:
   - `prepareDownload()` inspects `ct_audit_log` for the requested `versionId` and denies download (`403 SCAN_REQUIRED`) unless a `CLEAN` verdict is recorded and no `INFECTED`/`QUARANTINED` event exists for that version.

## 3. ClamAV Protocol & Security

- `ClamAVScanner` communicates directly over TCP using clamd's binary `zINSTREAM\0` protocol (64 KB chunks + zero-length terminator).
- **Never** invokes a shell or passes uploaded filenames to OS commands (eliminating command injection).
- Enforces `AV_SCAN_TIMEOUT_MS` (default `15000` ms, minimum `500` ms).
- `AV_SCANNER_PROVIDER=mock` is strictly rejected outside `NODE_ENV=test`.

## 4. Environment Variables (Coordinate with Developer 1 / Infrastructure)

| Variable | Default | Notes |
|---|---|---|
| `AV_SCANNER_ENABLED` | `false` | Set `true` in staging/production once `clamd` is reachable |
| `AV_SCANNER_PROVIDER` | `clamav` | `clamav` (production) or `mock` (`NODE_ENV=test` only) |
| `CLAMAV_HOST` | `127.0.0.1` | Hostname/IP of private `clamd` service |
| `CLAMAV_PORT` | `3310` | TCP port of `clamd` |
| `AV_SCAN_TIMEOUT_MS` | `15000` | Per-file scan timeout (ms) |
| `REQUIRE_CLEAN_SCAN` | `false` | Set `true` in production to block downloading any unscanned (`PENDING`) or quarantined file |

## 5. Production Infrastructure Checklist

1. Deploy `clamd` on a private network interface (never expose TCP `3310` publicly).
2. Enable automatic signature updates (`freshclam`) and monitor database freshness alerts.
3. Set `StreamMaxLength` in `clamd.conf` >= `MAX_UPLOAD_BYTES` (default 20 MB; recommend 25 MB+).
4. Enable `AV_SCANNER_ENABLED=true` and `REQUIRE_CLEAN_SCAN=true` in staging and production.
5. Run an EICAR test upload in staging to confirm `422` rejection, quarantine isolation, and audit log emission.
6. Alert on `document.malware_detected` and spikes in `document.scanner_unavailable`.
7. Add periodic monitoring/re-scan workflow if migrating previously `PENDING` documents uploaded before AV activation.
