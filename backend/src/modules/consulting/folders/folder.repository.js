'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');

const T = 'ct_folders';

// '!' as the LIKE escape character: portable across MySQL/MariaDB and SQLite, unlike backslash
// (which MySQL/MariaDB also interprets as a string escape unless NO_BACKSLASH_ESCAPES is set).
function escapeLike(input) {
  return input.replace(/[!%_]/g, (c) => `!${c}`);
}

/**
 * Folders visible to the caller:
 *  - strictly within req.scope organisation IDs
 *  - active (not archived)
 *  - for client_manager: folders without project_id OR linked to a member project
 */
function visibleFolders(scope, db = getDb()) {
  const q = applyOrgScope(db(T), scope, `${T}.organisation_id`).whereNull(`${T}.archived_at`);
  if (scope.restrictToProjectMembership) {
    const allowedProjects = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
    q.where((w) => w.whereNull(`${T}.project_id`).orWhereIn(`${T}.project_id`, allowedProjects));
  }
  return q;
}

async function list(scope, { organisationId, parentId, projectId, search, page, pageSize }) {
  const q = visibleFolders(scope)
    .leftJoin('ct_users as u', 'u.id', `${T}.created_by`)
    .leftJoin('ct_projects as p', 'p.id', `${T}.project_id`)
    .select(`${T}.*`, 'u.full_name as created_by_name', 'p.title as project_title');

  if (organisationId) q.where(`${T}.organisation_id`, organisationId);
  if (parentId === 'root') q.whereNull(`${T}.parent_id`);
  else if (parentId) q.where(`${T}.parent_id`, parentId);
  if (projectId) q.where(`${T}.project_id`, projectId);
  if (search) q.whereRaw(`LOWER(${T}.name) LIKE ? ESCAPE '!'`, [`%${escapeLike(search.toLowerCase())}%`]);

  return paginate(q, { page, pageSize }, [{ column: `${T}.name`, order: 'asc' }]);
}

function listAllForOrg(scope, organisationId, db = getDb()) {
  return visibleFolders(scope, db)
    .where(`${T}.organisation_id`, organisationId)
    .leftJoin('ct_users as u', 'u.id', `${T}.created_by`)
    .leftJoin('ct_projects as p', 'p.id', `${T}.project_id`)
    .orderBy(`${T}.name`, 'asc')
    .select(`${T}.*`, 'u.full_name as created_by_name', 'p.title as project_title');
}

function findVisible(scope, id, db = getDb()) {
  return visibleFolders(scope, db)
    .leftJoin('ct_users as u', 'u.id', `${T}.created_by`)
    .leftJoin('ct_projects as p', 'p.id', `${T}.project_id`)
    .where(`${T}.id`, id)
    .first(`${T}.*`, 'u.full_name as created_by_name', 'p.title as project_title');
}

function findInOrgById(db, organisationId, id) {
  return db(T).where({ id, organisation_id: organisationId }).whereNull('archived_at').first();
}

function findSiblingByName(db, organisationId, parentId, name, excludeId = null) {
  const q = db(T)
    .where({ organisation_id: organisationId })
    .whereNull('archived_at')
    .whereRaw('LOWER(name) = ?', [name.toLowerCase()]);
  if (parentId) q.where({ parent_id: parentId });
  else q.whereNull('parent_id');
  if (excludeId) q.whereNot({ id: excludeId });
  return q.first();
}

async function countChildren(db, folderId) {
  const row = await db(T).where({ parent_id: folderId }).whereNull('archived_at').count({ n: '*' }).first();
  return Number(row?.n ?? 0);
}

async function countDocuments(db, folderId, { sharedOnly = false } = {}) {
  const q = db('ct_documents').where({ folder_id: folderId }).whereNull('archived_at');
  if (sharedOnly) q.where({ visibility: 'shared' });
  const row = await q.count({ n: '*' }).first();
  return Number(row?.n ?? 0);
}

const insert = (trx, row) => trx(T).insert(row);
const update = (trx, id, patch) => trx(T).where({ id }).update(patch);

module.exports = {
  visibleFolders,
  list,
  listAllForOrg,
  findVisible,
  findInOrgById,
  findSiblingByName,
  countChildren,
  countDocuments,
  insert,
  update,
};
