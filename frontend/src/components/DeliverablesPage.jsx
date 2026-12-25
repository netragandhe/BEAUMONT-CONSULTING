import { useEffect, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import {
  DELIVERABLE_CLIENT_REVIEWABLE,
  DELIVERABLE_STATUSES,
  FEEDBACK_DECISIONS,
  STAFF_DELIVERABLE_STATUSES,
  formatDateTime,
} from "../constants";
import DeliverableFiles from "./DeliverableFiles";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  Pagination,
  PanelHeading,
  StatusPill,
} from "./SharedUI";

export default function DeliverablesPage({ user, token, permissions, deliverableId, onNavigate }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff && permissions.has("deliverable.write");
  const canFeedback = !isStaff && permissions.has("client.deliverables.feedback");
  const canApprove = !isStaff && permissions.has("client.deliverables.approve");

  const [projects, setProjects] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ projectId: "", title: "", description: "", status: "draft", dueDate: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const c = new AbortController();
    apiRequest(`/${isStaff ? "admin" : "client"}/projects?page=1&pageSize=100`, { token, signal: c.signal })
      .then((res) => {
        const rows = res?.data || [];
        setProjects(rows);
        setForm((f) => ({ ...f, projectId: f.projectId || rows[0]?.id || "" }));
      })
      .catch(() => {});
    return () => c.abort();
  }, [isStaff, token]);

  useEffect(() => {
    if (deliverableId) return undefined;
    const c = new AbortController();
    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (statusFilter) query.set("status", statusFilter);
    if (overdueOnly) query.set("overdue", "true");
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/deliverables?${query.toString()}`, { token, signal: c.signal })
      .then((res) => setState({ status: "ready", rows: res?.data || [], meta: res?.meta || null, error: "" }))
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", rows: [], meta: null, error: err.message }); });
    return () => c.abort();
  }, [deliverableId, isStaff, overdueOnly, page, reload, statusFilter, token]);

  async function createDeliverable(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/admin/projects/${encodeURIComponent(form.projectId)}/deliverables`, {
        token,
        method: "POST",
        body: {
          title: form.title.trim(),
          description: form.description.trim() || null,
          status: form.status,
          dueDate: form.dueDate || null,
        },
      });
      setShowCreate(false);
      setForm((f) => ({ ...f, title: "", description: "", dueDate: "" }));
      setNotice("Deliverable created.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  if (deliverableId) {
    return (
      <DeliverableDetail
        deliverableId={deliverableId}
        isStaff={isStaff}
        canWrite={canWrite}
        canFeedback={canFeedback}
        canApprove={canApprove}
        permissions={permissions}
        token={token}
        onBack={() => onNavigate("/deliverables")}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="DELIVERY"
        title="Deliverables"
        subtitle="Manage work in progress, client reviews, amendments, and approvals."
        actions={canWrite && (
          <button type="button" className="button button-primary" onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? "Cancel" : "Create deliverable"}
          </button>
        )}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showCreate && canWrite && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title="New deliverable" subtitle="Assign a deliverable to a project." />
          <form className="stack-md" onSubmit={createDeliverable}>
            <div className="form-grid-3">
              <div className="organisation-form-field">
                <label htmlFor="del-project">Project *</label>
                <select id="del-project" className="organisation-control" value={form.projectId} onChange={(e) => setForm((f) => ({ ...f, projectId: e.target.value }))} required>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="del-title">Title *</label>
                <input id="del-title" className="organisation-control" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="del-status">Status</label>
                <select id="del-status" className="organisation-control" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                  {STAFF_DELIVERABLE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="del-due">Due date</label>
                <input id="del-due" type="date" className="organisation-control" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
              </div>
            </div>
            <div className="organisation-form-field">
              <label htmlFor="del-desc">Description</label>
              <textarea id="del-desc" rows={2} className="organisation-control organisation-textarea" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            <button type="submit" className="button button-primary button-small">Create deliverable</button>
          </form>
        </section>
      )}

      <section className="panel table-panel">
        <div className="organisation-toolbar module-toolbar">
          <div className="organisation-toolbar-actions">
            <select className="organisation-control" aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {DELIVERABLE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
            <label className="checkbox-inline">
              <input type="checkbox" checked={overdueOnly} onChange={(e) => { setOverdueOnly(e.target.checked); setPage(1); }} />
              Overdue only
            </label>
          </div>
        </div>
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (state.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Deliverable</th><th>Project</th><th>Status</th><th>Due date</th><th>Actions</th></tr></thead>
                <tbody>
                  {state.rows.map((d) => (
                    <tr key={d.id}>
                      <td className="cell-strong">
                        <button type="button" className="table-link" onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}>
                          {d.title}
                        </button>
                      </td>
                      <td>{d.projectTitle || "—"}</td>
                      <td><StatusPill status={d.status} /></td>
                      <td>{formatDate(d.dueDate)}</td>
                      <td>
                        <button type="button" className="button button-secondary button-small" onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={state.meta} page={page} onPageChange={setPage} />
          </>
        ) : <EmptyState title="No deliverables found" detail="Deliverables will appear here when available." />)}
      </section>
    </>
  );
}

function DeliverableDetail({ deliverableId, isStaff, canWrite, canFeedback, canApprove, permissions, token, onBack, onNavigate }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [reload, setReload] = useState(0);
  const [nextStatus, setNextStatus] = useState("");
  const [decision, setDecision] = useState("comment");
  const [comment, setComment] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const c = new AbortController();
    apiRequest(`/${isStaff ? "admin" : "client"}/deliverables/${encodeURIComponent(deliverableId)}`, { token, signal: c.signal })
      .then((res) => {
        setState({ status: "ready", data: res.data, error: "" });
        setNextStatus(res.data.status);
      })
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", data: null, error: err.message }); });
    return () => c.abort();
  }, [deliverableId, isStaff, reload, token]);

  async function updateStatus(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/admin/deliverables/${encodeURIComponent(deliverableId)}`, {
        token,
        method: "PATCH",
        body: { status: nextStatus },
      });
      setNotice("Deliverable status updated.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitFeedback(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/client/deliverables/${encodeURIComponent(deliverableId)}/feedback`, {
        token,
        method: "POST",
        body: { decision, comment: comment.trim() || undefined },
      });
      setComment("");
      setNotice("Feedback submitted.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") {
    return (
      <>
        <PageHeading eyebrow="DELIVERABLE" title="Deliverable details" />
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
        <button type="button" className="button button-secondary" onClick={onBack}>Back</button>
      </>
    );
  }

  const d = state.data;
  const availableDecisions = canApprove
    ? FEEDBACK_DECISIONS
    : FEEDBACK_DECISIONS.filter((dec) => dec !== "approved");
  const isReviewable = DELIVERABLE_CLIENT_REVIEWABLE.includes(d.status);

  return (
    <>
      <PageHeading
        eyebrow={d.projectTitle || "DELIVERABLE"}
        title={d.title}
        subtitle={d.description || "Deliverable details and feedback history."}
        actions={<button type="button" className="button button-secondary" onClick={onBack}>Back</button>}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <dl className="organisation-detail-grid">
          <div className="organisation-detail-field"><dt>Status</dt><dd><StatusPill status={d.status} /></dd></div>
          <div className="organisation-detail-field">
            <dt>Project</dt>
            <dd>
              {d.projectId && onNavigate ? (
                <button type="button" className="link-btn" onClick={() => onNavigate(`/projects/${encodeURIComponent(d.projectId)}`)}>
                  {d.projectTitle || "View project"}
                </button>
              ) : (d.projectTitle || "—")}
            </dd>
          </div>
          <div className="organisation-detail-field"><dt>Consultant</dt><dd>{d.consultantName || "—"}</dd></div>
          <div className="organisation-detail-field"><dt>Due date</dt><dd>{formatDate(d.dueDate)}</dd></div>
          <div className="organisation-detail-field"><dt>Completed</dt><dd>{formatDate(d.completedDate)}</dd></div>
        </dl>
        {canWrite && (
          <form className="inline-form wrap-form" onSubmit={updateStatus} style={{ marginTop: 14 }}>
            <select className="organisation-control" aria-label="Update status" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
              {STAFF_DELIVERABLE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
            <button type="submit" className="button button-primary button-small">Update status</button>
          </form>
        )}
      </section>

      <section className="panel module-panel" style={{ marginTop: 18 }}>
        <PanelHeading title="Feedback & approval history" subtitle="Append-only review thread." />
        {canFeedback && isReviewable && (
          <form className="stack-sm" onSubmit={submitFeedback} style={{ marginBottom: 16 }}>
            <div className="inline-form wrap-form">
              <select className="organisation-control" aria-label="Decision" value={decision} onChange={(e) => setDecision(e.target.value)}>
                {availableDecisions.map((dec) => <option key={dec} value={dec}>{label(dec)}</option>)}
              </select>
              <input
                className="organisation-control"
                placeholder={decision === "approved" ? "Optional approval note" : "Add comment or amendment details"}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                required={decision !== "approved"}
              />
              <button type="submit" className="button button-primary button-small">Submit</button>
            </div>
          </form>
        )}
        {d.feedback?.length ? (
          <div className="activity-list">
            {d.feedback.map((f) => (
              <div className="activity-row" key={f.id}>
                <StatusPill status={f.decision} />
                <div className="activity-copy">
                  <strong>{f.comment || label(f.decision)}</strong>
                  <span>{f.userName || f.authorName || "User"}</span>
                </div>
                <time>{formatDateTime(f.createdAt)}</time>
              </div>
            ))}
          </div>
        ) : <EmptyState title="No feedback yet" detail="Client comments and approvals will appear here." />}
      </section>

      <DeliverableFiles
        deliverable={d}
        isStaff={isStaff}
        permissions={permissions}
        token={token}
        onNavigate={onNavigate}
      />
    </>
  );
}
