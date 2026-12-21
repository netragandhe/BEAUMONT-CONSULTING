'use strict';

/**
 * Backup restore verification script (Developer 1).
 *
 * - Restores the latest beaumont-db-*.sql.gz from BACKUP_DIR ONLY into a database whose name
 *   ends in "_restore_test" (default: "<DB_NAME>_restore_test"). Refuses all other targets.
 * - Verifies the SHA-256 checksum before restoring.
 * - Passes credentials via a temporary 0600 option file (deleted in finally).
 * - Compares exact row counts per table with the source database and prints PASS or FAIL.
 *
 * Usage:
 *   BACKUP_DIR="C:\backups\beaumont" node src/scripts/restore-check.js
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn, spawnSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

const env = require('../config/environment');
const { resolveBinary } = require('./backup');

function assertSafeRestoreTarget(dbName) {
  if (!dbName || !/_restore_test$/i.test(String(dbName))) {
    throw new Error(`Refusing to restore into unsafe target database "${dbName}" — name must end in "_restore_test".`);
  }
}

function escapeOptionValue(val) {
  return String(val ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function createTempOptionFile() {
  const cnfPath = path.join(os.tmpdir(), `beaumont-restore-${crypto.randomBytes(8).toString('hex')}.cnf`);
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

function runMysql(mysqlBin, cnfPath, sql, dbName = null) {
  const args = [`--defaults-extra-file=${cnfPath}`, '--batch', '--skip-column-names'];
  if (dbName) args.push(dbName);
  args.push('-e', sql);
  const res = spawnSync(mysqlBin, args, { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`mysql command failed (exit ${res.status}): ${res.stderr.trim()}`);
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

function findLatestBackup(backupDir) {
  const files = fs.readdirSync(backupDir)
    .filter((f) => /^beaumont-db-.+\.sql\.gz$/.test(f))
    .sort()
    .reverse();
  if (!files.length) throw new Error(`No beaumont-db-*.sql.gz backup found in ${backupDir}`);
  return path.join(backupDir, files[0]);
}

async function getCounts(mysqlBin, cnfPath, dbName) {
  const tables = runMysql(
    mysqlBin,
    cnfPath,
    `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${dbName.replace(/'/g, '')}' AND (TABLE_NAME LIKE 'ct\\_%' OR TABLE_NAME = '_prisma_migrations') ORDER BY TABLE_NAME;`,
  );
  const counts = {};
  for (const t of tables) {
    if (!/^(ct_[a-z0-9_]+|_prisma_migrations)$/i.test(t)) continue;
    const [n] = runMysql(mysqlBin, cnfPath, `SELECT COUNT(*) FROM \`${t}\`;`, dbName);
    counts[t] = Number(n || 0);
  }
  return counts;
}

async function main() {
  const backupDir = process.env.BACKUP_DIR;
  if (!backupDir) throw new Error('BACKUP_DIR is required.');

  const sourceDb = env.db.database;
  const targetDb = (process.env.RESTORE_TEST_DB || `${sourceDb}_restore_test`).trim();
  assertSafeRestoreTarget(targetDb);

  const backupPath = findLatestBackup(path.resolve(backupDir));
  const checksumPath = `${backupPath}.sha256`;
  if (!fs.existsSync(checksumPath)) {
    throw new Error(`Missing checksum file: ${checksumPath}`);
  }
  const expectedHash = fs.readFileSync(checksumPath, 'utf8').trim().split(/\s+/)[0];
  const actualHash = await sha256File(backupPath);
  if (expectedHash !== actualHash) {
    throw new Error(`Checksum mismatch for ${backupPath}: expected ${expectedHash}, got ${actualHash}`);
  }

  const mysqlBin = resolveBinary('mysql');
  const cnfPath = createTempOptionFile();
  try {
    const exists = runMysql(mysqlBin, cnfPath, `SHOW DATABASES LIKE '${targetDb.replace(/'/g, '')}';`);
    if (!exists.length) {
      throw new Error(`Target database "${targetDb}" does not exist. Create it first after owner approval before running restore-check.`);
    }

    // Stream gunzip straight into mysql targeting ONLY *_restore_test.
    const child = spawn(mysqlBin, [`--defaults-extra-file=${cnfPath}`, targetDb], {
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    const exitPromise = new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`mysql restore failed (exit ${code}): ${stderr.trim()}`));
      });
    });

    await Promise.all([
      pipeline(fs.createReadStream(backupPath), zlib.createGunzip(), child.stdin),
      exitPromise,
    ]);

    const sourceCounts = await getCounts(mysqlBin, cnfPath, sourceDb);
    const targetCounts = await getCounts(mysqlBin, cnfPath, targetDb);
    const allTables = [...new Set([...Object.keys(sourceCounts), ...Object.keys(targetCounts)])].sort();

    const mismatches = [];
    for (const table of allTables) {
      if (sourceCounts[table] !== targetCounts[table]) {
        mismatches.push({ table, source: sourceCounts[table] ?? null, restored: targetCounts[table] ?? null });
      }
    }

    const passed = mismatches.length === 0 && allTables.length > 0;
    console.log(JSON.stringify({
      result: passed ? 'PASS' : 'FAIL',
      backupFile: backupPath,
      checksumVerified: true,
      sourceDb,
      targetDb,
      tablesCompared: allTables.length,
      mismatches,
    }, null, 2));

    if (!passed) process.exitCode = 1;
  } finally {
    fs.rmSync(cnfPath, { force: true });
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('restore-check failed:', err.message);
    process.exitCode = 1;
  });
}

module.exports = { assertSafeRestoreTarget };
