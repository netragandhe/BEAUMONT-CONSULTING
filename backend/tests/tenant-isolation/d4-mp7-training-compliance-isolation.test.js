'use strict';

/**
 * Developer 4 — D4-MP7: Training Matrix & Compliance Cross-Organisation Tenant Isolation Suite.
 *
 * Strictly additive test file. Respects FILE_OWNERSHIP.md and never touches beaumont_dev.
 */

process.env.NODE_ENV = 'test';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { connectionUrl, getPrisma, closeDb } = require('../../src/config/database');
const compliance = require('../../src/modules/consulting/training-assignments/assignment.compliance');
const reportRepo = require('../../src/modules/consulting/reports/report.repository');
const { assertOrgInScope } = require('../../src/core/middleware/authorize');
const { setupDocuments } = require('../helpers/documents.helper');

const IDS = {
  orgA: '11111111-1111-4111-8111-111111111111',
  orgB: '22222222-2222-4222-8222-222222222222',
  userA: '97300000-0000-4000-8000-000000000011',
  trainerA: '97300000-0000-4000-8000-000000000004',
};

function sqlText(frag) {
  return Array.isArray(frag?.strings) ? frag.strings.join('?') : String(frag || '');
}

function sqlVals(frag) {
  return Array.isArray(frag?.values) ? frag.values : [];
}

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

describe('D4-MP7 Tenant Isolation Part A: SQL Binding & Cross-Org Scope Enforcement', () => {
  test('A1: applicableMandatorySql binds Org A strictly and never binds Org B; empty scope yields 1 = 0', () => {
    const scopeA = { all: false, organisationIds: [IDS.orgA], clientUserId: IDS.userA };
    const scopeEmpty = { all: false, organisationIds: [] };

    const fragA = compliance.applicableMandatorySql(scopeA, {}, '2026-12-25');
    assert.ok(sqlVals(fragA).includes(IDS.orgA));
    assert.ok(!sqlVals(fragA).includes(IDS.orgB));

    const fragEmpty = compliance.applicableMandatorySql(scopeEmpty, {}, '2026-12-25');
    assert.match(sqlText(fragEmpty), /1 = 0/);

    // Out-of-scope org lookup throws 404 (not 403)
    assert.throws(() => assertOrgInScope(scopeA, IDS.orgB), (err) => err.status === 404);
  });

  test('A2: all 6 training report SQL builders bind orgScope and trainer/project restrictions cleanly', () => {
    const scopeA = { all: false, organisationIds: [IDS.orgA], clientUserId: IDS.userA, restrictToProjectMembership: false };
    const scopeMgrA = { all: false, organisationIds: [IDS.orgA], clientUserId: IDS.userA, restrictToProjectMembership: true };
    const clientPrincipal = { id: IDS.userA, userType: 'client', clientRole: 'client_admin', organisationId: IDS.orgA };
    const trainerPrincipal = { id: IDS.trainerA, userType: 'staff', staffRole: 'trainer' };

    for (const type of ['training-attendance', 'training-certificates', 'training-assessments', 'certificate-compliance', 'training-assignments', 'training-compliance']) {
      const spec = reportRepo.buildReportQuery(type, scopeA, clientPrincipal, { organisationId: IDS.orgA });
      assert.ok(sqlVals(spec.statement).includes(IDS.orgA), `${type} must bind organisation A id`);
      assert.ok(!sqlVals(spec.statement).includes(IDS.orgB), `${type} must never bind org B id`);
    }

    // Trainer certificate-compliance report binds trainer_id
    const trCertSpec = reportRepo.buildReportQuery('certificate-compliance', { all: false, organisationIds: [IDS.orgA] }, trainerPrincipal, {});
    assert.ok(sqlVals(trCertSpec.statement).includes(IDS.trainerA));

    // organisation-compliance nulls training columns for project-restricted client_manager
    const mgrOrgSpec = reportRepo.buildReportQuery('organisation-compliance', scopeMgrA, { id: IDS.userA, userType: 'client', clientRole: 'client_manager', organisationId: IDS.orgA }, { organisationId: IDS.orgA, includeTraining: true });
    assert.match(sqlText(mgrOrgSpec.statement), /NULL AS training_bookings_total/);
  });
});

describe('D4-MP7 Tenant Isolation Part B: Full MySQL (beaumont_test) Cross-Org Compliance Isolation', () => {
  let probe = { ready: false, reason: 'not probed' };
  let ctx = null;

  before(async () => {
    probe = await probeIsolatedTestDb();
    if (probe.ready) ctx = await setupDocuments();
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  test('B1: Org A client_admin cannot read Org B learner record or Org B compliance summary', async (t) => {
    if (!probe.ready) return t.skip(`BLOCKED: ${probe.reason}`);
    const caA = ctx.as('clientAdminA');
    assert.equal((await caA.get(`/client/training/compliance/learners/${ctx.users.clientAdminB.id}`)).status, 404);
    assert.equal((await caA.get(`/client/training/compliance/learners/${ctx.users.clientAdminB.id}/outcomes`)).status, 404);

    // Consultant assigned only to Org A gets 404 on Org B compliance summary
    const consA = ctx.as('consultantA');
    assert.equal((await consA.get(`/admin/training-compliance/overview?organisationId=${ctx.orgs.B.id}`)).status, 404);
    assert.equal((await consA.get(`/admin/reports/training-compliance?organisationId=${ctx.orgs.B.id}`)).status, 404);
  });
});
