'use strict';

const express = require('express');
const helmet = require('helmet');
const env = require('./config/environment');
const routes = require('./routes');
const { apiLimiter } = require('./core/middleware/rateLimiter');
const { errorHandler, notFoundHandler } = require('./core/errors/errorHandler');

function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Set TRUST_PROXY=1 only when running behind exactly one reverse proxy. Trusting X-Forwarded-For without a
  // proxy would let callers spoof their IP (affecting rate limiting and audit logs).
  if (env.trustProxy) app.set('trust proxy', 1);
  app.use(helmet());
  app.use(express.json({ limit: '200kb' }));
  // API responses contain tenant data: never cache them in shared caches.
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', apiLimiter, routes);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
