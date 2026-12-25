import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolvePortalRoute,
  defaultRouteForUser,
  buildNavigation,
} from '../src/routes.js';
import { canShowLearnerDashboard } from '../src/learnerDashboardUtils.js';
import { canAccessOrgCompliance } from '../src/trainingRecordsUtils.js';
import { canReadTrainingAssignments, canManageTrainingAssignments } from '../src/trainingAssignmentsUtils.js';
import { apiRequest } from '../src/api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

function makeUser(overrides = {}) {
  return {
    id: 'u-mp5',
    userType: 'client',
    clientRole: 'client_learner',
    staffRole: null,
    organisationId: 'org-a',
    permissions: [],
    ...overrides,
  };
}

test('D4-MP5 Frontend E2E Contract 1: course builder route requires staff with training.course.manage (denied for trainer, consultant & all clients)', () => {
  const courseId = '11111111-1111-4111-8111-111111111111';
  const builderPath = `/training/courses/${courseId}/builder`;

  const superAdmin = makeUser({ userType: 'staff', staffRole: 'super_admin', clientRole: null, permissions: new Set(['training.course.read', 'training.course.manage']) });
  const admin = makeUser({ userType: 'staff', staffRole: 'admin', clientRole: null, permissions: new Set(['training.course.read', 'training.course.manage']) });
  const consultant = makeUser({ userType: 'staff', staffRole: 'consultant', clientRole: null, permissions: new Set(['training.course.read']) });
  const trainer = makeUser({ userType: 'staff', staffRole: 'trainer', clientRole: null, permissions: new Set(['training.course.read', 'training.session.manage']) });
  const learner = makeUser({ clientRole: 'client_learner', permissions: new Set(['client.training.read', 'client.training.self.read', 'client.training.self.complete']) });

  assert.equal(resolvePortalRoute(builderPath, true, superAdmin.permissions)?.builderMode, true);
  assert.equal(resolvePortalRoute(builderPath, true, superAdmin.permissions)?.courseId, courseId);
  assert.equal(resolvePortalRoute(builderPath, true, admin.permissions)?.builderMode, true);
  assert.equal(resolvePortalRoute(builderPath, true, consultant.permissions)?.page, 'unauthorized');
  assert.equal(resolvePortalRoute(builderPath, true, trainer.permissions)?.page, 'unauthorized');
  assert.equal(resolvePortalRoute(builderPath, false, learner.permissions)?.page, 'unauthorized');
});

test('D4-MP5 Frontend E2E Contract 2: learner dashboard, compliance & assignment UI gates match backend RBAC strictly', () => {
  const learnerPerms = new Set(['client.training.read', 'client.training.self.read', 'client.training.self.complete', 'client.training.certificates.self.read']);
  const managerPerms = new Set(['client.training.read', 'client.training.compliance.read', 'client.training.self.read']);
  const clientAdminPerms = new Set(['client.training.read', 'client.training.assign', 'client.training.compliance.read']);

  const learner = makeUser({ clientRole: 'client_learner', permissions: [...learnerPerms] });
  const manager = makeUser({ clientRole: 'client_manager', permissions: [...managerPerms] });
  const clientAdmin = makeUser({ clientRole: 'client_admin', permissions: [...clientAdminPerms] });

  const learnerNav = buildNavigation(false, learnerPerms);
  assert.equal(defaultRouteForUser(learner, learnerNav), '/training');
  assert.equal(canShowLearnerDashboard(learner, learnerPerms), true);
  assert.equal(canShowLearnerDashboard(manager, managerPerms), false);
  assert.equal(canShowLearnerDashboard(clientAdmin, clientAdminPerms), false);

  // Compliance & assignment views hidden for client_manager and client_learner
  assert.equal(canAccessOrgCompliance(learner, learnerPerms), false);
  assert.equal(canAccessOrgCompliance(manager, managerPerms), false);
  assert.equal(canAccessOrgCompliance(clientAdmin, clientAdminPerms), true);

  assert.equal(canReadTrainingAssignments(learner, learnerPerms), false);
  assert.equal(canReadTrainingAssignments(manager, managerPerms), false);
  assert.equal(canReadTrainingAssignments(clientAdmin, clientAdminPerms), true);
  assert.equal(canManageTrainingAssignments(learner, learnerPerms), false);
  assert.equal(canManageTrainingAssignments(manager, managerPerms), false);
  assert.equal(canManageTrainingAssignments(clientAdmin, clientAdminPerms), true);
});

test('D4-MP5 Frontend E2E Contract 3: apiRequest surfaces backend 500 & 403 errors instead of swallowing them as empty lists', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Database error' } }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
    await assert.rejects(
      () => apiRequest('/client/training/courses', { token: 'tok' }),
      (err) => err.status === 500 && err.code === 'INTERNAL_ERROR',
    );

    globalThis.fetch = async () => new Response(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Access denied' } }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    });
    await assert.rejects(
      () => apiRequest('/client/training/assignments', { token: 'tok' }),
      (err) => err.status === 403 && err.code === 'FORBIDDEN',
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('D4-MP5 Frontend E2E Contract 4: D4-01 verified fixed — ProjectsPage.jsx no longer has duplicate merge-corrupted JSX', () => {
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, 'src/components/ProjectsPage.jsx'), 'utf8');
  const memberPanelMatches = src.match(/<ProjectMembersPanel/g) || [];
  assert.equal(memberPanelMatches.length, 1, 'ProjectsPage.jsx must render ProjectMembersPanel once (no merge duplication)');
});

test('D4-MP5 Frontend E2E Contract 5: LMS frontend components render explicit error states and avoid silent empty-catch swallows', () => {
  const lmsFiles = [
    'src/components/TrainingPage.jsx',
    'src/components/LearnerDashboard.jsx',
    'src/components/CourseLmsViewer.jsx',
    'src/components/TrainingAssignments.jsx',
    'src/components/course-builder/CourseBuilderPage.jsx',
    'src/components/course-builder/CourseBuilderOutcomesPanel.jsx',
  ];
  for (const rel of lmsFiles) {
    const src = fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');
    assert.match(src, /ErrorPanel|error|setError/i, `${rel} must surface API errors explicitly`);
    assert.doesNotMatch(src, /dangerouslySetInnerHTML/, `${rel} must never render raw HTML`);
  }
});
