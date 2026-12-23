import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeAttendanceRate,
  filterAttendanceRows,
  filterCertificateRows,
  filterTrainingActivity,
  normalizeAttendanceStatus,
  sortAttendanceRows,
  sortCertificateRows,
} from "../src/trainingUtils.js";

test("computeAttendanceRate calculates strictly from real bookings/attended and returns null when empty", () => {
  assert.equal(computeAttendanceRate(0, 0), null);
  assert.equal(computeAttendanceRate(-2, 1), null);
  assert.equal(computeAttendanceRate(4, 3), 75);
  assert.equal(computeAttendanceRate(1, 1), 100);
  assert.equal(computeAttendanceRate(1, 5), 100);
});

test("normalizeAttendanceStatus handles real backend report and boolean formats", () => {
  assert.equal(normalizeAttendanceStatus("Yes"), "attended");
  assert.equal(normalizeAttendanceStatus(true), "attended");
  assert.equal(normalizeAttendanceStatus("No"), "not_attended");
  assert.equal(normalizeAttendanceStatus(false), "not_attended");
  assert.equal(normalizeAttendanceStatus(null), "pending");
  assert.equal(normalizeAttendanceStatus(""), "pending");
});

test("filterAttendanceRows and sortAttendanceRows filter by org, course, status, and search safely", () => {
  const rows = [
    {
      organisationId: "org-1",
      organisationName: "Alpha Care",
      courseTitle: "Safeguarding",
      attendeeName: "Jane Doe",
      attendeeEmail: "jane@alpha.test",
      attended: "Yes",
      sessionStartsAt: "2026-12-20T09:00:00.000Z",
    },
    {
      organisationId: "org-2",
      organisationName: "Beta Health",
      courseTitle: "First Aid",
      attendeeName: "John Smith",
      attendeeEmail: "john@beta.test",
      attended: "No",
      sessionStartsAt: "2026-12-25T09:00:00.000Z",
    },
  ];

  assert.equal(filterAttendanceRows(rows, { organisationId: "org-1" }).length, 1);
  assert.equal(filterAttendanceRows(rows, { attendanceStatus: "not_attended" })[0].attendeeName, "John Smith");
  assert.equal(filterAttendanceRows(rows, { search: "safeguarding" }).length, 1);
  assert.equal(sortAttendanceRows(rows, "session_desc")[0].attendeeName, "John Smith");
  assert.equal(sortAttendanceRows(rows, "name_asc")[0].attendeeName, "Jane Doe");
});

test("filterCertificateRows and sortCertificateRows match certificate number, holder, and dates", () => {
  const certs = [
    {
      organisationId: "org-1",
      certificateNumber: "BC-2026-00001",
      courseTitle: "Safeguarding",
      attendeeName: "Jane Doe",
      issuedAt: "2026-12-01T10:00:00.000Z",
    },
    {
      organisationId: "org-2",
      certificateNumber: "BC-2026-00002",
      courseTitle: "First Aid",
      attendeeName: "Alex Brown",
      issuedAt: "2026-12-15T10:00:00.000Z",
    },
  ];

  assert.equal(filterCertificateRows(certs, { search: "00002" })[0].attendeeName, "Alex Brown");
  assert.equal(filterCertificateRows(certs, { courseTitle: "Safeguarding" }).length, 1);
  assert.equal(sortCertificateRows(certs, "issued_desc")[0].certificateNumber, "BC-2026-00002");
  assert.equal(sortCertificateRows(certs, "name_asc")[0].attendeeName, "Alex Brown");
});

test("filterTrainingActivity keeps only training.* audit events", () => {
  const events = [
    { action: "auth.login" },
    { action: "training.course_created" },
    { action: "document.uploaded" },
    { action: "training.certificate_issued" },
  ];
  assert.deepEqual(
    filterTrainingActivity(events).map((e) => e.action),
    ["training.course_created", "training.certificate_issued"],
  );
  assert.deepEqual(filterTrainingActivity(null), []);
});
