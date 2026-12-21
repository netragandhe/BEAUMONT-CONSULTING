'use strict';

const express = require('express');
const { validate } = require('../../../core/middleware/validate');
const { requirePermission } = require('../../../core/middleware/authorize');
const v = require('./organisation.validation');
const service = require('./organisation.service');

// Mounted at /api/consulting/admin/organisations (staff only; authenticate + scope applied by the parent router).
const router = express.Router();

router.get('/', requirePermission('org.read'), validate({ query: v.listOrganisations }), async (req, res) => {
  res.json(await service.list(req.scope, req.valid.query));
});

router.post('/', requirePermission('org.create'), validate({ body: v.createOrganisation }), async (req, res) => {
  res.status(201).json({ data: await service.create(req, req.valid.body) });
});

router.get('/:orgId', requirePermission('org.read'), validate({ params: v.orgIdParam }), async (req, res) => {
  res.json({ data: await service.get(req.scope, req.valid.params.orgId) });
});

router.patch(
  '/:orgId',
  requirePermission('org.update'),
  validate({ params: v.orgIdParam, body: v.updateOrganisation }),
  async (req, res) => {
    res.json({ data: await service.update(req, req.valid.params.orgId, req.valid.body) });
  },
);

router.post('/:orgId/archive', requirePermission('org.archive'), validate({ params: v.orgIdParam }), async (req, res) => {
  res.json({ data: await service.archive(req, req.valid.params.orgId) });
});

module.exports = router;
