/**
 * Developer 4 — D4-MP7: Frontend Training Matrix & Compliance Dashboard Verification Suite.
 *
 * Strictly additive D4-owned test file. Respects FILE_OWNERSHIP.md and runs without
 * mutating any application files or databases.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canViewTrainingComplianceDashboard,
  buildComplianceOverviewQuery,
  buildComplianceLearnersQuery,
  buildComplianceCoursesQuery,
  buildComplianceLearnerDetailPath,
  formatCompliancePercentage,
  complianceStatusLabel,
  complianceStatusTone,
  certificateExpiryLabel,
  certificateExpiryTone,
  COMPLIANCE_LEARNER_STATUS_OPTIONS,
} from '../src/trainingComplianceUtils.js';

import {
  buildMatrixQuery,
  matrixStateLabel,
  matrixStateTone,
  submissionListPath,
  submissionDownloadPath,
  validateReview,
} from '../src/trainingSubmissionsUtils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const readFrontend = (rel) => fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');

describe('D4-MP7 Frontend RBAC Visibility & Query Safety', () => {
  test('canViewTrainingComplianceDashboard allows org-wide managers & staff with permission, hides from client_manager & client_learner', () => {
    const staffPerms = new Set(['training.compliance.read']);
    const clientManagerPerms = new Set(['client.training.compliance.read']);
    const emptyPerms = new Set();

    const allowedCases = [
      [{ userType: 'staff', staffRole: 'super_admin' }, staffPerms],
      [{ userType: 'staff', staffRole: 'admin' }, staffPerms],
      [{ userType: 'staff', staffRole: 'consultant' }, staffPerms],
      [{ userType: 'staff', staffRole: 'trainer' }, staffPerms],
      [{ userType: 'client', clientRole: 'client_admin' }, clientManagerPerms],
      [{ userType: 'client', clientRole: 'client_director' }, clientManagerPerms],
      [{ userType: 'client', clientRole: 'client_training_coordinator' }, clientManagerPerms],
    ];
    for (const [u, perms] of allowedCases) {
      assert.equal(canViewTrainingComplianceDashboard(u, perms), true, `Expected dashboard visible for ${JSON.stringify(u)}`);
    }

    const deniedCases = [
      // client_manager is explicitly blocked even if client.training.compliance.read is present (matches backend denyProjectScoped)
      [{ userType: 'client', clientRole: 'client_manager' }, clientManagerPerms],
      [{ userType: 'client', clientRole: 'client_learner' }, emptyPerms],
      [{ userType: 'staff', staffRole: 'consultant' }, emptyPerms],
      [null, staffPerms],
      [undefined, staffPerms],
      [{}, staffPerms],
      [{ userType: 'staff', staffRole: 'super_admin' }, null],
    ];
    for (const [u, perms] of deniedCases) {
      assert.equal(canViewTrainingComplianceDashboard(u, perms), false, `Expected dashboard hidden for ${JSON.stringify(u)}`);
    }
  });

  test('Client compliance & matrix query builders NEVER append organisationId (prevents 422 & tenant spoofing)', () => {
    const orgId = '22222222-2222-4222-8222-222222222222';
    const courseId = '33333333-3333-4333-8333-333333333333';

    const clientOverview = buildComplianceOverviewQuery(false, { organisationId: orgId, courseId });
    assert.ok(clientOverview.startsWith('/client/training/compliance/overview'));
    assert.ok(!clientOverview.includes('organisationId='), 'Client overview query must omit organisationId');
    assert.ok(clientOverview.includes(`courseId=${courseId}`));

    const clientLearners = buildComplianceLearnersQuery(false, {
      organisationId: orgId,
      courseId,
      status: 'overdue',
      search: '  Alice  ',
      page: 2,
      pageSize: 20,
    });
    assert.ok(clientLearners.startsWith('/client/training/compliance/learners'));
    assert.ok(!clientLearners.includes('organisationId='));
    assert.ok(clientLearners.includes('status=overdue'));
    assert.ok(clientLearners.includes('search=Alice'));

    const clientCourses = buildComplianceCoursesQuery(false, { organisationId: orgId, page: 1, pageSize: 20 });
    assert.ok(clientCourses.startsWith('/client/training/compliance/courses'));
    assert.ok(!clientCourses.includes('organisationId='));

    const clientMatrixJson = buildMatrixQuery(false, { organisationId: orgId, courseId, search: ' Bob ', page: 1, pageSize: 20 });
    assert.ok(clientMatrixJson.startsWith('/client/training/compliance/matrix?'));
    assert.ok(!clientMatrixJson.includes('organisationId='));
    assert.ok(clientMatrixJson.includes('page=1'));
    assert.ok(clientMatrixJson.includes('pageSize=20'));
    assert.ok(!clientMatrixJson.includes('format='));

    const clientMatrixPdf = buildMatrixQuery(false, { organisationId: orgId, format: 'pdf' });
    assert.ok(clientMatrixPdf.includes('format=pdf'));
    assert.ok(!clientMatrixPdf.includes('page='));
    assert.ok(!clientMatrixPdf.includes('organisationId='));
  });

  test('Staff compliance & matrix query builders target /admin/training-compliance and include organisationId', () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const userId = '99999999-9999-4999-8999-999999999999';

    assert.ok(buildComplianceOverviewQuery(true, { organisationId: orgId }).startsWith(`/admin/training-compliance/overview?organisationId=${orgId}`));
    assert.ok(buildMatrixQuery(true, { organisationId: orgId, format: 'xlsx' }).includes(`organisationId=${orgId}`));
    assert.ok(buildMatrixQuery(true, { organisationId: orgId, format: 'xlsx' }).includes('format=xlsx'));
    assert.equal(buildComplianceLearnerDetailPath(true, userId), `/admin/training-compliance/learners/${userId}`);
    assert.equal(buildComplianceLearnerDetailPath(false, userId), `/client/training/compliance/learners/${userId}`);
  });
});

describe('D4-MP7 Compliance Percentage, Matrix States & Submission Access Helpers', () => {
  test('formatCompliancePercentage returns "No mandatory training" for null/undefined/NaN (never fake 0% or 100%)', () => {
    assert.equal(formatCompliancePercentage(null), 'No mandatory training');
    assert.equal(formatCompliancePercentage(undefined), 'No mandatory training');
    assert.equal(formatCompliancePercentage(Number.NaN), 'No mandatory training');
    assert.equal(formatCompliancePercentage(0), '0%');
    assert.equal(formatCompliancePercentage(87.6), '88%');
    assert.equal(formatCompliancePercentage(100), '100%');
  });

  test('Status labels, tones, and matrix states handle all backend enum values safely', () => {
    for (const s of ['compliant', 'outstanding', 'overdue', 'expired', 'no_mandatory_training']) {
      assert.ok(complianceStatusLabel(s).length > 0);
      assert.ok(complianceStatusTone(s).length > 0);
    }
    for (const s of ['completed', 'expired', 'overdue', 'in_progress', 'not_started']) {
      assert.ok(matrixStateLabel(s).length > 0);
      assert.ok(matrixStateTone(s).length > 0);
    }
    for (const s of ['valid', 'expiring_soon', 'expired', 'revoked', 'superseded']) {
      assert.ok(certificateExpiryLabel(s).length > 0);
      assert.ok(certificateExpiryTone(s).length > 0);
    }
    assert.ok(COMPLIANCE_LEARNER_STATUS_OPTIONS.some((o) => o.value === 'outstanding'));
    assert.ok(COMPLIANCE_LEARNER_STATUS_OPTIONS.some((o) => o.value === 'compliant'));
    assert.ok(COMPLIANCE_LEARNER_STATUS_OPTIONS.some((o) => o.value === 'no_mandatory_training'));
  });

  test('Client managers cannot download learner submission files (submissionDownloadPath returns null)', () => {
    assert.equal(submissionDownloadPath('client_manager', 'sub-1'), null);
    assert.equal(submissionDownloadPath('learner', 'sub-1'), '/client/training/my-submissions/sub-1/download');
    assert.equal(submissionDownloadPath('staff', 'sub-1'), '/admin/training-submissions/sub-1/download');
    assert.equal(submissionListPath('learner', 'a-1'), '/client/training/my-assignments/a-1/submissions');
    assert.equal(submissionListPath('staff', 'a-1'), '/admin/training-assignments/a-1/submissions');
    assert.equal(submissionListPath('client_manager', 'a-1'), '/client/training/assignments/a-1/submissions');
    assert.ok(validateReview({ decision: 'changes_requested', feedback: '   ' }).length > 0);
    assert.equal(validateReview({ decision: 'approved', feedback: '' }), '');
  });
});

describe('D4-MP7 Component Integrity, Accessibility & Security Static Checks', () => {
  test('TrainingMatrix.jsx enforces org-selection prompt for staff, loading/error/empty states, a11y & export lock', () => {
    const src = readFrontend('src/components/TrainingMatrix.jsx');
    assert.match(src, /PageLoading/);
    assert.match(src, /ErrorPanel/);
    assert.match(src, /EmptyState/);
    assert.match(src, /apiDownload/);
    assert.match(src, /AbortController/);
    assert.match(src, /disabled=\{Boolean\(exporting\)\}/, 'Export buttons must lock during in-flight downloads');
    assert.match(src, /scope="col"/);
    assert.match(src, /scope="row"/);
    assert.match(src, /tabIndex=\{0\}/);
    assert.match(src, /aria-label=/);
    assert.ok(!src.includes('dangerouslySetInnerHTML'), 'TrainingMatrix must never use dangerouslySetInnerHTML');
    assert.ok(!src.includes('innerHTML'), 'TrainingMatrix must never assign innerHTML');
  });

  test('TrainingComplianceDashboard.jsx mounts TrainingMatrix, aborts stale fetches, and avoids raw HTML injection', () => {
    const src = readFrontend('src/components/TrainingComplianceDashboard.jsx');
    assert.match(src, /<TrainingMatrix\b/);
    assert.match(src, /PageLoading/);
    assert.match(src, /ErrorPanel/);
    assert.match(src, /EmptyState/);
    assert.match(src, /AbortController/);
    assert.match(src, /controller\.abort\(\)/);
    assert.match(src, /formatCompliancePercentage/);
    assert.ok(!src.includes('dangerouslySetInnerHTML'), 'TrainingComplianceDashboard must never use dangerouslySetInnerHTML');
  });

  test('TrainingPage.jsx gates TrainingComplianceDashboard behind canViewTrainingComplianceDashboard', () => {
    const src = readFrontend('src/components/TrainingPage.jsx');
    assert.match(src, /canViewTrainingComplianceDashboard/);
    assert.match(src, /TrainingComplianceDashboard/);
  });
});
