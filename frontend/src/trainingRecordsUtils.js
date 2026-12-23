/**
 * Pure presentation & permission helpers for D2-MP9 (Learner Dashboard,
 * Certificates, Renewals & Compliance). Uses real backend DTOs only.
 */

export function certStatusTone(status) {
  switch (String(status || "").toLowerCase()) {
    case "active":
      return "completed";
    case "expiring_soon":
      return "review";
    case "expired":
    case "revoked":
      return "on_hold";
    case "superseded":
      return "archived";
    default:
      return "draft";
  }
}

export function certStatusLabel(status) {
  switch (String(status || "").toLowerCase()) {
    case "active":
      return "Valid";
    case "expiring_soon":
      return "Expiring soon";
    case "expired":
      return "Expired";
    case "revoked":
      return "Revoked";
    case "superseded":
      return "Superseded";
    default:
      return status ? String(status) : "Issued";
  }
}

export function formatExpiryCountdown(daysUntilExpiry, expiresOn) {
  if (!expiresOn) return "No expiry";
  if (daysUntilExpiry === null || daysUntilExpiry === undefined) return expiresOn;
  const days = Number(daysUntilExpiry);
  if (!Number.isFinite(days)) return expiresOn;
  if (days < 0) return `Expired ${Math.abs(days)}d ago (${expiresOn})`;
  if (days === 0) return `Expires today (${expiresOn})`;
  return `In ${days}d (${expiresOn})`;
}

export function splitCoursesByMandatory(courses = []) {
  const mandatory = [];
  const optional = [];
  for (const c of courses) {
    if (Boolean(c?.isMandatory)) mandatory.push(c);
    else optional.push(c);
  }
  return { mandatory, optional };
}

/**
 * Mirrors backend denyProjectScopedCompliance in certificate.routes.js:
 *  - Staff need training.compliance.read
 *  - Clients need client.training.compliance.read AND must not be project-restricted (client_manager)
 */
export function canAccessOrgCompliance(user, permissions) {
  if (!user || !permissions) return false;
  if (user.userType === "staff") return permissions.has("training.compliance.read");
  if (user.userType === "client") {
    return permissions.has("client.training.compliance.read") && user.clientRole !== "client_manager";
  }
  return false;
}

const CERTIFICATE_NOTIFICATION_SET = new Set([
  "training.certificate_issued",
  "training.certificate_renewed",
  "training.certificate_revoked",
  "training.certificate_expiring",
  "training.certificate_expired",
  "training.renewal_overdue",
]);

export function isCertificateNotification(type) {
  return CERTIFICATE_NOTIFICATION_SET.has(String(type || ""));
}

export function sortComplianceCertificates(rows = [], sortBy = "expiry_asc") {
  const copy = [...rows];
  if (sortBy === "expiry_desc") {
    copy.sort((a, b) => {
      if (!a.expiresOn && !b.expiresOn) return 0;
      if (!a.expiresOn) return 1;
      if (!b.expiresOn) return -1;
      return b.expiresOn.localeCompare(a.expiresOn);
    });
  } else if (sortBy === "issued_desc") {
    copy.sort((a, b) => new Date(b.issuedAt || 0) - new Date(a.issuedAt || 0));
  } else if (sortBy === "holder_asc") {
    copy.sort((a, b) => String(a.holderName || "").localeCompare(String(b.holderName || "")));
  } else if (sortBy === "course_asc") {
    copy.sort((a, b) => String(a.courseTitle || "").localeCompare(String(b.courseTitle || "")));
  } else if (sortBy === "status_asc") {
    copy.sort((a, b) => String(a.status || "").localeCompare(String(b.status || "")));
  } else {
    copy.sort((a, b) => {
      if (!a.expiresOn && !b.expiresOn) return 0;
      if (!a.expiresOn) return 1;
      if (!b.expiresOn) return -1;
      return a.expiresOn.localeCompare(b.expiresOn);
    });
  }
  return copy;
}

export function extractPublicVerifyCode(pathname = "") {
  const match = String(pathname || "").match(/^\/verify-certificate\/([A-Za-z0-9_-]{1,128})\/?$/);
  return match ? match[1] : null;
}
