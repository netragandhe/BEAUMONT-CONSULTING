'use strict';

/**
 * Consulting & Training module - meetings, attendees and ct_actions.meeting_id (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_meetings and ct_meeting_attendees, and adds nullable ct_actions.meeting_id.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 */

const C = require('../../core/constants/consulting');

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_meetings', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('project_id', 36).nullable().references('id').inTable('ct_projects');
    t.string('title', 200).notNullable();
    t.datetime('starts_at', { precision: 3 }).notNullable();
    t.datetime('ends_at', { precision: 3 }).nullable();
    t.string('location_or_link', 500).nullable();
    t.string('agenda_document_id', 36).nullable().references('id').inTable('ct_documents');
    t.text('minutes').nullable();
    t.text('decisions').nullable();
    t.date('follow_up_date').nullable();
    t.enu('status', C.MEETING_STATUSES).notNullable().defaultTo('scheduled');
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'status', 'starts_at']);
    t.index(['project_id']);
    t.index(['agenda_document_id']);
  });

  await knex.schema.createTable('ct_meeting_attendees', (t) => {
    t.string('meeting_id', 36).notNullable().references('id').inTable('ct_meetings');
    t.string('user_id', 36).notNullable().references('id').inTable('ct_users');
    t.boolean('attended').notNullable().defaultTo(false);
    t.primary(['meeting_id', 'user_id']);
    t.index(['user_id']);
  });

  await knex.schema.alterTable('ct_actions', (t) => {
    t.string('meeting_id', 36).nullable().references('id').inTable('ct_meetings');
    t.index(['meeting_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.alterTable('ct_actions', (t) => {
    t.dropColumn('meeting_id');
  });
  await knex.schema.dropTableIfExists('ct_meeting_attendees');
  await knex.schema.dropTableIfExists('ct_meetings');
};
