import { useEffect, useMemo, useRef, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import {
  AwardIcon,
  CheckCircleIcon,
  ClockIcon,
  CloseIcon,
  ShieldCheckIcon,
  UserIcon,
} from "./Icons";
import {
  EmptyState,
  ErrorPanel,
  PageLoading,
  Pagination,
  PanelHeading,
  StatGrid,
  StatusPill,
} from "./SharedUI";
import {
  COMPLIANCE_LEARNER_STATUS_OPTIONS,
  buildComplianceCoursesQuery,
  buildComplianceLearnerDetailPath,
  buildComplianceLearnersQuery,
  buildComplianceOverviewQuery,
  certificateExpiryLabel,
  certificateExpiryTone,
  complianceStatusLabel,
  complianceStatusTone,
  formatCompliancePercentage,
} from "../trainingComplianceUtils";
import {
  assignmentStatusLabel,
  assignmentStatusTone,
  formatAssignmentProgress,
} from "../learnerDashboardUtils";
import TrainingMatrix from "./TrainingMatrix";

function LearnerRecordModal({ userId, initialRow = null, isStaff, token, onClose }) {
  const [state, setState] = useState({ status: "loading", data: initialRow, error: "" });
  const [reload, setReload] = useState(0);
  const closeBtnRef = useRef(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    function handleKey(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.body.style.overflow = prevOverflow;
      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
    };
  }, [onClose]);

  useEffect(() => {
    if (!userId) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(buildComplianceLearnerDetailPath(isStaff, userId), {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", data: res?.data || initialRow, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: initialRow, error: err?.message || "Unable to load learner record." });
        }
      });
    return () => controller.abort();
  }, [initialRow, isStaff, reload, token, userId]);

  const record = state.data;
  const assignments = Array.isArray(record?.assignments) ? record.assignments : [];
  const certificates = Array.isArray(record?.certificates) ? record.certificates : [];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compliance-learner-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-header">
          <div>
            <p className="eyebrow">MANDATORY TRAINING RECORD</p>
            <h2 id="compliance-learner-modal-title">
              {record?.learner?.fullName || "Learner record"}
            </h2>
            {record?.learner?.email && (
              <p className="muted" style={{ margin: "4px 0 0" }}>{record.learner.email}</p>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="icon-button"
            aria-label="Close learner record"
            onClick={onClose}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        {state.status === "loading" && <PageLoading compact message="Loading learner training record…" />}
        {state.status === "error" && (
          <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
        )}

        {state.status === "ready" && record && (
          <div className="modal-body">
            <div className="detail-meta-grid">
              <div>
                <span className="meta-label">Compliance status</span>
                <div style={{ marginTop: 4 }}>
                  <StatusPill status={complianceStatusTone(record.complianceStatus)}>
                    {complianceStatusLabel(record.complianceStatus)}
                  </StatusPill>
                </div>
              </div>
              <div>
                <span className="meta-label">Current compliance %</span>
                <strong>{formatCompliancePercentage(record.mandatory?.currentCompliancePercentage)}</strong>
              </div>
              <div>
                <span className="meta-label">Next due date</span>
                <strong>{record.nextDueDate ? formatDate(record.nextDueDate) : "—"}</strong>
              </div>
              <div>
                <span className="meta-label">Overdue mandatory</span>
                <strong>{record.mandatory?.overdue ?? 0}</strong>
              </div>
            </div>

            <section style={{ marginTop: 18 }}>
              <h3 style={{ marginBottom: 8 }}>Assigned courses</h3>
              {assignments.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Course</th>
                        <th>Type</th>
                        <th>Status</th>
                        <th>Due date</th>
                        <th>Completion date</th>
                        <th>Progress</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignments.map((a) => {
                        const prog = formatAssignmentProgress(a);
                        return (
                          <tr key={a.id}>
                            <td className="cell-strong">{a.course?.title || "—"}</td>
                            <td>{label(a.assignmentType || "mandatory")}</td>
                            <td>
                              <StatusPill status={assignmentStatusTone(a.status)}>
                                {assignmentStatusLabel(a.status)}
                              </StatusPill>
                            </td>
                            <td>{a.dueDate ? formatDate(a.dueDate) : "No due date"}</td>
                            <td>{a.completedAt ? formatDate(a.completedAt) : "—"}</td>
                            <td>{prog.label}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title="No course assignments" detail="This learner has no recorded course assignments." />
              )}
            </section>

            <section style={{ marginTop: 18 }}>
              <h3 style={{ marginBottom: 8 }}>Certificates</h3>
              {certificates.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Course</th>
                        <th>Certificate number</th>
                        <th>Status</th>
                        <th>Issued</th>
                        <th>Expiry</th>
                      </tr>
                    </thead>
                    <tbody>
                      {certificates.map((c) => (
                        <tr key={c.id}>
                          <td className="cell-strong">{c.course?.title || "—"}</td>
                          <td><code>{c.certificateNumber || "—"}</code></td>
                          <td>
                            <StatusPill status={certificateExpiryTone(c.expiryStatus)}>
                              {certificateExpiryLabel(c.expiryStatus)}
                            </StatusPill>
                          </td>
                          <td>{c.issuedAt ? formatDate(c.issuedAt) : "—"}</td>
                          <td>{c.expiresOn ? formatDate(c.expiresOn) : "No expiry"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title="No certificates" detail="No certificates issued for this learner yet." />
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default function TrainingComplianceDashboard({
  token,
  isStaff,
  orgs = [],
  courses = [],
}) {
  const [orgId, setOrgId] = useState("");
  const [courseId, setCourseId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  const [learnerPage, setLearnerPage] = useState(1);
  const [coursePage, setCoursePage] = useState(1);
  const pageSize = 20;

  const [overviewState, setOverviewState] = useState({ status: "loading", data: null, error: "" });
  const [overviewReload, setOverviewReload] = useState(0);

  const [learnersState, setLearnersState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [learnersReload, setLearnersReload] = useState(0);

  const [coursesState, setCoursesState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [coursesReload, setCoursesReload] = useState(0);

  const [selectedLearner, setSelectedLearner] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setOverviewState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(buildComplianceOverviewQuery(isStaff, { organisationId: orgId, courseId }), {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setOverviewState({ status: "ready", data: res?.data || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setOverviewState({ status: "error", data: null, error: err?.message || "Unable to load compliance overview." });
        }
      });
    return () => controller.abort();
  }, [courseId, isStaff, orgId, overviewReload, token]);

  useEffect(() => {
    const controller = new AbortController();
    setLearnersState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(
      buildComplianceLearnersQuery(isStaff, {
        organisationId: orgId,
        courseId,
        status: statusFilter,
        search,
        page: learnerPage,
        pageSize,
      }),
      { token, signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setLearnersState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLearnersState({
            status: "error",
            rows: [],
            meta: null,
            error: err?.message || "Unable to load learner compliance.",
          });
        }
      });
    return () => controller.abort();
  }, [courseId, isStaff, learnerPage, learnersReload, orgId, search, statusFilter, token]);

  useEffect(() => {
    const controller = new AbortController();
    setCoursesState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(
      buildComplianceCoursesQuery(isStaff, {
        organisationId: orgId,
        courseId,
        page: coursePage,
        pageSize,
      }),
      { token, signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setCoursesState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setCoursesState({
            status: "error",
            rows: [],
            meta: null,
            error: err?.message || "Unable to load course compliance.",
          });
        }
      });
    return () => controller.abort();
  }, [courseId, coursePage, coursesReload, isStaff, orgId, token]);

  const ov = overviewState.data;
  const stats = useMemo(() => {
    const overdueCount = ov?.mandatory?.overdue ?? 0;
    const expiredCount = ov?.mandatory?.expired ?? 0;
    const outstandingCount = ov?.learners?.outstanding ?? 0;
    return [
      {
        label: "Current compliance %",
        value: formatCompliancePercentage(ov?.mandatory?.currentCompliancePercentage),
        note: "Mandatory training",
        icon: ShieldCheckIcon,
        tone: "blue",
      },
      {
        label: "Fully compliant learners",
        value: ov?.learners?.fullyCompliant ?? 0,
        note: "Up to date on mandatory courses",
        icon: CheckCircleIcon,
        tone: "green",
      },
      {
        label: "Outstanding learners",
        value: outstandingCount,
        note: "Incomplete or overdue mandatory",
        icon: UserIcon,
        tone: outstandingCount > 0 ? "amber" : "blue",
      },
      {
        label: "Overdue mandatory",
        value: overdueCount,
        note: "Past assignment due date",
        icon: ClockIcon,
        tone: overdueCount > 0 ? "amber" : "blue",
      },
      {
        label: "Expired mandatory",
        value: expiredCount,
        note: "Lapsed validity / renewal due",
        icon: AwardIcon,
        tone: expiredCount > 0 ? "amber" : "blue",
      },
    ];
  }, [ov]);

  return (
    <div className="stack-md" style={{ marginBottom: 18 }}>
      <section className="panel module-panel" aria-labelledby="mandatory-compliance-heading">
        <PanelHeading
          headingId="mandatory-compliance-heading"
          title="Mandatory training compliance"
          subtitle="Tracks mandatory course assignments and certificate validity. Optional training is excluded from compliance percentages."
        />

        <div className="filter-bar learner-filter-bar" style={{ marginBottom: 16 }}>
          {isStaff && (
            <div className="field-group">
              <label htmlFor="comp-filter-org">Organisation</label>
              <select
                id="comp-filter-org"
                value={orgId}
                onChange={(e) => {
                  setOrgId(e.target.value);
                  setLearnerPage(1);
                  setCoursePage(1);
                }}
              >
                <option value="">All organisations</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
          )}

          <div className="field-group">
            <label htmlFor="comp-filter-course">Course</label>
            <select
              id="comp-filter-course"
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setLearnerPage(1);
                setCoursePage(1);
              }}
            >
              <option value="">All courses</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="comp-filter-status">Learner status</label>
            <select
              id="comp-filter-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setLearnerPage(1);
              }}
            >
              {COMPLIANCE_LEARNER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value || "all"} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="comp-filter-search">Search learner</label>
            <input
              id="comp-filter-search"
              type="search"
              placeholder="Name or email…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLearnerPage(1);
              }}
            />
          </div>
        </div>

        {overviewState.status === "loading" && <PageLoading compact message="Loading compliance summary…" />}
        {overviewState.status === "error" && (
          <ErrorPanel message={overviewState.error} onRetry={() => setOverviewReload((r) => r + 1)} />
        )}
        {overviewState.status === "ready" && <StatGrid stats={stats} />}
      </section>

      <TrainingMatrix
        token={token}
        isStaff={isStaff}
        organisationId={orgId}
        courseId={courseId}
        search={search}
        onSelectLearner={(learner) => setSelectedLearner({ learner })}
      />

      <section className="panel table-panel" aria-labelledby="compliance-by-learner-heading">
        <PanelHeading
          headingId="compliance-by-learner-heading"
          title="By learner (mandatory training)"
          subtitle="Click any learner to inspect their course assignments and certificates."
        />
        {learnersState.status === "loading" && <PageLoading compact message="Loading learners…" />}
        {learnersState.status === "error" && (
          <ErrorPanel message={learnersState.error} onRetry={() => setLearnersReload((r) => r + 1)} />
        )}
        {learnersState.status === "ready" && (learnersState.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Learner</th>
                    {isStaff && <th>Organisation</th>}
                    <th>Status</th>
                    <th>Compliance %</th>
                    <th>Overdue</th>
                    <th>Next due date</th>
                    <th>Certificates</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {learnersState.rows.map((row) => {
                    const overdue = row.mandatory?.overdue ?? 0;
                    const expiredCerts = row.certificates?.expired ?? 0;
                    const soonCerts = row.certificates?.expiringSoon ?? 0;
                    return (
                      <tr key={`${row.organisationId}-${row.learner?.id}`}>
                        <td className="cell-strong">
                          <button
                            type="button"
                            className="table-link"
                            onClick={() => setSelectedLearner(row)}
                          >
                            {row.learner?.fullName || "—"}
                          </button>
                          {row.learner?.email && <div className="cell-sub">{row.learner.email}</div>}
                        </td>
                        {isStaff && <td>{row.organisationName || "—"}</td>}
                        <td>
                          <StatusPill status={complianceStatusTone(row.complianceStatus)}>
                            {complianceStatusLabel(row.complianceStatus)}
                          </StatusPill>
                        </td>
                        <td>{formatCompliancePercentage(row.mandatory?.currentCompliancePercentage)}</td>
                        <td>
                          {overdue > 0 ? (
                            <StatusPill status="on_hold">{overdue} overdue</StatusPill>
                          ) : (
                            <span>0</span>
                          )}
                        </td>
                        <td>
                          {row.nextDueDate ? (
                            <span style={overdue > 0 ? { color: "var(--status-error-fg)", fontWeight: 600 } : undefined}>
                              {formatDate(row.nextDueDate)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          {expiredCerts > 0 || soonCerts > 0
                            ? `${expiredCerts} expired · ${soonCerts} expiring`
                            : "Up to date"}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => setSelectedLearner(row)}
                          >
                            View record
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              meta={learnersState.meta}
              page={learnerPage}
              onPageChange={setLearnerPage}
              disabled={learnersState.status === "loading"}
            />
          </>
        ) : (
          <EmptyState
            title="No learners match this filter"
            detail="Adjust your status, course, or search filters."
          />
        ))}
      </section>

      <section className="panel table-panel" aria-labelledby="compliance-by-course-heading">
        <PanelHeading
          headingId="compliance-by-course-heading"
          title="By course (mandatory training)"
          subtitle="Mandatory assignment completion and overdue counts per course."
        />
        {coursesState.status === "loading" && <PageLoading compact message="Loading courses…" />}
        {coursesState.status === "error" && (
          <ErrorPanel message={coursesState.error} onRetry={() => setCoursesReload((r) => r + 1)} />
        )}
        {coursesState.status === "ready" && (coursesState.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Applicable</th>
                    <th>Completed (valid)</th>
                    <th>Overdue</th>
                    <th>Expired</th>
                    <th>Current compliance %</th>
                  </tr>
                </thead>
                <tbody>
                  {coursesState.rows.map((row) => (
                    <tr key={row.course?.id}>
                      <td className="cell-strong">{row.course?.title || "—"}</td>
                      <td>{row.applicable ?? 0}</td>
                      <td>{row.completedValid ?? 0}</td>
                      <td>
                        {(row.overdue ?? 0) > 0 ? (
                          <StatusPill status="on_hold">{row.overdue}</StatusPill>
                        ) : (
                          0
                        )}
                      </td>
                      <td>{row.expired ?? 0}</td>
                      <td>{formatCompliancePercentage(row.currentCompliancePercentage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              meta={coursesState.meta}
              page={coursePage}
              onPageChange={setCoursePage}
              disabled={coursesState.status === "loading"}
            />
          </>
        ) : (
          <EmptyState
            title="No mandatory course rollups"
            detail="Mandatory course compliance metrics will appear once mandatory courses are assigned."
          />
        ))}
      </section>

      {selectedLearner?.learner?.id && (
        <LearnerRecordModal
          userId={selectedLearner.learner.id}
          initialRow={selectedLearner}
          isStaff={isStaff}
          token={token}
          onClose={() => setSelectedLearner(null)}
        />
      )}
    </div>
  );
}
