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

module.exports = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT || 4000),
  trustProxy: process.env.TRUST_PROXY === '1',
  jwt: Object.freeze({
    secret: loadJwtSecret(),
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  }),
  db: Object.freeze({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  }),
  storageRoot: process.env.STORAGE_ROOT || './private-storage',
});
