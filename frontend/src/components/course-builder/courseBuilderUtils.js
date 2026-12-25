export const LESSON_CONTENT_TYPES = [
  "video",
  "pdf",
  "document",
  "text",
  "external_link",
  "quiz",
];

export function canAccessCourseBuilder(isStaff, permissions) {
  return Boolean(
    isStaff &&
      permissions &&
      typeof permissions.has === "function" &&
      permissions.has("training.course.manage"),
  );
}

/**
 * Swap an item one position up (-1) or down (+1) and return a new array.
 */
export function swapArrayOrder(items = [], index, direction) {
  const list = Array.isArray(items) ? [...items] : [];
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list;
  }
  const [moved] = list.splice(index, 1);
  list.splice(target, 0, moved);
  return list;
}

export function buildModuleReorderPayload(modules = []) {
  return {
    moduleIds: (Array.isArray(modules) ? modules : []).map((m) => m.id).filter(Boolean),
  };
}

export function buildLessonReorderPayload(lessons = []) {
  return {
    lessonIds: (Array.isArray(lessons) ? lessons : []).map((l) => l.id).filter(Boolean),
  };
}

export function buildModulePayload({ title, description = "", isPublished = false } = {}) {
  const payload = {
    title: String(title || "").trim(),
    isPublished: Boolean(isPublished),
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;
  else if (description === null) payload.description = null;
  return payload;
}

export function buildLessonCreatePayload({
  title,
  description = "",
  contentType = "text",
  textContent = "",
  externalUrl = "",
  durationMinutes = "",
  isPublished = false,
} = {}) {
  const payload = {
    title: String(title || "").trim(),
    contentType: LESSON_CONTENT_TYPES.includes(contentType) ? contentType : "text",
    isPublished: Boolean(isPublished),
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;

  const text = String(textContent || "").trim();
  if (text) payload.textContent = text;

  const url = String(externalUrl || "").trim();
  if (url) payload.externalUrl = url;

  if (durationMinutes !== "" && durationMinutes !== null && durationMinutes !== undefined) {
    const mins = Number.parseInt(String(durationMinutes), 10);
    if (Number.isFinite(mins) && mins >= 1) payload.durationMinutes = mins;
  }

  return payload;
}

export function buildLessonUpdatePayload({
  title,
  description,
  contentType,
  textContent,
  externalUrl,
  durationMinutes,
  isPublished,
} = {}) {
  const payload = {};
  if (title !== undefined) payload.title = String(title || "").trim();
  if (description !== undefined) {
    const desc = String(description || "").trim();
    payload.description = desc || null;
  }
  if (contentType !== undefined) payload.contentType = contentType;
  if (textContent !== undefined) {
    const text = String(textContent || "").trim();
    payload.textContent = text || null;
  }
  if (externalUrl !== undefined) {
    const url = String(externalUrl || "").trim();
    payload.externalUrl = url || null;
  }
  if (durationMinutes !== undefined) {
    if (durationMinutes === "" || durationMinutes === null) {
      payload.durationMinutes = null;
    } else {
      const mins = Number.parseInt(String(durationMinutes), 10);
      if (Number.isFinite(mins) && mins >= 1) payload.durationMinutes = mins;
    }
  }
  if (isPublished !== undefined) payload.isPublished = Boolean(isPublished);
  return payload;
}
