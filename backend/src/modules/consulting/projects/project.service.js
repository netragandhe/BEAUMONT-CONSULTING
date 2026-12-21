'use strict';

const { getDb } = require('../../../config/database');
const staffService = require('../staff/staff.service');
const AppError = require('../../../core/errors/AppError');
const { audit } = require('../../../core/middleware/auditLogger');
const { assertOrgInScope } = require('../../../core/middleware/authorize');
const { newId, nowSql, todaySql, toDto, compact } = require('../../../core/utils');
const repo = require('./project.repository');

const COLUMNS = [
  'id', 'organisation_id', 'organisation_name', 'title', 'description', 'scope', 'agreed_services', 'consultant_id',
  'consultant_name', 'status', 'progress_percent', 'start_date', 'expected_completion_date', 'completed_date',
  'created_at', 'updated_at',
];
const MILESTONE_COLUMNS = ['id', 'project_id', 'title', 'description', 'due_date', 'completed_date', 'sort_order', 'created_at', 'updated_at'];

const toApi = (row) => toDto(row, COLUMNS);
const milestoneToApi = (row) => toDto(row, MILESTONE_COLUMNS);

function toRow(b) {
  return compact({
    title: b.title,
    description: b.description,
    scope: b.scope,
    agreed_services: b.agreedServices,
    consultant_id: b.consultantId,
    status: b.status,
    progress_percent: b.progressPercent,
    start_date: b.startDate,
    expected_completion_date: b.expectedCompletionDate,
    completed_date: b.completedDate,
  });
}


function assertDates(start, end) {
  if (start && end && start > end) {
    throw AppError.validation([{ field: 'body.expectedCompletionDate', message: 'Must be on or after startDate' }]);
  }
}

async function list(scope, query) {
  const { rows, meta } = await repo.list(scope, query);
  return { data: rows.map(toApi), meta };
}

/** Throws 404 when the project does not exist or is not visible to this caller. */
async function findOr404(scope, id, db) {
  const project = await repo.findVisible(scope, id, db);
  if (!project) throw AppError.notFound();
  return project;
}

async function get(scope, id, { includeMembers = false } = {}) {
  const project = await findOr404(scope, id);
  const result = {
    ...toApi(project),
    milestones: (await repo.milestones(id)).map(milestoneToApi),
    deliverableCounts: await repo.deliverableCounts(id),
  };
  if (includeMembers) {
    result.clientMembers = (await repo.members(id)).map((m) => toDto(m, ['id', 'full_name', 'email']));
  }
  return result;
}

async function create(req, organisationId, body) {
  assertOrgInScope(req.scope, organisationId);
  const db = getDb();
  const org = await db('ct_organisations').where({ id: organisationId }).first('status');
  if (!org) throw AppError.notFound();
  if (org.status === 'archived') throw AppError.conflict('Cannot add projects to an archived organisation');
  await staffService.assertProjectConsultant(db, organisationId, body.consultantId);
  assertDates(body.startDate, body.expectedCompletionDate);

  const id = newId();
  const now = nowSql();
  await db.transaction(async (trx) => {
    await repo.insert(trx, {
      ...toRow(body),
      id,
      organisation_id: organisationId,
      status: body.status || 'not_started',
      created_by: req.principal.id,
      created_at: now,
      updated_at: now,
    });
    await audit(req, { action: 'project.created', organisationId, entityType: 'project', entityId: id }, trx);
  });
  return get(req.scope, id, { includeMembers: true });
}

async function update(req, id, body) {
  const db = getDb();
  const project = await findOr404(req.scope, id);
  if (body.consultantId) await staffService.assertProjectConsultant(db, project.organisation_id, body.consultantId);
  assertDates(
    'startDate' in body ? body.startDate : project.start_date,
    'expectedCompletionDate' in body ? body.expectedCompletionDate : project.expected_completion_date,
  );

  const patch = toRow(body);
  if (patch.status === 'completed' && !project.completed_date && !patch.completed_date) patch.completed_date = todaySql();

  await db.transaction(async (trx) => {
    await repo.update(trx, id, { ...patch, updated_at: nowSql() });
    await audit(req, {
      action: patch.status && patch.status !== project.status ? 'project.status_changed' : 'project.updated',
      organisationId: project.organisation_id,
      entityType: 'project',
      entityId: id,
      metadata: { fields: Object.keys(patch), from: project.status, to: patch.status },
    }, trx);
  });
  return get(req.scope, id, { includeMembers: true });
}

/** Replace the list of client users (client_manager visibility) on a project. Users must belong to its organisation. */
async function setMembers(req, id, userIds) {
  const db = getDb();
  const project = await findOr404(req.scope, id);
  const unique = [...new Set(userIds)];
  if (unique.length) {
    const valid = await db('ct_memberships').where({ organisation_id: project.organisation_id }).whereIn('user_id', unique).pluck('user_id');
    if (valid.length !== unique.length) {
      throw AppError.validation([{ field: 'body.userIds', message: 'All users must belong to this project\'s organisation' }]);
    }
  }
  await db.transaction(async (trx) => {
    await trx('ct_project_members').where({ project_id: id }).del();
    if (unique.length) {
      await trx('ct_project_members').insert(unique.map((userId) => ({
        id: newId(),
        organisation_id: project.organisation_id,
        project_id: id,
        user_id: userId,
        created_at: nowSql(),
      })));
    }
    await audit(req, {
      action: 'project.members_set',
      organisationId: project.organisation_id,
      entityType: 'project',
      entityId: id,
      metadata: { userIds: unique },
    }, trx);
  });
  return get(req.scope, id, { includeMembers: true });
}

// ---- Milestones -------------------------------------------------------------------------------

function milestoneRow(b) {
  return compact({
    title: b.title,
    description: b.description,
    due_date: b.dueDate,
    completed_date: b.completedDate,
    sort_order: b.sortOrder,
  });
}

async function addMilestone(req, projectId, body) {
  const project = await findOr404(req.scope, projectId);
  const id = newId();
  const now = nowSql();
  await getDb().transaction(async (trx) => {
    await trx('ct_milestones').insert({
      ...milestoneRow(body),
      id,
      organisation_id: project.organisation_id,
      project_id: projectId,
      created_at: now,
      updated_at: now,
    });
    await audit(req, { action: 'milestone.created', organisationId: project.organisation_id, entityType: 'milestone', entityId: id }, trx);
  });
  return milestoneToApi(await getDb()('ct_milestones').where({ id }).first());
}

/** Milestone lookup goes through the visible-project check, so another organisation's milestone is a 404. */
async function findMilestoneOr404(scope, milestoneId) {
  const milestone = await getDb()('ct_milestones').where({ id: milestoneId }).first();
  if (!milestone) throw AppError.notFound();
  await findOr404(scope, milestone.project_id);
  return milestone;
}

async function updateMilestone(req, milestoneId, body) {
  const milestone = await findMilestoneOr404(req.scope, milestoneId);
  const patch = milestoneRow(body);
  await getDb().transaction(async (trx) => {
    await trx('ct_milestones').where({ id: milestoneId }).update({ ...patch, updated_at: nowSql() });
    await audit(req, {
      action: 'milestone.updated',
      organisationId: milestone.organisation_id,
      entityType: 'milestone',
      entityId: milestoneId,
      metadata: { fields: Object.keys(patch) },
    }, trx);
  });
  return milestoneToApi(await getDb()('ct_milestones').where({ id: milestoneId }).first());
}

async function deleteMilestone(req, milestoneId) {
  const milestone = await findMilestoneOr404(req.scope, milestoneId);
  await getDb().transaction(async (trx) => {
    await trx('ct_milestones').where({ id: milestoneId }).del();
    await audit(req, {
      action: 'milestone.deleted',
      organisationId: milestone.organisation_id,
      entityType: 'milestone',
      entityId: milestoneId,
      metadata: { title: milestone.title },
    }, trx);
  });
}

module.exports = {
  list, get, create, update, setMembers, findOr404, addMilestone, updateMilestone, deleteMilestone, COLUMNS,
};
