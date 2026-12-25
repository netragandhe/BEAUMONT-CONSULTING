import { useEffect, useRef, useState } from "react";
import { apiDownload, apiRequest, apiUpload, formatDate } from "../api";
import { formatBytes, formatDateTime, validateUploadFile } from "../constants";
import { ErrorPanel, NoticeBanner, PageLoading, StatusPill } from "./SharedUI";
import {
  buildReviewPayload,
  submissionDownloadPath,
  submissionListPath,
  submissionStatusLabel,
  submissionStatusTone,
  validateReview,
} from "../trainingSubmissionsUtils";

/**
 * Work handed in for one training assignment.
 * mode: "learner" (own work, can submit), "staff" (can download, and review when canReview),
 * "manager" (client manager: status and feedback only).
 */
export default function AssignmentSubmissions({ assignmentId, mode, canSubmit = false, canReview = false, token, onChanged }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [reload, setReload] = useState(0);
  const [file, setFile] = useState(null);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, status: s.data ? "ready" : "loading", error: "" }));
    apiRequest(submissionListPath(mode, assignmentId), { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setState({ status: "ready", data: res?.data || { items: [] }, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: null, error: err?.message || "Unable to load submissions." });
        }
      });
    return () => controller.abort();
  }, [assignmentId, mode, reload, token]);

  const items = Array.isArray(state.data?.items) ? state.data.items : [];

  function start() {
    setBusy(true);
    setError("");
    setNotice("");
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return;
    const problem = validateUploadFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    const formData = new FormData();
    formData.append("file", file);
    if (note.trim()) formData.append("note", note.trim());
    start();
    setProgress(0);
    try {
      const res = await apiUpload(submissionListPath("learner", assignmentId), { token, formData, onProgress: setProgress });
      setState({ status: "ready", data: res?.data || { items: [] }, error: "" });
      setFile(null);
      setNote("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setNotice("Your work has been submitted for review.");
    } catch (err) {
      setError(err?.message || "Unable to submit your work.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(submission, decision) {
    if (busy) return;
    const problem = validateReview({ decision, feedback });
    if (problem) {
      setError(problem);
      return;
    }
    start();
    try {
      await apiRequest(`/admin/training-submissions/${encodeURIComponent(submission.id)}/review`, {
        token,
        method: "POST",
        body: buildReviewPayload({ decision, feedback }),
      });
      setFeedback("");
      setNotice(decision === "approved" ? "Submission approved." : "Changes requested from the learner.");
      if (onChanged) onChanged();
    } catch (err) {
      setError(err?.message || "Unable to save the review.");
    } finally {
      setBusy(false);
      setReload((r) => r + 1);
    }
  }

  async function handleDownload(submission) {
    setError("");
    try {
      await apiDownload(submissionDownloadPath(mode, submission.id), { token, fallbackFilename: submission.file.name });
    } catch (err) {
      setError(err?.message || "Unable to download this file.");
    }
  }

  return (
    <section style={{ marginTop: 18 }} aria-labelledby="assignment-submissions-heading">
      <h3 id="assignment-submissions-heading" style={{ marginBottom: 8 }}>
        {mode === "learner" ? "Your submitted work" : "Submitted work"}
      </h3>
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}
      {state.status === "loading" && <PageLoading compact message="Loading submissions…" />}
      {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}

      {state.status === "ready" && (
        <div className="stack-sm">
          {mode === "learner" && canSubmit && state.data.canSubmit && (
            <form className="inset-panel form-grid" onSubmit={handleSubmit}>
              <div className="field-group">
                <label htmlFor="submission-file">Your file</label>
                <input
                  ref={fileInputRef}
                  id="submission-file"
                  type="file"
                  required
                  disabled={busy}
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="submission-note">Note for the trainer (optional)</label>
                <input
                  id="submission-note"
                  type="text"
                  maxLength={2000}
                  disabled={busy}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
              <div className="button-row field-full">
                <button type="submit" className="button button-primary button-small" disabled={busy || !file}>
                  {busy ? `Uploading ${progress}%` : "Submit work"}
                </button>
              </div>
            </form>
          )}
          {mode === "learner" && !state.data.canSubmit && state.data.submitBlockedReason && (
            <p className="muted" style={{ margin: 0 }}>{state.data.submitBlockedReason}.</p>
          )}
          {!items.length && mode !== "learner" && (
            <p className="muted" style={{ margin: 0 }}>The learner has not submitted any work yet.</p>
          )}

          {items.map((s) => (
            <div className="builder-unit-card" key={s.id}>
              <div className="builder-item-header">
                <strong>Submission {s.submissionNumber}</strong>
                <div className="button-row">
                  {s.isLate && <StatusPill status="on_hold">Late</StatusPill>}
                  <StatusPill status={submissionStatusTone(s.status)}>{submissionStatusLabel(s.status)}</StatusPill>
                </div>
              </div>
              <div className="builder-item-meta" style={{ overflowWrap: "anywhere" }}>
                {s.file.name} · {formatBytes(s.file.sizeBytes)} · {formatDateTime(s.submittedAt)}
              </div>
              {s.note && <p className="builder-item-desc" style={{ whiteSpace: "pre-wrap" }}><strong>Learner note:</strong> {s.note}</p>}
              {s.feedback && <p className="builder-item-desc" style={{ whiteSpace: "pre-wrap" }}><strong>Feedback:</strong> {s.feedback}</p>}
              {s.reviewedAt && (
                <p className="muted builder-item-desc">
                  Reviewed by {s.reviewedBy?.fullName || "Beaumont staff"} on {formatDate(s.reviewedAt)}
                </p>
              )}
              {submissionDownloadPath(mode, s.id) && (
                <div className="button-row" style={{ marginTop: 8 }}>
                  <button type="button" className="button button-secondary button-small" onClick={() => handleDownload(s)}>
                    Download
                  </button>
                </div>
              )}
              {mode === "staff" && canReview && s.status === "submitted" && (
                <div className="stack-sm" style={{ marginTop: 10 }}>
                  <div className="field-group">
                    <label htmlFor={`submission-feedback-${s.id}`}>Feedback (required when requesting changes)</label>
                    <textarea
                      id={`submission-feedback-${s.id}`}
                      rows={3}
                      maxLength={5000}
                      disabled={busy}
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                    />
                  </div>
                  <div className="button-row">
                    <button type="button" className="button button-primary button-small" disabled={busy} onClick={() => handleReview(s, "approved")}>
                      Approve
                    </button>
                    <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => handleReview(s, "changes_requested")}>
                      Request changes
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
