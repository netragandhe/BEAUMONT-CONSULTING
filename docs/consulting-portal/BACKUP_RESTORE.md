# Backup & Restore Guide (Beaumont Consulting Portal)

## 1. Environment Variables
- `BACKUP_DIR` — required absolute path **outside** the repository (e.g. `C:\backups\beaumont` or `/var/backups/beaumont`). Both scripts refuse to write inside the repo.
- `BACKUP_KEEP` — number of backup sets to retain (default: `14`).
- `MYSQL_BIN_DIR` — optional path containing `mysql` / `mysqldump` binaries (defaults to `PATH`, with `C:\xampp\mysql\bin` fallback on Windows).
- `RESTORE_TEST_DB` — optional target database for `restore-check.js` (default: `<DB_NAME>_restore_test`; **must** end in `_restore_test`).

Credentials are read from `backend/.env` and passed exclusively via a temporary `0600` `--defaults-extra-file`, deleted immediately in a `finally` block. Passwords are never placed on the command line or printed in logs.

## 2. Where Backups Go & Encryption
- Store backups **outside the git repository and web root** on restricted-access storage (`0700` directory on Linux, restricted NTFS ACLs on Windows).
- Each run writes:
  - `beaumont-db-<db>-<timestamp>.sql.gz` + `.sha256`
  - `beaumont-storage-<db>-<timestamp>.tar.gz` + `.sha256` (private `STORAGE_ROOT` documents)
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
Restore the latest backup into a **separate** empty database ending in `_restore_test` (never `beaumont_dev` or production):
```powershell
$env:BACKUP_DIR="C:\backups\beaumont"
node src/scripts/restore-check.js
```
The script verifies the `.sha256` checksum, streams `gunzip` into `<DB_NAME>_restore_test`, compares exact row counts for every `ct_*` table and `_prisma_migrations`, and outputs `PASS` or `FAIL`.

## 5. Emergency Restore Procedure
1. **Confirm the incident and pause traffic** (stop backend instances so no concurrent writes occur).
2. **Verify checksums** for both the chosen `.sql.gz` and storage `.tar.gz` (`sha256sum -c` / `Get-FileHash -Algorithm SHA256`).
3. **Test into a fresh `*_restore_test` database first** using `restore-check.js` to confirm integrity.
4. **Provision or select the target recovery database** (preserve the damaged database for forensics rather than overwriting it immediately).
5. **Decompress and restore** the SQL dump using a temporary `0600` MySQL option file, and restore `STORAGE_ROOT` from the matching `beaumont-storage-*.tar.gz`.
6. **Point `backend/.env` to the recovered database**, run `npx prisma migrate status`, start the API, and verify `/api/health`, login, document downloads, and audit logs before reopening traffic.

## 6. Recovery Targets *(to confirm with Beaumont)*
- **RPO (Recovery Point Objective):** `24 hours` with daily backups — **to confirm with Beaumont** (consider binary logging / hourly dumps if shorter RPO is required).
- **RTO (Recovery Time Objective):** `4 hours` — **to confirm with Beaumont**.
