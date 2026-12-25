export const MAX_PROJECT_MEMBERS = 200;

export function canViewProjectMembersPanel(user, permissions) {
  if (!user || user.userType !== "staff") return false;
  return Boolean(permissions && typeof permissions.has === "function" && permissions.has("project.read"));
}

export function canEditProjectMembers(user, permissions) {
  if (!user || user.userType !== "staff") return false;
  return Boolean(permissions && typeof permissions.has === "function" && permissions.has("project.write"));
}

/**
 * Build the strict PUT /admin/projects/:projectId/members payload:
 * `{ userIds: string[] }` (deduplicated, max 200). Replaces the full member list.
 */
export function buildProjectMembersPayload(userIds = []) {
  const unique = Array.from(
    new Set((Array.isArray(userIds) ? userIds : []).map((id) => String(id || "").trim()).filter(Boolean)),
  );
  return {
    userIds: unique.slice(0, MAX_PROJECT_MEMBERS),
  };
}

export function addMemberId(currentIds = [], userId) {
  const id = String(userId || "").trim();
  if (!id) return Array.isArray(currentIds) ? currentIds : [];
  const next = Array.from(new Set([...(currentIds || []), id]));
  return next.slice(0, MAX_PROJECT_MEMBERS);
}

export function removeMemberId(currentIds = [], userId) {
  const id = String(userId || "").trim();
  return (currentIds || []).filter((entry) => entry !== id);
}

export function buildProjectDeliverablesQuery(isStaff, projectId, { status = "", page = 1, pageSize = 20 } = {}) {
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  if (status) params.set("status", status);
  params.set("page", String(Math.max(1, Number(page) || 1)));
  params.set("pageSize", String(Math.max(1, Math.min(100, Number(pageSize) || 20))));
  return `${isStaff ? "/admin/deliverables" : "/client/deliverables"}?${params.toString()}`;
}
