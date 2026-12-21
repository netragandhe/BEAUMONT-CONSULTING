'use strict';

// Test harness: fresh in-memory SQLite per test file (node --test runs each file in its own process),
// real migrations, real app, real middleware. Two organisations (A and B) and one user per role.

process.env.NODE_ENV = 'test';

const request = require('supertest');
const bcrypt = require('bcryptjs');
const { createApp } = require('../../src/app');
const { getDb, closeDb } = require('../../src/config/database');
const { assertSafeTestDatabase } = require('../../src/database/knexfile');
const { newId, nowSql, todaySql } = require('../../src/core/utils');

const PASSWORD = 'TestPassword123';

async function resetMysqlTestDatabase(db) {
  const [dbRows] = await db.raw('SELECT DATABASE() AS db_name');
  const activeDb = dbRows?.[0]?.db_name;
  // Hard safety guard: never drop tables unless the connected database explicitly ends in _test.
  assertSafeTestDatabase(activeDb);

  const [tables] = await db.raw(
    "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE 'ct\\_%'",
  );
  if (tables.length) {
    await db.raw('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const row of tables) {
        const name = row.TABLE_NAME;
        if (!/^ct_[a-z0-9_]+$/i.test(name)) continue;
        await db.raw(`DROP TABLE IF EXISTS \`${name}\``);
      }
    } finally {
      await db.raw('SET FOREIGN_KEY_CHECKS = 1');
    }
  }
}

async function setup() {
  const db = getDb();
  if (String(process.env.TEST_DB || '').toLowerCase() === 'mysql') {
    await resetMysqlTestDatabase(db);
  }
  await db.migrate.latest();
  const app = createApp();
  const hash = await bcrypt.hash(PASSWORD, 4);
  const t = nowSql();

  const users = {};
  async function addUser(key, userType, staffRole = null, status = 'active') {
    const row = {
      id: newId(), email: `${key.toLowerCase()}@test.example`, full_name: key, password_hash: hash,
      user_type: userType, staff_role: staffRole, status, created_at: t, updated_at: t,
    };
    await db('ct_users').insert(row);
    users[key] = row;
    return row;
  }

  await addUser('superAdmin', 'staff', 'super_admin');
  await addUser('admin', 'staff', 'admin');
  await addUser('consultantA', 'staff', 'consultant'); // assigned to org A only
  await addUser('trainer', 'staff', 'trainer');

  const orgs = {};
  for (const key of ['A', 'B']) {
    orgs[key] = { id: newId(), name: `Org ${key}`, account_reference: `REF-${key}`, status: 'active', created_at: t, updated_at: t };
    await db('ct_organisations').insert(orgs[key]);
  }
  await db('ct_staff_assignments').insert({ id: newId(), organisation_id: orgs.A.id, user_id: users.consultantA.id, created_at: t });

  async function addClient(key, orgKey, role) {
    const u = await addUser(key, 'client');
    await db('ct_memberships').insert({ id: newId(), organisation_id: orgs[orgKey].id, user_id: u.id, role, created_at: t, updated_at: t });
    return u;
  }
  await addClient('clientAdminA', 'A', 'client_admin');
  await addClient('directorA', 'A', 'client_director');
  await addClient('managerA', 'A', 'client_manager');
  await addClient('trainingCoordA', 'A', 'client_training_coordinator');
  await addClient('clientAdminB', 'B', 'client_admin');

  const projects = {};
  const deliverables = {};
  async function addProject(key, orgKey) {
    projects[key] = {
      id: newId(), organisation_id: orgs[orgKey].id, title: `Project ${key}`, status: 'in_progress', progress_percent: 10,
      expected_completion_date: todaySql(10), created_at: t, updated_at: t,
    };
    await db('ct_projects').insert(projects[key]);
  }
  await addProject('A1', 'A'); // managerA is a member
  await addProject('A2', 'A'); // managerA is NOT a member
  await addProject('B1', 'B');
  await db('ct_project_members').insert({ id: newId(), organisation_id: orgs.A.id, project_id: projects.A1.id, user_id: users.managerA.id, created_at: t });

  async function addDeliverable(key, projectKey, status, dueOffset) {
    const p = projects[projectKey];
    deliverables[key] = {
      id: newId(), organisation_id: p.organisation_id, project_id: p.id, title: `Deliverable ${key}`, status,
      due_date: todaySql(dueOffset), created_at: t, updated_at: t,
    };
    await db('ct_deliverables').insert(deliverables[key]);
  }
  await addDeliverable('A1review', 'A1', 'awaiting_client_feedback', 5);
  await addDeliverable('A1overdue', 'A1', 'in_progress', -2);
  await addDeliverable('A2review', 'A2', 'awaiting_client_feedback', 5);
  await addDeliverable('B1review', 'B1', 'awaiting_client_feedback', 5);

  const milestones = { B1: { id: newId(), organisation_id: orgs.B.id, project_id: projects.B1.id, title: 'B milestone', sort_order: 0, created_at: t, updated_at: t } };
  await db('ct_milestones').insert(milestones.B1);

  const tokens = {};
  async function token(key) {
    if (!tokens[key]) {
      const res = await request(app).post('/api/consulting/auth/login').send({ email: users[key].email, password: PASSWORD });
      if (res.status !== 200) throw new Error(`login failed for ${key}: ${res.status} ${JSON.stringify(res.body)}`);
      tokens[key] = res.body.token;
    }
    return tokens[key];
  }

  /** await as('clientAdminA').post('/client/users', body) -> response, sent with that user's bearer token. */
  function as(key) {
    const wrap = (method) => async (path, body) => {
      const req = request(app)[method](`/api/consulting${path}`).set('Authorization', `Bearer ${await token(key)}`);
      return body === undefined ? req : req.send(body);
    };
    return { get: wrap('get'), post: wrap('post'), patch: wrap('patch'), put: wrap('put'), delete: wrap('delete') };
  }

  return { app, db, users, orgs, projects, deliverables, milestones, as, token, PASSWORD, request: () => request(app) };
}

module.exports = { setup, closeDb, PASSWORD };
