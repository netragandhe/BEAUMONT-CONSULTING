import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildOutcomeCreatePayload,
  buildOutcomeSortUpdates,
  buildOutcomeUpdatePayload,
  formatOutcomeApiError,
} from "../src/learningOutcomesUtils.js";
import { swapArrayOrder } from "../src/components/course-builder/courseBuilderUtils.js";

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
