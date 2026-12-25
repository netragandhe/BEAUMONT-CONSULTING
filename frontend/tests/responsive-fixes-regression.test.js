/**
 * Responsive UI Fixes Regression Suite (D4-MP8-01, D4-MP8-03, D4-MP8-04, D4-MP8-06,
 * D4-MP8-07, D4-MP8-08, D4-04, D4-MP7-03).
 *
 * Locks all targeted CSS, modal, accessibility, and token fixes against future regression.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_ROOT = path.resolve(__dirname, '..');
const readFrontend = (rel) => fs.readFileSync(path.join(FRONTEND_ROOT, rel), 'utf8');

const tokensCss = readFrontend('src/tokens.css');
const stylesCss = readFrontend('src/styles.css');
const sharedUi = readFrontend('src/components/SharedUI.jsx');
const complianceDash = readFrontend('src/components/TrainingComplianceDashboard.jsx');
const trainingMatrix = readFrontend('src/components/TrainingMatrix.jsx');

describe('Responsive Fixes Regression Locks', () => {
  test('D4-04: Zero undefined CSS custom properties referenced in styles.css', () => {
    const defs = new Set([...(tokensCss + stylesCss).matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map((m) => m[1]));
    const refs = new Set([...stylesCss.matchAll(/var\((--[a-zA-Z0-9_-]+)/g)].map((m) => m[1]));
    const missing = [...refs].filter((v) => !defs.has(v));
    assert.deepEqual(missing, [], `Undefined CSS variables found: ${missing.join(', ')}`);
    assert.ok(!complianceDash.includes('--danger'), 'TrainingComplianceDashboard must use --status-error-fg');
  });

  test('D4-MP8-01: Overflow containment across portal-main, panel, stack-md, table-scroll & modal-card', () => {
    assert.match(stylesCss, /\.portal-main\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%[^}]*overflow-x:\s*clip/s);
    assert.match(stylesCss, /\.panel\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%/s);
    assert.match(stylesCss, /\.module-panel\s*\{[^}]*overflow-x:\s*clip/s);
    assert.match(stylesCss, /\.stack-md\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%/s);
    assert.match(stylesCss, /\.table-scroll\s*\{[^}]*width:\s*100%[^}]*max-width:\s*100%[^}]*min-width:\s*0/s);
    assert.match(stylesCss, /\.modal-card\s*\{[^}]*max-width:\s*min\(560px,\s*100%\)[^}]*max-height:\s*calc\(100dvh\s*-\s*var\(--space-8\)\)[^}]*overflow:\s*hidden/s);
    assert.match(stylesCss, /\.modal-card-wide\s*\{[^}]*max-width:\s*min\(880px,\s*100%\)/s);
    assert.match(stylesCss, /\.modal-body\s*\{[^}]*overflow-y:\s*auto/s);
    assert.match(stylesCss, /\.training-filters\s*>\s*select,\s*\.training-filters\s*>\s*input/s);
  });

  test('D4-MP8-03: Topbar & breadcrumbs truncate cleanly without colliding with mobile bell icon', () => {
    assert.match(stylesCss, /\.topbar\s*\{[^}]*gap:\s*var\(--space-3\)/s);
    assert.match(stylesCss, /\.breadcrumbs\s*\{[^}]*flex:\s*1\s+1\s+0[^}]*min-width:\s*0[^}]*overflow:\s*hidden/s);
    assert.match(stylesCss, /\.breadcrumbs\s+strong\s*\{[^}]*min-width:\s*0[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/s);
    assert.match(stylesCss, /\.topbar-right\s*\{[^}]*flex-shrink:\s*0/s);
  });

  test('D4-MP8-04, D4-MP8-06 & D4-MP8-07: Tablet filter wrapping, table-panel filter padding & filename wrapping', () => {
    assert.match(stylesCss, /\.organisation-toolbar\s*\{[^}]*flex-wrap:\s*wrap/s);
    assert.match(stylesCss, /\.organisation-search\s*\{[^}]*flex:\s*1\s+1\s+260px/s);
    assert.match(stylesCss, /\.table-panel\s*>\s*\.filter-bar,\s*\.table-panel\s*>\s*\.learner-filter-bar\s*\{[^}]*padding:/s);
    assert.match(stylesCss, /\.docs-main\s+td:first-child\s*\{[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/s);
  });

  test('D4-MP8-08 & D4-MP7-03: Login footer AA contrast, modal focus management & matching ARIA heading IDs', () => {
    assert.match(stylesCss, /\.login-copyright\s*\{[^}]*color:\s*var\(--text-secondary\)/s);
    assert.match(sharedUi, /headingId/);
    assert.match(complianceDash, /headingId="mandatory-compliance-heading"/);
    assert.match(complianceDash, /headingId="compliance-by-learner-heading"/);
    assert.match(complianceDash, /headingId="compliance-by-course-heading"/);
    assert.match(complianceDash, /closeBtnRef\.current\?\.focus\(\)/);
    assert.match(complianceDash, /document\.body\.style\.overflow\s*=\s*"hidden"/);
    assert.match(trainingMatrix, /headingId="training-matrix-heading"/);
  });
});
