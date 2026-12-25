import { useEffect, useState } from "react";
import { apiRequest } from "../../api";
import { EmptyState, ErrorPanel, PageLoading, PanelHeading, StatusPill } from "../SharedUI";
import { swapArrayOrder } from "./courseBuilderUtils";
import {
  buildOutcomeCreatePayload,
  buildOutcomeSortUpdates,
  buildOutcomeUpdatePayload,
  formatOutcomeApiError,
} from "../../learningOutcomesUtils";

export default function CourseBuilderOutcomesPanel({
  courseId,
  units = [],
  token,
  onChanged = null,
  onNotice,
  onError,
}) {
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [reload, setReload] = useState(0);

  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({
    title: "",
    code: "",
    moduleId: "",
    description: "",
    isActive: true,
  });

  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({
    title: "",
    code: "",
    moduleId: "",
    description: "",
    isActive: true,
  });

  const [busy, setBusy] = useState(false);
  const [deleteConflict, setDeleteConflict] = useState(null); // { outcome, message }

  useEffect(() => {
    if (!courseId) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: s.rows.length ? "ready" : "loading", error: "" }));
    apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/outcomes?includeInactive=true`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", rows: [], error: err.message });
        }
      });
    return () => controller.abort();
  }, [courseId, reload, token]);

  async function handleCreate(e) {
    e.preventDefault();
    if (busy || !addForm.title.trim()) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      const res = await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/outcomes`, {
        token,
        method: "POST",
        body: buildOutcomeCreatePayload({
          ...addForm,
          sortOrder: state.rows.length,
        }),
      });
      setAddForm({ title: "", code: "", moduleId: "", description: "", isActive: true });
      setShowAdd(false);
      onNotice(`Learning outcome "${res?.data?.title || "Outcome"}" added.`);
      setReload((r) => r + 1);
      if (onChanged) onChanged();
    } catch (err) {
      onError(formatOutcomeApiError(err));
    } finally {
      setBusy(false);
    }
  }

  function startEdit(outcome) {
    setEditingId(outcome.id);
    setDeleteConflict(null);
    setEditForm({
      title: outcome.title || "",
      code: outcome.code || "",
      moduleId: outcome.moduleId || "",
      description: outcome.description || "",
      isActive: Boolean(outcome.isActive),
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (busy || !editingId || !editForm.title.trim()) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/outcomes/${encodeURIComponent(editingId)}`,
        {
          token,
          method: "PATCH",
          body: buildOutcomeUpdatePayload(editForm),
        },
      );
      setEditingId(null);
      onNotice("Learning outcome updated.");
      setReload((r) => r + 1);
      if (onChanged) onChanged();
    } catch (err) {
      onError(formatOutcomeApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSetActive(outcome, nextActive) {
    if (busy) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/outcomes/${encodeURIComponent(outcome.id)}`,
        {
          token,
          method: "PATCH",
          body: { isActive: nextActive },
        },
      );
      onNotice(nextActive ? `Reactivated "${outcome.title}".` : `Deactivated "${outcome.title}".`);
      setReload((r) => r + 1);
      if (onChanged) onChanged();
    } catch (err) {
      onError(formatOutcomeApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(outcome) {
    if (busy) return;
    if (!window.confirm(`Delete learning outcome "${outcome.title}"?`)) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/courses/${encodeURIComponent(courseId)}/outcomes/${encodeURIComponent(outcome.id)}`,
        { token, method: "DELETE" },
      );
      onNotice(`Deleted learning outcome "${outcome.title}".`);
      setReload((r) => r + 1);
      if (onChanged) onChanged();
    } catch (err) {
      if (err.status === 409) {
        setDeleteConflict({ outcome, message: err.message });
      } else {
        onError(formatOutcomeApiError(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleMove(index, direction) {
    if (busy) return;
    const reordered = swapArrayOrder(state.rows, index, direction);
    if (reordered === state.rows) return;
    const updates = buildOutcomeSortUpdates(reordered);
    if (!updates.length) return;

    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      for (const patch of updates) {
        await apiRequest(
          `/admin/courses/${encodeURIComponent(courseId)}/outcomes/${encodeURIComponent(patch.id)}`,
          {
            token,
            method: "PATCH",
            body: { sortOrder: patch.sortOrder },
          },
        );
      }
      onNotice("Learning outcome order updated.");
      setReload((r) => r + 1);
    } catch (err) {
      onError(formatOutcomeApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="builder-outcomes-heading">
      <PanelHeading
        title="Learning outcomes"
        subtitle="Define structured learning outcomes for the whole course or individual units."
        actions={
          <button
            type="button"
            className="button button-primary button-small"
            disabled={busy}
            onClick={() => {
              setDeleteConflict(null);
              setShowAdd((v) => !v);
            }}
          >
            {showAdd ? "Cancel" : "Add outcome"}
          </button>
        }
      />

      {deleteConflict && (
        <div className="alert alert-warning module-notice" role="alert" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <span>
            {deleteConflict.message} You can deactivate it instead so existing learner progress is preserved.
          </span>
          {deleteConflict.outcome.isActive && (
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={busy}
              onClick={() => handleSetActive(deleteConflict.outcome, false)}
            >
              Deactivate
            </button>
          )}
        </div>
      )}

      {showAdd && (
        <form className="inset-panel form-grid" style={{ marginBottom: 14 }} onSubmit={handleCreate}>
          <div className="field-group">
            <label htmlFor="new-outcome-title">Title *</label>
            <input
              id="new-outcome-title"
              className="organisation-control"
              required
              maxLength={255}
              value={addForm.title}
              onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-outcome-code">Code (optional, unique in course)</label>
            <input
              id="new-outcome-code"
              className="organisation-control"
              maxLength={40}
              placeholder="e.g. LO-1"
              value={addForm.code}
              onChange={(e) => setAddForm((f) => ({ ...f, code: e.target.value }))}
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-outcome-unit">Scope (Unit or whole course)</label>
            <select
              id="new-outcome-unit"
              className="organisation-control"
              value={addForm.moduleId}
              onChange={(e) => setAddForm((f) => ({ ...f, moduleId: e.target.value }))}
            >
              <option value="">Whole course</option>
              {units.map((u) => (
                <option key={u.id} value={u.id}>{u.title}</option>
              ))}
            </select>
          </div>
          <div className="field-group field-full">
            <label htmlFor="new-outcome-desc">Description</label>
            <textarea
              id="new-outcome-desc"
              rows={2}
              maxLength={5000}
              className="organisation-control organisation-textarea"
              value={addForm.description}
              onChange={(e) => setAddForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={addForm.isActive}
                onChange={(e) => setAddForm((f) => ({ ...f, isActive: e.target.checked }))}
              />
              Active
            </label>
          </div>
          <div className="button-row field-full">
            <button type="submit" className="button button-primary button-small" disabled={busy}>
              {busy ? "Saving…" : "Save outcome"}
            </button>
          </div>
        </form>
      )}

      {state.status === "loading" && <PageLoading compact message="Loading learning outcomes…" />}
      {state.status === "error" && (
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
      )}
      {state.status === "ready" && (state.rows.length ? (
        <div className="compact-list">
          {state.rows.map((outcome, idx) => {
            const isEditing = outcome.id === editingId;
            return (
              <div key={outcome.id} className="builder-unit-card">
                {isEditing ? (
                  <form className="form-grid" onSubmit={handleUpdate}>
                    <div className="field-group">
                      <label htmlFor={`edit-outcome-title-${outcome.id}`}>Title *</label>
                      <input
                        id={`edit-outcome-title-${outcome.id}`}
                        className="organisation-control"
                        required
                        maxLength={255}
                        value={editForm.title}
                        onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-outcome-code-${outcome.id}`}>Code</label>
                      <input
                        id={`edit-outcome-code-${outcome.id}`}
                        className="organisation-control"
                        maxLength={40}
                        value={editForm.code}
                        onChange={(e) => setEditForm((f) => ({ ...f, code: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-outcome-unit-${outcome.id}`}>Scope</label>
                      <select
                        id={`edit-outcome-unit-${outcome.id}`}
                        className="organisation-control"
                        value={editForm.moduleId}
                        onChange={(e) => setEditForm((f) => ({ ...f, moduleId: e.target.value }))}
                      >
                        <option value="">Whole course</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>{u.title}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group field-full">
                      <label htmlFor={`edit-outcome-desc-${outcome.id}`}>Description</label>
                      <textarea
                        id={`edit-outcome-desc-${outcome.id}`}
                        rows={2}
                        maxLength={5000}
                        className="organisation-control organisation-textarea"
                        value={editForm.description}
                        onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                      />
                    </div>
                    <div className="field-group field-full">
                      <label className="checkbox-inline">
                        <input
                          type="checkbox"
                          checked={editForm.isActive}
                          onChange={(e) => setEditForm((f) => ({ ...f, isActive: e.target.checked }))}
                        />
                        Active
                      </label>
                    </div>
                    <div className="button-row field-full">
                      <button type="submit" className="button button-primary button-small" disabled={busy}>
                        Save
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="builder-item-header">
                      <div>
                        {outcome.code && <code style={{ marginRight: 8 }}>{outcome.code}</code>}
                        <strong>{idx + 1}. {outcome.title}</strong>
                      </div>
                      <div className="button-row">
                        <StatusPill status="info">
                          {outcome.moduleTitle ? `Unit: ${outcome.moduleTitle}` : "Whole course"}
                        </StatusPill>
                        <StatusPill status={outcome.isActive ? "active" : "archived"}>
                          {outcome.isActive ? "Active" : "Inactive"}
                        </StatusPill>
                      </div>
                    </div>
                    {outcome.description && (
                      <p className="muted builder-item-desc">{outcome.description}</p>
                    )}
                    <div className="button-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === 0}
                        aria-label={`Move ${outcome.title} up`}
                        onClick={() => handleMove(idx, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === state.rows.length - 1}
                        aria-label={`Move ${outcome.title} down`}
                        onClick={() => handleMove(idx, 1)}
                      >
                        Down
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => startEdit(outcome)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => handleSetActive(outcome, !outcome.isActive)}
                      >
                        {outcome.isActive ? "Deactivate" : "Reactivate"}
                      </button>
                      <button
                        type="button"
                        className="button button-danger button-small"
                        disabled={busy}
                        onClick={() => handleDelete(outcome)}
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
          title="No learning outcomes yet"
          detail="Add learning outcomes to track what learners should achieve in this course."
        />
      ))}
    </section>
  );
}
