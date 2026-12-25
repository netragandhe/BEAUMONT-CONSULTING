import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  buildComplianceCoursesQuery,
  buildComplianceLearnerDetailPath,
  buildComplianceLearnersQuery,
  buildComplianceOverviewQuery,
  canViewTrainingComplianceDashboard,
  certificateExpiryLabel,
  certificateExpiryTone,
  complianceBasePath,
  complianceStatusLabel,
  complianceStatusTone,
  formatCompliancePercentage,
} from "../src/trainingComplianceUtils.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("canViewTrainingComplianceDashboard enforces permissions and hides for client_manager", () => {
  for (const role of ["super_admin", "admin", "consultant", "trainer"]) {
    const perms = new Set(STAFF_PERMISSIONS[role]);
    assert.equal(canViewTrainingComplianceDashboard({ userType: "staff", staffRole: role }, perms), true);
  }
  assert.equal(canViewTrainingComplianceDashboard({ userType: "staff", staffRole: "trainer" }, new Set()), false);

  for (const role of ["client_admin", "client_director", "client_training_coordinator"]) {
    const perms = new Set(CLIENT_PERMISSIONS[role]);
    assert.equal(canViewTrainingComplianceDashboard({ userType: "client", clientRole: role }, perms), true);
  }

  // client_manager gets 403 by design -> hidden
  assert.equal(
    canViewTrainingComplianceDashboard(
      { userType: "client", clientRole: "client_manager" },
      new Set(CLIENT_PERMISSIONS.client_manager),
    ),
    false,
  );
  // client_learner lacks compliance.read
  assert.equal(
    canViewTrainingComplianceDashboard(
      { userType: "client", clientRole: "client_learner" },
      new Set(CLIENT_PERMISSIONS.client_learner),
    ),
    false,
  );
});

test("endpoint selection and query builders omit organisationId for clients", () => {
  assert.equal(complianceBasePath(true), "/admin/training-compliance");
  assert.equal(complianceBasePath(false), "/client/training/compliance");

  assert.equal(
    buildComplianceOverviewQuery(true, { organisationId: "org-1", courseId: "c-1" }),
    "/admin/training-compliance/overview?organisationId=org-1&courseId=c-1",
  );
  assert.equal(
    buildComplianceOverviewQuery(false, { organisationId: "org-1", courseId: "c-1" }),
    "/client/training/compliance/overview?courseId=c-1",
  );

  const staffLearners = buildComplianceLearnersQuery(true, {
    organisationId: "org-1",
    courseId: "c-1",
    status: "outstanding",
    search: "alice",
    page: 2,
    pageSize: 20,
  });
  assert.match(staffLearners, /^\/admin\/training-compliance\/learners\?/);
  assert.match(staffLearners, /organisationId=org-1/);

  const clientLearners = buildComplianceLearnersQuery(false, {
    organisationId: "org-1",
    status: "compliant",
    page: 1,
    pageSize: 20,
  });
  assert.match(clientLearners, /^\/client\/training\/compliance\/learners\?/);
  assert.equal(clientLearners.includes("organisationId"), false);

  const clientCourses = buildComplianceCoursesQuery(false, { organisationId: "org-1", courseId: "c-1", page: 1 });
  assert.match(clientCourses, /^\/client\/training\/compliance\/courses\?/);
  assert.equal(clientCourses.includes("organisationId"), false);

  assert.equal(buildComplianceLearnerDetailPath(true, "u-1"), "/admin/training-compliance/learners/u-1");
  assert.equal(buildComplianceLearnerDetailPath(false, "u-1"), "/client/training/compliance/learners/u-1");
});

test("formatCompliancePercentage shows 'No mandatory training' for null and formats numbers", () => {
  assert.equal(formatCompliancePercentage(null), "No mandatory training");
  assert.equal(formatCompliancePercentage(undefined), "No mandatory training");
  assert.equal(formatCompliancePercentage(0), "0%");
  assert.equal(formatCompliancePercentage(87.6), "88%");
  assert.equal(formatCompliancePercentage(100), "100%");

  assert.equal(complianceStatusTone("compliant"), "completed");
  assert.equal(complianceStatusTone("outstanding"), "on_hold");
  assert.equal(complianceStatusLabel("no_mandatory_training"), "No mandatory training");
});

test("certificate expiry statuses from the compliance API have readable labels and tones", () => {
  assert.equal(certificateExpiryLabel("valid"), "Valid");
  assert.equal(certificateExpiryLabel("renewal_pending"), "Renewal pending");
  assert.equal(certificateExpiryLabel("renewed"), "Renewed");
  assert.equal(certificateExpiryTone("valid"), "completed");
  assert.equal(certificateExpiryTone("expired"), "on_hold");
  assert.equal(certificateExpiryLabel(undefined), "Unknown");
});
