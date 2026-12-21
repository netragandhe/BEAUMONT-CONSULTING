'use strict';

const bcrypt = require('bcryptjs');
const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const {
  signAccessToken,
  signMfaPendingToken,
  verifyMfaPendingToken,
  isStaffMfaRequired,
  loadPrincipal,
} = require('../../../core/middleware/authenticate');
const { permissionsFor } = require('../../../core/middleware/authorize');
const { audit } = require('../../../core/middleware/auditLogger');
const mail = require('../../../core/mail');
const mfa = require('../../../core/security/mfa');
const { newId, nowSql, randomToken, sha256 } = require('../../../core/utils');
const { createPasswordResetToken } = require('./token.service');

const BCRYPT_ROUNDS = 12;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const RESET_GENERIC_MESSAGE = 'If an account exists for that email, a password reset link has been sent.';
const MIN_FORGOT_PASSWORD_MS = 100;
// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing-only', BCRYPT_ROUNDS);

function supportsRowLock(trx) {
  const dialect = trx?.client?.config?.client;
  return dialect === 'mysql' || dialect === 'mysql2';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

  if (user.mfa_enabled_at) {
    await audit(req, { action: 'auth.mfa_challenge_issued', organisationId: principal.organisationId, entityType: 'user', entityId: user.id });
    return { mfaRequired: true, mfaToken: signMfaPendingToken(user), expiresIn: 300 };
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
    mfaEnabled: Boolean(principal.mfaEnabled),
    mfaEnrollmentRequired: Boolean(isStaffMfaRequired() && principal.userType === 'staff' && !principal.mfaEnabled),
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

async function forgotPassword(req, email) {
  const startedAt = Date.now();
  const db = getDb();
  const normalized = email.trim().toLowerCase();
  const user = await db('ct_users').whereRaw('LOWER(email) = ?', [normalized]).first('id', 'email', 'status');

  let resetToken = null;
  let recipientEmail = null;

  if (user && user.status === 'active') {
    const principal = await loadPrincipal(user.id);
    if (principal) {
      resetToken = await db.transaction(async (trx) => {
        const created = await createPasswordResetToken(trx, user.id);
        await audit(req, {
          action: 'auth.password_reset_requested',
          organisationId: principal.organisationId,
          entityType: 'user',
          entityId: user.id,
        }, trx);
        return created;
      });
      recipientEmail = user.email;
    } else {
      sha256(randomToken());
      await audit(req, { action: 'auth.password_reset_requested', metadata: { reason: 'inactive' } });
    }
  } else {
    sha256(randomToken());
    await audit(req, { action: 'auth.password_reset_requested', metadata: { reason: 'unknown_or_inactive' } });
  }

  if (resetToken && recipientEmail) {
    await mail.sendPasswordResetEmail({ to: recipientEmail, token: resetToken.raw });
  }

  // Equalize minimum latency so response timing does not distinguish existing vs unknown emails.
  const remaining = MIN_FORGOT_PASSWORD_MS - (Date.now() - startedAt);
  if (remaining > 0) await sleep(remaining);

  return { message: RESET_GENERIC_MESSAGE };
}

async function resetPassword(req, rawToken, password) {
  const db = getDb();
  const tokenHash = sha256(rawToken);
  const now = nowSql();

  const updatedUser = await db.transaction(async (trx) => {
    const q = trx('ct_user_tokens').where({ token_hash: tokenHash, purpose: 'password_reset' });
    if (supportsRowLock(trx)) q.forUpdate();
    const token = await q.first();

    if (!token || token.used_at || token.expires_at < now) {
      throw AppError.badRequest('This password reset link is invalid or has expired');
    }

    const user = await trx('ct_users').where({ id: token.user_id }).first('id', 'status', 'token_version');
    if (!user || user.status !== 'active') {
      throw AppError.badRequest('This password reset link is invalid or has expired');
    }

    // Single use: mark this token used and invalidate any other open reset tokens for this user.
    await trx('ct_user_tokens')
      .where({ user_id: user.id, purpose: 'password_reset' })
      .whereNull('used_at')
      .update({ used_at: now });

    await trx('ct_users').where({ id: user.id }).update({
      password_hash: await hashPassword(password),
      token_version: user.token_version + 1,
      failed_login_count: 0,
      locked_until: null,
      updated_at: now,
    });

    await audit(req, { action: 'auth.password_reset_completed', entityType: 'user', entityId: user.id }, trx);
    return user;
  });

  return { reset: true, userId: updatedUser.id };
}

async function insertRecoveryCodes(trx, userId) {
  const now = nowSql();
  await trx('ct_mfa_recovery_codes').where({ user_id: userId }).whereNull('used_at').update({ used_at: now });
  const codes = mfa.generateRecoveryCodes();
  await trx('ct_mfa_recovery_codes').insert(codes.map((code) => ({
    id: newId(),
    user_id: userId,
    code_hash: mfa.hashRecoveryCode(code),
    used_at: null,
  })));
  return codes;
}

async function consumeMfaCode(trx, user, code) {
  const secret = mfa.decryptSecret(user.mfa_secret_encrypted);
  if (mfa.verifyTotpCode(secret, code)) {
    return { valid: true, usedRecoveryCode: false };
  }
  const normalized = mfa.normalizeRecoveryCode(code);
  if (normalized.length >= 8) {
    const codeHash = mfa.hashRecoveryCode(code);
    const recovery = await trx('ct_mfa_recovery_codes')
      .where({ user_id: user.id, code_hash: codeHash })
      .whereNull('used_at')
      .first('id');
    if (recovery) {
      await trx('ct_mfa_recovery_codes').where({ id: recovery.id }).update({ used_at: nowSql() });
      return { valid: true, usedRecoveryCode: true };
    }
  }
  return { valid: false, usedRecoveryCode: false };
}

async function recordFailedMfaAttempt(trx, req, user, action) {
  const failed = user.failed_login_count + 1;
  const patch = { failed_login_count: failed, updated_at: nowSql() };
  let locked = false;
  if (failed >= MAX_FAILED_LOGINS) {
    patch.locked_until = nowSql(new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000));
    patch.failed_login_count = 0;
    locked = true;
  }
  await trx('ct_users').where({ id: user.id }).update(patch);
  await audit(req, {
    action,
    organisationId: req.principal?.organisationId ?? null,
    entityType: 'user',
    entityId: user.id,
    metadata: { reason: locked ? 'locked' : 'invalid_code' },
  }, trx);
  return locked;
}

async function setupMfa(req) {
  const db = getDb();
  const secret = mfa.generateTotpSecret();
  const encrypted = mfa.encryptSecret(secret);
  const now = nowSql();

  await db.transaction(async (trx) => {
    const q = trx('ct_users').where({ id: req.principal.id });
    if (supportsRowLock(trx)) q.forUpdate();
    const user = await q.first('id', 'email', 'mfa_enabled_at');
    if (!user) throw AppError.unauthenticated();
    if (user.mfa_enabled_at) throw AppError.conflict('MFA is already enabled for this account');

    await trx('ct_users').where({ id: user.id }).update({ mfa_secret_encrypted: encrypted, updated_at: now });
    await audit(req, {
      action: 'auth.mfa_setup_started',
      organisationId: req.principal.organisationId,
      entityType: 'user',
      entityId: user.id,
    }, trx);
  });

  return {
    otpauthUri: mfa.buildOtpauthUri({ secret, email: req.principal.email }),
  };
}

async function confirmMfa(req, code) {
  const db = getDb();
  const outcome = await db.transaction(async (trx) => {
    const q = trx('ct_users').where({ id: req.principal.id });
    if (supportsRowLock(trx)) q.forUpdate();
    const user = await q.first();
    if (!user) throw AppError.unauthenticated();
    if (user.mfa_enabled_at) throw AppError.conflict('MFA is already enabled for this account');
    if (!user.mfa_secret_encrypted) throw AppError.conflict('Start MFA setup before confirming');
    if (user.locked_until && user.locked_until > nowSql()) return { ok: false, locked: true };

    const secret = mfa.decryptSecret(user.mfa_secret_encrypted);
    if (!mfa.verifyTotpCode(secret, code)) {
      const locked = await recordFailedMfaAttempt(trx, req, user, 'auth.mfa_confirm_failed');
      return { ok: false, locked };
    }

    await trx('ct_users').where({ id: user.id }).update({
      mfa_enabled_at: nowSql(),
      failed_login_count: 0,
      locked_until: null,
      updated_at: nowSql(),
    });
    const recoveryCodes = await insertRecoveryCodes(trx, user.id);
    await audit(req, {
      action: 'auth.mfa_enabled',
      organisationId: req.principal.organisationId,
      entityType: 'user',
      entityId: user.id,
    }, trx);
    return { ok: true, recoveryCodes };
  });

  if (!outcome.ok) {
    throw AppError.unauthenticated(outcome.locked ? 'Account temporarily locked. Try again later.' : 'Invalid verification code');
  }
  return { mfaEnabled: true, recoveryCodes: outcome.recoveryCodes };
}

async function verifyMfa(req, mfaToken, code) {
  let claims;
  try {
    claims = verifyMfaPendingToken(mfaToken);
  } catch {
    throw AppError.unauthenticated('Invalid or expired MFA session');
  }

  const db = getDb();
  const outcome = await db.transaction(async (trx) => {
    const q = trx('ct_users').where({ id: claims.sub });
    if (supportsRowLock(trx)) q.forUpdate();
    const user = await q.first();
    if (!user || user.status !== 'active' || !user.mfa_enabled_at || !user.mfa_secret_encrypted || user.token_version !== claims.tv) {
      return { ok: false, status: 'invalid_session' };
    }
    if (user.locked_until && user.locked_until > nowSql()) {
      await audit(req, { action: 'auth.mfa_verify_blocked', entityType: 'user', entityId: user.id, metadata: { reason: 'locked' } }, trx);
      return { ok: false, status: 'locked' };
    }

    const check = await consumeMfaCode(trx, user, code);
    if (!check.valid) {
      const locked = await recordFailedMfaAttempt(trx, req, user, 'auth.mfa_verify_failed');
      return { ok: false, status: locked ? 'locked' : 'invalid_code' };
    }

    await trx('ct_users').where({ id: user.id }).update({
      failed_login_count: 0,
      locked_until: null,
      last_login_at: nowSql(),
      updated_at: nowSql(),
    });
    return { ok: true, user, usedRecoveryCode: check.usedRecoveryCode };
  });

  if (!outcome.ok) {
    if (outcome.status === 'locked') throw AppError.unauthenticated('Account temporarily locked. Try again later.');
    if (outcome.status === 'invalid_session') throw AppError.unauthenticated('Invalid or expired MFA session');
    throw AppError.unauthenticated('Invalid verification code');
  }

  const principal = await loadPrincipal(outcome.user.id);
  if (!principal) throw AppError.unauthenticated('Invalid or expired session');
  req.principal = principal;
  await audit(req, {
    action: 'auth.mfa_verified',
    organisationId: principal.organisationId,
    entityType: 'user',
    entityId: outcome.user.id,
    metadata: { usedRecoveryCode: outcome.usedRecoveryCode },
  });
  return { token: signAccessToken(outcome.user), user: await describe(principal) };
}

async function disableMfa(req, password, code) {
  const db = getDb();
  const outcome = await db.transaction(async (trx) => {
    const q = trx('ct_users').where({ id: req.principal.id });
    if (supportsRowLock(trx)) q.forUpdate();
    const user = await q.first();
    if (!user || !user.password_hash) throw AppError.unauthenticated();
    if (!user.mfa_enabled_at || !user.mfa_secret_encrypted) throw AppError.conflict('MFA is not enabled');
    if (user.locked_until && user.locked_until > nowSql()) return { ok: false, locked: true };

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    const codeCheck = passwordOk ? await consumeMfaCode(trx, user, code) : { valid: false };
    if (!passwordOk || !codeCheck.valid) {
      const locked = await recordFailedMfaAttempt(trx, req, user, 'auth.mfa_disable_failed');
      return { ok: false, locked };
    }

    const now = nowSql();
    await trx('ct_mfa_recovery_codes').where({ user_id: user.id }).whereNull('used_at').update({ used_at: now });
    await trx('ct_users').where({ id: user.id }).update({
      mfa_secret_encrypted: null,
      mfa_enabled_at: null,
      failed_login_count: 0,
      locked_until: null,
      token_version: user.token_version + 1,
      updated_at: now,
    });
    await audit(req, {
      action: 'auth.mfa_disabled',
      organisationId: req.principal.organisationId,
      entityType: 'user',
      entityId: user.id,
      metadata: { usedRecoveryCode: Boolean(codeCheck.usedRecoveryCode) },
    }, trx);
    return { ok: true };
  });

  if (!outcome.ok) {
    throw AppError.unauthenticated(outcome.locked ? 'Account temporarily locked. Try again later.' : 'Invalid password or verification code');
  }
  return { mfaEnabled: false };
}

async function regenerateRecoveryCodes(req, password, code) {
  const db = getDb();
  const outcome = await db.transaction(async (trx) => {
    const q = trx('ct_users').where({ id: req.principal.id });
    if (supportsRowLock(trx)) q.forUpdate();
    const user = await q.first();
    if (!user || !user.password_hash) throw AppError.unauthenticated();
    if (!user.mfa_enabled_at || !user.mfa_secret_encrypted) throw AppError.conflict('MFA is not enabled');
    if (user.locked_until && user.locked_until > nowSql()) return { ok: false, locked: true };

    const passwordOk = await bcrypt.compare(password, user.password_hash);
    const codeCheck = passwordOk ? mfa.verifyTotpCode(mfa.decryptSecret(user.mfa_secret_encrypted), code) : false;
    if (!passwordOk || !codeCheck) {
      const locked = await recordFailedMfaAttempt(trx, req, user, 'auth.mfa_recovery_regenerate_failed');
      return { ok: false, locked };
    }

    const recoveryCodes = await insertRecoveryCodes(trx, user.id);
    await audit(req, {
      action: 'auth.mfa_recovery_codes_regenerated',
      organisationId: req.principal.organisationId,
      entityType: 'user',
      entityId: user.id,
    }, trx);
    return { ok: true, recoveryCodes };
  });

  if (!outcome.ok) {
    throw AppError.unauthenticated(outcome.locked ? 'Account temporarily locked. Try again later.' : 'Invalid password or verification code');
  }
  return { recoveryCodes: outcome.recoveryCodes };
}

/** Revokes every token issued to this user (all devices). */
async function logoutEverywhere(req) {
  await getDb()('ct_users').where({ id: req.principal.id }).increment('token_version', 1);
  await audit(req, { action: 'auth.logout', organisationId: req.principal.organisationId, entityType: 'user', entityId: req.principal.id });
}

module.exports = {
  login,
  describe,
  acceptInvite,
  forgotPassword,
  resetPassword,
  setupMfa,
  confirmMfa,
  verifyMfa,
  disableMfa,
  regenerateRecoveryCodes,
  logoutEverywhere,
  hashPassword,
  RESET_GENERIC_MESSAGE,
};
