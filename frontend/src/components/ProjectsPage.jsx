import { useEffect, useState } from "react";
import { apiDownload, apiRequest, apiUpload, formatDate, label } from "../api";
import { DownloadIcon, EyeIcon } from "./Icons";
import { DELIVERABLE_STATUSES, DOCUMENT_CATEGORIES, DOCUMENT_VISIBILITIES, PROJECT_STATUSES, formatBytes, formatDateTime, validateUploadFile } from "../constants";
import ProjectMembersPanel from "./ProjectMembersPanel";
import {
  buildProjectDeliverablesQuery,
  canEditProjectMembers,
  canViewProjectMembersPanel,
} from "../projectMembersUtils";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  Pagination,
  PanelHeading,
  ProgressBar,
  StatusPill,
} from "./SharedUI";

export default function ProjectsPage({ user, token, permissions, projectId, onNavigate }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff && permissions.has("project.write");
  const [orgs, setOrgs] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [orgFilter, setOrgFilter] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ organisationId: "", title: "", description: "", startDate: "", expectedCompletionDate: "", status: "onboarding" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isStaff) return undefined;
    const c = new AbortController();
    apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: c.signal })
      .then((res) => {
        const rows = res?.data || [];
        setOrgs(rows);
        setForm((f) => ({ ...f, organisationId: f.organisationId || rows[0]?.id || "" }));
      })
      .catch(() => {});
    return () => c.abort();
  }, [isStaff, token]);

  useEffect(() => {
    if (projectId) return undefined;
    const c = new AbortController();
    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (statusFilter) query.set("status", statusFilter);
    if (isStaff && orgFilter) query.set("organisationId", orgFilter);
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/projects?${query.toString()}`, { token, signal: c.signal })
      .then((res) => setState({ status: "ready", rows: res?.data || [], meta: res?.meta || null, error: "" }))
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", rows: [], meta: null, error: err.message }); });
    return () => c.abort();
  }, [isStaff, orgFilter, page, projectId, reload, statusFilter, token]);

  async function createProject(event) {
    event.preventDefault();
    setError("");
    try {
      const res = await apiRequest(`/admin/organisations/${encodeURIComponent(form.organisationId)}/projects`, {
        token,
        method: "POST",
        body: {
          title: form.title.trim(),
          description: form.description.trim() || null,
          status: form.status,
          startDate: form.startDate || null,
          expectedCompletionDate: form.expectedCompletionDate || null,
        },
      });
      setShowCreate(false);
      setForm((f) => ({ ...f, title: "", description: "", startDate: "", expectedCompletionDate: "" }));
      setNotice(`Project "${res.data.title}" created.`);
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  if (projectId) {
    return (
      <ProjectDetail
        projectId={projectId}
        user={user}
        isStaff={isStaff}
        canWrite={canWrite}
        permissions={permissions}
        token={token}
        onBack={() => onNavigate("/projects")}
        onNavigate={onNavigate}
      />
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="DELIVERY"
        title="Projects"
        subtitle={
          isStaff
            ? "Track project progress, milestones, updates, and internal tasks."
            : "Track your project progress, milestones, deliverables, documents, and updates."
        }
        actions={canWrite && (
          <button type="button" className="button button-primary" onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? "Cancel" : "Create project"}
          </button>
        )}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showCreate && canWrite && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title="New project" subtitle="Create a consulting project for an organisation." />
          <form className="stack-md" onSubmit={createProject}>
            <div className="form-grid-3">
              <div className="organisation-form-field">
                <label htmlFor="proj-org">Organisation *</label>
                <select id="proj-org" className="organisation-control" value={form.organisationId} onChange={(e) => setForm((f) => ({ ...f, organisationId: e.target.value }))} required>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="proj-title">Title *</label>
                <input id="proj-title" className="organisation-control" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required maxLength={200} />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="proj-status">Status</label>
                <select id="proj-status" className="organisation-control" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
                  {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="proj-start">Start date</label>
                <input id="proj-start" type="date" className="organisation-control" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="proj-end">Expected completion</label>
                <input id="proj-end" type="date" className="organisation-control" value={form.expectedCompletionDate} onChange={(e) => setForm((f) => ({ ...f, expectedCompletionDate: e.target.value }))} />
              </div>
            </div>
            <div className="organisation-form-field">
              <label htmlFor="proj-desc">Description</label>
              <textarea id="proj-desc" rows={2} className="organisation-control organisation-textarea" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            <button type="submit" className="button button-primary button-small">Create project</button>
          </form>
        </section>
      )}

      <section className="panel table-panel">
        <div className="organisation-toolbar module-toolbar">
          <div className="organisation-toolbar-actions">
            {canReadDeliverables && (
        <section className="panel module-panel" style={{ marginTop: 18 }}>
          <PanelHeading
            title="Project deliverables"
            subtitle="Deliverables linked to this project."
            actions={
              <select
                className="organisation-control"
                aria-label="Filter project deliverables by status"
                value={deliverableStatusFilter}
                onChange={(e) => setDeliverableStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                {DELIVERABLE_STATUSES.map((s) => (
                  <option key={s} value={s}>{label(s)}</option>
                ))}
              </select>
            }
          />
          {deliverablesState.status === "loading" && <PageLoading compact />}
          {deliverablesState.status === "error" && (
            <ErrorPanel message={deliverablesState.error} onRetry={() => setDeliverablesReload((r) => r + 1)} />
          )}
          {deliverablesState.status === "ready" && (deliverablesState.rows.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Deliverable</th>
                    <th>Status</th>
                    <th>Due date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {deliverablesState.rows.map((d) => (
                    <tr key={d.id}>
                      <td className="cell-strong">
                        <button
                          type="button"
                          className="table-link"
                          onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}
                        >
                          {d.title}
                        </button>
                      </td>
                      <td><StatusPill status={d.status} /></td>
                      <td>{formatDate(d.dueDate)}</td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No deliverables for this project"
              detail={deliverableStatusFilter ? "No deliverables match the selected status." : "Deliverables linked to this project will appear here."}
            />
          ))}
        </section>
      )}

      {canViewMembers && (
        <ProjectMembersPanel
          projectId={projectId}
          organisationId={p.organisationId}
          initialMembers={p.clientMembers || []}
          canWrite={canEditMembers}
          canReadOrgUsers={canReadOrgUsers}
          token={token}
          onUpdated={() => setReload((r) => r + 1)}
        />
      )}

      {isStaff && (
              <select className="organisation-control" aria-label="Filter by organisation" value={orgFilter} onChange={(e) => { setOrgFilter(e.target.value); setPage(1); }}>
                <option value="">All organisations</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            )}
            <select className="organisation-control" aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {PROJECT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
          </div>
        </div>
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (state.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Project</th>
                    {isStaff && <th>Organisation</th>}
                    <th>Status</th>
                    <th>Progress</th>
                    <th>Expected completion</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.rows.map((p) => (
                    <tr key={p.id}>
                      <td className="cell-strong">
                        <button type="button" className="table-link" onClick={() => onNavigate(`/projects/${encodeURIComponent(p.id)}`)}>
                          {p.title}
                        </button>
                      </td>
                      {isStaff && <td>{p.organisationName || "—"}</td>}
                      <td><StatusPill status={p.status} /></td>
                      <td><div className="table-progress"><ProgressBar value={p.progressPercent} /><span>{p.progressPercent ?? 0}%</span></div></td>
                      <td>{formatDate(p.expectedCompletionDate)}</td>
                      <td>
                        <button type="button" className="button button-secondary button-small" onClick={() => onNavigate(`/projects/${encodeURIComponent(p.id)}`)}>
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
        ) : (
          <EmptyState
            title={isStaff ? "No projects found" : "No projects assigned yet"}
            detail={
              isStaff
                ? "Projects will appear here when created or when filters match."
                : statusFilter
                  ? "No projects match the selected status filter."
                  : "Client Admins and Directors see all organisation projects; Client Managers see projects they are assigned to. Contact your Beaumont consultant if you expected a project here."
            }
          />
        ))}
      </section>
    </>
  );
}

function ProjectDetail({ projectId, user, isStaff, canWrite, permissions, token, onBack, onNavigate }) {
  const canReadDocs = Boolean(permissions?.has(isStaff ? "document.read" : "client.documents.read"));
  const canUploadDocs = Boolean(isStaff ? permissions?.has("document.write") : permissions?.has("client.documents.upload"));
  const canReadDeliverables = Boolean(permissions?.has(isStaff ? "deliverable.read" : "client.deliverables.read"));
  const canViewMembers = canViewProjectMembersPanel(user, permissions);
  const canEditMembers = canEditProjectMembers(user, permissions);
  const canReadOrgUsers = Boolean(permissions?.has("org.read"));
  const [state, setState] = useState({ status: "loading", project: null, updates: [], tasks: [], error: "" });
  const [reload, setReload] = useState(0);
  const [docsState, setDocsState] = useState({ status: "idle", rows: [], error: "" });
  const [docsReload, setDocsReload] = useState(0);
  const [deliverablesState, setDeliverablesState] = useState({ status: "idle", rows: [], error: "" });
  const [deliverableStatusFilter, setDeliverableStatusFilter] = useState("");
  const [deliverablesReload, setDeliverablesReload] = useState(0);
  const [showDocUpload, setShowDocUpload] = useState(false);
  const [docForm, setDocForm] = useState({ title: "", category: "general", visibility: "shared", file: null });
  const [docUploading, setDocUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [updateBody, setUpdateBody] = useState("");
  const [updateProgress, setUpdateProgress] = useState("");
  const [updateVisible, setUpdateVisible] = useState(true);
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [milestoneDue, setMilestoneDue] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState("");

  useEffect(() => {
    const c = new AbortController();
    const prefix = isStaff ? "/admin" : "/client";
    const calls = [
      apiRequest(`${prefix}/projects/${encodeURIComponent(projectId)}`, { token, signal: c.signal }),
      apiRequest(`${prefix}/projects/${encodeURIComponent(projectId)}/updates`, { token, signal: c.signal }),
    ];
    if (isStaff) {
      calls.push(apiRequest(`/admin/projects/${encodeURIComponent(projectId)}/tasks`, { token, signal: c.signal }));
    }
    Promise.all(calls)
      .then(([pRes, uRes, tRes]) => {
        setState({ status: "ready", project: pRes.data, updates: uRes.data || [], tasks: tRes?.data || [], error: "" });
      })
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", project: null, updates: [], tasks: [], error: err.message }); });
    return () => c.abort();
  }, [isStaff, projectId, reload, token]);

  useEffect(() => {
    if (!canReadDocs) return undefined;
    const c = new AbortController();
    const prefix = isStaff ? "/admin" : "/client";
    setDocsState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`${prefix}/documents?projectId=${encodeURIComponent(projectId)}&page=1&pageSize=20`, { token, signal: c.signal })
      .then((res) => setDocsState({ status: "ready", rows: res?.data || [], error: "" }))
      .catch((err) => {
        if (!c.signal.aborted) setDocsState({ status: "error", rows: [], error: err.message });
      });
    return () => c.abort();
  }, [canReadDocs, docsReload, isStaff, projectId, token]);

  useEffect(() => {
    if (!canReadDeliverables) return undefined;
    const c = new AbortController();
    setDeliverablesState((s) => ({ ...s, status: "loading", error: "" }));
    const path = buildProjectDeliverablesQuery(isStaff, projectId, {
      status: deliverableStatusFilter,
      page: 1,
      pageSize: 20,
    });
    apiRequest(path, { token, signal: c.signal })
      .then((res) => {
        if (!c.signal.aborted) {
          setDeliverablesState({ status: "ready", rows: res?.data || [], error: "" });
        }
      })
      .catch((err) => {
        if (!c.signal.aborted) setDeliverablesState({ status: "error", rows: [], error: err.message });
      });
    return () => c.abort();
  }, [canReadDeliverables, deliverableStatusFilter, deliverablesReload, isStaff, projectId, token]);

  async function uploadProjectDoc(event) {
    event.preventDefault();
    if (docUploading || !state.project) return;
    const fileErr = validateUploadFile(docForm.file);
    if (fileErr) {
      setError(fileErr);
      return;
    }
    setError("");
    setNotice("");
    setDocUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", docForm.file);
      if (docForm.title.trim()) formData.append("title", docForm.title.trim());
      formData.append("category", docForm.category);
      formData.append("projectId", projectId);
      if (isStaff) formData.append("visibility", docForm.visibility);
      const endpoint = isStaff
        ? `/admin/organisations/${encodeURIComponent(state.project.organisationId)}/documents`
        : "/client/documents";
      await apiUpload(endpoint, { token, formData });
      setDocForm({ title: "", category: "general", visibility: "shared", file: null });
      setShowDocUpload(false);
      setNotice("Project document uploaded.");
      setDocsReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setDocUploading(false);
    }
  }

  async function downloadProjectDoc(doc) {
    setError("");
    try {
      const prefix = isStaff ? "/admin" : "/client";
      const info = await apiDownload(`${prefix}/documents/${encodeURIComponent(doc.id)}/download`, {
        token,
        fallbackFilename: doc.originalFilename || `${doc.title || "document"}.${doc.extension || "bin"}`,
      });
      setNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      setError(err.code === "SCAN_REQUIRED" ? "Security scan required before downloading this file." : err.message);
    }
  }

  async function postUpdate(event) {
    event.preventDefault();
    setError("");
    try {
      const body = { body: updateBody.trim(), visibleToClient: updateVisible };
      if (updateProgress !== "") body.progressPercent = Number(updateProgress);
      await apiRequest(`/admin/projects/${encodeURIComponent(projectId)}/updates`, { token, method: "POST", body });
      setUpdateBody("");
      setUpdateProgress("");
      setNotice("Project update posted.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function addMilestone(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/admin/projects/${encodeURIComponent(projectId)}/milestones`, {
        token,
        method: "POST",
        body: { title: milestoneTitle.trim(), dueDate: milestoneDue || null },
      });
      setMilestoneTitle("");
      setMilestoneDue("");
      setNotice("Milestone added.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function addTask(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/admin/projects/${encodeURIComponent(projectId)}/tasks`, {
        token,
        method: "POST",
        body: { title: taskTitle.trim(), dueDate: taskDue || null },
      });
      setTaskTitle("");
      setTaskDue("");
      setNotice("Task added.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleTask(task) {
    setError("");
    try {
      await apiRequest(`/admin/tasks/${encodeURIComponent(task.id)}`, {
        token,
        method: "PATCH",
        body: { status: task.status === "done" ? "open" : "done" },
      });
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function deleteTask(task) {
    if (!window.confirm(`Delete task "${task.title}"?`)) return;
    setError("");
    try {
      await apiRequest(`/admin/tasks/${encodeURIComponent(task.id)}`, { token, method: "DELETE" });
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") {
    return (
      <>
        <PageHeading eyebrow="PROJECT" title="Project details" />
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
        <button type="button" className="button button-secondary" onClick={onBack}>Back to projects</button>
      </>
    );
  }

  const p = state.project;
  return (
    <>
      <PageHeading
        eyebrow={p.organisationName || "PROJECT DETAILS"}
        title={p.title}
        subtitle={
          p.description ||
          (isStaff
            ? "Project overview, milestones, updates, and tasks."
            : "Project overview, milestones, deliverables, documents, and updates.")
        }
        actions={<button type="button" className="button button-secondary" onClick={onBack}>Back to projects</button>}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <dl className="organisation-detail-grid">
          <div className="organisation-detail-field"><dt>Status</dt><dd><StatusPill status={p.status} /></dd></div>
          <div className="organisation-detail-field"><dt>Progress</dt><dd><div className="table-progress"><ProgressBar value={p.progressPercent} /><span>{p.progressPercent ?? 0}%</span></div></dd></div>
          <div className="organisation-detail-field"><dt>Start date</dt><dd>{formatDate(p.startDate)}</dd></div>
          <div className="organisation-detail-field"><dt>Expected completion</dt><dd>{formatDate(p.expectedCompletionDate)}</dd></div>
          <div className="organisation-detail-field"><dt>Consultant</dt><dd>{p.consultantName || "—"}</dd></div>
          <div className="organisation-detail-field"><dt>Completed</dt><dd>{formatDate(p.completedDate)}</dd></div>
        </dl>
      </section>

      <div className="dashboard-grid" style={{ marginTop: 18 }}>
        <section className="panel module-panel">
          <PanelHeading title="Milestones" subtitle="Key delivery checkpoints." />
          {canWrite && (
            <form className="inline-form wrap-form" onSubmit={addMilestone} style={{ marginBottom: 14 }}>
              <input className="organisation-control" placeholder="Milestone title" value={milestoneTitle} onChange={(e) => setMilestoneTitle(e.target.value)} required />
              <input className="organisation-control" type="date" value={milestoneDue} onChange={(e) => setMilestoneDue(e.target.value)} />
              <button type="submit" className="button button-primary button-small">Add</button>
            </form>
          )}
          {p.milestones?.length ? (
            <div className="compact-list">
              {p.milestones.map((m) => (
                <div className="compact-row" key={m.id}>
                  <div><strong>{m.title}</strong><span>Due {formatDate(m.dueDate)}</span></div>
                  <StatusPill status={m.completedDate ? "completed" : "in_progress"}>{m.completedDate ? "Done" : "Planned"}</StatusPill>
                </div>
              ))}
            </div>
          ) : <EmptyState title="No milestones yet" detail="Milestones will appear here." />}
        </section>

        <section className="panel module-panel">
          <PanelHeading title="Project updates" subtitle="Append-only progress log." />
          {canWrite && (
            <form className="stack-sm" onSubmit={postUpdate} style={{ marginBottom: 14 }}>
              <textarea className="organisation-control organisation-textarea" rows={2} placeholder="Write a progress update…" value={updateBody} onChange={(e) => setUpdateBody(e.target.value)} required />
              <div className="inline-form wrap-form">
                <input className="organisation-control" type="number" min={0} max={100} placeholder="Progress %" value={updateProgress} onChange={(e) => setUpdateProgress(e.target.value)} />
                <label className="checkbox-inline"><input type="checkbox" checked={updateVisible} onChange={(e) => setUpdateVisible(e.target.checked)} /> Visible to client</label>
                <button type="submit" className="button button-primary button-small">Post update</button>
              </div>
            </form>
          )}
          {state.updates.length ? (
            <div className="activity-list">
              {state.updates.map((u) => (
                <div className="activity-row" key={u.id}>
                  <div className="activity-copy">
                    <strong>{u.body}</strong>
                    <span>{u.authorName || "Team"}{u.progressPercent != null ? ` · ${u.progressPercent}%` : ""}{isStaff && !u.visibleToClient ? " · Internal" : ""}</span>
                  </div>
                  <time>{formatDateTime(u.createdAt)}</time>
                </div>
              ))}
            </div>
          ) : <EmptyState title="No updates yet" detail="Progress updates will appear here." />}
        </section>
      </div>

      {canReadDocs && (
        <section className="panel module-panel" style={{ marginTop: 18 }}>
          <PanelHeading
            title="Project documents"
            subtitle="Documents linked to this project."
            actions={canUploadDocs && (
              <button type="button" className="button button-primary button-small" onClick={() => setShowDocUpload((v) => !v)}>
                {showDocUpload ? "Cancel" : "Upload document"}
              </button>
            )}
          />
          {showDocUpload && canUploadDocs && (
            <form className="stack-sm inset-panel" style={{ marginBottom: 14 }} onSubmit={uploadProjectDoc}>
              <div className="form-grid-3">
                <div className="organisation-form-field">
                  <label htmlFor="proj-doc-title">Title (optional)</label>
                  <input id="proj-doc-title" className="organisation-control" maxLength={200} value={docForm.title} onChange={(e) => setDocForm((f) => ({ ...f, title: e.target.value }))} />
                </div>
                <div className="organisation-form-field">
                  <label htmlFor="proj-doc-cat">Category</label>
                  <select id="proj-doc-cat" className="organisation-control" value={docForm.category} onChange={(e) => setDocForm((f) => ({ ...f, category: e.target.value }))}>
                    {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                  </select>
                </div>
                {canReadDeliverables && (
        <section className="panel module-panel" style={{ marginTop: 18 }}>
          <PanelHeading
            title="Project deliverables"
            subtitle="Deliverables linked to this project."
            actions={
              <select
                className="organisation-control"
                aria-label="Filter project deliverables by status"
                value={deliverableStatusFilter}
                onChange={(e) => setDeliverableStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                {DELIVERABLE_STATUSES.map((s) => (
                  <option key={s} value={s}>{label(s)}</option>
                ))}
              </select>
            }
          />
          {deliverablesState.status === "loading" && <PageLoading compact />}
          {deliverablesState.status === "error" && (
            <ErrorPanel message={deliverablesState.error} onRetry={() => setDeliverablesReload((r) => r + 1)} />
          )}
          {deliverablesState.status === "ready" && (deliverablesState.rows.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Deliverable</th>
                    <th>Status</th>
                    <th>Due date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {deliverablesState.rows.map((d) => (
                    <tr key={d.id}>
                      <td className="cell-strong">
                        <button
                          type="button"
                          className="table-link"
                          onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}
                        >
                          {d.title}
                        </button>
                      </td>
                      <td><StatusPill status={d.status} /></td>
                      <td>{formatDate(d.dueDate)}</td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No deliverables for this project"
              detail={deliverableStatusFilter ? "No deliverables match the selected status." : "Deliverables linked to this project will appear here."}
            />
          ))}
        </section>
      )}

      {canViewMembers && (
        <ProjectMembersPanel
          projectId={projectId}
          organisationId={p.organisationId}
          initialMembers={p.clientMembers || []}
          canWrite={canEditMembers}
          canReadOrgUsers={canReadOrgUsers}
          token={token}
          onUpdated={() => setReload((r) => r + 1)}
        />
      )}

      {isStaff && (
                  <div className="organisation-form-field">
                    <label htmlFor="proj-doc-vis">Visibility</label>
                    <select id="proj-doc-vis" className="organisation-control" value={docForm.visibility} onChange={(e) => setDocForm((f) => ({ ...f, visibility: e.target.value }))}>
                      {DOCUMENT_VISIBILITIES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
                    </select>
                  </div>
                )}
              </div>
              <div className="inline-form wrap-form">
                <input type="file" onChange={(e) => setDocForm((f) => ({ ...f, file: e.target.files?.[0] || null }))} required />
                <button type="submit" className="button button-primary button-small" disabled={docUploading}>
                  {docUploading ? "Uploading…" : "Upload"}
                </button>
              </div>
            </form>
          )}
          {docsState.status === "loading" && <PageLoading compact />}
          {docsState.status === "error" && <ErrorPanel message={docsState.error} onRetry={() => setDocsReload((r) => r + 1)} />}
          {docsState.status === "ready" && (docsState.rows.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Category</th>
                    {isStaff && <th>Visibility</th>}
                    <th>Size</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {docsState.rows.map((doc) => (
                    <tr key={doc.id}>
                      <td className="cell-strong">
                        <button type="button" className="table-link" onClick={() => onNavigate(`/documents/${encodeURIComponent(doc.id)}`)}>
                          {doc.title}
                        </button>
                        <div className="cell-sub">{doc.originalFilename}</div>
                      </td>
                      <td>{label(doc.category)}</td>
                      {isStaff && <td><StatusPill status={doc.visibility} /></td>}
                      <td>{formatBytes(doc.sizeBytes)}</td>
                      <td>
                        <div className="button-row" style={{ flexWrap: "nowrap" }}>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            style={{ padding: "6px 8px" }}
                            title="Open document"
                            aria-label={`Open ${doc.title}`}
                            onClick={() => onNavigate(`/documents/${encodeURIComponent(doc.id)}`)}
                          >
                            <EyeIcon size={15} />
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            style={{ padding: "6px 8px" }}
                            title="Download document"
                            aria-label={`Download ${doc.title}`}
                            onClick={() => downloadProjectDoc(doc)}
                          >
                            <DownloadIcon size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="No project documents" detail="Upload a document above to link it to this project." />)}
        </section>
      )}

      {canReadDeliverables && (
        <section className="panel module-panel" style={{ marginTop: 18 }}>
          <PanelHeading
            title="Project deliverables"
            subtitle="Deliverables linked to this project."
            actions={
              <select
                className="organisation-control"
                aria-label="Filter project deliverables by status"
                value={deliverableStatusFilter}
                onChange={(e) => setDeliverableStatusFilter(e.target.value)}
              >
                <option value="">All statuses</option>
                {DELIVERABLE_STATUSES.map((s) => (
                  <option key={s} value={s}>{label(s)}</option>
                ))}
              </select>
            }
          />
          {deliverablesState.status === "loading" && <PageLoading compact />}
          {deliverablesState.status === "error" && (
            <ErrorPanel message={deliverablesState.error} onRetry={() => setDeliverablesReload((r) => r + 1)} />
          )}
          {deliverablesState.status === "ready" && (deliverablesState.rows.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Deliverable</th>
                    <th>Status</th>
                    <th>Due date</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {deliverablesState.rows.map((d) => (
                    <tr key={d.id}>
                      <td className="cell-strong">
                        <button
                          type="button"
                          className="table-link"
                          onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}
                        >
                          {d.title}
                        </button>
                      </td>
                      <td><StatusPill status={d.status} /></td>
                      <td>{formatDate(d.dueDate)}</td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => onNavigate(`/deliverables/${encodeURIComponent(d.id)}`)}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No deliverables for this project"
              detail={deliverableStatusFilter ? "No deliverables match the selected status." : "Deliverables linked to this project will appear here."}
            />
          ))}
        </section>
      )}

      {canViewMembers && (
        <ProjectMembersPanel
          projectId={projectId}
          organisationId={p.organisationId}
          initialMembers={p.clientMembers || []}
          canWrite={canEditMembers}
          canReadOrgUsers={canReadOrgUsers}
          token={token}
          onUpdated={() => setReload((r) => r + 1)}
        />
      )}

      {isStaff && (
        <section className="panel module-panel" style={{ marginTop: 18 }}>
          <PanelHeading title="Internal project tasks" subtitle="Staff-only tasks (hidden from client accounts)." />
          {canWrite && (
            <form className="inline-form wrap-form" onSubmit={addTask} style={{ marginBottom: 14 }}>
              <input className="organisation-control" placeholder="Task title" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} required />
              <input className="organisation-control" type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
              <button type="submit" className="button button-primary button-small">Add task</button>
            </form>
          )}
          {state.tasks.length ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Task</th><th>Status</th><th>Due</th><th>Actions</th></tr></thead>
                <tbody>
                  {state.tasks.map((t) => (
                    <tr key={t.id}>
                      <td className="cell-strong">{t.title}</td>
                      <td><StatusPill status={t.status} /></td>
                      <td>{formatDate(t.dueDate)}</td>
                      <td>
                        {canWrite && (
                          <div className="button-row">
                            <button type="button" className="button button-secondary button-small" onClick={() => toggleTask(t)}>
                              {t.status === "done" ? "Reopen" : "Mark done"}
                            </button>
                            <button type="button" className="button button-danger button-small" onClick={() => deleteTask(t)}>Delete</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="No tasks yet" detail="Add internal tasks to track delivery." />}
        </section>
      )}
    </>
  );
}
