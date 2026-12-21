'use strict';

/**
 * Dashboard figures and per-organisation workspace summaries.
 * Every count is real and computed strictly inside the caller's scope (consultants see only
 * assigned organisations; trainers see only their own training sessions; clients see only their
 * own organisation, and client_manager only their member projects).
 *
 * All core & extension modules are implemented, so `pendingModules` has been removed.
 */

const { getDb } = require('../../../config/database');
const AppError = require('../../../core/errors/AppError');
const { applyOrgScope, assertOrgInScope } = require('../../../core/middleware/authorize');
const { todaySql, nowSql, toDto, paginate } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');
const deliverableService = require('../deliverables/deliverable.service');
const documentRepo = require('../documents/document.repository');
const actionRepo = require('../actions/action.repository');
const meetingRepo = require('../meetings/meeting.repository');
const trainingRepo = require('../training/training.repository');

const CLOSED_PROJECT = ['completed'];
const DONE_DELIVERABLE = ['approved', 'completed'];
const NEARING_COMPLETION_DAYS = 14;
const UPCOMING_DAYS = 30;
const RECENT_ACTIVITY_LIMIT = 20;

const n = (row) => Number(row?.n ?? 0);

function escapeLike(input) {
  return String(input).replace(/[!%_]/g, (c) => `!${c}`);
}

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

async function documentsAwaitingReviewCount(scope) {
  const db = getDb();
  const row = await documentRepo.visibleDocuments(scope, db)
    .where('ct_documents.visibility', 'shared')
    .whereNotNull('ct_documents.current_version_id')
    .whereExists(function reqExists() {
      this.select(db.raw('1'))
        .from('ct_document_reviews as rr')
        .whereRaw('rr.document_version_id = ct_documents.current_version_id')
        .andWhere('rr.action', 'review_requested');
    })
    .whereNotExists(function appExists() {
      this.select(db.raw('1'))
        .from('ct_document_reviews as ra')
        .whereRaw('ra.document_version_id = ct_documents.current_version_id')
        .andWhere('ra.action', 'approved');
    })
    .count({ n: '*' })
    .first();
  return n(row);
}

async function recentActivityRows(scope, limit = RECENT_ACTIVITY_LIMIT) {
  const db = getDb();
  const rows = await applyOrgScope(db('ct_audit_log as a'), scope, 'a.organisation_id')
    .whereNotNull('a.organisation_id')
    .leftJoin('ct_users as u', 'u.id', 'a.actor_user_id')
    .leftJoin('ct_organisations as o', 'o.id', 'a.organisation_id')
    .whereNotIn('a.action', ['auth.login_failed', 'auth.login_blocked'])
    .orderBy('a.created_at', 'desc')
    .orderBy('a.id', 'desc')
    .limit(limit)
    // Safe allow-list only: never expose metadata, email, password, or token columns.
    .select(
      'a.action',
      'a.entity_type',
      'a.entity_id',
      'a.organisation_id',
      'o.name as organisation_name',
      'u.full_name as actor_name',
      'a.created_at',
    );
  return rows.map((r) => toDto(r, ['action', 'entity_type', 'entity_id', 'organisation_id', 'organisation_name', 'actor_name', 'created_at']));
}

async function adminDashboard(scope, principal) {
  const db = getDb();
  const today = todaySql();
  const nearEnd = todaySql(NEARING_COMPLETION_DAYS);
  const now = nowSql();

  const projects = () => projectRepo.visibleProjects(scope, db);
  const deliverables = () => deliverableService.visibleDeliverables(scope, db).clearSelect();
  const actionsQuery = () => actionRepo.visibleActions(scope, db).whereIn('ct_actions.status', actionRepo.OPEN_STATUSES);

  const [
    orgCounts,
    activeProjects,
    nearingCompletion,
    overdue,
    awaitingClient,
    amendmentsRequired,
    documentsAwaitingReview,
    actionsOutstanding,
    actionsOverdue,
    upcomingMeetings,
    training,
    recentActivity,
  ] = await Promise.all([
    applyOrgScope(db('ct_organisations'), scope, 'id').groupBy('status').select('status').count({ n: '*' }),
    projects().whereNotIn('status', [...CLOSED_PROJECT, 'on_hold']).count({ n: '*' }).first(),
    projects().whereNotIn('status', CLOSED_PROJECT).whereBetween('expected_completion_date', [today, nearEnd]).count({ n: '*' }).first(),
    deliverables().where('ct_deliverables.due_date', '<', today).whereNotIn('ct_deliverables.status', DONE_DELIVERABLE).count({ n: '*' }).first(),
    deliverables().whereIn('ct_deliverables.status', ['submitted_for_review', 'awaiting_client_feedback']).count({ n: '*' }).first(),
    deliverables().where('ct_deliverables.status', 'amendments_required').count({ n: '*' }).first(),
    documentsAwaitingReviewCount(scope),
    actionsQuery().count({ n: '*' }).first(),
    actionsQuery().where('ct_actions.due_date', '<', today).count({ n: '*' }).first(),
    meetingRepo.visibleMeetings(scope, db).where('ct_meetings.status', 'scheduled').where('ct_meetings.starts_at', '>=', now).count({ n: '*' }).first(),
    trainingCounts(scope, principal),
    recentActivityRows(scope, RECENT_ACTIVITY_LIMIT),
  ]);

  const byStatus = Object.fromEntries(orgCounts.map((r) => [r.status, Number(r.n)]));

  return {
    clients: {
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      active: byStatus.active || 0,
      onboarding: byStatus.onboarding || 0,
      onHold: byStatus.on_hold || 0,
      completed: byStatus.completed || 0,
      archived: byStatus.archived || 0,
    },
    projects: {
      active: n(activeProjects),
      nearingCompletion: n(nearingCompletion),
      nearingCompletionDays: NEARING_COMPLETION_DAYS,
    },
    deliverables: {
      overdue: n(overdue),
      awaitingClientFeedback: n(awaitingClient),
      amendmentsRequired: n(amendmentsRequired),
    },
    documents: {
      awaitingReview: documentsAwaitingReview,
    },
    actions: {
      outstanding: n(actionsOutstanding),
      overdue: n(actionsOverdue),
    },
    meetings: {
      upcoming: n(upcomingMeetings),
    },
    training,
    recentActivity,
  };
}

async function workspaceSummary(scope, principal, organisationId) {
  assertOrgInScope(scope, organisationId);
  const db = getDb();
  const org = await db('ct_organisations')
    .where({ id: organisationId })
    .first('id', 'name', 'account_reference', 'status', 'start_date', 'end_date', 'assigned_consultant_id');
  if (!org) throw AppError.notFound();

  const orgScope = { all: false, organisationIds: [organisationId] };
  const today = todaySql();
  const nearEnd = todaySql(NEARING_COMPLETION_DAYS);
  const now = nowSql();

  const projects = () => projectRepo.visibleProjects(orgScope, db);
  const deliverables = () => deliverableService.visibleDeliverables(orgScope, db).clearSelect();
  const actionsQuery = () => actionRepo.visibleActions(orgScope, db).whereIn('ct_actions.status', actionRepo.OPEN_STATUSES);

  const [
    projTotal,
    projActive,
    projCompleted,
    projNearing,
    delTotal,
    delOverdue,
    delAwaiting,
    delAmendments,
    docsTotal,
    docsAwaitingReview,
    actionsOutstanding,
    actionsOverdue,
    upcomingMeetings,
    training,
    recentActivity,
  ] = await Promise.all([
    projects().count({ n: '*' }).first(),
    projects().whereNotIn('status', [...CLOSED_PROJECT, 'on_hold']).count({ n: '*' }).first(),
    projects().where('status', 'completed').count({ n: '*' }).first(),
    projects().whereNotIn('status', CLOSED_PROJECT).whereBetween('expected_completion_date', [today, nearEnd]).count({ n: '*' }).first(),
    deliverables().count({ n: '*' }).first(),
    deliverables().where('ct_deliverables.due_date', '<', today).whereNotIn('ct_deliverables.status', DONE_DELIVERABLE).count({ n: '*' }).first(),
    deliverables().whereIn('ct_deliverables.status', ['submitted_for_review', 'awaiting_client_feedback']).count({ n: '*' }).first(),
    deliverables().where('ct_deliverables.status', 'amendments_required').count({ n: '*' }).first(),
    documentRepo.visibleDocuments(orgScope, db).count({ n: '*' }).first(),
    documentsAwaitingReviewCount(orgScope),
    actionsQuery().count({ n: '*' }).first(),
    actionsQuery().where('ct_actions.due_date', '<', today).count({ n: '*' }).first(),
    meetingRepo.visibleMeetings(orgScope, db).where('ct_meetings.status', 'scheduled').where('ct_meetings.starts_at', '>=', now).count({ n: '*' }).first(),
    trainingCounts(orgScope, principal),
    recentActivityRows(orgScope, 10),
  ]);

  return {
    organisation: toDto(org, ['id', 'name', 'account_reference', 'status', 'start_date', 'end_date', 'assigned_consultant_id']),
    projects: {
      total: n(projTotal),
      active: n(projActive),
      completed: n(projCompleted),
      nearingCompletion: n(projNearing),
    },
    deliverables: {
      total: n(delTotal),
      overdue: n(delOverdue),
      awaitingClientFeedback: n(delAwaiting),
      amendmentsRequired: n(delAmendments),
    },
    documents: {
      total: n(docsTotal),
      awaitingReview: docsAwaitingReview,
    },
    actions: {
      outstanding: n(actionsOutstanding),
      overdue: n(actionsOverdue),
    },
    meetings: {
      upcoming: n(upcomingMeetings),
    },
    training,
    recentActivity,
  };
}

async function searchClients(scope, principal, { q, status, page, pageSize }) {
  const db = getDb();
  const query = applyOrgScope(db('ct_organisations'), scope, 'id').select('id');
  if (status) query.where('status', status);
  if (q) {
    const pattern = `%${escapeLike(q.toLowerCase())}%`;
    query.where((w) => w
      .whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [pattern])
      .orWhereRaw("LOWER(account_reference) LIKE ? ESCAPE '!'", [pattern]));
  }
  const { rows, meta } = await paginate(query, { page, pageSize }, [{ column: 'name', order: 'asc' }, { column: 'id', order: 'asc' }]);
  const summaries = await Promise.all(rows.map((r) => workspaceSummary(scope, principal, r.id)));
  return { data: summaries, meta };
}

async function clientDashboard(principal, scope) {
  const db = getDb();
  const org = await db('ct_organisations').where({ id: principal.organisationId }).first('id', 'name', 'status', 'logo_document_id');
  const today = todaySql();
  const now = nowSql();

  const actionsQuery = () => actionRepo.visibleActions(scope, db).whereIn('ct_actions.status', actionRepo.OPEN_STATUSES);

  const [
    projects,
    awaitingYou,
    upcoming,
    documentsAwaitingReview,
    actionsOutstanding,
    actionsOverdue,
    upcomingMeetings,
    training,
  ] = await Promise.all([
    projectRepo.visibleProjects(scope, db)
      .whereNot('status', 'completed')
      .orderBy('expected_completion_date', 'asc')
      .limit(10)
      .select('id', 'title', 'status', 'progress_percent', 'expected_completion_date'),
    deliverableService.visibleDeliverables(scope, db)
      .whereIn('ct_deliverables.status', ['submitted_for_review', 'awaiting_client_feedback'])
      .orderBy('ct_deliverables.due_date', 'asc')
      .limit(10),
    deliverableService.visibleDeliverables(scope, db)
      .whereBetween('ct_deliverables.due_date', [today, todaySql(UPCOMING_DAYS)])
      .whereNotIn('ct_deliverables.status', DONE_DELIVERABLE)
      .orderBy('ct_deliverables.due_date', 'asc')
      .limit(10),
    documentsAwaitingReviewCount(scope),
    actionsQuery().count({ n: '*' }).first(),
    actionsQuery().where('ct_actions.due_date', '<', today).count({ n: '*' }).first(),
    meetingRepo.visibleMeetings(scope, db).where('ct_meetings.status', 'scheduled').where('ct_meetings.starts_at', '>=', now).count({ n: '*' }).first(),
    trainingCounts(scope, principal),
  ]);

  const deliverableDto = (d) => toDto(d, ['id', 'title', 'project_id', 'project_title', 'status', 'due_date']);
  return {
    welcomeName: principal.fullName,
    organisation: org ? { id: org.id, name: org.name, status: org.status, logoDocumentId: org.logo_document_id } : null,
    activeProjects: projects.map((p) => toDto(p, ['id', 'title', 'status', 'progress_percent', 'expected_completion_date'])),
    deliverablesAwaitingYourReview: awaitingYou.map(deliverableDto),
    upcomingDeadlines: upcoming.map(deliverableDto),
    upcomingDeadlinesDays: UPCOMING_DAYS,
    documents: { awaitingReview: documentsAwaitingReview },
    actions: { outstanding: n(actionsOutstanding), overdue: n(actionsOverdue) },
    meetings: { upcoming: n(upcomingMeetings) },
    training,
    generatedAt: new Date().toISOString(),
  };
}

module.exports = {
  RECENT_ACTIVITY_LIMIT,
  adminDashboard,
  clientDashboard,
  workspaceSummary,
  searchClients,
};
