'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');

const REQUESTS = 'ct_support_requests';
const REPLIES = 'ct_support_replies';

function visibleRequests(scope, db = getDb()) {
  return applyOrgScope(db(REQUESTS), scope, `${REQUESTS}.organisation_id`);
}

function withJoins(q) {
  return q
    .join('ct_organisations as o', 'o.id', `${REQUESTS}.organisation_id`)
    .join('ct_users as cu', 'cu.id', `${REQUESTS}.created_by`)
    .leftJoin('ct_users as au', 'au.id', `${REQUESTS}.assigned_to`)
    .select(
      `${REQUESTS}.*`,
      'o.name as organisation_name',
      'cu.full_name as created_by_name',
      'au.full_name as assigned_to_name',
    );
}

function list(scope, { organisationId, status, category, assignedTo, page, pageSize }) {
  const q = withJoins(visibleRequests(scope));
  if (organisationId) q.where(`${REQUESTS}.organisation_id`, organisationId);
  if (status) q.where(`${REQUESTS}.status`, status);
  if (category) q.where(`${REQUESTS}.category`, category);
  if (assignedTo) q.where(`${REQUESTS}.assigned_to`, assignedTo);
  return paginate(q, { page, pageSize }, [
    { column: `${REQUESTS}.updated_at`, order: 'desc' },
    { column: `${REQUESTS}.id`, order: 'desc' },
  ]);
}

function findVisible(scope, id, db = getDb()) {
  return withJoins(visibleRequests(scope, db)).where(`${REQUESTS}.id`, id).first();
}

function listReplies(requestId, organisationId, db = getDb()) {
  return db(`${REPLIES} as r`)
    .join('ct_users as u', 'u.id', 'r.author_id')
    .where('r.request_id', requestId)
    .andWhere('r.organisation_id', organisationId)
    .orderBy([{ column: 'r.created_at', order: 'asc' }, { column: 'r.id', order: 'asc' }])
    .select('r.id', 'r.request_id', 'r.organisation_id', 'r.author_id', 'u.full_name as author_name', 'u.user_type as author_type', 'r.body', 'r.created_at');
}

function findReply(replyId, organisationId, db = getDb()) {
  return db(`${REPLIES} as r`)
    .join('ct_users as u', 'u.id', 'r.author_id')
    .where('r.id', replyId)
    .andWhere('r.organisation_id', organisationId)
    .first('r.id', 'r.request_id', 'r.organisation_id', 'r.author_id', 'u.full_name as author_name', 'u.user_type as author_type', 'r.body', 'r.created_at');
}

const insertRequest = (trx, row) => trx(REQUESTS).insert(row);
const updateRequest = (trx, id, patch) => trx(REQUESTS).where({ id }).update(patch);
const insertReply = (trx, row) => trx(REPLIES).insert(row);

module.exports = {
  REQUESTS,
  REPLIES,
  visibleRequests,
  list,
  findVisible,
  listReplies,
  findReply,
  insertRequest,
  updateRequest,
  insertReply,
};
