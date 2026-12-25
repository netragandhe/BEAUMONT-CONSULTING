import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { availableReports, buildNavigation, defaultRouteForUser, resolvePortalRoute } from "../src/routes.js";

// Load backend authorize.js directly so frontend role checks are verified against the real backend registry.
const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("staff navigation and route guards match backend permissions for all 4 staff roles", () => {
  // super_admin sees full staff workspace including audit logs and settings
  const sa = new Set(STAFF_PERMISSIONS.super_admin);
  const saNav = buildNavigation(true, sa).map((i) => i.id);
  for (const id of ["dashboard", "organisations", "staff", "projects", "deliverables", "documents", "actions", "meetings", "training", "messages", "notifications", "reports", "support", "settings", "audit"]) {
    assert.ok(saNav.includes(id), `super_admin should see ${id}`);
  }
  assert.equal(resolvePortalRoute("/documents/abc-123", true, sa).page, "documents");
  assert.equal(resolvePortalRoute("/audit-logs", true, sa).page, "audit");
  assert.equal(resolvePortalRoute("/organisation", true, sa).page, "unauthorized");

  // admin matches staff permissions (no staff.manage, no settings.write)
  const ad = new Set(STAFF_PERMISSIONS.admin);
  assert.equal(resolvePortalRoute("/staff", true, ad).page, "staff");
  assert.equal(resolvePortalRoute("/audit-logs", true, ad).page, "audit");

  // consultant cannot access staff, audit-logs, or global organisations create
  const co = new Set(STAFF_PERMISSIONS.consultant);
  assert.equal(resolvePortalRoute("/projects", true, co).page, "projects");
  assert.equal(resolvePortalRoute("/documents", true, co).page, "documents");
  assert.equal(resolvePortalRoute("/staff", true, co).page, "unauthorized");
  assert.equal(resolvePortalRoute("/audit-logs", true, co).page, "unauthorized");
  assert.equal(resolvePortalRoute("/organisations/new", true, co).page, "unauthorized");

  // trainer sees dashboard, documents (read-only), training, notifications, training reports, security
  const tr = new Set(STAFF_PERMISSIONS.trainer);
  const trNav = buildNavigation(true, tr).map((i) => i.id);
  assert.ok(trNav.includes("documents"));
  assert.ok(trNav.includes("training"));
  assert.ok(trNav.includes("reports"));
  assert.equal(trNav.includes("projects"), false);
  assert.equal(trNav.includes("actions"), false);
  assert.equal(resolvePortalRoute("/projects", true, tr).page, "unauthorized");
  assert.deepEqual(
    availableReports(true, tr).map((r) => r.type),
    ["training-attendance", "training-certificates"],
  );
});

test("client navigation and route guards match backend permissions for all 4 client roles", () => {
  for (const role of ["client_admin", "client_director", "client_manager", "client_training_coordinator"]) {
    const perms = new Set(CLIENT_PERMISSIONS[role]);
    assert.equal(resolvePortalRoute("/organisations", false, perms).page, "unauthorized", `${role} must not access /organisations`);
    assert.equal(resolvePortalRoute("/staff", false, perms).page, "unauthorized", `${role} must not access /staff`);
    assert.equal(resolvePortalRoute("/audit-logs", false, perms).page, "unauthorized", `${role} must not access /audit-logs`);
    assert.equal(resolvePortalRoute("/organisation", false, perms).page, "organisation", `${role} should access /organisation`);
    assert.equal(resolvePortalRoute("/documents", false, perms).page, "documents", `${role} should access /documents`);
    assert.equal(
      availableReports(false, perms).some((r) => r.type === "client-activity"),
      false,
      `${role} must never see client-activity report`,
    );
  }

  // client_training_coordinator is restricted to dashboard, org, docs, training, notifications, training reports, settings, support
  const tc = new Set(CLIENT_PERMISSIONS.client_training_coordinator);
  assert.equal(resolvePortalRoute("/projects", false, tc).page, "unauthorized");
  assert.equal(resolvePortalRoute("/deliverables", false, tc).page, "unauthorized");
  assert.equal(resolvePortalRoute("/actions", false, tc).page, "unauthorized");
  assert.equal(resolvePortalRoute("/messages", false, tc).page, "unauthorized");
  assert.equal(resolvePortalRoute("/training", false, tc).page, "training");
  assert.deepEqual(
    availableReports(false, tc).map((r) => r.type),
    ["training-attendance", "training-certificates"],
  );
});

test("client_learner navigation and route guards match backend permissions", () => {
  const perms = new Set(CLIENT_PERMISSIONS.client_learner);
  const navIds = buildNavigation(false, perms).map((i) => i.id);
  for (const id of ["organisation", "training", "notifications", "support", "settings"]) {
    assert.ok(navIds.includes(id), `client_learner should see ${id}`);
  }
  for (const id of ["dashboard", "projects", "deliverables", "documents", "actions", "meetings", "messages", "reports"]) {
    assert.equal(navIds.includes(id), false, `client_learner must not see ${id}`);
  }
  assert.equal(resolvePortalRoute("/overview", false, perms).page, "unauthorized");
  assert.equal(resolvePortalRoute("/training", false, perms).page, "training");
  assert.equal(resolvePortalRoute("/training/sessions/sess-1", false, perms).page, "training");
  assert.equal(resolvePortalRoute("/training/sessions/sess-1", false, perms).sessionId, "sess-1");
  assert.equal(resolvePortalRoute("/projects", false, perms).page, "unauthorized");
  assert.equal(resolvePortalRoute("/documents", false, perms).page, "unauthorized");
  assert.equal(resolvePortalRoute("/organisations", false, perms).page, "unauthorized");
});

test("clients cannot access /overview and default routes send them to projects or training", () => {
  const saUser = { userType: "staff", staffRole: "super_admin" };
  const saNav = buildNavigation(true, new Set(STAFF_PERMISSIONS.super_admin));
  assert.equal(defaultRouteForUser(saUser, saNav), "/overview");
  for (const role of ["client_admin", "client_director", "client_manager", "client_training_coordinator", "client_learner"]) {
    const perms = new Set(CLIENT_PERMISSIONS[role]);
    assert.equal(perms.has("client.dashboard"), false, `${role} must not have client.dashboard`);
    assert.equal(buildNavigation(false, perms).some((i) => i.id === "dashboard"), false, `${role} nav must exclude dashboard`);
    assert.equal(resolvePortalRoute("/overview", false, perms).page, "unauthorized", `${role} must be blocked from /overview`);
  }
  assert.equal(defaultRouteForUser({ userType: "client", clientRole: "client_admin" }, buildNavigation(false, new Set(CLIENT_PERMISSIONS.client_admin))), "/projects");
  assert.equal(defaultRouteForUser({ userType: "client", clientRole: "client_director" }, buildNavigation(false, new Set(CLIENT_PERMISSIONS.client_director))), "/projects");
  assert.equal(defaultRouteForUser({ userType: "client", clientRole: "client_manager" }, buildNavigation(false, new Set(CLIENT_PERMISSIONS.client_manager))), "/projects");
  assert.equal(defaultRouteForUser({ userType: "client", clientRole: "client_training_coordinator" }, buildNavigation(false, new Set(CLIENT_PERMISSIONS.client_training_coordinator))), "/training");
  assert.equal(defaultRouteForUser({ userType: "client", clientRole: "client_learner" }, buildNavigation(false, new Set(CLIENT_PERMISSIONS.client_learner))), "/training");
});

test("notification deep links resolve cleanly for authorized roles", () => {
  const sa = new Set(STAFF_PERMISSIONS.super_admin);
  assert.deepEqual(resolvePortalRoute("/support/req-123", true, sa), { page: "support", requestId: "req-123", path: "/support/req-123" });
  assert.deepEqual(resolvePortalRoute("/actions/act-456", true, sa), { page: "actions", actionId: "act-456", path: "/actions/act-456" });
  assert.deepEqual(resolvePortalRoute("/meetings/mtg-789", true, sa), { page: "meetings", meetingId: "mtg-789", path: "/meetings/mtg-789" });
  assert.deepEqual(resolvePortalRoute("/training/sessions/sess-9", true, sa), {
    page: "training", sessionId: "sess-9", courseId: null, lessonId: null, quizId: null, path: "/training/sessions/sess-9",
  });

  const cl = new Set(CLIENT_PERMISSIONS.client_learner);
  assert.deepEqual(resolvePortalRoute("/support/req-123", false, cl), { page: "support", requestId: "req-123", path: "/support/req-123" });
  assert.equal(resolvePortalRoute("/actions/act-456", false, cl).page, "unauthorized");
  assert.equal(resolvePortalRoute("/meetings/mtg-789", false, cl).page, "unauthorized");
});

test("unknown or root paths return null so caller redirects cleanly", () => {
  const perms = new Set(STAFF_PERMISSIONS.super_admin);
  assert.equal(resolvePortalRoute("/", true, perms), null);
  assert.equal(resolvePortalRoute("/does-not-exist", true, perms), null);
});
