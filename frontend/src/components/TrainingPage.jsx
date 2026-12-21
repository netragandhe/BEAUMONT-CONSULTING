import { useEffect, useState } from "react";
import { apiDownload, apiRequest, apiUpload, formatDate, label } from "../api";
import { COURSE_STATUSES, formatDateTime, toIsoDateTime, validateUploadFile } from "../constants";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  PanelHeading,
  StatusPill,
} from "./SharedUI";

export default function TrainingPage({ user, token, permissions }) {
  const isStaff = user.userType === "staff";
  const canManageCourses = isStaff && permissions.has("training.course.manage");
  const canCreateSession = isStaff && permissions.has("training.session.create");
  const canManageSession = isStaff && permissions.has("training.session.manage");
  const canUploadMaterial = canManageSession && permissions.has("document.write");
  const canAttendance = isStaff && permissions.has("training.attendance.manage");
  const canIssueCert = isStaff && permissions.has("training.certificate.issue");
  const canBookClient = !isStaff && permissions.has("client.training.book");

  const [tab, setTab] = useState("sessions");
  const [courses, setCourses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [orgs, setOrgs] = useState([]);
  const [selectedSession, setSelectedSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [courseForm, setCourseForm] = useState({ title: "", category: "", durationMinutes: "", status: "active" });
  const [sessionForm, setSessionForm] = useState({ organisationId: "", courseId: "", startsAt: "", location: "", capacity: "" });
  const [bookingForm, setBookingForm] = useState({ attendeeName: "", attendeeEmail: "" });
  const [materialFile, setMaterialFile] = useState(null);
  const [materialTitle, setMaterialTitle] = useState("");

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError("");
    const calls = [
      apiRequest(isStaff ? "/admin/courses?page=1&pageSize=100" : "/client/training/courses?page=1&pageSize=100", { token, signal: c.signal }).catch(() => ({ data: [] })),
      apiRequest(isStaff ? "/admin/training-sessions?page=1&pageSize=100" : "/client/training/sessions?page=1&pageSize=100", { token, signal: c.signal }).catch(() => ({ data: [] })),
    ];
    if (!isStaff) {
      calls.push(apiRequest("/client/training/certificates", { token, signal: c.signal }).catch(() => ({ data: [] })));
    } else {
      calls.push(apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: c.signal }).catch(() => ({ data: [] })));
    }
    Promise.all(calls)
      .then(([cRes, sRes, third]) => {
        const cRows = cRes?.data || [];
        setCourses(cRows);
        setSessions(sRes?.data || []);
        if (isStaff) {
          const oRows = third?.data || [];
          setOrgs(oRows);
          setSessionForm((f) => ({
            ...f,
            organisationId: f.organisationId || oRows[0]?.id || "",
            courseId: f.courseId || cRows[0]?.id || "",
          }));
        } else {
          setCertificates(third?.data || []);
        }
        setLoading(false);
      })
      .catch((err) => { if (!c.signal.aborted) { setError(err.message); setLoading(false); } });
    return () => c.abort();
  }, [isStaff, reload, token]);

  async function openSession(id) {
    setError("");
    try {
      const res = await apiRequest(
        isStaff ? `/admin/training-sessions/${encodeURIComponent(id)}` : `/client/training/sessions/${encodeURIComponent(id)}`,
        { token },
      );
      setSelectedSession(res.data);
    } catch (err) {
      setError(err.message);
    }
  }

  async function createCourse(e) {
    e.preventDefault();
    setError("");
    try {
      await apiRequest("/admin/courses", {
        token,
        method: "POST",
        body: {
          title: courseForm.title.trim(),
          category: courseForm.category.trim() || null,
          durationMinutes: courseForm.durationMinutes ? Number(courseForm.durationMinutes) : null,
          status: courseForm.status,
        },
      });
      setCourseForm({ title: "", category: "", durationMinutes: "", status: "active" });
      setNotice("Course created.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function createSession(e) {
    e.preventDefault();
    setError("");
    const startsIso = toIsoDateTime(sessionForm.startsAt);
    if (!startsIso) { setError("Select a valid start date and time."); return; }
    try {
      await apiRequest(`/admin/organisations/${encodeURIComponent(sessionForm.organisationId)}/training-sessions`, {
        token,
        method: "POST",
        body: {
          courseId: sessionForm.courseId,
          startsAt: startsIso,
          location: sessionForm.location.trim() || null,
          capacity: sessionForm.capacity ? Number(sessionForm.capacity) : null,
        },
      });
      setSessionForm((f) => ({ ...f, startsAt: "", location: "", capacity: "" }));
      setNotice("Training session scheduled.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function bookAttendee(e) {
    e.preventDefault();
    if (!selectedSession) return;
    setError("");
    try {
      const path = isStaff
        ? `/admin/training-sessions/${encodeURIComponent(selectedSession.id)}/bookings`
        : `/client/training/sessions/${encodeURIComponent(selectedSession.id)}/bookings`;
      await apiRequest(path, {
        token,
        method: "POST",
        body: { attendeeName: bookingForm.attendeeName.trim(), attendeeEmail: bookingForm.attendeeEmail.trim() },
      });
      setBookingForm({ attendeeName: "", attendeeEmail: "" });
      setNotice("Attendee booked.");
      await openSession(selectedSession.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleAttendance(booking) {
    setError("");
    try {
      await apiRequest(`/admin/training-bookings/${encodeURIComponent(booking.id)}/attendance`, {
        token,
        method: "PUT",
        body: { attended: !booking.attended },
      });
      await openSession(selectedSession.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function issueCertificate(booking) {
    setError("");
    try {
      await apiRequest(`/admin/training-bookings/${encodeURIComponent(booking.id)}/certificate`, {
        token,
        method: "POST",
        body: {},
      });
      setNotice("Certificate issued.");
      await openSession(selectedSession.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function uploadMaterial(e) {
    e.preventDefault();
    if (!selectedSession) return;
    const invalid = validateUploadFile(materialFile);
    if (invalid) { setError(invalid); return; }
    const fd = new FormData();
    fd.append("file", materialFile);
    if (materialTitle.trim()) fd.append("title", materialTitle.trim());
    setError("");
    try {
      await apiUpload(`/admin/training-sessions/${encodeURIComponent(selectedSession.id)}/materials/upload`, {
        token,
        formData: fd,
      });
      setMaterialFile(null);
      setMaterialTitle("");
      setNotice("Training material uploaded.");
      await openSession(selectedSession.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function downloadMaterial(docId, fallbackName) {
    setError("");
    try {
      await apiDownload(`/${isStaff ? "admin" : "client"}/documents/${encodeURIComponent(docId)}/download`, {
        token,
        fallbackFilename: fallbackName || "material",
      });
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="LEARNING & DEVELOPMENT"
        title="Training"
        subtitle="Browse courses, scheduled sessions, bookings, attendance, materials, and certificates."
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <div className="tabs-row" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "sessions"} className={`tab-btn ${tab === "sessions" ? "tab-btn-active" : ""}`} onClick={() => setTab("sessions")}>Sessions</button>
        <button type="button" role="tab" aria-selected={tab === "courses"} className={`tab-btn ${tab === "courses" ? "tab-btn-active" : ""}`} onClick={() => setTab("courses")}>Courses</button>
        {!isStaff && (
          <button type="button" role="tab" aria-selected={tab === "certificates"} className={`tab-btn ${tab === "certificates" ? "tab-btn-active" : ""}`} onClick={() => setTab("certificates")}>Certificates</button>
        )}
      </div>

      {loading && <PageLoading compact />}

      {!loading && tab === "sessions" && (
        <>
          {canCreateSession && courses.length > 0 && orgs.length > 0 && (
            <section className="panel module-panel" style={{ marginBottom: 18 }}>
              <PanelHeading title="Schedule training session" />
              <form className="inline-form wrap-form" onSubmit={createSession}>
                <select className="organisation-control" aria-label="Organisation" value={sessionForm.organisationId} onChange={(e) => setSessionForm((f) => ({ ...f, organisationId: e.target.value }))} required>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                <select className="organisation-control" aria-label="Course" value={sessionForm.courseId} onChange={(e) => setSessionForm((f) => ({ ...f, courseId: e.target.value }))} required>
                  {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
                <input className="organisation-control" type="datetime-local" value={sessionForm.startsAt} onChange={(e) => setSessionForm((f) => ({ ...f, startsAt: e.target.value }))} required />
                <input className="organisation-control" placeholder="Location" value={sessionForm.location} onChange={(e) => setSessionForm((f) => ({ ...f, location: e.target.value }))} />
                <input className="organisation-control" type="number" min={1} placeholder="Capacity" value={sessionForm.capacity} onChange={(e) => setSessionForm((f) => ({ ...f, capacity: e.target.value }))} />
                <button type="submit" className="button button-primary button-small">Schedule</button>
              </form>
            </section>
          )}

          {selectedSession && (
            <section className="panel module-panel" style={{ marginBottom: 18 }}>
              <PanelHeading
                title={selectedSession.courseTitle || "Training session"}
                subtitle={`${formatDateTime(selectedSession.startsAt)} · ${selectedSession.location || "Location TBC"}`}
                actions={<button type="button" className="button button-secondary button-small" onClick={() => setSelectedSession(null)}>Close</button>}
              />
              <div className="dashboard-grid">
                <div>
                  <h3>Materials</h3>
                  {canUploadMaterial && (
                    <form className="inline-form wrap-form" onSubmit={uploadMaterial} style={{ marginBottom: 12 }}>
                      <input type="file" onChange={(e) => setMaterialFile(e.target.files?.[0] || null)} />
                      <input className="organisation-control" placeholder="Material title" value={materialTitle} onChange={(e) => setMaterialTitle(e.target.value)} />
                      <button type="submit" className="button button-secondary button-small" disabled={!materialFile}>Upload</button>
                    </form>
                  )}
                  {selectedSession.materials?.length ? (
                    <div className="compact-list">
                      {selectedSession.materials.map((m) => (
                        <div className="compact-row" key={m.documentId || m.id}>
                          <div><strong>{m.title || m.originalFilename}</strong></div>
                          <button type="button" className="button button-secondary button-small" onClick={() => downloadMaterial(m.documentId || m.id, m.originalFilename)}>Download</button>
                        </div>
                      ))}
                    </div>
                  ) : <p className="muted">No materials attached yet.</p>}
                </div>
                <div>
                  <h3>Bookings</h3>
                  {(canManageSession || canBookClient) && (
                    <form className="inline-form wrap-form" onSubmit={bookAttendee} style={{ marginBottom: 12 }}>
                      <input className="organisation-control" placeholder="Attendee name" value={bookingForm.attendeeName} onChange={(e) => setBookingForm((f) => ({ ...f, attendeeName: e.target.value }))} required />
                      <input className="organisation-control" type="email" placeholder="Attendee email" value={bookingForm.attendeeEmail} onChange={(e) => setBookingForm((f) => ({ ...f, attendeeEmail: e.target.value }))} required />
                      <button type="submit" className="button button-primary button-small">Book</button>
                    </form>
                  )}
                  {selectedSession.bookings?.length ? (
                    <div className="compact-list">
                      {selectedSession.bookings.map((b) => (
                        <div className="compact-row" key={b.id}>
                          <div><strong>{b.attendeeName || b.userName}</strong><span>{b.attendeeEmail || b.userEmail}</span></div>
                          <div className="button-row">
                            <StatusPill status={b.attended ? "completed" : b.status}>{b.attended ? "Attended" : label(b.status)}</StatusPill>
                            {canAttendance && (
                              <button type="button" className="button button-secondary button-small" onClick={() => toggleAttendance(b)}>
                                {b.attended ? "Undo" : "Mark attended"}
                              </button>
                            )}
                            {canIssueCert && b.attended && !b.certificateIssuedAt && (
                              <button type="button" className="button button-primary button-small" onClick={() => issueCertificate(b)}>
                                Issue cert
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <p className="muted">No bookings yet.</p>}
                </div>
              </div>
            </section>
          )}

          <section className="panel table-panel">
            {sessions.length ? (
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Course</th>{isStaff && <th>Organisation</th>}<th>Starts</th><th>Location</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="cell-strong">{s.courseTitle || "—"}</td>
                        {isStaff && <td>{s.organisationName || "—"}</td>}
                        <td>{formatDateTime(s.startsAt)}</td>
                        <td>{s.location || "—"}</td>
                        <td><StatusPill status={s.status} /></td>
                        <td><button type="button" className="button button-secondary button-small" onClick={() => openSession(s.id)}>Open</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState title="No training sessions scheduled" detail="Upcoming sessions will appear here." />}
          </section>
        </>
      )}

      {!loading && tab === "courses" && (
        <>
          {canManageCourses && (
            <section className="panel module-panel" style={{ marginBottom: 18 }}>
              <PanelHeading title="Add course" />
              <form className="inline-form wrap-form" onSubmit={createCourse}>
                <input className="organisation-control" placeholder="Course title" value={courseForm.title} onChange={(e) => setCourseForm((f) => ({ ...f, title: e.target.value }))} required />
                <input className="organisation-control" placeholder="Category" value={courseForm.category} onChange={(e) => setCourseForm((f) => ({ ...f, category: e.target.value }))} />
                <input className="organisation-control" type="number" min={1} placeholder="Duration (mins)" value={courseForm.durationMinutes} onChange={(e) => setCourseForm((f) => ({ ...f, durationMinutes: e.target.value }))} />
                <select className="organisation-control" value={courseForm.status} onChange={(e) => setCourseForm((f) => ({ ...f, status: e.target.value }))}>
                  {COURSE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
                <button type="submit" className="button button-primary button-small">Create course</button>
              </form>
            </section>
          )}
          <section className="panel table-panel">
            {courses.length ? (
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Course</th><th>Category</th><th>Duration</th><th>Status</th></tr></thead>
                  <tbody>
                    {courses.map((c) => (
                      <tr key={c.id}>
                        <td className="cell-strong">{c.title}{c.description && <div className="cell-sub">{c.description}</div>}</td>
                        <td>{c.category || "—"}</td>
                        <td>{c.durationMinutes ? `${c.durationMinutes} mins` : "—"}</td>
                        <td><StatusPill status={c.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <EmptyState title="No courses available" detail="Training courses will appear here." />}
          </section>
        </>
      )}

      {!loading && tab === "certificates" && !isStaff && (
        <section className="panel table-panel">
          {certificates.length ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>Course</th><th>Attendee</th><th>Issued</th><th>Document</th></tr></thead>
                <tbody>
                  {certificates.map((cert) => (
                    <tr key={cert.id}>
                      <td className="cell-strong">{cert.courseTitle || "—"}</td>
                      <td>{cert.attendeeName || "—"}</td>
                      <td>{formatDate(cert.issuedAt)}</td>
                      <td>
                        {cert.documentId ? (
                          <button type="button" className="button button-secondary button-small" onClick={() => downloadMaterial(cert.documentId, "certificate.pdf")}>Download</button>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="No certificates issued yet" detail="Completed training certificates will appear here." />}
        </section>
      )}
    </>
  );
}
