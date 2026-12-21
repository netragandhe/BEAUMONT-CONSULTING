'use strict';

/**
 * Dashboard figures. Every count is computed inside the caller's scope, so a consultant's dashboard
 * covers only their assigned organisations and a client's covers only their own (and, for client
 * managers, only their projects).
 *
 * Sections owned by later modules (documents, notifications) are listed in
 * `pendingModules` rather than returned as fake zeros.
 */

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { todaySql, nowSql, toDto } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');
const deliverableService = require('../deliverables/deliverable.service');
const actionRepo = require('../actions/action.repository');
const meetingRepo = require('../meetings/meeting.repository');
const trainingRepo = require('../training/training.repository');

const PENDING_MODULES = ['documents', 'notifications'];
const CLOSED_PROJECT = ['completed'];
const DONE_DELIVERABLE = ['approved', 'completed'];
const NEARING_COMPLETION_DAYS = 14;
const UPCOMING_DAYS = 30;

const n = (row) => Number(row?.n ?? 0);

async function trainingCounts(scope, principal) {
  const bookings = () => trainingRepo.visibleBookings(scope, principal);
  const bookingIds = bookings().select('ct_training_bookings.id');
  const [totalBookings, attended, certificatesIssued] = await Promise.all([
    bookings().where('ct_training_bookings.status', 'booked').count({ n: '*' }).first(),
    getDb()('ct_attendance').whereIn('booking_id', bookingIds).andWhere('attended', true).count({ n: '*' }).first(),
    getDb()('ct_certificates').whereIn('booking_id', bookingIds).count({ n: '*' }).first(),
  ]);
  return {
    bookings: n(totalBookings),
    attended: n(attended),
    certificatesIssued: n(certificatesIssued),
  };
}

async function adminDashboard(scope, principal) {
  const db = getDb();
  const orgs = applyOrgScope(db('ct_organisations'), scope, 'id');
  const orgCounts = await orgs.clone().groupBy('status').select('status').count({ n: '*' });
  const byStatus = Object.fromEntries(orgCounts.map((r) => [r.status, Number(r.n)]));

  const projects = projectRepo.visibleProjects(scope);
  const activeProjects = await projects.clone().whereNotIn('status', [...CLOSED_PROJECT, 'on_hold']).count({ n: '*' }).first();
  const nearingCompletion = await projects.clone()
    .whereNotIn('status', CLOSED_PROJECT)
    .whereBetween('expected_completion_date', [todaySql(), todaySql(NEARING_COMPLETION_DAYS)])
    .count({ n: '*' }).first();

  const deliverables = () => deliverableService.visibleDeliverables(scope).clearSelect();
  const overdue = await deliverables()
    .where('ct_deliverables.due_date', '<', todaySql())
    .whereNotIn('ct_deliverables.status', DONE_DELIVERABLE)
    .count({ n: '*' }).first();
  const awaitingClient = await deliverables()
    .whereIn('ct_deliverables.status', ['submitted_for_review', 'awaiting_client_feedback'])
    .count({ n: '*' }).first();
  const amendmentsRequired = await deliverables()
    .where('ct_deliverables.status', 'amendments_required')
    .count({ n: '*' }).first();

  const actionsQuery = () => actionRepo.visibleActions(scope).whereIn('ct_actions.status', actionRepo.OPEN_STATUSES);
  const actionsOutstanding = await actionsQuery().count({ n: '*' }).first();
  const actionsOverdue = await actionsQuery().where('ct_actions.due_date', '<', todaySql()).count({ n: '*' }).first();
  const upcomingMeetings = await meetingRepo.visibleMeetings(scope)
    .where('ct_meetings.status', 'scheduled')
    .where('ct_meetings.starts_at', '>=', nowSql())
    .count({ n: '*' }).first();
  const training = await trainingCounts(scope, principal);

  const recent = await applyOrgScope(db('ct_audit_log as a'), scope, 'a.organisation_id')
    .whereNotNull('a.organisation_id')
    .leftJoin('ct_users as u', 'u.id', 'a.actor_user_id')
    .leftJoin('ct_organisations as o', 'o.id', 'a.organisation_id')
    .whereNotIn('a.action', ['auth.login_failed', 'auth.login_blocked'])
    .orderBy('a.created_at', 'desc')
    .limit(15)
    .select('a.action', 'a.entity_type', 'a.entity_id', 'a.organisation_id', 'o.name as organisation_name',
      'u.full_name as actor_name', 'a.created_at');

  return {
    clients: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      active: byStatus.active || 0,
      onboarding: byStatus.onboarding || 0,
      onHold: byStatus.on_hold || 0,
      completed: byStatus.completed || 0,
      archived: byStatus.archived || 0,
    },
    projects: { active: n(activeProjects), nearingCompletion: n(nearingCompletion), nearingCompletionDays: NEARING_COMPLETION_DAYS },
    deliverables: { overdue: n(overdue), awaitingClientFeedback: n(awaitingClient), amendmentsRequired: n(amendmentsRequired) },
    actions: { outstanding: n(actionsOutstanding), overdue: n(actionsOverdue) },
    meetings: { upcoming: n(upcomingMeetings) },
    training,
    recentActivity: recent.map((r) => toDto(r, ['action', 'entity_type', 'entity_id', 'organisation_id', 'organisation_name', 'actor_name', 'created_at'])),
    pendingModules: PENDING_MODULES,
  };
}

async function clientDashboard(principal, scope) {
  const db = getDb();
  const org = await db('ct_organisations').where({ id: principal.organisationId }).first('id', 'name', 'status', 'logo_document_id');

  const projects = await projectRepo.visibleProjects(scope)
    .whereNot('status', 'completed')
    .orderBy('expected_completion_date', 'asc')
    .limit(10)
    .select('id', 'title', 'status', 'progress_percent', 'expected_completion_date');

  const deliverables = () => deliverableService.visibleDeliverables(scope);
  const awaitingYou = await deliverables()
    .whereIn('ct_deliverables.status', ['submitted_for_review', 'awaiting_client_feedback'])
    .orderBy('ct_deliverables.due_date', 'asc')
    .limit(10);
  const upcoming = await deliverables()
    .whereBetween('ct_deliverables.due_date', [todaySql(), todaySql(UPCOMING_DAYS)])
    .whereNotIn('ct_deliverables.status', DONE_DELIVERABLE)
    .orderBy('ct_deliverables.due_date', 'asc')
    .limit(10);

  const actionsQuery = () => actionRepo.visibleActions(scope).whereIn('ct_actions.status', actionRepo.OPEN_STATUSES);
  const actionsOutstanding = await actionsQuery().count({ n: '*' }).first();
  const actionsOverdue = await actionsQuery().where('ct_actions.due_date', '<', todaySql()).count({ n: '*' }).first();
  const upcomingMeetings = await meetingRepo.visibleMeetings(scope)
    .where('ct_meetings.status', 'scheduled')
    .where('ct_meetings.starts_at', '>=', nowSql())
    .count({ n: '*' }).first();
  const training = await trainingCounts(scope, principal);

  const deliverableDto = (d) => toDto(d, ['id', 'title', 'project_id', 'project_title', 'status', 'due_date']);
  return {
    welcomeName: principal.fullName,
    organisation: org ? { id: org.id, name: org.name, status: org.status, logoDocumentId: org.logo_document_id } : null,
    activeProjects: projects.map((p) => toDto(p, ['id', 'title', 'status', 'progress_percent', 'expected_completion_date'])),
    deliverablesAwaitingYourReview: awaitingYou.map(deliverableDto),
    upcomingDeadlines: upcoming.map(deliverableDto),
    upcomingDeadlinesDays: UPCOMING_DAYS,
    actions: { outstanding: n(actionsOutstanding), overdue: n(actionsOverdue) },
    meetings: { upcoming: n(upcomingMeetings) },
    training,
    pendingModules: PENDING_MODULES,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = { adminDashboard, clientDashboard };
