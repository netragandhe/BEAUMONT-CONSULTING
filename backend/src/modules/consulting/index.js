'use strict';

/**
 * Consulting & Training module router, mounted at /api/consulting.
 *
 *   /auth/*     public login / invite acceptance, plus /me and /logout
 *   /admin/*    Beaumont staff only   (authenticate -> staff check -> scope)
 *   /client/*   client users only     (authenticate -> client check -> scope)
 *
 * The two areas never share a route, so a client token can never reach a staff handler and vice versa.
 */

const express = require('express');
const { authenticate, isStaffMfaRequired } = require('../../core/middleware/authenticate');
const { requireUserType, requirePermission, attachScope } = require('../../core/middleware/authorize');
const AppError = require('../../core/errors/AppError');
const { validate } = require('../../core/middleware/validate');
const { z, uuid, pagination } = require('./common.validation');
const db = require('../../database/db');
const { toDto } = require('../../core/utils');

const authRoutes = require('./auth/auth.routes');
const organisationRoutes = require('./organisations/organisation.routes');
const organisationService = require('./organisations/organisation.service');
const { staffRouter, assignmentRouter } = require('./staff/staff.routes');
const memberships = require('./memberships/membership.routes');
const projects = require('./projects/project.routes');
const deliverables = require('./deliverables/deliverable.routes');
const folders = require('./folders/folder.routes');
const documents = require('./documents/document.routes');
const documentReviews = require('./document-reviews/document-review.routes');
const actions = require('./actions/action.routes');
const meetings = require('./meetings/meeting.routes');
const training = require('./training/training.routes');
const messages = require('./messages/message.routes');
const notifications = require('./notifications/notification.routes');
const reports = require('./reports/report.routes');
const settings = require('./settings/settings.routes');
const support = require('./support/support.routes');
const notificationService = require('./notifications/notification.service');
const dashboard = require('./dashboard/dashboard.service');

const DOCUMENT_VERSION_PATH = /^\/documents\/[0-9a-f-]{36}\/versions\/?$/i;

// Hook POST /documents/:documentId/versions without modifying Developer 3's documents/ files.
function notifyOnDocumentVersion(req, res, next) {
  if (req.method !== 'POST' || !DOCUMENT_VERSION_PATH.test(req.path)) return next();
  const origJson = res.json.bind(res);
  res.json = (payload) => {
    if (res.statusCode === 201 && payload?.data?.id && payload?.data?.organisationId) {
      const doc = payload.data;
      (async () => {
        const recipients = doc.visibility === 'internal'
          ? await notificationService.staffRecipientsForOrg(null, doc.organisationId)
          : req.principal.userType === 'staff'
            ? await notificationService.clientRecipientsForOrg(null, doc.organisationId, {
              projectId: doc.projectId || null,
              allowManagerOrgWide: true,
            })
            : await notificationService.staffRecipientsForOrg(null, doc.organisationId);
        await notificationService.notify(null, {
          userIds: recipients,
          organisationId: doc.organisationId,
          type: 'document.version_uploaded',
          sourceId: doc.currentVersionId || doc.id,
          title: 'A new document version has been uploaded',
          linkPath: `/documents/${doc.id}`,
          excludeUserId: req.principal.id,
        });
      })()
        .catch((err) => {
          console.error('[notifications] doc_version_notify_failed', { code: err?.code || 'NOTIFY_ERROR' });
        })
        .finally(() => origJson(payload));
      return res;
    }
    return origJson(payload);
  };
  return next();
}

const router = express.Router();

router.use('/auth', authRoutes);

// ---- Staff area ---------------------------------------------------------------------------------
const admin = express.Router();
function enforceStaffMfa(req, res, next) {
  if (req.principal?.userType === 'staff' && isStaffMfaRequired() && !req.principal.mfaEnabled) {
    return next(new AppError(403, 'MFA_REQUIRED', 'MFA setup is required before accessing staff endpoints'));
  }
  return next();
}
router.use('/me', authenticate, enforceStaffMfa, settings.meRouter);

admin.use(authenticate, requireUserType('staff'), enforceStaffMfa, attachScope);

admin.get('/dashboard', requirePermission('dashboard.admin'), async (req, res) => {
  res.json({ data: await dashboard.adminDashboard(req.scope, req.principal) });
});

const clientSearchQuery = z.object({
  ...pagination,
  q: z.string().trim().max(150).optional(),
  status: z.enum(['onboarding', 'active', 'on_hold', 'completed', 'archived']).optional(),
}).strict();
admin.get('/clients/search', requirePermission('org.read'), validate({ query: clientSearchQuery }), async (req, res) => {
  res.json(await dashboard.searchClients(req.scope, req.principal, req.valid.query));
});

const orgIdParam = z.object({ orgId: uuid }).strict();
admin.get('/organisations/:orgId/workspace-summary', requirePermission('org.read'), validate({ params: orgIdParam }), async (req, res) => {
  res.json({ data: await dashboard.workspaceSummary(req.scope, req.principal, req.valid.params.orgId) });
});

admin.use('/organisations/:orgId/users', memberships.adminRouter);
admin.use('/organisations/:orgId/staff-assignments', assignmentRouter);
admin.use('/organisations', organisationRoutes);
admin.use('/staff', staffRouter);
admin.use(projects.adminRouter);
admin.use(deliverables.adminRouter);
admin.use(folders.adminRouter);
admin.use(notifyOnDocumentVersion);
admin.use(documents.adminRouter);
admin.use(documentReviews.adminRouter);
admin.use(actions.adminRouter);
admin.use(meetings.adminRouter);
admin.use(training.adminRouter);
admin.use(messages.adminRouter);
admin.use(notifications.adminRouter);
admin.use(reports.adminRouter);
admin.use(settings.adminRouter);
admin.use(support.adminRouter);

const auditQuery = z.object({ ...pagination, organisationId: uuid.optional(), action: z.string().max(100).optional() }).strict();
admin.get('/audit-logs', requirePermission('audit.read'), validate({ query: auditQuery }), async (req, res) => {
  const { organisationId, action, ...page } = req.valid.query;
  const filter = db.and(
    organisationId ? db.sql`a.organisation_id = ${organisationId}` : db.empty,
    action ? db.sql`a.action = ${action}` : db.empty,
  );
  const { rows, meta } = await db.paginate({
    select: db.sql`a.*, u.full_name AS actor_name, u.email AS actor_email`,
    from: db.sql`ct_audit_log a LEFT JOIN ct_users u ON u.id = a.actor_user_id`,
    filter,
    orderBy: db.sql`a.created_at DESC`,
  }, page);
  res.json({
    data: rows.map((r) => ({
      ...toDto(r, ['id', 'actor_user_id', 'actor_name', 'actor_email', 'organisation_id', 'action', 'entity_type', 'entity_id', 'ip_address', 'created_at']),
      metadata: r.metadata ? JSON.parse(r.metadata) : null,
    })),
    meta,
  });
});

router.use('/admin', admin);

// ---- Client area --------------------------------------------------------------------------------
const client = express.Router();
client.use(authenticate, requireUserType('client'), attachScope);

client.get('/dashboard', requirePermission('client.dashboard'), async (req, res) => {
  res.json({ data: await dashboard.clientDashboard(req.principal, req.scope) });
});

client.get('/organisation', requirePermission('client.org.read'), async (req, res) => {
  res.json({ data: await organisationService.getForClient(req.scope, req.principal.organisationId) });
});

client.get('/organisation/logo', requirePermission('client.org.read'), async (req, res, next) => (
  organisationRoutes.sendLogoDownload(req, res, next, req.principal.organisationId)
));

client.use('/users', memberships.clientRouter);
client.use(projects.clientRouter);
client.use(deliverables.clientRouter);
client.use(folders.clientRouter);
client.use(notifyOnDocumentVersion);
client.use(documents.clientRouter);
client.use(documentReviews.clientRouter);
client.use(actions.clientRouter);
client.use(meetings.clientRouter);
client.use(training.clientRouter);
client.use(messages.clientRouter);
client.use(notifications.clientRouter);
client.use(reports.clientRouter);
client.use(support.clientRouter);

router.use('/client', client);

module.exports = router;
