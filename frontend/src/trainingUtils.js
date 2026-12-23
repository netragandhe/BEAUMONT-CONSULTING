/**
 * Pure presentation & aggregation helpers for D2-MP5 Manager Training Views.
 * Strictly computes derived display values from real backend payloads —
 * never invents assigned/overdue counts, compliance statuses, or expiry dates.
 */

export function computeAttendanceRate(bookings, attended) {
  const total = Number(bookings);
  const done = Number(attended);
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(done) || done < 0) {
    return null;
  }
  return Math.min(100, Math.round((done / total) * 100));
}

export function normalizeAttendanceStatus(value) {
  if (value === true || value === "Yes" || value === "yes" || value === 1) return "attended";
  if (value === false || value === "No" || value === "no" || value === 0) return "not_attended";
  return "pending";
}

export function filterAttendanceRows(rows = [], { search = "", organisationId = "", courseTitle = "", attendanceStatus = "" } = {}) {
  const q = String(search || "").trim().toLowerCase();
  return rows.filter((row) => {
    if (organisationId && row.organisationId !== organisationId) return false;
    if (courseTitle && row.courseTitle !== courseTitle) return false;
    if (attendanceStatus) {
      const normalized = normalizeAttendanceStatus(row.attended);
      if (normalized !== attendanceStatus) return false;
    }
    if (q) {
      const hay = `${row.attendeeName || ""} ${row.attendeeEmail || ""} ${row.courseTitle || ""} ${row.organisationName || ""} ${row.trainerName || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function sortAttendanceRows(rows = [], sortBy = "session_desc") {
  const copy = [...rows];
  if (sortBy === "name_asc") {
    copy.sort((a, b) => String(a.attendeeName || "").localeCompare(String(b.attendeeName || "")));
  } else if (sortBy === "course_asc") {
    copy.sort((a, b) => String(a.courseTitle || "").localeCompare(String(b.courseTitle || "")));
  } else if (sortBy === "session_asc") {
    copy.sort((a, b) => new Date(a.sessionStartsAt || 0) - new Date(b.sessionStartsAt || 0));
  } else {
    copy.sort((a, b) => new Date(b.sessionStartsAt || 0) - new Date(a.sessionStartsAt || 0));
  }
  return copy;
}

export function filterCertificateRows(rows = [], { search = "", organisationId = "", courseTitle = "" } = {}) {
  const q = String(search || "").trim().toLowerCase();
  return rows.filter((row) => {
    if (organisationId && row.organisationId !== organisationId) return false;
    if (courseTitle && row.courseTitle !== courseTitle) return false;
    if (q) {
      const hay = `${row.attendeeName || ""} ${row.attendeeEmail || ""} ${row.certificateNumber || ""} ${row.courseTitle || ""} ${row.organisationName || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function sortCertificateRows(rows = [], sortBy = "issued_desc") {
  const copy = [...rows];
  if (sortBy === "issued_asc") {
    copy.sort((a, b) => new Date(a.issuedAt || 0) - new Date(b.issuedAt || 0));
  } else if (sortBy === "name_asc") {
    copy.sort((a, b) => String(a.attendeeName || "").localeCompare(String(b.attendeeName || "")));
  } else if (sortBy === "course_asc") {
    copy.sort((a, b) => String(a.courseTitle || "").localeCompare(String(b.courseTitle || "")));
  } else {
    copy.sort((a, b) => new Date(b.issuedAt || 0) - new Date(a.issuedAt || 0));
  }
  return copy;
}

export function filterTrainingActivity(activity = []) {
  if (!Array.isArray(activity)) return [];
  return activity.filter((item) => String(item?.action || "").startsWith("training."));
}
