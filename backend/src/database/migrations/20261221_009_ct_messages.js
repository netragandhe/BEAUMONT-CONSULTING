'use strict';

/**
 * Consulting & Training module - threaded messaging (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_message_threads, ct_messages (append-only) and ct_message_reads.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 */

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_message_threads', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('project_id', 36).nullable().references('id').inTable('ct_projects');
    t.string('document_id', 36).nullable().references('id').inTable('ct_documents');
    t.string('subject', 200).notNullable();
    t.string('created_by', 36).notNullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'updated_at']);
    t.index(['project_id']);
    t.index(['document_id']);
  });

  await knex.schema.createTable('ct_messages', (t) => {
    t.string('id', 36).primary();
    t.string('thread_id', 36).notNullable().references('id').inTable('ct_message_threads');
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('sender_id', 36).notNullable().references('id').inTable('ct_users');
    t.text('body').notNullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.index(['thread_id', 'created_at']);
    t.index(['organisation_id']);
  });

  await knex.schema.createTable('ct_message_reads', (t) => {
    t.string('user_id', 36).notNullable().references('id').inTable('ct_users');
    t.string('thread_id', 36).notNullable().references('id').inTable('ct_message_threads');
    t.datetime('last_read_at', { precision: 3 }).notNullable();
    t.primary(['user_id', 'thread_id']);
    t.index(['thread_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_message_reads');
  await knex.schema.dropTableIfExists('ct_messages');
  await knex.schema.dropTableIfExists('ct_message_threads');
};
