import { useEffect, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import { ACTION_STATUSES, CLIENT_ACTION_STATUSES } from "../constants";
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

export default function ActionsPage({ user, token, permissions, actionId = null, onNavigate = null }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff && permissions.has("action.write");
  const canClientUpdate = !isStaff && permissions.has("client.actions.update");

  const [orgs, setOrgs] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ organisationId: "", title: "", description: "", dueDate: "", status: "open" });
  const [editing, setEditing] = useState(null);
  const [editStatus, setEditStatus] = useState("in_progress");
  const [editNotes, setEditNotes] = useState("");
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
    const c = new AbortController();
    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (statusFilter) query.set("status", statusFilter);
    if (overdueOnly) query.set("overdue", "true");
    if (search) query.set("search", search);
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/actions?${query.toString()}`, { token, signal: c.signal })
      .then((res) => setState({ status: "ready", rows: res?.data || [], meta: res?.meta || null, error: "" }))
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", rows: [], meta: null, error: err.message }); });
    return () => c.abort();
  }, [isStaff, overdueOnly, page, reload, search, statusFilter, token]);

  useEffect(() => {
    if (!actionId) return undefined;
    const c = new AbortController();
    apiRequest(`/${isStaff ? "admin" : "client"}/actions/${encodeURIComponent(actionId)}`, { token, signal: c.signal })
      .then((res) => {
        if (!c.signal.aborted && res?.data) {
          const item = res.data;
          setEditing(item);
          const allowed = isStaff ? ACTION_STATUSES : CLIENT_ACTION_STATUSES;
          setEditStatus(allowed.includes(item.status) ? item.status : allowed[0]);
          setEditNotes(item.completionNotes || "");
        }
      })
      .catch((err) => {
        if (!c.signal.aborted) setError(err.message);
      });
    return () => c.abort();
  }, [actionId, isStaff, token]);

  async function createAction(event) {
    event.preventDefault();
    setError("");
    try {
      await apiRequest(`/admin/organisations/${encodeURIComponent(form.organisationId)}/actions`, {
        token,
        method: "POST",
        body: {
          title: form.title.trim(),
          description: form.description.trim() || null,
          dueDate: form.dueDate || null,
          status: form.status,
        },
      });
      setShowCreate(false);
      setForm((f) => ({ ...f, title: "", description: "", dueDate: "" }));
      setNotice("Action created.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveUpdate(event) {
    event.preventDefault();
    if (!editing) return;
    setError("");
    try {
      await apiRequest(`/${isStaff ? "admin" : "client"}/actions/${encodeURIComponent(editing.id)}`, {
        token,
        method: "PATCH",
        body: { status: editStatus, completionNotes: editNotes.trim() || null },
      });
      setEditing(null);
      setNotice("Action updated.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function cancelAction(action) {
    if (!window.confirm(`Cancel action "${action.title}"?`)) return;
    setError("");
    try {
      await apiRequest(`/admin/actions/${encodeURIComponent(action.id)}/cancel`, { token, method: "POST" });
      setNotice("Action cancelled.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  const allowedUpdateStatuses = isStaff ? ACTION_STATUSES : CLIENT_ACTION_STATUSES;

  return (
    <>
      <PageHeading
        eyebrow="FOLLOW-UPS"
        title="Actions"
        subtitle="Track assigned actions, due dates, progress, and completion notes."
        actions={canWrite && (
          <button type="button" className="button button-primary" onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? "Cancel" : "Create action"}
          </button>
        )}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showCreate && canWrite && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title="New action" />
          <form className="stack-md" onSubmit={createAction}>
            <div className="form-grid-3">
              <div className="organisation-form-field">
                <label htmlFor="act-org">Organisation *</label>
                <select id="act-org" className="organisation-control" value={form.organisationId} onChange={(e) => setForm((f) => ({ ...f, organisationId: e.target.value }))} required>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="act-title">Title *</label>
                <input id="act-title" className="organisation-control" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="act-due">Due date</label>
                <input id="act-due" type="date" className="organisation-control" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
              </div>
            </div>
            <div className="organisation-form-field">
              <label htmlFor="act-desc">Description</label>
              <textarea id="act-desc" rows={2} className="organisation-control organisation-textarea" value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            <button type="submit" className="button button-primary button-small">Create action</button>
          </form>
        </section>
      )}

      {editing && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title={`Update: ${editing.title}`} />
          <form className="stack-sm" onSubmit={saveUpdate}>
            <div className="form-grid-2">
              <div className="organisation-form-field">
                <label htmlFor="act-edit-status">Status</label>
                <select id="act-edit-status" className="organisation-control" value={editStatus} onChange={(e) => setEditStatus(e.target.value)}>
                  {allowedUpdateStatuses.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="act-edit-notes">Completion notes</label>
                <input id="act-edit-notes" className="organisation-control" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
              </div>
            </div>
            <div className="button-row">
              <button type="submit" className="button button-primary button-small">Save update</button>
              <button type="button" className="button button-secondary button-small" onClick={() => { setEditing(null); if (onNavigate && actionId) onNavigate("/actions"); }}>Cancel</button>
            </div>
          </form>
        </section>
      )}

      <section className="panel table-panel">
        <div className="organisation-toolbar module-toolbar">
          <form className="organisation-search" onSubmit={(e) => { e.preventDefault(); setSearch(searchText.trim()); setPage(1); }}>
            <input className="organisation-control" type="search" placeholder="Search actions" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
            <button type="submit" className="button button-secondary button-small">Search</button>
          </form>
          <div className="organisation-toolbar-actions">
            <select className="organisation-control" aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {ACTION_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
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
                <thead><tr><th>Action</th>{isStaff && <th>Organisation</th>}<th>Responsible</th><th>Status</th><th>Due</th><th>Controls</th></tr></thead>
                <tbody>
                  {state.rows.map((a) => (
                    <tr key={a.id}>
                      <td className="cell-strong">{a.title}{a.description && <div className="cell-sub">{a.description}</div>}</td>
                      {isStaff && <td>{a.organisationName || "—"}</td>}
                      <td>{a.responsibleUserName || "—"}</td>
                      <td><StatusPill status={a.status} /></td>
                      <td>{formatDate(a.dueDate)}</td>
                      <td>
                        <div className="button-row">
                          {(canWrite || (canClientUpdate && a.status !== "cancelled")) && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() => {
                                setEditing(a);
                                setEditStatus(allowedUpdateStatuses.includes(a.status) ? a.status : allowedUpdateStatuses[0]);
                                setEditNotes(a.completionNotes || "");
                              }}
                            >
                              Update
                            </button>
                          )}
                          {canWrite && a.status !== "cancelled" && (
                            <button type="button" className="button button-danger button-small" onClick={() => cancelAction(a)}>Cancel</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={state.meta} page={page} onPageChange={setPage} />
          </>
        ) : <EmptyState title="No actions found" detail="Assigned actions will appear here." />)}
      </section>
    </>
  );
}
