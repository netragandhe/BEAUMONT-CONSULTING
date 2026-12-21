'use strict';

const { getDb } = require('../../../config/database');
const { applyOrgScope } = require('../../../core/middleware/authorize');
const { paginate } = require('../../../core/utils');
const documentRepo = require('../documents/document.repository');

const COURSES = 'ct_courses';
const SESSIONS = 'ct_training_sessions';
const MATERIALS = 'ct_session_materials';
const BOOKINGS = 'ct_training_bookings';
const ATTENDANCE = 'ct_attendance';
const CERTIFICATES = 'ct_certificates';

function escapeLike(input) {
  return input.replace(/[!%_]/g, (c) => `!${c}`);
}

/**
 * Sessions visible to the caller:
 *  - organisation scope enforced on every query
 *  - trainers see ONLY sessions assigned to them (trainer_id = principal.id)
 */
function visibleSessions(scope, principal, db = getDb()) {
  const q = applyOrgScope(db(SESSIONS), scope, `${SESSIONS}.organisation_id`);
  if (principal?.userType === 'staff' && principal.staffRole === 'trainer') {
    q.where(`${SESSIONS}.trainer_id`, principal.id);
  }
  return q;
}

function visibleBookings(scope, principal, db = getDb()) {
  const allowedSessionIds = visibleSessions(scope, principal, db).select(`${SESSIONS}.id`);
  return applyOrgScope(db(BOOKINGS), scope, `${BOOKINGS}.organisation_id`)
    .whereIn(`${BOOKINGS}.session_id`, allowedSessionIds);
}

async function listCourses({ page, pageSize, status, category, search }, { activeOnly = false } = {}) {
  const q = getDb()(COURSES).select('*');
  if (activeOnly) q.where('status', 'active');
  else if (status) q.where('status', status);
  if (category) q.where('category', category);
  if (search) q.whereRaw("LOWER(title) LIKE ? ESCAPE '!'", [`%${escapeLike(search.toLowerCase())}%`]);
  return paginate(q, { page, pageSize }, [{ column: 'title', order: 'asc' }]);
}

function sessionWithJoins(q) {
  return q
    .join('ct_organisations as o', 'o.id', `${SESSIONS}.organisation_id`)
    .join(`${COURSES} as co`, 'co.id', `${SESSIONS}.course_id`)
    .leftJoin('ct_users as tr', 'tr.id', `${SESSIONS}.trainer_id`)
    .select(
      `${SESSIONS}.*`,
      'o.name as organisation_name',
      'co.title as course_title',
      'co.category as course_category',
      'co.duration_minutes',
      'tr.full_name as trainer_name',
    );
}

async function listSessions(scope, principal, { page, pageSize, organisationId, courseId, status }) {
  const q = sessionWithJoins(visibleSessions(scope, principal));
  if (organisationId) q.where(`${SESSIONS}.organisation_id`, organisationId);
  if (courseId) q.where(`${SESSIONS}.course_id`, courseId);
  if (status) q.where(`${SESSIONS}.status`, status);
  return paginate(q, { page, pageSize }, [{ column: `${SESSIONS}.starts_at`, order: 'asc' }]);
}

function findVisibleSession(scope, principal, sessionId, db = getDb()) {
  return sessionWithJoins(visibleSessions(scope, principal, db)).where(`${SESSIONS}.id`, sessionId).first();
}

function listMaterials(scope, sessionId, db = getDb()) {
  return documentRepo.visibleDocuments(scope, db)
    .join(`${MATERIALS} as sm`, 'sm.document_id', 'ct_documents.id')
    .where('sm.session_id', sessionId)
    .orderBy('ct_documents.title', 'asc')
    .select(
      'ct_documents.id',
      'ct_documents.title',
      'ct_documents.visibility',
      'ct_documents.current_version_id',
      'ct_documents.current_version_number',
    );
}

function listBookingsForSession(sessionId, db = getDb()) {
  return db(`${BOOKINGS} as b`)
    .leftJoin('ct_users as u', 'u.id', 'b.user_id')
    .leftJoin(`${ATTENDANCE} as a`, 'a.booking_id', 'b.id')
    .leftJoin(`${CERTIFICATES} as c`, 'c.booking_id', 'b.id')
    .where('b.session_id', sessionId)
    .orderBy('b.created_at', 'asc')
    .select(
      'b.id',
      'b.organisation_id',
      'b.session_id',
      'b.user_id',
      'u.full_name as user_full_name',
      'u.email as user_email',
      'b.attendee_name',
      'b.attendee_email',
      'b.status',
      'b.created_at',
      'b.updated_at',
      'a.attended',
      'a.recorded_by',
      'a.recorded_at',
      'c.id as certificate_id',
      'c.certificate_number',
      'c.issued_at as certificate_issued_at',
      'c.document_id as certificate_document_id',
    );
}

function findVisibleBooking(scope, principal, bookingId, db = getDb()) {
  return visibleBookings(scope, principal, db).where(`${BOOKINGS}.id`, bookingId).first();
}

module.exports = {
  COURSES,
  SESSIONS,
  MATERIALS,
  BOOKINGS,
  ATTENDANCE,
  CERTIFICATES,
  visibleSessions,
  visibleBookings,
  listCourses,
  listSessions,
  findVisibleSession,
  listMaterials,
  listBookingsForSession,
  findVisibleBooking,
};
