import { useEffect, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import { MEETING_STATUSES, formatDateTime, toIsoDateTime } from "../constants";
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

export default function MeetingsPage({ user, token, permissions, meetingId = null, onNavigate = null }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff && permissions.has("meeting.write");

  const [orgs, setOrgs] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [upcomingOnly, setUpcomingOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [selected, setSelected] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ organisationId: "", title: "", startsAt: "", endsAt: "", locationOrLink: "", minutes: "" });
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
    if (upcomingOnly) query.set("upcoming", "true");
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/meetings?${query.toString()}`, { token, signal: c.signal })
      .then((res) => setState({ status: "ready", rows: res?.data || [], meta: res?.meta || null, error: "" }))
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", rows: [], meta: null, error: err.message }); });
    return () => c.abort();
  }, [isStaff, page, reload, statusFilter, token, upcomingOnly]);

  useEffect(() => {
    if (!meetingId) return undefined;
    const c = new AbortController();
    apiRequest(`/${isStaff ? "admin" : "client"}/meetings/${encodeURIComponent(meetingId)}`, { token, signal: c.signal })
      .then((res) => {
        if (!c.signal.aborted && res?.data) setSelected(res.data);
      })
      .catch((err) => {
        if (!c.signal.aborted) setError(err.message);
      });
    return () => c.abort();
  }, [isStaff, meetingId, token]);

  async function createMeeting(event) {
    event.preventDefault();
    setError("");
    const startsIso = toIsoDateTime(form.startsAt);
    const endsIso = form.endsAt ? toIsoDateTime(form.endsAt) : null;
    if (!startsIso) {
      setError("Please select a valid start date and time.");
      return;
    }
    try {
      await apiRequest(`/admin/organisations/${encodeURIComponent(form.organisationId)}/meetings`, {
        token,
        method: "POST",
        body: {
          title: form.title.trim(),
          startsAt: startsIso,
          endsAt: endsIso,
          locationOrLink: form.locationOrLink.trim() || null,
          minutes: form.minutes.trim() || null,
        },
      });
      setShowCreate(false);
      setForm((f) => ({ ...f, title: "", startsAt: "", endsAt: "", locationOrLink: "", minutes: "" }));
      setNotice("Meeting scheduled.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function openDetail(id) {
    setError("");
    try {
      const res = await apiRequest(`/${isStaff ? "admin" : "client"}/meetings/${encodeURIComponent(id)}`, { token });
      setSelected(res.data);
    } catch (err) {
      setError(err.message);
    }
  }

  async function cancelMeeting(meeting) {
    if (!window.confirm(`Cancel meeting "${meeting.title}"?`)) return;
    setError("");
    try {
      await apiRequest(`/admin/meetings/${encodeURIComponent(meeting.id)}/cancel`, { token, method: "POST" });
      setNotice("Meeting cancelled.");
      setSelected(null);
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="SCHEDULE"
        title="Meetings"
        subtitle="Review upcoming meetings, agendas, minutes, decisions, and attendees."
        actions={canWrite && (
          <button type="button" className="button button-primary" onClick={() => setShowCreate((v) => !v)}>
            {showCreate ? "Cancel" : "Schedule meeting"}
          </button>
        )}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showCreate && canWrite && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title="Schedule meeting" />
          <form className="stack-md" onSubmit={createMeeting}>
            <div className="form-grid-3">
              <div className="organisation-form-field">
                <label htmlFor="mtg-org">Organisation *</label>
                <select id="mtg-org" className="organisation-control" value={form.organisationId} onChange={(e) => setForm((f) => ({ ...f, organisationId: e.target.value }))} required>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="mtg-title">Title *</label>
                <input id="mtg-title" className="organisation-control" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="mtg-loc">Location or meeting link</label>
                <input id="mtg-loc" className="organisation-control" value={form.locationOrLink} onChange={(e) => setForm((f) => ({ ...f, locationOrLink: e.target.value }))} placeholder="https://..." />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="mtg-start">Starts at *</label>
                <input id="mtg-start" type="datetime-local" className="organisation-control" value={form.startsAt} onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))} required />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="mtg-end">Ends at</label>
                <input id="mtg-end" type="datetime-local" className="organisation-control" value={form.endsAt} onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))} />
              </div>
            </div>
            <div className="organisation-form-field">
              <label htmlFor="mtg-min">Minutes / agenda notes</label>
              <textarea id="mtg-min" rows={2} className="organisation-control organisation-textarea" value={form.minutes} onChange={(e) => setForm((f) => ({ ...f, minutes: e.target.value }))} />
            </div>
            <button type="submit" className="button button-primary button-small">Create meeting</button>
          </form>
        </section>
      )}

      {selected && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading
            title={selected.title}
            subtitle={`${formatDateTime(selected.startsAt)}${selected.endsAt ? ` – ${formatDateTime(selected.endsAt)}` : ""}`}
            actions={
              <div className="button-row">
                {canWrite && selected.status !== "cancelled" && (
                  <button type="button" className="button button-danger button-small" onClick={() => cancelMeeting(selected)}>Cancel meeting</button>
                )}
                <button type="button" className="button button-secondary button-small" onClick={() => { setSelected(null); if (onNavigate && meetingId) onNavigate("/meetings"); }}>Close</button>
              </div>
            }
          />
          <dl className="organisation-detail-grid">
            <div className="organisation-detail-field"><dt>Status</dt><dd><StatusPill status={selected.status} /></dd></div>
            <div className="organisation-detail-field"><dt>Location / link</dt><dd>{selected.locationOrLink || "—"}</dd></div>
            <div className="organisation-detail-field"><dt>Follow-up date</dt><dd>{formatDate(selected.followUpDate)}</dd></div>
            <div className="organisation-detail-field"><dt>Attendees</dt><dd>{selected.attendees?.length ? selected.attendees.map((a) => a.fullName || a.userId).join(", ") : "—"}</dd></div>
            <div className="organisation-detail-field organisation-form-field-wide"><dt>Minutes</dt><dd>{selected.minutes || "—"}</dd></div>
            <div className="organisation-detail-field organisation-form-field-wide"><dt>Decisions</dt><dd>{selected.decisions || "—"}</dd></div>
          </dl>
        </section>
      )}

      <section className="panel table-panel">
        <div className="organisation-toolbar module-toolbar">
          <div className="organisation-toolbar-actions">
            <select className="organisation-control" aria-label="Filter by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {MEETING_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
            </select>
            <label className="checkbox-inline">
              <input type="checkbox" checked={upcomingOnly} onChange={(e) => { setUpcomingOnly(e.target.checked); setPage(1); }} />
              Upcoming only
            </label>
          </div>
        </div>
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (state.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Meeting</th>{isStaff && <th>Organisation</th>}<th>Starts</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {state.rows.map((m) => (
                    <tr key={m.id}>
                      <td className="cell-strong">{m.title}</td>
                      {isStaff && <td>{m.organisationName || "—"}</td>}
                      <td>{formatDateTime(m.startsAt)}</td>
                      <td><StatusPill status={m.status} /></td>
                      <td>
                        <button type="button" className="button button-secondary button-small" onClick={() => openDetail(m.id)}>Details</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={state.meta} page={page} onPageChange={setPage} />
          </>
        ) : <EmptyState title="No meetings found" detail="Scheduled meetings will appear here." />)}
      </section>
    </>
  );
}
