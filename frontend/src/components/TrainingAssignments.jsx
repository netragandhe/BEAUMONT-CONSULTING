import { useEffect, useMemo, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import { formatDateTime } from "../constants";
import { CloseIcon, SearchIcon } from "./Icons";
import AssignmentSubmissions from "./AssignmentSubmissions";
import SubmissionReviewQueue from "./SubmissionReviewQueue";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageLoading,
  Pagination,
  PanelHeading,
  ProgressBar,
  StatusPill,
} from "./SharedUI";
import {
  ASSIGNMENT_PRIORITIES,
  ASSIGNMENT_SORTS,
  ASSIGNMENT_STATUS_FILTERS,
  ASSIGNMENT_TYPES,
  CLIENT_ROLES,
  buildAssignmentListQuery,
  buildCreateAssignmentPayload,
  buildLearnerPickerQuery,
  buildUpdateAssignmentPayload,
  isAssignmentOpen,
  validateAssignmentDates,
  validateCancelReason,
  validateDateRange,
} from "../trainingAssignmentsUtils";
import {
  assignmentStatusLabel,
  assignmentStatusTone,
  formatAssignmentProgress,
  priorityTone,
} from "../learnerDashboardUtils";
import {
  OUTCOME_STATUSES,
  buildOutcomeProgressPayload,
  canTrainerAssessOutcomes,
  canTrainerReadOutcomes,
  groupOutcomesByUnit,
  outcomeStatusTone,
} from "../learningOutcomesUtils";

function AssignmentDetailModal({
  assignmentId,
  initialAssignment = null,
  isStaff,
  permissions = null,
  canManage,
  token,
  onClose,
  onUpdated,
  onSubmissionReviewed,
}) {
  const basePath = isStaff ? "/admin/training-assignments" : "/client/training/assignments";

  const [state, setState] = useState({ status: "loading", data: initialAssignment, error: "" });
  const [historyState, setHistoryState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [historyPage, setHistoryPage] = useState(1);
  const [reload, setReload] = useState(0);

  const [mode, setMode] = useState("view"); // "view" | "edit" | "cancel"
  const [editForm, setEditForm] = useState({
    assignmentType: initialAssignment?.assignmentType || "mandatory",
    priority: initialAssignment?.priority || "normal",
    assignmentDate: initialAssignment?.assignmentDate || "",
    dueDate: initialAssignment?.dueDate || "",
    instructions: initialAssignment?.instructions || "",
  });
  const [cancelReason, setCancelReason] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");

  // Staff learner outcomes state
  const canReadOutcomes = canTrainerReadOutcomes(isStaff, permissions);
  const canAssessOutcomes = canTrainerAssessOutcomes(isStaff, permissions);
  const [outcomesState, setOutcomesState] = useState({ status: "idle", items: [], summary: null, error: "" });
  const [outcomesReload, setOutcomesReload] = useState(0);
  const [outcomeDrafts, setOutcomeDrafts] = useState({});
  const [savingOutcomeId, setSavingOutcomeId] = useState("");

  useEffect(() => {
    function handleKey(event) {
      if (event.key === "Escape" && !submitting) onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, submitting]);

  useEffect(() => {
    const controller = new AbortController();
    setState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`${basePath}/${encodeURIComponent(assignmentId)}`, { token, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const d = res?.data || initialAssignment;
        setState({ status: "ready", data: d, error: "" });
        if (d) {
          setEditForm({
            assignmentType: d.assignmentType || "mandatory",
            priority: d.priority || "normal",
            assignmentDate: d.assignmentDate || "",
            dueDate: d.dueDate || "",
            instructions: d.instructions || "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: initialAssignment, error: err.message });
        }
      });
    return () => controller.abort();
  }, [assignmentId, basePath, initialAssignment, reload, token]);

  useEffect(() => {
    const controller = new AbortController();
    setHistoryState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`${basePath}/${encodeURIComponent(assignmentId)}/history?page=${historyPage}&pageSize=20`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setHistoryState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setHistoryState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [assignmentId, basePath, historyPage, reload, token]);

  const item = state.data;
  const open = isAssignmentOpen(item);
  const progress = formatAssignmentProgress(item);

  useEffect(() => {
    if (!canReadOutcomes || !item?.organisationId || !item?.learner?.id || !item?.course?.id) {
      return undefined;
    }
    const controller = new AbortController();
    setOutcomesState((s) => ({ ...s, status: s.items.length ? "ready" : "loading", error: "" }));
    apiRequest(
      `/admin/organisations/${encodeURIComponent(item.organisationId)}/learners/${encodeURIComponent(item.learner.id)}/outcomes?courseId=${encodeURIComponent(item.course.id)}`,
      { token, signal: controller.signal },
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(res?.data?.items) ? res.data.items : [];
        const summary = res?.data?.summary || { total: items.length, achieved: 0, inProgress: 0, notStarted: items.length, incomplete: items.length };
        setOutcomesState({ status: "ready", items, summary, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setOutcomesState({ status: "error", items: [], summary: null, error: err?.message || "Unable to load learner outcomes." });
        }
      });
    return () => controller.abort();
  }, [canReadOutcomes, item?.course?.id, item?.learner?.id, item?.organisationId, outcomesReload, token]);

  const outcomeGroups = useMemo(() => groupOutcomesByUnit(outcomesState.items), [outcomesState.items]);

  function getOutcomeDraft(outcome) {
    return outcomeDrafts[outcome.id] || {
      status: outcome.progress?.status || "not_started",
      notes: outcome.progress?.notes || "",
    };
  }

  function updateOutcomeDraft(outcome, patch) {
    const current = getOutcomeDraft(outcome);
    setOutcomeDrafts((cur) => ({
      ...cur,
      [outcome.id]: { ...current, ...patch },
    }));
  }

  async function handleSaveOutcome(e, outcome) {
    e.preventDefault();
    if (savingOutcomeId || !canAssessOutcomes || !item?.organisationId || !item?.learner?.id) return;
    const draft = getOutcomeDraft(outcome);
    const body = buildOutcomeProgressPayload({
      status: draft.status,
      notes: draft.notes,
      initialNotes: outcome.progress?.notes || "",
    });
    setSavingOutcomeId(outcome.id);
    setActionError("");
    setActionNotice("");
    try {
      await apiRequest(
        `/admin/organisations/${encodeURIComponent(item.organisationId)}/learners/${encodeURIComponent(item.learner.id)}/outcomes/${encodeURIComponent(outcome.id)}`,
        {
          token,
          method: "PUT",
          body,
        },
      );
      setActionNotice(`Saved outcome "${outcome.title}".`);
      setOutcomesReload((r) => r + 1);
    } catch (err) {
      setActionError(err?.message || "Unable to save outcome assessment.");
    } finally {
      setSavingOutcomeId("");
    }
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!item || submitting) return;
    setActionError("");
    setActionNotice("");

    const dateErr = validateAssignmentDates({
      assignmentDate: editForm.assignmentDate,
      dueDate: editForm.dueDate,
    });
    if (dateErr) {
      setActionError(dateErr);
      return;
    }
    const patch = buildUpdateAssignmentPayload(item, editForm);
    if (!patch) {
      setActionError("Change at least one field before saving.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest(`${basePath}/${encodeURIComponent(item.id)}`, {
        token,
        method: "PATCH",
        body: patch,
      });
      setState({ status: "ready", data: res?.data || item, error: "" });
      setMode("view");
      setActionNotice("Assignment updated.");
      setReload((r) => r + 1);
      if (onUpdated) onUpdated("Assignment updated.");
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelSubmit(e) {
    e.preventDefault();
    if (!item || submitting) return;
    setActionError("");
    const reasonErr = validateCancelReason(cancelReason);
    if (reasonErr) {
      setActionError(reasonErr);
      return;
    }
    if (!confirmCancel) {
      setConfirmCancel(true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest(`${basePath}/${encodeURIComponent(item.id)}/cancel`, {
        token,
        method: "POST",
        body: { reason: cancelReason.trim() },
      });
      setState({ status: "ready", data: res?.data || item, error: "" });
      setMode("view");
      setConfirmCancel(false);
      setCancelReason("");
      setActionNotice("Assignment cancelled.");
      setReload((r) => r + 1);
      if (onUpdated) onUpdated("Assignment cancelled.");
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assignment-detail-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-header">
          <div>
            <p className="eyebrow">TRAINING ASSIGNMENT</p>
            <h2 id="assignment-detail-modal-title">
              {item?.course?.title || "Assignment details"}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close assignment details"
            disabled={submitting}
            onClick={onClose}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <NoticeBanner message={actionNotice} onDismiss={() => setActionNotice("")} />
        {actionError && <div className="alert alert-error module-notice" role="alert">{actionError}</div>}

        {state.status === "loading" && !item && <PageLoading compact message="Loading assignment…" />}
        {state.status === "error" && (
          <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
        )}

        {item && (
          <div className="modal-body">
            <div className="detail-meta-grid">
              <div>
                <span className="meta-label">Learner</span>
                <strong>{item.learner?.fullName || "—"}</strong>
                {item.learner?.email && <div className="cell-sub">{item.learner.email}</div>}
              </div>
              <div>
                <span className="meta-label">Status</span>
                <div style={{ marginTop: 4 }}>
                  <StatusPill status={assignmentStatusTone(item.status)}>
                    {assignmentStatusLabel(item.status)}
                  </StatusPill>
                </div>
              </div>
              <div>
                <span className="meta-label">Type</span>
                <strong>{label(item.assignmentType || "mandatory")}</strong>
              </div>
              <div>
                <span className="meta-label">Priority</span>
                <div style={{ marginTop: 4 }}>
                  <StatusPill status={priorityTone(item.priority)}>
                    {label(item.priority || "normal")}
                  </StatusPill>
                </div>
              </div>
              <div>
                <span className="meta-label">Assigned date</span>
                <strong>{item.assignmentDate ? formatDate(item.assignmentDate) : "—"}</strong>
              </div>
              <div>
                <span className="meta-label">Due date</span>
                <strong>{item.dueDate ? formatDate(item.dueDate) : "No due date"}</strong>
              </div>
              <div>
                <span className="meta-label">Progress</span>
                <strong>{progress.label}</strong>
              </div>
              {item.completedAt && (
                <div>
                  <span className="meta-label">Completed</span>
                  <strong>{formatDateTime(item.completedAt)}</strong>
                </div>
              )}
              {item.validUntil && (
                <div>
                  <span className="meta-label">Valid until</span>
                  <strong>{formatDate(item.validUntil)}</strong>
                </div>
              )}
            </div>

            {progress.hasProgress && (
              <div style={{ marginTop: 12 }}>
                <ProgressBar value={progress.value} />
              </div>
            )}

            {item.instructions && (
              <div className="panel" style={{ marginTop: 14, padding: 12 }}>
                <span className="meta-label">Instructions</span>
                <p style={{ marginTop: 6, marginBottom: 0, whiteSpace: "pre-wrap" }}>{item.instructions}</p>
              </div>
            )}

            {item.status === "cancelled" && (
              <div className="alert alert-warning" style={{ marginTop: 14 }} role="note">
                <div>
                  <strong>Cancelled</strong>
                  {item.cancelledAt ? ` on ${formatDateTime(item.cancelledAt)}` : ""}
                  {item.cancelledBy?.fullName ? ` by ${item.cancelledBy.fullName}` : ""}
                  {item.cancelReason ? `: ${item.cancelReason}` : ""}
                </div>
              </div>
            )}

            {canManage && open && (
              <div className="button-row" style={{ marginTop: 16 }}>
                <button
                  type="button"
                  className={`button button-small ${mode === "edit" ? "button-primary" : "button-secondary"}`}
                  disabled={submitting}
                  onClick={() => {
                    setActionError("");
                    setConfirmCancel(false);
                    setMode(mode === "edit" ? "view" : "edit");
                  }}
                >
                  {mode === "edit" ? "Close edit" : "Edit assignment"}
                </button>
                <button
                  type="button"
                  className={`button button-small ${mode === "cancel" ? "button-danger" : "button-secondary"}`}
                  disabled={submitting}
                  onClick={() => {
                    setActionError("");
                    setConfirmCancel(false);
                    setMode(mode === "cancel" ? "view" : "cancel");
                  }}
                >
                  {mode === "cancel" ? "Keep assignment" : "Cancel assignment"}
                </button>
              </div>
            )}

            {canManage && open && mode === "edit" && (
              <form className="panel form-grid" style={{ marginTop: 14, padding: 14 }} onSubmit={handleSaveEdit}>
                <div className="field-group">
                  <label htmlFor="edit-assignment-type">Assignment type</label>
                  <select
                    id="edit-assignment-type"
                    value={editForm.assignmentType}
                    onChange={(e) => setEditForm((f) => ({ ...f, assignmentType: e.target.value }))}
                  >
                    {ASSIGNMENT_TYPES.map((t) => (
                      <option key={t} value={t}>{label(t)}</option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="edit-assignment-priority">Priority</label>
                  <select
                    id="edit-assignment-priority"
                    value={editForm.priority}
                    onChange={(e) => setEditForm((f) => ({ ...f, priority: e.target.value }))}
                  >
                    {ASSIGNMENT_PRIORITIES.map((p) => (
                      <option key={p} value={p}>{label(p)}</option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="edit-assignment-date">Assignment date</label>
                  <input
                    id="edit-assignment-date"
                    type="date"
                    value={editForm.assignmentDate}
                    onChange={(e) => setEditForm((f) => ({ ...f, assignmentDate: e.target.value }))}
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="edit-assignment-due">Due date (leave empty to clear)</label>
                  <input
                    id="edit-assignment-due"
                    type="date"
                    value={editForm.dueDate || ""}
                    onChange={(e) => setEditForm((f) => ({ ...f, dueDate: e.target.value }))}
                  />
                </div>
                <div className="field-group field-full">
                  <label htmlFor="edit-assignment-instructions">Instructions (leave empty to clear)</label>
                  <textarea
                    id="edit-assignment-instructions"
                    rows={3}
                    maxLength={5000}
                    value={editForm.instructions || ""}
                    onChange={(e) => setEditForm((f) => ({ ...f, instructions: e.target.value }))}
                  />
                </div>
                <div className="button-row field-full">
                  <button type="submit" className="button button-primary button-small" disabled={submitting}>
                    {submitting ? "Saving…" : "Save changes"}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    disabled={submitting}
                    onClick={() => setMode("view")}
                  >
                    Discard
                  </button>
                </div>
              </form>
            )}

            {canManage && open && mode === "cancel" && (
              <form className="panel form-grid" style={{ marginTop: 14, padding: 14 }} onSubmit={handleCancelSubmit}>
                <div className="field-group field-full">
                  <label htmlFor="cancel-assignment-reason">Cancellation reason (3–500 characters)</label>
                  <textarea
                    id="cancel-assignment-reason"
                    rows={2}
                    minLength={3}
                    maxLength={500}
                    required
                    placeholder="Explain why this assignment is being cancelled…"
                    value={cancelReason}
                    onChange={(e) => {
                      setCancelReason(e.target.value);
                      setConfirmCancel(false);
                    }}
                  />
                </div>
                {confirmCancel && (
                  <div className="alert alert-warning field-full" role="alert">
                    Confirm cancellation: this will cancel the assignment for {item.learner?.fullName || "the learner"} and stop pending reminders.
                  </div>
                )}
                <div className="button-row field-full">
                  <button type="submit" className="button button-danger button-small" disabled={submitting}>
                    {submitting ? "Cancelling…" : confirmCancel ? "Confirm cancellation" : "Cancel assignment"}
                  </button>
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    disabled={submitting}
                    onClick={() => {
                      setMode("view");
                      setConfirmCancel(false);
                    }}
                  >
                    Back
                  </button>
                </div>
              </form>
            )}

            {canReadOutcomes && (
              <section style={{ marginTop: 18 }} aria-labelledby="assignment-outcomes-heading">
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
                  <h3 id="assignment-outcomes-heading" style={{ margin: 0 }}>Learning outcomes</h3>
                  {outcomesState.status === "ready" && outcomesState.summary && (
                    <StatusPill status={outcomesState.summary.achieved === outcomesState.summary.total && outcomesState.summary.total > 0 ? "completed" : "in_progress"}>
                      {outcomesState.summary.achieved} / {outcomesState.summary.total} achieved
                    </StatusPill>
                  )}
                </div>
                {outcomesState.status === "loading" && <PageLoading compact message="Loading learner outcomes…" />}
                {outcomesState.status === "error" && (
                  <ErrorPanel message={outcomesState.error} onRetry={() => setOutcomesReload((r) => r + 1)} />
                )}
                {outcomesState.status === "ready" && (outcomesState.items.length ? (
                  <div className="stack-md">
                    {outcomeGroups.map((group) => (
                      <div key={group.key} className="stack-sm">
                        <strong style={{ fontSize: "0.9rem" }}>{group.title}</strong>
                        <div className="compact-list">
                          {group.items.map((outcome) => {
                            const p = outcome.progress || { status: "not_started", notes: null };
                            const draft = getOutcomeDraft(outcome);
                            const isSaving = savingOutcomeId === outcome.id;
                            return (
                              <div key={outcome.id} className="builder-unit-card">
                                <div className="builder-item-header">
                                  <div>
                                    {outcome.code && <code style={{ marginRight: 8 }}>{outcome.code}</code>}
                                    <strong>{outcome.title}</strong>
                                  </div>
                                  <StatusPill status={outcomeStatusTone(p.status)}>
                                    {label(p.status)}
                                  </StatusPill>
                                </div>
                                {canAssessOutcomes ? (
                                  <form className="form-grid" style={{ marginTop: 10 }} onSubmit={(e) => handleSaveOutcome(e, outcome)}>
                                    <div className="field-group">
                                      <label htmlFor={`staff-outcome-status-${outcome.id}`}>Status</label>
                                      <select
                                        id={`staff-outcome-status-${outcome.id}`}
                                        className="organisation-control"
                                        disabled={isSaving}
                                        value={draft.status}
                                        onChange={(e) => updateOutcomeDraft(outcome, { status: e.target.value })}
                                      >
                                        {OUTCOME_STATUSES.map((s) => (
                                          <option key={s} value={s}>{label(s)}</option>
                                        ))}
                                      </select>
                                    </div>
                                    <div className="field-group">
                                      <label htmlFor={`staff-outcome-notes-${outcome.id}`}>Assessment notes</label>
                                      <input
                                        id={`staff-outcome-notes-${outcome.id}`}
                                        type="text"
                                        maxLength={2000}
                                        className="organisation-control"
                                        disabled={isSaving}
                                        placeholder="Optional assessor notes…"
                                        value={draft.notes}
                                        onChange={(e) => updateOutcomeDraft(outcome, { notes: e.target.value })}
                                      />
                                    </div>
                                    <div className="button-row" style={{ alignItems: "flex-end" }}>
                                      <button type="submit" className="button button-primary button-small" disabled={isSaving}>
                                        {isSaving ? "Saving…" : "Save"}
                                      </button>
                                    </div>
                                  </form>
                                ) : (
                                  p.notes && (
                                    <p className="muted" style={{ marginTop: 6, marginBottom: 0 }}>
                                      <strong>Notes:</strong> {p.notes}
                                    </p>
                                  )
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState title="No learning outcomes" detail="This course has no active learning outcomes." />
                ))}
              </section>
            )}

            <AssignmentSubmissions
              assignmentId={assignmentId}
              mode={isStaff ? "staff" : "manager"}
              canReview={canManage}
              token={token}
              onChanged={onSubmissionReviewed}
            />

            <section style={{ marginTop: 18 }} aria-labelledby="assignment-history-heading">
              <h3 id="assignment-history-heading" style={{ marginBottom: 8 }}>Assignment history</h3>
              {historyState.status === "loading" && <PageLoading compact message="Loading history…" />}
              {historyState.status === "error" && (
                <ErrorPanel message={historyState.error} onRetry={() => setReload((r) => r + 1)} />
              )}
              {historyState.status === "ready" && (historyState.rows.length ? (
                <>
                  <div className="compact-list">
                    {historyState.rows.map((ev) => (
                      <div className="compact-row" key={ev.id}>
                        <div>
                          <strong>{label(ev.eventType)}</strong>
                          <span>
                            {ev.actor?.fullName ? `By ${ev.actor.fullName} · ` : ""}
                            {formatDateTime(ev.createdAt)}
                            {ev.fromStatus || ev.toStatus
                              ? ` · ${ev.fromStatus ? label(ev.fromStatus) : "—"} → ${ev.toStatus ? label(ev.toStatus) : "—"}`
                              : ""}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Pagination
                    meta={historyState.meta}
                    page={historyPage}
                    onPageChange={setHistoryPage}
                    disabled={historyState.status === "loading"}
                  />
                </>
              ) : (
                <EmptyState title="No history recorded" detail="Events for this assignment will appear here." />
              ))}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default function TrainingAssignments({
  token,
  isStaff,
  permissions = null,
  canRead,
  canManage,
  orgs = [],
  courses = [],
  onNotice,
  onError,
}) {
  const activeCourses = useMemo(
    () => courses.filter((c) => c.status === "active"),
    [courses],
  );

  // Assign form state
  const [showAssignForm, setShowAssignForm] = useState(false);
  const [form, setForm] = useState({
    organisationId: isStaff ? (orgs[0]?.id || "") : "",
    courseId: activeCourses[0]?.id || "",
    allEligibleMembers: false,
    memberRoles: [],
    userIds: [],
    assignmentType: "mandatory",
    priority: "normal",
    assignmentDate: "",
    dueDate: "",
    instructions: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [assignResult, setAssignResult] = useState(null);

  // Learner picker state
  const [learnerSearch, setLearnerSearch] = useState("");
  const [learnerPage, setLearnerPage] = useState(1);
  const [learnerState, setLearnerState] = useState({ status: "idle", rows: [], meta: null, error: "" });
  const [learnerReload, setLearnerReload] = useState(0);
  const [selectedLearnerLabels, setSelectedLearnerLabels] = useState({});

  // List filter & table state
  const [filters, setFilters] = useState({
    organisationId: "",
    courseId: "",
    status: "",
    assignmentType: "",
    priority: "",
    dueFrom: "",
    dueTo: "",
    assignedFrom: "",
    assignedTo: "",
    search: "",
    sort: "due_date",
    order: "asc",
    page: 1,
    pageSize: 20,
  });
  const [listState, setListState] = useState({ status: canRead ? "loading" : "idle", rows: [], meta: null, error: "" });
  const [listReload, setListReload] = useState(0);
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [queueReload, setQueueReload] = useState(0);
  const [localNotice, setLocalNotice] = useState("");

  useEffect(() => {
    setForm((cur) => ({
      ...cur,
      organisationId: isStaff ? (cur.organisationId || orgs[0]?.id || "") : "",
      courseId: cur.courseId || activeCourses[0]?.id || "",
    }));
  }, [activeCourses, isStaff, orgs]);

  // Load learners for the picker when assign form is open & specific learners mode is selected
  useEffect(() => {
    if (!canManage || !showAssignForm || form.allEligibleMembers) return undefined;
    if (isStaff && !form.organisationId) {
      setLearnerState({ status: "idle", rows: [], meta: null, error: "" });
      return undefined;
    }
    const controller = new AbortController();
    setLearnerState((cur) => ({ ...cur, status: "loading", error: "" }));
    const path = buildLearnerPickerQuery(isStaff, {
      organisationId: form.organisationId,
      search: learnerSearch,
      page: learnerPage,
      pageSize: 15,
    });
    apiRequest(path, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          const rows = Array.isArray(res?.data) ? res.data : [];
          setLearnerState({ status: "ready", rows, meta: res?.meta || null, error: "" });
          setSelectedLearnerLabels((prev) => {
            const next = { ...prev };
            for (const row of rows) {
              if (row.learner?.id) {
                next[row.learner.id] = `${row.learner.fullName || "Learner"}${row.learner.email ? ` (${row.learner.email})` : ""}`;
              }
            }
            return next;
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLearnerState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [canManage, form.allEligibleMembers, form.organisationId, isStaff, learnerPage, learnerReload, learnerSearch, showAssignForm, token]);

  // Load assignments list
  useEffect(() => {
    if (!canRead) return undefined;
    const dueRangeErr = validateDateRange(filters.dueFrom, filters.dueTo, "due date");
    const assignedRangeErr = validateDateRange(filters.assignedFrom, filters.assignedTo, "assigned date");
    if (dueRangeErr || assignedRangeErr) {
      setListState({ status: "error", rows: [], meta: null, error: dueRangeErr || assignedRangeErr });
      return undefined;
    }

    const controller = new AbortController();
    setListState((cur) => ({ ...cur, status: "loading", error: "" }));
    const path = buildAssignmentListQuery(isStaff, filters);
    apiRequest(path, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setListState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setListState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [canRead, filters, isStaff, listReload, token]);

  function toggleLearner(learnerId) {
    setForm((cur) => {
      const exists = cur.userIds.includes(learnerId);
      if (exists) {
        return { ...cur, userIds: cur.userIds.filter((id) => id !== learnerId) };
      }
      if (cur.userIds.length >= 500) return cur;
      return { ...cur, userIds: [...cur.userIds, learnerId] };
    });
  }

  function toggleMemberRole(role) {
    setForm((cur) => {
      const exists = cur.memberRoles.includes(role);
      return {
        ...cur,
        memberRoles: exists ? cur.memberRoles.filter((r) => r !== role) : [...cur.memberRoles, role],
      };
    });
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setFormError("");
    setAssignResult(null);

    if (isStaff && !form.organisationId) {
      setFormError("Please select an organisation first.");
      return;
    }
    if (!form.courseId) {
      setFormError("Please select an active course.");
      return;
    }
    if (!form.allEligibleMembers && form.userIds.length === 0) {
      setFormError("Select at least one learner or choose All eligible members.");
      return;
    }
    const dateErr = validateAssignmentDates({
      assignmentDate: form.assignmentDate,
      dueDate: form.dueDate,
    });
    if (dateErr) {
      setFormError(dateErr);
      return;
    }

    const payload = buildCreateAssignmentPayload(form);
    const endpoint = isStaff
      ? `/admin/organisations/${encodeURIComponent(form.organisationId)}/training-assignments`
      : "/client/training/assignments";

    setSubmitting(true);
    try {
      const res = await apiRequest(endpoint, {
        token,
        method: "POST",
        body: payload,
      });
      const result = res?.data || null;
      setAssignResult(result);
      const createdCount = result?.summary?.created ?? 0;
      const skippedCount = result?.summary?.skipped ?? 0;
      const msg = `Assigned course: ${createdCount} created, ${skippedCount} skipped.`;
      if (onNotice) onNotice(msg);
      else setLocalNotice(msg);
      setListReload((r) => r + 1);
    } catch (err) {
      setFormError(err.message);
      if (onError) onError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="training-assignments-view">
      <NoticeBanner message={localNotice} onDismiss={() => setLocalNotice("")} />

      {canManage && (
        <section className="panel module-panel" aria-labelledby="assign-courses-heading">
          <PanelHeading
            title="Assign courses"
            subtitle="Assign active training courses to individual learners or all eligible members."
            actions={
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() => {
                  setFormError("");
                  setShowAssignForm((v) => !v);
                }}
              >
                {showAssignForm ? "Hide assign form" : "Assign course"}
              </button>
            }
          />

          {showAssignForm && (
            <form className="form-grid" onSubmit={handleCreateSubmit} style={{ marginTop: 12 }}>
              {formError && <div className="alert alert-error field-full" role="alert">{formError}</div>}

              {isStaff && (
                <div className="field-group">
                  <label htmlFor="assign-org">Organisation</label>
                  <select
                    id="assign-org"
                    required
                    value={form.organisationId}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, organisationId: e.target.value, userIds: [] }));
                      setLearnerPage(1);
                    }}
                  >
                    <option value="">Select organisation…</option>
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field-group">
                <label htmlFor="assign-course">Course</label>
                <select
                  id="assign-course"
                  required
                  value={form.courseId}
                  onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value }))}
                >
                  <option value="">Select active course…</option>
                  {activeCourses.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="assign-type">Assignment type</label>
                <select
                  id="assign-type"
                  value={form.assignmentType}
                  onChange={(e) => setForm((f) => ({ ...f, assignmentType: e.target.value }))}
                >
                  {ASSIGNMENT_TYPES.map((t) => (
                    <option key={t} value={t}>{label(t)}</option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="assign-priority">Priority</label>
                <select
                  id="assign-priority"
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                >
                  {ASSIGNMENT_PRIORITIES.map((p) => (
                    <option key={p} value={p}>{label(p)}</option>
                  ))}
                </select>
              </div>

              <div className="field-group">
                <label htmlFor="assign-date">Assignment date (optional)</label>
                <input
                  id="assign-date"
                  type="date"
                  value={form.assignmentDate}
                  onChange={(e) => setForm((f) => ({ ...f, assignmentDate: e.target.value }))}
                />
              </div>

              <div className="field-group">
                <label htmlFor="assign-due-date">Due date (optional)</label>
                <input
                  id="assign-due-date"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))}
                />
              </div>

              <div className="field-group field-full">
                <label htmlFor="assign-instructions">Instructions (optional)</label>
                <textarea
                  id="assign-instructions"
                  rows={2}
                  maxLength={5000}
                  placeholder="Optional guidance for learners…"
                  value={form.instructions}
                  onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))}
                />
              </div>

              <div className="field-group field-full">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={form.allEligibleMembers}
                    onChange={(e) => setForm((f) => ({ ...f, allEligibleMembers: e.target.checked }))}
                  />
                  <span>Assign to all eligible members in the organisation</span>
                </label>
              </div>

              {form.allEligibleMembers ? (
                <div className="field-group field-full">
                  <span className="meta-label">Limit to specific client roles (optional)</span>
                  <div className="checkbox-group-row">
                    {CLIENT_ROLES.map((role) => (
                      <label key={role} className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={form.memberRoles.includes(role)}
                          onChange={() => toggleMemberRole(role)}
                        />
                        <span>{label(role)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="field-group field-full">
                  <div className="picker-header-row">
                    <label htmlFor="learner-picker-search">
                      Select learners ({form.userIds.length} selected, max 500)
                    </label>
                    {form.userIds.length > 0 && (
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() => setForm((f) => ({ ...f, userIds: [] }))}
                      >
                        Clear selection
                      </button>
                    )}
                  </div>
                  <div className="search-input-wrap" style={{ marginBottom: 8 }}>
                    <SearchIcon size={15} />
                    <input
                      id="learner-picker-search"
                      type="search"
                      placeholder="Search learners by name or email…"
                      value={learnerSearch}
                      onChange={(e) => {
                        setLearnerSearch(e.target.value);
                        setLearnerPage(1);
                      }}
                    />
                  </div>

                  {isStaff && !form.organisationId ? (
                    <p className="muted">Choose an organisation above to load its learners.</p>
                  ) : learnerState.status === "loading" ? (
                    <PageLoading compact message="Loading learners…" />
                  ) : learnerState.status === "error" ? (
                    <ErrorPanel message={learnerState.error} onRetry={() => setLearnerReload((r) => r + 1)} />
                  ) : learnerState.rows.length ? (
                    <>
                      <div className="learner-picker-list" role="group" aria-label="Eligible learners">
                        {learnerState.rows.map((row) => {
                          const lid = row.learner?.id;
                          if (!lid) return null;
                          const checked = form.userIds.includes(lid);
                          return (
                            <label key={lid} className="learner-picker-item">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleLearner(lid)}
                              />
                              <span>
                                <strong>{row.learner.fullName || "Unnamed learner"}</strong>
                                {row.learner.email ? ` · ${row.learner.email}` : ""}
                                {row.learner.role ? ` (${label(row.learner.role)})` : ""}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <Pagination
                        meta={learnerState.meta}
                        page={learnerPage}
                        onPageChange={setLearnerPage}
                        disabled={learnerState.status === "loading"}
                      />
                    </>
                  ) : (
                    <EmptyState title="No learners found" detail="Try adjusting your learner search." />
                  )}
                </div>
              )}

              <div className="button-row field-full">
                <button type="submit" className="button button-primary" disabled={submitting}>
                  {submitting ? "Assigning…" : "Save assignment"}
                </button>
              </div>
            </form>
          )}

          {assignResult && (
            <div className="panel" style={{ marginTop: 14, padding: 14 }} aria-live="polite">
              <h3 style={{ marginTop: 0 }}>Assignment result</h3>
              <p style={{ marginBottom: 8 }}>
                Requested: <strong>{assignResult.summary?.requested ?? 0}</strong> · Created:{" "}
                <strong>{assignResult.summary?.created ?? 0}</strong> · Skipped:{" "}
                <strong>{assignResult.summary?.skipped ?? 0}</strong> · Already completed:{" "}
                <strong>{assignResult.summary?.alreadyCompleted ?? 0}</strong>
              </p>
              {Array.isArray(assignResult.skipped) && assignResult.skipped.length > 0 && (
                <div>
                  <span className="meta-label">Skipped learners</span>
                  <ul className="skipped-learners-list">
                    {assignResult.skipped.map((s) => (
                      <li key={`${s.userId}-${s.reason}`}>
                        <strong>{selectedLearnerLabels[s.userId] || s.userId}</strong> — {label(s.reason)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {canRead && (
        <section className="panel table-panel" style={{ marginTop: 18 }} aria-labelledby="assignments-list-heading">
          <PanelHeading
            title="Training assignments"
            subtitle="Track assigned courses, due dates, priority, and learner progress."
          />

          <div className="filter-bar learner-filter-bar">
            {isStaff && (
              <div className="field-group">
                <label htmlFor="filter-assign-org">Organisation</label>
                <select
                  id="filter-assign-org"
                  value={filters.organisationId}
                  onChange={(e) => setFilters((f) => ({ ...f, organisationId: e.target.value, page: 1 }))}
                >
                  <option value="">All organisations</option>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="field-group">
              <label htmlFor="filter-assign-course">Course</label>
              <select
                id="filter-assign-course"
                value={filters.courseId}
                onChange={(e) => setFilters((f) => ({ ...f, courseId: e.target.value, page: 1 }))}
              >
                <option value="">All courses</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-status">Status</label>
              <select
                id="filter-assign-status"
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))}
              >
                <option value="">All statuses</option>
                {ASSIGNMENT_STATUS_FILTERS.map((s) => (
                  <option key={s} value={s}>{label(s)}</option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-type">Type</label>
              <select
                id="filter-assign-type"
                value={filters.assignmentType}
                onChange={(e) => setFilters((f) => ({ ...f, assignmentType: e.target.value, page: 1 }))}
              >
                <option value="">All types</option>
                {ASSIGNMENT_TYPES.map((t) => (
                  <option key={t} value={t}>{label(t)}</option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-priority">Priority</label>
              <select
                id="filter-assign-priority"
                value={filters.priority}
                onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value, page: 1 }))}
              >
                <option value="">All priorities</option>
                {ASSIGNMENT_PRIORITIES.map((p) => (
                  <option key={p} value={p}>{label(p)}</option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-due-from">Due from</label>
              <input
                id="filter-assign-due-from"
                type="date"
                value={filters.dueFrom}
                onChange={(e) => setFilters((f) => ({ ...f, dueFrom: e.target.value, page: 1 }))}
              />
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-due-to">Due to</label>
              <input
                id="filter-assign-due-to"
                type="date"
                value={filters.dueTo}
                onChange={(e) => setFilters((f) => ({ ...f, dueTo: e.target.value, page: 1 }))}
              />
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-search">Search learner or course</label>
              <input
                id="filter-assign-search"
                type="search"
                placeholder="Name, email, or course…"
                value={filters.search}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value, page: 1 }))}
              />
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-sort">Sort by</label>
              <select
                id="filter-assign-sort"
                value={filters.sort}
                onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value, page: 1 }))}
              >
                {ASSIGNMENT_SORTS.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>

            <div className="field-group">
              <label htmlFor="filter-assign-order">Order</label>
              <select
                id="filter-assign-order"
                value={filters.order}
                onChange={(e) => setFilters((f) => ({ ...f, order: e.target.value, page: 1 }))}
              >
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </div>
          </div>

          {listState.status === "loading" && <PageLoading compact message="Loading assignments…" />}
          {listState.status === "error" && (
            <ErrorPanel message={listState.error} onRetry={() => setListReload((r) => r + 1)} />
          )}
          {listState.status === "ready" && (listState.rows.length ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Learner</th>
                      <th>Course</th>
                      <th>Type</th>
                      <th>Priority</th>
                      <th>Due date</th>
                      <th>Status</th>
                      <th>Progress</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listState.rows.map((row) => {
                      const progress = formatAssignmentProgress(row);
                      return (
                        <tr key={row.id}>
                          <td className="cell-strong">
                            {row.learner?.fullName || "—"}
                            {row.learner?.email && <div className="cell-sub">{row.learner.email}</div>}
                          </td>
                          <td>{row.course?.title || "—"}</td>
                          <td>{label(row.assignmentType || "mandatory")}</td>
                          <td>
                            <StatusPill status={priorityTone(row.priority)}>
                              {label(row.priority || "normal")}
                            </StatusPill>
                          </td>
                          <td>{row.dueDate ? formatDate(row.dueDate) : "No due date"}</td>
                          <td>
                            <StatusPill status={assignmentStatusTone(row.status)}>
                              {assignmentStatusLabel(row.status)}
                            </StatusPill>
                          </td>
                          <td>{progress.label}</td>
                          <td>
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() => setSelectedAssignment(row)}
                            >
                              {canManage && isAssignmentOpen(row) ? "View / Manage" : "View"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                meta={listState.meta}
                page={filters.page}
                onPageChange={(nextPage) => setFilters((f) => ({ ...f, page: nextPage }))}
                disabled={listState.status === "loading"}
              />
            </>
          ) : (
            <EmptyState
              title="No assignments found"
              detail="Adjust your filters or assign a course above."
            />
          ))}
        </section>
      )}

      {isStaff && canRead && (
        <SubmissionReviewQueue
          token={token}
          reloadKey={queueReload}
          canReview={canManage}
          onOpen={(id) => setSelectedAssignment({ id })}
        />
      )}

      {selectedAssignment && (
        <AssignmentDetailModal
          assignmentId={selectedAssignment.id}
          initialAssignment={selectedAssignment}
          isStaff={isStaff}
          permissions={permissions}
          canManage={canManage}
          token={token}
          onClose={() => setSelectedAssignment(null)}
          onSubmissionReviewed={() => setQueueReload((r) => r + 1)}
          onUpdated={(msg) => {
            if (onNotice) onNotice(msg);
            else setLocalNotice(msg);
            setListReload((r) => r + 1);
          }}
        />
      )}
    </div>
  );
}
