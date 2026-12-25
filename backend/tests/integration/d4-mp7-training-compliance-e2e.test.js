'use strict';

/**
 * Developer 4 — D4-MP7: Training Compliance Dashboard & Monitoring E2E Test Suite.
 *
 * Strictly additive test file. Respects FILE_OWNERSHIP.md and never touches beaumont_dev.
 */

process.env.NODE_ENV = 'test';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../../src/app');
const { connectionUrl, getPrisma, closeDb } = require('../../src/config/database');
const db = require('../../src/database/db');
const { signAccessToken } = require('../../src/core/middleware/authenticate');
const { setupDocuments } = require('../helpers/documents.helper');

const IDS = {
  orgA: '11111111-1111-4111-8111-111111111111',
  orgB: '22222222-2222-4222-8222-222222222222',
  superAdmin: '97100000-0000-4000-8000-000000000001',
  consultant: '97100000-0000-4000-8000-000000000003',
  trainer: '97100000-0000-4000-8000-000000000004',
  clientAdmin: '97100000-0000-4000-8000-000000000011',
  clientManager: '97100000-0000-4000-8000-000000000013',
  clientLearner: '97100000-0000-4000-8000-000000000015',
};

const USERS = new Map([
  [IDS.superAdmin, { id: IDS.superAdmin, email: 'sa7c@d4.test', full_name: 'SA', user_type: 'staff', staff_role: 'super_admin', status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.consultant, { id: IDS.consultant, email: 'co7c@d4.test', full_name: 'Cons', user_type: 'staff', staff_role: 'consultant', status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.trainer, { id: IDS.trainer, email: 'tr7c@d4.test', full_name: 'Trainer', user_type: 'staff', staff_role: 'trainer', status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientAdmin, { id: IDS.clientAdmin, email: 'ca7c@d4.test', full_name: 'CA', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientManager, { id: IDS.clientManager, email: 'cm7c@d4.test', full_name: 'CM', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientLearner, { id: IDS.clientLearner, email: 'cl7c@d4.test', full_name: 'CL', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
]);

const MEMBERSHIPS = new Map([
  [IDS.clientAdmin, { organisation_id: IDS.orgA, role: 'client_admin', org_status: 'active' }],
  [IDS.clientManager, { organisation_id: IDS.orgA, role: 'client_manager', org_status: 'active' }],
  [IDS.clientLearner, { organisation_id: IDS.orgA, role: 'client_learner', org_status: 'active' }],
]);

const tok = (id) => signAccessToken({ id, token_version: 1 });

async function probeIsolatedTestDb() {
  const dbName = new URL(connectionUrl()).pathname.slice(1);
  if (!/_test$/i.test(dbName)) return { ready: false, reason: `Unsafe DB name "${dbName}"` };
  const p = getPrisma();
  try {
    const rows = await p.$queryRawUnsafe("SELECT COUNT(*) AS cnt FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'ct_certificates'");
    if (Number(rows?.[0]?.cnt ?? 0) === 0) return { ready: false, reason: `Test DB "${dbName}" has no ct_certificates table` };
    return { ready: true, dbName };
  } catch (err) {
    return { ready: false, reason: String(err?.message || '').replace(/\s+/g, ' ').trim() };
  } finally {
    await closeDb();
  }
}

describe('D4-MP7 Compliance Dashboard Part A: Monitoring Routes, RBAC & Filter Validation', () => {
  let app;
  let origFindOne;
  let origFindMany;
  let origFirst;

  before(() => {
    origFindOne = db.findOne;
    origFindMany = db.findMany;
    origFirst = db.first;
    db.findOne = async (table, cond) => (table === 'ct_users' && cond?.id ? USERS.get(cond.id) || null : null);
    db.findMany = async (table, cond) => (table === 'ct_staff_assignments' && cond?.user_id ? [{ organisation_id: IDS.orgA }] : []);
    db.first = async (stmt) => {
      const s = Array.isArray(stmt?.strings) ? stmt.strings.join('?') : '';
      if (s.includes('FROM ct_memberships')) return MEMBERSHIPS.get(stmt.values?.[0]) || null;
      return null;
    };
    app = createApp();
  });

  after(() => {
    db.findOne = origFindOne;
    db.findMany = origFindMany;
    db.first = origFirst;
  });

  test('A1: manual job trigger requires settings.write (consultant, trainer & all clients denied 403)', async () => {
    const req = request(app);
    for (const actorId of [IDS.consultant, IDS.trainer, IDS.clientAdmin, IDS.clientManager, IDS.clientLearner]) {
      const res = await req.post('/api/consulting/admin/training-compliance/jobs/certificate_reminders/run')
        .set('Authorization', `Bearer ${tok(actorId)}`);
      assert.equal(res.status, 403, `Expected 403 for ${actorId}, got ${res.status}`);
    }
  });

  test('A2: compliance monitoring routes reject reversed date ranges, unknown job names, spoofed orgIds & project-scoped client_manager', async () => {
    const req = request(app);

    // Date range validation: from > to rejected with 422
    assert.equal(
      (await req.get('/api/consulting/admin/training-compliance/email-deliveries?from=2026-12-31&to=2026-01-01')
        .set('Authorization', `Bearer ${tok(IDS.superAdmin)}`)).status,
      422,
    );
    assert.equal(
      (await req.post('/api/consulting/admin/training-compliance/jobs/nonexistent_job/run')
        .set('Authorization', `Bearer ${tok(IDS.superAdmin)}`)).status,
      422,
    );

    // Client monitoring rejects organisationId spoofing (422) and denies client_manager / client_learner (403)
    assert.equal(
      (await req.get(`/api/consulting/client/training/compliance/notifications-summary?organisationId=${IDS.orgB}`)
        .set('Authorization', `Bearer ${tok(IDS.clientAdmin)}`)).status,
      422,
    );
    for (const actorId of [IDS.clientManager, IDS.clientLearner]) {
      assert.equal((await req.get('/api/consulting/client/training/compliance/notifications-summary').set('Authorization', `Bearer ${tok(actorId)}`)).status, 403);
      assert.equal((await req.get('/api/consulting/client/training/compliance/email-deliveries').set('Authorization', `Bearer ${tok(actorId)}`)).status, 403);
      assert.equal((await req.get('/api/consulting/client/training/compliance/summary').set('Authorization', `Bearer ${tok(actorId)}`)).status, 403);
    }
  });
});

describe('D4-MP7 Compliance Dashboard Part B: Full MySQL (beaumont_test) Summary & Jobs Verification', () => {
  let probe = { ready: false, reason: 'not probed' };
  let ctx = null;

  before(async () => {
    probe = await probeIsolatedTestDb();
    if (probe.ready) ctx = await setupDocuments();
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  test('B1: admin & client compliance summaries, jobs status & notifications-summary reconcile with DB', async (t) => {
    if (!probe.ready) return t.skip(`BLOCKED: ${probe.reason}`);
    const sa = ctx.as('superAdmin');
    const caA = ctx.as('clientAdminA');

    const [sum, certs, jobs, notif] = await Promise.all([
      sa.get('/admin/training-compliance/summary'),
      sa.get('/admin/training-compliance/certificates'),
      sa.get('/admin/training-compliance/jobs'),
      sa.get('/admin/training-compliance/notifications-summary'),
    ]);
    assert.equal(sum.status, 200);
    assert.equal(certs.status, 200);
    assert.equal(jobs.status, 200);
    assert.equal(notif.status, 200);
    assert.equal(sum.body.data.totals.active, certs.body.meta.total);

    const caNotif = await caA.get('/client/training/compliance/notifications-summary');
    assert.equal(caNotif.status, 200);
  });
});
