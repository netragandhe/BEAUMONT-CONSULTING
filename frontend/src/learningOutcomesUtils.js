export const OUTCOME_STATUSES = ["not_started", "in_progress", "achieved"];

export function outcomeStatusTone(status) {
  if (status === "achieved") return "completed";
  if (status === "in_progress") return "in_progress";
  return "not_started";
}

export function canLearnerEditOutcome(outcome, permissions) {
  if (!outcome) return false;
  if (!permissions || typeof permissions.has !== "function" || !permissions.has("client.training.self.complete")) {
    return false;
  }
  return !outcome.progress?.assessedBy;
}

export function canTrainerReadOutcomes(isStaff, permissions) {
  return Boolean(
    isStaff &&
      permissions &&
      typeof permissions.has === "function" &&
      permissions.has("training.compliance.read"),
  );
}

export function canTrainerAssessOutcomes(isStaff, permissions) {
  return Boolean(
    isStaff &&
      permissions &&
      typeof permissions.has === "function" &&
      permissions.has("training.assign"),
  );
}

/**
 * Group outcomes by moduleTitle, placing whole-course outcomes (moduleId == null) first.
 */
export function groupOutcomesByUnit(items = []) {
  const wholeCourse = [];
  const unitMap = new Map();

  for (const item of Array.isArray(items) ? items : []) {
    if (!item?.moduleId) {
      wholeCourse.push(item);
    } else {
      const key = item.moduleId;
      if (!unitMap.has(key)) {
        unitMap.set(key, {
          key,
          title: item.moduleTitle || "Unit",
          items: [],
        });
      }
      unitMap.get(key).items.push(item);
    }
  }

  const groups = [];
  if (wholeCourse.length > 0) {
    groups.push({ key: "__whole_course__", title: "Whole course", items: wholeCourse });
  }
  for (const group of unitMap.values()) {
    groups.push(group);
  }
  return groups;
}

/**
 * Build strict PUT/POST progress body: `{ status, notes? }`.
 * Omits `notes` if unchanged from `initialNotes`.
 */
export function buildOutcomeProgressPayload({ status = "not_started", notes = "", initialNotes = "" } = {}) {
  const payload = {
    status: OUTCOME_STATUSES.includes(status) ? status : "not_started",
  };
  const nextNotes = String(notes ?? "").trim();
  const prevNotes = String(initialNotes ?? "").trim();
  if (nextNotes !== prevNotes) {
    payload.notes = nextNotes || null;
  }
  return payload;
}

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
