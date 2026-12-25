import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  assignmentActionLabel,
  assignmentStatusTone,
  buildMyAssignmentsQuery,
  canShowLearnerDashboard,
  formatAssignmentProgress,
  formatDueCountdown,
  normalizeRenewalCertificate,
  priorityTone,
} from "../src/learnerDashboardUtils.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("canShowLearnerDashboard allows only client_learner with client.training.self.read", () => {
  const learnerPerms = new Set(CLIENT_PERMISSIONS.client_learner);
  assert.equal(
    canShowLearnerDashboard({ userType: "client", clientRole: "client_learner" }, learnerPerms),
    true,
  );

  // Missing permission must hide dashboard
  assert.equal(
    canShowLearnerDashboard({ userType: "client", clientRole: "client_learner" }, new Set()),
    false,
  );

  // Other client roles must keep their existing training page
  for (const role of ["client_admin", "client_director", "client_manager", "client_training_coordinator"]) {
    assert.equal(
      canShowLearnerDashboard({ userType: "client", clientRole: role }, new Set(CLIENT_PERMISSIONS[role])),
      false,
      `${role} must not receive learner dashboard`,
    );
  }

  // Staff roles must never receive learner dashboard
  for (const role of ["super_admin", "admin", "consultant", "trainer"]) {
    assert.equal(
      canShowLearnerDashboard({ userType: "staff", staffRole: role }, new Set(STAFF_PERMISSIONS[role])),
      false,
      `staff ${role} must not receive learner dashboard`,
    );
  }
});

test("formatAssignmentProgress never fabricates numbers when progressPercent is null", () => {
  assert.deepEqual(
    formatAssignmentProgress({ status: "not_started", progressPercent: null }),
    { hasProgress: false, value: null, label: "Not started" },
  );
  assert.deepEqual(
    formatAssignmentProgress({ status: "in_progress", progressPercent: null }),
    { hasProgress: false, value: null, label: "Not available" },
  );
  assert.deepEqual(
    formatAssignmentProgress({ status: "in_progress", progressPercent: undefined }),
    { hasProgress: false, value: null, label: "Not available" },
  );
  assert.deepEqual(
    formatAssignmentProgress({ status: "in_progress", progressPercent: 0 }),
    { hasProgress: true, value: 0, label: "0%" },
  );
  assert.deepEqual(
    formatAssignmentProgress({ status: "in_progress", progressPercent: 64.6 }),
    { hasProgress: true, value: 65, label: "65%" },
  );
  assert.deepEqual(
    formatAssignmentProgress({ status: "completed", progressPercent: 100 }),
    { hasProgress: true, value: 100, label: "100%" },
  );
});

test("formatDueCountdown handles overdue, due today, upcoming, and missing due dates", () => {
  assert.equal(formatDueCountdown({ dueDate: null }), "No due date");
  assert.match(
    formatDueCountdown({ dueDate: "2026-12-20", isOverdue: true, daysUntilDue: -5, status: "overdue" }),
    /^Overdue by 5 days/,
  );
  assert.match(
    formatDueCountdown({ dueDate: "2026-12-24", isOverdue: true, daysUntilDue: -1, status: "overdue" }),
    /^Overdue by 1 day/,
  );
  assert.match(
    formatDueCountdown({ dueDate: "2026-12-25", isOverdue: false, daysUntilDue: 0, status: "in_progress" }),
    /^Due today/,
  );
  assert.match(
    formatDueCountdown({ dueDate: "2026-12-26", isOverdue: false, daysUntilDue: 1, status: "not_started" }),
    /^Due tomorrow/,
  );
  assert.match(
    formatDueCountdown({ dueDate: "2026-12-30", isOverdue: false, daysUntilDue: 5, status: "not_started" }),
    /^Due in 5 days/,
  );
});

test("assignmentActionLabel, tones, query builder, and renewal normalizer match backend contract", () => {
  assert.equal(assignmentActionLabel({ status: "not_started" }), "Start");
  assert.equal(assignmentActionLabel({ status: "in_progress" }), "Continue");
  assert.equal(assignmentActionLabel({ status: "completed" }), "Review");

  assert.equal(assignmentStatusTone("overdue"), "on_hold");
  assert.equal(assignmentStatusTone("completed"), "completed");
  assert.equal(priorityTone("urgent"), "on_hold");
  assert.equal(priorityTone("normal"), "in_progress");

  const query = buildMyAssignmentsQuery({
    status: "overdue",
    assignmentType: "mandatory",
    sort: "priority",
    order: "desc",
    page: 2,
    pageSize: 10,
  });
  assert.equal(
    query,
    "/client/training/my-assignments?status=overdue&assignmentType=mandatory&sort=priority&order=desc&page=2&pageSize=10",
  );

  const renewal = normalizeRenewalCertificate({
    id: "cert-1",
    courseId: "course-1",
    courseTitle: "Fire Safety",
    certificateNumber: "BC-001",
    expiryStatus: "expiring_soon",
    expiresOn: "2027-01-10",
    daysUntilExpiry: 16,
  });
  assert.deepEqual(renewal, {
    id: "cert-1",
    courseId: "course-1",
    courseTitle: "Fire Safety",
    certificateNumber: "BC-001",
    status: "expiring_soon",
    expiresOn: "2027-01-10",
    daysUntilExpiry: 16,
  });
});

test("LearnerDashboard does not call GET /client/dashboard and uses permission checks", () => {
  const dashSrc = fs.readFileSync(path.resolve("frontend/src/components/LearnerDashboard.jsx"), "utf8");
  assert.equal(dashSrc.includes("/client/dashboard"), false, "LearnerDashboard must not call GET /client/dashboard");
  assert.ok(dashSrc.includes("/client/training/my-dashboard"));
  assert.ok(dashSrc.includes("/client/training/my-assignments"));
  assert.ok(dashSrc.includes('permissions.has("client.training.self.read")'));
});
