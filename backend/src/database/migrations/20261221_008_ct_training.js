'use strict';

/**
 * Consulting & Training module - training catalogue, sessions, materials, bookings,
 * attendance and certificates (Developer 1).
 *
 * ADDITIVE ONLY: creates 6 new ct_* tables.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 */

const C = require('../../core/constants/consulting');

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_courses', (t) => {
    t.string('id', 36).primary();
    t.string('title', 200).notNullable();
    t.text('description').nullable();
    t.text('learning_objectives').nullable();
    t.string('category', 100).nullable();
    t.integer('duration_minutes').nullable();
    t.enu('status', C.COURSE_STATUSES).notNullable().defaultTo('active');
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['status', 'category']);
  });

  await knex.schema.createTable('ct_training_sessions', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('course_id', 36).notNullable().references('id').inTable('ct_courses');
    t.string('trainer_id', 36).nullable().references('id').inTable('ct_users');
    t.datetime('starts_at', { precision: 3 }).notNullable();
    t.datetime('ends_at', { precision: 3 }).nullable();
    t.string('location', 500).nullable();
    t.integer('capacity').nullable();
    t.enu('status', C.TRAINING_SESSION_STATUSES).notNullable().defaultTo('scheduled');
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'status', 'starts_at']);
    t.index(['trainer_id', 'starts_at']);
    t.index(['course_id']);
  });

  await knex.schema.createTable('ct_session_materials', (t) => {
    t.string('session_id', 36).notNullable().references('id').inTable('ct_training_sessions');
    t.string('document_id', 36).notNullable().references('id').inTable('ct_documents');
    t.primary(['session_id', 'document_id']);
    t.index(['document_id']);
  });

  await knex.schema.createTable('ct_training_bookings', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('session_id', 36).notNullable().references('id').inTable('ct_training_sessions');
    t.string('user_id', 36).nullable().references('id').inTable('ct_users');
    t.string('attendee_name', 150).nullable();
    t.string('attendee_email', 254).nullable();
    t.enu('status', C.TRAINING_BOOKING_STATUSES).notNullable().defaultTo('booked');
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'status']);
    t.index(['session_id', 'status']);
    t.index(['user_id']);
  });

  await knex.schema.createTable('ct_attendance', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('booking_id', 36).notNullable().unique().references('id').inTable('ct_training_bookings');
    t.boolean('attended').notNullable().defaultTo(false);
    t.string('recorded_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('recorded_at', { precision: 3 }).notNullable();
    t.index(['organisation_id']);
  });

  await knex.schema.createTable('ct_certificates', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('booking_id', 36).notNullable().unique().references('id').inTable('ct_training_bookings');
    t.string('certificate_number', 40).notNullable().unique();
    t.datetime('issued_at', { precision: 3 }).notNullable();
    t.string('document_id', 36).nullable().references('id').inTable('ct_documents');
    t.index(['organisation_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_certificates');
  await knex.schema.dropTableIfExists('ct_attendance');
  await knex.schema.dropTableIfExists('ct_training_bookings');
  await knex.schema.dropTableIfExists('ct_session_materials');
  await knex.schema.dropTableIfExists('ct_training_sessions');
  await knex.schema.dropTableIfExists('ct_courses');
};
