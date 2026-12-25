import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMatrixQuery,
  buildReviewPayload,
  matrixStateLabel,
  submissionDownloadPath,
  submissionListPath,
  submissionStatusLabel,
  validateReview,
} from "../src/trainingSubmissionsUtils.js";

test("submission paths keep learners on their own records and give managers no download", () => {
  assert.equal(submissionListPath("learner", "a1"), "/client/training/my-assignments/a1/submissions");
  assert.equal(submissionListPath("staff", "a1"), "/admin/training-assignments/a1/submissions");
  assert.equal(submissionListPath("manager", "a1"), "/client/training/assignments/a1/submissions");
  assert.equal(submissionDownloadPath("learner", "s1"), "/client/training/my-submissions/s1/download");
  assert.equal(submissionDownloadPath("staff", "s1"), "/admin/training-submissions/s1/download");
  assert.equal(submissionDownloadPath("manager", "s1"), null);
});

test("requesting changes needs feedback; empty feedback is not sent", () => {
  assert.match(validateReview({ decision: "changes_requested", feedback: "  " }), /feedback/i);
  assert.equal(validateReview({ decision: "approved", feedback: "" }), "");
  assert.deepEqual(buildReviewPayload({ decision: "approved", feedback: " " }), { decision: "approved" });
  assert.deepEqual(buildReviewPayload({ decision: "changes_requested", feedback: " Fix " }), {
    decision: "changes_requested", feedback: "Fix",
  });
});

test("matrix query: clients never send organisationId and exports are not paginated", () => {
  assert.equal(
    buildMatrixQuery(true, { organisationId: "o1", search: " sam " }),
    "/admin/training-compliance/matrix?organisationId=o1&search=sam&page=1&pageSize=20",
  );
  assert.equal(
    buildMatrixQuery(false, { organisationId: "o1", courseId: "c1", page: 3, format: "csv" }),
    "/client/training/compliance/matrix?courseId=c1&format=csv",
  );
  assert.equal(matrixStateLabel("overdue"), "Overdue");
  assert.equal(submissionStatusLabel("submitted"), "Awaiting review");
});
