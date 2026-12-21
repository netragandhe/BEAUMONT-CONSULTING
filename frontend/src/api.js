export const API_BASE = "/api/consulting";
export const TOKEN_KEY = "beaumont.consulting.token";

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export async function apiRequest(path, { token, method = "GET", body, signal } = {}) {
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  if (response.status === 204) {
    if (!response.ok) throw new ApiError("The request could not be completed.", response.status);
    return null;
  }

  const rawText = await response.text();
  let payload = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message || `Request failed (${response.status}).`,
      response.status,
      payload?.error?.details,
    );
  }
  return payload;
}

export function initials(name = "") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export function label(value = "") {
  return String(value)
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function inviteNoticeMessage(invite, targetLabel = "Invitation") {
  if (!invite) return `${targetLabel} created.`;
  if (invite.delivery === "not_sent_email_service_pending") {
    return `${targetLabel} created, but email delivery is pending (no email was sent).`;
  }
  return `${targetLabel} created.`;
}

export function buildAcceptInviteUrl(devInviteToken) {
  if (!devInviteToken) return "";
  return `${window.location.origin}/accept-invite?token=${encodeURIComponent(devInviteToken)}`;
}
