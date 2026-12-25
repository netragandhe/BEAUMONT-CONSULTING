import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolvePortalRoute } from "../src/routes.js";
import {
  buildLessonCreatePayload,
  buildLessonReorderPayload,
  buildLessonUpdatePayload,
  buildModulePayload,
  buildModuleReorderPayload,
  canAccessCourseBuilder,
  swapArrayOrder,
} from "../src/components/course-builder/courseBuilderUtils.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("course builder route guard allows only staff with training.course.manage", () => {
  for (const role of ["super_admin", "admin"]) {
    const perms = new Set(STAFF_PERMISSIONS[role]);
    assert.equal(canAccessCourseBuilder(true, perms), true, `${role} should access builder`);
    const resolved = resolvePortalRoute("/training/courses/course-123/builder", true, perms);
    assert.equal(resolved.page, "training");
    assert.equal(resolved.courseId, "course-123");
    assert.equal(resolved.builderMode, true);
  }

  for (const role of ["consultant", "trainer"]) {
    const perms = new Set(STAFF_PERMISSIONS[role]);
    assert.equal(canAccessCourseBuilder(true, perms), false, `${role} lacks training.course.manage`);
    assert.equal(resolvePortalRoute("/training/courses/course-123/builder", true, perms).page, "unauthorized");
  }

  for (const role of Object.keys(CLIENT_PERMISSIONS)) {
    const perms = new Set(CLIENT_PERMISSIONS[role]);
    assert.equal(canAccessCourseBuilder(false, perms), false);
    assert.equal(resolvePortalRoute("/training/courses/course-123/builder", false, perms).page, "unauthorized");
  }
});

test("swapArrayOrder, buildModuleReorderPayload, and buildLessonReorderPayload produce strict reorder payloads", () => {
  const units = [{ id: "m1" }, { id: "m2" }, { id: "m3" }];
  assert.deepEqual(buildModuleReorderPayload(swapArrayOrder(units, 1, -1)), {
    moduleIds: ["m2", "m1", "m3"],
  });
  assert.deepEqual(buildModuleReorderPayload(swapArrayOrder(units, 0, -1)), {
    moduleIds: ["m1", "m2", "m3"],
  });
  assert.deepEqual(buildModuleReorderPayload(swapArrayOrder(units, 1, 1)), {
    moduleIds: ["m1", "m3", "m2"],
  });

  const lessons = [{ id: "l1" }, { id: "l2" }];
  assert.deepEqual(buildLessonReorderPayload(swapArrayOrder(lessons, 0, 1)), {
    lessonIds: ["l2", "l1"],
  });
});

test("buildModulePayload and buildLessonCreatePayload/UpdatePayload send strict backend fields", () => {
  assert.deepEqual(
    buildModulePayload({ title: "  Unit 1  ", description: "", isPublished: true }),
    { title: "Unit 1", isPublished: true },
  );
  assert.deepEqual(
    buildModulePayload({ title: "Unit 1", description: null, isPublished: false }),
    { title: "Unit 1", description: null, isPublished: false },
  );

  assert.deepEqual(
    buildLessonCreatePayload({
      title: "  Intro Video  ",
      contentType: "external_link",
      externalUrl: "https://example.com/resource",
      durationMinutes: "15",
      isPublished: true,
    }),
    {
      title: "Intro Video",
      contentType: "external_link",
      externalUrl: "https://example.com/resource",
      durationMinutes: 15,
      isPublished: true,
    },
  );

  assert.deepEqual(
    buildLessonUpdatePayload({ title: "Updated", durationMinutes: "" }),
    { title: "Updated", durationMinutes: null },
  );
});
