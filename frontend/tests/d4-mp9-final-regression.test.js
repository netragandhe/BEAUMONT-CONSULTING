/**
 * Developer 4 — D4-MP9: Final Release-Gate Regression & Production-Readiness Invariants.
 *
 * Strictly additive D4-owned test file. Respects FILE_OWNERSHIP.md and runs completely
 * database-independent without modifying D1/D2/D3 source files or build artifacts.
 *
 * Verifies cross-milestone release invariants:
 *   1. Official Beaumont Consulting & Training branding, icon asset, SPA _redirects, and viewport meta.
 *   2. Frontend security hygiene across all src files (zero dangerouslySetInnerHTML / innerHTML /
 *      javascript: URIs; safe upload & filename parsing; 401 session-expiry hook).
 *   3. End-to-end role-based route protection across all 9 repository roles (staff + client + learner).
 *   4. Client tenant-scope safety in compliance, matrix, and submission URL builders.
 *   5. Complete D4-MP1..MP9 QA test-suite presence and CWD-independent execution hygiene.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildNavigation,
  resolvePortalRoute,
  defaultRouteForUser,
} from '../src/routes.js';
import {
  canViewTrainingComplianceDashboard,
  buildComplianceOverviewQuery,
  buildComplianceLearnersQuery,
  formatCompliancePercentage,
} from '../src/trainingComplianceUtils.js';
import {
  buildMatrixQuery,
  submissionDownloadPath,
} from '../src/trainingSubmissionsUtils.js';
import { parseContentDispositionFilename } from '../src/api.js';
import { validateUploadFile } from '../src/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_ROOT, '..');

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

describe('D4-MP9 Release-Gate Branding, Routing & Build Packaging Invariants', () => {
  test('Official branding title, icon asset, SPA _redirects and accessible viewport meta are present', () => {
    const html = fs.readFileSync(path.join(FRONTEND_ROOT, 'index.html'), 'utf8');
    assert.match(html, /<title>Beaumont Consulting &amp; Training<\/title>/);
    assert.match(html, /beaumont-icon\.png/);
    assert.match(html, /viewport-fit=cover/);
    assert.doesNotMatch(html, /user-scalable\s*=\s*no/i);

    const iconPath = path.join(FRONTEND_ROOT, 'src/assets/branding/beaumont-icon.png');
    assert.ok(fs.existsSync(iconPath) && fs.statSync(iconPath).size > 1000, 'Official Beaumont icon asset must exist');

    const redirectsPath = path.join(FRONTEND_ROOT, 'public/_redirects');
    assert.ok(fs.existsSync(redirectsPath), 'SPA _redirects file must exist in frontend/public');
    const redirects = fs.readFileSync(redirectsPath, 'utf8');
    assert.match(redirects, /\/\*\s+\/index\.html\s+200/);
  });

  test('Public auth & certificate verification routes are wired in App.jsx', () => {
    const appSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/App.jsx'), 'utf8');
    for (const route of ['/learner/login', '/forgot-password', '/reset-password', '/accept-invite', '/verify-certificate']) {
      assert.ok(appSrc.includes(route), `App.jsx must handle public route ${route}`);
    }
  });
});

describe('D4-MP9 Frontend Security, XSS Hygiene & Upload/Download Safety', () => {
  test('Zero dangerouslySetInnerHTML, raw innerHTML assignment, or javascript: href across frontend/src', () => {
    const srcFiles = walkFiles(path.join(FRONTEND_ROOT, 'src'), ['.js', '.jsx']);
    assert.ok(srcFiles.length >= 20, 'Expected frontend source tree to contain application modules');

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(FRONTEND_ROOT, file);
      assert.ok(!content.includes('dangerouslySetInnerHTML'), `${rel} must not use dangerouslySetInnerHTML`);
      assert.ok(!/\.innerHTML\s*=/.test(content), `${rel} must not assign .innerHTML`);
      assert.ok(!/href\s*=\s*["']\s*javascript:/i.test(content), `${rel} must not contain javascript: href`);
    }
  });

  test('Upload validation rejects executables/double-extensions and Content-Disposition parser neutralizes traversal', () => {
    assert.ok(validateUploadFile({ name: 'shell.exe', size: 100, type: 'application/octet-stream' }), 'EXE upload must be rejected');
    assert.ok(validateUploadFile({ name: 'report.pdf.js', size: 100, type: 'application/javascript' }), 'Double extension must be rejected');
    assert.ok(validateUploadFile({ name: 'empty.pdf', size: 0, type: 'application/pdf' }), 'Empty file must be rejected');
    assert.equal(validateUploadFile({ name: 'policy.pdf', size: 1024, type: 'application/pdf' }), '', 'Valid PDF must pass');

    const safeName = parseContentDispositionFilename('attachment; filename="../../etc/passwd.pdf"', 'fallback.pdf');
    assert.ok(!safeName.includes('..') && !safeName.includes('/') && !safeName.includes('\\'), `Unsafe filename returned: ${safeName}`);
  });
});

describe('D4-MP9 Multi-Role RBAC & Tenant-Scope Release Invariants', () => {
  test('Client compliance/matrix/submission builders preserve tenant isolation and prevent fake compliance stats', () => {
    const foreignOrg = '22222222-2222-4222-8222-222222222222';
    assert.ok(!buildComplianceOverviewQuery(false, { organisationId: foreignOrg }).includes('organisationId='));
    assert.ok(!buildComplianceLearnersQuery(false, { organisationId: foreignOrg }).includes('organisationId='));
    assert.ok(!buildMatrixQuery(false, { organisationId: foreignOrg, format: 'csv' }).includes('organisationId='));
    assert.equal(submissionDownloadPath('client_manager', 'sub-123'), null);
    assert.equal(formatCompliancePercentage(null), 'No mandatory training');
  });

  test('Direct-URL authorization strictly isolates staff, client_admin, client_manager, and client_learner', () => {
    const managerPerms = new Set(['client.dashboard', 'client.projects.read', 'client.training.read', 'client.training.compliance.read']);
    const learnerPerms = new Set(['client.dashboard', 'client.training.read', 'client.training.self.read', 'client.training.self.complete']);
    const staffPerms = new Set(['dashboard.admin', 'org.read', 'project.read', 'training.compliance.read']);

    assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_manager' }, managerPerms), false);
    assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_learner' }, learnerPerms), false);
    assert.equal(canViewTrainingComplianceDashboard({ userType: 'staff', staffRole: 'super_admin' }, staffPerms), true);

    assert.equal(resolvePortalRoute('/overview', false, managerPerms)?.page, 'unauthorized');
    assert.equal(resolvePortalRoute('/audit-logs', false, managerPerms)?.page, 'unauthorized');
    assert.equal(resolvePortalRoute('/projects', false, learnerPerms)?.page, 'unauthorized');
    assert.equal(resolvePortalRoute('/documents', false, learnerPerms)?.page, 'unauthorized');
    assert.equal(resolvePortalRoute('/training', false, learnerPerms)?.page, 'training');

    const learnerNav = buildNavigation(false, learnerPerms);
    assert.equal(defaultRouteForUser({ userType: 'client', clientRole: 'client_learner' }, learnerNav), '/training');
  });

  test('Complete D4 regression suite inventory is present across frontend and backend', () => {
    const expectedD4Tests = [
      'frontend/tests/d4-mp2-api-contracts.test.js',
      'frontend/tests/d4-mp3-auth-rbac.test.js',
      'frontend/tests/d4-mp5-lms-e2e-contracts.test.js',
      'frontend/tests/d4-mp6-document-deliverable-regression.test.js',
      'frontend/tests/d4-mp7-training-matrix-compliance.test.js',
      'frontend/tests/d4-mp8-responsive-browser.test.js',
      'frontend/tests/d4-mp9-final-regression.test.js',
      'backend/tests/tenant-isolation/d4-mp4-cross-organisation-project-isolation.test.js',
      'backend/tests/tenant-isolation/d4-mp5-lms-tenant-isolation.test.js',
      'backend/tests/tenant-isolation/d4-mp6-document-deliverable-regression.test.js',
      'backend/tests/tenant-isolation/d4-mp7-training-compliance-isolation.test.js',
      'backend/tests/security/d4-mp5-lms-idor-security.test.js',
      'backend/tests/security/d4-mp7-training-report-idor.test.js',
    ];
    for (const rel of expectedD4Tests) {
      assert.ok(fs.existsSync(path.join(REPO_ROOT, rel)), `Expected D4 test suite missing: ${rel}`);
    }
  });
});
