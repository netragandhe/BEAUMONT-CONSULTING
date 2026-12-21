'use strict';

const bcrypt = require('bcryptjs');
const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const { signAccessToken, loadPrincipal } = require('../../../core/middleware/authenticate');
const { permissionsFor } = require('../../../core/middleware/authorize');
const { audit } = require('../../../core/middleware/auditLogger');
const { nowSql, sha256 } = require('../../../core/utils');

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing-only', BCRYPT_ROUNDS);

const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_ROUNDS);

async function login(req, email, password) {
  const db = getDb();
  const user = await db('ct_users').whereRaw('LOWER(email) = ?', [email.toLowerCase()]).first();
  const passwordOk = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
  const invalid = AppError.unauthenticated('Invalid email or password');

  if (!user) {
    await audit(req, { action: 'auth.login_failed', metadata: { reason: 'unknown_email' } });
    throw invalid;
  }

  if (user.locked_until && user.locked_until > nowSql()) {
    await audit(req, { action: 'auth.login_blocked', entityType: 'user', entityId: user.id, metadata: { reason: 'locked' } });
    throw AppError.unauthenticated('Account temporarily locked. Try again later.');
  }

  if (!passwordOk || !user.password_hash) {
    const failed = user.failed_login_count + 1;
    const patch = { failed_login_count: failed, updated_at: nowSql() };
    if (failed >= MAX_FAILED_LOGINS) {
      patch.locked_until = nowSql(new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000));
      patch.failed_login_count = 0;
    }
    await db('ct_users').where({ id: user.id }).update(patch);
    await audit(req, { action: 'auth.login_failed', entityType: 'user', entityId: user.id, metadata: { reason: 'bad_password' } });
    throw invalid;
  }

  // Correct password but not allowed in (deactivated, invited, no organisation, archived organisation).
  const principal = await loadPrincipal(user.id);
  if (!principal) {
    await audit(req, { action: 'auth.login_blocked', entityType: 'user', entityId: user.id, metadata: { reason: 'inactive' } });
    throw invalid;
  }

  await db('ct_users').where({ id: user.id }).update({
    failed_login_count: 0,
    locked_until: null,
    last_login_at: nowSql(),
    updated_at: nowSql(),
  });
  req.principal = principal;
  await audit(req, { action: 'auth.login', organisationId: principal.organisationId, entityType: 'user', entityId: user.id });

  return { token: signAccessToken(user), user: await describe(principal) };
}

/** Session summary for the frontend: who am I, what may I do, which organisation am I in. */
async function describe(principal) {
  let organisation = null;
  if (principal.organisationId) {
    const org = await getDb()('ct_organisations').where({ id: principal.organisationId }).first('id', 'name', 'status');
    organisation = org ? { id: org.id, name: org.name, status: org.status } : null;
  }
  return {
    id: principal.id,
    email: principal.email,
    fullName: principal.fullName,
    userType: principal.userType,
    staffRole: principal.staffRole,
    clientRole: principal.clientRole,
    organisation,
    permissions: permissionsFor(principal),
  };
}

async function acceptInvite(req, rawToken, password) {
  const db = getDb();
  const result = await db.transaction(async (trx) => {
    const token = await trx('ct_user_tokens').where({ token_hash: sha256(rawToken), purpose: 'invite' }).first();
    if (!token || token.used_at || token.expires_at < nowSql()) {
      throw AppError.badRequest('This invitation link is invalid or has expired');
    }
    const user = await trx('ct_users').where({ id: token.user_id }).first();
    if (!user || user.status !== 'invited') throw AppError.badRequest('This invitation link is invalid or has expired');

    await trx('ct_users').where({ id: user.id }).update({
      password_hash: await hashPassword(password),
      status: 'active',
      token_version: user.token_version + 1,
      updated_at: nowSql(),
    });
    await trx('ct_user_tokens').where({ id: token.id }).update({ used_at: nowSql() });
    return user;
  });
  await audit(req, { action: 'auth.invite_accepted', entityType: 'user', entityId: result.id });
  return { accepted: true };
}

/** Revokes every token issued to this user (all devices). */
async function logoutEverywhere(req) {
  await getDb()('ct_users').where({ id: req.principal.id }).increment('token_version', 1);
  await audit(req, { action: 'auth.logout', organisationId: req.principal.organisationId, entityType: 'user', entityId: req.principal.id });
}

module.exports = { login, describe, acceptInvite, logoutEverywhere, hashPassword };
