'use strict';

const { getDb } = require('../../../config/database');
const { paginate } = require('../../../core/utils');

const T = 'ct_notifications';

const COLUMNS = [
  `${T}.id`,
  `${T}.user_id`,
  `${T}.organisation_id`,
  `${T}.type`,
  `${T}.source_id`,
  `${T}.title`,
  `${T}.link_path`,
  `${T}.read_at`,
  `${T}.created_at`,
];

async function insertRow(db, row, { ignoreConflicts = false } = {}) {
  const q = db(T).insert(row);
  if (ignoreConflicts) q.onConflict().ignore();
  return q;
}

async function existingDedupeUserIds(db, { organisationId, type, sourceId, dedupeDate, userIds }) {
  if (!dedupeDate || !userIds.length) return new Set();
  const rows = await db(T)
    .where({ organisation_id: organisationId, type, source_id: sourceId, dedupe_date: dedupeDate })
    .whereIn('user_id', userIds)
    .select('user_id');
  return new Set(rows.map((r) => r.user_id));
}

async function listForUser(userId, { unreadOnly, page, pageSize }) {
  const q = getDb()(T).where(`${T}.user_id`, userId).select(COLUMNS);
  if (unreadOnly === true) q.whereNull(`${T}.read_at`);
  return paginate(q, { page, pageSize }, [
    { column: `${T}.created_at`, order: 'desc' },
    { column: `${T}.id`, order: 'desc' },
  ]);
}

async function unreadCount(userId) {
  const row = await getDb()(T)
    .where({ user_id: userId })
    .whereNull('read_at')
    .count({ n: '*' })
    .first();
  return Number(row?.n ?? 0);
}

function findForUser(userId, id, db = getDb()) {
  return db(T).where({ id, user_id: userId }).first(COLUMNS);
}

function markOneRead(userId, id, readAt, db = getDb()) {
  return db(T).where({ id, user_id: userId }).whereNull('read_at').update({ read_at: readAt });
}

function markAllRead(userId, readAt, db = getDb()) {
  return db(T).where({ user_id: userId }).whereNull('read_at').update({ read_at: readAt });
}

module.exports = {
  T,
  insertRow,
  existingDedupeUserIds,
  listForUser,
  unreadCount,
  findForUser,
  markOneRead,
  markAllRead,
};
