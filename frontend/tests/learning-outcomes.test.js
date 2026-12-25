import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  buildOutcomeCreatePayload,
  buildOutcomeProgressPayload,
  buildOutcomeSortUpdates,
  buildOutcomeUpdatePayload,
  canLearnerEditOutcome,
  canTrainerAssessOutcomes,
  canTrainerReadOutcomes,
  formatOutcomeApiError,
  groupOutcomesByUnit,
} from "../src/learningOutcomesUtils.js";
import { swapArrayOrder } from "../src/components/course-builder/courseBuilderUtils.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("Part A: buildOutcomeCreatePayload and buildOutcomeUpdatePayload send strict backend fields", () => {
  assert.deepEqual(
    buildOutcomeCreatePayload({
      title: "  Understand fire safety  ",
      description: "",
      code: " LO-1 ",
      moduleId: "",
      sortOrder: 2,
      isActive: true,
    }),
    {
      title: "Understand fire safety",
      moduleId: null,
      code: "LO-1",
      sortOrder: 2,
      isActive: true,
    },
  );

  assert.deepEqual(
    buildOutcomeUpdatePayload({
      title: "Updated outcome",
      description: "   ",
      code: "",
      moduleId: "mod-1",
      isActive: false,
    }),
    {
      title: "Updated outcome",
      description: null,
      code: null,
      moduleId: "mod-1",
      isActive: false,
    },
  );
});

test("Part A: buildOutcomeSortUpdates computes minimal PATCH sortOrder updates after reorder", () => {
  const outcomes = [
    { id: "o1", sortOrder: 0 },
    { id: "o2", sortOrder: 1 },
    { id: "o3", sortOrder: 2 },
  ];
  const reordered = swapArrayOrder(outcomes, 1, -1); // o2, o1, o3
  assert.deepEqual(buildOutcomeSortUpdates(reordered), [
    { id: "o2", sortOrder: 0 },
    { id: "o1", sortOrder: 1 },
  ]);
});

test("Part A: formatOutcomeApiError formats 409 duplicate code clearly", () => {
  const msg = formatOutcomeApiError({ status: 409, message: "Outcome code already exists for this course" });
  assert.match(msg, /Duplicate outcome code/i);
});

test("Learner & trainer outcomes: groupOutcomesByUnit puts whole-course outcomes first", () => {
  const grouped = groupOutcomesByUnit([
    { id: "o1", moduleId: "m1", moduleTitle: "Unit 1", title: "Unit 1 outcome" },
    { id: "o2", moduleId: null, moduleTitle: null, title: "Course-wide outcome" },
    { id: "o3", moduleId: "m1", moduleTitle: "Unit 1", title: "Second Unit 1 outcome" },
    { id: "o4", moduleId: "m2", moduleTitle: "Unit 2", title: "Unit 2 outcome" },
  ]);
  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].title, "Whole course");
  assert.deepEqual(grouped[0].items.map((i) => i.id), ["o2"]);
  assert.equal(grouped[1].title, "Unit 1");
  assert.deepEqual(grouped[1].items.map((i) => i.id), ["o1", "o3"]);
  assert.equal(grouped[2].title, "Unit 2");
});

test("Learner & trainer outcomes: read-only rules, permissions, and progress payloads", () => {
  const learnerPerms = new Set(CLIENT_PERMISSIONS.client_learner);
  assert.equal(
    canLearnerEditOutcome({ id: "o1", progress: { status: "in_progress", assessedBy: null } }, learnerPerms),
    true,
  );
  // Read-only when assessedBy is set
  assert.equal(
    canLearnerEditOutcome({ id: "o1", progress: { status: "achieved", assessedBy: "trainer-1" } }, learnerPerms),
    false,
  );
  // Read-only without client.training.self.complete
  assert.equal(
    canLearnerEditOutcome({ id: "o1", progress: { status: "not_started", assessedBy: null } }, new Set(["client.training.self.read"])),
    false,
  );

  // Staff permissions: consultant has compliance.read (read-only), trainer/admin/super_admin have training.assign
  assert.equal(canTrainerReadOutcomes(true, new Set(STAFF_PERMISSIONS.consultant)), true);
  assert.equal(canTrainerAssessOutcomes(true, new Set(STAFF_PERMISSIONS.consultant)), false);
  for (const role of ["super_admin", "admin", "trainer"]) {
    assert.equal(canTrainerReadOutcomes(true, new Set(STAFF_PERMISSIONS[role])), true);
    assert.equal(canTrainerAssessOutcomes(true, new Set(STAFF_PERMISSIONS[role])), true);
  }
  assert.equal(canTrainerReadOutcomes(false, learnerPerms), false);
  assert.equal(canTrainerAssessOutcomes(false, learnerPerms), false);

  // Payload omits notes if unchanged, includes notes when changed
  assert.deepEqual(
    buildOutcomeProgressPayload({ status: "achieved", notes: "Existing note", initialNotes: "Existing note" }),
    { status: "achieved" },
  );
  assert.deepEqual(
    buildOutcomeProgressPayload({ status: "achieved", notes: "  Updated note  ", initialNotes: "Existing note" }),
    { status: "achieved", notes: "Updated note" },
  );
  assert.deepEqual(
    buildOutcomeProgressPayload({ status: "in_progress", notes: "   ", initialNotes: "Existing note" }),
    { status: "in_progress", notes: null },
  );

  const learnerSrc = fs.readFileSync(path.resolve("frontend/src/components/LearnerOutcomes.jsx"), "utf8");
  assert.ok(learnerSrc.includes("Assessed by trainer"));
});
