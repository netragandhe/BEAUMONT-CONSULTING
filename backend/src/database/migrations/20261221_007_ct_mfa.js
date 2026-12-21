'use strict';

/**
 * Consulting & Training module - MFA (TOTP secrets encrypted with AES-256-GCM + recovery codes).
 *
 * ADDITIVE ONLY: adds nullable mfa_secret_encrypted and mfa_enabled_at to ct_users,
 * and creates ct_mfa_recovery_codes.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 */

exports.up = async function up(knex) {
  await knex.schema.alterTable('ct_users', (t) => {
    t.text('mfa_secret_encrypted').nullable();
    t.datetime('mfa_enabled_at', { precision: 3 }).nullable();
  });

  await knex.schema.createTable('ct_mfa_recovery_codes', (t) => {
    t.string('id', 36).primary();
    t.string('user_id', 36).notNullable().references('id').inTable('ct_users');
    t.string('code_hash', 64).notNullable();
    t.datetime('used_at', { precision: 3 }).nullable();
    t.index(['user_id']);
    t.index(['user_id', 'code_hash']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_mfa_recovery_codes');
  await knex.schema.alterTable('ct_users', (t) => {
    t.dropColumn('mfa_enabled_at');
    t.dropColumn('mfa_secret_encrypted');
  });
};
