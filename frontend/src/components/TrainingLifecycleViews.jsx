import { useEffect, useMemo, useState } from "react";
import { apiDownload, apiRequest, formatDate, label } from "../api";
import { CERTIFICATE_LIFECYCLE_STATUSES, formatDateTime } from "../constants";
import {
  certStatusLabel,
  certStatusTone,
  formatExpiryCountdown,
  sortComplianceCertificates,
} from "../trainingRecordsUtils";
import { AwardIcon, CloseIcon, DownloadIcon, ShieldCheckIcon } from "./Icons";
import {
  EmptyState,
  ErrorPanel,
  PageLoading,
  Pagination,
  PanelHeading,
  StatGrid,
  StatusPill,
} from "./SharedUI";

export function LearnerRenewalsPanel({ renewals = [], loading = false, error = "", token, onNavigate, onError, onNotice }) {
  const [downloadingId, setDownloadingId] = useState("");

  async function downloadCert(cert) {
    setDownloadingId(cert.id);
    if (onError) onError("");
    if (onNotice) onNotice("");
    try {
      const info = await apiDownload(`/client/training/certificates/${encodeURIComponent(cert.id)}/download`, {
        token,
        fallbackFilename: `certificate-${cert.certificateNumber || cert.id}.pdf`,
      });
      if (onNotice) onNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      if (onError) onError(err.message);
    } finally {
      setDownloadingId("");
    }
  }

  return (
    <section className="panel module-panel training-filter-bar">
      <PanelHeading
        title="Renewal reminders"
        subtitle="Real certificates that are expiring soon or expired and require renewal."
      />
      {loading && <PageLoading compact message="Checking renewals…" />}
      {!loading && error && <ErrorPanel message={error} />}
      {!loading && !error && (renewals.length ? (
        <div className="compact-list">
          {renewals.map((cert) => (
            <div className="compact-row training-booking-row" key={cert.id}>
              <span className="file-mark" aria-hidden="true"><AwardIcon size={16} /></span>
              <div>
                <strong>{cert.courseTitle || "Training course"}</strong>
                <span>
                  <code>{cert.certificateNumber}</code> · {formatExpiryCountdown(cert.daysUntilExpiry, cert.expiresOn)}
                </span>
              </div>
              <div className="button-row">
                <StatusPill status={certStatusTone(cert.status)}>{certStatusLabel(cert.status)}</StatusPill>
                {cert.courseId && onNavigate && (
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    onClick={() => onNavigate(`/training/courses/${encodeURIComponent(cert.courseId)}`)}
                  >
                    Open course
                  </button>
                )}
                {cert.status !== "revoked" && (
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    disabled={downloadingId === cert.id}
                    onClick={() => downloadCert(cert)}
                  >
                    <DownloadIcon size={14} /> {downloadingId === cert.id ? "Downloading…" : "PDF"}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No renewals due"
          detail="Certificates expiring soon or past expiry will appear here automatically."
        />
      ))}
    </section>
  );
}

export function LearnerQuizHistoryPanel({ token, onNavigate }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`/client/training/my-quiz-attempts?page=${page}&pageSize=20`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", rows: Array.isArray(res?.data) ? res.data : [], meta: res?.meta || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [page, reload, token]);

  return (
    <section className="panel table-panel" style={{ marginTop: 18 }}>
      <PanelHeading
        title="Quiz attempts & results"
        subtitle="Your server-graded online quiz attempts across all accessible courses."
      />
      {state.status === "loading" && <PageLoading compact message="Loading quiz attempts…" />}
      {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
      {state.status === "ready" && (state.rows.length ? (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Quiz</th>
                  <th>Course</th>
                  <th>#</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((att) => (
                  <tr key={att.id}>
                    <td className="cell-strong">{att.quizTitle || "Quiz"}</td>
                    <td>{att.courseTitle || "—"}</td>
                    <td>{att.attemptNumber}</td>
                    <td>
                      <StatusPill status={att.passed === true ? "completed" : att.passed === false ? "on_hold" : att.status}>
                        {att.passed === true ? "Passed" : att.passed === false ? "Not passed" : label(att.status)}
                      </StatusPill>
                    </td>
                    <td>{att.resultsHidden ? "Hidden" : att.percentage != null ? `${att.percentage}%` : "—"}</td>
                    <td>{att.submittedAt ? formatDateTime(att.submittedAt) : formatDateTime(att.startedAt)}</td>
                    <td>
                      {att.quizId && onNavigate ? (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => onNavigate(`/training/quizzes/${encodeURIComponent(att.quizId)}`)}
                        >
                          {att.status === "in_progress" ? "Resume" : "Open quiz"}
                        </button>
                      ) : "—"}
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
          title="No quiz attempts yet"
          detail="Start a quiz inside any course to track your attempts and results here."
        />
      ))}
    </section>
  );
}

function RevokeCertificateModal({ cert, token, onRevoked, onClose }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function handleKey(event) {
      if (event.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, saving]);

  async function submit(e) {
    e.preventDefault();
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError("Please enter a revocation reason (at least 3 characters).");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await apiRequest(`/admin/certificates/${encodeURIComponent(cert.id)}/revoke`, {
        token,
        method: "POST",
        body: { reason: trimmed },
      });
      onRevoked();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="revoke-cert-title">
        <div className="confirm-dialog-header">
          <h3 id="revoke-cert-title">Revoke certificate</h3>
          <button type="button" className="confirm-close-btn" aria-label="Close dialog" disabled={saving} onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <p className="confirm-dialog-body">
          Revoke <code>{cert.certificateNumber}</code> for <strong>{cert.holderName || "learner"}</strong>? Pending renewal reminders for this certificate will be cancelled.
        </p>
        {error && <div className="alert alert-error module-notice" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        <form className="course-edit-form" onSubmit={submit}>
          <div className="organisation-form-field">
            <label htmlFor="revoke-reason">Reason *</label>
            <textarea
              id="revoke-reason"
              className="organisation-control organisation-textarea"
              rows={3}
              autoFocus
              minLength={3}
              maxLength={500}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this certificate is being revoked…"
            />
          </div>
          <div className="confirm-dialog-actions">
            <button type="button" className="button button-secondary button-small" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="submit" className="button button-danger-solid button-small" disabled={saving}>
              {saving ? "Revoking…" : "Revoke certificate"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CertificateDetailModal({
  certificateId,
  initialCert = null,
  isStaff,
  canDownloadLearnerPdf = false,
  token,
  onClose,
}) {
  const [state, setState] = useState({ status: "loading", data: initialCert, error: "" });
  const [history, setHistory] = useState([]);
  const [downloading, setDownloading] = useState(false);
  const [dlError, setDlError] = useState("");

  useEffect(() => {
    function handleKey(event) {
      if (event.key === "Escape" && !downloading) onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [downloading, onClose]);

  useEffect(() => {
    const controller = new AbortController();
    const detailPath = isStaff
      ? `/admin/certificates/${encodeURIComponent(certificateId)}`
      : `/client/training/certificates/${encodeURIComponent(certificateId)}`;
    apiRequest(detailPath, { token, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const data = res?.data || initialCert;
        setState({ status: "ready", data, error: "" });
        if (!isStaff && data?.courseId) {
          apiRequest(`/client/training/courses/${encodeURIComponent(data.courseId)}/certificate-history`, {
            token,
            signal: controller.signal,
          })
            .then((hRes) => {
              if (!controller.signal.aborted && Array.isArray(hRes?.data)) setHistory(hRes.data);
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: initialCert, error: err.message });
        }
      });
    return () => controller.abort();
  }, [certificateId, initialCert, isStaff, token]);

  async function handleDownload() {
    if (!cert || downloading) return;
    setDownloading(true);
    setDlError("");
    try {
      await apiDownload(`/client/training/certificates/${encodeURIComponent(cert.id)}/download`, {
        token,
        fallbackFilename: `certificate-${cert.certificateNumber || cert.id}.pdf`,
      });
    } catch (err) {
      setDlError(err.message);
    } finally {
      setDownloading(false);
    }
  }

  const cert = state.data;

  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !downloading) onClose();
      }}
    >
      <div className="confirm-dialog course-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="cert-detail-title">
        <div className="confirm-dialog-header">
          <h3 id="cert-detail-title">Certificate details</h3>
          <button type="button" className="confirm-close-btn" aria-label="Close dialog" disabled={downloading} onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        {state.status === "loading" && !cert && <PageLoading compact message="Loading certificate details…" />}
        {state.status === "error" && <div className="alert alert-error module-notice" role="alert" style={{ marginTop: 12 }}>{state.error}</div>}
        {dlError && <div className="alert alert-error module-notice" role="alert" style={{ marginTop: 12 }}>{dlError}</div>}

        {cert && (
          <div className="stack-sm" style={{ marginTop: 14 }}>
            <div className="lms-result-summary">
              <StatusPill status={certStatusTone(cert.status)}>{certStatusLabel(cert.status)}</StatusPill>
              <code>{cert.certificateNumber || "—"}</code>
            </div>

            <dl className="organisation-detail-grid" style={{ marginTop: 6 }}>
              <div className="organisation-detail-field"><dt>Holder</dt><dd>{cert.holderName || cert.attendeeName || "—"}</dd></div>
              <div className="organisation-detail-field"><dt>Course</dt><dd>{cert.courseTitle || "—"}</dd></div>
              <div className="organisation-detail-field"><dt>Source</dt><dd>{label(cert.source || "session")}</dd></div>
              <div className="organisation-detail-field"><dt>Issued</dt><dd>{formatDate(cert.issuedAt)}</dd></div>
              <div className="organisation-detail-field"><dt>Completed</dt><dd>{cert.completedAt ? formatDate(cert.completedAt) : "—"}</dd></div>
              <div className="organisation-detail-field"><dt>Expiry</dt><dd>{formatExpiryCountdown(cert.daysUntilExpiry, cert.expiresOn)}</dd></div>
              {cert.revokeReason && (
                <div className="organisation-detail-field organisation-form-field-wide"><dt>Revocation reason</dt><dd>{cert.revokeReason}</dd></div>
              )}
              {cert.verificationCode && (
                <div className="organisation-detail-field organisation-form-field-wide">
                  <dt>Verification code</dt>
                  <dd>
                    <code>{cert.verificationCode}</code>{" "}
                    <a
                      href={`/verify-certificate/${encodeURIComponent(cert.verificationCode)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-link-button"
                    >
                      Open public verification
                    </a>
                  </dd>
                </div>
              )}
            </dl>

            {history.length > 1 && (
              <div style={{ marginTop: 8 }}>
                <strong>Course certificate history</strong>
                <div className="compact-list" style={{ marginTop: 6 }}>
                  {history.map((h) => (
                    <div className="compact-row" key={h.id}>
                      <div>
                        <strong><code>{h.certificateNumber}</code></strong>
                        <span>Issued {formatDate(h.issuedAt)} · {h.expiresOn || "No expiry"}</span>
                      </div>
                      <StatusPill status={certStatusTone(h.status)}>{certStatusLabel(h.status)}</StatusPill>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isStaff && (
              <p className="muted" style={{ fontSize: "var(--text-xs)", margin: "6px 0 0" }}>
                Note: Staff-side generated PDF download is not exposed by the backend yet (only learner download exists); use CSV/Excel/PDF exports for registers.
              </p>
            )}
          </div>
        )}

        <div className="confirm-dialog-actions">
          {!isStaff && canDownloadLearnerPdf && cert && cert.status !== "revoked" && (
            <button type="button" className="button button-primary button-small" disabled={downloading} onClick={handleDownload}>
              <DownloadIcon size={14} /> {downloading ? "Downloading…" : "Download PDF"}
            </button>
          )}
          <button type="button" className="button button-secondary button-small" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export function CertificateCompliancePanel({
  token,
  isStaff,
  canRevoke = false,
  hasTrainingReport = false,
  orgs = [],
  courses = [],
  onNotice,
  onError,
}) {
  const basePath = isStaff ? "/admin/training-compliance" : "/client/training/compliance";
  const [orgFilter, setOrgFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [expiryFrom, setExpiryFrom] = useState("");
  const [expiryTo, setExpiryTo] = useState("");
  const [sortBy, setSortBy] = useState("expiry_asc");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [exporting, setExporting] = useState("");
  const [summaryState, setSummaryState] = useState({ status: "loading", data: null, error: "" });
  const [listState, setListState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [revokingCert, setRevokingCert] = useState(null);
  const [detailCert, setDetailCert] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const q = new URLSearchParams();
    if (isStaff && orgFilter) q.set("organisationId", orgFilter);
    if (courseFilter) q.set("courseId", courseFilter);
    const qs = q.toString() ? `?${q.toString()}` : "";

    setSummaryState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`${basePath}/summary${qs}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setSummaryState({ status: "ready", data: res?.data || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setSummaryState({ status: "error", data: null, error: err.message });
        }
      });

    return () => controller.abort();
  }, [basePath, courseFilter, isStaff, orgFilter, reload, token]);

  useEffect(() => {
    const controller = new AbortController();
    const q = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (isStaff && orgFilter) q.set("organisationId", orgFilter);
    if (courseFilter) q.set("courseId", courseFilter);
    if (statusFilter) q.set("status", statusFilter);
    if (expiryFrom) q.set("expiryFrom", expiryFrom);
    if (expiryTo) q.set("expiryTo", expiryTo);

    setListState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`${basePath}/certificates?${q.toString()}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setListState({ status: "ready", rows: Array.isArray(res?.data) ? res.data : [], meta: res?.meta || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setListState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });

    return () => controller.abort();
  }, [basePath, courseFilter, expiryFrom, expiryTo, isStaff, orgFilter, page, reload, statusFilter, token]);

  const totals = summaryState.data?.totals || null;
  const sortedRows = useMemo(
    () => sortComplianceCertificates(listState.rows, sortBy),
    [listState.rows, sortBy],
  );
  const hasActiveFilters = Boolean(orgFilter || courseFilter || statusFilter || expiryFrom || expiryTo);

  async function handleExport(format) {
    setExporting(format);
    if (onError) onError("");
    if (onNotice) onNotice("");
    try {
      const q = new URLSearchParams({ format });
      if (isStaff && orgFilter) q.set("organisationId", orgFilter);
      const info = await apiDownload(
        `/${isStaff ? "admin" : "client"}/reports/training-certificates?${q.toString()}`,
        { token, fallbackFilename: `training-certificates.${format}` },
      );
      if (onNotice) onNotice(`Exported ${info.filename}.`);
    } catch (err) {
      if (onError) onError(err.message);
    } finally {
      setExporting("");
    }
  }

  return (
    <div className="compliance-section">
      {summaryState.status === "loading" && <PageLoading compact message="Loading certificate compliance summary…" />}
      {summaryState.status === "error" && (
        <ErrorPanel message={summaryState.error} onRetry={() => setReload((r) => r + 1)} />
      )}
      {summaryState.status === "ready" && totals && (
        <>
          <StatGrid
            stats={[
              { label: "Valid certificates", value: totals.active ?? 0, note: `As of ${summaryState.data.asOf}`, tone: "green" },
              { label: "Expiring soon", value: totals.expiringSoon ?? 0, note: `Next ${summaryState.data.expiringSoonDays} days`, tone: "amber" },
              { label: "Expired", value: totals.expired ?? 0, note: `${totals.outstandingRenewals ?? 0} total renewals due`, tone: "violet" },
              { label: "Revoked / superseded", value: (totals.revoked ?? 0) + (totals.superseded ?? 0), note: `${totals.revoked ?? 0} revoked · ${totals.superseded ?? 0} superseded`, tone: "blue" },
            ]}
          />

          {(summaryState.data.byCourse || []).length > 0 && (
            <section className="panel table-panel" style={{ marginTop: 18 }}>
              <PanelHeading title="Compliance by course" subtitle="Server-aggregated certificate statuses per course." />
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>Course</th><th>Valid</th><th>Expiring soon</th><th>Expired</th><th>Renewals due</th><th>Revoked</th><th>Superseded</th></tr>
                  </thead>
                  <tbody>
                    {summaryState.data.byCourse.map((row) => (
                      <tr key={row.courseId || row.courseTitle || "unknown"}>
                        <td className="cell-strong">{row.courseTitle || "Unlinked course"}</td>
                        <td>{row.active}</td>
                        <td>{row.expiringSoon}</td>
                        <td>{row.expired}</td>
                        <td><strong>{(row.expiringSoon || 0) + (row.expired || 0)}</strong></td>
                        <td>{row.revoked}</td>
                        <td>{row.superseded}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}

      <section className="panel module-panel" style={{ marginTop: 18 }}>
        <PanelHeading
          title="Certificate lifecycle register"
          subtitle="Real server-filtered certificate records with expiry countdown, detail inspection, and revocation status."
          actions={
            hasTrainingReport ? (
              <div className="button-row">
                <button type="button" className="button button-secondary button-small" disabled={Boolean(exporting)} onClick={() => handleExport("csv")}>
                  <DownloadIcon size={14} /> {exporting === "csv" ? "Exporting…" : "CSV"}
                </button>
                <button type="button" className="button button-secondary button-small" disabled={Boolean(exporting)} onClick={() => handleExport("xlsx")}>
                  <DownloadIcon size={14} /> {exporting === "xlsx" ? "Exporting…" : "Excel"}
                </button>
                <button type="button" className="button button-secondary button-small" disabled={Boolean(exporting)} onClick={() => handleExport("pdf")}>
                  <DownloadIcon size={14} /> {exporting === "pdf" ? "Exporting…" : "PDF"}
                </button>
              </div>
            ) : null
          }
        />
        <div className="training-filters" style={{ marginBottom: 14 }}>
          {isStaff && (
            <select className="organisation-control" aria-label="Filter compliance by organisation" value={orgFilter} onChange={(e) => { setOrgFilter(e.target.value); setPage(1); }}>
              <option value="">All accessible organisations</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <select className="organisation-control" aria-label="Filter compliance by course" value={courseFilter} onChange={(e) => { setCourseFilter(e.target.value); setPage(1); }}>
            <option value="">All courses</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <select className="organisation-control" aria-label="Filter compliance by status" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            {CERTIFICATE_LIFECYCLE_STATUSES.map((s) => <option key={s} value={s}>{certStatusLabel(s)}</option>)}
          </select>
          <select className="organisation-control" aria-label="Sort certificates" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="expiry_asc">Expiry (soonest first)</option>
            <option value="expiry_desc">Expiry (latest first)</option>
            <option value="issued_desc">Issued (newest first)</option>
            <option value="holder_asc">Holder (A–Z)</option>
            <option value="course_asc">Course (A–Z)</option>
            <option value="status_asc">Status</option>
          </select>
          <input className="organisation-control" type="date" aria-label="Expiry from" value={expiryFrom} onChange={(e) => { setExpiryFrom(e.target.value); setPage(1); }} />
          <input className="organisation-control" type="date" aria-label="Expiry to" value={expiryTo} onChange={(e) => { setExpiryTo(e.target.value); setPage(1); }} />
          {hasActiveFilters && (
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => { setOrgFilter(""); setCourseFilter(""); setStatusFilter(""); setExpiryFrom(""); setExpiryTo(""); setPage(1); }}
            >
              Clear
            </button>
          )}
        </div>

        {listState.status === "loading" && <PageLoading compact message="Loading certificate register…" />}
        {listState.status === "error" && <ErrorPanel message={listState.error} onRetry={() => setReload((r) => r + 1)} />}
        {listState.status === "ready" && (sortedRows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Certificate</th>
                    <th>Holder</th>
                    {isStaff && <th>Organisation</th>}
                    <th>Course</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Expiry</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedRows.map((cert) => (
                    <tr key={cert.id}>
                      <td className="cell-strong"><code>{cert.certificateNumber}</code></td>
                      <td>{cert.holderName || "—"}</td>
                      {isStaff && <td>{cert.organisationName || "—"}</td>}
                      <td>{cert.courseTitle || "—"}</td>
                      <td>{label(cert.source || "session")}</td>
                      <td>
                        <StatusPill status={certStatusTone(cert.status)}>{certStatusLabel(cert.status)}</StatusPill>
                        {cert.revokeReason && <div className="cell-sub">{cert.revokeReason}</div>}
                      </td>
                      <td>{formatExpiryCountdown(cert.daysUntilExpiry, cert.expiresOn)}</td>
                      <td>
                        <div className="button-row">
                          {isStaff && (
                            <button type="button" className="button button-secondary button-small" onClick={() => setDetailCert(cert)}>
                              Details
                            </button>
                          )}
                          {canRevoke && cert.status !== "revoked" && cert.status !== "superseded" && (
                            <button type="button" className="button button-danger button-small" onClick={() => setRevokingCert(cert)}>
                              Revoke
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={listState.meta} page={page} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState title="No certificates matched your filters" detail="Try clearing your filter selections." />
        ))}
      </section>

      <div className="training-inline-note" style={{ marginTop: 18 }}>
        <ShieldCheckIcon size={16} />
        <span>
          Certificate lifecycle metrics above are real backend data. <strong>Per-user course assignment CRUD</strong> (assigned vs overdue employee training) is not yet available in the backend API.
        </span>
      </div>

      {revokingCert && (
        <RevokeCertificateModal
          cert={revokingCert}
          token={token}
          onRevoked={() => {
            setRevokingCert(null);
            if (onNotice) onNotice("Certificate revoked and pending reminders cancelled.");
            setReload((r) => r + 1);
          }}
          onClose={() => setRevokingCert(null)}
        />
      )}

      {detailCert && (
        <CertificateDetailModal
          certificateId={detailCert.id}
          initialCert={detailCert}
          isStaff={isStaff}
          token={token}
          onClose={() => setDetailCert(null)}
        />
      )}
    </div>
  );
}
