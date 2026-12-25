export const CLIENT_ROLES = [
  "client_admin",
  "client_director",
  "client_manager",
  "client_training_coordinator",
  "client_learner",
];

export const ASSIGNMENT_TYPES = ["mandatory", "optional"];
export const ASSIGNMENT_PRIORITIES = ["low", "normal", "high", "urgent"];
export const ASSIGNMENT_STATUS_FILTERS = [
  "not_started",
  "in_progress",
  "overdue",
  "completed",
  "cancelled",
  "open",
];
export const ASSIGNMENT_SORTS = [
  { value: "due_date", label: "Due date" },
  { value: "assigned_at", label: "Assigned date" },
  { value: "learner", label: "Learner" },
  { value: "course", label: "Course" },
  { value: "priority", label: "Priority" },
];

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Visibility helper for the Training Assignments tab/read views.
 * Documented exception to permissions-only rule: `client_manager` receives 403 on
 * `/client/training/assignments` and `/client/training/compliance/*` by backend design
 * (`denyProjectScoped`), so the tab is hidden for `client_manager`.
 */
export function canReadTrainingAssignments(user, permissions) {
  if (!user || !permissions || typeof permissions.has !== "function") return false;
  if (user.userType === "staff") return permissions.has("training.compliance.read");
  if (user.userType === "client") {
    if (user.clientRole === "client_manager") return false;
    return permissions.has("client.training.compliance.read");
  }
  return false;
}

/**
 * Visibility helper for creating, editing, and cancelling training assignments.
 * Hidden for `client_manager` (returns 403 by backend design).
 */
export function canManageTrainingAssignments(user, permissions) {
  if (!user || !permissions || typeof permissions.has !== "function") return false;
  if (user.userType === "staff") return permissions.has("training.assign");
  if (user.userType === "client") {
    if (user.clientRole === "client_manager") return false;
    return permissions.has("client.training.assign");
  }
  return false;
}

export function isAssignmentOpen(assignment) {
  if (!assignment) return false;
  return assignment.status !== "completed" && assignment.status !== "cancelled";
}

export function isIsoDate(value) {
  return typeof value === "string" && ISO_DATE_RE.test(value.trim());
}

export function validateAssignmentDates({ assignmentDate = "", dueDate = "" } = {}) {
  const aDate = String(assignmentDate || "").trim();
  const dDate = String(dueDate || "").trim();
  if (aDate && !isIsoDate(aDate)) {
    return "Assignment date must be in YYYY-MM-DD format.";
  }
  if (dDate && !isIsoDate(dDate)) {
    return "Due date must be in YYYY-MM-DD format.";
  }
  if (aDate && dDate && dDate < aDate) {
    return "Due date must be on or after the assignment date.";
  }
  return null;
}

export function validateDateRange(from, to, labelText = "date") {
  const f = String(from || "").trim();
  const t = String(to || "").trim();
  if (f && !isIsoDate(f)) return `Start ${labelText} must be YYYY-MM-DD.`;
  if (t && !isIsoDate(t)) return `End ${labelText} must be YYYY-MM-DD.`;
  if (f && t && f > t) return `Start ${labelText} must not be after end ${labelText}.`;
  return null;
}

export function validateCancelReason(reason) {
  const trimmed = String(reason || "").trim();
  if (trimmed.length < 3) return "Cancellation reason must be at least 3 characters.";
  if (trimmed.length > 500) return "Cancellation reason must be 500 characters or fewer.";
  return null;
}

/**
 * Build strict request body for POST /admin/organisations/:orgId/training-assignments
 * or POST /client/training/assignments. Sends only backend-accepted fields.
 */
export function buildCreateAssignmentPayload(form) {
  const payload = {
    courseId: String(form.courseId || "").trim(),
    assignmentType: form.assignmentType || "mandatory",
    priority: form.priority || "normal",
  };

  if (form.allEligibleMembers) {
    payload.allEligibleMembers = true;
    const roles = Array.isArray(form.memberRoles)
      ? form.memberRoles.filter((r) => CLIENT_ROLES.includes(r))
      : [];
    if (roles.length > 0) {
      payload.memberRoles = roles;
    }
  } else {
    const uniqueIds = Array.from(new Set((form.userIds || []).map((id) => String(id).trim()).filter(Boolean)));
    payload.userIds = uniqueIds.slice(0, 500);
  }

  const assignmentDate = String(form.assignmentDate || "").trim();
  if (assignmentDate) payload.assignmentDate = assignmentDate;

  const dueDate = String(form.dueDate || "").trim();
  if (dueDate) payload.dueDate = dueDate;

  const instructions = String(form.instructions || "").trim();
  if (instructions) payload.instructions = instructions;

  return payload;
}

/**
 * Build strict PATCH body for updating an open assignment.
 * Returns null if nothing changed.
 */
export function buildUpdateAssignmentPayload(original, form) {
  const patch = {};
  if (form.assignmentType !== undefined && form.assignmentType !== original.assignmentType) {
    patch.assignmentType = form.assignmentType;
  }
  if (form.priority !== undefined && form.priority !== original.priority) {
    patch.priority = form.priority;
  }
  const nextAssignmentDate = String(form.assignmentDate || "").trim();
  if (nextAssignmentDate && nextAssignmentDate !== (original.assignmentDate || "")) {
    patch.assignmentDate = nextAssignmentDate;
  }
  const nextDueDate = String(form.dueDate ?? "").trim() || null;
  if (nextDueDate !== (original.dueDate || null)) {
    patch.dueDate = nextDueDate;
  }
  const nextInstructions = String(form.instructions ?? "").trim() || null;
  if (nextInstructions !== (original.instructions ?? null)) {
    patch.instructions = nextInstructions;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Build query URL for GET /admin/training-assignments or GET /client/training/assignments.
 * Never includes `organisationId` for client requests.
 */
export function buildAssignmentListQuery(isStaff, filters = {}) {
  const params = new URLSearchParams();
  if (isStaff && filters.organisationId) params.set("organisationId", filters.organisationId);
  if (filters.courseId) params.set("courseId", filters.courseId);
  if (filters.userId) params.set("userId", filters.userId);
  if (filters.status) params.set("status", filters.status);
  if (filters.assignmentType) params.set("assignmentType", filters.assignmentType);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.dueFrom) params.set("dueFrom", filters.dueFrom);
  if (filters.dueTo) params.set("dueTo", filters.dueTo);
  if (filters.assignedFrom) params.set("assignedFrom", filters.assignedFrom);
  if (filters.assignedTo) params.set("assignedTo", filters.assignedTo);
  const search = String(filters.search || "").trim();
  if (search) params.set("search", search);
  params.set("sort", filters.sort || "due_date");
  params.set("order", filters.order || "asc");
  params.set("page", String(Math.max(1, Number(filters.page) || 1)));
  params.set("pageSize", String(Math.max(1, Math.min(100, Number(filters.pageSize) || 20))));
  const base = isStaff ? "/admin/training-assignments" : "/client/training/assignments";
  return `${base}?${params.toString()}`;
}

/**
 * Build query URL for the learner picker:
 *  - Staff: GET /admin/training-compliance/learners?organisationId=...
 *  - Client: GET /client/training/compliance/learners (never sends organisationId)
 */
export function buildLearnerPickerQuery(isStaff, { organisationId = "", search = "", page = 1, pageSize = 20 } = {}) {
  const params = new URLSearchParams();
  if (isStaff && organisationId) params.set("organisationId", organisationId);
  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) params.set("search", trimmedSearch);
  params.set("page", String(Math.max(1, Number(page) || 1)));
  params.set("pageSize", String(Math.max(1, Math.min(100, Number(pageSize) || 20))));
  const base = isStaff ? "/admin/training-compliance/learners" : "/client/training/compliance/learners";
  return `${base}?${params.toString()}`;
}
