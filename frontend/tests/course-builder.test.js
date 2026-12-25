import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { resolvePortalRoute } from "../src/routes.js";
import {
  CREATABLE_QUESTION_TYPES,
  MATERIAL_UPLOAD_TYPES,
  availableCourseStatusActions,
  buildLessonContentPayload,
  buildLessonCreatePayload,
  buildLessonReorderPayload,
  buildLessonUpdatePayload,
  buildMaterialLinkPayload,
  buildMaterialUpdatePayload,
  buildMaterialUploadFields,
  buildModulePayload,
  buildModuleReorderPayload,
  buildQuestionCreatePayload,
  buildQuestionReorderPayload,
  buildQuestionUpdatePayload,
  buildQuizCreatePayload,
  buildQuizUpdatePayload,
  canAccessCourseBuilder,
  canActivateQuiz,
  evaluateCoursePublishReadiness,
  inferMaterialTypeFromFile,
  isValidHttpUrl,
  nextQuestionSortOrder,
  swapArrayOrder,
  validateLessonContent,
  validateMaterialLink,
  validateQuestionForm,
  validateQuizForm,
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

test("Stage 2 lesson content validation and payload builder enforce http/https URLs", () => {
  assert.equal(isValidHttpUrl("https://example.com/video"), true);
  assert.equal(isValidHttpUrl("http://example.com"), true);
  assert.equal(isValidHttpUrl("javascript:alert(1)"), false);
  assert.equal(isValidHttpUrl("ftp://example.com/file"), false);

  assert.ok(validateLessonContent({ contentType: "external_link", externalUrl: "" }));
  assert.ok(validateLessonContent({ contentType: "external_link", externalUrl: "javascript:alert(1)" }));
  assert.equal(validateLessonContent({ contentType: "external_link", externalUrl: "https://example.com" }), null);
  assert.ok(validateLessonContent({ contentType: "video", externalUrl: "not-a-url" }));
  assert.equal(validateLessonContent({ contentType: "text", externalUrl: "" }), null);

  assert.deepEqual(
    buildLessonContentPayload({
      contentType: "text",
      textContent: "  Read this carefully. ",
      externalUrl: "",
      durationMinutes: "20",
    }),
    {
      contentType: "text",
      textContent: "Read this carefully.",
      externalUrl: null,
      durationMinutes: 20,
    },
  );
});

test("Stage 2 material link, update, and upload payload builders follow backend rules", () => {
  assert.deepEqual(
    buildMaterialLinkPayload({
      materialType: "video",
      title: "  Safety Briefing  ",
      description: "",
      externalUrl: "https://vimeo.com/12345",
    }),
    {
      materialType: "video",
      title: "Safety Briefing",
      externalUrl: "https://vimeo.com/12345",
    },
  );

  // Document-backed materials must never send externalUrl on PATCH
  assert.deepEqual(
    buildMaterialUpdatePayload(
      {
        title: "Updated PDF",
        description: "",
        materialType: "pdf",
        externalUrl: "https://should-be-stripped.example",
      },
      { isDocumentBacked: true },
    ),
    {
      title: "Updated PDF",
      description: null,
      materialType: "pdf",
    },
  );

  // Video upload types are excluded from upload form (URL-only)
  assert.deepEqual(MATERIAL_UPLOAD_TYPES, ["pdf", "document"]);
  assert.deepEqual(
    buildMaterialUploadFields({
      organisationId: "org-1",
      title: "  Handout  ",
      description: "  Week 1  ",
      materialType: "video", // falls back to document
      visibility: "internal",
    }),
    {
      organisationId: "org-1",
      materialType: "document",
      visibility: "internal",
      title: "Handout",
      description: "Week 1",
    },
  );

  const panelSrc = fs.readFileSync(
    path.resolve("frontend/src/components/course-builder/CourseBuilderLessonContentPanel.jsx"),
    "utf8",
  );
  assert.ok(panelSrc.includes("canUploadMaterials"));
  assert.ok(panelSrc.includes("validateUploadFile"));
  assert.ok(panelSrc.includes("formatScannerUploadError"));
  assert.ok(panelSrc.includes(".mp4") && panelSrc.includes(".webm"));
});

test("Stage 2 shared material link validation and file materialType inference", () => {
  // Non-document-backed materials require valid http/https URL unless materialType is "text"
  assert.ok(validateMaterialLink({ materialType: "external_link", externalUrl: "" }));
  assert.ok(validateMaterialLink({ materialType: "video", externalUrl: "ftp://bad.example" }));
  assert.ok(validateMaterialLink({ materialType: "pdf", externalUrl: "not-a-url" }));
  assert.equal(validateMaterialLink({ materialType: "external_link", externalUrl: "https://example.com" }), null);
  assert.equal(validateMaterialLink({ materialType: "text", externalUrl: "" }), null);
  assert.ok(validateMaterialLink({ materialType: "text", externalUrl: "javascript:alert(1)" }));

  // Document-backed materials do not require externalUrl on edit
  assert.equal(
    validateMaterialLink({ materialType: "pdf", externalUrl: "" }, { isDocumentBacked: true }),
    null,
  );

  // inferMaterialTypeFromFile sets "pdf" for .pdf (case-insensitive), otherwise "document"
  assert.equal(inferMaterialTypeFromFile({ name: "syllabus.pdf" }), "pdf");
  assert.equal(inferMaterialTypeFromFile({ name: "HANDOUT.PDF" }), "pdf");
  assert.equal(inferMaterialTypeFromFile({ name: "notes.docx" }), "document");
  assert.equal(inferMaterialTypeFromFile({ name: "slides.pptx" }), "document");
});

test("Stage 3 quiz validation, activation guard, and quiz payloads", () => {
  assert.ok(validateQuizForm({ title: "" }));
  assert.ok(validateQuizForm({ title: "Q1", passingPercentage: 101 }));
  assert.ok(validateQuizForm({ title: "Q1", passingPercentage: 80, maxAttempts: 0 }));
  assert.ok(validateQuizForm({ title: "Q1", passingPercentage: 80, timeLimitMinutes: 601 }));
  assert.equal(validateQuizForm({ title: "Q1", passingPercentage: 80, maxAttempts: 3, timeLimitMinutes: 30 }), null);

  assert.equal(canActivateQuiz({ questionCount: 0, activeQuestionCount: 0 }), false);
  assert.equal(canActivateQuiz({ questions: [{ isActive: false }] }), false);
  assert.equal(canActivateQuiz({ questions: [{ isActive: true }] }), true);
  assert.equal(canActivateQuiz({ questionCount: 2, activeQuestionCount: 1 }), true);

  assert.deepEqual(
    buildQuizCreatePayload({ title: "  Final Quiz ", lessonId: "", maxAttempts: "", timeLimitMinutes: "45" }),
    {
      title: "Final Quiz",
      lessonId: null,
      passingPercentage: 80,
      maxAttempts: null,
      timeLimitMinutes: 45,
      shuffleQuestions: false,
      showResultsImmediately: true,
      showCorrectAnswersAfterSubmit: false,
      status: "draft",
    },
  );

  assert.deepEqual(
    buildQuizUpdatePayload({
      title: "Updated Quiz",
      description: "",
      lessonId: "les-1",
      passingPercentage: 75,
      maxAttempts: 2,
      timeLimitMinutes: "",
      shuffleQuestions: true,
      showResultsImmediately: false,
      showCorrectAnswersAfterSubmit: true,
    }),
    {
      title: "Updated Quiz",
      description: null,
      lessonId: "les-1",
      passingPercentage: 75,
      maxAttempts: 2,
      timeLimitMinutes: null,
      shuffleQuestions: true,
      showResultsImmediately: false,
      showCorrectAnswersAfterSubmit: true,
    },
  );
});

test("Stage 3 question validation, update payload (omitting unchanged options), and reorder", () => {
  assert.equal(CREATABLE_QUESTION_TYPES.includes("short_answer"), false);
  assert.deepEqual(CREATABLE_QUESTION_TYPES, ["single_choice", "multiple_choice", "true_false"]);

  // single_choice: 2+ options, exactly 1 correct
  assert.ok(validateQuestionForm({ questionText: "Q", questionType: "single_choice", marks: 1, options: [{ optionText: "A", isCorrect: true }] }));
  assert.ok(validateQuestionForm({
    questionText: "Q",
    questionType: "single_choice",
    marks: 1,
    options: [{ optionText: "A", isCorrect: true }, { optionText: "B", isCorrect: true }],
  }));
  assert.equal(validateQuestionForm({
    questionText: "Q",
    questionType: "single_choice",
    marks: 1,
    options: [{ optionText: "A", isCorrect: true }, { optionText: "B", isCorrect: false }],
  }), null);

  // multiple_choice: 2+ options, >= 1 correct
  assert.ok(validateQuestionForm({
    questionText: "Q",
    questionType: "multiple_choice",
    marks: 2,
    options: [{ optionText: "A", isCorrect: false }, { optionText: "B", isCorrect: false }],
  }));
  assert.equal(validateQuestionForm({
    questionText: "Q",
    questionType: "multiple_choice",
    marks: 2,
    options: [{ optionText: "A", isCorrect: true }, { optionText: "B", isCorrect: true }],
  }), null);

  // true_false: exactly 2 options, 1 correct
  assert.ok(validateQuestionForm({
    questionText: "Q",
    questionType: "true_false",
    marks: 1,
    options: [{ optionText: "True", isCorrect: true }, { optionText: "False", isCorrect: false }, { optionText: "Maybe", isCorrect: false }],
  }));
  assert.equal(validateQuestionForm({
    questionText: "Q",
    questionType: "true_false",
    marks: 1,
    options: [{ optionText: "True", isCorrect: true }, { optionText: "False", isCorrect: false }],
  }), null);

  // Editing only text/marks must NOT send options
  const orig = {
    id: "q1",
    questionText: "Old text",
    questionType: "single_choice",
    marks: 1,
    explanation: null,
    isActive: true,
    options: [{ optionText: "Yes", isCorrect: true }, { optionText: "No", isCorrect: false }],
  };
  const textOnlyPatch = buildQuestionUpdatePayload(orig, {
    ...orig,
    questionText: "New text",
    marks: 5,
  });
  assert.deepEqual(textOnlyPatch, { questionText: "New text", marks: 5 });
  assert.equal("options" in textOnlyPatch, false);

  // Reorder payload
  const reordered = swapArrayOrder([{ id: "q1" }, { id: "q2" }, { id: "q3" }], 2, -1);
  assert.deepEqual(buildQuestionReorderPayload(reordered), { questionIds: ["q1", "q3", "q2"] });

  assert.equal(buildQuestionCreatePayload({ questionText: "Q", questionType: "true_false", marks: 2, sortOrder: 4, options: orig.options }).sortOrder, 4);
});

test("Stage 4 course publish readiness checklist and status actions", () => {
  assert.deepEqual(availableCourseStatusActions("draft"), ["publish", "archive"]);
  assert.deepEqual(availableCourseStatusActions("active"), ["unpublish", "archive"]);
  assert.deepEqual(availableCourseStatusActions("archived"), ["unpublish", "publish"]);

  // Empty course fails published_lesson and learning_outcomes, passes active_quizzes
  const emptyRes = evaluateCoursePublishReadiness({ units: [], quizzes: [], outcomes: [] });
  assert.equal(emptyRes.ready, false);
  assert.equal(emptyRes.checks.find((c) => c.id === "published_lesson").passed, false);
  assert.equal(emptyRes.checks.find((c) => c.id === "active_quizzes").passed, true);
  assert.equal(emptyRes.checks.find((c) => c.id === "learning_outcomes").passed, false);

  // Unpublished unit with published lesson is still not ready
  const unpubUnit = evaluateCoursePublishReadiness({
    units: [{ isPublished: false, lessons: [{ isPublished: true }] }],
    quizzes: [{ status: "active", activeQuestionCount: 0, questionCount: 0 }],
    outcomes: [{ isActive: false }],
  });
  assert.equal(unpubUnit.ready, false);
  assert.equal(unpubUnit.checks.find((c) => c.id === "published_lesson").passed, false);
  assert.equal(unpubUnit.checks.find((c) => c.id === "active_quizzes").passed, false);
  assert.equal(unpubUnit.checks.find((c) => c.id === "learning_outcomes").passed, false);

  // All checks pass
  const readyRes = evaluateCoursePublishReadiness({
    units: [{ isPublished: true, lessons: [{ isPublished: true }] }],
    quizzes: [{ status: "active", activeQuestionCount: 2, questionCount: 2 }],
    outcomes: [{ isActive: true }],
  });
  assert.equal(readyRes.ready, true);
  assert.ok(readyRes.checks.every((c) => c.passed));
});

test("nextQuestionSortOrder places new questions last even after deletions", () => {
  assert.equal(nextQuestionSortOrder([]), 0);
  assert.equal(nextQuestionSortOrder([{ sortOrder: 0 }, { sortOrder: 1 }]), 2);
  assert.equal(nextQuestionSortOrder([{ sortOrder: 2 }, { sortOrder: 3 }]), 4);
});
