'use strict';

const express = require('express');
const { z, password } = require('../common.validation');
const { validate } = require('../../../core/middleware/validate');
const { authenticate } = require('../../../core/middleware/authenticate');
const { authLimiter } = require('../../../core/middleware/rateLimiter');
const service = require('./auth.service');

const router = express.Router();

const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) }).strict();
const acceptInviteSchema = z.object({ token: z.string().min(20).max(200), password }).strict();

router.post('/login', authLimiter, validate({ body: loginSchema }), async (req, res) => {
  const { email, password: pw } = req.valid.body;
  res.json(await service.login(req, email, pw));
});

router.post('/accept-invite', authLimiter, validate({ body: acceptInviteSchema }), async (req, res) => {
  const { token, password: pw } = req.valid.body;
  res.json(await service.acceptInvite(req, token, pw));
});

router.get('/me', authenticate, async (req, res) => {
  res.json(await service.describe(req.principal));
});

router.post('/logout', authenticate, async (req, res) => {
  await service.logoutEverywhere(req);
  res.status(204).end();
});

module.exports = router;
