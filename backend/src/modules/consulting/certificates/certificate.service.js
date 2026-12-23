'use strict';

/**
 * D1-MP6 certificate lifecycle service: issuance, renewal, revocation, learner access,
 * public verification and manager compliance queries.
 *
 * Certificates come from two existing D1-MP5 paths:
 *  - session certificates: attendance recorded for a booking (training.service.issueCertificate)
 *  - e-learning certificates: a passed attempt on a course-level quiz (lms submitAttempt)
 * Both write the same ct_certificates row; the derived status is never stored.
 */

const PDFDocument = require('pdfkit');
const db = require('../../../database/db');
const AppError = require('../../../core/errors/AppError');
const { audit } = require('../../../core/middleware/auditLogger');
const { newId, nowSql, todaySql, randomToken, toIso } = require('../../../core/utils');
const { orgScope } = require('../../../core/middleware/authorize');
const notificationService = require('../notifications/notification.service');
const lifecycle = require('./certificate.lifecycle');

const { sql } = db;

const NOTIFY_TYPE = {
  issued: 'training.certificate_issued',
  renewed: 'training.certificate_renewed',
  revoked: 'training.certificate_revoked',
  expiring: 'training.certificate_expiring',
  expired: 'training.certificate_expired',
  overdue: 'training.renewal_overdue',
};

const PUBLIC_TITLE = {
  [NOTIFY_TYPE.issued]: 'A training certificate has been issued to you',
  [NOTIFY_TYPE.renewed]: 'Your training renewal is complete and a new certificate is available',
  [NOTIFY_TYPE.revoked]: 'A training certificate has been revoked',
  [NOTIFY_TYPE.expiring]: 'A training certificate expires soon',
  [NOTIFY_TYPE.expired]: 'A training certificate has expired',
  [NOTIFY_TYPE.overdue]: 'Training renewal is overdue',
};

const CERT_LINK = '/training';
const VERIFICATION_CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;

/** Certificate numbers are BC-YYYY-NNNNN. Locks the latest row so concurrent issuers serialise. */
async function nextCertificateNumber(trx, year) {
  const prefix = `BC-${year}-`;
  const last = await db.first(sql`SELECT certificate_number FROM ct_certificates
    WHERE certificate_number LIKE ${`${prefix}%`}
    ORDER BY certificate_number DESC LIMIT 1 FOR UPDATE`, trx);
  const seq = last ? Number(last.certificate_number.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(seq).padStart(5, '0')}`;
}

function daysBetween(fromSql, toSql) {
  const a = Date.parse(`${fromSql}T00:00:00.000Z`);
  const b = Date.parse(`${toSql}T00:00:00.000Z`);
  return Math.round((b - a) / 86400000);
}

function dateOnlyDto(value) {
  if (!value) return null;
  return lifecycle.toDateOnly(value);
}

/** Learner/manager-facing shape. Never includes storage keys, document paths or answer data. */
function certificateToApi(row, today, expiringSoonDays, { includeVerification = false, includeRevokeReason = false } = {}) {
  const expiresOn = dateOnlyDto(row.expiry_date);
  const status = lifecycle.deriveStatus(row, today, expiringSoonDays);
  const dto = {
    id: row.id,
    certificateNumber: row.certificate_number,
    courseId: row.course_id ?? null,
    courseTitle: row.course_title ?? null,
    organisationId: row.organisation_id,
    organisationName: row.organisation_name ?? null,
    holderName: row.user_full_name || row.attendee_name || null,
    source: row.source || 'session',
    status,
    issuedAt: toIso(row.issued_at),
    completedAt: toIso(row.completed_at),
    expiresOn,
    daysUntilExpiry: expiresOn ? daysBetween(today, expiresOn) : null,
    isCurrent: lifecycle.isCurrent(row),
    supersededByCertificateId: row.superseded_by_certificate_id ?? null,
    revokedAt: toIso(row.revoked_at),
  };
  if (includeRevokeReason) dto.revokeReason = row.revoke_reason ?? null;
  if (includeVerification) dto.verificationCode = row.verification_code ?? null;
  return dto;
}

const CERT_SELECT = sql`c.id, c.organisation_id, c.booking_id, c.certificate_number, c.issued_at, c.completed_at,
  c.expiry_date, c.user_id, c.course_id, c.source, c.verification_code, c.revoked_at, c.revoked_by, c.revoke_reason,
  c.superseded_by_certificate_id, c.superseded_at, co.title AS course_title, o.name AS organisation_name,
  u.full_name AS user_full_name, b.attendee_name, s.id AS session_id`;

const CERT_FROM = sql`ct_certificates c
  LEFT JOIN ct_courses co ON co.id = c.course_id
  LEFT JOIN ct_organisations o ON o.id = c.organisation_id
  LEFT JOIN ct_users u ON u.id = c.user_id
  LEFT JOIN ct_training_bookings b ON b.id = c.booking_id
  LEFT JOIN ct_training_sessions s ON s.id = b.session_id`;

// ---- Reminder cancellation ----------------------------------------------------------------------

/** Stop pending reminders for a certificate. Sent/historical reminder rows are kept. */
async function cancelPendingReminders(trx, certificateId) {
  await db.update('ct_certificate_reminders', { certificate_id: certificateId, status: ['processing', 'failed'] }, {
    status: 'cancelled',
    locked_until: null,
    updated_at: nowSql(),
  }, trx);
}

/**
 * Renewal: a new certificate for the same learner and course replaces the current one. The old row is
 * kept (history) and linked to its successor; its pending reminders are cancelled.
 */
async function supersedeCurrent(trx, { userId, courseId, newCertificateId, today, req }) {
  const current = await db.first(sql`SELECT c.id, c.expiry_date, c.certificate_number FROM ct_certificates c
    WHERE c.user_id = ${userId} AND c.course_id = ${courseId} AND c.id <> ${newCertificateId}
      AND c.revoked_at IS NULL AND c.superseded_by_certificate_id IS NULL
    ORDER BY c.issued_at DESC LIMIT 1 FOR UPDATE`, trx);
  if (!current) return null;
  const now = nowSql();
  await db.update('ct_certificates', { id: current.id }, {
    superseded_by_certificate_id: newCertificateId,
    superseded_at: now,
  }, trx);
  await cancelPendingReminders(trx, current.id);
  await audit(req, {
    action: 'training.certificate_superseded',
    entityType: 'training_certificate',
    entityId: current.id,
    metadata: { supersededBy: newCertificateId, today },
  }, trx);
  return current;
}

/** True when the learner already holds a current certificate that is not yet due for renewal. */
async function alreadyCertified(trx, userId, courseId, today, expiringSoonDays) {
  const current = await db.first(sql`SELECT c.id, c.expiry_date, c.revoked_at, c.superseded_by_certificate_id
    FROM ct_certificates c
    WHERE c.user_id = ${userId} AND c.course_id = ${courseId}
      AND c.revoked_at IS NULL AND c.superseded_by_certificate_id IS NULL
    ORDER BY c.issued_at DESC LIMIT 1`, trx);
  if (!current) return { certified: false, current: null };
  const status = lifecycle.deriveStatus(current, today, expiringSoonDays);
  return { certified: status === 'active', current };
}

// ---- Issuance -----------------------------------------------------------------------------------

/**
 * Insert a certificate row and its audit/notification records inside the caller's transaction.
 * Returns pending emails for the caller to dispatch after commit.
 */
async function insertCertificate(trx, req, {
  organisationId, bookingId = null, userId, courseId, source, sourceAttemptId = null,
  completedAt, validityMonths, courseTitle, documentId = null, renewal = false,
}) {
  const today = todaySql();
  const year = Number(today.slice(0, 4));
  const id = newId();
  const certificateNumber = await nextCertificateNumber(trx, year);
  const issuedOn = today;
  const expiryDate = lifecycle.computeExpiryDate(issuedOn, validityMonths);
  await db.insert('ct_certificates', {
    id,
    organisation_id: organisationId,
    booking_id: bookingId,
    certificate_number: certificateNumber,
    issued_at: nowSql(),
    document_id: documentId,
    user_id: userId,
    course_id: courseId,
    source,
    source_attempt_id: sourceAttemptId,
    completed_at: completedAt,
    expiry_date: expiryDate,
    verification_code: randomToken(),
  }, trx);
  await audit(req, {
    action: 'training.certificate_issued',
    organisationId,
    entityType: 'training_certificate',
    entityId: id,
    metadata: { certificateNumber, source, renewal, hasExpiry: Boolean(expiryDate) },
  }, trx);
  if (renewal) {
    await audit(req, {
      action: 'training.certificate_renewed',
      organisationId,
      entityType: 'training_certificate',
      entityId: id,
      metadata: { certificateNumber, courseId },
    }, trx);
  }
  let pendingEmails = [];
  if (userId) {
    const type = renewal ? NOTIFY_TYPE.renewed : NOTIFY_TYPE.issued;
    const res = await notificationService.notify(trx, {
      userIds: [userId],
      organisationId,
      type,
      sourceId: id,
      title: PUBLIC_TITLE[type],
      linkPath: CERT_LINK,
      deferEmail: true,
    });
    pendingEmails = res.pendingEmails || [];
  }
  return { id, certificateNumber, expiryDate, pendingEmails, courseTitle };
}

/**
 * Issue an e-learning certificate after a passed course-level quiz attempt. Called inside the
 * submit transaction. Idempotent: one certificate per attempt (unique source_attempt_id), and no
 * new certificate while the learner's current one is still active and not due for renewal.
 */
async function issueFromPassedAttempt(trx, req, { attempt, quiz, course }) {
  if (!attempt.passed) return { issued: false, reason: 'not_passed' };
  if (quiz.lesson_id) return { issued: false, reason: 'not_course_assessment' };
  if (course.status !== 'active') return { issued: false, reason: 'course_not_active' };

  const existing = await db.findOne('ct_certificates', { source_attempt_id: attempt.id }, trx);
  if (existing) return { issued: false, reason: 'already_issued', certificateId: existing.id };

  // Serialise per learner so two passes cannot both see "no current certificate".
  await db.findOne('ct_users', { id: attempt.user_id }, trx, { forUpdate: true });

  const today = todaySql();
  const { certified, current } = await alreadyCertified(trx, attempt.user_id, course.id, today,
    lifecycle.readReminderConfig(process.env).expiringSoonDays);
  if (certified) return { issued: false, reason: 'already_certified', certificateId: current.id };

  const issued = await insertCertificate(trx, req, {
    organisationId: attempt.organisation_id,
    userId: attempt.user_id,
    courseId: course.id,
    source: 'elearning',
    sourceAttemptId: attempt.id,
    completedAt: nowSql(),
    validityMonths: course.certificate_validity_months,
    courseTitle: course.title,
    renewal: Boolean(current),
  });
  if (current) {
    await supersedeCurrent(trx, {
      userId: attempt.user_id, courseId: course.id, newCertificateId: issued.id, today, req,
    });
  }
  return { issued: true, reason: current ? 'renewed' : 'issued', certificateId: issued.id, pendingEmails: issued.pendingEmails };
}

/**
 * Session certificates: called from training.service.issueCertificate inside its transaction.
 * Adds learner, course, completion and expiry to the existing row; does not change the booking rules.
 */
async function issueSessionCertificate(trx, req, { booking, session, course, documentId }) {
  const today = todaySql();
  const userId = booking.user_id || null;
  let current = null;
  if (userId) {
    await db.findOne('ct_users', { id: userId }, trx, { forUpdate: true });
    ({ current } = await alreadyCertified(trx, userId, session.course_id, today,
      lifecycle.readReminderConfig(process.env).expiringSoonDays));
  }
  const issued = await insertCertificate(trx, req, {
    organisationId: booking.organisation_id,
    bookingId: booking.id,
    userId,
    courseId: session.course_id,
    source: 'session',
    completedAt: session.ends_at || session.starts_at || nowSql(),
    validityMonths: course?.certificate_validity_months ?? null,
    courseTitle: course?.title ?? null,
    documentId,
    renewal: Boolean(current),
  });
  if (current && userId) {
    await supersedeCurrent(trx, {
      userId, courseId: session.course_id, newCertificateId: issued.id, today, req,
    });
  }
  return { id: issued.id, certificateNumber: issued.certificateNumber, expiryDate: issued.expiryDate, pendingEmails: issued.pendingEmails };
}

// ---- Revocation ---------------------------------------------------------------------------------

async function revokeCertificate(req, certificateId, reason) {
  const scope = req.scope;
  let result = null;
  await db.transaction(async (trx) => {
    const cert = await db.first(sql`SELECT c.* FROM ct_certificates c
      WHERE c.id = ${certificateId} AND ${orgScope(scope, 'c.organisation_id')} FOR UPDATE`, trx);
    if (!cert) throw AppError.notFound();
    if (cert.revoked_at) throw AppError.conflict('This certificate has already been revoked');
    const now = nowSql();
    await db.update('ct_certificates', { id: certificateId }, {
      revoked_at: now,
      revoked_by: req.principal.id,
      revoke_reason: reason,
    }, trx);
    await cancelPendingReminders(trx, certificateId);
    await audit(req, {
      action: 'training.certificate_revoked',
      organisationId: cert.organisation_id,
      entityType: 'training_certificate',
      entityId: certificateId,
      metadata: { certificateNumber: cert.certificate_number },
    }, trx);
    let pendingEmails = [];
    if (cert.user_id) {
      const res = await notificationService.notify(trx, {
        userIds: [cert.user_id],
        organisationId: cert.organisation_id,
        type: NOTIFY_TYPE.revoked,
        sourceId: certificateId,
        title: PUBLIC_TITLE[NOTIFY_TYPE.revoked],
        linkPath: CERT_LINK,
        deferEmail: true,
      });
      pendingEmails = res.pendingEmails || [];
    }
    result = { pendingEmails };
  });
  await notificationService.dispatchEmails(result.pendingEmails);
  return getStaffCertificate(req.scope, certificateId);
}

// ---- Learner access -----------------------------------------------------------------------------

async function listForLearner(principal) {
  const today = todaySql();
  const window = lifecycle.readReminderConfig(process.env).expiringSoonDays;
  const rows = await db.query(sql`SELECT ${CERT_SELECT} FROM ${CERT_FROM}
    WHERE c.user_id = ${principal.id} AND c.organisation_id = ${principal.organisationId}
    ORDER BY c.issued_at DESC, c.id ASC`);
  const data = rows.map((r) => certificateToApi(r, today, window, { includeVerification: true }));
  const renewalsDue = data.filter((c) => c.isCurrent && (c.status === 'expiring_soon' || c.status === 'expired'));
  return { data, renewalsDue };
}

async function findLearnerCertificate(principal, certificateId) {
  const row = await db.first(sql`SELECT ${CERT_SELECT} FROM ${CERT_FROM}
    WHERE c.id = ${certificateId} AND c.user_id = ${principal.id} AND c.organisation_id = ${principal.organisationId}`);
  if (!row) throw AppError.notFound();
  return row;
}

async function getLearnerCertificate(principal, certificateId) {
  const row = await findLearnerCertificate(principal, certificateId);
  const window = lifecycle.readReminderConfig(process.env).expiringSoonDays;
  if (!row.verification_code) {
    // Legacy session certificates issued before D1-MP6 get their verification code on first view.
    const code = randomToken();
    await db.update('ct_certificates', { id: row.id }, { verification_code: code }, null);
    row.verification_code = code;
  }
  return certificateToApi(row, todaySql(), window, { includeVerification: true });
}

async function getLearnerVerification(principal, certificateId) {
  const cert = await getLearnerCertificate(principal, certificateId);
  return {
    verificationCode: cert.verificationCode,
    status: cert.status,
    verifyPath: `/verify-certificate/${cert.verificationCode}`,
  };
}

/** Certificate history for one learner's course (all superseded rows, oldest first). */
async function learnerCourseHistory(principal, courseId) {
  const rows = await db.query(sql`SELECT ${CERT_SELECT} FROM ${CERT_FROM}
    WHERE c.user_id = ${principal.id} AND c.organisation_id = ${principal.organisationId} AND c.course_id = ${courseId}
    ORDER BY c.issued_at ASC, c.id ASC`);
  const today = todaySql();
  const window = lifecycle.readReminderConfig(process.env).expiringSoonDays;
  return rows.map((r) => certificateToApi(r, today, window));
}

/** Learner PDF. Built in memory on each request: no file is stored and no storage path is exposed. */
async function renderLearnerPdf(principal, certificateId) {
  const cert = await getLearnerCertificate(principal, certificateId);
  if (cert.status === 'revoked') throw AppError.conflict('A revoked certificate cannot be downloaded');
  return { buffer: await buildCertificatePdf(cert), certificateNumber: cert.certificateNumber };
}

function buildCertificatePdf(cert) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 56 });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    doc.font('Helvetica-Bold').fontSize(12).fillColor('#555555').text('BEAUMONT CONSULTING & TRAINING', { align: 'center' });
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(26).fillColor('#111111').text('Certificate of Completion', { align: 'center' });
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(13).fillColor('#333333').text('This certifies that', { align: 'center' });
    doc.moveDown(0.4);
    doc.font('Helvetica-Bold').fontSize(20).text(cert.holderName || 'Learner', { align: 'center' });
    doc.moveDown(0.4);
    doc.font('Helvetica').fontSize(13).text('has successfully completed', { align: 'center' });
    doc.moveDown(0.4);
    doc.font('Helvetica-Bold').fontSize(17).text(cert.courseTitle || 'Training course', { align: 'center' });
    doc.moveDown(1.2);

    const expiry = cert.expiresOn ? `Valid until ${cert.expiresOn}` : 'Does not expire';
    const statusLine = cert.status === 'expired' ? 'Status: EXPIRED - renewal required'
      : cert.status === 'expiring_soon' ? 'Status: Expiring soon - renewal due'
        : cert.status === 'superseded' ? 'Status: Superseded by a later certificate'
          : 'Status: Valid';
    doc.font('Helvetica').fontSize(11).fillColor('#333333');
    doc.text(`Certificate number: ${cert.certificateNumber}`, { align: 'center' });
    doc.text(`Issued: ${cert.issuedAt ? cert.issuedAt.slice(0, 10) : '-'}   |   Completed: ${cert.completedAt ? cert.completedAt.slice(0, 10) : '-'}`, { align: 'center' });
    doc.text(`${expiry}   |   ${statusLine}`, { align: 'center' });
    doc.moveDown(1);
    doc.fontSize(9).fillColor('#666666').text(`Verification code: ${cert.verificationCode}`, { align: 'center' });
    doc.text('Verify this certificate on the Beaumont portal using the verification code above.', { align: 'center' });
    doc.end();
  });
}

// ---- Public verification ------------------------------------------------------------------------

/**
 * Public, unauthenticated. Returns the minimum needed to check authenticity: the holder name,
 * course, certificate number, dates and current status. No IDs, emails, documents or storage data.
 */
async function verifyByCode(code) {
  if (!VERIFICATION_CODE_RE.test(String(code || ''))) throw AppError.notFound('Certificate not found');
  const row = await db.first(sql`SELECT ${CERT_SELECT} FROM ${CERT_FROM}
    WHERE c.verification_code = ${code}`);
  if (!row) throw AppError.notFound('Certificate not found');
  const window = lifecycle.readReminderConfig(process.env).expiringSoonDays;
  const status = lifecycle.deriveStatus(row, todaySql(), window);
  return {
    valid: status === 'active' || status === 'expiring_soon',
    status,
    certificateNumber: row.certificate_number,
    holderName: row.user_full_name || row.attendee_name || null,
    courseTitle: row.course_title ?? null,
    issuedAt: toIso(row.issued_at),
    expiresOn: dateOnlyDto(row.expiry_date),
  };
}

// ---- Staff / manager access ---------------------------------------------------------------------

async function getStaffCertificate(scope, certificateId) {
  const row = await db.first(sql`SELECT ${CERT_SELECT} FROM ${CERT_FROM}
    WHERE c.id = ${certificateId} AND ${orgScope(scope, 'c.organisation_id')}`);
  if (!row) throw AppError.notFound();
  return certificateToApi(row, todaySql(), lifecycle.readReminderConfig(process.env).expiringSoonDays, { includeRevokeReason: true });
}

const STATUS_CASE = (today, soonEnd) => sql`CASE
    WHEN c.revoked_at IS NOT NULL THEN 'revoked'
    WHEN c.superseded_by_certificate_id IS NOT NULL THEN 'superseded'
    WHEN c.expiry_date IS NULL THEN 'active'
    WHEN c.expiry_date < ${today} THEN 'expired'
    WHEN c.expiry_date <= ${soonEnd} THEN 'expiring_soon'
    ELSE 'active' END`;

function complianceFilter(scope, query, today, soonEnd) {
  const parts = [orgScope(scope, 'c.organisation_id')];
  if (query.organisationId) parts.push(sql`c.organisation_id = ${query.organisationId}`);
  if (query.courseId) parts.push(sql`c.course_id = ${query.courseId}`);
  if (query.userId) parts.push(sql`c.user_id = ${query.userId}`);
  if (query.status) parts.push(sql`${STATUS_CASE(today, soonEnd)} = ${query.status}`);
  if (query.expiryFrom) parts.push(sql`c.expiry_date >= ${query.expiryFrom}`);
  if (query.expiryTo) parts.push(sql`c.expiry_date <= ${query.expiryTo}`);
  return db.and(...parts);
}

async function listCompliance(scope, query) {
  const today = todaySql();
  const soonEnd = todaySql(lifecycle.readReminderConfig(process.env).expiringSoonDays);
  const filter = complianceFilter(scope, query, today, soonEnd);
  const { rows, meta } = await db.paginate({
    select: sql`${CERT_SELECT}`,
    from: CERT_FROM,
    filter,
    orderBy: sql`c.expiry_date IS NULL, c.expiry_date ASC, c.id ASC`,
  }, { page: query.page, pageSize: query.pageSize });
  const window = lifecycle.readReminderConfig(process.env).expiringSoonDays;
  return { data: rows.map((r) => certificateToApi(r, today, window, { includeRevokeReason: true })), meta };
}

async function complianceSummary(scope, query) {
  const today = todaySql();
  const soonEnd = todaySql(lifecycle.readReminderConfig(process.env).expiringSoonDays);
  const filter = complianceFilter(scope, { ...query, status: undefined }, today, soonEnd);
  const statusRows = await db.query(sql`SELECT ${STATUS_CASE(today, soonEnd)} AS status, COUNT(*) AS n
    FROM ct_certificates c WHERE ${filter} GROUP BY status`);
  const byStatus = Object.fromEntries(statusRows.map((r) => [r.status, Number(r.n)]));
  const courseRows = await db.query(sql`SELECT c.course_id, co.title AS course_title,
      ${STATUS_CASE(today, soonEnd)} AS status, COUNT(*) AS n
    FROM ct_certificates c LEFT JOIN ct_courses co ON co.id = c.course_id
    WHERE ${filter} GROUP BY c.course_id, co.title, status ORDER BY co.title ASC`);
  const byCourse = new Map();
  for (const r of courseRows) {
    const key = r.course_id || 'unknown';
    if (!byCourse.has(key)) byCourse.set(key, { courseId: r.course_id, courseTitle: r.course_title || null, active: 0, expiringSoon: 0, expired: 0, revoked: 0, superseded: 0 });
    const entry = byCourse.get(key);
    const field = { active: 'active', expiring_soon: 'expiringSoon', expired: 'expired', revoked: 'revoked', superseded: 'superseded' }[r.status];
    if (field) entry[field] += Number(r.n);
  }
  const count = (k) => byStatus[k] || 0;
  return {
    asOf: today,
    expiringSoonDays: lifecycle.readReminderConfig(process.env).expiringSoonDays,
    totals: {
      active: count('active'),
      expiringSoon: count('expiring_soon'),
      expired: count('expired'),
      revoked: count('revoked'),
      superseded: count('superseded'),
      outstandingRenewals: count('expired') + count('expiring_soon'),
    },
    byCourse: [...byCourse.values()],
  };
}

module.exports = {
  NOTIFY_TYPE,
  nextCertificateNumber,
  issueFromPassedAttempt,
  issueSessionCertificate,
  revokeCertificate,
  listForLearner,
  getLearnerCertificate,
  getLearnerVerification,
  learnerCourseHistory,
  renderLearnerPdf,
  verifyByCode,
  getStaffCertificate,
  listCompliance,
  complianceSummary,
  cancelPendingReminders,
  CERT_SELECT,
  CERT_FROM,
  STATUS_CASE,
  certificateToApi,
};
