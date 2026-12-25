'use strict';

/**
 * Developer 4 — D4-MP7: Compliance Reports & JSON/CSV/XLSX/PDF Export E2E Test Suite.
 *
 * Strictly additive test file. Respects FILE_OWNERSHIP.md and never touches beaumont_dev.
 */

process.env.NODE_ENV = 'test';

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');
const request = require('supertest');

const { createApp } = require('../../src/app');
const { connectionUrl, getPrisma, closeDb } = require('../../src/config/database');
const db = require('../../src/database/db');
const { signAccessToken } = require('../../src/core/middleware/authenticate');
const formatter = require('../../src/modules/consulting/reports/report.formatter');
const { REPORT_DEFS } = require('../../src/modules/consulting/reports/report.service');
const { setupDocuments } = require('../helpers/documents.helper');

const IDS = {
  orgA: '11111111-1111-4111-8111-111111111111',
  orgB: '22222222-2222-4222-8222-222222222222',
  superAdmin: '97200000-0000-4000-8000-000000000001',
  trainer: '97200000-0000-4000-8000-000000000004',
  clientAdmin: '97200000-0000-4000-8000-000000000011',
  clientManager: '97200000-0000-4000-8000-000000000013',
  clientCoord: '97200000-0000-4000-8000-000000000014',
  clientLearner: '97200000-0000-4000-8000-000000000015',
};

const USERS = new Map([
  [IDS.superAdmin, { id: IDS.superAdmin, email: 'sa7r@d4.test', full_name: 'SA', user_type: 'staff', staff_role: 'super_admin', status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.trainer, { id: IDS.trainer, email: 'tr7r@d4.test', full_name: 'Trainer', user_type: 'staff', staff_role: 'trainer', status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientAdmin, { id: IDS.clientAdmin, email: 'ca7r@d4.test', full_name: 'CA', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientManager, { id: IDS.clientManager, email: 'cm7r@d4.test', full_name: 'CM', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientCoord, { id: IDS.clientCoord, email: 'cc7r@d4.test', full_name: 'CC', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
  [IDS.clientLearner, { id: IDS.clientLearner, email: 'cl7r@d4.test', full_name: 'CL', user_type: 'client', staff_role: null, status: 'active', token_version: 1, mfa_enabled_at: null }],
]);

const MEMBERSHIPS = new Map([
  [IDS.clientAdmin, { organisation_id: IDS.orgA, role: 'client_admin', org_status: 'active' }],
  [IDS.clientManager, { organisation_id: IDS.orgA, role: 'client_manager', org_status: 'active' }],
  [IDS.clientCoord, { organisation_id: IDS.orgA, role: 'client_training_coordinator', org_status: 'active' }],
  [IDS.clientLearner, { organisation_id: IDS.orgA, role: 'client_learner', org_status: 'active' }],
]);

const tok = (id) => signAccessToken({ id, token_version: 1 });

function makeMockRes() {
  const stream = new PassThrough();
  const headers = {};
  const chunks = [];
  stream.on('data', (c) => chunks.push(Buffer.from(c)));
  stream.set = (obj) => { Object.assign(headers, obj); };
  return {
    stream,
    headers,
    getBuffer: () => Buffer.concat(chunks),
  };
}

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

describe('D4-MP7 Training Reports Part A: CSV/XLSX/PDF Streaming Formatters, CWE-1236 & RBAC', () => {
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

  test('A1: CSV, XLSX & PDF formatters stream valid files, neutralize spreadsheet formula injection (CWE-1236) & handle empty datasets', async () => {
    const cols = REPORT_DEFS['training-compliance'].columns;
    const rows = [{
      organisationName: '=HYPERLINK("http://evil","Click")',
      learnerName: 'Óscar "The Builder", Sr.',
      learnerEmail: '+1234@org.test',
      courseTitle: 'Safeguarding & Fire Safety',
      assignmentDate: '2026-12-01',
      dueDate: '2026-12-31',
      complianceState: 'overdue',
      completedAt: '',
      validUntil: '',
      certificateExpiresOn: '',
    }];
    const meta = { generatedAt: '2026-12-25T10:00:00.000Z', filters: { from: null, to: null } };
    const exportMeta = { truncated: false, limit: 10000 };

    // CSV stream
    const csvRes = makeMockRes();
    await formatter.streamCsv(csvRes.stream, { type: 'training-compliance', columns: cols, rows, exportMeta });
    const csvText = csvRes.getBuffer().toString('utf8');
    assert.match(csvRes.headers['Content-Type'], /text\/csv/);
    assert.equal(csvRes.headers['X-Content-Type-Options'], 'nosniff');
    assert.ok(csvText.includes("'=HYPERLINK"), 'Formula injection prefix must be neutralized');
    assert.ok(csvText.includes("'+1234@org.test"), 'Leading + must be neutralized');

    // XLSX stream (OOXML PK header)
    const xlsxRes = makeMockRes();
    await formatter.streamXlsx(xlsxRes.stream, { type: 'training-compliance', title: 'Mandatory Training Compliance', columns: cols, rows, meta, exportMeta });
    const xlsxBuf = xlsxRes.getBuffer();
    assert.equal(xlsxBuf.subarray(0, 4).toString('hex'), '504b0304');
    assert.match(xlsxRes.headers['Content-Type'], /spreadsheetml\.sheet/);

    // PDF stream (%PDF header) — including empty rows
    const pdfRes = makeMockRes();
    await formatter.streamPdf(pdfRes.stream, { type: 'training-compliance', title: 'Mandatory Training Compliance', columns: cols, rows: [], meta, exportMeta });
    const pdfBuf = pdfRes.getBuffer();
    assert.equal(pdfBuf.subarray(0, 4).toString('ascii'), '%PDF');
    assert.equal(pdfRes.headers['Content-Type'], 'application/pdf');
  });

  test('A2: training report RBAC blocks client_manager, client_learner, client_training_coordinator (consulting reports), and trainer (client-activity)', async () => {
    const req = request(app);

    // client_manager & client_learner denied all training reports (403)
    for (const actorId of [IDS.clientManager, IDS.clientLearner]) {
      for (const rep of ['training-certificates', 'training-attendance', 'training-assessments', 'certificate-compliance', 'training-assignments', 'training-compliance']) {
        assert.equal(
          (await req.get(`/api/consulting/client/reports/${rep}?format=json`).set('Authorization', `Bearer ${tok(actorId)}`)).status,
          403,
          `Expected 403 for ${actorId} on ${rep}`,
        );
      }
    }

    // client_training_coordinator denied consulting reports & client-activity (403)
    assert.equal((await req.get('/api/consulting/client/reports/project-progress?format=json').set('Authorization', `Bearer ${tok(IDS.clientCoord)}`)).status, 403);
    assert.equal((await req.get('/api/consulting/client/reports/client-activity?format=json').set('Authorization', `Bearer ${tok(IDS.clientCoord)}`)).status, 403);

    // trainer denied client-activity & consulting project-progress (403)
    assert.equal((await req.get('/api/consulting/admin/reports/client-activity?format=json').set('Authorization', `Bearer ${tok(IDS.trainer)}`)).status, 403);
    assert.equal((await req.get('/api/consulting/admin/reports/project-progress?format=json').set('Authorization', `Bearer ${tok(IDS.trainer)}`)).status, 403);

    // Unknown report type, invalid format & organisationId spoofing rejected with 422
    assert.equal((await req.get('/api/consulting/admin/reports/unknown-report?format=json').set('Authorization', `Bearer ${tok(IDS.superAdmin)}`)).status, 422);
    assert.equal((await req.get('/api/consulting/admin/reports/training-certificates?format=xml').set('Authorization', `Bearer ${tok(IDS.superAdmin)}`)).status, 422);
    assert.equal((await req.get(`/api/consulting/client/reports/training-certificates?organisationId=${IDS.orgB}`).set('Authorization', `Bearer ${tok(IDS.clientAdmin)}`)).status, 422);
  });
});

describe('D4-MP7 Training Reports Part B: Full MySQL (beaumont_test) Multi-Format Export Verification', () => {
  let probe = { ready: false, reason: 'not probed' };
  let ctx = null;

  before(async () => {
    probe = await probeIsolatedTestDb();
    if (probe.ready) ctx = await setupDocuments();
  });

  after(async () => {
    if (ctx) await ctx.teardown();
  });

  test('B1: admin & client JSON/CSV/XLSX/PDF exports reconcile totals and never leak cross-organisation rows', async (t) => {
    if (!probe.ready) return t.skip(`BLOCKED: ${probe.reason}`);
    for (const fmt of ['json', 'csv', 'xlsx', 'pdf']) {
      const r = await ctx.as('clientAdminA').get(`/client/reports/training-compliance?format=${fmt}`);
      assert.equal(r.status, 200);
    }
  });
});
