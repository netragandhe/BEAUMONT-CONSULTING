'use strict';

// Knex configuration. MySQL is the target (existing Beaumont database).
// The test environment uses in-memory SQLite so the suite runs without a database server;
// migrations are written to be portable between the two.
const path = require('node:path');
const env = require('../config/environment');

const migrations = {
  directory: path.join(__dirname, 'migrations'),
  // Separate migration table so this module never collides with the platform's own migration history.
  tableName: 'ct_knex_migrations',
};

const mysql = {
  client: 'mysql2',
  connection: {
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    charset: 'utf8mb4',
    timezone: 'Z',
    // Return DATE/DATETIME as strings so MySQL and SQLite rows look identical to the app layer.
    dateStrings: true,
  },
  pool: { min: 0, max: 10 },
  migrations,
  seeds: { directory: path.join(__dirname, 'seeds') },
};

const test = {
  client: 'better-sqlite3',
  connection: { filename: ':memory:' },
  useNullAsDefault: true,
  pool: {
    min: 1,
    max: 1,
    afterCreate: (conn, done) => {
      conn.pragma('foreign_keys = ON');
      done();
    },
  },
  migrations,
};

module.exports = {
  development: mysql,
  staging: mysql,
  production: mysql,
  test,
};
