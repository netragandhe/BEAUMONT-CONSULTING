'use strict';

const { newId, nowSql, randomToken, sha256 } = require('../../../core/utils');
const env = require('../../../config/environment');

const INVITE_TTL_DAYS = 7;
const RESET_TTL_MINUTES = 60;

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
 * Create a single-use password-reset token (1-hour expiry). Only the SHA-256 hash is stored.
 * Any earlier unused reset token for the same user is invalidated.
 */
async function createPasswordResetToken(trx, userId) {
  const raw = randomToken();
  const expires = new Date(Date.now() + RESET_TTL_MINUTES * 60 * 1000);
  await trx('ct_user_tokens').where({ user_id: userId, purpose: 'password_reset' }).whereNull('used_at').update({ used_at: nowSql() });
  await trx('ct_user_tokens').insert({
    id: newId(),
    user_id: userId,
    purpose: 'password_reset',
    token_hash: sha256(raw),
    expires_at: nowSql(expires),
    created_at: nowSql(),
  });
  return { raw, expiresAt: expires.toISOString() };
}

/**
 * What the API returns about an invite.
 * Outside production, devInviteToken is included for end-to-end testing; in production it is never returned.
 */
function inviteResponse(invite, { delivery = 'email_console' } = {}) {
  const body = { expiresAt: invite.expiresAt, delivery };
  if (!env.isProduction) body.devInviteToken = invite.raw;
  return body;
}

module.exports = { createInviteToken, createPasswordResetToken, inviteResponse, INVITE_TTL_DAYS, RESET_TTL_MINUTES };
