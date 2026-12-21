'use strict';

/**
 * Append-only document version reviews (Developer 1).
 *
 * Calls Developer 3's document.repository.js for visibility/scope without editing any D3 file.
 * Every review, amendment request, review request, and approval binds to ONE specific
 * document_version_id and never mutates or overwrites ct_document_versions rows.
 */

const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const { hasPermission } = require('../../../core/middleware/authorize');
const { audit } = require('../../../core/middleware/auditLogger');
const { newId, nowSql, toDto } = require('../../../core/utils');
const documentRepo = require('../documents/document.repository');
const notificationService = require('../notifications/notification.service');

const T = 'ct_document_reviews';
const COLUMNS = [
  'id',
  'organisation_id',
  'document_id',
  'document_version_id',
  'version_number',
  'user_id',
  'user_name',
  'action',
  'comment',
  'created_at',
];

function supportsRowLock(trx) {
  const dialect = trx?.client?.config?.client;
  return dialect === 'mysql' || dialect === 'mysql2';
}

const toApi = (row) => toDto(row, COLUMNS);

async function lockDocument(trx, documentId, organisationId) {
  const q = trx('ct_documents')
    .where({ id: documentId, organisation_id: organisationId })
    .whereNull('archived_at');
  if (supportsRowLock(trx)) q.forUpdate();
  const row = await q.first('id', 'organisation_id', 'visibility', 'project_id');
  if (!row) throw AppError.notFound();
  return row;
}

async function findVersionOr404(db, documentId, organisationId, versionId) {
  const version = await db('ct_document_versions')
    .where({ id: versionId, document_id: documentId, organisation_id: organisationId })
    .first('id', 'version_number');
  if (!version) throw AppError.notFound();
  return version;
}

async function list(scope, documentId, { versionId } = {}) {
  const db = getDb();
  const doc = await documentRepo.findVisible(scope, documentId, db);
  if (!doc) throw AppError.notFound();

  if (versionId) {
    await findVersionOr404(db, documentId, doc.organisation_id, versionId);
  }

  const q = db(`${T} as r`)
    .join('ct_document_versions as v', 'v.id', 'r.document_version_id')
    .join('ct_users as u', 'u.id', 'r.user_id')
    .where('r.document_id', documentId)
    .andWhere('r.organisation_id', doc.organisation_id)
    .orderBy('r.created_at', 'asc')
    .select(
      'r.id',
      'r.organisation_id',
      'r.document_id',
      'r.document_version_id',
      'v.version_number',
      'r.user_id',
      'u.full_name as user_name',
      'r.action',
      'r.comment',
      'r.created_at',
    );
  if (versionId) q.andWhere('r.document_version_id', versionId);

  const rows = await q;
  return rows.map(toApi);
}

async function getOne(db, id, organisationId) {
  const row = await db(`${T} as r`)
    .join('ct_document_versions as v', 'v.id', 'r.document_version_id')
    .join('ct_users as u', 'u.id', 'r.user_id')
    .where('r.id', id)
    .andWhere('r.organisation_id', organisationId)
    .first(
      'r.id',
      'r.organisation_id',
      'r.document_id',
      'r.document_version_id',
      'v.version_number',
      'r.user_id',
      'u.full_name as user_name',
      'r.action',
      'r.comment',
      'r.created_at',
    );
  return toApi(row);
}

async function requestReview(req, documentId, versionId, body) {
  if (req.principal.userType !== 'staff') {
    throw AppError.forbidden('Only Beaumont staff may request a document review');
  }

  const db = getDb();
  const visible = await documentRepo.findVisible(req.scope, documentId, db);
  if (!visible) throw AppError.notFound();

  const reviewId = newId();
  let pendingEmails = [];
  await db.transaction(async (trx) => {
    const doc = await lockDocument(trx, documentId, visible.organisation_id);
    if (doc.visibility === 'internal') {
      throw AppError.conflict('Cannot request a client review on an internal document; share it first');
    }
    const version = await findVersionOr404(trx, documentId, doc.organisation_id, versionId);

    const alreadyApproved = await trx(T)
      .where({ document_id: documentId, document_version_id: versionId, organisation_id: doc.organisation_id, action: 'approved' })
      .first('id');
    if (alreadyApproved) {
      throw AppError.conflict('This document version has already been approved');
    }

    await trx(T).insert({
      id: reviewId,
      organisation_id: doc.organisation_id,
      document_id: documentId,
      document_version_id: versionId,
      user_id: req.principal.id,
      action: 'review_requested',
      comment: body.comment || null,
      created_at: nowSql(),
    });

    await audit(req, {
      action: 'document.review_requested',
      organisationId: doc.organisation_id,
      entityType: 'document',
      entityId: documentId,
      metadata: { reviewId, documentVersionId: versionId, versionNumber: version.version_number },
    }, trx);

    const recipients = await notificationService.clientRecipientsForOrg(trx, doc.organisation_id, {
      projectId: doc.project_id || null,
      allowManagerOrgWide: true,
    });
    const res = await notificationService.notify(trx, {
      userIds: recipients,
      organisationId: doc.organisation_id,
      type: 'document.review_requested',
      sourceId: versionId,
      title: 'A document review has been requested',
      linkPath: `/documents/${documentId}`,
      excludeUserId: req.principal.id,
    });
    pendingEmails = res.pendingEmails;
  });
  await notificationService.dispatchEmails(pendingEmails);

  return getOne(db, reviewId, visible.organisation_id);
}

async function submitReview(req, documentId, versionId, body) {
  // Defense in depth: staff may never record a client review or approve on a client's behalf.
  if (req.principal.userType !== 'client') {
    throw AppError.forbidden('Only client users may submit document reviews or approvals');
  }
  if (body.action === 'approved' && !hasPermission(req.principal, 'client.documents.approve')) {
    throw AppError.forbidden('Your role cannot approve document versions');
  }

  const db = getDb();
  const visible = await documentRepo.findVisible(req.scope, documentId, db);
  if (!visible) throw AppError.notFound();

  const reviewId = newId();
  await db.transaction(async (trx) => {
    const doc = await lockDocument(trx, documentId, visible.organisation_id);
    if (doc.visibility !== 'shared') throw AppError.notFound();
    const version = await findVersionOr404(trx, documentId, doc.organisation_id, versionId);

    if (body.action !== 'comment') {
      const requested = await trx(T)
        .where({ document_id: documentId, document_version_id: versionId, organisation_id: doc.organisation_id, action: 'review_requested' })
        .first('id');
      if (!requested) {
        throw AppError.conflict('This document version is not currently awaiting review');
      }
      const alreadyApproved = await trx(T)
        .where({ document_id: documentId, document_version_id: versionId, organisation_id: doc.organisation_id, action: 'approved' })
        .first('id');
      if (alreadyApproved) {
        throw AppError.conflict('This document version has already been approved');
      }
    }

    await trx(T).insert({
      id: reviewId,
      organisation_id: doc.organisation_id,
      document_id: documentId,
      document_version_id: versionId,
      user_id: req.principal.id,
      action: body.action,
      comment: body.comment || null,
      created_at: nowSql(),
    });

    await audit(req, {
      action: `document.review_${body.action}`,
      organisationId: doc.organisation_id,
      entityType: 'document',
      entityId: documentId,
      metadata: { reviewId, documentVersionId: versionId, versionNumber: version.version_number },
    }, trx);
  });

  return getOne(db, reviewId, visible.organisation_id);
}

module.exports = { list, requestReview, submitReview };
