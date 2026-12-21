'use strict';

/**
 * Consulting & Training module - documents, folders and version history (Developer 3).
 *
 * ADDITIVE ONLY: creates 3 new ct_* tables. Does not alter, drop or read any existing table
 * or Developer 1's 20261221_001_ct_core.js migration.
 * Portable between MySQL 8 (target) and SQLite (test suite).
 *
 * Security notes:
 *  - Every table carries organisation_id and an index on it.
 *  - ct_document_versions is append-only; storage_key is opaque and never returned to clients.
 *  - Soft delete (archived_at) preserves auditability and version history on folders/documents.
 */

exports.up = async function up(knex) {
  await knex.schema.createTable('ct_folders', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('parent_id', 36).nullable().references('id').inTable('ct_folders');
    t.string('project_id', 36).nullable().references('id').inTable('ct_projects');
    t.string('name', 150).notNullable();
    t.text('description').nullable();
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('archived_at', { precision: 3 }).nullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'parent_id']);
    t.index(['organisation_id', 'project_id']);
    t.index(['organisation_id', 'archived_at']);
  });

  await knex.schema.createTable('ct_documents', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('folder_id', 36).nullable().references('id').inTable('ct_folders');
    t.string('project_id', 36).nullable().references('id').inTable('ct_projects');
    t.string('deliverable_id', 36).nullable().references('id').inTable('ct_deliverables');
    t.string('title', 200).notNullable();
    t.text('description').nullable();
    t.string('category', 60).nullable();
    t.enu('visibility', ['internal', 'shared']).notNullable().defaultTo('shared');
    // Points to the active row in ct_document_versions; kept nullable without circular FK for portable inserts.
    t.string('current_version_id', 36).nullable();
    t.integer('current_version_number').notNullable().defaultTo(0);
    t.string('created_by', 36).nullable().references('id').inTable('ct_users');
    t.string('updated_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('archived_at', { precision: 3 }).nullable();
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.datetime('updated_at', { precision: 3 }).notNullable();
    t.index(['organisation_id', 'folder_id']);
    t.index(['organisation_id', 'project_id']);
    t.index(['organisation_id', 'deliverable_id']);
    t.index(['organisation_id', 'visibility', 'archived_at']);
  });

  // Append-only version history. Previous files and metadata rows are never overwritten.
  await knex.schema.createTable('ct_document_versions', (t) => {
    t.string('id', 36).primary();
    t.string('organisation_id', 36).notNullable().references('id').inTable('ct_organisations');
    t.string('document_id', 36).notNullable().references('id').inTable('ct_documents');
    t.integer('version_number').notNullable();
    t.string('original_filename', 255).notNullable();
    t.string('extension', 20).notNullable();
    t.string('mime_type', 150).notNullable();
    t.bigInteger('size_bytes').notNullable();
    t.string('sha256_checksum', 64).notNullable();
    t.string('storage_driver', 30).notNullable().defaultTo('local_private');
    t.string('storage_key', 255).notNullable().unique();
    t.string('change_note', 500).nullable();
    t.string('uploaded_by', 36).nullable().references('id').inTable('ct_users');
    t.datetime('created_at', { precision: 3 }).notNullable();
    t.unique(['document_id', 'version_number']);
    t.index(['organisation_id']);
    t.index(['document_id']);
  });
};

exports.down = async function down(knex) {
  // Development rollback only. Never run against production without explicit approval.
  await knex.schema.dropTableIfExists('ct_document_versions');
  await knex.schema.dropTableIfExists('ct_documents');
  await knex.schema.dropTableIfExists('ct_folders');
};
