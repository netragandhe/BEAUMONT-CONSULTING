// Mirrored from backend/src/core/constants/consulting.js and document.validation.js.
// Presentation helpers only — the backend remains the final authority for all enums and permissions.

export const ORGANISATION_STATUSES = [
  "onboarding",
  "active",
  "on_hold",
  "completed",
  "archived",
];

export const PROJECT_STATUSES = [
  "not_started",
  "onboarding",
  "in_progress",
  "awaiting_client_information",
  "awaiting_beaumont_review",
  "awaiting_client_approval",
  "completed",
  "on_hold",
];

export const DELIVERABLE_STATUSES = [
  "not_started",
  "in_progress",
  "draft",
  "submitted_for_review",
  "awaiting_client_feedback",
  "amendments_required",
  "approved",
  "completed",
];

export const STAFF_DELIVERABLE_STATUSES = DELIVERABLE_STATUSES.filter((s) => s !== "approved");
export const DELIVERABLE_CLIENT_REVIEWABLE = ["submitted_for_review", "awaiting_client_feedback"];

export const FEEDBACK_DECISIONS = ["comment", "amendments_requested", "approved"];
export const CLIENT_DOCUMENT_REVIEW_ACTIONS = ["comment", "amendment_requested", "approved"];

export const DOCUMENT_VISIBILITIES = ["internal", "shared"];
export const DOCUMENT_CATEGORIES = [
  "policy",
  "report",
  "contract",
  "evidence",
  "training",
  "deliverable",
  "general",
];

export const ALLOWED_UPLOAD_EXTENSIONS = [
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
  "odt", "ods", "odp", "rtf", "csv", "txt", "md",
  "png", "jpg", "jpeg", "gif", "webp",
];

export const DANGEROUS_UPLOAD_EXTENSIONS = [
  "exe", "dll", "so", "dylib", "bin", "msi", "com", "scr", "pif", "cpl",
  "bat", "cmd", "sh", "bash", "zsh", "ps1", "psm1", "vbs", "vbe", "wsf", "wsh",
  "js", "mjs", "cjs", "ts", "jsx", "tsx", "php", "phtml", "php5", "phar",
  "py", "pyc", "rb", "pl", "cgi", "asp", "aspx", "jsp", "jar", "war", "class",
  "html", "htm", "xhtml", "svg", "svgz", "xml", "xsl", "swf", "lnk", "reg", "hta",
];

export const MAX_UPLOAD_BYTES_DEFAULT = 20 * 1024 * 1024; // 20 MB

export const ACTION_STATUSES = ["open", "in_progress", "completed", "cancelled"];
export const CLIENT_ACTION_STATUSES = ["open", "in_progress", "completed"];

export const MEETING_STATUSES = ["scheduled", "held", "cancelled"];
export const PROJECT_TASK_STATUSES = ["open", "done"];

export const COURSE_STATUSES = ["draft", "active", "archived"];
export const TRAINING_SESSION_STATUSES = ["scheduled", "completed", "cancelled"];
export const CERTIFICATE_LIFECYCLE_STATUSES = ["active", "expiring_soon", "expired", "revoked", "superseded"];

export const NOTIFICATION_TYPES = [
  "document.version_uploaded",
  "deliverable.submitted_for_review",
  "document.review_requested",
  "message.new",
  "action.assigned",
  "meeting.scheduled",
  "training.materials_added",
  "deadline.deliverable_due",
  "deadline.action_due",
  "support.request_created",
  "support.reply_added",
  "support.status_changed",
  "training.certificate_issued",
  "training.certificate_renewed",
  "training.certificate_revoked",
  "training.certificate_expiring",
  "training.certificate_expired",
  "training.renewal_overdue",
  "training.assignment_created",
  "training.assignment_updated",
  "training.assignment_cancelled",
  "training.assignment_due_soon",
  "training.assignment_due",
  "training.assignment_overdue",
  "training.assignment_overdue_escalation",
  "training.submission_received",
  "training.submission_reviewed",
];

export const SUPPORT_STATUSES = ["open", "in_progress", "resolved", "closed"];
export const SUPPORT_CATEGORIES = ["general", "technical", "billing", "training", "documents", "access"];

export const REPORT_DEFINITIONS = [
  { type: "project-progress", title: "Project progress", staffPerm: "report.read", clientPerm: "client.reports.read" },
  { type: "consultancy-completion", title: "Consultancy completion", staffPerm: "report.read", clientPerm: "client.reports.read" },
  { type: "deliverables", title: "Deliverables status", staffPerm: "report.read", clientPerm: "client.reports.read" },
  { type: "outstanding-actions", title: "Outstanding actions", staffPerm: "report.read", clientPerm: "client.reports.read" },
  { type: "training-attendance", title: "Training attendance", staffPerm: "report.training.read", clientPerm: "client.reports.training.read" },
  { type: "training-certificates", title: "Training certificates", staffPerm: "report.training.read", clientPerm: "client.reports.training.read" },
  { type: "client-activity", title: "Client activity", staffPerm: "report.activity.read", clientPerm: null },
];

export const REPORT_FORMATS = ["json", "csv", "xlsx", "pdf"];

export function validateUploadFile(file, maxBytes = MAX_UPLOAD_BYTES_DEFAULT) {
  if (!file) return "Please choose a file to upload.";
  if (file.size === 0) return "Empty files cannot be uploaded.";
  if (file.size > maxBytes) {
    return `File exceeds the maximum allowed size (${formatBytes(maxBytes)}).`;
  }
  const name = String(file.name || "");
  if (name.includes("\0") || /(^|[\\/])\.\.([\\/]|$)/.test(name)) {
    return "Filename contains unsafe characters or path sequences.";
  }
  const parts = name.toLowerCase().split(".").filter(Boolean);
  if (parts.length < 2) return "File must include a supported file extension.";
  const ext = parts[parts.length - 1];
  const middle = parts.slice(1, -1);
  if (middle.some((part) => DANGEROUS_UPLOAD_EXTENSIONS.includes(part))) {
    return "Disallowed double file extension detected.";
  }
  if (!ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
    return `Unsupported file type ".${ext}". Allowed: ${ALLOWED_UPLOAD_EXTENSIONS.join(", ")}.`;
  }
  return "";
}

export function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (!Number.isFinite(num) || num <= 0) return "0 B";
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function toIsoDateTime(localDateTime) {
  if (!localDateTime) return null;
  const parsed = new Date(localDateTime);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function toLocalDateTimeInput(isoValue) {
  if (!isoValue) return "";
  const date = new Date(isoValue);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
