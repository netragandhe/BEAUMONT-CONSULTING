import { useEffect, useMemo, useState } from "react";
import { apiDownload, apiRequest, formatDate, label } from "../api";
import { COURSE_STATUSES, TRAINING_SESSION_STATUSES, formatDateTime, toIsoDateTime, toLocalDateTimeInput } from "../constants";
import {
  computeAttendanceRate,
  filterAttendanceRows,
  filterCertificateRows,
  filterTrainingActivity,
  normalizeAttendanceStatus,
  sortAttendanceRows,
  sortCertificateRows,
} from "../trainingUtils";
import {
  AwardIcon,
  CalendarIcon,
  CheckCircleIcon,
  CloseIcon,
  DownloadIcon,
  LockIcon,
  SearchIcon,
  ShieldCheckIcon,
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

const COMPLIANCE_BACKEND_DEPENDENCIES = [
  {
    capability: "Individual & group course assignments",
    permission: "training.assign / client.training.assign",
    status: "Backend ready · UI pending",
    detail: "D1-MP10 assignment APIs exist in main (requires pending migration 20261224120000_ct_training_assignments_compliance and RBAC sync).",
  },
  {
    capability: "Mandatory vs optional classification",
    permission: "training.assign",
    status: "Wired",
    detail: "Courses expose isMandatory (D1-MP5); Courses & Overview tabs display mandatory vs optional filters and badges.",
  },
  {
    capability: "Due dates & overdue training tracking",
    permission: "training.compliance.read",
    status: "Backend ready · UI pending",
    detail: "D1-MP10 assignment due dates and overdue escalation reminders exist on the backend; frontend UI is pending.",
  },
  {
    capability: "Staff compliance status rollups",
    permission: "training.compliance.read / client.training.compliance.read",
    status: "Backend ready · RBAC/DB gated",
    detail: "Certificate compliance summary is wired above; D1-MP10 learner/course rollups require migration and RBAC sync.",
  },
  {
    capability: "Certificate expiry dates, PDFs & renewal reminders",
    permission: "training.compliance.read",
    status: "Wired · DB/RBAC gated",
    detail: "D1-MP6/D1-MP11 expiry, revocation, QR verification, staff/learner PDF downloads, and cron jobs exist in main.",
  },
  {
    capability: "Self-paced completion & online quiz scores",
    permission: "client.training.self.complete",
    status: "Partially wired",
    detail: "Quiz attempts and scores are wired in the LMS viewer; D1-MP10 lesson progress UI checkboxes are pending.",
  },
];

export function ManagerOverviewPanel({
  courses,
  sessions,
  dashboardData,
  attendanceRows,
  certificateRows,
  hasTrainingReport,
  onOpenSession,
  onSwitchTab,
}) {
  const activeCoursesCount = courses.filter((c) => c.status === "active").length;
  const now = Date.now();
  const upcomingSessions = useMemo(
    () => sessions
      .filter((s) => s.status === "scheduled" && new Date(s.startsAt || 0).getTime() >= now - 86400000)
      .sort((a, b) => new Date(a.startsAt || 0) - new Date(b.startsAt || 0)),
    [now, sessions],
  );
  const trainingStats = dashboardData?.training || null;
  const bookingsCount = trainingStats ? (trainingStats.bookings ?? 0) : attendanceRows.length;
  const attendedCount = trainingStats
    ? (trainingStats.attended ?? 0)
    : attendanceRows.filter((r) => normalizeAttendanceStatus(r.attended) === "attended").length;
  const certificatesCount = trainingStats ? (trainingStats.certificatesIssued ?? certificateRows.length) : certificateRows.length;
  const attendanceRate = computeAttendanceRate(bookingsCount, attendedCount);

  const stats = [
    { label: "Active courses", value: activeCoursesCount, note: `${courses.length} total in catalogue`, tone: "blue" },
    { label: "Upcoming sessions", value: upcomingSessions.length, note: `${sessions.length} total scheduled/past`, tone: "violet" },
    {
      label: "Training bookings",
      value: bookingsCount,
      note: attendanceRate !== null ? `${attendedCount} attended · ${attendanceRate}% attendance rate` : `${attendedCount} attended`,
      tone: "amber",
    },
    { label: "Certificates issued", value: certificatesCount, note: "Expiry tracking pending backend", tone: "green" },
  ];

  const recentlyAttended = useMemo(
    () => attendanceRows
      .filter((r) => normalizeAttendanceStatus(r.attended) === "attended")
      .sort((a, b) => new Date(b.recordedAt || b.sessionStartsAt || 0) - new Date(a.recordedAt || a.sessionStartsAt || 0))
      .slice(0, 5),
    [attendanceRows],
  );

  const recentCertificates = useMemo(
    () => [...certificateRows]
      .sort((a, b) => new Date(b.issuedAt || 0) - new Date(a.issuedAt || 0))
      .slice(0, 5),
    [certificateRows],
  );

  const trainingActivity = useMemo(
    () => filterTrainingActivity(dashboardData?.recentActivity).slice(0, 8),
    [dashboardData],
  );

  return (
    <>
      <StatGrid stats={stats} />

      <div className="dashboard-grid training-overview-grid">
        <section className="panel module-panel">
          <PanelHeading
            title="Upcoming training sessions"
            subtitle="Scheduled sessions in your organisation scope."
            actions={
              <button type="button" className="button button-secondary button-small" onClick={() => onSwitchTab("sessions")}>
                Manage sessions
              </button>
            }
          />
          {upcomingSessions.length ? (
            <div className="compact-list">
              {upcomingSessions.slice(0, 5).map((s) => (
                <button
                  type="button"
                  className="compact-row compact-row-btn"
                  key={s.id}
                  onClick={() => onOpenSession(s.id)}
                >
                  <span className="file-mark" aria-hidden="true"><CalendarIcon size={16} /></span>
                  <div>
                    <strong>{s.courseTitle || "Training session"}</strong>
                    <span>
                      {s.organisationName ? `${s.organisationName} · ` : ""}
                      {formatDateTime(s.startsAt)}
                    </span>
                  </div>
                  <StatusPill status={s.status} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState title="No upcoming sessions" detail="Schedule a new session to see it listed here." />
          )}
        </section>

        <section className="panel module-panel">
          <PanelHeading
            title="Recently issued certificates"
            subtitle="Official completions recorded in the backend."
            actions={
              hasTrainingReport && (
                <button type="button" className="button button-secondary button-small" onClick={() => onSwitchTab("certificates")}>
                  View all
                </button>
              )
            }
          />
          {recentCertificates.length ? (
            <div className="compact-list">
              {recentCertificates.map((cert, idx) => (
                <div className="compact-row" key={cert.certificateNumber || idx}>
                  <span className="file-mark" aria-hidden="true"><AwardIcon size={16} /></span>
                  <div>
                    <strong>{cert.attendeeName || "Attendee"}</strong>
                    <span>
                      {cert.courseTitle || "Course"} · {cert.certificateNumber || "Issued"}
                    </span>
                  </div>
                  <span className="muted">{formatDate(cert.issuedAt)}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No certificates issued yet"
              detail={hasTrainingReport ? "Issued certificates will appear here." : "Certificate report requires report.training.read permission."}
            />
          )}
        </section>
      </div>

      <div className="dashboard-grid training-overview-grid">
        <section className="panel module-panel">
          <PanelHeading
            title="Recently completed attendance"
            subtitle="Attendees marked attended across your visible organisations."
            actions={
              hasTrainingReport && (
                <button type="button" className="button button-secondary button-small" onClick={() => onSwitchTab("progress")}>
                  View progress
                </button>
              )
            }
          />
          {recentlyAttended.length ? (
            <div className="compact-list">
              {recentlyAttended.map((row, idx) => (
                <div className="compact-row" key={`${row.attendeeEmail || row.attendeeName}-${row.sessionStartsAt}-${idx}`}>
                  <span className="file-mark" aria-hidden="true"><CheckCircleIcon size={16} /></span>
                  <div>
                    <strong>{row.attendeeName || "Attendee"}</strong>
                    <span>
                      {row.courseTitle || "Course"}
                      {row.organisationName ? ` · ${row.organisationName}` : ""}
                    </span>
                  </div>
                  <StatusPill status="completed">Attended</StatusPill>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No completed attendance yet"
              detail={hasTrainingReport ? "Recorded session attendance will appear here." : "Attendance report requires report.training.read permission."}
            />
          )}
        </section>

        <section className="panel module-panel">
          <PanelHeading
            title="Recent training activity"
            subtitle="Training events from the platform audit feed."
          />
          {trainingActivity.length ? (
            <div className="compact-list">
              {trainingActivity.map((act, idx) => (
                <div className="compact-row" key={`${act.entityId}-${act.createdAt}-${idx}`}>
                  <div>
                    <strong>{label(act.action)}</strong>
                    <span>
                      {act.actorName || "Staff member"}
                      {act.organisationName ? ` · ${act.organisationName}` : ""}
                    </span>
                  </div>
                  <span className="muted">{formatDate(act.createdAt)}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              title="No recent training events"
              detail="Course, session, booking, attendance, and certificate audit events appear here."
            />
          )}
        </section>
      </div>

      <section className="panel module-panel training-filter-bar">
        <div className="training-inline-note" style={{ margin: 0 }}>
          <ShieldCheckIcon size={16} />
          <span>
            <strong>Data transparency:</strong> Total assigned mandatory training, overdue training counts, compliance statuses, and certificate expiry reminders require pending backend assignment and expiry APIs. See the <strong>Compliance &amp; assignments</strong> tab for details.
          </span>
        </div>
      </section>
    </>
  );
}

export function ManagerAttendanceProgressPanel({
  token,
  isStaff,
  orgs,
  courses,
  certificateRows,
  initialRows = null,
  onError,
  onNotice,
}) {
  const [state, setState] = useState(() => (
    Array.isArray(initialRows)
      ? { status: "ready", rows: initialRows, meta: { page: 1, pageSize: 100, total: initialRows.length }, error: "" }
      : { status: "loading", rows: [], meta: null, error: "" }
  ));
  const [orgFilter, setOrgFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sortBy, setSortBy] = useState("session_desc");
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState("");
  const [selectedAttendee, setSelectedAttendee] = useState(null);
  const [reload, setReload] = useState(0);

  const pageSize = 20;

  useEffect(() => {
    const isDefaultUnfiltered = !orgFilter && !from && !to && reload === 0;
    if (isDefaultUnfiltered && Array.isArray(initialRows)) {
      return undefined;
    }
    const controller = new AbortController();
    const q = new URLSearchParams({ format: "json", page: "1", pageSize: "100" });
    if (isStaff && orgFilter) q.set("organisationId", orgFilter);
    if (from) q.set("from", from);
    if (to) q.set("to", to);

    setState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/reports/training-attendance?${q.toString()}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", rows: Array.isArray(res?.data) ? res.data : [], meta: res?.meta || null, error: "" });
          setPage(1);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ status: "error", rows: [], meta: null, error: err.message });
      });

    return () => controller.abort();
  }, [from, initialRows, isStaff, orgFilter, reload, to, token]);

  const courseOptions = useMemo(() => {
    const set = new Set();
    for (const c of courses) if (c.title) set.add(c.title);
    for (const r of state.rows) if (r.courseTitle) set.add(r.courseTitle);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [courses, state.rows]);

  const filtered = useMemo(
    () => sortAttendanceRows(
      filterAttendanceRows(state.rows, {
        search,
        organisationId: isStaff ? orgFilter : "",
        courseTitle: courseFilter,
        attendanceStatus: statusFilter,
      }),
      sortBy,
    ),
    [courseFilter, isStaff, orgFilter, search, sortBy, state.rows, statusFilter],
  );

  const pagedRows = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page],
  );

  const attendeeDetail = useMemo(() => {
    if (!selectedAttendee) return null;
    const key = (selectedAttendee.attendeeEmail || selectedAttendee.attendeeName || "").toLowerCase();
    const attendance = state.rows.filter((r) => (r.attendeeEmail || r.attendeeName || "").toLowerCase() === key);
    const certs = certificateRows.filter((c) => (c.attendeeEmail || c.attendeeName || "").toLowerCase() === key);
    const attendedCount = attendance.filter((r) => normalizeAttendanceStatus(r.attended) === "attended").length;
    return {
      name: selectedAttendee.attendeeName || "Attendee",
      email: selectedAttendee.attendeeEmail || "—",
      organisationName: selectedAttendee.organisationName || "—",
      attendance,
      certs,
      attendedCount,
      rate: computeAttendanceRate(attendance.length, attendedCount),
    };
  }, [certificateRows, selectedAttendee, state.rows]);

  async function handleExport(format) {
    setDownloading(format);
    onError("");
    onNotice("");
    try {
      const q = new URLSearchParams({ format });
      if (isStaff && orgFilter) q.set("organisationId", orgFilter);
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      const info = await apiDownload(
        `/${isStaff ? "admin" : "client"}/reports/training-attendance?${q.toString()}`,
        { token, fallbackFilename: `training-attendance.${format}` },
      );
      onNotice(`Exported ${info.filename}.`);
    } catch (err) {
      onError(err.message);
    } finally {
      setDownloading("");
    }
  }

  return (
    <>
      <section className="panel module-panel training-filter-bar">
        <PanelHeading
          title="Attendance & progress"
          subtitle="Real attendee records sourced from the authorized training-attendance report API."
          actions={
            <div className="button-row">
              <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => handleExport("csv")}>
                <DownloadIcon size={14} /> {downloading === "csv" ? "Exporting…" : "CSV"}
              </button>
              <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => handleExport("xlsx")}>
                <DownloadIcon size={14} /> {downloading === "xlsx" ? "Exporting…" : "Excel"}
              </button>
              <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => handleExport("pdf")}>
                <DownloadIcon size={14} /> {downloading === "pdf" ? "Exporting…" : "PDF"}
              </button>
            </div>
          }
        />

        <div className="training-filters">
          <div className="training-search-wrap">
            <SearchIcon size={15} />
            <input
              className="organisation-control training-search-input"
              type="search"
              placeholder="Search attendee name, email, course…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              aria-label="Search attendance records"
            />
          </div>
          {isStaff && (
            <select
              className="organisation-control"
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
              aria-label="Filter by organisation"
            >
              <option value="">All accessible organisations</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <select
            className="organisation-control"
            value={courseFilter}
            onChange={(e) => { setCourseFilter(e.target.value); setPage(1); }}
            aria-label="Filter by course"
          >
            <option value="">All courses</option>
            {courseOptions.map((title) => <option key={title} value={title}>{title}</option>)}
          </select>
          <select
            className="organisation-control"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            aria-label="Filter by attendance status"
          >
            <option value="">All attendance</option>
            <option value="attended">Attended</option>
            <option value="not_attended">Absent</option>
            <option value="pending">Pending</option>
          </select>
          <select
            className="organisation-control"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort attendance records"
          >
            <option value="session_desc">Newest session</option>
            <option value="session_asc">Oldest session</option>
            <option value="name_asc">Attendee (A–Z)</option>
            <option value="course_asc">Course (A–Z)</option>
          </select>
          <input className="organisation-control" type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="organisation-control" type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </section>

      {attendeeDetail && (
        <section className="panel module-panel training-form-panel" aria-label="Attendee training summary">
          <PanelHeading
            title={attendeeDetail.name}
            subtitle={`${attendeeDetail.email} · ${attendeeDetail.organisationName}`}
            actions={
              <button type="button" className="button button-secondary button-small" onClick={() => setSelectedAttendee(null)}>
                <CloseIcon size={14} /> Close
              </button>
            }
          />
          <div className="session-detail-meta">
            <div className="session-meta-item">
              <div><span className="meta-label">Bookings recorded</span><strong>{attendeeDetail.attendance.length}</strong></div>
            </div>
            <div className="session-meta-item">
              <div><span className="meta-label">Sessions attended</span><strong>{attendeeDetail.attendedCount}</strong></div>
            </div>
            <div className="session-meta-item">
              <div>
                <span className="meta-label">Attendance rate</span>
                <strong>{attendeeDetail.rate !== null ? `${attendeeDetail.rate}%` : "—"}</strong>
              </div>
            </div>
            <div className="session-meta-item">
              <div><span className="meta-label">Certificates issued</span><strong>{attendeeDetail.certs.length}</strong></div>
            </div>
          </div>
          <div className="table-scroll">
            <table>
              <thead><tr><th>Course</th><th>Session start</th><th>Attendance</th><th>Recorded</th></tr></thead>
              <tbody>
                {attendeeDetail.attendance.map((item, idx) => {
                  const st = normalizeAttendanceStatus(item.attended);
                  return (
                    <tr key={`${item.courseTitle}-${item.sessionStartsAt}-${idx}`}>
                      <td className="cell-strong">{item.courseTitle || "—"}</td>
                      <td>{formatDateTime(item.sessionStartsAt)}</td>
                      <td><StatusPill status={st === "attended" ? "completed" : st === "not_attended" ? "on_hold" : "scheduled"}>{st === "attended" ? "Attended" : st === "not_attended" ? "Absent" : "Pending"}</StatusPill></td>
                      <td>{item.recordedAt ? formatDateTime(item.recordedAt) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="panel table-panel">
        {state.status === "loading" && <PageLoading compact message="Loading attendance records…" />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (
          pagedRows.length ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Attendee</th>
                      {isStaff && <th>Organisation</th>}
                      <th>Course</th>
                      <th>Session start</th>
                      <th>Trainer</th>
                      <th>Booking</th>
                      <th>Attendance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.map((row, idx) => {
                      const st = normalizeAttendanceStatus(row.attended);
                      return (
                        <tr key={`${row.attendeeEmail || row.attendeeName}-${row.sessionStartsAt}-${idx}`}>
                          <td className="cell-strong">
                            <button type="button" className="table-link-button" onClick={() => setSelectedAttendee(row)}>
                              {row.attendeeName || "Attendee"}
                            </button>
                            {row.attendeeEmail && <div className="cell-sub">{row.attendeeEmail}</div>}
                          </td>
                          {isStaff && <td>{row.organisationName || "—"}</td>}
                          <td>{row.courseTitle || "—"}</td>
                          <td>{formatDateTime(row.sessionStartsAt)}</td>
                          <td>{row.trainerName || "TBC"}</td>
                          <td><StatusPill status={row.bookingStatus} /></td>
                          <td>
                            <StatusPill status={st === "attended" ? "completed" : st === "not_attended" ? "on_hold" : "scheduled"}>
                              {st === "attended" ? "Attended" : st === "not_attended" ? "Absent" : "Pending"}
                            </StatusPill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <Pagination
                meta={{ page, pageSize, total: filtered.length }}
                page={page}
                onPageChange={setPage}
              />
            </>
          ) : (
            <EmptyState
              title="No matching attendance records"
              detail={state.rows.length ? "Try adjusting your search or filter selections." : "No training bookings or attendance records are recorded yet."}
            />
          )
        )}
      </section>
    </>
  );
}

export function ManagerCertificatesPanel({
  token,
  isStaff,
  orgs,
  courses,
  initialRows = null,
  onError,
  onNotice,
}) {
  const [state, setState] = useState(() => (
    Array.isArray(initialRows)
      ? { status: "ready", rows: initialRows, meta: { page: 1, pageSize: 100, total: initialRows.length }, error: "" }
      : { status: "loading", rows: [], meta: null, error: "" }
  ));
  const [orgFilter, setOrgFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [sortBy, setSortBy] = useState("issued_desc");
  const [page, setPage] = useState(1);
  const [downloading, setDownloading] = useState("");
  const [reload, setReload] = useState(0);

  const pageSize = 20;

  useEffect(() => {
    const isDefaultUnfiltered = !orgFilter && !from && !to && reload === 0;
    if (isDefaultUnfiltered && Array.isArray(initialRows)) {
      return undefined;
    }
    const controller = new AbortController();
    const q = new URLSearchParams({ format: "json", page: "1", pageSize: "100" });
    if (isStaff && orgFilter) q.set("organisationId", orgFilter);
    if (from) q.set("from", from);
    if (to) q.set("to", to);

    setState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/reports/training-certificates?${q.toString()}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", rows: Array.isArray(res?.data) ? res.data : [], meta: res?.meta || null, error: "" });
          setPage(1);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ status: "error", rows: [], meta: null, error: err.message });
      });

    return () => controller.abort();
  }, [from, initialRows, isStaff, orgFilter, reload, to, token]);

  const courseOptions = useMemo(() => {
    const set = new Set();
    for (const c of courses) if (c.title) set.add(c.title);
    for (const r of state.rows) if (r.courseTitle) set.add(r.courseTitle);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [courses, state.rows]);

  const filtered = useMemo(
    () => sortCertificateRows(
      filterCertificateRows(state.rows, {
        search,
        organisationId: isStaff ? orgFilter : "",
        courseTitle: courseFilter,
      }),
      sortBy,
    ),
    [courseFilter, isStaff, orgFilter, search, sortBy, state.rows],
  );

  const pagedRows = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page],
  );

  async function handleExport(format) {
    setDownloading(format);
    onError("");
    onNotice("");
    try {
      const q = new URLSearchParams({ format });
      if (isStaff && orgFilter) q.set("organisationId", orgFilter);
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      const info = await apiDownload(
        `/${isStaff ? "admin" : "client"}/reports/training-certificates?${q.toString()}`,
        { token, fallbackFilename: `training-certificates.${format}` },
      );
      onNotice(`Exported ${info.filename}.`);
    } catch (err) {
      onError(err.message);
    } finally {
      setDownloading("");
    }
  }

  return (
    <>
      <section className="panel module-panel training-filter-bar">
        <PanelHeading
          title="Certificates & renewals"
          subtitle="Real certificate records issued by Beaumont. Expiry dates and renewal reminders are awaiting backend schema support."
          actions={
            <div className="button-row">
              <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => handleExport("csv")}>
                <DownloadIcon size={14} /> {downloading === "csv" ? "Exporting…" : "CSV"}
              </button>
              <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => handleExport("xlsx")}>
                <DownloadIcon size={14} /> {downloading === "xlsx" ? "Exporting…" : "Excel"}
              </button>
              <button type="button" className="button button-secondary button-small" disabled={Boolean(downloading)} onClick={() => handleExport("pdf")}>
                <DownloadIcon size={14} /> {downloading === "pdf" ? "Exporting…" : "PDF"}
              </button>
            </div>
          }
        />

        <div className="training-filters">
          <div className="training-search-wrap">
            <SearchIcon size={15} />
            <input
              className="organisation-control training-search-input"
              type="search"
              placeholder="Search holder, certificate number, course…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              aria-label="Search certificate records"
            />
          </div>
          {isStaff && (
            <select
              className="organisation-control"
              value={orgFilter}
              onChange={(e) => setOrgFilter(e.target.value)}
              aria-label="Filter certificates by organisation"
            >
              <option value="">All accessible organisations</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <select
            className="organisation-control"
            value={courseFilter}
            onChange={(e) => { setCourseFilter(e.target.value); setPage(1); }}
            aria-label="Filter certificates by course"
          >
            <option value="">All courses</option>
            {courseOptions.map((title) => <option key={title} value={title}>{title}</option>)}
          </select>
          <select
            className="organisation-control"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort certificates"
          >
            <option value="issued_desc">Newest issued</option>
            <option value="issued_asc">Oldest issued</option>
            <option value="name_asc">Holder (A–Z)</option>
            <option value="course_asc">Course (A–Z)</option>
          </select>
          <input className="organisation-control" type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <input className="organisation-control" type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </section>

      <section className="panel table-panel">
        {state.status === "loading" && <PageLoading compact message="Loading certificate records…" />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (
          pagedRows.length ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Certificate No</th>
                      <th>Holder</th>
                      {isStaff && <th>Organisation</th>}
                      <th>Course</th>
                      <th>Session start</th>
                      <th>Issued</th>
                      <th>Expiry</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.map((cert, idx) => (
                      <tr key={cert.certificateNumber || idx}>
                        <td className="cell-strong"><code>{cert.certificateNumber || "—"}</code></td>
                        <td>
                          {cert.attendeeName || "—"}
                          {cert.attendeeEmail && <div className="cell-sub">{cert.attendeeEmail}</div>}
                        </td>
                        {isStaff && <td>{cert.organisationName || "—"}</td>}
                        <td>{cert.courseTitle || "—"}</td>
                        <td>{formatDateTime(cert.sessionStartsAt)}</td>
                        <td>{formatDate(cert.issuedAt)}</td>
                        <td><span className="muted">Not tracked</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                meta={{ page, pageSize, total: filtered.length }}
                page={page}
                onPageChange={setPage}
              />
            </>
          ) : (
            <EmptyState
              title="No matching certificates"
              detail={state.rows.length ? "Try clearing your search or filters." : "Issued certificates will appear here."}
            />
          )
        )}
      </section>
    </>
  );
}

export function CourseEditModal({ course, token, onSaved, onClose }) {
  const [form, setForm] = useState({
    title: course.title || "",
    category: course.category || "",
    durationMinutes: course.durationMinutes ? String(course.durationMinutes) : "",
    description: course.description || "",
    learningObjectives: course.learningObjectives || "",
    status: course.status || "active",
  });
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
    if (!form.title.trim()) {
      setError("Course title is required.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await apiRequest(`/admin/courses/${encodeURIComponent(course.id)}`, {
        token,
        method: "PATCH",
        body: {
          title: form.title.trim(),
          category: form.category.trim() || null,
          durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
          description: form.description.trim() || null,
          learningObjectives: form.learningObjectives.trim() || null,
          status: form.status,
        },
      });
      onSaved(res?.data || null);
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
      <div className="confirm-dialog course-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="edit-course-title">
        <div className="confirm-dialog-header">
          <h3 id="edit-course-title">Edit course</h3>
          <button type="button" className="confirm-close-btn" onClick={onClose} aria-label="Close modal" disabled={saving}>
            <CloseIcon size={16} />
          </button>
        </div>

        {error && <div className="alert alert-error module-notice" role="alert" style={{ marginTop: 12 }}>{error}</div>}

        <form className="course-edit-form" onSubmit={submit}>
          <div className="organisation-form-field">
            <label htmlFor="edit-course-name">Course title</label>
            <input
              id="edit-course-name"
              className="organisation-control"
              autoFocus
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </div>
          <div className="course-edit-row">
            <div className="organisation-form-field">
              <label htmlFor="edit-course-category">Category</label>
              <input
                id="edit-course-category"
                className="organisation-control"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              />
            </div>
            <div className="organisation-form-field">
              <label htmlFor="edit-course-duration">Duration (mins)</label>
              <input
                id="edit-course-duration"
                type="number"
                min={1}
                className="organisation-control"
                value={form.durationMinutes}
                onChange={(e) => setForm((f) => ({ ...f, durationMinutes: e.target.value }))}
              />
            </div>
            <div className="organisation-form-field">
              <label htmlFor="edit-course-status">Status</label>
              <select
                id="edit-course-status"
                className="organisation-control"
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
              >
                {COURSE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </select>
            </div>
          </div>
          <div className="organisation-form-field">
            <label htmlFor="edit-course-desc">Description</label>
            <textarea
              id="edit-course-desc"
              className="organisation-control"
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="organisation-form-field">
            <label htmlFor="edit-course-obj">Learning objectives</label>
            <textarea
              id="edit-course-obj"
              className="organisation-control"
              rows={3}
              value={form.learningObjectives}
              onChange={(e) => setForm((f) => ({ ...f, learningObjectives: e.target.value }))}
            />
          </div>
          <div className="confirm-dialog-actions">
            <button type="button" className="button button-secondary button-small" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="button button-primary button-small" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SessionEditForm({ session, token, onSaved, onCancel }) {
  const [form, setForm] = useState({
    startsAt: toLocalDateTimeInput(session.startsAt),
    endsAt: toLocalDateTimeInput(session.endsAt),
    location: session.location || "",
    capacity: session.capacity ? String(session.capacity) : "",
    status: session.status || "scheduled",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    const startsIso = toIsoDateTime(form.startsAt);
    if (!startsIso) {
      setError("Select a valid start date and time.");
      return;
    }
    const endsIso = form.endsAt ? toIsoDateTime(form.endsAt) : null;
    setSaving(true);
    setError("");
    try {
      const res = await apiRequest(`/admin/training-sessions/${encodeURIComponent(session.id)}`, {
        token,
        method: "PATCH",
        body: {
          startsAt: startsIso,
          endsAt: endsIso,
          location: form.location.trim() || null,
          capacity: form.capacity ? Number(form.capacity) : null,
          status: form.status,
        },
      });
      onSaved(res?.data || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="training-session-edit-form" onSubmit={submit}>
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}
      <div className="inline-form wrap-form">
        <input className="organisation-control" type="datetime-local" aria-label="Starts at" value={form.startsAt} onChange={(e) => setForm((f) => ({ ...f, startsAt: e.target.value }))} required />
        <input className="organisation-control" type="datetime-local" aria-label="Ends at" value={form.endsAt} onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))} />
        <input className="organisation-control" placeholder="Location" aria-label="Location" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} />
        <input className="organisation-control" type="number" min={1} placeholder="Capacity" aria-label="Capacity" value={form.capacity} onChange={(e) => setForm((f) => ({ ...f, capacity: e.target.value }))} />
        <select className="organisation-control" aria-label="Status" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}>
          {TRAINING_SESSION_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
        </select>
        <button type="submit" className="button button-primary button-small" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        <button type="button" className="button button-secondary button-small" onClick={onCancel} disabled={saving}>Cancel</button>
      </div>
    </form>
  );
}

export function ComplianceDependenciesPanel() {
  return (
    <section className="panel module-panel">
      <PanelHeading
        title="Compliance & training assignments"
        subtitle="Integration status of manager training workflows against the current backend API, database migrations, and RBAC configuration. No simulated assignments or invented compliance labels are shown."
      />
      <div className="lms-roadmap-grid">
        {COMPLIANCE_BACKEND_DEPENDENCIES.map((item) => (
          <article className="lms-roadmap-card" key={item.capability}>
            <div className="lms-roadmap-top">
              <span className="lms-lock-badge" aria-hidden="true"><LockIcon size={15} /></span>
              <span className="status-pill status-draft">{item.status}</span>
            </div>
            <h3>{item.capability}</h3>
            <p>{item.detail}</p>
            <div className="compliance-perm-tag"><code>{item.permission}</code></div>
          </article>
        ))}
      </div>
    </section>
  );
}
