const SUBMISSION_STATUS = {
  submitted: { label: "Awaiting review", tone: "review" },
  approved: { label: "Approved", tone: "completed" },
  changes_requested: { label: "Changes requested", tone: "on_hold" },
};

export function submissionStatusLabel(status) {
  return SUBMISSION_STATUS[status]?.label || "Unknown";
}

export function submissionStatusTone(status) {
  return SUBMISSION_STATUS[status]?.tone || "draft";
}

/** API paths for each viewer: the learner's own work, staff review, or client manager (read only). */
export function submissionListPath(mode, assignmentId) {
  const id = encodeURIComponent(assignmentId);
  if (mode === "learner") return `/client/training/my-assignments/${id}/submissions`;
  if (mode === "staff") return `/admin/training-assignments/${id}/submissions`;
  return `/client/training/assignments/${id}/submissions`;
}

/** Client managers may see status and feedback, but not download a learner's file. */
export function submissionDownloadPath(mode, submissionId) {
  const id = encodeURIComponent(submissionId);
  if (mode === "learner") return `/client/training/my-submissions/${id}/download`;
  if (mode === "staff") return `/admin/training-submissions/${id}/download`;
  return null;
}

export function validateReview({ decision, feedback }) {
  if (decision === "changes_requested" && !String(feedback || "").trim()) {
    return "Write feedback so the learner knows what to change.";
  }
  return "";
}

export function buildReviewPayload({ decision, feedback }) {
  const text = String(feedback || "").trim();
  return text ? { decision, feedback: text } : { decision };
}

const MATRIX_STATE = {
  completed: { label: "Completed", tone: "completed" },
  expired: { label: "Expired", tone: "on_hold" },
  overdue: { label: "Overdue", tone: "on_hold" },
  in_progress: { label: "In progress", tone: "in_progress" },
  not_started: { label: "Not started", tone: "not_started" },
};

export function matrixStateLabel(state) {
  return MATRIX_STATE[state]?.label || "Unknown";
}

export function matrixStateTone(state) {
  return MATRIX_STATE[state]?.tone || "draft";
}

export function buildMatrixQuery(
  isStaff,
  { organisationId = "", courseId = "", search = "", page = 1, pageSize = 20, format = "" } = {},
) {
  const params = new URLSearchParams();
  if (isStaff && organisationId) params.set("organisationId", organisationId);
  if (courseId) params.set("courseId", courseId);
  const text = String(search || "").trim();
  if (text) params.set("search", text);
  if (format) {
    params.set("format", format);
  } else {
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
  }
  return `${isStaff ? "/admin/training-compliance" : "/client/training/compliance"}/matrix?${params.toString()}`;
}
