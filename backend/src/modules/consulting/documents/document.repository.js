'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');

const T = 'ct_documents';
const V = 'ct_document_versions';

// '!' as the LIKE escape character: portable across MySQL/MariaDB and SQLite, unlike backslash
// (which MySQL/MariaDB also interprets as a string escape unless NO_BACKSLASH_ESCAPES is set).
function escapeLike(input) {
  return input.replace(/[!%_]/g, (c) => `!${c}`);
}

/**
 * Documents visible to the caller:
 *  - organisation scope enforced on every query
 *  - active (non-archived) only
 *  - clients never see visibility = 'internal'
 *  - client_manager sees org-wide shared docs (project_id IS NULL) OR docs linked to member projects
 */
function visibleDocuments(scope, db = getDb()) {
  const q = applyOrgScope(db(T), scope, `${T}.organisation_id`).whereNull(`${T}.archived_at`);
  if (scope.clientUserId) {
    q.where(`${T}.visibility`, 'shared');
  }
  if (scope.restrictToProjectMembership) {
    const allowedProjects = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
    q.where((w) => w.whereNull(`${T}.project_id`).orWhereIn(`${T}.project_id`, allowedProjects));
  }
  return q;
}

function withMetadata(q) {
  return q
    .leftJoin(`${V} as cv`, 'cv.id', `${T}.current_version_id`)
    .leftJoin('ct_folders as f', 'f.id', `${T}.folder_id`)
    .leftJoin('ct_projects as p', 'p.id', `${T}.project_id`)
    .leftJoin('ct_deliverables as dl', 'dl.id', `${T}.deliverable_id`)
    .leftJoin('ct_organisations as o', 'o.id', `${T}.organisation_id`)
    .leftJoin('ct_users as cu', 'cu.id', `${T}.created_by`)
    .leftJoin('ct_users as vu', 'vu.id', 'cv.uploaded_by')
    // Explicit allowlist: NEVER select cv.storage_key or cv.storage_driver here.
    .select(
      `${T}.id`,
      `${T}.organisation_id`,
      'o.name as organisation_name',
      `${T}.folder_id`,
      'f.name as folder_name',
      `${T}.project_id`,
      'p.title as project_title',
      `${T}.deliverable_id`,
      'dl.title as deliverable_title',
      `${T}.title`,
      `${T}.description`,
      `${T}.category`,
      `${T}.visibility`,
      `${T}.current_version_id`,
      `${T}.current_version_number`,
      `${T}.created_by`,
      'cu.full_name as created_by_name',
      `${T}.updated_by`,
      `${T}.created_at`,
      `${T}.updated_at`,
      'cv.original_filename',
      'cv.extension',
      'cv.mime_type',
      'cv.size_bytes',
      'cv.sha256_checksum',
      'cv.change_note as current_change_note',
      'cv.uploaded_by as last_uploaded_by',
      'vu.full_name as last_uploaded_by_name',
      'cv.created_at as last_uploaded_at',
    );
}

async function list(scope, {
  organisationId, folderId, projectId, deliverableId, category, visibility, search, page, pageSize,
}) {
  const q = withMetadata(visibleDocuments(scope));
  if (organisationId) q.where(`${T}.organisation_id`, organisationId);
  if (folderId === 'root') q.whereNull(`${T}.folder_id`);
  else if (folderId) q.where(`${T}.folder_id`, folderId);
  if (projectId) q.where(`${T}.project_id`, projectId);
  if (deliverableId) q.where(`${T}.deliverable_id`, deliverableId);
  if (category) q.where(`${T}.category`, category);
  if (visibility && !scope.clientUserId) q.where(`${T}.visibility`, visibility);
  if (search) {
    const pattern = `%${escapeLike(search.toLowerCase())}%`;
    q.where((w) => w
      .whereRaw(`LOWER(${T}.title) LIKE ? ESCAPE '!'`, [pattern])
      .orWhereRaw(`LOWER(cv.original_filename) LIKE ? ESCAPE '!'`, [pattern]));
  }
  return paginate(q, { page, pageSize }, [{ column: `${T}.updated_at`, order: 'desc' }]);
}

function findVisible(scope, documentId, db = getDb()) {
  return withMetadata(visibleDocuments(scope, db)).where(`${T}.id`, documentId).first();
}

function listVersions(documentId, organisationId, db = getDb()) {
  return db(`${V} as v`)
    .leftJoin('ct_users as u', 'u.id', 'v.uploaded_by')
    .where('v.document_id', documentId)
    .andWhere('v.organisation_id', organisationId)
    .orderBy('v.version_number', 'desc')
    // Explicit allowlist: NEVER expose storage_key or storage_driver.
    .select(
      'v.id',
      'v.document_id',
      'v.version_number',
      'v.original_filename',
      'v.extension',
      'v.mime_type',
      'v.size_bytes',
      'v.sha256_checksum',
      'v.change_note',
      'v.uploaded_by',
      'u.full_name as uploaded_by_name',
      'v.created_at',
    );
}

/**
 * Internal helper used strictly for streaming downloads.
 * Always filters by both document_id AND organisation_id.
 */
function findVersionForDownload(db, documentId, organisationId, versionId) {
  return db(V)
    .where({ id: versionId, document_id: documentId, organisation_id: organisationId })
    .first(
      'id', 'organisation_id', 'document_id', 'version_number', 'original_filename',
      'extension', 'mime_type', 'size_bytes', 'sha256_checksum', 'storage_driver', 'storage_key',
    );
}

const insertDocument = (trx, row) => trx(T).insert(row);
const updateDocument = (trx, id, patch) => trx(T).where({ id }).update(patch);
const insertVersion = (trx, row) => trx(V).insert(row);

/**
 * Cross-module helper for Developer 1 (e.g. validating ct_organisations.logo_document_id
 * or ct_deliverable_feedback.document_version_id belong to the expected organisation).
 */
async function existsInOrg(db, organisationId, documentId) {
  if (!organisationId || !documentId) return false;
  const row = await db(T).where({ id: documentId, organisation_id: organisationId }).whereNull('archived_at').first('id');
  return Boolean(row);
}

async function versionExistsInOrg(db, organisationId, versionId) {
  if (!organisationId || !versionId) return false;
  const row = await db(V).where({ id: versionId, organisation_id: organisationId }).first('id');
  return Boolean(row);
}

module.exports = {
  visibleDocuments,
  list,
  findVisible,
  listVersions,
  findVersionForDownload,
  insertDocument,
  updateDocument,
  insertVersion,
  existsInOrg,
  versionExistsInOrg,
};
