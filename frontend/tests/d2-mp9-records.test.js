import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  canAccessOrgCompliance,
  certStatusLabel,
  certStatusTone,
  formatExpiryCountdown,
  splitCoursesByMandatory,
} from "../src/trainingRecordsUtils.js";
import { NOTIFICATION_TYPES, CERTIFICATE_LIFECYCLE_STATUSES } from "../src/constants.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");
const backendConstants = require("../../backend/src/core/constants/consulting.js");

test("certStatusTone and certStatusLabel map real D1-MP6 certificate statuses", () => {
  assert.equal(certStatusTone("active"), "completed");
  assert.equal(certStatusTone("expiring_soon"), "review");
  assert.equal(certStatusTone("expired"), "on_hold");
  assert.equal(certStatusTone("revoked"), "on_hold");
  assert.equal(certStatusTone("superseded"), "archived");
  assert.equal(certStatusLabel("expiring_soon"), "Expiring soon");
  assert.equal(certStatusLabel("active"), "Valid");
  assert.deepEqual(CERTIFICATE_LIFECYCLE_STATUSES, ["active", "expiring_soon", "expired", "revoked", "superseded"]);
});

test("formatExpiryCountdown formats strictly from real backend fields", () => {
  assert.equal(formatExpiryCountdown(null, null), "No expiry");
  assert.equal(formatExpiryCountdown(14, "2027-01-06"), "In 14d (2027-01-06)");
  assert.equal(formatExpiryCountdown(0, "2026-12-23"), "Expires today (2026-12-23)");
  assert.equal(formatExpiryCountdown(-5, "2026-12-18"), "Expired 5d ago (2026-12-18)");
});

test("splitCoursesByMandatory separates mandatory and optional courses accurately", () => {
  const { mandatory, optional } = splitCoursesByMandatory([
    { id: "c1", isMandatory: true },
    { id: "c2", isMandatory: false },
    { id: "c3" },
  ]);
  assert.deepEqual(mandatory.map((c) => c.id), ["c1"]);
  assert.deepEqual(optional.map((c) => c.id), ["c2", "c3"]);
});

test("canAccessOrgCompliance mirrors backend denyProjectScopedCompliance rules", () => {
  assert.equal(canAccessOrgCompliance({ userType: "staff", staffRole: "super_admin" }, new Set(STAFF_PERMISSIONS.super_admin)), true);
  assert.equal(canAccessOrgCompliance({ userType: "staff", staffRole: "trainer" }, new Set(STAFF_PERMISSIONS.trainer)), true);
  assert.equal(canAccessOrgCompliance({ userType: "client", clientRole: "client_admin" }, new Set(CLIENT_PERMISSIONS.client_admin)), true);
  assert.equal(canAccessOrgCompliance({ userType: "client", clientRole: "client_training_coordinator" }, new Set(CLIENT_PERMISSIONS.client_training_coordinator)), true);
  assert.equal(canAccessOrgCompliance({ userType: "client", clientRole: "client_manager" }, new Set(CLIENT_PERMISSIONS.client_manager)), false);
  assert.equal(canAccessOrgCompliance({ userType: "client", clientRole: "client_learner" }, new Set(CLIENT_PERMISSIONS.client_learner)), false);
});

test("frontend NOTIFICATION_TYPES matches backend consulting constants exactly", () => {
  assert.deepEqual(NOTIFICATION_TYPES, [...backendConstants.NOTIFICATION_TYPES]);
});
