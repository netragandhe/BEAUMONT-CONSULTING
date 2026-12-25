/**
 * Pure helpers for deliverable file uploads, folder-project linking, and
 * scanner error formatting.
 */

export function buildDocumentUploadFields({
  isStaff,
  title = "",
  description = "",
  category = "",
  visibility = "shared",
  folderId = "",
  projectId = "",
  deliverableId = "",
  changeNote = "",
} = {}) {
  const fields = {};
  const trimmedTitle = String(title || "").trim();
  if (trimmedTitle) fields.title = trimmedTitle;

  const trimmedDescription = String(description || "").trim();
  if (trimmedDescription) fields.description = trimmedDescription;

  if (category) fields.category = category;
  // Clients cannot specify visibility (backend rejects or forces shared).
  if (isStaff && visibility) fields.visibility = visibility;

  if (folderId) fields.folderId = folderId;
  if (projectId) fields.projectId = projectId;
  if (deliverableId) fields.deliverableId = deliverableId;

  const trimmedNote = String(changeNote || "").trim();
  if (trimmedNote) fields.changeNote = trimmedNote;

  return fields;
}

export function formatScannerUploadError(err) {
  if (!err) return "Upload failed.";
  if (err.status === 503 || err.code === "SCANNER_UNAVAILABLE") {
    return `Security scanner unavailable (upload rejected safely): ${err.message}`;
  }
  if (err.status === 422 && /security scan/i.test(String(err.message || ""))) {
    return `File rejected by security scan: ${err.message}`;
  }
  return err.message || "Upload failed.";
}

export function validateSubfolderProject(parentFolder, selectedProjectId) {
  if (!parentFolder) return null;
  const parentProj = parentFolder.projectId || null;
  const childProj = selectedProjectId || null;
  if (parentProj !== childProj) {
    return parentProj
      ? "A subfolder's project must match its parent folder's project."
      : "Cannot link a subfolder to a project when its parent folder is not linked to that project.";
  }
  return null;
}

export function buildFolderPayload({ name, description, parentId, projectId }, { isEdit = false } = {}) {
  const payload = {
    name: String(name || "").trim(),
  };
  if (description !== undefined) {
    const trimmedDesc = String(description || "").trim();
    if (trimmedDesc) payload.description = trimmedDesc;
    else if (isEdit) payload.description = null;
  }
  if (parentId !== undefined) {
    if (parentId) payload.parentId = parentId;
    else if (isEdit) payload.parentId = null;
  }
  if (projectId !== undefined) {
    if (projectId) payload.projectId = projectId;
    else if (isEdit) payload.projectId = null;
  }
  return payload;
}

export function filterDeliverablesForProject(deliverables = [], projectId = "") {
  if (!projectId) return [];
  return (Array.isArray(deliverables) ? deliverables : []).filter((d) => d?.projectId === projectId);
}
