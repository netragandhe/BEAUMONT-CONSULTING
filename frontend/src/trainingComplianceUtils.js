export const COMPLIANCE_LEARNER_STATUS_OPTIONS = [
  { value: "", label: "All learners" },
  { value: "outstanding", label: "Outstanding" },
  { value: "compliant", label: "Compliant" },
  { value: "no_mandatory_training", label: "No mandatory training" },
];

/**
 * Visibility helper for the Training Compliance Dashboard.
 * Documented exception to permissions-only rule: `client_manager` receives 403
 * on `/client/training/compliance/*` by backend design (`denyProjectScoped`),
 * so the dashboard is hidden for `client_manager`.
 */
export function canViewTrainingComplianceDashboard(user, permissions) {
  if (!user || !permissions || typeof permissions.has !== "function") return false;
  if (user.userType === "staff") return permissions.has("training.compliance.read");
  if (user.userType === "client") {
    if (user.clientRole === "client_manager") return false;
    return permissions.has("client.training.compliance.read");
  }
  return false;
}

export function complianceBasePath(isStaff) {
  return isStaff ? "/admin/training-compliance" : "/client/training/compliance";
}

export function buildComplianceOverviewQuery(isStaff, { organisationId = "", courseId = "" } = {}) {
  const params = new URLSearchParams();
  if (isStaff && organisationId) params.set("organisationId", organisationId);
  if (courseId) params.set("courseId", courseId);
  const qs = params.toString();
  const base = `${complianceBasePath(isStaff)}/overview`;
  return qs ? `${base}?${qs}` : base;
}

export function buildComplianceLearnersQuery(
  isStaff,
  { organisationId = "", courseId = "", status = "", search = "", page = 1, pageSize = 20 } = {},
) {
  const params = new URLSearchParams();
  if (isStaff && organisationId) params.set("organisationId", organisationId);
  if (courseId) params.set("courseId", courseId);
  if (status) params.set("status", status);
  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) params.set("search", trimmedSearch);
  params.set("page", String(Math.max(1, Number(page) || 1)));
  params.set("pageSize", String(Math.max(1, Math.min(100, Number(pageSize) || 20))));
  return `${complianceBasePath(isStaff)}/learners?${params.toString()}`;
}

export function buildComplianceCoursesQuery(
  isStaff,
  { organisationId = "", courseId = "", page = 1, pageSize = 20 } = {},
) {
  const params = new URLSearchParams();
  if (isStaff && organisationId) params.set("organisationId", organisationId);
  if (courseId) params.set("courseId", courseId);
  params.set("page", String(Math.max(1, Number(page) || 1)));
  params.set("pageSize", String(Math.max(1, Math.min(100, Number(pageSize) || 20))));
  return `${complianceBasePath(isStaff)}/courses?${params.toString()}`;
}

export function buildComplianceLearnerDetailPath(isStaff, userId) {
  return `${complianceBasePath(isStaff)}/learners/${encodeURIComponent(userId)}`;
}

export function formatCompliancePercentage(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return "No mandatory training";
  }
  return `${Math.round(Number(value))}%`;
}

const CERTIFICATE_EXPIRY_STATUS = {
  valid: { label: "Valid", tone: "completed" },
  expiring_soon: { label: "Expiring soon", tone: "review" },
  renewal_pending: { label: "Renewal pending", tone: "review" },
  expired: { label: "Expired", tone: "on_hold" },
  revoked: { label: "Revoked", tone: "on_hold" },
  renewed: { label: "Renewed", tone: "archived" },
};

export function certificateExpiryLabel(status) {
  return CERTIFICATE_EXPIRY_STATUS[status]?.label || "Unknown";
}

export function certificateExpiryTone(status) {
  return CERTIFICATE_EXPIRY_STATUS[status]?.tone || "draft";
}

export function complianceStatusTone(status) {
  if (status === "compliant") return "completed";
  if (status === "outstanding") return "on_hold";
  if (status === "no_mandatory_training") return "not_started";
  return status || "pending";
}

export function complianceStatusLabel(status) {
  if (status === "compliant") return "Compliant";
  if (status === "outstanding") return "Outstanding";
  if (status === "no_mandatory_training") return "No mandatory training";
  return status || "Unknown";
}
