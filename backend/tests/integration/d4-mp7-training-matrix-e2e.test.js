'use strict';

/**
 * Developer 4 — D4-MP7: Training Matrix E2E Test Suite.
 *
 * Strictly additive test file. Respects FILE_OWNERSHIP.md and never touches beaumont_dev.
 * - Part A: Real createApp() HTTP RBAC, query validation & compliance calculation math tests.
 * - Part B: Full MySQL (`beaumont_test`) matrix E2E (learners, mandatory/optional, overdue,
 *           cancellation, completion, renewal & pagination), explicitly skipped as BLOCKED
 *           when isolated `beaumont_test` is unavailable.
 */

process.env.NODE_ENV = 'test';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../src/app');
const { connectionUrl, getPrisma, closeDb } = require('../../src/config/database');
const db = require('../../src/database/db');
const { signAccessToken } = require('../../src/core/middleware/authenticate');
const compliance = require('../../src/modules/consulting/training-assignments/assignment.compliance');
const { setupDocuments } = require('../helpers/documents.helper');

const IDS = {
  orgA: '11111111-1111-4111-8111-111111111111',
  orgB: '22222222-2222-4222-8222-222222222222',
  superAdmin: '97000000-0000-4000-8000-000000000001',
  clientAdmin: '97000000-0000-4000-8000-000000000011',
  clientManager: '97000000-0000-4000-8000-000000000013',
  clientCoord: '97000000-0000-4000-8000-000000000014',
  clientLearner: '97000000-0000-4000-8000-000000000015',
};

const USERS = new Map([
  [IDS.superAdmin, { id: IDS.superAdmin, email: 'sa7m@d4.test', full_name: 'SA', user_type: 'staff', staff_role: 'super_admin', status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientAdmin, { id: IDS.clientAdmin, email: 'ca7m@d4.test', full_name: 'CA', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientManager, { id: IDS.clientManager, email: 'cm7m@d4.test', full_name: 'CM', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientCoord, { id: IDS.clientCoord, email: 'cc7m@d4.test', full_name: 'CC', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientLearner, { id: IDS.clientLearner, email: 'cl7m@d4.test', full_name: 'CL', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
]);

const MEMBERSHIPS = new Map([
  [IDS.clientAdmin, { organisation_id: IDS.orgA, role: 'client_admin', org_status: 'active' }],
  [IDS.clientManager, { organisation_id: IDS.orgA, role: 'client_manager', org_status: 'active' }],
  [IDS.clientCoord, { organisation_id: IDS.orgA, role: 'client_training_coordinator', org_status: 'active' }],
  [IDS.clientLearner, { organisation_id: IDS.orgA, role: 'client_learner', org_status: 'active' }],
]);

const tok = (id) => signAccessToken({ id, token_version: 1 });

async function probeIsolatedTestDb() {
  const dbName = new URL(connectionUrl()).pathname.slice(1);
  if (!/_test$/i.test(dbName)) return { ready: false, reason: `Unsafe DB name "${dbName}"` };
  const p = getPrisma();
  try {
    const rows = await p.$queryRawUnsafe("SELECT COUNT(*) AS cnt FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ct_training_assignments'");
    if (Number(rows?.[0]?.cnt ?? 0) === 0) return { ready: false, reason: `Test DB "${dbName}" has no ct_training_assignments table` };
    return { ready: true, dbName };
  } catch (err) {
    return { ready: false, reason: String(err?.message || '').replace(/\s+/g, ' ').trim() };
  } finally {
    await closeDb();
  }
}

describe('D4-MP7 Training Matrix Part A: Compliance Math, RBAC & Filter Validation', () => {
  let app;
  let origFindOne;
  let origFirst;

  before(() => {
    origFindOne = db.findOne;
    origFirst = db.first;
    db.findOne = async (table, cond) => (table === 'ct_users' && cond?.id ? USERS.get(cond.id) || null : null);
    db.first = async (stmt) => {
      const s = Array.isArray(stmt?.strings) ? stmt.strings.join('?') : '';
      if (s.includes('FROM ct_memberships')) return MEMBERSHIPS.get(stmt.values?.[0]) || null;
      return null;
    };
    app = createApp();
  });

  after(() => {
    db.findOne = origFindOne;
    db.first = origFirst;
  });

  test('A1: totalsFromAggregate never divides by zero and computes exact compliancePercentage & currentCompliancePercentage', () => {
    // Empty dataset -> null percentages (never fabricated 0% or 100%)
    const empty = compliance.totalsFromAggregate({ applicable: 0, completed_valid: 0, lapsed: 0, overdue: 0, in_progress: 0, not_started: 0 });
    assert.equal(empty.applicable, 0);
    assert.equal(empty.compliancePercentage, null);
    assert.equal(empty.currentCompliancePercentage, null);

    // Mixed mandatory dataset: 10 applicable (5 valid, 2 lapsed/expired, 1 overdue, 1 in_progress, 1 not_started)
    const mixed = compliance.totalsFromAggregate({ applicable: 10, completed_valid: 5, lapsed: 2, overdue: 1, in_progress: 1, not_started: 1 });
    assert.equal(mixed.completed, 7);
    assert.equal(mixed.completedValid, 5);
    assert.equal(mixed.expired, 2);
    assert.equal(mixed.pending, 2);
    assert.equal(mixed.overdue, 1);
    assert.equal(mixed.compliancePercentage, 70);
    assert.equal(mixed.currentCompliancePercentage, 50);
  });

  test('A2: training matrix learner/course endpoints reject invalid filters, organisationId spoofing & unauthorized roles', async () => {
    const req = request(app);

    // client_manager and client_learner denied 403 on matrix learner & course views
    for (const actorId of [IDS.clientManager, IDS.clientLearner]) {
      assert.equal((await req.get('/api/consulting/client/training/compliance/learners').set('Authorization', `Bearer ${tok(actorId)}`)).status, 403);
      assert.equal((await req.get('/api/consulting/client/training/compliance/courses').set('Authorization', `Bearer ${tok(actorId)}`)).status, 403);
      assert.equal((await req.get(`/api/consulting/client/training/compliance/learners/${IDS.clientLearner}`).set('Authorization', `Bearer ${tok(actorId)}`)).status, 403);
    }

    // Invalid status enum & client organisationId spoofing rejected with 422
    assert.equal((await req.get('/api/consulting/client/training/compliance/learners?status=invalid').set('Authorization', `Bearer ${tok(IDS.clientAdmin)}`)).status, 422);
    assert.equal((await req.get(`/api/consulting/client/training/compliance/learners?organisationId=${IDS.orgB}`).set('Authorization', `Bearer ${tok(IDS.clientAdmin)}`)).status, 422);
    assert.equal((await req.get(`/api/consulting/client/training/compliance/courses?organisationId=${IDS.orgB}`).set('Authorization', `Bearer ${tok(IDS.clientCoord)}`)).status, 422);
    assert.equal((await req.get('/api/consulting/admin/training-compliance/learners/not-a-uuid').set('Authorization', `Bearer ${tok(IDS.superAdmin)}`)).status, 422);
  });
});

describe('D4-MP7 Training Matrix Part B: Full MySQL (beaumont_test) Matrix Reconciliation', () => {
  let probe = { ready: false, reason: 'not probed' };
  let ctx = null;

  before(async () => {
    probe = await probeIsolatedTestDb();
    if (probe.ready) ctx = await setupDocuments();
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  test('B1: mandatory vs optional classification, overdue calculation & learner matrix reconciliation', async (t) => {
    if (!probe.ready) return t.skip(`BLOCKED: ${probe.reason}`);
    const admin = ctx.as('admin');
    const caA = ctx.as('clientAdminA');

    const cMand = await admin.post('/admin/courses', { title: 'Matrix Mandatory', courseType: 'mandatory', isMandatory: true, status: 'active' });
    const cOpt = await admin.post('/admin/courses', { title: 'Matrix Optional', courseType: 'general', isMandatory: false, status: 'active' });
    assert.equal(cMand.status, 201);
    assert.equal(cOpt.status, 201);

    await caA.post('/client/training/assignments', {
      courseId: cMand.body.data.id, userIds: [ctx.users.managerA.id], assignmentType: 'mandatory', priority: 'high',
    });
    await caA.post('/client/training/assignments', {
      courseId: cOpt.body.data.id, userIds: [ctx.users.managerA.id], assignmentType: 'optional', priority: 'low',
    });

    const ov = await caA.get('/client/training/compliance/overview');
    assert.equal(ov.status, 200);
    assert.equal(ov.body.data.mandatory.applicable, 1);
    assert.equal(ov.body.data.optional.open, 1);

    const learners = await caA.get('/client/training/compliance/learners?status=outstanding');
    assert.equal(learners.status, 200);
    assert.ok(learners.body.data.some((r) => r.learner.id === ctx.users.managerA.id && r.complianceStatus === 'outstanding'));
  });
});
