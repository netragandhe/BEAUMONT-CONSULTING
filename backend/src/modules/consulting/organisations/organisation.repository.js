'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');

const TABLE = 'ct_organisations';

function scoped(scope, db = getDb()) {
  return applyOrgScope(db(TABLE), scope, `${TABLE}.id`);
}

async function list(scope, { page, pageSize, status, search }) {
  const query = scoped(scope).select(`${TABLE}.*`);
  if (status) query.where(`${TABLE}.status`, status);
  if (search) {
    // '!' as the LIKE escape character: portable, unlike backslash (which MySQL also treats as a string escape).
    const like = `%${search.toLowerCase().replace(/[!%_]/g, (c) => `!${c}`)}%`;
    query.where((q) =>
      q.whereRaw(`LOWER(${TABLE}.name) LIKE ? ESCAPE '!'`, [like])
        .orWhereRaw(`LOWER(${TABLE}.account_reference) LIKE ? ESCAPE '!'`, [like]));
  }
  return paginate(query, { page, pageSize }, [{ column: `${TABLE}.name`, order: 'asc' }]);
}

/** Returns undefined when the organisation does not exist OR is outside the caller's scope. */
function findInScope(scope, id, db) {
  return scoped(scope, db).where(`${TABLE}.id`, id).first();
}

function accountReferenceTaken(reference, exceptId, db = getDb()) {
  const q = db(TABLE).whereRaw('LOWER(account_reference) = ?', [reference.toLowerCase()]);
  if (exceptId) q.whereNot('id', exceptId);
  return q.first('id');
}

const insert = (trx, row) => trx(TABLE).insert(row);
const update = (trx, id, patch) => trx(TABLE).where({ id }).update(patch);

module.exports = { list, findInScope, accountReferenceTaken, insert, update };
