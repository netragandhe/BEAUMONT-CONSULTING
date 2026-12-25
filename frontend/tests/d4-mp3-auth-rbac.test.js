import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { apiRequest, ApiError, setUnauthorizedHandler } from "../src/api.js";
import { buildNavigation, defaultRouteForUser, isLearnerUser, resolvePortalRoute } from "../src/routes.js";
import { defaultPortalBaseRoute, PORTAL_EXPERIENCES, resolvePortalExperience } from "../src/portals.js";
import { canShowLearnerDashboard } from "../src/learnerDashboardUtils.js";
import { canAccessOrgCompliance } from "../src/trainingRecordsUtils.js";
import { canManageTrainingAssignments, canReadTrainingAssignments } from "../src/trainingAssignmentsUtils.js";
import { canAccessCourseBuilder } from "../src/components/course-builder/courseBuilderUtils.js";
import { canEditProjectMembers, canViewProjectMembersPanel } from "../src/projectMembersUtils.js";

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const {
  DEFAULT_STAFF_PERMISSIONS,
  DEFAULT_CLIENT_PERMISSIONS,
} = require(path.join(REPO_ROOT, "backend/src/core/middleware/authorize.js"));
const { STAFF_ROLES, CLIENT_ROLES } = require(path.join(REPO_ROOT, "backend/src/core/constants/consulting.js"));

const staffPerms = (role) => new Set(DEFAULT_STAFF_PERMISSIONS[role] || []);
const clientPerms = (role) => new Set(DEFAULT_CLIENT_PERMISSIONS[role] || []);

test("D4-MP3 RBAC: actual repository roles match backend permission maps (4 staff, 5 client)", () => {
  assert.deepEqual(Object.keys(DEFAULT_STAFF_PERMISSIONS).sort(), [...STAFF_ROLES].sort());
  assert.deepEqual(Object.keys(DEFAULT_CLIENT_PERMISSIONS).sort(), [...CLIENT_ROLES].sort());
  assert.equal(STAFF_ROLES.length, 4);
  assert.equal(CLIENT_ROLES.length, 5);

  // Strict namespace separation: client roles never hold staff permissions; staff roles never hold client.*
  for (const role of CLIENT_ROLES) {
    for (const perm of DEFAULT_CLIENT_PERMISSIONS[role]) {
      assert.equal(perm.startsWith("client."), true, `${role} holds non-client permission: ${perm}`);
    }
  }
  for (const role of STAFF_ROLES) {
    for (const perm of DEFAULT_STAFF_PERMISSIONS[role]) {
      assert.equal(perm.startsWith("client."), false, `${role} holds client permission: ${perm}`);
    }
  }
});

test("D4-MP3 redirects: role-based default landing routes and portal experience resolution", () => {
  for (const role of STAFF_ROLES) {
    const user = { userType: "staff", staffRole: role, clientRole: null };
    const nav = buildNavigation(true, staffPerms(role));
    assert.equal(defaultRouteForUser(user, nav), "/overview", `staff ${role} should land on /overview`);
    assert.equal(resolvePortalExperience(user), PORTAL_EXPERIENCES.MANAGER);
    assert.equal(defaultPortalBaseRoute(user), "/overview");
    assert.equal(isLearnerUser(user), false);
  }

  // Consulting clients with project access land on /projects (after client.dashboard removal in d46de6f)
  for (const role of ["client_admin", "client_director", "client_manager"]) {
    const user = { userType: "client", staffRole: null, clientRole: role };
    const nav = buildNavigation(false, clientPerms(role));
    assert.equal(defaultRouteForUser(user, nav), "/projects", `${role} should land on /projects`);
    assert.equal(resolvePortalExperience(user), PORTAL_EXPERIENCES.CONSULTING);
  }

  // Training coordinator has no project.read -> lands on /training
  const coord = { userType: "client", staffRole: null, clientRole: "client_training_coordinator" };
  assert.equal(defaultRouteForUser(coord, buildNavigation(false, clientPerms("client_training_coordinator"))), "/training");

  // Learner lands on /training and resolves to LEARNER portal experience
  const learner = { userType: "client", staffRole: null, clientRole: "client_learner" };
  assert.equal(defaultRouteForUser(learner, buildNavigation(false, clientPerms("client_learner"))), "/training");
  assert.equal(resolvePortalExperience(learner), PORTAL_EXPERIENCES.LEARNER);
  assert.equal(defaultPortalBaseRoute(learner), "/training");
  assert.equal(isLearnerUser(learner), true);
});

test("D4-MP3 client/staff separation: all 5 client roles are denied every staff-only route", () => {
  const staffOnlyPaths = [
    "/overview",
    "/organisations",
    "/organisations/new",
    "/organisations/org-1",
    "/organisations/org-1/edit",
    "/staff",
    "/roles-permissions",
    "/audit-logs",
    "/training/courses/course-1/builder",
  ];
  for (const role of CLIENT_ROLES) {
    const perms = clientPerms(role);
    for (const p of staffOnlyPaths) {
      assert.equal(
        resolvePortalRoute(p, false, perms)?.page,
        "unauthorized",
        `client role ${role} must be denied ${p}`,
      );
    }
    assert.equal(canAccessCourseBuilder(false, perms), false);
    assert.equal(canViewProjectMembersPanel({ userType: "client", clientRole: role }, perms), false);
    assert.equal(canEditProjectMembers({ userType: "client", clientRole: role }, perms), false);
  }

  // Staff cannot open client-only /organisation route
  for (const role of STAFF_ROLES) {
    assert.equal(resolvePortalRoute("/organisation", true, staffPerms(role))?.page, "unauthorized");
  }
});

test("D4-MP3 staff RBAC matrix: exact route & builder boundaries across super_admin, admin, consultant, trainer", () => {
  // super_admin: full access including /roles-permissions and /staff
  assert.equal(resolvePortalRoute("/roles-permissions", true, staffPerms("super_admin"))?.page, "roles");
  assert.equal(resolvePortalRoute("/staff", true, staffPerms("super_admin"))?.page, "staff");
  assert.equal(resolvePortalRoute("/training/courses/c1/builder", true, staffPerms("super_admin"))?.builderMode, true);

  // admin: can read staff and build courses, cannot access /roles-permissions
  assert.equal(resolvePortalRoute("/staff", true, staffPerms("admin"))?.page, "staff");
  assert.equal(resolvePortalRoute("/roles-permissions", true, staffPerms("admin"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/training/courses/c1/builder", true, staffPerms("admin"))?.builderMode, true);

  // consultant: can access projects/documents/reports/training read, denied /staff, /audit-logs, /organisations/new, builder
  assert.equal(resolvePortalRoute("/projects", true, staffPerms("consultant"))?.page, "projects");
  assert.equal(resolvePortalRoute("/staff", true, staffPerms("consultant"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/audit-logs", true, staffPerms("consultant"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/organisations/new", true, staffPerms("consultant"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/training/courses/c1/builder", true, staffPerms("consultant"))?.page, "unauthorized");

  // trainer: can access training/documents/reports(training), denied projects/deliverables/staff/audit/builder
  assert.equal(resolvePortalRoute("/training", true, staffPerms("trainer"))?.page, "training");
  assert.equal(resolvePortalRoute("/documents", true, staffPerms("trainer"))?.page, "documents");
  assert.equal(resolvePortalRoute("/projects", true, staffPerms("trainer"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/deliverables", true, staffPerms("trainer"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/staff", true, staffPerms("trainer"))?.page, "unauthorized");
  assert.equal(resolvePortalRoute("/training/courses/c1/builder", true, staffPerms("trainer"))?.page, "unauthorized");
});

test("D4-MP3 learner & client manager restrictions: self-service isolation and compliance/assignment gates", () => {
  const learnerUser = { userType: "client", clientRole: "client_learner" };
  const learnerPerms = clientPerms("client_learner");
  const managerUser = { userType: "client", clientRole: "client_manager" };
  const managerPerms = clientPerms("client_manager");
  const adminUser = { userType: "client", clientRole: "client_admin" };
  const adminPerms = clientPerms("client_admin");

  // Learner allowed routes
  for (const allowed of ["/organisation", "/training", "/training/courses/c1", "/training/courses/c1/lessons/l1", "/training/quizzes/q1", "/notifications", "/support", "/settings", "/security"]) {
    const resolved = resolvePortalRoute(allowed, false, learnerPerms);
    assert.ok(resolved && resolved.page !== "unauthorized", `learner should be allowed ${allowed}`);
  }

  // Learner forbidden consulting & admin routes
  for (const denied of ["/projects", "/projects/p1", "/deliverables", "/documents", "/actions", "/meetings", "/messages", "/reports", "/training/courses/c1/builder"]) {
    assert.equal(resolvePortalRoute(denied, false, learnerPerms)?.page, "unauthorized", `learner must be denied ${denied}`);
  }

  // Dashboard & compliance/assignment gates
  assert.equal(canShowLearnerDashboard(learnerUser, learnerPerms), true);
  assert.equal(canShowLearnerDashboard(adminUser, adminPerms), false);
  assert.equal(canShowLearnerDashboard(managerUser, managerPerms), false);

  assert.equal(canAccessOrgCompliance(adminUser, adminPerms), true);
  assert.equal(canAccessOrgCompliance(managerUser, managerPerms), false);
  assert.equal(canAccessOrgCompliance(learnerUser, learnerPerms), false);

  assert.equal(canReadTrainingAssignments(adminUser, adminPerms), true);
  assert.equal(canManageTrainingAssignments(adminUser, adminPerms), true);
  assert.equal(canReadTrainingAssignments(managerUser, managerPerms), false);
  assert.equal(canManageTrainingAssignments(managerUser, managerPerms), false);
  assert.equal(canReadTrainingAssignments(learnerUser, learnerPerms), false);
  assert.equal(canManageTrainingAssignments(learnerUser, learnerPerms), false);
});

test("D4-MP3 auth lifecycle: Bearer header, 204 logout, 401 session-expiry hook, and skipUnauthorizedHook", async () => {
  const origFetch = globalThis.fetch;
  let capturedAuth = null;
  let expiredReason = null;
  setUnauthorizedHandler((msg) => { expiredReason = msg; });

  try {
    // Valid Bearer + 204 logout
    globalThis.fetch = async (_url, opts) => {
      capturedAuth = opts.headers.get("Authorization");
      return new Response(null, { status: 204 });
    };
    const logoutRes = await apiRequest("/auth/logout", { method: "POST", token: "jwt-token-xyz" });
    assert.equal(logoutRes, null);
    assert.equal(capturedAuth, "Bearer jwt-token-xyz");
    assert.equal(expiredReason, null);

    // 403 forbidden must NOT wipe session
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: "FORBIDDEN", message: "No permission" } }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
    await assert.rejects(
      () => apiRequest("/admin/staff", { token: "jwt-token-xyz" }),
      (err) => err instanceof ApiError && err.status === 403 && err.code === "FORBIDDEN",
    );
    assert.equal(expiredReason, null);

    // 401 on /auth/mfa/verify with skipUnauthorizedHook must NOT invoke hook
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Invalid code" } }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
    await assert.rejects(
      () => apiRequest("/auth/mfa/verify", { method: "POST", token: "jwt-token-xyz", body: { mfaToken: "m", code: "000000" }, skipUnauthorizedHook: true }),
      (err) => err instanceof ApiError && err.status === 401,
    );
    assert.equal(expiredReason, null);

    // 401 on expired/revoked session triggers unauthorized hook
    await assert.rejects(
      () => apiRequest("/auth/me", { token: "jwt-token-revoked" }),
      (err) => err instanceof ApiError && err.status === 401 && err.code === "UNAUTHENTICATED",
    );
    assert.equal(expiredReason, "Invalid code");
  } finally {
    globalThis.fetch = origFetch;
    setUnauthorizedHandler(null);
  }
});

test("D4-MP3 backend & frontend auth security invariants (JWT HS256, tokenVersion, archived orgs, /learner/login)", () => {
  const authMwSrc = fs.readFileSync(path.join(REPO_ROOT, "backend/src/core/middleware/authenticate.js"), "utf8");
  const membershipSrc = fs.readFileSync(path.join(REPO_ROOT, "backend/src/modules/consulting/memberships/membership.service.js"), "utf8");
  const appSrc = fs.readFileSync(path.join(REPO_ROOT, "frontend/src/App.jsx"), "utf8");

  assert.equal(authMwSrc.includes("JWT_ALGORITHM = 'HS256'"), true);
  assert.equal(authMwSrc.includes("principal.tokenVersion !== claims.tv"), true);
  assert.equal(authMwSrc.includes("membership.org_status === 'archived'"), true);
  assert.equal(membershipSrc.includes("You cannot change your own role or status"), true);
  assert.equal(appSrc.includes('"/learner/login"'), true);
  assert.equal(appSrc.includes('"/auth/logout"'), true);
  assert.equal(appSrc.includes('"/auth/mfa/verify"'), true);
});
