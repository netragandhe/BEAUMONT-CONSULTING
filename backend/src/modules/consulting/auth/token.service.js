'use strict';

const { newId, nowSql, randomToken, sha256 } = require('../../../core/utils');
const env = require('../../../config/environment');

const INVITE_TTL_DAYS = 7;

/**
 * Create a single-use invite token. Only the SHA-256 hash is stored; the raw token is returned once.
 * Any earlier unused invite for the same user is invalidated.
 */
async function createInviteToken(trx, userId) {
  const raw = randomToken();
  const expires = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
  await trx('ct_user_tokens').where({ user_id: userId, purpose: 'invite' }).whereNull('used_at').update({ used_at: nowSql() });
  await trx('ct_user_tokens').insert({
    id: newId(),
    user_id: userId,
    purpose: 'invite',
    token_hash: sha256(raw),
    expires_at: nowSql(expires),
    created_at: nowSql(),
  });
  return { raw, expiresAt: expires.toISOString() };
}

/**
 * What the API returns about an invite.
 * EMAIL DELIVERY IS NOT IMPLEMENTED YET. Outside production the raw token is returned so the flow can be
 * tested end to end; in production it is never returned and must be sent by the (future) email service.
 */
function inviteResponse(invite) {
  const body = { expiresAt: invite.expiresAt, delivery: 'not_sent_email_service_pending' };
  if (!env.isProduction) body.devInviteToken = invite.raw;
  return body;
}

module.exports = { createInviteToken, inviteResponse, INVITE_TTL_DAYS };
