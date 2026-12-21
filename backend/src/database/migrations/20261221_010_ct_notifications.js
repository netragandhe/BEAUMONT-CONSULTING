'use strict';

/**
 * Consulting & Training module - in-app notifications (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_notifications.
 * Portable between MySQL/MariaDB (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 * dedupe_date is NULL for event notifications (multiple NULLs allowed in UNIQUE index) and set to
 * UTC YYYY-MM-DD for daily deadline reminders so the unique index enforces idempotency.
 */

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_notifications', (t) => {
    t.string('id', 36).primary();
    t.string('user_id', 36).notNullable().references('id').inTable('ct_users');
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('type', 60).notNullable();
    t.string('source_id', 36).notNullable();
    t.string('title', 200).notNullable();
    t.string('link_path', 500).notNullable();
    t.date('dedupe_date').nullable();
    t.datetime('read_at', { precision: 3 }).nullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.index(['user_id', 'read_at'], 'ct_notifications_user_id_read_at_idx');
    t.index(['organisation_id'], 'ct_notifications_organisation_id_idx');
    t.unique(['user_id', 'type', 'source_id', 'dedupe_date'], { indexName: 'ct_notifications_user_type_src_date_uq' });
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_notifications');
};
