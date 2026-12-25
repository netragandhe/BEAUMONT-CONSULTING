import { useEffect, useState } from "react";
import { apiRequest, label } from "../api";
import { NOTIFICATION_TYPES, SUPPORT_CATEGORIES, SUPPORT_STATUSES, formatDateTime } from "../constants";
import { EmptyState, ErrorPanel, NoticeBanner, PageHeading, PageLoading, PanelHeading, StatusPill } from "./SharedUI";

export function SettingsPage({ user, token, permissions }) {
  const isStaff = user.userType === "staff";
  const canReadSettings = isStaff && permissions.has("settings.read");
  const canWriteSettings = isStaff && permissions.has("settings.write");

  const [settings, setSettings] = useState(null);
  const [prefs, setPrefs] = useState({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const c = new AbortController();
    const calls = [
      apiRequest("/me/preferences", { token, signal: c.signal }).catch(() => ({ data: { notificationEmail: {} } })),
    ];
    if (canReadSettings) {
      calls.push(apiRequest("/admin/settings", { token, signal: c.signal }).catch(() => ({ data: null })));
    }
    Promise.all(calls).then(([pRes, sRes]) => {
      setPrefs(pRes?.data?.notificationEmail || {});
      if (sRes?.data) setSettings(sRes.data);
      setLoading(false);
    });
    return () => c.abort();
  }, [canReadSettings, token]);

  async function savePrefs(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await apiRequest("/me/preferences", {
        token,
        method: "PATCH",
        body: { notificationEmail: prefs },
      });
      setNotice("Notification preferences saved.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function saveSettings(e) {
    e.preventDefault();
    if (!settings) return;
    setError("");
    setNotice("");
    try {
      await apiRequest("/admin/settings", {
        token,
        method: "PATCH",
        body: {
          portalName: settings.portalName,
          supportEmail: settings.supportEmail,
        },
      });
      setNotice("Portal settings updated.");
    } catch (err) {
      setError(err.message);
    }
  }

  if (loading) return <PageLoading />;

  return (
    <>
      <PageHeading eyebrow="PREFERENCES" title="Settings" subtitle="Manage notification preferences and portal configuration." />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <PanelHeading title="Email notification preferences" subtitle="Choose which events send you email alerts." />
        <form className="stack-sm" onSubmit={savePrefs}>
          <div className="prefs-grid">
            {NOTIFICATION_TYPES.map((type) => (
              <label key={type} className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={prefs[type] !== false}
                  onChange={(e) => setPrefs((cur) => ({ ...cur, [type]: e.target.checked }))}
                />
                {label(type.replaceAll(".", " "))}
              </label>
            ))}
          </div>
          <button type="submit" className="button button-primary button-small" style={{ alignSelf: "flex-start" }}>Save preferences</button>
        </form>
      </section>

      {canReadSettings && settings && (
        <section className="panel module-panel" style={{ marginTop: 18 }}>
          <PanelHeading title="Portal settings" subtitle="Global Beaumont Consulting & Training configuration." />
          <form className="stack-sm" onSubmit={saveSettings}>
            <div className="form-grid-2">
              <div className="organisation-form-field">
                <label htmlFor="set-portal-name">Portal name</label>
                <input
                  id="set-portal-name"
                  className="organisation-control"
                  value={settings.portalName || ""}
                  disabled={!canWriteSettings}
                  onChange={(e) => setSettings((s) => ({ ...s, portalName: e.target.value }))}
                />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="set-support-email">Support email</label>
                <input
                  id="set-support-email"
                  type="email"
                  className="organisation-control"
                  value={settings.supportEmail || ""}
                  disabled={!canWriteSettings}
                  onChange={(e) => setSettings((s) => ({ ...s, supportEmail: e.target.value }))}
                />
              </div>
            </div>
            {canWriteSettings && (
              <button type="submit" className="button button-primary button-small" style={{ alignSelf: "flex-start" }}>Save portal settings</button>
            )}
          </form>
        </section>
      )}
    </>
  );
}

export function SupportPage({ user, token, permissions, requestId = null, onNavigate = null }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff ? permissions.has("support.write") : permissions.has("client.support.write");
  const prefix = isStaff ? "/admin" : "/client";

  const [articles, setArticles] = useState([]);
  const [requests, setRequests] = useState([]);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState({ subject: "", category: "general", body: "" });
  const [replyBody, setReplyBody] = useState("");
  const [statusUpdate, setStatusUpdate] = useState("open");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const c = new AbortController();
    const calls = [
      apiRequest(`${prefix}/support/requests?page=1&pageSize=50`, { token, signal: c.signal }),
    ];
    if (!isStaff) calls.push(apiRequest("/client/help/articles", { token, signal: c.signal }).catch(() => ({ data: [] })));
    Promise.all(calls)
      .then(([rRes, aRes]) => {
        setRequests(rRes?.data || []);
        if (aRes?.data) setArticles(aRes.data);
        setLoading(false);
      })
      .catch((err) => { if (!c.signal.aborted) { setError(err.message); setLoading(false); } });
    return () => c.abort();
  }, [isStaff, prefix, reload, token]);

  useEffect(() => {
    if (!requestId) return undefined;
    const c = new AbortController();
    apiRequest(`${prefix}/support/requests/${encodeURIComponent(requestId)}`, { token, signal: c.signal })
      .then((res) => {
        if (!c.signal.aborted && res?.data) {
          setSelected(res.data);
          setStatusUpdate(res.data.status);
        }
      })
      .catch((err) => {
        if (!c.signal.aborted) setError(err.message);
      });
    return () => c.abort();
  }, [prefix, requestId, token]);

  async function openRequest(id) {
    setError("");
    try {
      const res = await apiRequest(`${prefix}/support/requests/${encodeURIComponent(id)}`, { token });
      setSelected(res.data);
      setStatusUpdate(res.data.status);
    } catch (err) {
      setError(err.message);
    }
  }

  async function submitRequest(e) {
    e.preventDefault();
    setError("");
    try {
      await apiRequest("/client/support/requests", {
        token,
        method: "POST",
        body: { subject: form.subject.trim(), category: form.category, body: form.body.trim() },
      });
      setForm({ subject: "", category: "general", body: "" });
      setNotice("Support request submitted.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function sendReply(e) {
    e.preventDefault();
    if (!selected) return;
    setError("");
    try {
      await apiRequest(`${prefix}/support/requests/${encodeURIComponent(selected.id)}/replies`, {
        token,
        method: "POST",
        body: { body: replyBody.trim() },
      });
      setReplyBody("");
      await openRequest(selected.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function updateStatus() {
    if (!selected) return;
    setError("");
    try {
      await apiRequest(`/admin/support/requests/${encodeURIComponent(selected.id)}`, {
        token,
        method: "PATCH",
        body: { status: statusUpdate },
      });
      setNotice("Ticket status updated.");
      await openRequest(selected.id);
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHeading eyebrow="HELP CENTER" title="Support" subtitle="Browse help articles and manage support requests." />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {!isStaff && canWrite && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title="Submit a support request" />
          <form className="stack-sm" onSubmit={submitRequest}>
            <div className="form-grid-2">
              <div className="organisation-form-field">
                <label htmlFor="sup-subject">Subject *</label>
                <input id="sup-subject" className="organisation-control" value={form.subject} onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))} required />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="sup-cat">Category</label>
                <select id="sup-cat" className="organisation-control" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  {SUPPORT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                </select>
              </div>
            </div>
            <div className="organisation-form-field">
              <label htmlFor="sup-body">Details *</label>
              <textarea id="sup-body" rows={3} className="organisation-control organisation-textarea" value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} required />
            </div>
            <button type="submit" className="button button-primary button-small" style={{ alignSelf: "flex-start" }}>Submit request</button>
          </form>
        </section>
      )}

      {selected && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading
            title={selected.subject}
            subtitle={`${label(selected.category)} · ${formatDateTime(selected.createdAt)}`}
            actions={<button type="button" className="button button-secondary button-small" onClick={() => { setSelected(null); if (onNavigate && requestId) onNavigate("/support"); }}>Close</button>}
          />
          <p>{selected.body}</p>
          {isStaff && canWrite && (
            <div className="inline-form" style={{ marginBottom: 12 }}>
              <select className="organisation-control" value={statusUpdate} onChange={(e) => setStatusUpdate(e.target.value)}>
                {SUPPORT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </select>
              <button type="button" className="button button-secondary button-small" onClick={updateStatus}>Update status</button>
            </div>
          )}
          <div className="activity-list">
            {(selected.replies || []).map((r) => (
              <div className="activity-row" key={r.id}>
                <div className="activity-copy"><strong>{r.body}</strong><span>{r.authorName || "User"}</span></div>
                <time>{formatDateTime(r.createdAt)}</time>
              </div>
            ))}
          </div>
          {canWrite && (
            <form className="stack-sm" onSubmit={sendReply} style={{ marginTop: 12 }}>
              <textarea className="organisation-control organisation-textarea" rows={2} placeholder="Write a reply…" value={replyBody} onChange={(e) => setReplyBody(e.target.value)} required />
              <button type="submit" className="button button-primary button-small" style={{ alignSelf: "flex-start" }}>Post reply</button>
            </form>
          )}
        </section>
      )}

      <section className="panel table-panel" style={{ marginBottom: 18 }}>
        <PanelHeading title="Support requests" />
        {loading ? <PageLoading compact /> : requests.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Subject</th><th>Category</th><th>Status</th><th>Updated</th><th>Action</th></tr></thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td className="cell-strong">{r.subject}</td>
                    <td>{label(r.category)}</td>
                    <td><StatusPill status={r.status} /></td>
                    <td>{formatDateTime(r.updatedAt || r.createdAt)}</td>
                    <td><button type="button" className="button button-secondary button-small" onClick={() => openRequest(r.id)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No support requests" detail="Tickets will appear here when created." />}
      </section>

      {!isStaff && articles.length > 0 && (
        <section className="panel module-panel">
          <PanelHeading title="Help articles" />
          <div className="stack-sm">
            {articles.map((art) => (
              <div className="panel inset-panel" key={art.id || art.title}>
                <strong>{art.title}</strong>
                <p className="muted" style={{ marginTop: 4 }}>{art.summary || art.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

export function AuditLogsPage({ token }) {
  const [actionFilter, setActionFilter] = useState("");
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    const q = new URLSearchParams({ page: "1", pageSize: "50" });
    if (actionFilter.trim()) q.set("action", actionFilter.trim());
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/admin/audit-logs?${q.toString()}`, { token, signal: c.signal })
      .then((res) => setState({ status: "ready", rows: res?.data || [], error: "" }))
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", rows: [], error: err.message }); });
    return () => c.abort();
  }, [actionFilter, reload, token]);

  return (
    <>
      <PageHeading eyebrow="COMPLIANCE" title="Audit logs" subtitle="Append-only security and document activity trail." />
      <section className="panel table-panel">
        <div className="organisation-toolbar module-toolbar">
          <input
            className="organisation-control"
            placeholder="Filter by action (e.g. document.uploaded)"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          />
          <button type="button" className="button button-secondary button-small" onClick={() => setReload((r) => r + 1)}>Refresh</button>
        </div>
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (state.rows.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr><th>Time</th><th>Action</th><th>Actor</th><th>Entity</th><th>Details</th></tr></thead>
              <tbody>
                {state.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{formatDateTime(row.createdAt)}</td>
                    <td className="cell-strong"><code>{row.action}</code></td>
                    <td>{row.actorName || row.actorEmail || "System"}</td>
                    <td>{label(row.entityType || "—")}</td>
                    <td><code className="mono-wrap">{row.metadata ? JSON.stringify(row.metadata) : "—"}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No audit events found" detail="Matching security and document events will appear here." />)}
      </section>
    </>
  );
}
