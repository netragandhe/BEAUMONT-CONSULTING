import { useEffect, useMemo, useState } from "react";
import { apiDownload, apiRequest, formatDate, label } from "../api";
import {
  AwardIcon,
  BookOpenIcon,
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  DownloadIcon,
} from "./Icons";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageLoading,
  Pagination,
  PanelHeading,
  ProgressBar,
  StatGrid,
  StatusPill,
} from "./SharedUI";
import { CertificateDetailModal, LearnerRenewalsPanel } from "./TrainingLifecycleViews";
import {
  LEARNER_ASSIGNMENT_SORT_OPTIONS,
  LEARNER_ASSIGNMENT_STATUS_OPTIONS,
  assignmentActionLabel,
  assignmentStatusLabel,
  assignmentStatusTone,
  buildMyAssignmentsQuery,
  formatAssignmentProgress,
  formatDueCountdown,
  normalizeRenewalCertificate,
  priorityTone,
} from "../learnerDashboardUtils";
import { certStatusLabel, certStatusTone } from "../trainingRecordsUtils";
import AssignmentSubmissions from "./AssignmentSubmissions";

function AssignmentDetailModal({ assignmentId, initialAssignment = null, canSubmitWork = false, token, onClose, onOpenCourse }) {
  const [state, setState] = useState({ status: "loading", data: initialAssignment, error: "" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    function handleKey(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();
    setState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`/client/training/my-assignments/${encodeURIComponent(assignmentId)}`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", data: res?.data || initialAssignment, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: initialAssignment, error: err.message });
        }
      });
    return () => controller.abort();
  }, [assignmentId, initialAssignment, reload, token]);

  const item = state.data;
  const progress = formatAssignmentProgress(item);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="learner-assignment-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <p className="eyebrow">COURSE ASSIGNMENT</p>
            <h2 id="learner-assignment-modal-title">{item?.course?.title || "Assignment details"}</h2>
          </div>
          <button type="button" className="icon-button" aria-label="Close assignment details" onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </div>

        {state.status === "loading" && !item && <PageLoading compact message="Loading assignment details…" />}
        {state.status === "error" && (
          <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
        )}

        {item && (
          <div className="modal-body">
            <div className="detail-meta-grid">
              <div>
                <span className="meta-label">Status</span>
                <div style={{ marginTop: 4 }}>
                  <StatusPill status={assignmentStatusTone(item.status)}>
                    {assignmentStatusLabel(item.status)}
                  </StatusPill>
                </div>
              </div>
              <div>
                <span className="meta-label">Type</span>
                <strong>{label(item.assignmentType || "mandatory")}</strong>
              </div>
              <div>
                <span className="meta-label">Priority</span>
                <div style={{ marginTop: 4 }}>
                  <StatusPill status={priorityTone(item.priority)}>{label(item.priority || "normal")}</StatusPill>
                </div>
              </div>
              <div>
                <span className="meta-label">Due date</span>
                <strong>{formatDueCountdown(item)}</strong>
              </div>
              <div>
                <span className="meta-label">Progress</span>
                <strong>{progress.label}</strong>
              </div>
              <div>
                <span className="meta-label">Assigned date</span>
                <strong>{item.assignmentDate ? formatDate(item.assignmentDate) : "—"}</strong>
              </div>
              {item.completedAt && (
                <div>
                  <span className="meta-label">Completed</span>
                  <strong>{formatDate(item.completedAt)}</strong>
                </div>
              )}
              {item.validUntil && (
                <div>
                  <span className="meta-label">Valid until</span>
                  <strong>{formatDate(item.validUntil)}</strong>
                </div>
              )}
            </div>

            {progress.hasProgress && (
              <div style={{ marginTop: 14 }}>
                <ProgressBar value={progress.value} />
              </div>
            )}

            {item.instructions && (
              <div className="panel" style={{ marginTop: 16, padding: 14 }}>
                <span className="meta-label">Instructions</span>
                <p style={{ marginTop: 6, marginBottom: 0, whiteSpace: "pre-wrap" }}>{item.instructions}</p>
              </div>
            )}

            <AssignmentSubmissions assignmentId={assignmentId} mode="learner" canSubmit={canSubmitWork} token={token} />

            <div className="button-row" style={{ marginTop: 18, justifyContent: "flex-end" }}>
              <button type="button" className="button button-secondary" onClick={onClose}>
                Close
              </button>
              {item.course?.id && onOpenCourse && (
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => {
                    onClose();
                    onOpenCourse(item.course.id);
                  }}
                >
                  {assignmentActionLabel(item)} course
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function LearnerDashboard({
  token,
  permissions,
  certificates = [],
  onNavigate,
  onOpenCertificatesTab,
}) {
  const canReadSelf = permissions.has("client.training.self.read");
  const canSelfCerts = permissions.has("client.training.certificates.self.read");

  const [dashState, setDashState] = useState({ status: "loading", data: null, error: "" });
  const [dashReload, setDashReload] = useState(0);

  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [sortBy, setSortBy] = useState("due_date");
  const [order, setOrder] = useState("asc");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [listState, setListState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [listReload, setListReload] = useState(0);

  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [selectedCert, setSelectedCert] = useState(null);
  const [downloadingCertId, setDownloadingCertId] = useState("");
  const [notice, setNotice] = useState("");
  const [certError, setCertError] = useState("");

  useEffect(() => {
    if (!canReadSelf) {
      setDashState({ status: "error", data: null, error: "You do not have permission to view your learner dashboard." });
      return undefined;
    }
    const controller = new AbortController();
    setDashState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest("/client/training/my-dashboard", { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setDashState({ status: "ready", data: res?.data || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setDashState({ status: "error", data: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [canReadSelf, dashReload, token]);

  useEffect(() => {
    if (!canReadSelf) {
      setListState({ status: "error", rows: [], meta: null, error: "You do not have permission to view your assigned courses." });
      return undefined;
    }
    const controller = new AbortController();
    setListState((cur) => ({ ...cur, status: "loading", error: "" }));
    const path = buildMyAssignmentsQuery({
      status: statusFilter,
      assignmentType: typeFilter,
      sort: sortBy,
      order,
      page,
      pageSize,
    });
    apiRequest(path, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setListState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setListState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [canReadSelf, listReload, order, page, sortBy, statusFilter, token, typeFilter]);

  function openCourse(courseId) {
    if (!courseId || !onNavigate) return;
    onNavigate(`/training/courses/${encodeURIComponent(courseId)}`);
  }

  async function handleDownloadCert(cert) {
    if (!cert?.id || downloadingCertId) return;
    setDownloadingCertId(cert.id);
    setCertError("");
    setNotice("");
    try {
      const info = await apiDownload(`/client/training/certificates/${encodeURIComponent(cert.id)}/download`, {
        token,
        fallbackFilename: `certificate-${cert.certificateNumber || cert.id}.pdf`,
      });
      setNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      setCertError(err.message);
    } finally {
      setDownloadingCertId("");
    }
  }

  const dash = dashState.data;
  const counts = dash?.assignments || {};
  const summaryStats = useMemo(() => [
    {
      label: "Not started",
      value: counts.notStarted ?? 0,
      note: "Assigned, not yet begun",
      icon: BookOpenIcon,
      tone: "default",
    },
    {
      label: "In progress",
      value: counts.inProgress ?? 0,
      note: "Currently underway",
      icon: ClockIcon,
      tone: "info",
    },
    {
      label: "Overdue",
      value: counts.overdue ?? 0,
      note: "Past due date",
      icon: ClockIcon,
      tone: (counts.overdue ?? 0) > 0 ? "danger" : "default",
    },
    {
      label: "Completed",
      value: counts.completed ?? 0,
      note: "Finished assignments",
      icon: CheckCircleIcon,
      tone: "success",
    },
  ], [counts.completed, counts.inProgress, counts.notStarted, counts.overdue]);

  const overdueList = Array.isArray(dash?.overdueAssignments) ? dash.overdueAssignments : [];
  const upcomingList = Array.isArray(dash?.upcomingDeadlines) ? dash.upcomingDeadlines : [];
  const normalizedRenewals = useMemo(
    () => (Array.isArray(dash?.renewalsDue) ? dash.renewalsDue.map(normalizeRenewalCertificate).filter(Boolean) : []),
    [dash?.renewalsDue],
  );

  return (
    <div className="learner-dashboard">
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {certError && <div className="alert alert-error module-notice" role="alert">{certError}</div>}

      {dashState.status === "loading" && <PageLoading compact message="Loading your learning dashboard…" />}
      {dashState.status === "error" && (
        <ErrorPanel message={dashState.error} onRetry={() => setDashReload((r) => r + 1)} />
      )}

      {dashState.status === "ready" && dash && (
        <>
          <StatGrid stats={summaryStats} />

          {overdueList.length > 0 && (
            <section className="panel module-panel learner-overdue-panel" aria-labelledby="learner-overdue-heading">
              <PanelHeading
                title="Overdue training"
                subtitle={`${overdueList.length} ${overdueList.length === 1 ? "course is" : "courses are"} past the due date and need immediate attention.`}
              />
              <div className="compact-list">
                {overdueList.map((item) => {
                  const progress = formatAssignmentProgress(item);
                  return (
                    <div className="compact-row learner-assignment-row learner-assignment-overdue" key={item.id}>
                      <span className="file-mark learner-overdue-mark" aria-hidden="true">
                        <ClockIcon size={16} />
                      </span>
                      <div className="learner-assignment-info">
                        <strong>{item.course?.title || "Assigned course"}</strong>
                        <span>
                          {formatDueCountdown(item)} · Priority: {label(item.priority || "normal")} · Progress: {progress.label}
                        </span>
                      </div>
                      <div className="button-row">
                        <StatusPill status="on_hold">Overdue</StatusPill>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => setSelectedAssignment(item)}
                        >
                          Details
                        </button>
                        {item.course?.id && (
                          <button
                            type="button"
                            className="button button-primary button-small"
                            onClick={() => openCourse(item.course.id)}
                          >
                            {assignmentActionLabel(item)}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className="dashboard-grid learner-deadlines-grid" style={{ marginTop: 18 }}>
            <section className="panel module-panel">
              <PanelHeading
                title="Upcoming deadlines"
                subtitle="Your next scheduled course due dates."
              />
              {upcomingList.length ? (
                <div className="compact-list">
                  {upcomingList.map((item) => (
                    <div className="compact-row learner-assignment-row" key={item.id}>
                      <span className="file-mark" aria-hidden="true"><CalendarIcon size={16} /></span>
                      <div className="learner-assignment-info">
                        <strong>{item.course?.title || "Assigned course"}</strong>
                        <span>
                          {formatDueCountdown(item)} · {label(item.assignmentType || "mandatory")}
                        </span>
                      </div>
                      <div className="button-row">
                        <StatusPill status={priorityTone(item.priority)}>{label(item.priority || "normal")}</StatusPill>
                        {item.course?.id && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => openCourse(item.course.id)}
                          >
                            {assignmentActionLabel(item)}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No upcoming deadlines"
                  detail="Assigned courses with upcoming due dates will appear here."
                />
              )}
            </section>

            <section className="panel module-panel">
              <PanelHeading
                title="My certificates"
                subtitle="Earned certificates and current validity status."
                actions={
                  onOpenCertificatesTab ? (
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      onClick={onOpenCertificatesTab}
                    >
                      View all
                    </button>
                  ) : null
                }
              />
              {certificates.length ? (
                <div className="compact-list">
                  {certificates.slice(0, 4).map((cert) => (
                    <div className="compact-row learner-assignment-row" key={cert.id}>
                      <span className="file-mark" aria-hidden="true"><AwardIcon size={16} /></span>
                      <div className="learner-assignment-info">
                        <strong>{cert.courseTitle || "Training certificate"}</strong>
                        <span>
                          <code>{cert.certificateNumber || "—"}</code> · {cert.expiresOn ? `Expires ${cert.expiresOn}` : "No expiry"}
                        </span>
                      </div>
                      <div className="button-row">
                        <StatusPill status={certStatusTone(cert.status)}>
                          {certStatusLabel(cert.status)}
                        </StatusPill>
                        {canSelfCerts && cert.status !== "revoked" && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={downloadingCertId === cert.id}
                            onClick={() => handleDownloadCert(cert)}
                          >
                            <DownloadIcon size={14} /> {downloadingCertId === cert.id ? "PDF…" : "PDF"}
                          </button>
                        )}
                        {canSelfCerts && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => setSelectedCert(cert)}
                          >
                            Details
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No certificates yet"
                  detail="Completed courses and passed assessments will issue certificates here."
                />
              )}
            </section>
          </div>
        </>
      )}

      <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="learner-my-courses-heading">
        <PanelHeading
          title="My courses"
          subtitle="Your assigned courses, due dates, priority, and completion progress."
        />

        <div className="filter-bar learner-filter-bar">
          <div className="field-group">
            <label htmlFor="learner-status-filter">Status</label>
            <select
              id="learner-status-filter"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              {LEARNER_ASSIGNMENT_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="learner-type-filter">Assignment type</label>
            <select
              id="learner-type-filter"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All types</option>
              <option value="mandatory">Mandatory</option>
              <option value="optional">Optional</option>
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="learner-sort-select">Sort by</label>
            <select
              id="learner-sort-select"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
            >
              {LEARNER_ASSIGNMENT_SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="learner-order-select">Order</label>
            <select
              id="learner-order-select"
              value={order}
              onChange={(e) => {
                setOrder(e.target.value);
                setPage(1);
              }}
            >
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </div>
        </div>

        {listState.status === "loading" && <PageLoading compact message="Loading your assigned courses…" />}
        {listState.status === "error" && (
          <ErrorPanel message={listState.error} onRetry={() => setListReload((r) => r + 1)} />
        )}
        {listState.status === "ready" && (listState.rows.length ? (
          <>
            <div className="learner-course-list">
              {listState.rows.map((item) => {
                const progress = formatAssignmentProgress(item);
                const overdue = item.status === "overdue" || item.isOverdue;
                return (
                  <article
                    key={item.id}
                    className={`learner-course-card ${overdue ? "learner-course-card-overdue" : ""}`}
                  >
                    <div className="learner-course-card-main">
                      <div className="learner-course-card-header">
                        <div>
                          <h3>{item.course?.title || "Assigned course"}</h3>
                          <p className="learner-course-meta">
                            <span>{label(item.assignmentType || "mandatory")}</span>
                            {" · "}
                            <span>{formatDueCountdown(item)}</span>
                          </p>
                        </div>
                        <div className="button-row">
                          <StatusPill status={assignmentStatusTone(item.status)}>
                            {assignmentStatusLabel(item.status)}
                          </StatusPill>
                          <StatusPill status={priorityTone(item.priority)}>
                            {label(item.priority || "normal")}
                          </StatusPill>
                        </div>
                      </div>

                      <div className="learner-course-progress">
                        <div className="learner-course-progress-label">
                          <span>Progress</span>
                          <strong>{progress.label}</strong>
                        </div>
                        {progress.hasProgress ? (
                          <ProgressBar value={progress.value} />
                        ) : (
                          <p className="muted learner-progress-na">{progress.label}</p>
                        )}
                      </div>
                    </div>

                    <div className="learner-course-card-actions">
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() => setSelectedAssignment(item)}
                      >
                        Details
                      </button>
                      {item.course?.id && item.status !== "cancelled" && (
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={() => openCourse(item.course.id)}
                        >
                          {assignmentActionLabel(item)}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            <Pagination
              meta={listState.meta}
              page={page}
              onPageChange={setPage}
              disabled={listState.status === "loading"}
            />
          </>
        ) : (
          <EmptyState
            title="No assigned courses match this filter"
            detail={statusFilter || typeFilter
              ? "Try clearing your status or assignment type filter."
              : "Courses assigned to you by your organisation or trainer will appear here."}
          />
        ))}
      </section>

      {canSelfCerts && (
        <div style={{ marginTop: 18 }}>
          <LearnerRenewalsPanel
            renewals={normalizedRenewals}
            loading={dashState.status === "loading"}
            error={dashState.status === "error" ? dashState.error : ""}
            token={token}
            onNavigate={onNavigate}
            onError={setCertError}
            onNotice={setNotice}
          />
        </div>
      )}

      {selectedAssignment && (
        <AssignmentDetailModal
          assignmentId={selectedAssignment.id}
          initialAssignment={selectedAssignment}
          canSubmitWork={permissions.has("client.training.self.complete")}
          token={token}
          onClose={() => setSelectedAssignment(null)}
          onOpenCourse={openCourse}
        />
      )}

      {selectedCert && (
        <CertificateDetailModal
          certificateId={selectedCert.id}
          initialCert={selectedCert}
          isStaff={false}
          canDownloadLearnerPdf={canSelfCerts}
          token={token}
          onClose={() => setSelectedCert(null)}
        />
      )}
    </div>
  );
}
