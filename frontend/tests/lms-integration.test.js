import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  buildQuizAnswersPayload,
  computeDraftAnsweredCount,
  flattenCourseLessons,
  formatRemainingSeconds,
  isSafeHttpUrl,
  parseVideoEmbed,
} from "../src/lmsUtils.js";
import { resolvePortalRoute } from "../src/routes.js";

const require = createRequire(import.meta.url);
const { STAFF_PERMISSIONS, CLIENT_PERMISSIONS } = require("../../backend/src/core/middleware/authorize.js");

test("isSafeHttpUrl allows http/https and rejects javascript/data/malformed URLs", () => {
  assert.equal(isSafeHttpUrl("https://example.com/lesson"), true);
  assert.equal(isSafeHttpUrl("http://example.com/video.mp4"), true);
  assert.equal(isSafeHttpUrl("javascript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("data:text/html,<h1>x</h1>"), false);
  assert.equal(isSafeHttpUrl(""), false);
  assert.equal(isSafeHttpUrl("not-a-url"), false);
});

test("parseVideoEmbed safely classifies YouTube, Vimeo, direct video, link, and unsafe inputs", () => {
  assert.deepEqual(parseVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), {
    kind: "youtube",
    src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  });
  assert.deepEqual(parseVideoEmbed("https://youtu.be/dQw4w9WgXcQ"), {
    kind: "youtube",
    src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
  });
  assert.deepEqual(parseVideoEmbed("https://vimeo.com/123456789"), {
    kind: "vimeo",
    src: "https://player.vimeo.com/video/123456789",
  });
  assert.deepEqual(parseVideoEmbed("https://cdn.example.com/clip.mp4"), {
    kind: "video",
    src: "https://cdn.example.com/clip.mp4",
  });
  assert.deepEqual(parseVideoEmbed("https://example.com/portal/watch"), {
    kind: "link",
    src: "https://example.com/portal/watch",
  });
  assert.deepEqual(parseVideoEmbed("javascript:alert(1)"), { kind: "none", src: null });
});

test("flattenCourseLessons preserves module ordering for prev/next navigation", () => {
  const flat = flattenCourseLessons([
    { id: "m1", title: "Module 1", lessons: [{ id: "l1", title: "Intro" }, { id: "l2", title: "Core" }] },
    { id: "m2", title: "Module 2", lessons: [{ id: "l3", title: "Wrap" }] },
  ]);
  assert.deepEqual(flat.map((l) => `${l.moduleId}:${l.id}`), ["m1:l1", "m1:l2", "m2:l3"]);
});

test("buildQuizAnswersPayload formats all 4 question types strictly and deduplicates option IDs", () => {
  const questions = [
    { id: "q1", questionType: "single_choice" },
    { id: "q2", questionType: "multiple_choice" },
    { id: "q3", questionType: "true_false" },
    { id: "q4", questionType: "short_answer" },
    { id: "q5", questionType: "short_answer" },
  ];
  const draft = {
    q1: { selectedOptionIds: ["o1"] },
    q2: { selectedOptionIds: ["o2", "o2", "o3"] },
    q3: { selectedOptionIds: ["oTrue"] },
    q4: { textAnswer: "  Safeguarding adults  " },
    q5: { textAnswer: "   " },
  };
  assert.equal(computeDraftAnsweredCount(questions, draft), 4);
  assert.deepEqual(buildQuizAnswersPayload(questions, draft), {
    answers: [
      { questionId: "q1", selectedOptionIds: ["o1"] },
      { questionId: "q2", selectedOptionIds: ["o2", "o3"] },
      { questionId: "q3", selectedOptionIds: ["oTrue"] },
      { questionId: "q4", textAnswer: "Safeguarding adults" },
    ],
  });
});

test("formatRemainingSeconds returns countdown label and clamps to 0:00", () => {
  const now = Date.parse("2026-12-23T10:00:00.000Z");
  assert.deepEqual(formatRemainingSeconds("2026-12-23T10:02:05.000Z", now), { totalSeconds: 125, label: "2:05" });
  assert.deepEqual(formatRemainingSeconds("2026-12-23T09:59:00.000Z", now), { totalSeconds: 0, label: "0:00" });
  assert.equal(formatRemainingSeconds(null, now), null);
});

test("D2-MP8 LMS deep links resolve strictly according to backend permissions", () => {
  const sa = new Set(STAFF_PERMISSIONS.super_admin);
  assert.deepEqual(resolvePortalRoute("/training/courses/c-1", true, sa), {
    page: "training", sessionId: null, courseId: "c-1", lessonId: null, quizId: null, path: "/training/courses/c-1",
  });
  assert.deepEqual(resolvePortalRoute("/training/courses/c-1/lessons/l-2", true, sa), {
    page: "training", sessionId: null, courseId: "c-1", lessonId: "l-2", quizId: null, path: "/training/courses/c-1/lessons/l-2",
  });
  assert.deepEqual(resolvePortalRoute("/training/quizzes/q-3", true, sa), {
    page: "training", sessionId: null, courseId: null, lessonId: null, quizId: "q-3", path: "/training/quizzes/q-3",
  });

  const learner = new Set(CLIENT_PERMISSIONS.client_learner);
  assert.equal(resolvePortalRoute("/training/courses/c-1", false, learner).courseId, "c-1");
  assert.equal(resolvePortalRoute("/training/courses/c-1/lessons/l-2", false, learner).lessonId, "l-2");
  assert.equal(resolvePortalRoute("/training/quizzes/q-3", false, learner).quizId, "q-3");
});

test("CourseLmsViewer enforces duplicate-submit lock, idempotencyKey, and sandboxed iframes", () => {
  const src = fs.readFileSync(path.resolve(import.meta.dirname, "../src/components/CourseLmsViewer.jsx"), "utf8");
  assert.equal(src.includes("submitLockRef.current"), true, "must guard against duplicate quiz submissions");
  assert.equal(src.includes("idempotencyKey"), true, "must send idempotencyKey on startAttempt");
  assert.equal(src.includes("dangerouslySetInnerHTML"), false, "must never render raw HTML");
  assert.equal(src.includes("sandbox="), true, "video embed iframe must be sandboxed");
});
