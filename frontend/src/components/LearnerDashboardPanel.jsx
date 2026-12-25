import { useEffect, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import { ArrowRightIcon, AwardIcon, BookOpenIcon, CalendarIcon, CheckCircleIcon, ClockIcon } from "./Icons";
import { LearnerRenewalsPanel } from "./TrainingLifecycleViews";
import {
  EmptyState,
  ErrorPanel,
  PageLoading,
  Pagination,
  PanelHeading,
  ProgressBar,
  StatGrid,
  StatusPill,
} from "./SharedUI";

const ASSIGNMENT_FILTER_OPTIONS = [
  { value: "", label: "All assigned courses" },
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "overdue", label: "Overdue" },
  { value: "completed", label: "Completed" },
];

export default function LearnerDashboardPanel({
  token,
  certificates = [],
  renewals = [],
  renewalsError = "",
  canSelfCerts = false,
  onNavigate,
  onOpenCert,
  onOpenTab,
  onError,
  onNotice,
}) {
  const [dashState, setDashState] = useState({ status: "loading", data: null, error: "" });
  const [assignState, setAssignState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);

  useEffect(() => {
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
  }, [reload, token]);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      pageSize: "10",
      sort: "due_date",
      order: "asc",
    });
    if (statusFilter) query.set("status", statusFilter);

    setAssignState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`/client/training/my-assignments?${query.toString()}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setAssignState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setAssignState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [page, reload, statusFilter, token]);

  const dash = dashState.data;
  const assignTotals = dash?.assignments || {};
  const compliance = dash?.compliance || {};
  const certTotals = dash?.certificates || {};

  const stats = [
    {
      label: "In progress & pending",
      value: (assignTotals.inProgress ?? 0) + (assignTotals.notStarted ?? 0),
      note: `${assignTotals.inProgress ?? 0} in progress · ${assignTotals.notStarted ?? 0} not started`,
      tone: "blue",
    },
    {
      label: "Completed courses",
      value: assignTotals.completed ?? 0,
      note: `${certTotals.valid ?? certificates.length} active certificates`,
      tone: "green",
    },
    {
      label: "Overdue training",
      value: assignTotals.overdue ?? 0,
      note: assignTotals.overdue ? "Requires immediate attention" : "All deadlines on track",
      tone: "amber",
    },
    {
      label: "Mandatory compliance",
      value: compliance.compliancePercentage != null ? `${compliance.compliancePercentage}%` : "—",
      note: compliance.applicable
        ? `${compliance.completed ?? 0} of ${compliance.applicable} mandatory completed`
        : "No mandatory courses assigned",
      tone: "violet",
    },
  ];

  const overdueList = dash?.overdueAssignments || [];
  const upcomingList = dash?.upcomingDeadlines || [];

  return (
    <>
      {dashState.status === "loading" && <PageLoading compact message="Loading your learner dashboard…" />}
      {dashState.status === "error" && (
        <ErrorPanel message={dashState.error} onRetry={() => setReload((r) => r + 1)} />
      )}
      {dashState.status === "ready" && (
        <>
          <StatGrid stats={stats} />

          {(overdueList.length > 0 || upcomingList.length > 0) && (
            <div className="dashboard-grid training-overview-grid">
              <section className="panel module-panel">
                <PanelHeading
                  title="Overdue training"
                  subtitle="Assigned courses past their due date."
                />
                {overdueList.length ? (
                  <div className="compact-list">
                    {overdueList.slice(0, 5).map((item) => (
                      <div className="compact-row" key={item.id}>
                        <span className="file-mark" aria-hidden="true"><ClockIcon size={16} /></span>
                        <div>
                          <strong>{item.course?.title || "Training course"}</strong>
                          <span>
                            Due {formatDate(item.dueDate)}
                            {item.progressPercent != null ? ` · ${item.progressPercent}% complete` : ""}
                          </span>
                        </div>
                        <div className="button-row">
                          <StatusPill status="overdue">Overdue</StatusPill>
                          {item.course?.id && onNavigate && (
                            <button
                              type="button"
                              className="button button-primary button-small"
                              onClick={() => onNavigate(`/training/courses/${encodeURIComponent(item.course.id)}`)}
                            >
                              Open course <ArrowRightIcon size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState title="No overdue training" detail="You have no overdue course assignments." />
                )}
              </section>

              <section className="panel module-panel">
                <PanelHeading
                  title="Upcoming deadlines"
                  subtitle="Open courses with upcoming due dates."
                />
                {upcomingList.length ? (
                  <div className="compact-list">
                    {upcomingList.slice(0, 5).map((item) => (
                      <div className="compact-row" key={item.id}>
                        <span className="file-mark" aria-hidden="true"><CalendarIcon size={16} /></span>
                        <div>
                          <strong>{item.course?.title || "Training course"}</strong>
                          <span>
                            Due {formatDate(item.dueDate)}
                            {item.daysUntilDue != null ? ` (${item.daysUntilDue}d left)` : ""}
                            {item.progressPercent != null ? ` · ${item.progressPercent}%` : ""}
                          </span>
                        </div>
                        <div className="button-row">
                          <StatusPill status={item.status}>{label(item.status)}</StatusPill>
                          {item.course?.id && onNavigate && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() => onNavigate(`/training/courses/${encodeURIComponent(item.course.id)}`)}
                            >
                              Continue
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState title="No upcoming deadlines" detail="Upcoming course due dates will appear here." />
                )}
              </section>
            </div>
          )}
        </>
      )}

      <section className="panel table-panel" style={{ marginTop: 18 }}>
        <div className="organisation-toolbar module-toolbar">
          <PanelHeading
            title="My assigned courses"
            subtitle="Track your course progress, due dates, and completion status."
          />
          <div className="organisation-toolbar-actions">
            <select
              className="organisation-control"
              aria-label="Filter assigned courses by status"
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            >
              {ASSIGNMENT_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>

        {assignState.status === "loading" && <PageLoading compact message="Loading assigned courses…" />}
        {assignState.status === "error" && (
          <ErrorPanel message={assignState.error} onRetry={() => setReload((r) => r + 1)} />
        )}
        {assignState.status === "ready" && (assignState.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Type</th>
                    <th>Progress</th>
                    <th>Due date</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {assignState.rows.map((a) => {
                    const pct = Math.max(0, Math.min(100, Number(a.progressPercent ?? (a.status === "completed" ? 100 : 0))));
                    return (
                      <tr key={a.id}>
                        <td className="cell-strong">
                          {a.course?.id && onNavigate ? (
                            <button
                              type="button"
                              className="table-link"
                              onClick={() => onNavigate(`/training/courses/${encodeURIComponent(a.course.id)}`)}
                            >
                              {a.course.title}
                            </button>
                          ) : (
                            a.course?.title || "Training course"
                          )}
                          {a.instructions && <div className="cell-sub">{a.instructions}</div>}
                        </td>
                        <td>
                          <StatusPill status={a.assignmentType === "mandatory" ? "in_progress" : "draft"}>
                            {label(a.assignmentType || "mandatory")}
                          </StatusPill>
                        </td>
                        <td>
                          <div className="table-progress">
                            <ProgressBar value={pct} />
                            <span>{pct}%</span>
                          </div>
                        </td>
                        <td>{a.dueDate ? formatDate(a.dueDate) : "No due date"}</td>
                        <td>
                          <StatusPill status={a.isOverdue ? "overdue" : a.status}>
                            {a.isOverdue ? "Overdue" : label(a.status)}
                          </StatusPill>
                        </td>
                        <td>
                          {a.course?.id && onNavigate && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              onClick={() => onNavigate(`/training/courses/${encodeURIComponent(a.course.id)}`)}
                            >
                              <BookOpenIcon size={14} /> Open course
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination meta={assignState.meta} page={page} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            title="No assigned courses"
            detail={statusFilter ? "No courses match the selected filter." : "Courses allocated to you will appear here."}
          />
        ))}
      </section>

      {canSelfCerts && (
        <div style={{ marginTop: 18 }}>
          <LearnerRenewalsPanel
            renewals={renewals}
            loading={false}
            error={renewalsError}
            token={token}
            onNavigate={onNavigate}
            onError={onError}
            onNotice={onNotice}
          />
        </div>
      )}

      <section className="panel module-panel" style={{ marginTop: 18 }}>
        <PanelHeading
          title="Earned certificates"
          subtitle="Official completion certificates issued to you."
          actions={onOpenTab && (
            <button type="button" className="button button-secondary button-small" onClick={() => onOpenTab("certificates")}>
              View all
            </button>
          )}
        />
        {certificates.length ? (
          <div className="compact-list">
            {certificates.slice(0, 5).map((c) => (
              <div className="compact-row" key={c.id}>
                <span className="file-mark" aria-hidden="true"><AwardIcon size={16} /></span>
                <div>
                  <strong>{c.courseTitle || "Certificate"}</strong>
                  <span><code>{c.certificateNumber}</code> · Issued {formatDate(c.issuedAt)}</span>
                </div>
                <div className="button-row">
                  <StatusPill status={c.status === "revoked" ? "overdue" : "completed"}>
                    <CheckCircleIcon size={13} /> {label(c.status || "active")}
                  </StatusPill>
                  {onOpenCert && (
                    <button type="button" className="button button-secondary button-small" onClick={() => onOpenCert(c)}>
                      Details
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No certificates yet" detail="Completed courses will issue certificates here." />
        )}
      </section>
    </>
  );
}
