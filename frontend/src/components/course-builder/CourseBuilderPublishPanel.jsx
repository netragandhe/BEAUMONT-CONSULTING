import { useMemo, useState } from "react";
import { apiRequest, label } from "../../api";
import { formatDateTime } from "../../constants";
import { PanelHeading, StatusPill } from "../SharedUI";
import { availableCourseStatusActions, evaluateCoursePublishReadiness } from "./courseBuilderUtils";

const ACTION_LABELS = {
  publish: "Publish course",
  unpublish: "Unpublish (set to draft)",
  archive: "Archive course",
};

export default function CourseBuilderPublishPanel({
  courseId,
  course,
  units = [],
  quizzes = [],
  outcomes = [],
  token,
  onChanged,
  onNotice,
  onError,
}) {
  const [pendingAction, setPendingAction] = useState(null); // "publish" | "unpublish" | "archive" | null
  const [busy, setBusy] = useState(false);

  const status = course?.status || "draft";
  const actions = useMemo(() => availableCourseStatusActions(status), [status]);
  const readiness = useMemo(
    () => evaluateCoursePublishReadiness({ units, quizzes, outcomes }),
    [outcomes, quizzes, units],
  );

  async function runAction(action) {
    if (busy || !courseId || !action) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      if (action === "publish") {
        await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/publish`, { token, method: "POST" });
      } else if (action === "unpublish") {
        await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/unpublish`, { token, method: "POST" });
      } else {
        await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/archive`, { token, method: "POST" });
      }
      setPendingAction(null);
      const msg =
        action === "publish"
          ? "Course published and is now active for learners."
          : action === "unpublish"
            ? "Course unpublished and moved to draft."
            : "Course archived.";
      onNotice(msg);
      if (onChanged) onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel module-panel" style={{ marginBottom: 18 }} aria-labelledby="builder-publish-heading">
      <PanelHeading
        title="Course status & publishing"
        subtitle="Review readiness before publishing, or unpublish/archive this course."
        actions={
          <div className="button-row">
            <StatusPill status={status}>{label(status)}</StatusPill>
            {actions.map((action) => (
              <button
                key={action}
                type="button"
                className={`button button-small ${
                  action === "publish"
                    ? "button-primary"
                    : action === "archive"
                      ? "button-danger"
                      : "button-secondary"
                }`}
                disabled={busy}
                onClick={() => setPendingAction((cur) => (cur === action ? null : action))}
              >
                {ACTION_LABELS[action]}
              </button>
            ))}
          </div>
        }
      />

      <div className="builder-item-meta" style={{ marginBottom: 12 }}>
        <span>
          Current status: <strong>{label(status)}</strong>
          {course?.publishedAt ? ` · Published ${formatDateTime(course.publishedAt)}` : ""}
          {course?.archivedAt ? ` · Archived ${formatDateTime(course.archivedAt)}` : ""}
        </span>
      </div>

      <div className="inset-panel stack-sm">
        <strong style={{ fontSize: "0.9rem" }}>Publish readiness checklist</strong>
        <ul className="skipped-learners-list" style={{ marginTop: 4 }}>
          {readiness.checks.map((check) => (
            <li key={check.id}>
              <StatusPill status={check.passed ? "completed" : "review"}>
                {check.passed ? "Ready" : "Warning"}
              </StatusPill>{" "}
              <span>{check.label}</span>
              {!check.passed && (
                <div className="muted" style={{ fontSize: "0.84rem", marginTop: 2 }}>
                  {check.warning}
                </div>
              )}
            </li>
          ))}
        </ul>
        {!readiness.ready && (
          <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
            Note: The backend does not block publishing if checklist items are incomplete, so review warnings carefully before confirming.
          </p>
        )}
      </div>

      {pendingAction && (
        <div
          className={`alert ${pendingAction === "publish" && readiness.ready ? "alert-info" : "alert-warning"}`}
          role="alert"
          style={{ marginTop: 14, display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}
        >
          <div>
            {pendingAction === "publish" ? (
              readiness.ready ? (
                <span>Confirm publishing <strong>{course?.title}</strong>? It will become active and visible to learners.</span>
              ) : (
                <span>
                  <strong>Publish with warnings?</strong> One or more readiness checks are incomplete. Confirm if you still want to publish <strong>{course?.title}</strong>.
                </span>
              )
            ) : (
              <span>
                <strong>Confirm {pendingAction}:</strong> Unpublishing or archiving removes this course from learners, including those currently assigned to it.
              </span>
            )}
          </div>
          <div className="button-row">
            <button
              type="button"
              className={`button button-small ${pendingAction === "archive" ? "button-danger" : "button-primary"}`}
              disabled={busy}
              onClick={() => runAction(pendingAction)}
            >
              {busy ? "Updating…" : `Confirm ${pendingAction}`}
            </button>
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={busy}
              onClick={() => setPendingAction(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
