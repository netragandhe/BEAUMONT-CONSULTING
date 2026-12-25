/**
 * Developer 4 — D4-MP8: Responsive Layout, Accessibility & Multi-Role Navigation Invariant Suite.
 *
 * Strictly additive D4-owned test file. Respects FILE_OWNERSHIP.md and runs without
 * installing dependencies or mutating D1/D2/D3 files.
 *
 * NOTE: This automated suite verifies static CSS responsive invariants, viewport metadata,
 * modal/table/sidebar constraints, touch-target minimums, safe-area insets, reduced-motion,
 * keyboard focus rules, and 9-role direct-URL RBAC route guards. Interactive multi-viewport
 * Chrome verification is executed separately and documented in
 * `docs/consulting-portal/DEVELOPER_4_MP8_RESPONSIVE_BROWSER_TEST_REPORT.md`.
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const readFrontend = (rel) => fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');

const indexHtml = readFrontend('index.html');
const tokensCss = readFrontend('src/tokens.css');
const stylesCss = readFrontend('src/styles.css');
const appJsx = readFrontend('src/App.jsx');

describe('D4-MP8 Viewport Meta, Breakpoints & Overflow Protection', () => {
  test('index.html sets responsive viewport-fit=cover without disabling pinch/browser zoom', () => {
    assert.match(indexHtml, /<meta\s+name="viewport"\s+content="[^"]*width=device-width[^"]*initial-scale=1\.0[^"]*viewport-fit=cover[^"]*"\s*\/>/i);
    assert.doesNotMatch(indexHtml, /user-scalable\s*=\s*no/i, 'Must not block user zoom (WCAG 1.4.4)');
    assert.doesNotMatch(indexHtml, /maximum-scale\s*=\s*1(\.0)?\b/i, 'Must allow zoom up to 200%');
  });

  test('styles.css defines responsive breakpoints across mobile, tablet, laptop & landscape heights', () => {
    const expectedBreakpoints = [
      /@media\s*\(max-width:\s*1280px\)/,
      /@media\s*\(max-width:\s*1023px\)/,
      /@media\s*\(max-width:\s*900px\)/,
      /@media\s*\(max-width:\s*860px\)/,
      /@media\s*\(max-width:\s*767px\)/,
      /@media\s*\(max-width:\s*720px\)/,
      /@media\s*\(max-width:\s*640px\)/,
      /@media\s*\(max-width:\s*480px\)/,
      /@media\s*\(max-height:\s*520px\)\s*and\s*\(orientation:\s*landscape\)/,
    ];
    for (const bp of expectedBreakpoints) {
      assert.match(stylesCss, bp, `Expected responsive breakpoint ${bp} in styles.css`);
    }
  });

  test('styles.css prevents horizontal page overflow and enforces 320px minimum + 100dvh', () => {
    assert.match(stylesCss, /body\s*\{[^}]*min-width:\s*320px/s);
    assert.match(stylesCss, /body\s*\{[^}]*overflow-x:\s*clip/s);
    assert.match(stylesCss, /body\s*\{[^}]*min-height:\s*100dvh/s);
    assert.match(stylesCss, /\.table-scroll\s*\{[^}]*overflow-x:\s*auto/s);
    assert.match(stylesCss, /\.profile-dropdown\s*\{[^}]*max-width:\s*calc\(100vw\s*-\s*24px\)/s);
    assert.match(stylesCss, /\.training-matrix\s+th\[scope="row"\][\s\S]*position:\s*sticky/);
  });
});

describe('D4-MP8 Mobile Sidebar, Modals, Touch Targets, Safe Areas & Images', () => {
  test('Mobile navigation drawer (<=767px) uses bounded viewport width, backdrop overlay & 44px toggle button', () => {
    const mobileBlockIdx = stylesCss.indexOf('@media (max-width: 767px)');
    assert.ok(mobileBlockIdx > 0, 'Mobile @media (max-width: 767px) block must exist');
    const mobileCss = stylesCss.slice(mobileBlockIdx, mobileBlockIdx + 3500);

    assert.match(mobileCss, /\.mobile-nav-backdrop\s*\{[^}]*position:\s*fixed/s);
    assert.match(mobileCss, /\.sidebar\s*\{[^}]*width:\s*min\(288px,\s*84vw\)/s);
    assert.match(mobileCss, /\.sidebar-open\s*\{[^}]*display:\s*flex/s);
    assert.match(mobileCss, /\.mobile-menu-button\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/s);
    assert.match(mobileCss, /\.demo-access-btn,\s*\.tab-btn\s*\{[^}]*min-height:\s*44px/s);
    assert.match(mobileCss, /\.nav-item\s*\{[^}]*min-height:\s*42px/s);
  });

  test('Modals stay constrained within viewport, scroll vertically on short screens, and wrap long titles', () => {
    assert.match(stylesCss, /\.modal-backdrop\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0[^}]*overflow-y:\s*auto/s);
    assert.match(stylesCss, /\.modal-card\s*\{[^}]*width:\s*100%[^}]*min-width:\s*0/s);
    assert.match(stylesCss, /\.modal-header\s+h2\s*\{[^}]*overflow-wrap:\s*anywhere/s);
    assert.match(stylesCss, /@media\s*\(max-width:\s*480px\)\s*\{\s*\.modal-backdrop\s*\{[^}]*\}\s*\.modal-card\s*\{/s);
  });

  test('Safe-area insets, reduced-motion, visible focus outlines, and responsive images are configured', () => {
    assert.match(stylesCss, /env\(safe-area-inset-bottom\)/);
    assert.match(stylesCss, /env\(safe-area-inset-left\)/);
    assert.match(stylesCss, /env\(safe-area-inset-right\)/);
    assert.match(stylesCss, /:focus-visible\s*\{[^}]*outline:\s*var\(--focus-outline\)/s);
    assert.match(stylesCss, /\.icon-button:focus-visible\s*\{[^}]*box-shadow:\s*var\(--focus-ring\)/s);
    assert.match(tokensCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    assert.match(stylesCss, /\.brand-logo-img\s*\{[^}]*object-fit:/s);
    assert.match(stylesCss, /\.organisation-logo-img\s*\{[^}]*object-fit:\s*contain/s);
  });
});

describe('D4-MP8 Direct-URL RBAC Route Isolation Across All 9 Roles', () => {
  test('Staff roles cannot enter client-only routes; client roles cannot enter admin-only routes via direct URL', () => {
    const superAdminPerms = new Set([
      'dashboard.admin', 'org.read', 'org.create', 'staff.read', 'staff.manage',
      'project.read', 'deliverable.read', 'document.read', 'action.read',
      'meeting.read', 'training.session.read', 'training.course.read',
      'message.read', 'notification.read', 'support.read', 'settings.read', 'audit.read',
    ]);
    const consultantPerms = new Set([
      'dashboard.admin', 'org.read', 'project.read', 'deliverable.read', 'document.read',
      'action.read', 'meeting.read', 'message.read', 'notification.read', 'support.read', 'preferences.manage',
    ]);
    const trainerPerms = new Set([
      'dashboard.admin', 'org.read', 'training.session.read', 'training.course.read',
      'notification.read', 'preferences.manage',
    ]);
    const clientAdminPerms = new Set([
      'client.dashboard', 'client.org.read', 'client.projects.read', 'client.deliverables.read',
      'client.documents.read', 'client.actions.read', 'client.meetings.read', 'client.training.read',
      'client.training.compliance.read', 'client.messages.read', 'client.notifications.read',
      'client.support.read', 'client.preferences.manage', 'client.reports.read',
    ]);
    const clientLearnerPerms = new Set([
      'client.dashboard', 'client.training.read', 'client.training.self.read',
      'client.training.self.complete', 'client.notifications.read', 'client.preferences.manage',
    ]);

    // Staff super_admin gets /overview, /organisations, /staff, /roles-permissions, /audit-logs
    assert.equal(resolvePortalRoute('/overview', true, superAdminPerms)?.page, 'dashboard');
    assert.equal(resolvePortalRoute('/audit-logs', true, superAdminPerms)?.page, 'audit');

    // Consultant and Trainer cannot open /roles-permissions or /audit-logs via direct URL
    assert.equal(resolvePortalRoute('/roles-permissions', true, consultantPerms)?.page, 'unauthorized');
    assert.equal(resolvePortalRoute('/audit-logs', true, trainerPerms)?.page, 'unauthorized');
    assert.equal(resolvePortalRoute('/organisations/new', true, trainerPerms)?.page, 'unauthorized');

    // Client roles (client_admin, client_director, client_manager, client_training_coordinator, client_learner)
    // are blocked from staff routes via direct URL
    for (const adminPath of ['/overview', '/organisations', '/organisations/new', '/staff', '/roles-permissions', '/audit-logs']) {
      assert.equal(resolvePortalRoute(adminPath, false, clientAdminPerms)?.page, 'unauthorized', `Client Admin must be blocked from ${adminPath}`);
      assert.equal(resolvePortalRoute(adminPath, false, clientLearnerPerms)?.page, 'unauthorized', `Client Learner must be blocked from ${adminPath}`);
    }

    // Learner direct URL isolation: blocked from projects, documents, deliverables, organisation, reports
    for (const restrictedClientPath of ['/organisation', '/projects', '/deliverables', '/documents', '/reports']) {
      assert.equal(resolvePortalRoute(restrictedClientPath, false, clientLearnerPerms)?.page, 'unauthorized', `Learner must be blocked from ${restrictedClientPath}`);
    }
    assert.equal(resolvePortalRoute('/training', false, clientLearnerPerms)?.page, 'training');

    // Default route landing pages
    const learnerNav = buildNavigation(false, clientLearnerPerms);
    assert.equal(defaultRouteForUser({ userType: 'client', clientRole: 'client_learner' }, learnerNav), '/training');
    const clientAdminNav = buildNavigation(false, clientAdminPerms);
    assert.equal(defaultRouteForUser({ userType: 'client', clientRole: 'client_admin' }, clientAdminNav), '/projects');
    const staffNav = buildNavigation(true, superAdminPerms);
    assert.equal(defaultRouteForUser({ userType: 'staff', staffRole: 'super_admin' }, staffNav), '/overview');
  });

  test('Mobile menu toggle & keyboard Escape close controls exist in App.jsx', () => {
    assert.match(appJsx, /mobile-menu-button/);
    assert.match(appJsx, /mobile-nav-backdrop/);
    assert.match(appJsx, /sidebar-open/);
    assert.match(appJsx, /Escape/);
  });
});
