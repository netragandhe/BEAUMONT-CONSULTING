import { useEffect, useMemo, useState } from "react";
import { apiRequest, label } from "../api";
import {
  OUTCOME_STATUSES,
  buildOutcomeProgressPayload,
  canLearnerEditOutcome,
  groupOutcomesByUnit,
  outcomeStatusTone,
} from "../learningOutcomesUtils";
import {
  ErrorPanel,
  NoticeBanner,
  PageLoading,
  PanelHeading,
  StatusPill,
} from "./SharedUI";

export default function LearnerOutcomes({ courseId, token, permissions }) {
  const canRead = Boolean(permissions && typeof permissions.has === "function" && permissions.has("client.training.self.read"));

  const [state, setState] = useState({ status: canRead ? "loading" : "idle", items: [], summary: null, error: "" });
  const [reload, setReload] = useState(0);
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState("");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (!canRead || !courseId) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: s.items.length ? "ready" : "loading", error: "" }));
    apiRequest(`/client/training/my-outcomes?courseId=${encodeURIComponent(courseId)}`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(res?.data?.items) ? res.data.items : [];
        const summary = res?.data?.summary || {
          total: items.length,
          achieved: 0,
          inProgress: 0,
          notStarted: items.length,
          incomplete: items.length,
        };
        setState({ status: "ready", items, summary, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", items: [], summary: null, error: err?.message || "Unable to load learning outcomes." });
        }
      });
    return () => controller.abort();
  }, [canRead, courseId, reload, token]);

  const groups = useMemo(() => groupOutcomesByUnit(state.items), [state.items]);

  if (!canRead) return null;
  if (state.status === "ready" && state.items.length === 0) return null;

  function getDraft(outcome) {
    return drafts[outcome.id] || {
      status: outcome.progress?.status || "not_started",
      notes: outcome.progress?.notes || "",
    };
  }

  function updateDraft(outcome, patch) {
    const current = getDraft(outcome);
    setDrafts((cur) => ({
      ...cur,
      [outcome.id]: { ...current, ...patch },
    }));
  }

  async function handleSave(e, outcome) {
    e.preventDefault();
    if (savingId || !canLearnerEditOutcome(outcome, permissions)) return;
    const draft = getDraft(outcome);
    const body = buildOutcomeProgressPayload({
      status: draft.status,
      notes: draft.notes,
      initialNotes: outcome.progress?.notes || "",
    });

    setSavingId(outcome.id);
    setActionError("");
    setNotice("");
    try {
      await apiRequest(
        `/client/training/courses/${encodeURIComponent(courseId)}/outcomes/${encodeURIComponent(outcome.id)}/progress`,
        {
          token,
          method: "POST",
          body,
        },
      );
      setNotice(`Updated outcome "${outcome.title}".`);
      setReload((r) => r + 1);
    } catch (err) {
      setActionError(err?.message || "Unable to save outcome progress.");
    } finally {
      setSavingId("");
    }
  }

  const achievedCount = state.summary?.achieved ?? 0;
  const totalCount = state.summary?.total ?? state.items.length;

  return (
    <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="learner-outcomes-heading">
      <PanelHeading
        title="Learning outcomes"
        subtitle={
          state.status === "ready"
            ? `${achievedCount} / ${totalCount} achieved`
            : "Your progress against this course's learning outcomes."
        }
        actions={
          state.status === "ready" ? (
            <StatusPill status={achievedCount === totalCount && totalCount > 0 ? "completed" : "in_progress"}>
              {achievedCount} / {totalCount}
            </StatusPill>
          ) : null
        }
      />

      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {actionError && <div className="alert alert-error module-notice" role="alert">{actionError}</div>}

      {state.status === "loading" && <PageLoading compact message="Loading learning outcomes…" />}
      {state.status === "error" && (
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
      )}

      {state.status === "ready" && (
        <div className="stack-md">
          {groups.map((group) => (
            <div key={group.key} className="stack-sm">
              <h3 style={{ margin: 0, fontSize: "0.95rem" }}>{group.title}</h3>
              <div className="compact-list">
                {group.items.map((outcome) => {
                  const progress = outcome.progress || { status: "not_started", notes: null, assessedBy: null };
                  const assessedByTrainer = Boolean(progress.assessedBy);
                  const editable = canLearnerEditOutcome(outcome, permissions);
                  const draft = getDraft(outcome);
                  const isSaving = savingId === outcome.id;

                  return (
                    <div key={outcome.id} className="builder-unit-card">
                      <div className="builder-item-header">
                        <div>
                          {outcome.code && <code style={{ marginRight: 8 }}>{outcome.code}</code>}
                          <strong>{outcome.title}</strong>
                        </div>
                        <div className="button-row">
                          {assessedByTrainer && (
                            <StatusPill status="info">Assessed by trainer</StatusPill>
                          )}
                          <StatusPill status={outcomeStatusTone(progress.status)}>
                            {label(progress.status)}
                          </StatusPill>
                        </div>
                      </div>
                      {outcome.description && (
                        <p className="muted builder-item-desc">{outcome.description}</p>
                      )}

                      {editable ? (
                        <form className="form-grid" style={{ marginTop: 10 }} onSubmit={(e) => handleSave(e, outcome)}>
                          <div className="field-group">
                            <label htmlFor={`learner-outcome-status-${outcome.id}`}>Status</label>
                            <select
                              id={`learner-outcome-status-${outcome.id}`}
                              className="organisation-control"
                              disabled={isSaving}
                              value={draft.status}
                              onChange={(e) => updateDraft(outcome, { status: e.target.value })}
                            >
                              {OUTCOME_STATUSES.map((s) => (
                                <option key={s} value={s}>{label(s)}</option>
                              ))}
                            </select>
                          </div>
                          <div className="field-group">
                            <label htmlFor={`learner-outcome-notes-${outcome.id}`}>Notes (optional)</label>
                            <input
                              id={`learner-outcome-notes-${outcome.id}`}
                              type="text"
                              maxLength={2000}
                              className="organisation-control"
                              disabled={isSaving}
                              placeholder="Add reflection or evidence note…"
                              value={draft.notes}
                              onChange={(e) => updateDraft(outcome, { notes: e.target.value })}
                            />
                          </div>
                          <div className="button-row" style={{ alignItems: "flex-end" }}>
                            <button
                              type="submit"
                              className="button button-primary button-small"
                              disabled={isSaving}
                            >
                              {isSaving ? "Saving…" : "Save"}
                            </button>
                          </div>
                        </form>
                      ) : (
                        progress.notes && (
                          <p className="muted" style={{ marginTop: 8, marginBottom: 0 }}>
                            <strong>Notes:</strong> {progress.notes}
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
      )}
    </section>
  );
}
