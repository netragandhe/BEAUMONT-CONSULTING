'use strict';

/**
 * Consulting & Training module - append-only document version reviews (Developer 1).
 *
 * ADDITIVE ONLY: creates ct_document_reviews. Does not alter or drop any existing table.
 * Portable between MySQL (target) and SQLite (test suite): used by npm test only.
 * On MySQL/MariaDB, schema & migrations are managed by Prisma (prisma/schema.prisma).
 *
 * Security notes:
 *  - Every row carries organisation_id and is bound to one specific document_version_id.
 *  - Append-only: reviews and approvals are never updated or deleted, and never modify version rows.
 *  - Uses string(36) / VARCHAR(36) to match existing ct_* PKs/FKs (avoids MySQL errno 150 FK mismatch).
 */

const C = require('../../core/constants/consulting');

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_document_reviews', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('document_id', 36).notNullable().references('id').inTable('ct_documents');
    t.string('document_version_id', 36).notNullable().references('id').inTable('ct_document_versions');
    t.string('user_id', 36).notNullable().references('id').inTable('ct_users');
    t.enu('action', C.DOCUMENT_REVIEW_ACTIONS).notNullable();
    t.text('comment').nullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.index(['organisation_id']);
    t.index(['document_id', 'created_at']);
    t.index(['document_version_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_document_reviews');
};
