'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate, todaySql } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');
const documentRepo = require('../documents/document.repository');

const T = 'ct_actions';
const LINKS = 'ct_action_documents';
const OPEN_STATUSES = ['open', 'in_progress'];

// '!' as the LIKE escape character: portable across MySQL/MariaDB and SQLite.
function escapeLike(input) {
  return input.replace(/[!%_]/g, (c) => `!${c}`);
}

/**
 * Actions visible to the caller:
 *  - organisation scope enforced on every query
 *  - client_manager sees ONLY actions on their member projects (excludes org-wide actions where project_id IS NULL)
 */
function visibleActions(scope, db = getDb()) {
  const q = applyOrgScope(db(T), scope, `${T}.organisation_id`);
  if (scope.restrictToProjectMembership) {
    const allowedProjects = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
    q.whereIn(`${T}.project_id`, allowedProjects);
  }
  return q;
}

function withJoins(q) {
  return q
    .join('ct_organisations as o', 'o.id', `${T}.organisation_id`)
    .leftJoin('ct_projects as p', 'p.id', `${T}.project_id`)
    .leftJoin('ct_users as r', 'r.id', `${T}.responsible_user_id`)
    .leftJoin('ct_users as c', 'c.id', `${T}.created_by`)
    .select(
      `${T}.id`,
      `${T}.organisation_id`,
      'o.name as organisation_name',
      `${T}.project_id`,
      'p.title as project_title',
      `${T}.meeting_id`,
      `${T}.title`,
      `${T}.description`,
      `${T}.responsible_user_id`,
      'r.full_name as responsible_user_name',
      `${T}.due_date`,
      `${T}.status`,
      `${T}.completion_notes`,
      `${T}.created_by`,
      'c.full_name as created_by_name',
      `${T}.completed_at`,
      `${T}.created_at`,
      `${T}.updated_at`,
    );
}

async function list(scope, { page, pageSize, organisationId, projectId, status, overdue, search }) {
  const q = withJoins(visibleActions(scope));
  if (organisationId) q.where(`${T}.organisation_id`, organisationId);
  if (projectId) q.where(`${T}.project_id`, projectId);
  if (status) q.where(`${T}.status`, status);
  if (overdue === true) {
    q.where(`${T}.due_date`, '<', todaySql()).whereIn(`${T}.status`, OPEN_STATUSES);
  }
  if (overdue === false) {
    q.where((w) => w.whereNull(`${T}.due_date`).orWhere(`${T}.due_date`, '>=', todaySql()).orWhereNotIn(`${T}.status`, OPEN_STATUSES));
  }
  if (search) {
    const pattern = `%${escapeLike(search.toLowerCase())}%`;
    q.whereRaw(`LOWER(${T}.title) LIKE ? ESCAPE '!'`, [pattern]);
  }
  return paginate(q, { page, pageSize }, [{ column: `${T}.due_date`, order: 'asc' }, { column: `${T}.created_at`, order: 'desc' }]);
}

function findVisible(scope, id, db = getDb()) {
  return withJoins(visibleActions(scope, db)).where(`${T}.id`, id).first();
}

function linkedDocuments(scope, actionId, db = getDb()) {
  return documentRepo.visibleDocuments(scope, db)
    .join(`${LINKS} as ad`, 'ad.document_id', 'ct_documents.id')
    .where('ad.action_id', actionId)
    .orderBy('ct_documents.title', 'asc')
    .select(
      'ct_documents.id',
      'ct_documents.title',
      'ct_documents.visibility',
      'ct_documents.current_version_id',
      'ct_documents.current_version_number',
    );
}

const insert = (trx, row) => trx(T).insert(row);
const update = (trx, id, patch) => trx(T).where({ id }).update(patch);

async function replaceDocuments(trx, actionId, uniqueDocIds) {
  await trx(LINKS).where({ action_id: actionId }).del();
  if (!uniqueDocIds.length) return;
  await trx(LINKS).insert(uniqueDocIds.map((documentId) => ({ action_id: actionId, document_id: documentId })));
}

module.exports = {
  OPEN_STATUSES,
  visibleActions,
  list,
  findVisible,
  linkedDocuments,
  insert,
  update,
  replaceDocuments,
};
