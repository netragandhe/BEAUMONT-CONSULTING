'use strict';

/**
 * Developer 4 — D4-MP7: Training Report & Monitoring IDOR Security Audit Suite.
 *
 * Strictly additive security test file. Tracks security invariants and confirmed findings
 * without modifying D1/D2/D3 files.
 */

process.env.NODE_ENV = 'test';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { REPORT_DEFS } = require('../../src/modules/consulting/reports/report.service');
const formatter = require('../../src/modules/consulting/reports/report.formatter');

const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

describe('D4-MP7 Training Report & Compliance Security Invariants', () => {
  test('S1: every training report definition omits internal secret/storage/password columns', () => {
    const forbidden = /password|token|secret|storage_key|storageKey|mfa/i;
    for (const [type, def] of Object.entries(REPORT_DEFS)) {
      for (const col of def.columns) {
        assert.doesNotMatch(col.key, forbidden, `Report ${type} must never expose ${col.key}`);
      }
    }
  });

  test('S2: client-activity audit report is strictly staff-only (clientPermission === null)', () => {
    assert.equal(REPORT_DEFS['client-activity'].clientPermission, null);
    assert.equal(REPORT_DEFS['client-activity'].staffPermission, 'report.activity.read');
  });

  test('S3: spreadsheet formula neutralization protects =, +, -, @, tab and CR prefixes', () => {
    for (const dangerous of ['=SUM(A1:A2)', '+cmd|calc', '-2+3', '@SUM(1,2)', '\t=1', '\r=1']) {
      const sanitized = formatter.sanitizeSpreadsheetValue(dangerous);
      assert.equal(sanitized.startsWith("'"), true, `Expected leading apostrophe for ${JSON.stringify(dangerous)}`);
    }
    assert.equal(formatter.sanitizeSpreadsheetValue('Normal Value'), 'Normal Value');
    assert.equal(formatter.sanitizeSpreadsheetValue(42), 42);
    assert.equal(formatter.sanitizeSpreadsheetValue(true), 'Yes');
    assert.equal(formatter.sanitizeSpreadsheetValue(false), 'No');
  });

  test('S4: monitoring routes mask recipient emails in email-delivery listings and hide mail config from clients', () => {
    const monSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'src/modules/consulting/jobs/monitoring.routes.js'), 'utf8');
    assert.match(monSrc, /listDeliveries\(req\.scope,\s*req\.valid\.query,\s*\{\s*maskEmail:\s*true\s*\}\)/);
    assert.match(monSrc, /notificationsSummary\(req\.scope,\s*\{\},\s*\{\s*includeMailStatus:\s*false\s*\}\)/);
    assert.match(monSrc, /denyProjectScoped/);
  });

  test('S5: D4-MP7-01 & D4-MP7-02 audit observations documented against actual source', () => {
    // D4-MP7-01: /admin/training-compliance/jobs uses training.compliance.read without scope.all check
    const monSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'src/modules/consulting/jobs/monitoring.routes.js'), 'utf8');
    assert.match(monSrc, /'\/training-compliance\/jobs',\s*\n\s*requirePermission\('training\.compliance\.read'\)/);
    // D4-MP7-02: report.formatter.js sets Cache-Control: 'no-store' (missing 'private')
    const fmtSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'src/modules/consulting/reports/report.formatter.js'), 'utf8');
    assert.match(fmtSrc, /'Cache-Control':\s*'no-store'/);
  });
});
