'use strict';

/**
 * Retention report & opt-in anonymisation script (Developer 1).
 *
 * Default mode (no flags): READ-ONLY report of:
 *   1. Deactivated users eligible for personal-field anonymisation (updated_at older than RETENTION_USER_DAYS).
 *   2. Archived organisations kept for manual review/deletion (never auto-deleted).
 *
 * Apply mode (--apply):
 *   Requires interactive typed confirmation: "ANONYMISE <N> USERS".
 *   Runs inside a single transaction (FOR UPDATE on MySQL/MariaDB), anonymises personal fields only
 *   (no hard deletes of business records), invalidates open tokens/recovery codes, and writes audit entries.
 */

const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const env = require('../config/environment');
const { getDb, closeDb } = require('../config/database');
const { newId, nowSql } = require('../core/utils');

function supportsRowLock(trx) {
  const dialect = trx?.client?.config?.client;
  return dialect === 'mysql' || dialect === 'mysql2';
}

function isAnonymisedEmail(email) {
  return typeof email === 'string' && /^anonymised-[0-9a-f-]+@deleted\.local$/i.test(email);
}

function computeCutoffSql(userDays = env.retentionUserDays, now = new Date()) {
  const days = Number(userDays);
  if (!Number.isInteger(days) || days < 1) {
    throw new Error('RETENTION_USER_DAYS must be a positive integer');
  }
  return nowSql(new Date(now.getTime() - days * 24 * 60 * 60 * 1000));
}

async function buildRetentionReport(db = getDb(), { userDays = env.retentionUserDays, now = new Date() } = {}) {
  const cutoff = computeCutoffSql(userDays, now);

  const candidateUsers = await db('ct_users')
    .where({ status: 'deactivated' })
    .andWhere('updated_at', '<', cutoff)
    .orderBy('updated_at', 'asc')
    .select('id', 'email', 'user_type', 'updated_at');

  const usersToAnonymise = candidateUsers
    .filter((u) => !isAnonymisedEmail(u.email))
    .map((u) => ({
      id: u.id,
      userType: u.user_type,
      updatedAt: u.updated_at,
      fieldsToAnonymise: ['email', 'full_name', 'job_title', 'phone', 'password_hash', 'mfa_secret_encrypted', 'mfa_enabled_at'],
    }));

  const archivedOrgs = await db('ct_organisations')
    .where({ status: 'archived' })
    .orderBy('updated_at', 'asc')
    .select('id', 'name', 'account_reference', 'updated_at');

  const archivedOrganisations = [];
  for (const org of archivedOrgs) {
    const count = async (table) => {
      const row = await db(table).where({ organisation_id: org.id }).count({ n: '*' }).first();
      return Number(row?.n ?? 0);
    };
    const [memberships, projects, deliverables, documents, actions, meetings] = await Promise.all([
      count('ct_memberships'),
      count('ct_projects'),
      count('ct_deliverables'),
      count('ct_documents'),
      count('ct_actions'),
      count('ct_meetings'),
    ]);
    archivedOrganisations.push({
      id: org.id,
      name: org.name,
      accountReference: org.account_reference,
      updatedAt: org.updated_at,
      action: 'manual_review_for_deletion',
      recordCounts: { memberships, projects, deliverables, documents, actions, meetings },
    });
  }

  return {
    generatedAt: now.toISOString(),
    mode: 'report_only',
    retentionUserDays: Number(userDays),
    cutoffUtc: cutoff,
    deactivatedUsersEligible: usersToAnonymise,
    archivedOrganisations,
  };
}

async function applyUserAnonymisation(db = getDb(), { userDays = env.retentionUserDays, now = new Date() } = {}) {
  const cutoff = computeCutoffSql(userDays, now);
  const nowStr = nowSql(now);
  const anonymisedIds = [];

  await db.transaction(async (trx) => {
    const q = trx('ct_users')
      .where({ status: 'deactivated' })
      .andWhere('updated_at', '<', cutoff)
      .select('id', 'email', 'token_version');
    if (supportsRowLock(trx)) q.forUpdate();
    const candidates = (await q).filter((u) => !isAnonymisedEmail(u.email));

    for (const user of candidates) {
      await trx('ct_users').where({ id: user.id }).update({
        email: `anonymised-${user.id}@deleted.local`,
        full_name: 'Removed User',
        job_title: null,
        phone: null,
        password_hash: null,
        mfa_secret_encrypted: null,
        mfa_enabled_at: null,
        token_version: user.token_version + 1,
        updated_at: nowStr,
      });
      await trx('ct_user_tokens').where({ user_id: user.id }).whereNull('used_at').update({ used_at: nowStr });
      await trx('ct_mfa_recovery_codes').where({ user_id: user.id }).whereNull('used_at').update({ used_at: nowStr });
      await trx('ct_audit_log').insert({
        id: newId(),
        actor_user_id: null,
        organisation_id: null,
        action: 'retention.user_anonymised',
        entity_type: 'user',
        entity_id: user.id,
        metadata: JSON.stringify({ retentionUserDays: Number(userDays), cutoffUtc: cutoff }),
        ip_address: null,
        created_at: nowStr,
      });
      anonymisedIds.push(user.id);
    }
  });

  return { anonymisedCount: anonymisedIds.length, anonymisedIds, cutoffUtc: cutoff };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const db = getDb();
  const report = await buildRetentionReport(db);
  console.log(JSON.stringify(report, null, 2));

  if (!apply) return;

  if (report.deactivatedUsersEligible.length === 0) {
    console.log('No deactivated users are eligible for anonymisation.');
    return;
  }

  if (!stdin.isTTY) {
    throw new Error('--apply requires an interactive terminal for typed confirmation');
  }

  const expected = `ANONYMISE ${report.deactivatedUsersEligible.length} USERS`;
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = (await rl.question(`Type "${expected}" to anonymise these users in a transaction: `)).trim();
    if (answer !== expected) {
      console.log('Confirmation did not match. Aborted with no changes.');
      process.exitCode = 1;
      return;
    }
  } finally {
    rl.close();
  }

  const result = await applyUserAnonymisation(db);
  console.log(JSON.stringify({ mode: 'applied', ...result }, null, 2));
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    })
    .finally(closeDb);
}

module.exports = { buildRetentionReport, applyUserAnonymisation, computeCutoffSql, isAnonymisedEmail };
