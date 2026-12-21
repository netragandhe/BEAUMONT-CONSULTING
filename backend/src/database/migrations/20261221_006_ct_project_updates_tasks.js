'use strict';

/**
 * Consulting & Training module - project updates (append-only) and internal project tasks (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_project_updates and ct_project_tasks.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 */

const C = require('../../core/constants/consulting');

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_project_updates', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('project_id', 36).notNullable().references('id').inTable('ct_projects');
    t.string('author_id', 36).notNullable().references('id').inTable('ct_users');
    t.text('body').notNullable();
    t.integer('progress_percent').nullable();
    t.boolean('visible_to_client').notNullable().defaultTo(false);
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.index(['organisation_id']);
    t.index(['project_id', 'created_at']);
    t.index(['project_id', 'visible_to_client', 'created_at']);
  });

  await knex.schema.createTable('ct_project_tasks', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('project_id', 36).notNullable().references('id').inTable('ct_projects');
    t.string('title', 200).notNullable();
    t.string('assignee_id', 36).nullable().references('id').inTable('ct_users');
    t.date('due_date').nullable();
    t.enu('status', C.PROJECT_TASK_STATUSES).notNullable().defaultTo('open');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'status']);
    t.index(['project_id', 'status']);
    t.index(['assignee_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_project_tasks');
  await knex.schema.dropTableIfExists('ct_project_updates');
};
