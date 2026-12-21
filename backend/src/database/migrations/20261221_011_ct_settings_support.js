'use strict';

/**
 * Consulting & Training module - Settings, user preferences, and Help & Support (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_settings, ct_user_preferences, ct_support_requests, ct_support_replies.
 * Portable between MySQL/MariaDB (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 * JSON payloads are stored as TEXT (JSON strings) for MariaDB 10.4 / MySQL 8 / SQLite parity.
 */

const C = require('../../core/constants/consulting');

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_settings', (t) => {
    t.string('key', 100).primary();
    t.text('value_json').notNullable();
    t.string('updated_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('updated_at', { precision: 3 }).notNullable();
  });

  await knex.schema.createTable('ct_user_preferences', (t) => {
    t.string('user_id', 36).primary().references('id').inTable('ct_users');
    t.text('notification_email_json').notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
  });

  await knex.schema.createTable('ct_support_requests', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('created_by', 36).notNullable().references('id').inTable('ct_users');
    t.string('subject', 200).notNullable();
    t.text('body').notNullable();
    t.string('category', 40).notNullable();
    t.enu('status', C.SUPPORT_STATUSES).notNullable().defaultTo('open');
    t.string('assigned_to', 36).nullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'status'], 'ct_support_requests_org_status_idx');
    t.index(['assigned_to'], 'ct_support_requests_assigned_to_idx');
    t.index(['created_at'], 'ct_support_requests_created_at_idx');
  });

  await knex.schema.createTable('ct_support_replies', (t) => {
    t.string('id', 36).primary();
    t.string('request_id', 36).notNullable().references('id').inTable('ct_support_requests');
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('author_id', 36).notNullable().references('id').inTable('ct_users');
    t.text('body').notNullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.index(['request_id', 'created_at'], 'ct_support_replies_req_created_idx');
    t.index(['organisation_id'], 'ct_support_replies_organisation_id_idx');
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_support_replies');
  await knex.schema.dropTableIfExists('ct_support_requests');
  await knex.schema.dropTableIfExists('ct_user_preferences');
  await knex.schema.dropTableIfExists('ct_settings');
};
