'use strict';

/**
 * Client users and their organisation membership.
 * Used by Beaumont staff (admin routes) and by a client_admin for their own organisation (client routes).
 * Callers MUST have already checked that `organisationId` is in the caller's scope.
 */

const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const { audit } = require('../../../core/middleware/auditLogger');
const mail = require('../../../core/mail');
const { newId, nowSql, toDto } = require('../../../core/utils');
const { createInviteToken, inviteResponse } = require('../auth/token.service');

const COLUMNS = ['id', 'email', 'full_name', 'job_title', 'phone', 'status', 'role', 'last_login_at', 'created_at'];
const toApi = (row) => toDto(row, COLUMNS);

function baseQuery(db, organisationId) {
  return db('ct_memberships as m')
    .join('ct_users as u', 'u.id', 'm.user_id')
    .where('m.organisation_id', organisationId)
    .select('u.id', 'u.email', 'u.full_name', 'u.job_title', 'u.phone', 'u.status', 'u.last_login_at', 'u.created_at',
      'u.token_version', 'u.password_hash', 'm.role');
}

async function list(organisationId) {
  const rows = await baseQuery(getDb(), organisationId).orderBy('u.full_name');
  return rows.map(toApi);
}

/** 404 when the user is not a member of THIS organisation, whether or not they exist elsewhere. */
async function findMember(db, organisationId, userId) {
  const row = await baseQuery(db, organisationId).where('u.id', userId).first();
  if (!row) throw AppError.notFound();
  return row;
}

async function invite(req, organisationId, body) {
  const db = getDb();
  if (await db('ct_users').where({ email: body.email }).first('id')) {
    // Deliberately generic: an email may belong to a user in another organisation.
    throw AppError.conflict('This email address cannot be invited');
  }
  const org = await db('ct_organisations').where({ id: organisationId }).first('status');
  if (!org) throw AppError.notFound();
  if (org.status === 'archived') throw AppError.conflict('Cannot invite users to an archived organisation');

  const id = newId();
  const now = nowSql();
  const created = await db.transaction(async (trx) => {
    await trx('ct_users').insert({
      id,
      email: body.email,
      full_name: body.fullName,
      job_title: body.jobTitle ?? null,
      phone: body.phone ?? null,
      user_type: 'client',
      staff_role: null,
      status: 'invited',
      created_at: now,
      updated_at: now,
    });
    await trx('ct_memberships').insert({
      id: newId(),
      organisation_id: organisationId,
      user_id: id,
      role: body.role,
      created_by: req.principal.id,
      created_at: now,
      updated_at: now,
    });
    const token = await createInviteToken(trx, id);
    await audit(req, { action: 'client_user.invited', organisationId, entityType: 'user', entityId: id, metadata: { role: body.role } }, trx);
    return token;
  });
  const sent = await mail.sendInviteEmail({ to: body.email, token: created.raw });
  return { user: toApi(await findMember(db, organisationId, id)), invite: inviteResponse(created, { delivery: sent.transport }) };
}

async function countActiveAdmins(db, organisationId, exceptUserId) {
  const row = await db('ct_memberships as m')
    .join('ct_users as u', 'u.id', 'm.user_id')
    .where({ 'm.organisation_id': organisationId, 'm.role': 'client_admin', 'u.status': 'active' })
    .whereNot('u.id', exceptUserId)
    .count({ n: '*' })
    .first();
  return Number(row.n);
}

/**
 * Change a member's role, status or details.
 * Guards: a user cannot change their own role/status; an organisation keeps at least one active client_admin
 * (Beaumont staff are exempt from the last-admin rule so they can always intervene).
 */
async function update(req, organisationId, userId, body, { side }) {
  const db = getDb();
  const member = await findMember(db, organisationId, userId);

  if (userId === req.principal.id && (body.role || body.status)) {
    throw AppError.forbidden('You cannot change your own role or status');
  }
  if (body.status === 'active' && !member.password_hash) {
    throw AppError.conflict('This user has not accepted their invitation yet');
  }
  const losesAdmin = member.role === 'client_admin' && member.status === 'active'
    && ((body.role && body.role !== 'client_admin') || body.status === 'deactivated');
  if (side === 'client' && losesAdmin && (await countActiveAdmins(db, organisationId, userId)) === 0) {
    throw AppError.conflict('Your organisation must keep at least one active administrator');
  }

  const userPatch = { updated_at: nowSql() };
  if (body.status) userPatch.status = body.status;
  if (body.fullName) userPatch.full_name = body.fullName;
  if (body.jobTitle !== undefined) userPatch.job_title = body.jobTitle;
  if (body.phone !== undefined) userPatch.phone = body.phone;
  if (body.status === 'deactivated' || body.role) userPatch.token_version = member.token_version + 1;

  await db.transaction(async (trx) => {
    await trx('ct_users').where({ id: userId }).update(userPatch);
    if (body.role) {
      await trx('ct_memberships').where({ user_id: userId, organisation_id: organisationId }).update({ role: body.role, updated_at: nowSql() });
    }
    await audit(req, {
      action: body.status === 'deactivated' ? 'client_user.deactivated' : 'client_user.updated',
      organisationId,
      entityType: 'user',
      entityId: userId,
      metadata: { from: { role: member.role, status: member.status }, to: { role: body.role, status: body.status }, side },
    }, trx);
  });
  return toApi(await findMember(db, organisationId, userId));
}

async function resendInvite(req, organisationId, userId) {
  const db = getDb();
  const member = await findMember(db, organisationId, userId);
  if (member.status !== 'invited') throw AppError.conflict('This user has already accepted their invitation');
  const token = await db.transaction(async (trx) => {
    const t = await createInviteToken(trx, userId);
    await audit(req, { action: 'client_user.invite_resent', organisationId, entityType: 'user', entityId: userId }, trx);
    return t;
  });
  const sent = await mail.sendInviteEmail({ to: member.email, token: token.raw });
  return { invite: inviteResponse(token, { delivery: sent.transport }) };
}

module.exports = { list, invite, update, resendInvite, findMember };
