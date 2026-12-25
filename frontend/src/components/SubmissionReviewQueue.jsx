import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { formatDateTime } from "../constants";
import { EmptyState, ErrorPanel, PageLoading, Pagination, PanelHeading, StatusPill } from "./SharedUI";

/** Staff: learner work waiting for review, longest-waiting first. */
export default function SubmissionReviewQueue({ token, reloadKey, canReview, onOpen }) {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, status: s.meta ? "ready" : "loading", error: "" }));
    apiRequest(`/admin/training-submissions?status=submitted&page=${page}&pageSize=10`, { token, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        // Reviewing the last item on a page leaves it empty: step back.
        if (!rows.length && page > 1) setPage(page - 1);
        else setState({ status: "ready", rows, meta: res?.meta || null, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", rows: [], meta: null, error: err?.message || "Unable to load submitted work." });
        }
      });
    return () => controller.abort();
  }, [page, reload, reloadKey, token]);

  return (
    <section className="panel table-panel" style={{ marginTop: 18 }} aria-labelledby="submission-queue-heading">
      <PanelHeading title="Work awaiting review" subtitle="Files learners have submitted for their assignments, longest waiting first." />
      {state.status === "loading" && <PageLoading compact message="Loading submitted work…" />}
      {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
      {state.status === "ready" && (state.rows.length ? (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr><th>Learner</th><th>Organisation</th><th>Course</th><th>Submitted</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {state.rows.map((s) => (
                  <tr key={s.id}>
                    <td className="cell-strong">{s.learner.fullName}</td>
                    <td>{s.organisationName}</td>
                    <td>{s.course.title}</td>
                    <td>{formatDateTime(s.submittedAt)} {s.isLate && <StatusPill status="on_hold">Late</StatusPill>}</td>
                    <td>
                      <button type="button" className="button button-secondary button-small" onClick={() => onOpen(s.assignmentId)}>
                        {canReview ? "Review" : "View"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={state.meta} page={page} onPageChange={setPage} />
        </>
      ) : (
        <EmptyState title="Nothing to review" detail="Submitted work will appear here." />
      ))}
    </section>
  );
}
