import { formatDate, label } from "./api.js";

export const LEARNER_ASSIGNMENT_STATUS_OPTIONS = [
  { value: "", label: "All assignments" },
  { value: "open", label: "Open (not started & in progress)" },
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "overdue", label: "Overdue" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export const LEARNER_ASSIGNMENT_SORT_OPTIONS = [
  { value: "due_date", label: "Due date" },
  { value: "priority", label: "Priority" },
  { value: "assigned_at", label: "Assigned date" },
  { value: "course", label: "Course title" },
];

/**
 * Only client_learner users with the backend `client.training.self.read` permission
 * should see the dedicated learner dashboard as their primary /training view.
 */
export function canShowLearnerDashboard(user, permissions) {
  if (!user || user.userType !== "client" || user.clientRole !== "client_learner") {
    return false;
  }
  return Boolean(permissions && typeof permissions.has === "function" && permissions.has("client.training.self.read"));
}

/**
 * Format assignment progress strictly from backend `progressPercent`.
 * Never fabricates a number when `progressPercent` is null or undefined.
 */
export function formatAssignmentProgress(assignment) {
  const raw = assignment?.progressPercent;
  if (raw === null || raw === undefined || Number.isNaN(Number(raw))) {
    const status = assignment?.status;
    return {
      hasProgress: false,
      value: null,
      label: status === "not_started" ? "Not started" : "Not available",
    };
  }
  const clamped = Math.max(0, Math.min(100, Math.round(Number(raw))));
  return {
    hasProgress: true,
    value: clamped,
    label: `${clamped}%`,
  };
}

export function formatDueCountdown(assignment) {
  if (!assignment?.dueDate) return "No due date";
  const dateText = formatDate(assignment.dueDate);
  const days = assignment.daysUntilDue;
  if (assignment.status === "completed") {
    return `Due ${dateText}`;
  }
  if (assignment.status === "cancelled") {
    return `Due ${dateText}`;
  }
  if (assignment.isOverdue || (typeof days === "number" && days < 0)) {
    const overdueDays = typeof days === "number" ? Math.abs(days) : null;
    return overdueDays === 1
      ? `Overdue by 1 day (${dateText})`
      : overdueDays != null
        ? `Overdue by ${overdueDays} days (${dateText})`
        : `Overdue (${dateText})`;
  }
  if (days === 0) return `Due today (${dateText})`;
  if (days === 1) return `Due tomorrow (${dateText})`;
  if (typeof days === "number" && days > 1) return `Due in ${days} days (${dateText})`;
  return `Due ${dateText}`;
}

export function assignmentActionLabel(assignment) {
  if (!assignment) return "Open course";
  if (assignment.status === "in_progress") return "Continue";
  if (assignment.status === "completed") return "Review";
  return "Start";
}

export function assignmentStatusTone(status) {
  if (status === "completed") return "completed";
  if (status === "overdue") return "on_hold";
  if (status === "in_progress") return "in_progress";
  if (status === "cancelled") return "archived";
  if (status === "not_started") return "not_started";
  return status || "pending";
}

export function assignmentStatusLabel(status) {
  if (!status) return "Unknown";
  return label(status);
}

export function priorityTone(priority) {
  if (priority === "urgent" || priority === "high") return "on_hold";
  if (priority === "normal") return "in_progress";
  return "not_started";
}

export function buildMyAssignmentsQuery({
  status = "",
  assignmentType = "",
  sort = "due_date",
  order = "asc",
  page = 1,
  pageSize = 10,
} = {}) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  if (assignmentType) params.set("assignmentType", assignmentType);
  if (sort) params.set("sort", sort);
  if (order) params.set("order", order);
  params.set("page", String(Math.max(1, Number(page) || 1)));
  params.set("pageSize", String(Math.max(1, Math.min(100, Number(pageSize) || 10))));
  return `/client/training/my-assignments?${params.toString()}`;
}

/**
 * Normalize a `renewalsDue` entry from GET /client/training/my-dashboard into the
 * shape expected by LearnerRenewalsPanel.
 */
export function normalizeRenewalCertificate(item) {
  if (!item) return null;
  return {
    id: item.id,
    courseId: item.courseId || item.course?.id || null,
    courseTitle: item.courseTitle || item.course?.title || "Training course",
    certificateNumber: item.certificateNumber || "",
    status: item.expiryStatus || item.status || "expiring_soon",
    expiresOn: item.expiresOn || item.expiryDate || null,
    daysUntilExpiry: item.daysUntilExpiry ?? null,
  };
}
