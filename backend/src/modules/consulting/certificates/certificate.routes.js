'use strict';

const express = require('express');
const { validate } = require('../../../core/middleware/validate');
const { requirePermission } = require('../../../core/middleware/authorize');
const AppError = require('../../../core/errors/AppError');
const service = require('./certificate.service');
const v = require('./certificate.validation');

function sendPdf(res, certificateNumber, buffer) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="certificate-${certificateNumber}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.send(buffer);
}

// ---- Staff: mounted at /api/consulting/admin ----------------------------------------------------
const adminRouter = express.Router();

adminRouter.get(
  '/training-compliance/certificates',
  requirePermission('training.compliance.read'),
  validate({ query: v.complianceQuery }),
  async (req, res) => {
    res.json(await service.listCompliance(req.scope, req.valid.query));
  },
);

adminRouter.get(
  '/training-compliance/summary',
  requirePermission('training.compliance.read'),
  validate({ query: v.complianceSummaryQuery }),
  async (req, res) => {
    res.json({ data: await service.complianceSummary(req.scope, req.valid.query) });
  },
);

adminRouter.get(
  '/certificates/:certificateId',
  requirePermission('training.compliance.read'),
  validate({ params: v.certificateIdParam }),
  async (req, res) => {
    res.json({ data: await service.getStaffCertificate(req.scope, req.valid.params.certificateId) });
  },
);

adminRouter.post(
  '/certificates/:certificateId/revoke',
  requirePermission('training.course.manage'),
  validate({ params: v.certificateIdParam, body: v.revokeBody }),
  async (req, res) => {
    res.json({ data: await service.revokeCertificate(req, req.valid.params.certificateId, req.valid.body.reason) });
  },
);

// ---- Client: mounted at /api/consulting/client --------------------------------------------------
// Learners see only their own certificates. Compliance views are organisation-wide for roles that
// hold client.training.compliance.read; client_learner does not hold it.
const clientRouter = express.Router();

function denyProjectScopedCompliance(req, res, next) {
  if (req.scope?.restrictToProjectMembership) {
    return next(new AppError(403, 'FORBIDDEN', 'Compliance views are not available for project-restricted users'));
  }
  return next();
}

clientRouter.get(
  '/training/renewals',
  requirePermission('client.training.certificates.self.read'),
  async (req, res) => {
    const { renewalsDue } = await service.listForLearner(req.principal);
    res.json({ data: renewalsDue });
  },
);

clientRouter.get(
  '/training/certificates/:certificateId',
  requirePermission('client.training.certificates.self.read'),
  validate({ params: v.certificateIdParam }),
  async (req, res) => {
    res.json({ data: await service.getLearnerCertificate(req.principal, req.valid.params.certificateId) });
  },
);

clientRouter.get(
  '/training/certificates/:certificateId/download',
  requirePermission('client.training.certificates.self.read'),
  validate({ params: v.certificateIdParam }),
  async (req, res, next) => {
    try {
      const { buffer, certificateNumber } = await service.renderLearnerPdf(req.principal, req.valid.params.certificateId);
      sendPdf(res, certificateNumber, buffer);
    } catch (err) {
      next(err);
    }
  },
);

clientRouter.get(
  '/training/certificates/:certificateId/verification',
  requirePermission('client.training.certificates.self.read'),
  validate({ params: v.certificateIdParam }),
  async (req, res) => {
    res.json({ data: await service.getLearnerVerification(req.principal, req.valid.params.certificateId) });
  },
);

clientRouter.get(
  '/training/courses/:courseId/certificate-history',
  requirePermission('client.training.certificates.self.read'),
  validate({ params: v.courseIdParam }),
  async (req, res) => {
    res.json({ data: await service.learnerCourseHistory(req.principal, req.valid.params.courseId) });
  },
);

clientRouter.get(
  '/training/compliance/certificates',
  requirePermission('client.training.compliance.read'),
  denyProjectScopedCompliance,
  validate({ query: v.complianceQuery }),
  async (req, res) => {
    res.json(await service.listCompliance(req.scope, req.valid.query));
  },
);

clientRouter.get(
  '/training/compliance/summary',
  requirePermission('client.training.compliance.read'),
  denyProjectScopedCompliance,
  validate({ query: v.complianceSummaryQuery }),
  async (req, res) => {
    res.json({ data: await service.complianceSummary(req.scope, req.valid.query) });
  },
);

// ---- Public verification: mounted at /api/consulting/verify (no login; global API rate limit) ---
const publicRouter = express.Router();

publicRouter.get(
  '/certificates/:code',
  validate({ params: v.verificationCodeParam }),
  async (req, res) => {
    res.json({ data: await service.verifyByCode(req.valid.params.code) });
  },
);

module.exports = { adminRouter, clientRouter, publicRouter };
