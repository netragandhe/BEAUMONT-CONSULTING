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

const mysqlPool = {
  min: 0,
  max: 10,
  afterCreate: (conn, done) => {
    conn.query(
      "SET SESSION sql_mode = 'STRICT_TRANS_TABLES,ONLY_FULL_GROUP_BY,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION', time_zone = '+00:00'",
      (err) => done(err, conn),
    );
  },
};

function assertSafeTestDatabase(dbName) {
  if (!dbName || !/_test$/i.test(String(dbName))) {
    throw new Error(`Refusing to run MySQL tests against database "${dbName}" — database name must end in "_test".`);
  }
}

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
  pool: mysqlPool,
  migrations,
  seeds: { directory: path.join(__dirname, 'seeds') },
};

function buildTestConfig() {
  if (String(process.env.TEST_DB || '').toLowerCase() === 'mysql') {
    const testDbName = (process.env.TEST_DB_NAME || 'beaumont_test').trim();
    assertSafeTestDatabase(testDbName);
    return {
      client: 'mysql2',
      connection: {
        host: env.db.host,
        port: env.db.port,
        user: env.db.user,
        password: env.db.password,
        database: testDbName,
        charset: 'utf8mb4',
        timezone: 'Z',
        dateStrings: true,
      },
      pool: mysqlPool,
      migrations,
    };
  }
  return {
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
}

const test = buildTestConfig();

module.exports = {
  development: mysql,
  staging: mysql,
  production: mysql,
  test,
  assertSafeTestDatabase,
};
