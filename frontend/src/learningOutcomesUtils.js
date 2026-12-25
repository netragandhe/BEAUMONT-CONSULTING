export const OUTCOME_STATUSES = ["not_started", "in_progress", "achieved"];

export function buildOutcomeCreatePayload({
  title = "",
  description = "",
  code = "",
  moduleId = "",
  sortOrder = 0,
  isActive = true,
} = {}) {
  const payload = {
    title: String(title || "").trim(),
    moduleId: moduleId ? String(moduleId).trim() : null,
    sortOrder: Number.isFinite(Number(sortOrder)) ? Math.max(0, Math.round(Number(sortOrder))) : 0,
    isActive: Boolean(isActive),
  };
  const trimmedCode = String(code || "").trim();
  if (trimmedCode) payload.code = trimmedCode;

  const trimmedDesc = String(description || "").trim();
  if (trimmedDesc) payload.description = trimmedDesc;

  return payload;
}

export function buildOutcomeUpdatePayload({
  title,
  description,
  code,
  moduleId,
  sortOrder,
  isActive,
} = {}) {
  const payload = {};
  if (title !== undefined) payload.title = String(title || "").trim();
  if (description !== undefined) {
    const trimmedDesc = String(description || "").trim();
    payload.description = trimmedDesc || null;
  }
  if (code !== undefined) {
    const trimmedCode = String(code || "").trim();
    payload.code = trimmedCode || null;
  }
  if (moduleId !== undefined) {
    payload.moduleId = moduleId ? String(moduleId).trim() : null;
  }
  if (sortOrder !== undefined) {
    const n = Number(sortOrder);
    if (Number.isFinite(n) && n >= 0) payload.sortOrder = Math.round(n);
  }
  if (isActive !== undefined) payload.isActive = Boolean(isActive);
  return payload;
}

/**
 * Given an already-reordered array of outcomes, returns `{ id, sortOrder }` patches
 * for every outcome whose `sortOrder` differs from its new array index.
 */
export function buildOutcomeSortUpdates(reorderedOutcomes = []) {
  const patches = [];
  const list = Array.isArray(reorderedOutcomes) ? reorderedOutcomes : [];
  list.forEach((item, index) => {
    if (!item?.id) return;
    if (Number(item.sortOrder) !== index) {
      patches.push({ id: item.id, sortOrder: index });
    }
  });
  return patches;
}

export function formatOutcomeApiError(err) {
  if (!err) return "Request failed.";
  if (err.status === 409 && /code/i.test(String(err.message || ""))) {
    return "Duplicate outcome code: this code already exists in this course. Please use a unique code or leave it blank.";
  }
  return err.message || "Request failed.";
}
