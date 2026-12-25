import { useState } from "react";
import { apiRequest } from "../../api";
import { EmptyState, PanelHeading, StatusPill } from "../SharedUI";
import {
  buildModulePayload,
  buildModuleReorderPayload,
  swapArrayOrder,
} from "./courseBuilderUtils";

export default function CourseBuilderUnitsPanel({
  courseId,
  units = [],
  selectedUnitId,
  onSelectUnit,
  disabled = false,
  token,
  onChanged,
  onNotice,
  onError,
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({ title: "", description: "", isPublished: false });
  const [editingUnitId, setEditingUnitId] = useState(null);
  const [editForm, setEditForm] = useState({ title: "", description: "", isPublished: false });
  const [busy, setBusy] = useState(false);

  async function handleCreate(e) {
    e.preventDefault();
    if (busy || !addForm.title.trim()) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      const res = await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/modules`, {
        token,
        method: "POST",
        body: buildModulePayload(addForm),
      });
      setAddForm({ title: "", description: "", isPublished: false });
      setShowAdd(false);
      onNotice(`Unit "${res?.data?.title || "Unit"}" added.`);
      onChanged(res?.data?.id || null);
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(unit) {
    setEditingUnitId(unit.id);
    setEditForm({
      title: unit.title || "",
      description: unit.description || "",
      isPublished: Boolean(unit.isPublished),
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (busy || !editingUnitId || !editForm.title.trim()) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(editingUnitId)}`,
        {
          token,
          method: "PATCH",
          body: buildModulePayload({
            title: editForm.title,
            description: editForm.description.trim() ? editForm.description : null,
            isPublished: editForm.isPublished,
          }),
        },
      );
      setEditingUnitId(null);
      onNotice("Unit updated.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePublish(unit) {
    if (busy) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(unit.id)}`,
        {
          token,
          method: "PATCH",
          body: { isPublished: !unit.isPublished },
        },
      );
      onNotice(unit.isPublished ? `Unpublished "${unit.title}".` : `Published "${unit.title}".`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(unit) {
    if (busy) return;
    if (!window.confirm(`Delete unit "${unit.title}"? The server will block deletion if it is already in use.`)) {
      return;
    }
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(unit.id)}`,
        { token, method: "DELETE" },
      );
      onNotice(`Deleted unit "${unit.title}".`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleMove(index, direction) {
    if (busy) return;
    const reordered = swapArrayOrder(units, index, direction);
    if (reordered === units) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/modules/reorder`, {
        token,
        method: "PUT",
        body: buildModuleReorderPayload(reordered),
      });
      onNotice("Unit order updated.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel module-panel" aria-labelledby="builder-units-heading">
      <PanelHeading
        title="Units"
        subtitle="Organise the course into ordered units. Select a unit to manage its lessons."
        actions={
          <button
            type="button"
            className="button button-primary button-small"
            disabled={busy}
            onClick={() => setShowAdd((v) => !v)}
          >
            {showAdd ? "Cancel" : "Add unit"}
          </button>
        }
      />

      {showAdd && (
        <form className="inset-panel stack-sm" style={{ marginBottom: 14 }} onSubmit={handleCreate}>
          <div className="organisation-form-field">
            <label htmlFor="new-unit-title">Unit title *</label>
            <input
              id="new-unit-title"
              className="organisation-control"
              required
              maxLength={200}
              value={addForm.title}
              onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="organisation-form-field">
            <label htmlFor="new-unit-desc">Description</label>
            <textarea
              id="new-unit-desc"
              rows={2}
              className="organisation-control organisation-textarea"
              maxLength={5000}
              value={addForm.description}
              onChange={(e) => setAddForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={addForm.isPublished}
              onChange={(e) => setAddForm((f) => ({ ...f, isPublished: e.target.checked }))}
            />
            Publish unit immediately
          </label>
          <div className="button-row">
            <button type="submit" className="button button-primary button-small" disabled={busy}>
              {busy ? "Saving…" : "Save unit"}
            </button>
          </div>
        </form>
      )}

      {units.length ? (
        <div className="compact-list">
          {units.map((unit, idx) => {
            const isSelected = unit.id === selectedUnitId;
            const isEditing = unit.id === editingUnitId;
            return (
              <div
                key={unit.id}
                className={`builder-unit-card ${isSelected ? "builder-unit-card-active" : ""}`}
              >
                {isEditing ? (
                  <form className="stack-sm" onSubmit={handleUpdate}>
                    <div className="organisation-form-field">
                      <label htmlFor={`edit-unit-title-${unit.id}`}>Unit title *</label>
                      <input
                        id={`edit-unit-title-${unit.id}`}
                        className="organisation-control"
                        required
                        maxLength={200}
                        value={editForm.title}
                        onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                      />
                    </div>
                    <div className="organisation-form-field">
                      <label htmlFor={`edit-unit-desc-${unit.id}`}>Description</label>
                      <textarea
                        id={`edit-unit-desc-${unit.id}`}
                        rows={2}
                        className="organisation-control organisation-textarea"
                        maxLength={5000}
                        value={editForm.description}
                        onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                      />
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
                        onClick={() => setEditingUnitId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="builder-item-header">
                      <button
                        type="button"
                        className="table-link builder-select-btn"
                        disabled={disabled}
                        onClick={() => !disabled && onSelectUnit(unit.id)}
                      >
                        {idx + 1}. {unit.title}
                      </button>
                      <StatusPill status={unit.isPublished ? "active" : "draft"}>
                        {unit.isPublished ? "Published" : "Draft"}
                      </StatusPill>
                    </div>
                    {unit.description && <p className="muted builder-item-desc">{unit.description}</p>}
                    <div className="builder-item-meta">
                      <span>{(unit.lessons || []).length} lessons</span>
                    </div>
                    <div className="button-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === 0}
                        aria-label={`Move ${unit.title} up`}
                        onClick={() => handleMove(idx, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === units.length - 1}
                        aria-label={`Move ${unit.title} down`}
                        onClick={() => handleMove(idx, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => handleTogglePublish(unit)}
                      >
                        {unit.isPublished ? "Unpublish" : "Publish"}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => startEdit(unit)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="button button-danger button-small"
                        disabled={busy}
                        onClick={() => handleDelete(unit)}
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
          title="No units yet"
          detail="Add your first unit to begin structuring this course."
        />
      )}
    </section>
  );
}
