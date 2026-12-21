'use strict';

/**
 * In-app notifications service (Developer 1).
 *
 * Central entry point: notify(trx, { userIds, organisationId, type, sourceId, title, linkPath })
 * - Never includes confidential document content, filenames, org names or message bodies in
 *   titles or optional emails — only a generic title and an app link.
 * - Optional email delivery per notification type via NOTIFICATION_EMAIL_TYPES (comma-separated
 *   or "*"). When notify() runs inside a Knex transaction, it returns `pendingEmails` so the
 *   caller calls dispatchEmails(pendingEmails) AFTER commit (no emails on rollback).
 */

const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const mail = require('../../../core/mail');
const { newId, nowSql, toDto } = require('../../../core/utils');
const C = require('../../../core/constants/consulting');
const repo = require('./notification.repository');

const DTO_COLUMNS = ['id', 'organisation_id', 'type', 'source_id', 'title', 'link_path', 'read_at', 'created_at'];
const VALID_TYPES = new Set(C.NOTIFICATION_TYPES);

const toApi = (row) => toDto(row, DTO_COLUMNS);

function isEmailEnabledForType(type) {
  const raw = process.env.NOTIFICATION_EMAIL_TYPES || '';
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return false;
  return list.includes('*') || list.includes(type);
}

async function dispatchEmails(pendingEmails = []) {
  if (!pendingEmails.length) return;
  for (const item of pendingEmails) {
    try {
      await mail.sendNotificationEmail(item);
    } catch (err) {
      // Best-effort delivery: never leak email addresses or break committed writes.
      console.error('[notifications] email_send_failed', { code: err?.code || 'MAIL_ERROR' });
    }
  }
}

/**
 * Create in-app notifications for active recipient users.
 *
 * @param {import('knex').Knex | import('knex').Knex.Transaction} trx
 * @param {object} payload
 * @param {string[]} payload.userIds
 * @param {string} payload.organisationId
 * @param {string} payload.type
 * @param {string} payload.sourceId
 * @param {string} payload.title           Generic non-confidential title.
 * @param {string} payload.linkPath        Portal-relative route path, e.g. "/actions/<uuid>".
 * @param {string|null} [payload.dedupeDate]     Optional UTC "YYYY-MM-DD" for daily idempotent jobs.
 * @param {string|null} [payload.excludeUserId]  Actor to omit (so users aren't notified of their own action).
 * @param {boolean} [payload.deferEmail]         Force returning pendingEmails even on non-transaction db.
 */
async function notify(trx, {
  userIds,
  organisationId,
  type,
  sourceId,
  title,
  linkPath,
  dedupeDate = null,
  excludeUserId = null,
  deferEmail = false,
}) {
  if (!VALID_TYPES.has(type)) {
    throw new Error(`Unknown notification type: ${type}`);
  }
  const uniqueIds = [...new Set((userIds || []).filter((id) => id && id !== excludeUserId))];
  if (!uniqueIds.length) return { created: 0, skippedDuplicates: 0, pendingEmails: [] };

  const activeUsers = await trx('ct_users')
    .whereIn('id', uniqueIds)
    .andWhere('status', 'active')
    .select('id', 'email');
  if (!activeUsers.length) return { created: 0, skippedDuplicates: 0, pendingEmails: [] };

  const existingIds = await repo.existingDedupeUserIds(trx, {
    organisationId,
    type,
    sourceId,
    dedupeDate,
    userIds: activeUsers.map((u) => u.id),
  });

  const toInsert = activeUsers.filter((u) => !existingIds.has(u.id));
  const skippedDuplicates = activeUsers.length - toInsert.length;
  if (!toInsert.length) return { created: 0, skippedDuplicates, pendingEmails: [] };

  const now = nowSql();
  const safeTitle = String(title).slice(0, 200);
  const safeLink = String(linkPath).startsWith('/') ? String(linkPath).slice(0, 500) : `/${String(linkPath).slice(0, 499)}`;
  const emailEnabled = isEmailEnabledForType(type);
  const pendingEmails = [];

  for (const user of toInsert) {
    await repo.insertRow(trx, {
      id: newId(),
      user_id: user.id,
      organisation_id: organisationId,
      type,
      source_id: sourceId,
      title: safeTitle,
      link_path: safeLink,
      dedupe_date: dedupeDate,
      read_at: null,
      created_at: now,
    }, { ignoreConflicts: Boolean(dedupeDate) });

    if (emailEnabled && user.email) {
      pendingEmails.push({ to: user.email, title: safeTitle, linkPath: safeLink });
    }
  }

  const isTrx = Boolean(trx && trx.isTransaction);
  if (!isTrx && !deferEmail && pendingEmails.length) {
    await dispatchEmails(pendingEmails);
    return { created: toInsert.length, skippedDuplicates, pendingEmails: [] };
  }

  return { created: toInsert.length, skippedDuplicates, pendingEmails };
}

// ---- Tenant-scoped recipient resolvers ----------------------------------------------------------

async function staffRecipientsForOrg(db, organisationId) {
  const admins = await db('ct_users')
    .where({ user_type: 'staff', status: 'active' })
    .whereIn('staff_role', ['super_admin', 'admin'])
    .select('id');
  const assigned = await db('ct_staff_assignments as sa')
    .join('ct_users as u', 'u.id', 'sa.user_id')
    .where('sa.organisation_id', organisationId)
    .andWhere('u.user_type', 'staff')
    .andWhere('u.staff_role', 'consultant')
    .andWhere('u.status', 'active')
    .select('u.id');
  return [...new Set([...admins, ...assigned].map((r) => r.id))];
}

/**
 * Eligible client users in `organisationId`:
 *  - client_admin and client_director: organisation-wide
 *  - client_manager: ONLY if `projectId` is null & allowManagerOrgWide is true, OR user is in ct_project_members
 *  - client_training_coordinator: ONLY when includeTrainingCoord is true
 */
async function clientRecipientsForOrg(db, organisationId, {
  projectId = null,
  allowManagerOrgWide = false,
  includeTrainingCoord = false,
} = {}) {
  const roles = ['client_admin', 'client_director', 'client_manager'];
  if (includeTrainingCoord) roles.push('client_training_coordinator');

  const members = await db('ct_memberships as m')
    .join('ct_users as u', 'u.id', 'm.user_id')
    .where('m.organisation_id', organisationId)
    .andWhere('u.user_type', 'client')
    .andWhere('u.status', 'active')
    .whereIn('m.role', roles)
    .select('u.id', 'm.role');

  let projectMemberSet = null;
  if (projectId) {
    const pmRows = await db('ct_project_members')
      .where({ organisation_id: organisationId, project_id: projectId })
      .select('user_id');
    projectMemberSet = new Set(pmRows.map((r) => r.user_id));
  }

  return members
    .filter((m) => {
      if (m.role !== 'client_manager') return true;
      if (projectId) return projectMemberSet.has(m.id);
      return allowManagerOrgWide;
    })
    .map((m) => m.id);
}

async function trainingSessionRecipients(db, session) {
  const booked = await db('ct_training_bookings as b')
    .join('ct_users as u', 'u.id', 'b.user_id')
    .where({ 'b.session_id': session.id, 'b.organisation_id': session.organisation_id, 'b.status': 'booked' })
    .andWhere('u.status', 'active')
    .select('u.id');
  const coords = await db('ct_memberships as m')
    .join('ct_users as u', 'u.id', 'm.user_id')
    .where({ 'm.organisation_id': session.organisation_id, 'm.role': 'client_training_coordinator' })
    .andWhere('u.status', 'active')
    .select('u.id');
  const ids = [...booked, ...coords].map((r) => r.id);
  if (session.trainer_id) ids.push(session.trainer_id);
  return [...new Set(ids)];
}

// ---- API handlers -------------------------------------------------------------------------------

async function listForUser(principal, query) {
  const { rows, meta } = await repo.listForUser(principal.id, query);
  return { data: rows.map(toApi), meta };
}

async function unreadCount(principal) {
  return { count: await repo.unreadCount(principal.id) };
}

async function markRead(principal, notificationId) {
  const db = getDb();
  const existing = await repo.findForUser(principal.id, notificationId, db);
  if (!existing) throw AppError.notFound();
  if (!existing.read_at) {
    await repo.markOneRead(principal.id, notificationId, nowSql(), db);
  }
  return toApi(await repo.findForUser(principal.id, notificationId, db));
}

async function markAllRead(principal) {
  const updated = await repo.markAllRead(principal.id, nowSql());
  return { markedRead: Number(updated || 0) };
}

module.exports = {
  notify,
  dispatchEmails,
  isEmailEnabledForType,
  staffRecipientsForOrg,
  clientRecipientsForOrg,
  trainingSessionRecipients,
  listForUser,
  unreadCount,
  markRead,
  markAllRead,
};
