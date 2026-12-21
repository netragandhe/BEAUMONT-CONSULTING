'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate, nowSql } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');
const documentRepo = require('../documents/document.repository');
const actionRepo = require('../actions/action.repository');

const T = 'ct_meetings';
const ATT = 'ct_meeting_attendees';

/**
 * Meetings visible to the caller:
 *  - organisation scope enforced on every query
 *  - client_manager sees ONLY meetings on their member projects (excludes project_id IS NULL)
 */
function visibleMeetings(scope, db = getDb()) {
  const q = applyOrgScope(db(T), scope, `${T}.organisation_id`);
  if (scope.restrictToProjectMembership) {
    const allowedProjects = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
    q.whereIn(`${T}.project_id`, allowedProjects);
  }
  return q;
}

function withJoins(q) {
  return q
    .join('ct_organisations as o', 'o.id', `${T}.organisation_id`)
    .leftJoin('ct_projects as p', 'p.id', `${T}.project_id`)
    .leftJoin('ct_users as c', 'c.id', `${T}.created_by`)
    .select(
      `${T}.id`,
      `${T}.organisation_id`,
      'o.name as organisation_name',
      `${T}.project_id`,
      'p.title as project_title',
      `${T}.title`,
      `${T}.starts_at`,
      `${T}.ends_at`,
      `${T}.location_or_link`,
      `${T}.agenda_document_id`,
      `${T}.minutes`,
      `${T}.decisions`,
      `${T}.follow_up_date`,
      `${T}.status`,
      `${T}.created_by`,
      'c.full_name as created_by_name',
      `${T}.created_at`,
      `${T}.updated_at`,
    );
}

async function list(scope, { page, pageSize, organisationId, projectId, status, upcoming }) {
  const q = withJoins(visibleMeetings(scope));
  if (organisationId) q.where(`${T}.organisation_id`, organisationId);
  if (projectId) q.where(`${T}.project_id`, projectId);
  if (status) q.where(`${T}.status`, status);
  if (upcoming === true) {
    q.where(`${T}.status`, 'scheduled').where(`${T}.starts_at`, '>=', nowSql());
  }
  if (upcoming === false) {
    q.where((w) => w.whereNot(`${T}.status`, 'scheduled').orWhere(`${T}.starts_at`, '<', nowSql()));
  }
  return paginate(q, { page, pageSize }, [{ column: `${T}.starts_at`, order: 'asc' }]);
}

function findVisible(scope, id, db = getDb()) {
  return withJoins(visibleMeetings(scope, db)).where(`${T}.id`, id).first();
}

function attendees(meetingId, db = getDb()) {
  return db(`${ATT} as ma`)
    .join('ct_users as u', 'u.id', 'ma.user_id')
    .where('ma.meeting_id', meetingId)
    .orderBy('u.full_name', 'asc')
    .select('ma.user_id', 'u.full_name', 'u.email', 'u.user_type', 'ma.attended');
}

function agendaDocument(scope, agendaDocumentId, db = getDb()) {
  if (!agendaDocumentId) return null;
  return documentRepo.visibleDocuments(scope, db)
    .where('ct_documents.id', agendaDocumentId)
    .first(
      'ct_documents.id',
      'ct_documents.title',
      'ct_documents.visibility',
      'ct_documents.current_version_id',
      'ct_documents.current_version_number',
    );
}

function actionsForMeeting(scope, meetingId, db = getDb()) {
  return actionRepo.visibleActions(scope, db)
    .where('ct_actions.meeting_id', meetingId)
    .orderBy('ct_actions.due_date', 'asc')
    .select('ct_actions.id', 'ct_actions.title', 'ct_actions.status', 'ct_actions.due_date', 'ct_actions.responsible_user_id');
}

const insert = (trx, row) => trx(T).insert(row);
const update = (trx, id, patch) => trx(T).where({ id }).update(patch);

async function replaceAttendees(trx, meetingId, rows) {
  await trx(ATT).where({ meeting_id: meetingId }).del();
  if (!rows.length) return;
  await trx(ATT).insert(rows.map((r) => ({
    meeting_id: meetingId,
    user_id: r.userId,
    attended: Boolean(r.attended),
  })));
}

module.exports = {
  visibleMeetings,
  list,
  findVisible,
  attendees,
  agendaDocument,
  actionsForMeeting,
  insert,
  update,
  replaceAttendees,
};
