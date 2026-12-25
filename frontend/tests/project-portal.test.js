import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  MAX_PROJECT_MEMBERS,
  addMemberId,
  buildProjectDeliverablesQuery,
  buildProjectMembersPayload,
  canEditProjectMembers,
  canViewProjectMembersPanel,
  removeMemberId,
} from "../src/projectMembersUtils.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("buildProjectMembersPayload deduplicates, caps at 200, and supports empty list", () => {
  assert.deepEqual(buildProjectMembersPayload([]), { userIds: [] });
  assert.deepEqual(buildProjectMembersPayload(["u1", " u2 ", "u1", ""]), { userIds: ["u1", "u2"] });

  const overLimit = Array.from({ length: 250 }, (_, i) => `user-${i}`);
  const payload = buildProjectMembersPayload(overLimit);
  assert.equal(payload.userIds.length, MAX_PROJECT_MEMBERS);
});

test("addMemberId and removeMemberId produce complete final member lists", () => {
  const afterAdd = addMemberId(["u1", "u2"], "u3");
  assert.deepEqual(afterAdd, ["u1", "u2", "u3"]);
  assert.deepEqual(addMemberId(afterAdd, "u2"), ["u1", "u2", "u3"]);

  const afterRemove = removeMemberId(afterAdd, "u2");
  assert.deepEqual(afterRemove, ["u1", "u3"]);
});

test("buildProjectDeliverablesQuery builds staff and client deliverable queries cleanly", () => {
  assert.equal(
    buildProjectDeliverablesQuery(true, "proj-1", { status: "awaiting_client_approval", page: 1, pageSize: 20 }),
    "/admin/deliverables?projectId=proj-1&status=awaiting_client_approval&page=1&pageSize=20",
  );
  assert.equal(
    buildProjectDeliverablesQuery(false, "proj-1", { status: "", page: 2, pageSize: 20 }),
    "/client/deliverables?projectId=proj-1&page=2&pageSize=20",
  );
});

test("ProjectMembersPanel visibility is restricted to staff with project.read/project.write", () => {
  for (const role of ["super_admin", "admin", "consultant"]) {
    const perms = new Set(STAFF_PERMISSIONS[role]);
    const user = { userType: "staff", staffRole: role };
    assert.equal(canViewProjectMembersPanel(user, perms), true, `${role} should view members`);
    assert.equal(canEditProjectMembers(user, perms), true, `${role} should edit members`);
  }

  const trainerPerms = new Set(STAFF_PERMISSIONS.trainer);
  assert.equal(canViewProjectMembersPanel({ userType: "staff", staffRole: "trainer" }, trainerPerms), false);
  assert.equal(canEditProjectMembers({ userType: "staff", staffRole: "trainer" }, trainerPerms), false);

  for (const role of Object.keys(CLIENT_PERMISSIONS)) {
    const perms = new Set(CLIENT_PERMISSIONS[role]);
    const user = { userType: "client", clientRole: role };
    assert.equal(canViewProjectMembersPanel(user, perms), false, `client ${role} must not view staff members panel`);
    assert.equal(canEditProjectMembers(user, perms), false, `client ${role} must not edit project members`);
  }
});

test("ProjectsPage keeps internal tasks and member management strictly staff-only", () => {
  const src = fs.readFileSync(path.resolve("frontend/src/components/ProjectsPage.jsx"), "utf8");
  assert.ok(src.includes("{isStaff && (") && src.includes("Internal project tasks"));
  assert.ok(src.includes("canViewMembers"));
  assert.equal(src.includes("/admin/projects/${encodeURIComponent(projectId)}/tasks") || src.includes("/admin/projects/"), true);
});
