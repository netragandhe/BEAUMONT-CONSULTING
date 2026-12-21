# Backup & Restore Guide (Beaumont Consulting Portal)

## 1. Environment Variables
- `BACKUP_DIR` — required absolute path **outside** the repository (e.g. `C:\backups\beaumont` or `/var/backups/beaumont`). Both scripts refuse to write inside the repo.
- `BACKUP_KEEP` — number of **complete** backup sets to retain (default: `14`). Partial or incomplete files are never counted toward `BACKUP_KEEP` and never pruned automatically.
- `MYSQL_BIN_DIR` — optional path containing `mysql` / `mysqldump` binaries (defaults to `PATH`, with `C:\xampp\mysql\bin` fallback on Windows).
- `RESTORE_TEST_DB` — optional target database for `restore-check.js` (default: `<DB_NAME>_restore_test`; **must** match `/^[a-z0-9_]+_restore_test$/i`).

### Temporary Credentials File Protection
Passwords are read from `backend/.env` and never placed on the command line or printed in logs.
Both `backup.js` and `restore-check.js` create a unique temporary directory under `os.tmpdir()`, lock down its permissions **before** writing `client.cnf`, and delete the entire directory in a `finally` block:
- **POSIX (Linux/macOS):** `chmod 0700` on the directory and `0600` on `client.cnf`.
- **Windows:** `mode 0600` alone does **not** protect files on NTFS, so the scripts run `icacls <dir> /inheritance:r /grant:r "<current-user>:(OI)(CI)F"` (using `whoami`) before writing `client.cnf`. If `icacls` fails, the script aborts and removes the temp directory instead of writing unprotected credentials.

## 2. Backup Artifacts & Atomicity
Each run streams directly to `*.partial` files and renames atomically only after the producing command exits `0` and streams finish. On any failure, partial and uncommitted artifacts created by that run are removed.

Each **complete** backup set consists of:
- `beaumont-db-<db>-<timestamp>.sql.gz` + `.sha256`
- `beaumont-storage-<db>-<timestamp>.tar.gz` + `.sha256` (private `STORAGE_ROOT` documents, when present)
- `beaumont-manifest-<db>-<timestamp>.json` — written **last** so only finalized sets are treated as complete. Contains:
  - `schemaVersion`, `createdAt`, `database`, `serverVersion`, `isMariaDb`, `gtidFlagOmitted`
  - `tables` and `rowCounts` (counted directly from the `mysqldump` stream — exact same consistent snapshot as the SQL dump itself)
  - SHA-256 checksums and sizes for the SQL dump and storage archive

### Where Backups Go & Encryption
- Store backups **outside the git repository and web root** on restricted-access storage (`0700` directory on Linux, restricted NTFS ACLs on Windows).
- **Encryption at rest:** encrypt the backup directory or copy artifacts to encrypted off-site object storage (e.g., SSE-KMS on cloud storage, BitLocker/LUKS for disk encryption, or `gpg --symmetric --cipher-algo AES256` / `age` before off-site transfer). Keys must be stored separately from the backups.

## 3. Daily Scheduling
### Linux (`cron`)
Run daily at `02:00 UTC`:
```cron
0 2 * * * BACKUP_DIR=/var/backups/beaumont BACKUP_KEEP=14 /usr/bin/node /opt/beaumont/backend/src/scripts/backup.js >> /var/log/beaumont-backup.log 2>&1
```

### Windows Task Scheduler
1. Create a task running daily at `02:00`.
2. Action: **Start a program**
   - Program: `node.exe`
   - Arguments: `src/scripts/backup.js`
   - Start in: `D:\Kiaan Project\BEAUMONT CONSULTIN\backend`
3. Ensure `BACKUP_DIR` (outside the repo) and `BACKUP_KEEP` are set in the task environment or system variables.

## 4. Verification (`restore-check.js`)
Restore the latest **valid complete** backup (valid manifest + matching SHA-256 checksums for SQL and storage archive) into a **separate** empty database ending in `_restore_test` (never `beaumont_dev` or production):
```powershell
$env:BACKUP_DIR="C:\backups\beaumont"
node src/scripts/restore-check.js
```
What `restore-check.js` verifies:
1. Skips `*.partial` files, orphan dumps without manifests, and sets with missing/mismatched checksums.
2. Streams `gunzip` into `<DB_NAME>_restore_test` (hard-guarded by `/^[a-z0-9_]+_restore_test$/i`).
3. Compares restored row counts for every table against **`manifest.rowCounts`** (not the live database, so writes after backup do not cause false failures).
4. Verifies the storage archive SHA-256 checksum, checks readability with `tar -tzf`, and confirms every `ct_document_versions.storage_key` in the restored snapshot is present in the archive.
5. Prints structured JSON with `PASS` or `FAIL` and full details (exits non-zero on `FAIL`).

## 5. Emergency Restore Procedure
1. **Confirm the incident and pause traffic** (stop backend instances so no concurrent writes occur).
2. **Select the latest complete backup manifest** and verify checksums for both the `.sql.gz` and storage `.tar.gz` (`sha256sum -c` / `Get-FileHash -Algorithm SHA256`).
3. **Test into a fresh `*_restore_test` database first** using `restore-check.js` to confirm DB counts and storage archive integrity.
4. **Provision or select the target recovery database** (preserve the damaged database for forensics rather than overwriting it immediately).
5. **Decompress and restore** the SQL dump using a protected temporary MySQL option file, and restore `STORAGE_ROOT` from the matching `beaumont-storage-*.tar.gz`.
6. **Point `backend/.env` to the recovered database**, run `npx prisma migrate status`, start the API, and verify `/api/health`, login, document downloads, and audit logs before reopening traffic.

## 6. Recovery Targets *(to confirm with Beaumont)*
- **RPO (Recovery Point Objective):** `24 hours` with daily backups — **to confirm with Beaumont** (consider binary logging / hourly dumps if shorter RPO is required).
- **RTO (Recovery Time Objective):** `4 hours` — **to confirm with Beaumont**.