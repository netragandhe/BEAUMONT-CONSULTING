import test from 'node:test';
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
  certificateExpiryLabel,
  complianceStatusLabel,
} from '../src/trainingComplianceUtils.js';
import { availableReports } from '../src/routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

test('D4-MP7 Frontend 1: compliance dashboard visibility strictly matches backend RBAC (hides client_manager & client_learner)', () => {
  const staffCompliance = new Set(['training.compliance.read']);
  const clientCompliance = new Set(['client.training.compliance.read']);

  assert.equal(canViewTrainingComplianceDashboard({ userType: 'staff', staffRole: 'super_admin' }, staffCompliance), true);
  assert.equal(canViewTrainingComplianceDashboard({ userType: 'staff', staffRole: 'trainer' }, staffCompliance), true);
  assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_admin' }, clientCompliance), true);
  assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_director' }, clientCompliance), true);
  assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_training_coordinator' }, clientCompliance), true);

  // client_manager is explicitly blocked (backend denyProjectScoped -> 403)
  assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_manager' }, clientCompliance), false);
  assert.equal(canViewTrainingComplianceDashboard({ userType: 'client', clientRole: 'client_learner' }, new Set(['client.training.self.read'])), false);
});

test('D4-MP7 Frontend 2: client compliance query builders never leak organisationId and clamp pagination safely', () => {
  const clientOv = buildComplianceOverviewQuery(false, { organisationId: 'org-b', courseId: 'c-1' });
  assert.equal(clientOv.includes('organisationId'), false);
  assert.equal(clientOv, '/client/training/compliance/overview?courseId=c-1');

  const clientLearners = buildComplianceLearnersQuery(false, { organisationId: 'org-b', status: 'overdue', page: 0, pageSize: 500 });
  assert.equal(clientLearners.includes('organisationId'), false);
  assert.ok(clientLearners.includes('page=1'));
  assert.ok(clientLearners.includes('pageSize=100'));

  const clientCourses = buildComplianceCoursesQuery(false, { organisationId: 'org-b', courseId: 'c-1' });
  assert.equal(clientCourses.includes('organisationId'), false);

  const staffOv = buildComplianceOverviewQuery(true, { organisationId: 'org-a', courseId: 'c-1' });
  assert.equal(staffOv, '/admin/training-compliance/overview?organisationId=org-a&courseId=c-1');

  assert.equal(buildComplianceLearnerDetailPath(false, 'u/1'), '/client/training/compliance/learners/u%2F1');
});

test('D4-MP7 Frontend 3: percentage formatter never fabricates 0% or 100% on null/empty mandatory training', () => {
  assert.equal(formatCompliancePercentage(null), 'No mandatory training');
  assert.equal(formatCompliancePercentage(undefined), 'No mandatory training');
  assert.equal(formatCompliancePercentage(0), '0%');
  assert.equal(formatCompliancePercentage(66.6), '67%');
  assert.equal(formatCompliancePercentage(100), '100%');
  assert.equal(certificateExpiryLabel('renewal_pending'), 'Renewal pending');
  assert.equal(complianceStatusLabel('no_mandatory_training'), 'No mandatory training');
});

test('D4-MP7 Frontend 4: availableReports exposes training reports only to permitted roles and never exposes client-activity to clients', () => {
  const caReports = availableReports(false, new Set(['client.reports.read', 'client.reports.training.read'])).map((r) => r.type);
  assert.ok(caReports.includes('training-certificates'));
  assert.ok(caReports.includes('training-attendance'));
  assert.ok(!caReports.includes('client-activity'));

  const mgrReports = availableReports(false, new Set(['client.reports.read'])).map((r) => r.type);
  assert.ok(!mgrReports.includes('training-certificates'));
  assert.ok(!mgrReports.includes('training-attendance'));
  assert.ok(!mgrReports.includes('client-activity'));

  const learnerReports = availableReports(false, new Set(['client.training.self.read']));
  assert.equal(learnerReports.length, 0);

  const staffReports = availableReports(true, new Set(['report.read', 'report.training.read', 'report.activity.read'])).map((r) => r.type);
  assert.ok(staffReports.includes('client-activity'));
  assert.ok(staffReports.includes('training-certificates'));
});

test('D4-MP7 Frontend 5: TrainingComplianceDashboard surfaces explicit ErrorPanel states on API failure and never renders raw HTML', () => {
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/components/TrainingComplianceDashboard.jsx'), 'utf8');
  assert.match(src, /overviewState\.status === "error"[\s\S]*ErrorPanel/);
  assert.match(src, /learnersState\.status === "error"[\s\S]*ErrorPanel/);
  assert.match(src, /coursesState\.status === "error"[\s\S]*ErrorPanel/);
  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(src, /storageKey|storage_key/);
});
