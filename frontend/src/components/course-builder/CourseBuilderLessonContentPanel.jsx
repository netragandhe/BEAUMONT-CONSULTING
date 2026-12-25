import { useEffect, useState } from "react";
import { apiRequest, apiUpload, label } from "../../api";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  DOCUMENT_VISIBILITIES,
  formatBytes,
  validateUploadFile,
} from "../../constants";
import { formatScannerUploadError } from "../../documentLinkUtils";
import { EmptyState, ErrorPanel, PageLoading, PanelHeading, ProgressBar, StatusPill } from "../SharedUI";
import {
  LESSON_CONTENT_TYPES,
  MATERIAL_LINK_TYPES,
  MATERIAL_UPLOAD_TYPES,
  buildLessonContentPayload,
  buildMaterialLinkPayload,
  buildMaterialUpdatePayload,
  buildMaterialUploadFields,
  inferMaterialTypeFromFile,
  validateLessonContent,
  validateMaterialLink,
} from "./courseBuilderUtils";

export default function CourseBuilderLessonContentPanel({
  courseId,
  lesson,
  orgsState = { status: "idle", rows: [], error: "" },
  onRetryOrgs = null,
  onUploadingChange = null,
  canUploadMaterials = false,
  token,
  onChanged,
  onNotice,
  onError,
}) {
  const orgs = Array.isArray(orgsState?.rows) ? orgsState.rows : [];
  const [contentForm, setContentForm] = useState({
    contentType: "text",
    textContent: "",
    externalUrl: "",
    durationMinutes: "",
  });
  const [savingContent, setSavingContent] = useState(false);

  // Add material link state
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [linkForm, setLinkForm] = useState({
    materialType: "external_link",
    title: "",
    description: "",
    externalUrl: "",
  });
  const [savingLink, setSavingLink] = useState(false);

  // Upload material file state
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [uploadForm, setUploadForm] = useState({
    organisationId: orgs[0]?.id || "",
    title: "",
    description: "",
    materialType: "pdf",
    visibility: "shared",
  });
  const [uploadFile, setUploadFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Edit material state
  const [editingMaterialId, setEditingMaterialId] = useState(null);
  const [editMatForm, setEditMatForm] = useState({
    title: "",
    description: "",
    materialType: "external_link",
    externalUrl: "",
  });
  const [busyMatId, setBusyMatId] = useState("");

  useEffect(() => {
    if (!lesson?.id) return;
    setContentForm({
      contentType: lesson.contentType || "text",
      textContent: lesson.textContent || "",
      externalUrl: lesson.externalUrl || "",
      durationMinutes: lesson.durationMinutes ?? "",
    });
    setShowLinkForm(false);
    setLinkForm({ materialType: "external_link", title: "", description: "", externalUrl: "" });
    setShowUploadForm(false);
    setUploadForm((cur) => ({
      organisationId: cur.organisationId || orgs[0]?.id || "",
      title: "",
      description: "",
      materialType: "pdf",
      visibility: "shared",
    }));
    setUploadFile(null);
    setUploadProgress(0);
    setEditingMaterialId(null);
    // Reset only when switching to a different lesson id so reloads don't wipe unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson?.id]);

  useEffect(() => {
    if (onUploadingChange) onUploadingChange(uploading);
  }, [onUploadingChange, uploading]);

  useEffect(() => {
    setUploadForm((cur) => ({
      ...cur,
      organisationId: cur.organisationId || orgs[0]?.id || "",
    }));
  }, [orgs]);

  if (!lesson) {
    return (
      <section className="panel module-panel" style={{ marginTop: 18 }}>
        <PanelHeading
          title="Lesson content & materials"
          subtitle="Select a lesson above to edit its content, links, or uploaded files."
        />
        <EmptyState title="No lesson selected" detail="Choose a lesson from the unit above." />
      </section>
    );
  }

  const materials = Array.isArray(lesson.materials) ? lesson.materials : [];

  async function handleSaveContent(e) {
    e.preventDefault();
    if (savingContent) return;
    onError("");
    onNotice("");

    const validationErr = validateLessonContent(contentForm);
    if (validationErr) {
      onError(validationErr);
      return;
    }

    setSavingContent(true);
    try {
      const savedPayload = buildLessonContentPayload(contentForm);
      const res = await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}`,
        {
          token,
          method: "PATCH",
          body: savedPayload,
        },
      );
      const saved = res?.data;
      setContentForm({
        contentType: saved?.contentType ?? savedPayload.contentType,
        textContent: saved?.textContent ?? savedPayload.textContent ?? "",
        externalUrl: saved?.externalUrl ?? savedPayload.externalUrl ?? "",
        durationMinutes: saved?.durationMinutes ?? savedPayload.durationMinutes ?? "",
      });
      onNotice(`Saved content for "${lesson.title}".`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setSavingContent(false);
    }
  }

  async function handleAddLink(e) {
    e.preventDefault();
    if (savingLink || !linkForm.title.trim()) return;
    onError("");
    onNotice("");

    const linkErr = validateMaterialLink(linkForm, { isDocumentBacked: false });
    if (linkErr) {
      onError(linkErr);
      return;
    }

    setSavingLink(true);
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}/materials`,
        {
          token,
          method: "POST",
          body: buildMaterialLinkPayload(linkForm),
        },
      );
      setLinkForm({ materialType: "external_link", title: "", description: "", externalUrl: "" });
      setShowLinkForm(false);
      onNotice("Material link added.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setSavingLink(false);
    }
  }

  function handlePickUploadFile(chosen) {
    onError("");
    if (!chosen) {
      setUploadFile(null);
      return;
    }
    const lowerName = String(chosen.name || "").toLowerCase();
    if (lowerName.endsWith(".mp4") || lowerName.endsWith(".webm")) {
      setUploadFile(null);
      onError("Video file uploads (.mp4, .webm) are not supported. Use Video by URL instead.");
      return;
    }
    const validationErr = validateUploadFile(chosen);
    if (validationErr) {
      setUploadFile(null);
      onError(validationErr);
      return;
    }
    setUploadFile(chosen);
    const inferredType = inferMaterialTypeFromFile(chosen);
    setUploadForm((f) => ({
      ...f,
      materialType: inferredType,
      title: f.title || chosen.name.replace(/\.[^.]+$/, ""),
    }));
  }

  async function handleUploadMaterial(e) {
    e.preventDefault();
    if (uploading || !canUploadMaterials || orgsState.status !== "ready") return;
    onError("");
    onNotice("");

    if (!uploadForm.organisationId) {
      onError("Please select an organisation for this uploaded material.");
      return;
    }
    const validationErr = validateUploadFile(uploadFile);
    if (validationErr) {
      onError(validationErr);
      return;
    }

    const fields = buildMaterialUploadFields(uploadForm);
    const formData = new FormData();
    formData.append("file", uploadFile);
    for (const [k, v] of Object.entries(fields)) {
      formData.append(k, v);
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      await apiUpload(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}/materials/upload`,
        { token, formData, onProgress: setUploadProgress },
      );
      setUploadFile(null);
      setUploadForm((f) => ({ ...f, title: "", description: "" }));
      setShowUploadForm(false);
      onNotice("Material file uploaded.");
      onChanged();
    } catch (err) {
      onError(formatScannerUploadError(err));
    } finally {
      setUploading(false);
    }
  }

  function startEditMaterial(mat) {
    setEditingMaterialId(mat.id);
    setEditMatForm({
      title: mat.title || "",
      description: mat.description || "",
      materialType: mat.materialType || "external_link",
      externalUrl: mat.externalUrl || "",
    });
  }

  async function handleUpdateMaterial(e, mat) {
    e.preventDefault();
    if (busyMatId || !editMatForm.title.trim()) return;
    const isDocBacked = Boolean(mat.documentId);
    const linkErr = validateMaterialLink(editMatForm, { isDocumentBacked: isDocBacked });
    if (linkErr) {
      onError(linkErr);
      return;
    }

    setBusyMatId(mat.id);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}/materials/${encodeURIComponent(mat.id)}`,
        {
          token,
          method: "PATCH",
          body: buildMaterialUpdatePayload(editMatForm, { isDocumentBacked: isDocBacked }),
        },
      );
      setEditingMaterialId(null);
      onNotice("Material updated.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyMatId("");
    }
  }

  async function handleDeleteMaterial(mat) {
    if (busyMatId) return;
    if (!window.confirm(`Delete material "${mat.title}"?`)) return;
    setBusyMatId(mat.id);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}/materials/${encodeURIComponent(mat.id)}`,
        { token, method: "DELETE" },
      );
      onNotice(`Deleted material "${mat.title}".`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyMatId("");
    }
  }

  return (
    <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="builder-lesson-content-heading">
      <PanelHeading
        title={`Lesson content & materials · ${lesson.title}`}
        subtitle="Stage 2: Configure lesson content by type and manage attached links or uploaded files."
      />

      <form className="inset-panel stack-sm" onSubmit={handleSaveContent} style={{ marginBottom: 18 }}>
        <div className="form-grid">
          <div className="field-group">
            <label htmlFor="content-lesson-type">Content type</label>
            <select
              id="content-lesson-type"
              className="organisation-control"
              value={contentForm.contentType}
              onChange={(e) => setContentForm((f) => ({ ...f, contentType: e.target.value }))}
            >
              {LESSON_CONTENT_TYPES.map((t) => (
                <option key={t} value={t}>{label(t)}</option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="content-lesson-duration">Duration (minutes)</label>
            <input
              id="content-lesson-duration"
              type="number"
              min={1}
              max={10000}
              className="organisation-control"
              value={contentForm.durationMinutes}
              onChange={(e) => setContentForm((f) => ({ ...f, durationMinutes: e.target.value }))}
            />
          </div>

          {contentForm.contentType === "text" && (
            <div className="field-group field-full">
              <label htmlFor="content-lesson-text">Lesson text content</label>
              <textarea
                id="content-lesson-text"
                rows={6}
                className="organisation-control organisation-textarea"
                placeholder="Write the lesson reading material…"
                value={contentForm.textContent}
                onChange={(e) => setContentForm((f) => ({ ...f, textContent: e.target.value }))}
              />
            </div>
          )}

          {(contentForm.contentType === "video" || contentForm.contentType === "external_link") && (
            <div className="field-group field-full">
              <label htmlFor="content-lesson-url">
                {contentForm.contentType === "video" ? "Video URL (http:// or https://)" : "External URL *"}
              </label>
              <input
                id="content-lesson-url"
                type="url"
                required={contentForm.contentType === "external_link"}
                placeholder={contentForm.contentType === "video" ? "https://www.youtube.com/watch?v=…" : "https://…"}
                className="organisation-control"
                value={contentForm.externalUrl}
                onChange={(e) => setContentForm((f) => ({ ...f, externalUrl: e.target.value }))}
              />
              {contentForm.contentType === "video" && (
                <span className="muted" style={{ fontSize: "0.85rem" }}>
                  Video file uploads (mp4, webm) are not supported yet. Add video by http:// or https:// URL only.
                </span>
              )}
            </div>
          )}

          {(contentForm.contentType === "pdf" || contentForm.contentType === "document") && (
            <div className="field-group field-full">
              <p className="muted" style={{ margin: 0 }}>
                Attach PDF or document files in the <strong>Lesson materials</strong> section below.
              </p>
            </div>
          )}

          {contentForm.contentType === "quiz" && (
            <div className="field-group field-full">
              <p className="muted" style={{ margin: 0 }}>
                Quiz linking and question editing will be available in Stage 3.
              </p>
            </div>
          )}
        </div>

        <div className="button-row">
          <button type="submit" className="button button-primary button-small" disabled={savingContent}>
            {savingContent ? "Saving…" : "Save lesson content"}
          </button>
        </div>
      </form>

      <PanelHeading
        title="Lesson materials"
        subtitle="Supporting links and organisation-scoped document files for this lesson."
        actions={
          <div className="button-row">
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => {
                setShowLinkForm((v) => !v);
                setShowUploadForm(false);
              }}
            >
              {showLinkForm ? "Cancel link" : "Add material link"}
            </button>
            {canUploadMaterials && (
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() => {
                  setShowUploadForm((v) => !v);
                  setShowLinkForm(false);
                }}
              >
                {showUploadForm ? "Cancel upload" : "Upload file"}
              </button>
            )}
          </div>
        }
      />

      {showLinkForm && (
        <form className="inset-panel form-grid" style={{ marginBottom: 14 }} onSubmit={handleAddLink}>
          <div className="field-group">
            <label htmlFor="mat-link-type">Material type</label>
            <select
              id="mat-link-type"
              className="organisation-control"
              value={linkForm.materialType}
              onChange={(e) => setLinkForm((f) => ({ ...f, materialType: e.target.value }))}
            >
              {MATERIAL_LINK_TYPES.map((t) => (
                <option key={t} value={t}>{label(t)}</option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="mat-link-title">Title *</label>
            <input
              id="mat-link-title"
              className="organisation-control"
              required
              maxLength={200}
              value={linkForm.title}
              onChange={(e) => setLinkForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label htmlFor="mat-link-url">
              External URL {linkForm.materialType === "text" ? "(optional)" : "*"}
            </label>
            <input
              id="mat-link-url"
              type="url"
              required={linkForm.materialType !== "text"}
              placeholder="https://…"
              className="organisation-control"
              value={linkForm.externalUrl}
              onChange={(e) => setLinkForm((f) => ({ ...f, externalUrl: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label htmlFor="mat-link-desc">Description</label>
            <input
              id="mat-link-desc"
              className="organisation-control"
              maxLength={2000}
              value={linkForm.description}
              onChange={(e) => setLinkForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="button-row field-full">
            <button type="submit" className="button button-primary button-small" disabled={savingLink}>
              {savingLink ? "Adding…" : "Add link"}
            </button>
          </div>
        </form>
      )}

      {showUploadForm && canUploadMaterials && (
        <form className="inset-panel form-grid" style={{ marginBottom: 14 }} onSubmit={handleUploadMaterial}>
          <div className="field-group field-full">
            <p className="muted" style={{ margin: 0 }}>
              Allowed types: {ALLOWED_UPLOAD_EXTENSIONS.join(", ")} (max 20 MB). Video uploads (mp4, webm) are not supported — use Add material link with Video type instead.
            </p>
          </div>
          {orgsState.status === "loading" && (
            <div className="field-full">
              <PageLoading compact message="Loading organisations…" />
            </div>
          )}
          {orgsState.status === "error" && (
            <div className="field-full">
              <ErrorPanel message={orgsState.error} onRetry={onRetryOrgs} />
            </div>
          )}
          <div className="field-group">
            <label htmlFor="mat-upload-org">Organisation *</label>
            <select
              id="mat-upload-org"
              className="organisation-control"
              required
              disabled={orgsState.status !== "ready" || uploading}
              value={uploadForm.organisationId}
              onChange={(e) => setUploadForm((f) => ({ ...f, organisationId: e.target.value }))}
            >
              <option value="">
                {orgsState.status === "loading" ? "Loading organisations…" : "Select organisation…"}
              </option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              An uploaded file belongs to this single organisation. Shared files are visible to learners in this organisation and staff; internal files are visible to staff only. Other organisations cannot see them.
            </span>
          </div>
          <div className="field-group">
            <label htmlFor="mat-upload-type">Material type</label>
            <select
              id="mat-upload-type"
              className="organisation-control"
              value={uploadForm.materialType}
              onChange={(e) => setUploadForm((f) => ({ ...f, materialType: e.target.value }))}
            >
              {MATERIAL_UPLOAD_TYPES.map((t) => (
                <option key={t} value={t}>{label(t)}</option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="mat-upload-vis">Visibility</label>
            <select
              id="mat-upload-vis"
              className="organisation-control"
              value={uploadForm.visibility}
              onChange={(e) => setUploadForm((f) => ({ ...f, visibility: e.target.value }))}
            >
              {DOCUMENT_VISIBILITIES.map((v) => (
                <option key={v} value={v}>{label(v)}</option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="mat-upload-title">Title</label>
            <input
              id="mat-upload-title"
              className="organisation-control"
              maxLength={200}
              value={uploadForm.title}
              onChange={(e) => setUploadForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label htmlFor="mat-upload-desc">Description</label>
            <input
              id="mat-upload-desc"
              className="organisation-control"
              maxLength={2000}
              value={uploadForm.description}
              onChange={(e) => setUploadForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label htmlFor="mat-upload-file">File *</label>
            <input
              id="mat-upload-file"
              type="file"
              required
              onChange={(e) => handlePickUploadFile(e.target.files?.[0] || null)}
            />
          </div>
          {uploading && (
            <div className="field-full">
              <ProgressBar value={uploadProgress} />
              <span className="muted">Uploading &amp; verifying security scan… {uploadProgress}%</span>
            </div>
          )}
          <div className="button-row field-full">
            <button
              type="submit"
              className="button button-primary button-small"
              disabled={uploading || !uploadFile || orgsState.status !== "ready" || !uploadForm.organisationId}
            >
              {uploading ? `Uploading ${uploadProgress}%` : "Upload material"}
            </button>
          </div>
        </form>
      )}

      {materials.length ? (
        <div className="compact-list">
          {materials.map((mat) => {
            const isEditing = editingMaterialId === mat.id;
            const isDocBacked = Boolean(mat.documentId);
            return (
              <div key={mat.id} className="builder-unit-card">
                {isEditing ? (
                  <form className="form-grid" onSubmit={(e) => handleUpdateMaterial(e, mat)}>
                    <div className="field-group">
                      <label htmlFor={`edit-mat-title-${mat.id}`}>Title *</label>
                      <input
                        id={`edit-mat-title-${mat.id}`}
                        className="organisation-control"
                        required
                        maxLength={200}
                        value={editMatForm.title}
                        onChange={(e) => setEditMatForm((f) => ({ ...f, title: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-mat-type-${mat.id}`}>Material type</label>
                      <select
                        id={`edit-mat-type-${mat.id}`}
                        className="organisation-control"
                        value={editMatForm.materialType}
                        onChange={(e) => setEditMatForm((f) => ({ ...f, materialType: e.target.value }))}
                      >
                        {(isDocBacked ? MATERIAL_UPLOAD_TYPES : MATERIAL_LINK_TYPES).map((t) => (
                          <option key={t} value={t}>{label(t)}</option>
                        ))}
                      </select>
                    </div>
                    {!isDocBacked && (
                      <div className="field-group field-full">
                        <label htmlFor={`edit-mat-url-${mat.id}`}>External URL</label>
                        <input
                          id={`edit-mat-url-${mat.id}`}
                          type="url"
                          className="organisation-control"
                          value={editMatForm.externalUrl}
                          onChange={(e) => setEditMatForm((f) => ({ ...f, externalUrl: e.target.value }))}
                        />
                      </div>
                    )}
                    <div className="field-group field-full">
                      <label htmlFor={`edit-mat-desc-${mat.id}`}>Description</label>
                      <input
                        id={`edit-mat-desc-${mat.id}`}
                        className="organisation-control"
                        maxLength={2000}
                        value={editMatForm.description}
                        onChange={(e) => setEditMatForm((f) => ({ ...f, description: e.target.value }))}
                      />
                    </div>
                    <div className="button-row field-full">
                      <button type="submit" className="button button-primary button-small" disabled={busyMatId === mat.id}>
                        Save
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busyMatId === mat.id}
                        onClick={() => setEditingMaterialId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="builder-item-header">
                      <strong>{mat.title}</strong>
                      <div className="button-row">
                        <StatusPill status="info">{label(mat.materialType || "document")}</StatusPill>
                        {isDocBacked && mat.documentVisibility && (
                          <StatusPill status={mat.documentVisibility}>{label(mat.documentVisibility)}</StatusPill>
                        )}
                      </div>
                    </div>
                    {mat.description && <p className="muted builder-item-desc">{mat.description}</p>}
                    <div className="builder-item-meta">
                      {mat.externalUrl ? (
                        <span>Link: {mat.externalUrl}</span>
                      ) : mat.originalFilename ? (
                        <span>
                          File: {mat.originalFilename}
                          {mat.sizeBytes ? ` (${formatBytes(mat.sizeBytes)})` : ""}
                        </span>
                      ) : null}
                    </div>
                    <div className="button-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busyMatId === mat.id}
                        onClick={() => startEditMaterial(mat)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="button button-danger button-small"
                        disabled={busyMatId === mat.id}
                        onClick={() => handleDeleteMaterial(mat)}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No materials attached"
          detail="Add a material link or upload a document above."
        />
      )}
    </section>
  );
}
