'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Load backend/.env when present (Node >= 20.12 has process.loadEnvFile; no dotenv dependency).
const envFile = path.resolve(__dirname, '../../.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const nodeEnv = process.env.NODE_ENV || 'development';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function loadJwtSecret() {
  if (nodeEnv === 'test') return process.env.JWT_SECRET || 'test-only-secret-not-for-real-use-0123456789';
  const secret = required('JWT_SECRET');
  if (secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  return secret;
}

function loadMfaKey() {
  if (process.env.MFA_ENCRYPTION_KEY) return process.env.MFA_ENCRYPTION_KEY.trim();
  if (nodeEnv === 'test') return '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  return '';
}

module.exports = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT || 4000),
  trustProxy: process.env.TRUST_PROXY === '1',
  corsOrigins: Object.freeze(
    String(process.env.CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  ),
  rateLimitStore: (process.env.RATE_LIMIT_STORE || 'memory').trim().toLowerCase(),
  retentionUserDays: Math.max(1, Number.parseInt(process.env.RETENTION_USER_DAYS || '365', 10) || 365),
  appBaseUrl: (process.env.APP_BASE_URL || `http://localhost:${Number(process.env.PORT || 4000)}`).replace(/\/+$/, ''),
  jwt: Object.freeze({
    secret: loadJwtSecret(),
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  }),
  mfa: Object.freeze({
    encryptionKey: loadMfaKey(),
    requiredForStaff: ['1', 'true'].includes(String(process.env.MFA_REQUIRED_FOR_STAFF || '').toLowerCase()),
    issuer: process.env.MFA_ISSUER || 'Beaumont Consulting',
  }),
  db: Object.freeze({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  }),
  mail: Object.freeze({
    host: process.env.MAIL_HOST || '',
    port: Number(process.env.MAIL_PORT || 587),
    user: process.env.MAIL_USER || '',
    pass: process.env.MAIL_PASS || '',
    from: process.env.MAIL_FROM || 'no-reply@beaumont-consulting.example',
    notificationEmailTypes: Object.freeze(
      String(process.env.NOTIFICATION_EMAIL_TYPES || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  }),
  storageRoot: process.env.STORAGE_ROOT || './private-storage',
});
