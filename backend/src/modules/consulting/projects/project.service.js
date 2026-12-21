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
const UPDATE_COLUMNS = ['id', 'organisation_id', 'project_id', 'author_id', 'author_name', 'body', 'progress_percent', 'visible_to_client', 'created_at'];
const TASK_COLUMNS = ['id', 'organisation_id', 'project_id', 'title', 'assignee_id', 'assignee_name', 'due_date', 'status', 'created_at', 'updated_at'];

function supportsRowLock(trx) {
  const dialect = trx?.client?.config?.client;
  return dialect === 'mysql' || dialect === 'mysql2';
}

const toApi = (row) => toDto(row, COLUMNS);
const milestoneToApi = (row) => toDto(row, MILESTONE_COLUMNS);
const updateToApi = (row) => ({ ...toDto(row, UPDATE_COLUMNS), visibleToClient: Boolean(row.visible_to_client) });
const taskToApi = (row) => toDto(row, TASK_COLUMNS);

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

// ---- Project updates (append-only) ------------------------------------------------------------

async function listUpdates(scope, projectId, { clientVisibleOnly = false } = {}) {
  await findOr404(scope, projectId);
  const q = getDb()('ct_project_updates as pu')
    .join('ct_users as u', 'u.id', 'pu.author_id')
    .where('pu.project_id', projectId)
    .orderBy('pu.created_at', 'desc')
    .select('pu.*', 'u.full_name as author_name');
  if (clientVisibleOnly) q.andWhere('pu.visible_to_client', true);
  return (await q).map(updateToApi);
}

async function addUpdate(req, projectId, body) {
  const db = getDb();
  const project = await findOr404(req.scope, projectId, db);
  const id = newId();
  const now = nowSql();
  const visibleToClient = Boolean(body.visibleToClient);

  await db.transaction(async (trx) => {
    const projectQ = trx('ct_projects').where({ id: projectId, organisation_id: project.organisation_id });
    if (supportsRowLock(trx)) projectQ.forUpdate();
    const locked = await projectQ.first('id');
    if (!locked) throw AppError.notFound();

    await trx('ct_project_updates').insert({
      id,
      organisation_id: project.organisation_id,
      project_id: projectId,
      author_id: req.principal.id,
      body: body.body,
      progress_percent: body.progressPercent ?? null,
      visible_to_client: visibleToClient,
      created_at: now,
    });

    if (body.progressPercent !== undefined && body.progressPercent !== null) {
      await trx('ct_projects').where({ id: projectId }).update({
        progress_percent: body.progressPercent,
        updated_at: now,
      });
    }

    await audit(req, {
      action: 'project.update_posted',
      organisationId: project.organisation_id,
      entityType: 'project',
      entityId: projectId,
      metadata: { updateId: id, progressPercent: body.progressPercent ?? null, visibleToClient },
    }, trx);
  });

  const row = await db('ct_project_updates as pu')
    .join('ct_users as u', 'u.id', 'pu.author_id')
    .where('pu.id', id)
    .first('pu.*', 'u.full_name as author_name');
  return updateToApi(row);
}

// ---- Internal project tasks (staff only) ------------------------------------------------------

function taskRow(b) {
  return compact({
    title: b.title,
    assignee_id: b.assigneeId,
    due_date: b.dueDate,
    status: b.status,
  });
}

async function listTasks(scope, projectId) {
  await findOr404(scope, projectId);
  const rows = await getDb()('ct_project_tasks as t')
    .leftJoin('ct_users as u', 'u.id', 't.assignee_id')
    .where('t.project_id', projectId)
    .orderBy([{ column: 't.due_date', order: 'asc' }, { column: 't.created_at', order: 'desc' }])
    .select('t.*', 'u.full_name as assignee_name');
  return rows.map(taskToApi);
}

async function findTaskOr404(scope, taskId) {
  const task = await getDb()('ct_project_tasks').where({ id: taskId }).first();
  if (!task) throw AppError.notFound();
  await findOr404(scope, task.project_id);
  return task;
}

async function getTaskOne(db, id) {
  const row = await db('ct_project_tasks as t')
    .leftJoin('ct_users as u', 'u.id', 't.assignee_id')
    .where('t.id', id)
    .first('t.*', 'u.full_name as assignee_name');
  return taskToApi(row);
}

async function assertStaffAssignee(db, organisationId, assigneeId) {
  if (!assigneeId) return;
  const user = await db('ct_users').where({ id: assigneeId, user_type: 'staff', status: 'active' }).first('staff_role');
  const ok = user && (['admin', 'super_admin'].includes(user.staff_role)
    || Boolean(await db('ct_staff_assignments').where({ organisation_id: organisationId, user_id: assigneeId }).first('id')));
  if (!ok) {
    throw AppError.validation([{ field: 'body.assigneeId', message: 'Must be active Beaumont staff assigned to this organisation' }]);
  }
}

async function addTask(req, projectId, body) {
  const db = getDb();
  const project = await findOr404(req.scope, projectId, db);
  await assertStaffAssignee(db, project.organisation_id, body.assigneeId);

  const id = newId();
  const now = nowSql();
  await db.transaction(async (trx) => {
    await trx('ct_project_tasks').insert({
      ...taskRow(body),
      id,
      organisation_id: project.organisation_id,
      project_id: projectId,
      status: body.status || 'open',
      created_at: now,
      updated_at: now,
    });
    await audit(req, {
      action: 'project.task_created',
      organisationId: project.organisation_id,
      entityType: 'project_task',
      entityId: id,
      metadata: { projectId, assigneeId: body.assigneeId ?? null },
    }, trx);
  });

  return getTaskOne(db, id);
}

async function updateTask(req, taskId, body) {
  const db = getDb();
  const task = await findTaskOr404(req.scope, taskId);
  if (body.assigneeId !== undefined) await assertStaffAssignee(db, task.organisation_id, body.assigneeId);

  const patch = taskRow(body);
  await db.transaction(async (trx) => {
    const q = trx('ct_project_tasks').where({ id: taskId, organisation_id: task.organisation_id });
    if (supportsRowLock(trx)) q.forUpdate();
    const locked = await q.first();
    if (!locked) throw AppError.notFound();

    await trx('ct_project_tasks').where({ id: taskId }).update({ ...patch, updated_at: nowSql() });
    await audit(req, {
      action: patch.status && patch.status !== locked.status ? 'project.task_status_changed' : 'project.task_updated',
      organisationId: task.organisation_id,
      entityType: 'project_task',
      entityId: taskId,
      metadata: { fields: Object.keys(patch), from: locked.status, to: patch.status },
    }, trx);
  });

  return getTaskOne(db, taskId);
}

async function deleteTask(req, taskId) {
  const task = await findTaskOr404(req.scope, taskId);
  await getDb().transaction(async (trx) => {
    await trx('ct_project_tasks').where({ id: taskId }).del();
    await audit(req, {
      action: 'project.task_deleted',
      organisationId: task.organisation_id,
      entityType: 'project_task',
      entityId: taskId,
      metadata: { title: task.title, projectId: task.project_id },
    }, trx);
  });
}

module.exports = {
  list,
  get,
  create,
  update,
  setMembers,
  findOr404,
  addMilestone,
  updateMilestone,
  deleteMilestone,
  listUpdates,
  addUpdate,
  listTasks,
  addTask,
  updateTask,
  deleteTask,
  COLUMNS,
};
