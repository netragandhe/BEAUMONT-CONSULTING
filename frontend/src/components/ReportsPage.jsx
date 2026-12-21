import { useEffect, useState } from "react";
import { apiDownload, apiRequest, label } from "../api";
import { availableReports } from "../routes";
import { EmptyState, ErrorPanel, NoticeBanner, PageHeading, PageLoading, PanelHeading } from "./SharedUI";

export default function ReportsPage({ user, token, permissions }) {
  const isStaff = user.userType === "staff";
  const reports = availableReports(isStaff, permissions);
  const [selectedType, setSelectedType] = useState(reports[0]?.type || "");
  const [orgs, setOrgs] = useState([]);
  const [orgId, setOrgId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [state, setState] = useState({ status: "idle", rows: [], meta: null, error: "" });
  const [downloading, setDownloading] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isStaff) return undefined;
    const c = new AbortController();
    apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: c.signal })
      .then((res) => setOrgs(res?.data || []))
      .catch(() => {});
    return () => c.abort();
  }, [isStaff, token]);

  function buildQuery(format = "json") {
    const q = new URLSearchParams({ format });
    if (format === "json") { q.set("page", "1"); q.set("pageSize", "50"); }
    if (isStaff && orgId) q.set("organisationId", orgId);
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    return q.toString();
  }

  async function runReport() {
    if (!selectedType) return;
    setState({ status: "loading", rows: [], meta: null, error: "" });
    setError("");
    try {
      const res = await apiRequest(
        `/${isStaff ? "admin" : "client"}/reports/${encodeURIComponent(selectedType)}?${buildQuery("json")}`,
        { token },
      );
      const rows = Array.isArray(res?.data) ? res.data : (Array.isArray(res?.rows) ? res.rows : []);
      setState({ status: "ready", rows, meta: res?.meta || null, error: "" });
    } catch (err) {
      setState({ status: "error", rows: [], meta: null, error: err.message });
    }
  }

  async function exportReport(format) {
    if (!selectedType) return;
    setDownloading(format);
    setError("");
    setNotice("");
    try {
      const info = await apiDownload(
        `/${isStaff ? "admin" : "client"}/reports/${encodeURIComponent(selectedType)}?${buildQuery(format)}`,
        { token, fallbackFilename: `${selectedType}.${format}` },
      );
      setNotice(`Exported ${info.filename}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading("");
    }
  }

  const columns = state.rows.length ? Object.keys(state.rows[0]).slice(0, 8) : [];

  return (
    <>
      <PageHeading
        eyebrow="ANALYTICS"
        title="Reports"
        subtitle="Generate live reports from backend data and export securely as CSV, Excel, or PDF."
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel" style={{ marginBottom: 18 }}>
        <PanelHeading title="Configure report" />
        <div className="form-grid-4">
          <div className="organisation-form-field">
            <label htmlFor="rep-type">Report type</label>
            <select id="rep-type" className="organisation-control" value={selectedType} onChange={(e) => setSelectedType(e.target.value)}>
              {reports.map((r) => <option key={r.type} value={r.type}>{r.title}</option>)}
            </select>
          </div>
          {isStaff && (
            <div className="organisation-form-field">
              <label htmlFor="rep-org">Organisation</label>
              <select id="rep-org" className="organisation-control" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
                <option value="">All accessible</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
          )}
          <div className="organisation-form-field">
            <label htmlFor="rep-from">From date</label>
            <input id="rep-from" type="date" className="organisation-control" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="organisation-form-field">
            <label htmlFor="rep-to">To date</label>
            <input id="rep-to" type="date" className="organisation-control" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="button-row" style={{ marginTop: 14 }}>
          <button type="button" className="button button-primary button-small" onClick={runReport}>Run report</button>
          <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => exportReport("csv")}>
            {downloading === "csv" ? "Exporting…" : "Export CSV"}
          </button>
          <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => exportReport("xlsx")}>
            {downloading === "xlsx" ? "Exporting…" : "Export Excel"}
          </button>
          <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => exportReport("pdf")}>
            {downloading === "pdf" ? "Exporting…" : "Export PDF"}
          </button>
        </div>
      </section>

      <section className="panel table-panel">
        {state.status === "idle" && <EmptyState title="Choose filters and run a report" detail="Live data will be loaded from the backend API." />}
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={runReport} />}
        {state.status === "ready" && (state.rows.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr>{columns.map((col) => <th key={col}>{label(col)}</th>)}</tr></thead>
              <tbody>
                {state.rows.map((row, idx) => (
                  <tr key={row.id || idx}>
                    {columns.map((col) => <td key={col}>{row[col] == null ? "—" : String(row[col])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title="No rows matched your filters" detail="Try broadening the date range or organisation selection." />)}
      </section>
    </>
  );
}
