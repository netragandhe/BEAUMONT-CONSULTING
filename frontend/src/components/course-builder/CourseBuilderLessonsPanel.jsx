import { useState } from "react";
import { apiRequest, label } from "../../api";
import { EmptyState, PanelHeading, StatusPill } from "../SharedUI";
import {
  LESSON_CONTENT_TYPES,
  buildLessonCreatePayload,
  buildLessonReorderPayload,
  buildLessonUpdatePayload,
  swapArrayOrder,
} from "./courseBuilderUtils";

export default function CourseBuilderLessonsPanel({
  courseId,
  unit,
  selectedLessonId = null,
  onSelectLesson = null,
  disabled = false,
  token,
  onChanged,
  onNotice,
  onError,
}) {
  const lessons = unit?.lessons || [];
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({
    title: "",
    description: "",
    contentType: "text",
    externalUrl: "",
    durationMinutes: "",
    isPublished: false,
  });
  const [editingLessonId, setEditingLessonId] = useState(null);
  const [editForm, setEditForm] = useState({
    title: "",
    description: "",
    contentType: "text",
    externalUrl: "",
    durationMinutes: "",
    isPublished: false,
  });
  const [busy, setBusy] = useState(false);

  if (!unit) {
    return (
      <section className="panel module-panel">
        <PanelHeading title="Lessons" subtitle="Select a unit on the left to manage its lessons." />
        <EmptyState title="No unit selected" detail="Choose or create a unit first." />
      </section>
    );
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (busy || !addForm.title.trim()) return;
    if (addForm.contentType === "external_link" && !addForm.externalUrl.trim()) {
      onError("An external URL is required when content type is External Link.");
      return;
    }
    setBusy(true);
    onError("");
    onNotice("");
    try {
      const res = await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(unit.id)}/lessons`,
        {
          token,
          method: "POST",
          body: buildLessonCreatePayload(addForm),
        },
      );
      setAddForm({
        title: "",
        description: "",
        contentType: "text",
        externalUrl: "",
        durationMinutes: "",
        isPublished: false,
      });
      setShowAdd(false);
      onNotice(`Lesson "${res?.data?.title || "Lesson"}" added.`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(lesson) {
    setEditingLessonId(lesson.id);
    setEditForm({
      title: lesson.title || "",
      description: lesson.description || "",
      contentType: lesson.contentType || "text",
      externalUrl: lesson.externalUrl || "",
      durationMinutes: lesson.durationMinutes ?? "",
      isPublished: Boolean(lesson.isPublished),
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (busy || !editingLessonId || !editForm.title.trim()) return;
    if (editForm.contentType === "external_link" && !editForm.externalUrl.trim()) {
      onError("An external URL is required when content type is External Link.");
      return;
    }
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(editingLessonId)}`,
        {
          token,
          method: "PATCH",
          body: buildLessonUpdatePayload(editForm),
        },
      );
      setEditingLessonId(null);
      onNotice("Lesson updated.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePublish(lesson) {
    if (busy) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}`,
        {
          token,
          method: "PATCH",
          body: { isPublished: !lesson.isPublished },
        },
      );
      onNotice(lesson.isPublished ? `Unpublished "${lesson.title}".` : `Published "${lesson.title}".`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(lesson) {
    if (busy) return;
    if (!window.confirm(`Delete lesson "${lesson.title}"? The server will block deletion if it is already in use.`)) {
      return;
    }
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lesson.id)}`,
        { token, method: "DELETE" },
      );
      onNotice(`Deleted lesson "${lesson.title}".`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleMove(index, direction) {
    if (busy) return;
    const reordered = swapArrayOrder(lessons, index, direction);
    if (reordered === lessons) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(unit.id)}/lessons/reorder`,
        {
          token,
          method: "PUT",
          body: buildLessonReorderPayload(reordered),
        },
      );
      onNotice("Lesson order updated.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel module-panel" aria-labelledby="builder-lessons-heading">
      <PanelHeading
        title={`Lessons · ${unit.title}`}
        subtitle="Add, edit, reorder, publish, or remove lessons in this unit."
        actions={
          <button
            type="button"
            className="button button-primary button-small"
            disabled={busy}
            onClick={() => setShowAdd((v) => !v)}
          >
            {showAdd ? "Cancel" : "Add lesson"}
          </button>
        }
      />

      {showAdd && (
        <form className="inset-panel stack-sm" style={{ marginBottom: 14 }} onSubmit={handleCreate}>
          <div className="form-grid">
            <div className="field-group">
              <label htmlFor="new-lesson-title">Lesson title *</label>
              <input
                id="new-lesson-title"
                className="organisation-control"
                required
                maxLength={200}
                value={addForm.title}
                onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))}
              />
            </div>
            <div className="field-group">
              <label htmlFor="new-lesson-type">Content type</label>
              <select
                id="new-lesson-type"
                className="organisation-control"
                value={addForm.contentType}
                onChange={(e) => setAddForm((f) => ({ ...f, contentType: e.target.value }))}
              >
                {LESSON_CONTENT_TYPES.map((t) => (
                  <option key={t} value={t}>{label(t)}</option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="new-lesson-duration">Duration (minutes)</label>
              <input
                id="new-lesson-duration"
                type="number"
                min={1}
                max={10000}
                className="organisation-control"
                value={addForm.durationMinutes}
                onChange={(e) => setAddForm((f) => ({ ...f, durationMinutes: e.target.value }))}
              />
            </div>
            {addForm.contentType === "external_link" && (
              <div className="field-group field-full">
                <label htmlFor="new-lesson-url">External URL *</label>
                <input
                  id="new-lesson-url"
                  type="url"
                  required
                  placeholder="https://…"
                  className="organisation-control"
                  value={addForm.externalUrl}
                  onChange={(e) => setAddForm((f) => ({ ...f, externalUrl: e.target.value }))}
                />
              </div>
            )}
            <div className="field-group field-full">
              <label htmlFor="new-lesson-desc">Description</label>
              <textarea
                id="new-lesson-desc"
                rows={2}
                className="organisation-control organisation-textarea"
                maxLength={5000}
                value={addForm.description}
                onChange={(e) => setAddForm((f) => ({ ...f, description: e.target.value }))}
              />
            </div>
          </div>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={addForm.isPublished}
              onChange={(e) => setAddForm((f) => ({ ...f, isPublished: e.target.checked }))}
            />
            Publish lesson immediately
          </label>
          <div className="button-row">
            <button type="submit" className="button button-primary button-small" disabled={busy}>
              {busy ? "Saving…" : "Save lesson"}
            </button>
          </div>
        </form>
      )}

      {lessons.length ? (
        <div className="compact-list">
          {lessons.map((lesson, idx) => {
            const isEditing = lesson.id === editingLessonId;
            const isSelected = lesson.id === selectedLessonId;
            return (
              <div
                key={lesson.id}
                className={`builder-unit-card ${isSelected ? "builder-unit-card-active" : ""}`}
              >
                {isEditing ? (
                  <form className="stack-sm" onSubmit={handleUpdate}>
                    <div className="form-grid">
                      <div className="field-group">
                        <label htmlFor={`edit-lesson-title-${lesson.id}`}>Lesson title *</label>
                        <input
                          id={`edit-lesson-title-${lesson.id}`}
                          className="organisation-control"
                          required
                          maxLength={200}
                          value={editForm.title}
                          onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                        />
                      </div>
                      <div className="field-group">
                        <label htmlFor={`edit-lesson-type-${lesson.id}`}>Content type</label>
                        <select
                          id={`edit-lesson-type-${lesson.id}`}
                          className="organisation-control"
                          value={editForm.contentType}
                          onChange={(e) => setEditForm((f) => ({ ...f, contentType: e.target.value }))}
                        >
                          {LESSON_CONTENT_TYPES.map((t) => (
                            <option key={t} value={t}>{label(t)}</option>
                          ))}
                        </select>
                      </div>
                      <div className="field-group">
                        <label htmlFor={`edit-lesson-duration-${lesson.id}`}>Duration (minutes)</label>
                        <input
                          id={`edit-lesson-duration-${lesson.id}`}
                          type="number"
                          min={1}
                          max={10000}
                          className="organisation-control"
                          value={editForm.durationMinutes}
                          onChange={(e) => setEditForm((f) => ({ ...f, durationMinutes: e.target.value }))}
                        />
                      </div>
                      {editForm.contentType === "external_link" && (
                        <div className="field-group field-full">
                          <label htmlFor={`edit-lesson-url-${lesson.id}`}>External URL *</label>
                          <input
                            id={`edit-lesson-url-${lesson.id}`}
                            type="url"
                            required
                            className="organisation-control"
                            value={editForm.externalUrl}
                            onChange={(e) => setEditForm((f) => ({ ...f, externalUrl: e.target.value }))}
                          />
                        </div>
                      )}
                      <div className="field-group field-full">
                        <label htmlFor={`edit-lesson-desc-${lesson.id}`}>Description</label>
                        <textarea
                          id={`edit-lesson-desc-${lesson.id}`}
                          rows={2}
                          className="organisation-control organisation-textarea"
                          maxLength={5000}
                          value={editForm.description}
                          onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                        />
                      </div>
                    </div>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={editForm.isPublished}
                        onChange={(e) => setEditForm((f) => ({ ...f, isPublished: e.target.checked }))}
                      />
                      Published
                    </label>
                    <div className="button-row">
                      <button type="submit" className="button button-primary button-small" disabled={busy}>
                        Save
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => setEditingLessonId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="builder-item-header">
                      {onSelectLesson ? (
                        <button
                          type="button"
                          className="table-link builder-select-btn"
                          disabled={disabled}
                          onClick={() => !disabled && onSelectLesson(lesson.id)}
                        >
                          {idx + 1}. {lesson.title}
                        </button>
                      ) : (
                        <strong>{idx + 1}. {lesson.title}</strong>
                      )}
                      <div className="button-row">
                        <StatusPill status="info">{label(lesson.contentType || "text")}</StatusPill>
                        <StatusPill status={lesson.isPublished ? "active" : "draft"}>
                          {lesson.isPublished ? "Published" : "Draft"}
                        </StatusPill>
                      </div>
                    </div>
                    {lesson.description && <p className="muted builder-item-desc">{lesson.description}</p>}
                    {lesson.durationMinutes ? (
                      <div className="builder-item-meta">
                        <span>{lesson.durationMinutes} mins</span>
                      </div>
                    ) : null}
                    <div className="button-row" style={{ marginTop: 8 }}>
                      {onSelectLesson && (
                        <button
                          type="button"
                          className={`button button-small ${isSelected ? "button-primary" : "button-secondary"}`}
                          disabled={busy || disabled}
                          onClick={() => !disabled && onSelectLesson(lesson.id)}
                        >
                          Content &amp; materials
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === 0}
                        aria-label={`Move ${lesson.title} up`}
                        onClick={() => handleMove(idx, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === lessons.length - 1}
                        aria-label={`Move ${lesson.title} down`}
                        onClick={() => handleMove(idx, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => handleTogglePublish(lesson)}
                      >
                        {lesson.isPublished ? "Unpublish" : "Publish"}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => startEdit(lesson)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="button button-danger button-small"
                        disabled={busy}
                        onClick={() => handleDelete(lesson)}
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
          title="No lessons in this unit"
          detail="Add a lesson above to populate this unit."
        />
      )}
    </section>
  );
}
