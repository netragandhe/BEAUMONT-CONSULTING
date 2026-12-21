'use strict';

const { rateLimit } = require('express-rate-limit');
const env = require('../../config/environment');

const errorBody = { error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' } };

// In-memory store: correct for a single instance only. Use a shared store (e.g. Redis) if the API is scaled out.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isTest ? 1000 : 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: errorBody,
});

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: env.isTest ? 10000 : 300,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: errorBody,
});

module.exports = { authLimiter, apiLimiter };
