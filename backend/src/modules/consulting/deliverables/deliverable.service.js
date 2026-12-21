'use strict';

const { getDb } = require('../../../config/database');
const staffService = require('../staff/staff.service');
const AppError = require('../../../core/errors/AppError');
const { audit } = require('../../../core/middleware/auditLogger');
const { hasPermission } = require('../../../core/middleware/authorize');
const { newId, nowSql, todaySql, toDto, compact, paginate } = require('../../../core/utils');
const C = require('../../../core/constants/consulting');
const projectRepo = require('../projects/project.repository');
const documentRepo = require('../documents/document.repository');
const notificationService = require('../notifications/notification.service');

const T = 'ct_deliverables';
const COLUMNS = [
  'id', 'organisation_id', 'project_id', 'project_title', 'title', 'description', 'consultant_id', 'consultant_name',
  'status', 'due_date', 'completed_date', 'created_at', 'updated_at',
];
const FEEDBACK_COLUMNS = ['id', 'deliverable_id', 'user_id', 'user_name', 'decision', 'comment', 'document_version_id', 'created_at'];
const DONE = ['approved', 'completed'];

const toApi = (row) => toDto(row, COLUMNS);

/**
 * Deliverables are visible only through a visible project, so organisation scope and
 * client_manager project membership both apply automatically.
 */
function visibleDeliverables(scope, db = getDb()) {
  const visibleProjectIds = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
  return db(T)
    .whereIn(`${T}.project_id`, visibleProjectIds)
    .join('ct_projects as p', 'p.id', `${T}.project_id`)
    .leftJoin('ct_users as c', 'c.id', `${T}.consultant_id`)
    .select(`${T}.*`, 'p.title as project_title', 'c.full_name as consultant_name');
}

async function list(scope, { page, pageSize, projectId, organisationId, status, overdue }) {
  const q = visibleDeliverables(scope);
  if (projectId) q.where(`${T}.project_id`, projectId);
  if (organisationId) q.where(`${T}.organisation_id`, organisationId);
  if (status) q.where(`${T}.status`, status);
  if (overdue === true) q.where(`${T}.due_date`, '<', todaySql()).whereNotIn(`${T}.status`, DONE);
  if (overdue === false) q.where((w) => w.whereNull(`${T}.due_date`).orWhere(`${T}.due_date`, '>=', todaySql()).orWhereIn(`${T}.status`, DONE));
  const { rows, meta } = await paginate(q, { page, pageSize }, [{ column: `${T}.due_date`, order: 'asc' }, { column: `${T}.created_at`, order: 'desc' }]);
  return { data: rows.map(toApi), meta };
}

async function findOr404(scope, id) {
  const row = await visibleDeliverables(scope).where(`${T}.id`, id).first();
  if (!row) throw AppError.notFound();
  return row;
}

async function get(scope, id) {
  const row = await findOr404(scope, id);
  const feedback = await getDb()('ct_deliverable_feedback as f')
    .join('ct_users as u', 'u.id', 'f.user_id')
    .where('f.deliverable_id', id)
    .orderBy('f.created_at', 'asc')
    .select('f.*', 'u.full_name as user_name');
  return { ...toApi(row), feedback: feedback.map((f) => toDto(f, FEEDBACK_COLUMNS)) };
}

function toRow(b) {
  return compact({
    title: b.title,
    description: b.description,
    consultant_id: b.consultantId,
    status: b.status,
    due_date: b.dueDate,
    completed_date: b.completedDate,
  });
}


async function create(req, projectId, body) {
  const db = getDb();
  const project = await projectRepo.findVisible(req.scope, projectId);
  if (!project) throw AppError.notFound();
  await staffService.assertProjectConsultant(db, project.organisation_id, body.consultantId);

  const id = newId();
  const now = nowSql();
  await db.transaction(async (trx) => {
    await trx(T).insert({
      ...toRow(body),
      id,
      organisation_id: project.organisation_id, // always taken from the parent project, never from the request
      project_id: projectId,
      status: body.status || 'not_started',
      created_by: req.principal.id,
      created_at: now,
      updated_at: now,
    });
    await audit(req, { action: 'deliverable.created', organisationId: project.organisation_id, entityType: 'deliverable', entityId: id }, trx);
  });
  return get(req.scope, id);
}

async function update(req, id, body) {
  const db = getDb();
  const existing = await findOr404(req.scope, id);
  if (body.consultantId) await staffService.assertProjectConsultant(db, existing.organisation_id, body.consultantId);
  const patch = toRow(body);
  if (patch.status === 'completed' && !existing.completed_date && !patch.completed_date) patch.completed_date = todaySql();

  let pendingEmails = [];
  await db.transaction(async (trx) => {
    await trx(T).where({ id }).update({ ...patch, updated_at: nowSql() });
    await audit(req, {
      action: patch.status && patch.status !== existing.status ? 'deliverable.status_changed' : 'deliverable.updated',
      organisationId: existing.organisation_id,
      entityType: 'deliverable',
      entityId: id,
      metadata: { fields: Object.keys(patch), from: existing.status, to: patch.status },
    }, trx);
    if (
      patch.status
      && patch.status !== existing.status
      && C.DELIVERABLE_CLIENT_REVIEWABLE.includes(patch.status)
    ) {
      const recipients = await notificationService.clientRecipientsForOrg(trx, existing.organisation_id, {
        projectId: existing.project_id,
        allowManagerOrgWide: false,
      });
      const res = await notificationService.notify(trx, {
        userIds: recipients,
        organisationId: existing.organisation_id,
        type: 'deliverable.submitted_for_review',
        sourceId: id,
        title: 'A deliverable has been submitted for your review',
        linkPath: `/deliverables/${id}`,
        excludeUserId: req.principal.id,
      });
      pendingEmails = res.pendingEmails;
    }
  });
  await notificationService.dispatchEmails(pendingEmails);
  return get(req.scope, id);
}

/**
 * Client feedback. Append-only: earlier feedback and approvals are never changed.
 *  - comment: allowed whenever the deliverable is visible
 *  - amendments_requested / approved: only while the deliverable is awaiting client review
 *  - approved: additionally needs the client.deliverables.approve permission
 */
async function addFeedback(req, id, body) {
  const db = getDb();
  const existing = await findOr404(req.scope, id);

  if (body.decision === 'approved' && !hasPermission(req.principal, 'client.deliverables.approve')) {
    throw AppError.forbidden('Your role cannot approve deliverables');
  }
  if (body.decision !== 'comment' && !C.DELIVERABLE_CLIENT_REVIEWABLE.includes(existing.status)) {
    throw AppError.conflict('This deliverable is not currently awaiting your review');
  }

  const nextStatus = { approved: 'approved', amendments_requested: 'amendments_required' }[body.decision];
  const documentVersionId = body.documentVersionId || null;
  const feedbackId = newId();
  await db.transaction(async (trx) => {
    if (documentVersionId) {
      // Ensure the version exists in this organisation AND its parent document is visible in req.scope
      // (prevents linking cross-tenant or internal-only document versions).
      const inOrg = await documentRepo.versionExistsInOrg(trx, existing.organisation_id, documentVersionId);
      if (!inOrg) throw AppError.notFound();
      const version = await trx('ct_document_versions').where({ id: documentVersionId, organisation_id: existing.organisation_id }).first('document_id');
      if (!version) throw AppError.notFound();
      const doc = await documentRepo.findVisible(req.scope, version.document_id, trx);
      if (!doc || doc.organisation_id !== existing.organisation_id) throw AppError.notFound();
    }

    await trx('ct_deliverable_feedback').insert({
      id: feedbackId,
      organisation_id: existing.organisation_id,
      deliverable_id: id,
      user_id: req.principal.id,
      decision: body.decision,
      comment: body.comment || null,
      document_version_id: documentVersionId,
      created_at: nowSql(),
    });
    if (nextStatus) {
      // Conditional update guards against two reviewers deciding at the same moment.
      const changed = await trx(T)
        .where({ id })
        .whereIn('status', C.DELIVERABLE_CLIENT_REVIEWABLE)
        .update({ status: nextStatus, updated_at: nowSql() });
      if (!changed) throw AppError.conflict('This deliverable is not currently awaiting your review');
    }
    await audit(req, {
      action: `deliverable.client_${body.decision}`,
      organisationId: existing.organisation_id,
      entityType: 'deliverable',
      entityId: id,
      metadata: { from: existing.status, to: nextStatus, documentVersionId },
    }, trx);
  });
  return get(req.scope, id);
}

module.exports = { list, get, create, update, addFeedback, visibleDeliverables, COLUMNS };
