'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');

const THREADS = 'ct_message_threads';
const MESSAGES = 'ct_messages';
const READS = 'ct_message_reads';

/**
 * Threads visible to the caller:
 *  - organisation scope enforced on every query (consultants: assigned orgs only; clients: own org)
 *  - client_manager: restricted strictly to threads linked to projects they are a member of
 *  - clients: never see threads linked to internal or archived documents
 */
function visibleThreads(scope, db = getDb()) {
  const q = applyOrgScope(db(THREADS), scope, `${THREADS}.organisation_id`);
  if (scope.restrictToProjectMembership) {
    const allowedProjects = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
    q.whereIn(`${THREADS}.project_id`, allowedProjects);
  }
  if (scope.clientUserId) {
    q.where((w) => w
      .whereNull(`${THREADS}.document_id`)
      .orWhereExists(function sharedDoc() {
        this.select(db.raw('1'))
          .from('ct_documents as d')
          .whereRaw(`d.id = ${THREADS}.document_id`)
          .andWhereRaw(`d.organisation_id = ${THREADS}.organisation_id`)
          .andWhere('d.visibility', 'shared')
          .whereNull('d.archived_at');
      }));
  }
  return q;
}

function threadColumns(db, principalId) {
  return [
    `${THREADS}.id`,
    `${THREADS}.organisation_id`,
    'o.name as organisation_name',
    `${THREADS}.project_id`,
    'p.title as project_title',
    `${THREADS}.document_id`,
    'd.title as document_title',
    `${THREADS}.subject`,
    `${THREADS}.created_by`,
    'cu.full_name as created_by_name',
    `${THREADS}.created_at`,
    `${THREADS}.updated_at`,
    'mr.last_read_at',
    db.raw(`(SELECT COUNT(*) FROM ${MESSAGES} as mc WHERE mc.thread_id = ${THREADS}.id) as message_count`),
    db.raw(`(SELECT MAX(ml.created_at) FROM ${MESSAGES} as ml WHERE ml.thread_id = ${THREADS}.id) as last_message_at`),
    db.raw(
      `(SELECT COUNT(*) FROM ${MESSAGES} as mu WHERE mu.thread_id = ${THREADS}.id AND mu.sender_id <> ? AND (mr.last_read_at IS NULL OR mu.created_at > mr.last_read_at)) as unread_count`,
      [principalId],
    ),
  ];
}

function withThreadJoins(q, principalId) {
  return q
    .join('ct_organisations as o', 'o.id', `${THREADS}.organisation_id`)
    .leftJoin('ct_projects as p', 'p.id', `${THREADS}.project_id`)
    .leftJoin('ct_documents as d', 'd.id', `${THREADS}.document_id`)
    .leftJoin('ct_users as cu', 'cu.id', `${THREADS}.created_by`)
    .leftJoin(`${READS} as mr`, function joinRead() {
      this.on('mr.thread_id', '=', `${THREADS}.id`).andOnVal('mr.user_id', '=', principalId);
    });
}

async function listThreads(scope, principalId, { organisationId, projectId, documentId, page, pageSize }) {
  const db = getDb();
  const q = withThreadJoins(visibleThreads(scope, db), principalId)
    .select(threadColumns(db, principalId));
  if (organisationId) q.where(`${THREADS}.organisation_id`, organisationId);
  if (projectId) q.where(`${THREADS}.project_id`, projectId);
  if (documentId) q.where(`${THREADS}.document_id`, documentId);
  return paginate(q, { page, pageSize }, [
    { column: `${THREADS}.updated_at`, order: 'desc' },
    { column: `${THREADS}.id`, order: 'desc' },
  ]);
}

function findVisibleThread(scope, principalId, threadId, db = getDb()) {
  return withThreadJoins(visibleThreads(scope, db), principalId)
    .where(`${THREADS}.id`, threadId)
    .first(threadColumns(db, principalId));
}

function listMessages(threadId, organisationId, { page, pageSize }, db = getDb()) {
  const q = db(`${MESSAGES} as m`)
    .join('ct_users as u', 'u.id', 'm.sender_id')
    .where('m.thread_id', threadId)
    .andWhere('m.organisation_id', organisationId)
    .select(
      'm.id',
      'm.thread_id',
      'm.organisation_id',
      'm.sender_id',
      'u.full_name as sender_name',
      'u.user_type as sender_type',
      'm.body',
      'm.created_at',
    );
  return paginate(q, { page, pageSize }, [
    { column: 'm.created_at', order: 'asc' },
    { column: 'm.id', order: 'asc' },
  ]);
}

function findMessage(messageId, organisationId, db = getDb()) {
  return db(`${MESSAGES} as m`)
    .join('ct_users as u', 'u.id', 'm.sender_id')
    .where('m.id', messageId)
    .andWhere('m.organisation_id', organisationId)
    .first(
      'm.id',
      'm.thread_id',
      'm.organisation_id',
      'm.sender_id',
      'u.full_name as sender_name',
      'u.user_type as sender_type',
      'm.body',
      'm.created_at',
    );
}

const insertThread = (trx, row) => trx(THREADS).insert(row);
const updateThread = (trx, id, patch) => trx(THREADS).where({ id }).update(patch);
const insertMessage = (trx, row) => trx(MESSAGES).insert(row);

async function upsertRead(trx, userId, threadId, lastReadAt) {
  const existing = await trx(READS).where({ user_id: userId, thread_id: threadId }).first('last_read_at');
  if (existing) {
    await trx(READS).where({ user_id: userId, thread_id: threadId }).update({ last_read_at: lastReadAt });
  } else {
    await trx(READS).insert({ user_id: userId, thread_id: threadId, last_read_at: lastReadAt });
  }
}

module.exports = {
  THREADS,
  MESSAGES,
  READS,
  visibleThreads,
  listThreads,
  findVisibleThread,
  listMessages,
  findMessage,
  insertThread,
  updateThread,
  insertMessage,
  upsertRead,
};
