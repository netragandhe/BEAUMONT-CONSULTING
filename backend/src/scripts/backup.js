'use strict';

/**
 * Non-destructive database + private storage backup script (Developer 1).
 *
 * - Dumps only ct_* tables and _prisma_migrations using mysqldump --single-transaction
 *   --routines --triggers (adds --set-gtid-purged=OFF on MySQL, omits it on MariaDB).
 * - Passes credentials via a temporary 0600 option file (deleted in finally). Never puts
 *   passwords on the command line or in logs.
 * - Writes gzipped SQL + SHA-256 checksum + private STORAGE_ROOT tar.gz archive + SHA-256
 *   to BACKUP_DIR (MUST be outside the repository).
 * - Keeps the latest BACKUP_KEEP (default 14) backup sets.
 *
 * Usage:
 *   BACKUP_DIR="C:\backups\beaumont" node src/scripts/backup.js
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn, spawnSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

const env = require('../config/environment');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');

function resolveBinary(name) {
  const exe = process.platform === 'win32' ? `${name}.exe` : name;
  const envDir = process.env.MYSQL_BIN_DIR;
  if (envDir) {
    const candidate = path.join(envDir, exe);
    if (fs.existsSync(candidate)) return candidate;
  }
  const xamppCandidate = path.join('C:\\xampp\\mysql\\bin', exe);
  if (process.platform === 'win32' && fs.existsSync(xamppCandidate)) return xamppCandidate;
  return name;
}

function escapeOptionValue(val) {
  return String(val ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function createTempOptionFile() {
  const cnfPath = path.join(os.tmpdir(), `beaumont-my-${crypto.randomBytes(8).toString('hex')}.cnf`);
  const content = [
    '[client]',
    `host=${env.db.host}`,
    `port=${env.db.port}`,
    `user="${escapeOptionValue(env.db.user)}"`,
    `password="${escapeOptionValue(env.db.password || '')}"`,
    'default-character-set=utf8mb4',
    '',
  ].join('\n');
  fs.writeFileSync(cnfPath, content, { mode: 0o600, encoding: 'utf8' });
  return cnfPath;
}

function assertBackupDirOutsideRepo(backupDir) {
  const resolved = path.resolve(backupDir);
  const rel = path.relative(REPO_ROOT, resolved);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error(`Refusing to write backups inside the repository (${resolved}). Set BACKUP_DIR outside ${REPO_ROOT}.`);
  }
  return resolved;
}

function queryScalarList(mysqlBin, cnfPath, sql, dbName = null) {
  const args = [`--defaults-extra-file=${cnfPath}`, '--batch', '--skip-column-names'];
  if (dbName) args.push(dbName);
  args.push('-e', sql);
  const res = spawnSync(mysqlBin, args, { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`mysql query failed (exit ${res.status}): ${res.stderr.trim()}`);
  }
  return res.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const s = fs.createReadStream(filePath);
    s.on('data', (chunk) => hash.update(chunk));
    s.on('error', reject);
    s.on('end', resolve);
  });
  return hash.digest('hex');
}

function timestampSlug(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-').replace('T', '_').replace('Z', 'Z');
}

function pruneOldBackups(backupDir, keep) {
  const sqlBackups = fs.readdirSync(backupDir)
    .filter((f) => /^beaumont-db-.+\.sql\.gz$/.test(f))
    .sort()
    .reverse();

  let pruned = 0;
  for (const old of sqlBackups.slice(keep)) {
    const stamp = old.replace(/^beaumont-db-/, '').replace(/\.sql\.gz$/, '');
    const related = [
      old,
      `${old}.sha256`,
      `beaumont-storage-${stamp}.tar.gz`,
      `beaumont-storage-${stamp}.tar.gz.sha256`,
    ];
    for (const f of related) {
      const p = path.join(backupDir, f);
      if (fs.existsSync(p)) {
        fs.rmSync(p, { force: true });
        pruned += 1;
      }
    }
  }
  return { keptCount: Math.min(sqlBackups.length, keep), prunedFiles: pruned };
}

async function main() {
  const rawBackupDir = process.env.BACKUP_DIR;
  if (!rawBackupDir) {
    throw new Error('BACKUP_DIR is required and must point to a folder outside the repository.');
  }
  if (!env.db.database) {
    throw new Error('DB_NAME is required in backend/.env.');
  }

  const keep = Math.max(1, Number.parseInt(process.env.BACKUP_KEEP || '14', 10) || 14);
  const backupDir = assertBackupDirOutsideRepo(rawBackupDir);
  fs.mkdirSync(backupDir, { recursive: true });

  const mysqlBin = resolveBinary('mysql');
  const mysqldumpBin = resolveBinary('mysqldump');
  const cnfPath = createTempOptionFile();

  try {
    const [version] = queryScalarList(mysqlBin, cnfPath, 'SELECT VERSION();');
    const isMariaDb = /mariadb/i.test(version || '');

    const tables = queryScalarList(
      mysqlBin,
      cnfPath,
      `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${env.db.database.replace(/'/g, '')}' AND (TABLE_NAME LIKE 'ct\\_%' OR TABLE_NAME = '_prisma_migrations') ORDER BY TABLE_NAME;`,
    );
    if (!tables.length) {
      throw new Error(`No ct_* or _prisma_migrations tables found in ${env.db.database}.`);
    }

    const stamp = timestampSlug();
    const sqlFileName = `beaumont-db-${env.db.database}-${stamp}.sql.gz`;
    const sqlFilePath = path.join(backupDir, sqlFileName);

    const dumpArgs = [
      `--defaults-extra-file=${cnfPath}`,
      '--single-transaction',
      '--routines',
      '--triggers',
    ];
    if (!isMariaDb) dumpArgs.push('--set-gtid-purged=OFF');
    dumpArgs.push(env.db.database, ...tables);

    const child = spawn(mysqldumpBin, dumpArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d.toString(); });

    const exitPromise = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`mysqldump failed (exit ${code}): ${stderr.trim()}`));
      });
    });

    await Promise.all([
      pipeline(child.stdout, zlib.createGzip({ level: 9 }), fs.createWriteStream(sqlFilePath)),
      exitPromise,
    ]);

    const sqlSizeBytes = fs.statSync(sqlFilePath).size;
    const sqlSha256 = await sha256File(sqlFilePath);
    fs.writeFileSync(`${sqlFilePath}.sha256`, `${sqlSha256}  ${sqlFileName}\n`, 'utf8');

    // Archive private document storage root (STORAGE_ROOT).
    const storageRoot = path.resolve(BACKEND_ROOT, env.storageRoot);
    let storageInfo = { archived: false, reason: 'STORAGE_ROOT does not exist' };
    if (fs.existsSync(storageRoot)) {
      const storageFileName = `beaumont-storage-${env.db.database}-${stamp}.tar.gz`;
      const storageFilePath = path.join(backupDir, storageFileName);
      const tarRes = spawnSync('tar', ['-czf', storageFilePath, '-C', path.dirname(storageRoot), path.basename(storageRoot)], {
        encoding: 'utf8',
      });
      if (tarRes.status !== 0) {
        throw new Error(`tar archive failed (exit ${tarRes.status}): ${tarRes.stderr.trim()}`);
      }
      const storageSizeBytes = fs.statSync(storageFilePath).size;
      const storageSha256 = await sha256File(storageFilePath);
      fs.writeFileSync(`${storageFilePath}.sha256`, `${storageSha256}  ${storageFileName}\n`, 'utf8');
      storageInfo = {
        archived: true,
        file: storageFilePath,
        sizeBytes: storageSizeBytes,
        sha256: storageSha256,
      };
    }

    const retention = pruneOldBackups(backupDir, keep);
    console.log(JSON.stringify({
      database: env.db.database,
      serverVersion: version,
      isMariaDb,
      gtidFlagOmitted: isMariaDb,
      tablesBackedUp: tables.length,
      backupDir,
      sqlBackup: {
        file: sqlFilePath,
        sizeBytes: sqlSizeBytes,
        sha256: sqlSha256,
        checksumFile: `${sqlFilePath}.sha256`,
      },
      storageBackup: storageInfo,
      retention,
    }, null, 2));
  } finally {
    fs.rmSync(cnfPath, { force: true });
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('backup failed:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { assertBackupDirOutsideRepo, resolveBinary };
