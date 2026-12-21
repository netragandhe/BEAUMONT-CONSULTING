'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');

const T = 'ct_projects';

/**
 * Projects visible to the caller: organisation scope, plus project membership for client managers.
 * Every project read in the module goes through here.
 */
function visibleProjects(scope, db = getDb()) {
  const q = applyOrgScope(db(T), scope, `${T}.organisation_id`);
  if (scope.restrictToProjectMembership) {
    q.whereExists(function memberOf() {
      this.select(db.raw('1'))
        .from('ct_project_members as pm')
        .whereRaw(`pm.project_id = ${T}.id`)
        .andWhere('pm.user_id', scope.clientUserId);
    });
  }
  return q;
}

async function list(scope, { page, pageSize, organisationId, status }) {
  const q = visibleProjects(scope)
    .join('ct_organisations as o', 'o.id', `${T}.organisation_id`)
    .leftJoin('ct_users as c', 'c.id', `${T}.consultant_id`)
    .select(`${T}.*`, 'o.name as organisation_name', 'c.full_name as consultant_name');
  if (organisationId) q.where(`${T}.organisation_id`, organisationId);
  if (status) q.where(`${T}.status`, status);
  return paginate(q, { page, pageSize }, [{ column: `${T}.updated_at`, order: 'desc' }]);
}

function findVisible(scope, id, db) {
  return visibleProjects(scope, db)
    .join('ct_organisations as o', 'o.id', `${T}.organisation_id`)
    .leftJoin('ct_users as c', 'c.id', `${T}.consultant_id`)
    .where(`${T}.id`, id)
    .first(`${T}.*`, 'o.name as organisation_name', 'c.full_name as consultant_name');
}

const insert = (trx, row) => trx(T).insert(row);
const update = (trx, id, patch) => trx(T).where({ id }).update(patch);

function milestones(projectId, db = getDb()) {
  return db('ct_milestones').where({ project_id: projectId }).orderBy([{ column: 'sort_order' }, { column: 'due_date' }]);
}

function members(projectId, db = getDb()) {
  return db('ct_project_members as pm')
    .join('ct_users as u', 'u.id', 'pm.user_id')
    .where('pm.project_id', projectId)
    .select('u.id', 'u.full_name', 'u.email');
}

async function deliverableCounts(projectId, db = getDb()) {
  const rows = await db('ct_deliverables').where({ project_id: projectId }).groupBy('status').select('status').count({ n: '*' });
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

module.exports = { visibleProjects, list, findVisible, insert, update, milestones, members, deliverableCounts };
