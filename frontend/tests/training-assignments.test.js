import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  buildAssignmentListQuery,
  buildCreateAssignmentPayload,
  buildLearnerPickerQuery,
  buildUpdateAssignmentPayload,
  canManageTrainingAssignments,
  canReadTrainingAssignments,
  isAssignmentOpen,
  validateAssignmentDates,
  validateCancelReason,
  validateDateRange,
} from "../src/trainingAssignmentsUtils.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("buildCreateAssignmentPayload builds strict userIds or allEligibleMembers payloads", () => {
  const withUsers = buildCreateAssignmentPayload({
    courseId: "course-1",
    allEligibleMembers: false,
    memberRoles: ["client_learner"], // must be ignored when allEligibleMembers is false
    userIds: ["u1", "u2", "u1"],
    assignmentType: "mandatory",
    priority: "high",
    assignmentDate: "",
    dueDate: "2027-01-15",
    instructions: "   ",
  });
  assert.deepEqual(withUsers, {
    courseId: "course-1",
    assignmentType: "mandatory",
    priority: "high",
    userIds: ["u1", "u2"],
    dueDate: "2027-01-15",
  });
  assert.equal("allEligibleMembers" in withUsers, false);
  assert.equal("memberRoles" in withUsers, false);
  assert.equal("instructions" in withUsers, false);
  assert.equal("assignmentDate" in withUsers, false);

  const withAll = buildCreateAssignmentPayload({
    courseId: "course-2",
    allEligibleMembers: true,
    memberRoles: ["client_learner", "invalid_role"],
    userIds: ["u1"], // must be ignored when allEligibleMembers is true
    assignmentType: "optional",
    priority: "low",
    assignmentDate: "2026-12-25",
    dueDate: "2027-02-01",
    instructions: "Complete within Q1",
  });
  assert.deepEqual(withAll, {
    courseId: "course-2",
    assignmentType: "optional",
    priority: "low",
    allEligibleMembers: true,
    memberRoles: ["client_learner"],
    assignmentDate: "2026-12-25",
    dueDate: "2027-02-01",
    instructions: "Complete within Q1",
  });
  assert.equal("userIds" in withAll, false);
});

test("buildUpdateAssignmentPayload sends only changed fields and null when clearing dueDate/instructions", () => {
  const original = {
    assignmentType: "mandatory",
    priority: "normal",
    assignmentDate: "2026-12-25",
    dueDate: "2027-01-10",
    instructions: "Read module 1",
  };
  assert.equal(buildUpdateAssignmentPayload(original, { ...original }), null);

  const patch = buildUpdateAssignmentPayload(original, {
    assignmentType: "mandatory",
    priority: "urgent",
    assignmentDate: "2026-12-25",
    dueDate: "",
    instructions: "   ",
  });
  assert.deepEqual(patch, {
    priority: "urgent",
    dueDate: null,
    instructions: null,
  });
});

test("buildAssignmentListQuery and buildLearnerPickerQuery never send organisationId for clients", () => {
  const staffList = buildAssignmentListQuery(true, {
    organisationId: "org-1",
    status: "overdue",
    search: "alice",
    sort: "due_date",
    order: "asc",
    page: 2,
    pageSize: 20,
  });
  assert.match(staffList, /^\/admin\/training-assignments\?/);
  assert.match(staffList, /organisationId=org-1/);

  const clientList = buildAssignmentListQuery(false, {
    organisationId: "org-1",
    status: "open",
    sort: "priority",
    order: "desc",
    page: 1,
    pageSize: 20,
  });
  assert.match(clientList, /^\/client\/training\/assignments\?/);
  assert.equal(clientList.includes("organisationId"), false);

  const staffPicker = buildLearnerPickerQuery(true, { organisationId: "org-1", search: "bob", page: 1 });
  assert.match(staffPicker, /^\/admin\/training-compliance\/learners\?/);
  assert.match(staffPicker, /organisationId=org-1/);

  const clientPicker = buildLearnerPickerQuery(false, { organisationId: "org-1", search: "bob", page: 1 });
  assert.match(clientPicker, /^\/client\/training\/compliance\/learners\?/);
  assert.equal(clientPicker.includes("organisationId"), false);
});

test("date validation, cancel reason validation, and isAssignmentOpen enforce rules", () => {
  assert.equal(validateAssignmentDates({ assignmentDate: "2026-12-25", dueDate: "2026-12-25" }), null);
  assert.equal(validateAssignmentDates({ assignmentDate: "2026-12-25", dueDate: "2026-12-26" }), null);
  assert.ok(validateAssignmentDates({ assignmentDate: "2026-12-25", dueDate: "2026-12-24" }));
  assert.ok(validateAssignmentDates({ assignmentDate: "25-12-2026", dueDate: "" }));

  assert.equal(validateDateRange("2026-12-01", "2026-12-31"), null);
  assert.ok(validateDateRange("2026-12-31", "2026-12-01"));

  assert.ok(validateCancelReason("ab"));
  assert.equal(validateCancelReason("No longer required"), null);

  assert.equal(isAssignmentOpen({ status: "not_started" }), true);
  assert.equal(isAssignmentOpen({ status: "in_progress" }), true);
  assert.equal(isAssignmentOpen({ status: "overdue" }), true);
  assert.equal(isAssignmentOpen({ status: "completed" }), false);
  assert.equal(isAssignmentOpen({ status: "cancelled" }), false);
});

test("assignment visibility per role hides tab for client_manager and client_learner", () => {
  // Staff roles
  for (const role of ["super_admin", "admin", "trainer"]) {
    const perms = new Set(STAFF_PERMISSIONS[role]);
    const user = { userType: "staff", staffRole: role };
    assert.equal(canReadTrainingAssignments(user, perms), true, `${role} should read assignments`);
    assert.equal(canManageTrainingAssignments(user, perms), true, `${role} should manage assignments`);
  }
  const consultantPerms = new Set(STAFF_PERMISSIONS.consultant);
  assert.equal(canReadTrainingAssignments({ userType: "staff", staffRole: "consultant" }, consultantPerms), true);
  assert.equal(canManageTrainingAssignments({ userType: "staff", staffRole: "consultant" }, consultantPerms), false);

  // Client roles with org-wide training permissions
  for (const role of ["client_admin", "client_director", "client_training_coordinator"]) {
    const perms = new Set(CLIENT_PERMISSIONS[role]);
    const user = { userType: "client", clientRole: role };
    assert.equal(canReadTrainingAssignments(user, perms), true, `${role} should read assignments`);
    assert.equal(canManageTrainingAssignments(user, perms), true, `${role} should manage assignments`);
  }

  // client_manager gets 403 on these APIs by design -> hidden even if permissions are checked
  const managerPerms = new Set(CLIENT_PERMISSIONS.client_manager);
  const managerUser = { userType: "client", clientRole: "client_manager" };
  assert.equal(canReadTrainingAssignments(managerUser, managerPerms), false);
  assert.equal(canManageTrainingAssignments(managerUser, managerPerms), false);

  // client_learner must not see manager assignment tab
  const learnerPerms = new Set(CLIENT_PERMISSIONS.client_learner);
  const learnerUser = { userType: "client", clientRole: "client_learner" };
  assert.equal(canReadTrainingAssignments(learnerUser, learnerPerms), false);
  assert.equal(canManageTrainingAssignments(learnerUser, learnerPerms), false);
});

test("TrainingAssignments never calls /client/users", () => {
  const src = fs.readFileSync(path.resolve("frontend/src/components/TrainingAssignments.jsx"), "utf8");
  assert.equal(src.includes("/client/users"), false, "Must use compliance/learners instead of /client/users");
});
