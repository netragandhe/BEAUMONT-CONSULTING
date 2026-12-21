'use strict';

/**
 * Consulting & Training module - actions tracker (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_actions and ct_action_documents. Does not alter or drop any existing table.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 */

const C = require('../../core/constants/consulting');

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_actions', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('project_id', 36).nullable().references('id').inTable('ct_projects');
    t.string('title', 200).notNullable();
    t.text('description').nullable();
    t.string('responsible_user_id', 36).nullable().references('id').inTable('ct_users');
    t.date('due_date').nullable();
    t.enu('status', C.ACTION_STATUSES).notNullable().defaultTo('open');
    t.text('completion_notes').nullable();
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('completed_at', { precision: 3 }).nullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'status', 'due_date']);
    t.index(['project_id']);
    t.index(['responsible_user_id']);
  });

  await knex.schema.createTable('ct_action_documents', (t) => {
    t.string('action_id', 36).notNullable().references('id').inTable('ct_actions');
    t.string('document_id', 36).notNullable().references('id').inTable('ct_documents');
    t.primary(['action_id', 'document_id']);
    t.index(['document_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_action_documents');
  await knex.schema.dropTableIfExists('ct_actions');
};
