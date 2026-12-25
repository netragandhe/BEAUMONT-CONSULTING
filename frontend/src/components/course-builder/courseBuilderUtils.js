export const LESSON_CONTENT_TYPES = [
  "video",
  "pdf",
  "document",
  "text",
  "external_link",
  "quiz",
];

export const MATERIAL_LINK_TYPES = [
  "video",
  "pdf",
  "document",
  "text",
  "external_link",
];

// mp4 and webm uploads are not supported; video is URL-only.
export const MATERIAL_UPLOAD_TYPES = ["pdf", "document"];

export function isValidHttpUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateLessonContent({ contentType = "text", externalUrl = "" } = {}) {
  const url = String(externalUrl || "").trim();
  if (contentType === "external_link") {
    if (!url) return "External URL is required when content type is External Link.";
    if (!isValidHttpUrl(url)) return "External URL must be a valid http:// or https:// address.";
  }
  if (contentType === "video" && url && !isValidHttpUrl(url)) {
    return "Video URL must be a valid http:// or https:// address.";
  }
  return null;
}

export function buildLessonContentPayload({
  contentType = "text",
  textContent = "",
  externalUrl = "",
  durationMinutes = "",
} = {}) {
  const payload = {
    contentType: LESSON_CONTENT_TYPES.includes(contentType) ? contentType : "text",
    textContent: String(textContent || "").trim() || null,
    externalUrl: String(externalUrl || "").trim() || null,
  };
  if (durationMinutes === "" || durationMinutes === null || durationMinutes === undefined) {
    payload.durationMinutes = null;
  } else {
    const mins = Number.parseInt(String(durationMinutes), 10);
    payload.durationMinutes = Number.isFinite(mins) && mins >= 1 ? mins : null;
  }
  return payload;
}

export function validateMaterialLink({ materialType = "external_link", externalUrl = "" } = {}, { isDocumentBacked = false } = {}) {
  if (isDocumentBacked) return null;
  const url = String(externalUrl || "").trim();
  if (materialType !== "text") {
    if (!url) return "Please provide an http:// or https:// URL for this material.";
    if (!isValidHttpUrl(url)) return "Material URL must be a valid http:// or https:// address.";
  } else if (url && !isValidHttpUrl(url)) {
    return "Material URL must be a valid http:// or https:// address.";
  }
  return null;
}

export function inferMaterialTypeFromFile(file) {
  const name = String(file?.name || "").trim().toLowerCase();
  return name.endsWith(".pdf") ? "pdf" : "document";
}

export function buildMaterialLinkPayload({
  materialType = "external_link",
  title = "",
  description = "",
  externalUrl = "",
} = {}) {
  const payload = {
    materialType: MATERIAL_LINK_TYPES.includes(materialType) ? materialType : "external_link",
    title: String(title || "").trim(),
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;
  const url = String(externalUrl || "").trim();
  if (url) payload.externalUrl = url;
  return payload;
}

export function buildMaterialUpdatePayload(
  { title, description, materialType, externalUrl } = {},
  { isDocumentBacked = false } = {},
) {
  const payload = {};
  if (title !== undefined) payload.title = String(title || "").trim();
  if (description !== undefined) {
    const desc = String(description || "").trim();
    payload.description = desc || null;
  }
  if (materialType !== undefined) payload.materialType = materialType;
  if (!isDocumentBacked && externalUrl !== undefined) {
    const url = String(externalUrl || "").trim();
    payload.externalUrl = url || null;
  }
  return payload;
}

export function buildMaterialUploadFields({
  organisationId = "",
  title = "",
  description = "",
  materialType = "document",
  visibility = "shared",
} = {}) {
  const fields = {
    organisationId: String(organisationId || "").trim(),
    materialType: MATERIAL_UPLOAD_TYPES.includes(materialType) ? materialType : "document",
    visibility: visibility === "internal" ? "internal" : "shared",
  };
  const trimmedTitle = String(title || "").trim();
  if (trimmedTitle) fields.title = trimmedTitle;
  const trimmedDesc = String(description || "").trim();
  if (trimmedDesc) fields.description = trimmedDesc;
  return fields;
}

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
