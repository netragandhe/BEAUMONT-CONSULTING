'use strict';

const { getDb } = require('../../config/database');
const { newId, nowSql } = require('../utils');

const FORBIDDEN_METADATA_KEYS = /password|token|secret|hash/i;

function sanitise(metadata) {
  if (!metadata) return null;
  const clean = Object.fromEntries(Object.entries(metadata).filter(([k]) => !FORBIDDEN_METADATA_KEYS.test(k)));
  return JSON.stringify(clean);
}

/**
 * Append an audit record. Pass `trx` to write inside the same transaction as the change,
 * so the change and its audit record succeed or fail together.
 */
async function audit(req, { action, organisationId = null, entityType = null, entityId = null, metadata = null }, trx) {
  const db = trx || getDb();
  await db('ct_audit_log').insert({
    id: newId(),
    actor_user_id: req?.principal?.id ?? null,
    organisation_id: organisationId,
    action,
    entity_type: entityType,
    entity_id: entityId,
    metadata: sanitise(metadata),
    ip_address: req?.ip ?? null,
    created_at: nowSql(),
  });
}

module.exports = { audit };
