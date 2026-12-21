'use strict';

/**
 * Tenant-scoped report queries (MySQL ONLY_FULL_GROUP_BY + UTC + SQLite compatible).
 *
 * Every query applies organisation scope (and project membership for client_manager,
 * and trainer_id for trainers on training reports).
 */

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { todaySql, toIso } = require('../../../core/utils');
const projectRepo = require('../projects/project.repository');
const actionRepo = require('../actions/action.repository');
const trainingRepo = require('../training/training.repository');

const DONE_DELIVERABLE = ['approved', 'completed'];
const OPEN_ACTION = ['open', 'in_progress'];
const MAX_EXPORT_ROWS = 10000;

const startUtc = (d) => `${d} 00:00:00.000`;
const endUtc = (d) => `${d} 23:59:59.999`;

function buildReportQuery(type, scope, principal, { organisationId, from, to }, db = getDb()) {
  const today = todaySql();

  if (type === 'project-progress') {
    const allowedProjects = projectRepo.visibleProjects(scope, db);
    const q = allowedProjects
      .join('ct_organisations as o', 'o.id', 'ct_projects.organisation_id')
      .leftJoin('ct_users as c', 'c.id', 'ct_projects.consultant_id')
      .select(
        'ct_projects.id',
        'ct_projects.organisation_id',
        'o.name as organisation_name',
        'ct_projects.title as project_title',
        'c.full_name as consultant_name',
        'ct_projects.status',
        'ct_projects.progress_percent',
        'ct_projects.start_date',
        'ct_projects.expected_completion_date',
        'ct_projects.completed_date',
        db.raw('(SELECT COUNT(*) FROM ct_deliverables d WHERE d.project_id = ct_projects.id) as deliverables_total'),
        db.raw("(SELECT COUNT(*) FROM ct_deliverables d WHERE d.project_id = ct_projects.id AND d.status IN ('approved', 'completed')) as deliverables_completed"),
        db.raw(
          "(SELECT COUNT(*) FROM ct_deliverables d WHERE d.project_id = ct_projects.id AND d.due_date < ? AND d.status NOT IN ('approved', 'completed')) as deliverables_overdue",
          [today],
        ),
      );
    if (organisationId) q.where('ct_projects.organisation_id', organisationId);
    if (from) q.where('ct_projects.created_at', '>=', startUtc(from));
    if (to) q.where('ct_projects.created_at', '<=', endUtc(to));
    return {
      query: q,
      orderBy: [{ column: 'o.name', order: 'asc' }, { column: 'ct_projects.title', order: 'asc' }, { column: 'ct_projects.id', order: 'asc' }],
      mapRow: (r) => ({
        organisationId: r.organisation_id,
        organisationName: r.organisation_name,
        projectTitle: r.project_title,
        consultantName: r.consultant_name || '',
        status: r.status,
        progressPercent: Number(r.progress_percent ?? 0),
        startDate: r.start_date || '',
        expectedCompletionDate: r.expected_completion_date || '',
        completedDate: r.completed_date || '',
        deliverablesTotal: Number(r.deliverables_total ?? 0),
        deliverablesCompleted: Number(r.deliverables_completed ?? 0),
        deliverablesOverdue: Number(r.deliverables_overdue ?? 0),
      }),
    };
  }

  if (type === 'consultancy-completion') {
    const q = applyOrgScope(db('ct_organisations as o'), scope, 'o.id')
      .leftJoin('ct_projects as p', function joinVisibleProjects() {
        this.on('p.organisation_id', '=', 'o.id');
        if (scope.restrictToProjectMembership) {
          this.andOn(db.raw('p.id IN (SELECT project_id FROM ct_project_members WHERE user_id = ?)', [scope.clientUserId]));
        }
      })
      // Explicit GROUP BY includes every non-aggregated selected column for ONLY_FULL_GROUP_BY.
      .groupBy('o.id', 'o.name', 'o.account_reference', 'o.status', 'o.start_date', 'o.end_date')
      .select(
        'o.id as organisation_id',
        'o.name as organisation_name',
        'o.account_reference',
        'o.status as organisation_status',
        'o.start_date',
        'o.end_date',
        db.raw('COUNT(p.id) as projects_total'),
        db.raw("SUM(CASE WHEN p.status = 'completed' THEN 1 ELSE 0 END) as projects_completed"),
        db.raw("SUM(CASE WHEN p.status IN ('in_progress', 'onboarding', 'awaiting_client_information', 'awaiting_beaumont_review', 'awaiting_client_approval') THEN 1 ELSE 0 END) as projects_active"),
        db.raw('COALESCE(AVG(p.progress_percent), 0) as avg_progress_percent'),
      );
    if (organisationId) q.where('o.id', organisationId);
    if (from) q.where('o.created_at', '>=', startUtc(from));
    if (to) q.where('o.created_at', '<=', endUtc(to));
    return {
      query: q,
      orderBy: [{ column: 'o.name', order: 'asc' }, { column: 'o.id', order: 'asc' }],
      mapRow: (r) => {
        const total = Number(r.projects_total ?? 0);
        const completed = Number(r.projects_completed ?? 0);
        return {
          organisationId: r.organisation_id,
          organisationName: r.organisation_name,
          accountReference: r.account_reference,
          organisationStatus: r.organisation_status,
          startDate: r.start_date || '',
          endDate: r.end_date || '',
          projectsTotal: total,
          projectsActive: Number(r.projects_active ?? 0),
          projectsCompleted: completed,
          avgProgressPercent: Math.round(Number(r.avg_progress_percent ?? 0)),
          completionPercent: total ? Math.round((completed / total) * 100) : 0,
        };
      },
    };
  }

  if (type === 'deliverables') {
    const visibleProjectIds = projectRepo.visibleProjects(scope, db).select('ct_projects.id');
    const q = db('ct_deliverables as d')
      .whereIn('d.project_id', visibleProjectIds)
      .join('ct_organisations as o', 'o.id', 'd.organisation_id')
      .join('ct_projects as p', 'p.id', 'd.project_id')
      .leftJoin('ct_users as c', 'c.id', 'd.consultant_id')
      .select(
        'd.id',
        'd.organisation_id',
        'o.name as organisation_name',
        'p.title as project_title',
        'd.title as deliverable_title',
        'c.full_name as consultant_name',
        'd.status',
        'd.due_date',
        'd.completed_date',
      );
    if (organisationId) q.where('d.organisation_id', organisationId);
    if (from) q.where('d.due_date', '>=', from);
    if (to) q.where('d.due_date', '<=', to);
    return {
      query: q,
      orderBy: [{ column: 'd.due_date', order: 'asc' }, { column: 'd.id', order: 'asc' }],
      mapRow: (r) => ({
        organisationId: r.organisation_id,
        organisationName: r.organisation_name,
        projectTitle: r.project_title,
        deliverableTitle: r.deliverable_title,
        consultantName: r.consultant_name || '',
        status: r.status,
        dueDate: r.due_date || '',
        completedDate: r.completed_date || '',
        isOverdue: Boolean(r.due_date && r.due_date < today && !DONE_DELIVERABLE.includes(r.status)),
      }),
    };
  }

  if (type === 'outstanding-actions') {
    const q = actionRepo.visibleActions(scope, db)
      .join('ct_organisations as o', 'o.id', 'ct_actions.organisation_id')
      .leftJoin('ct_projects as p', 'p.id', 'ct_actions.project_id')
      .leftJoin('ct_users as ru', 'ru.id', 'ct_actions.responsible_user_id')
      .whereIn('ct_actions.status', OPEN_ACTION)
      .select(
        'ct_actions.id',
        'ct_actions.organisation_id',
        'o.name as organisation_name',
        'p.title as project_title',
        'ct_actions.title as action_title',
        'ru.full_name as responsible_user_name',
        'ct_actions.status',
        'ct_actions.due_date',
      );
    if (organisationId) q.where('ct_actions.organisation_id', organisationId);
    if (from) q.where('ct_actions.due_date', '>=', from);
    if (to) q.where('ct_actions.due_date', '<=', to);
    return {
      query: q,
      orderBy: [{ column: 'ct_actions.due_date', order: 'asc' }, { column: 'ct_actions.id', order: 'asc' }],
      mapRow: (r) => ({
        organisationId: r.organisation_id,
        organisationName: r.organisation_name,
        projectTitle: r.project_title || '',
        actionTitle: r.action_title,
        responsibleUserName: r.responsible_user_name || '',
        status: r.status,
        dueDate: r.due_date || '',
        isOverdue: Boolean(r.due_date && r.due_date < today),
      }),
    };
  }

  if (type === 'training-attendance') {
    const q = trainingRepo.visibleBookings(scope, principal, db)
      .join('ct_organisations as o', 'o.id', 'ct_training_bookings.organisation_id')
      .join('ct_training_sessions as s', 's.id', 'ct_training_bookings.session_id')
      .join('ct_courses as co', 'co.id', 's.course_id')
      .leftJoin('ct_users as u', 'u.id', 'ct_training_bookings.user_id')
      .leftJoin('ct_users as tr', 'tr.id', 's.trainer_id')
      .leftJoin('ct_attendance as a', 'a.booking_id', 'ct_training_bookings.id')
      .select(
        'ct_training_bookings.id',
        'ct_training_bookings.organisation_id',
        'o.name as organisation_name',
        'co.title as course_title',
        's.starts_at',
        'tr.full_name as trainer_name',
        'u.full_name as user_full_name',
        'u.email as user_email',
        'ct_training_bookings.attendee_name',
        'ct_training_bookings.attendee_email',
        'ct_training_bookings.status as booking_status',
        'a.attended',
        'a.recorded_at',
      );
    if (organisationId) q.where('ct_training_bookings.organisation_id', organisationId);
    if (from) q.where('s.starts_at', '>=', startUtc(from));
    if (to) q.where('s.starts_at', '<=', endUtc(to));
    return {
      query: q,
      orderBy: [{ column: 's.starts_at', order: 'desc' }, { column: 'ct_training_bookings.id', order: 'asc' }],
      mapRow: (r) => ({
        organisationId: r.organisation_id,
        organisationName: r.organisation_name,
        courseTitle: r.course_title,
        sessionStartsAt: toIso(r.starts_at) || '',
        trainerName: r.trainer_name || '',
        attendeeName: r.user_full_name || r.attendee_name || '',
        attendeeEmail: r.user_email || r.attendee_email || '',
        bookingStatus: r.booking_status,
        attended: r.attended === null || r.attended === undefined ? 'Pending' : (r.attended ? 'Yes' : 'No'),
        recordedAt: toIso(r.recorded_at) || '',
      }),
    };
  }

  if (type === 'training-certificates') {
    const allowedBookingIds = trainingRepo.visibleBookings(scope, principal, db).select('ct_training_bookings.id');
    const q = db('ct_certificates as c')
      .whereIn('c.booking_id', allowedBookingIds)
      .join('ct_training_bookings as b', 'b.id', 'c.booking_id')
      .join('ct_training_sessions as s', 's.id', 'b.session_id')
      .join('ct_courses as co', 'co.id', 's.course_id')
      .join('ct_organisations as o', 'o.id', 'c.organisation_id')
      .leftJoin('ct_users as u', 'u.id', 'b.user_id')
      .select(
        'c.id',
        'c.organisation_id',
        'o.name as organisation_name',
        'c.certificate_number',
        'co.title as course_title',
        's.starts_at',
        'c.issued_at',
        'u.full_name as user_full_name',
        'u.email as user_email',
        'b.attendee_name',
        'b.attendee_email',
      );
    if (organisationId) q.where('c.organisation_id', organisationId);
    if (from) q.where('c.issued_at', '>=', startUtc(from));
    if (to) q.where('c.issued_at', '<=', endUtc(to));
    return {
      query: q,
      orderBy: [{ column: 'c.issued_at', order: 'desc' }, { column: 'c.id', order: 'asc' }],
      mapRow: (r) => ({
        organisationId: r.organisation_id,
        organisationName: r.organisation_name,
        certificateNumber: r.certificate_number,
        courseTitle: r.course_title,
        sessionStartsAt: toIso(r.starts_at) || '',
        attendeeName: r.user_full_name || r.attendee_name || '',
        attendeeEmail: r.user_email || r.attendee_email || '',
        issuedAt: toIso(r.issued_at) || '',
      }),
    };
  }

  // client-activity (staff only — enforced in service/routes)
  const q = applyOrgScope(db('ct_audit_log as a'), scope, 'a.organisation_id')
    .whereNotNull('a.organisation_id')
    .join('ct_organisations as o', 'o.id', 'a.organisation_id')
    .leftJoin('ct_users as u', 'u.id', 'a.actor_user_id')
    .select(
      'a.id',
      'a.organisation_id',
      'o.name as organisation_name',
      'u.full_name as actor_name',
      'u.email as actor_email',
      'a.action',
      'a.entity_type',
      'a.entity_id',
      'a.ip_address',
      'a.created_at',
    );
  if (organisationId) q.where('a.organisation_id', organisationId);
  if (from) q.where('a.created_at', '>=', startUtc(from));
  if (to) q.where('a.created_at', '<=', endUtc(to));
  return {
    query: q,
    orderBy: [{ column: 'a.created_at', order: 'desc' }, { column: 'a.id', order: 'desc' }],
    mapRow: (r) => ({
      organisationId: r.organisation_id,
      organisationName: r.organisation_name,
      createdAt: toIso(r.created_at) || '',
      actorName: r.actor_name || '',
      actorEmail: r.actor_email || '',
      action: r.action,
      entityType: r.entity_type || '',
      entityId: r.entity_id || '',
      ipAddress: r.ip_address || '',
    }),
  };
}

async function fetchPaginated({ query, orderBy, mapRow }, { page, pageSize }) {
  // Wrap in derived subquery so COUNT(*) works reliably for both flat and GROUP BY queries on MySQL ONLY_FULL_GROUP_BY.
  const db = getDb();
  const countRow = await db.from(query.clone().as('report_sub')).count({ total: '*' }).first();
  const total = Number(countRow?.total ?? 0);
  const rows = await query.clone().orderBy(orderBy).limit(pageSize).offset((page - 1) * pageSize);
  return { rows: rows.map(mapRow), total };
}

async function fetchAllForExport({ query, orderBy, mapRow }, limit = MAX_EXPORT_ROWS) {
  const rows = await query.clone().orderBy(orderBy).limit(limit);
  return rows.map(mapRow);
}

module.exports = {
  MAX_EXPORT_ROWS,
  buildReportQuery,
  fetchPaginated,
  fetchAllForExport,
};
