import { useEffect, useMemo, useRef, useState } from "react";
import { apiDownload, apiRequest, apiUpload, formatDate, label } from "../api";
import {
  COURSE_STATUSES,
  TRAINING_SESSION_STATUSES,
  formatDateTime,
  toIsoDateTime,
  validateUploadFile,
} from "../constants";
import {
  AwardIcon,
  BookOpenIcon,
  CalendarIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ClockIcon,
  DownloadIcon,
  EditIcon,
  FileTextIcon,
  LockIcon,
  MapPinIcon,
  SearchIcon,
  UserIcon,
} from "./Icons";
import {
  ComplianceDependenciesPanel,
  CourseEditModal,
  ManagerAttendanceProgressPanel,
  ManagerCertificatesPanel,
  ManagerOverviewPanel,
  SessionEditForm,
} from "./ManagerTrainingViews";
import { CourseDetailLmsView, QuizAttemptView } from "./CourseLmsViewer";
import CourseBuilderPage from "./course-builder/CourseBuilderPage";
import LearnerDashboard from "./LearnerDashboard";
import TrainingAssignments from "./TrainingAssignments";
import TrainingComplianceDashboard from "./TrainingComplianceDashboard";
import { canShowLearnerDashboard } from "../learnerDashboardUtils";
import { canManageTrainingAssignments, canReadTrainingAssignments } from "../trainingAssignmentsUtils";
import { canViewTrainingComplianceDashboard } from "../trainingComplianceUtils";
import {
  CertificateCompliancePanel,
  CertificateDetailModal,
  LearnerQuizHistoryPanel,
  LearnerRenewalsPanel,
} from "./TrainingLifecycleViews";
import {
  canAccessOrgCompliance,
  certStatusLabel,
  certStatusTone,
  splitCoursesByMandatory,
} from "../trainingRecordsUtils";
import {
  EmptyState,
  NoticeBanner,
  PageHeading,
  PageLoading,
  PanelHeading,
  StatGrid,
  StatusPill,
} from "./SharedUI";

function formatDuration(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return null;
  if (mins < 60) return `${mins} mins`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${hours}h ${rem}m` : `${hours}h`;
}

function getDownloadErrorMessage(err) {
  if (err?.code === "SCAN_REQUIRED") {
    return "Security scan required: this file cannot be downloaded until it passes malware scanning.";
  }
  if (err?.status === 403) {
    return "Your role does not currently have document download access for this file. Please contact your Beaumont administrator.";
  }
  return err?.message || "Unable to download file.";
}

const LMS_PENDING_CAPABILITIES = [
  {
    title: "Structured modules, lessons & quizzes (wired)",
    detail: "Backend APIs (D1-MP5/D1-MP9) are integrated under My courses -> Open course. Quiz-lesson type requires applying pending migration 20261224100000_ct_lms_quiz_lesson_type.",
  },
  {
    title: "Private video playback streaming",
    detail: "External YouTube/Vimeo and direct http(s) videos play inline. Backend D1-MP9 playback-token byte-range streaming is ready; frontend player wiring is pending.",
  },
  {
    title: "Per-lesson completion tracking",
    detail: "Backend D1-MP10 lesson progress APIs exist; frontend completion checkboxes and server-side video resume positions are pending.",
  },
  {
    title: "Per-user course assignments & due dates",
    detail: "Backend D1-MP10 assignment and compliance APIs exist (pending migration 20261224120000_ct_training_assignments_compliance); frontend assignment UI is pending.",
  },
  {
    title: "Certificate renewals, PDFs & reminders",
    detail: "Backend D1-MP6/D1-MP11 lifecycle, branded PDF download (learner & staff), QR verification, and cron jobs exist (pending migration 20261224150000_ct_d1_mp11_pdf_emails_jobs and RBAC sync).",
  },
];

export default function TrainingPage({ user, token, permissions, sessionId = null, courseId = null, lessonId = null, quizId = null, builderMode = false, onNavigate = null }) {
  const isStaff = user.userType === "staff";
  const isLearner = !isStaff && user.clientRole === "client_learner";
  const showLearnerDashboard = canShowLearnerDashboard(user, permissions);
  const canManageCourses = isStaff && permissions.has("training.course.manage");
  const canCreateSession = isStaff && permissions.has("training.session.create");
  const canManageSession = isStaff && permissions.has("training.session.manage");
  const canUploadMaterial = canManageSession && permissions.has("document.write");
  const canAttendance = isStaff && permissions.has("training.attendance.manage");
  const canIssueCert = isStaff && permissions.has("training.certificate.issue");
  const canBookClient = !isStaff && permissions.has("client.training.book");
  const canDownloadDocs = permissions.has(isStaff ? "document.read" : "client.documents.read");
  const hasTrainingReport = permissions.has(isStaff ? "report.training.read" : "client.reports.training.read");
  const canSelfCerts = !isStaff && permissions.has("client.training.certificates.self.read");
  const canSelfQuizHistory = !isStaff && permissions.has("client.training.self.read");
  const canViewCompliance = canAccessOrgCompliance(user, permissions);
  const canViewComplianceDashboard = canViewTrainingComplianceDashboard(user, permissions);
  const canReadAssignments = canReadTrainingAssignments(user, permissions);
  const canManageAssignments = canManageTrainingAssignments(user, permissions);
  const canShowAssignmentsTab = canReadAssignments || canManageAssignments;
  const canRevokeCert = isStaff && permissions.has("training.course.manage");

  const [tab, setTab] = useState("overview");
  const [courses, setCourses] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [renewals, setRenewals] = useState([]);
  const [renewalsError, setRenewalsError] = useState("");
  const [certVerification, setCertVerification] = useState({});
  const [selectedLearnerCert, setSelectedLearnerCert] = useState(null);
  const [downloadingCertId, setDownloadingCertId] = useState("");
  const [dashboardTraining, setDashboardTraining] = useState(null);
  const [staffDashboard, setStaffDashboard] = useState(null);
  const [reportAttendanceRows, setReportAttendanceRows] = useState([]);
  const [reportCertificateRows, setReportCertificateRows] = useState([]);
  const [orgs, setOrgs] = useState([]);
  const [selectedSession, setSelectedSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null);
  const [editingSession, setEditingSession] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Client records state (aggregated from real visible session details)
  const [recordsState, setRecordsState] = useState({ status: "idle", rows: [], error: "", truncated: false });

  // Filters & sorting
  const [courseSearch, setCourseSearch] = useState("");
  const [courseCategory, setCourseCategory] = useState("");
  const [courseStatus, setCourseStatus] = useState("");
  const [courseRequirementFilter, setCourseRequirementFilter] = useState("");
  const [courseSort, setCourseSort] = useState("title_asc");
  const [expandedCourseId, setExpandedCourseId] = useState(null);

  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionCourseFilter, setSessionCourseFilter] = useState("");
  const [sessionStatusFilter, setSessionStatusFilter] = useState("");

  // Staff/client forms
  const [courseForm, setCourseForm] = useState({
    title: "",
    category: "",
    durationMinutes: "",
    description: "",
    learningObjectives: "",
    status: "active",
  });
  const [sessionForm, setSessionForm] = useState({ organisationId: "", courseId: "", startsAt: "", location: "", capacity: "" });
  const [bookingForm, setBookingForm] = useState({ attendeeName: "", attendeeEmail: "" });
  const [materialFile, setMaterialFile] = useState(null);
  const [materialTitle, setMaterialTitle] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const loadErrors = [];
    const trackError = (labelText, fallback) => (err) => {
      if (!controller.signal.aborted && err?.name !== "AbortError") {
        loadErrors.push(`${labelText}: ${err?.message || "request failed"}`);
      }
      return fallback;
    };

    const calls = [
      apiRequest(
        isStaff ? "/admin/courses?page=1&pageSize=100" : "/client/training/courses?page=1&pageSize=100",
        { token, signal: controller.signal },
      ).catch(trackError("Courses", { data: [] })),
      apiRequest(
        isStaff ? "/admin/training-sessions?page=1&pageSize=100" : "/client/training/sessions?page=1&pageSize=100",
        { token, signal: controller.signal },
      ).catch(trackError("Sessions", { data: [] })),
    ];
    if (!isStaff) {
      calls.push(apiRequest("/client/training/certificates", { token, signal: controller.signal }).catch(trackError("Certificates", { data: [] })));
      calls.push(
        !isLearner && permissions.has("client.dashboard")
          ? apiRequest("/client/dashboard", { token, signal: controller.signal }).catch(() => ({ data: null }))
          : Promise.resolve({ data: null }),
      );
      calls.push(
        canSelfCerts && !showLearnerDashboard
          ? apiRequest("/client/training/renewals", { token, signal: controller.signal }).catch((err) => {
              if (!controller.signal.aborted && err?.name !== "AbortError") {
                setRenewalsError(err?.message || "Unable to load renewal reminders.");
              }
              return { data: [] };
            })
          : Promise.resolve({ data: [] }),
      );
    } else {
      calls.push(apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: controller.signal }).catch(() => ({ data: [] })));
      calls.push(
        permissions.has("dashboard.admin")
          ? apiRequest("/admin/dashboard", { token, signal: controller.signal }).catch(() => ({ data: null }))
          : Promise.resolve({ data: null }),
      );
      if (hasTrainingReport) {
        calls.push(apiRequest("/admin/reports/training-attendance?format=json&page=1&pageSize=100", { token, signal: controller.signal }).catch(trackError("Attendance report", { data: [] })));
        calls.push(apiRequest("/admin/reports/training-certificates?format=json&page=1&pageSize=100", { token, signal: controller.signal }).catch(trackError("Certificates report", { data: [] })));
      }
    }

    setRenewalsError("");
    Promise.all(calls)
      .then(([cRes, sRes, third, fourth, fifth, sixth]) => {
        if (controller.signal.aborted) return;
        const cRows = cRes?.data || [];
        setCourses(cRows);
        setSessions(sRes?.data || []);
        if (isStaff) {
          const oRows = third?.data || [];
          setOrgs(oRows);
          setStaffDashboard(fourth?.data || null);
          if (hasTrainingReport) {
            setReportAttendanceRows(Array.isArray(fifth?.data) ? fifth.data : []);
            setReportCertificateRows(Array.isArray(sixth?.data) ? sixth.data : []);
          }
          setSessionForm((f) => ({
            ...f,
            organisationId: f.organisationId || oRows[0]?.id || "",
            courseId: f.courseId || cRows[0]?.id || "",
          }));
        } else {
          setCertificates(third?.data || []);
          setDashboardTraining(fourth?.data?.training || null);
          setRenewals(Array.isArray(fifth?.data) ? fifth.data : []);
        }
        if (loadErrors.length > 0) {
          setError(`Some training data failed to load (${loadErrors.join("; ")}).`);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err.message);
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [canSelfCerts, hasTrainingReport, isStaff, permissions, reload, token]);

  // The builder can publish, unpublish or rename a course, so refresh the lists when leaving it.
  const wasInBuilderRef = useRef(false);
  useEffect(() => {
    if (wasInBuilderRef.current && !builderMode) setReload((r) => r + 1);
    wasInBuilderRef.current = builderMode;
  }, [builderMode]);

  // Sync deep-linked /training/sessions/:sessionId route.
  useEffect(() => {
    if (!sessionId) {
      setSelectedSession(null);
      return undefined;
    }
    const controller = new AbortController();
    setSessionLoading(true);
    setError("");
    apiRequest(
      isStaff ? `/admin/training-sessions/${encodeURIComponent(sessionId)}` : `/client/training/sessions/${encodeURIComponent(sessionId)}`,
      { token, signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setSelectedSession(res?.data || null);
          setSessionLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setSelectedSession(null);
          setError(err.message);
          setSessionLoading(false);
        }
      });
    return () => controller.abort();
  }, [isStaff, sessionId, token]);

  // Load aggregated real booking/attendance records when client opens Records tab.
  useEffect(() => {
    if (isStaff || tab !== "records" || loading) return undefined;
    if (!sessions.length) {
      setRecordsState({ status: "ready", rows: [], error: "", truncated: false });
      return undefined;
    }
    const controller = new AbortController();
    const limit = 25;
    const subset = sessions.slice(0, limit);
    setRecordsState({ status: "loading", rows: [], error: "", truncated: sessions.length > limit });

    Promise.allSettled(
      subset.map((s) => apiRequest(`/client/training/sessions/${encodeURIComponent(s.id)}`, { token, signal: controller.signal })),
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        const aggregated = [];
        for (const result of results) {
          if (result.status !== "fulfilled" || !result.value?.data) continue;
          const sess = result.value.data;
          for (const booking of sess.bookings || []) {
            aggregated.push({
              ...booking,
              courseTitle: sess.courseTitle,
              courseCategory: sess.courseCategory,
              sessionStartsAt: sess.startsAt,
              sessionStatus: sess.status,
              trainerName: sess.trainerName,
              location: sess.location,
            });
          }
        }
        aggregated.sort((a, b) => new Date(b.sessionStartsAt || 0) - new Date(a.sessionStartsAt || 0));
        setRecordsState({ status: "ready", rows: aggregated, error: "", truncated: sessions.length > limit });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setRecordsState({ status: "error", rows: [], error: err.message, truncated: false });
        }
      });

    return () => controller.abort();
  }, [isStaff, loading, sessions, tab, token]);

  async function refreshSession(id) {
    setError("");
    setSessionLoading(true);
    try {
      const res = await apiRequest(
        isStaff ? `/admin/training-sessions/${encodeURIComponent(id)}` : `/client/training/sessions/${encodeURIComponent(id)}`,
        { token },
      );
      setSelectedSession(res?.data || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSessionLoading(false);
    }
  }

  function openSession(id) {
    if (onNavigate) {
      onNavigate(`/training/sessions/${encodeURIComponent(id)}`);
    } else {
      setTab("sessions");
      refreshSession(id);
    }
  }

  function closeSession() {
    setSelectedSession(null);
    if (onNavigate && sessionId) {
      onNavigate("/training");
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
          description: courseForm.description.trim() || null,
          learningObjectives: courseForm.learningObjectives.trim() || null,
          status: courseForm.status,
        },
      });
      setCourseForm({ title: "", category: "", durationMinutes: "", description: "", learningObjectives: "", status: "active" });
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
    if (!startsIso) {
      setError("Select a valid start date and time.");
      return;
    }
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
      await refreshSession(selectedSession.id);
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
      await refreshSession(selectedSession.id);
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
      await refreshSession(selectedSession.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function uploadMaterial(e) {
    e.preventDefault();
    if (!selectedSession) return;
    const invalid = validateUploadFile(materialFile);
    if (invalid) {
      setError(invalid);
      return;
    }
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
      await refreshSession(selectedSession.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function downloadDocument(docId, fallbackName) {
    setError("");
    setNotice("");
    if (!canDownloadDocs) {
      setError("Your role does not currently have document download access for this file. Please contact your Beaumont administrator.");
      return;
    }
    try {
      const info = await apiDownload(`/${isStaff ? "admin" : "client"}/documents/${encodeURIComponent(docId)}/download`, {
        token,
        fallbackFilename: fallbackName || "training-material",
      });
      setNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      setError(getDownloadErrorMessage(err));
    }
  }

  async function downloadLearnerCertificatePdf(cert) {
    setError("");
    setNotice("");
    setDownloadingCertId(cert.id);
    try {
      const info = await apiDownload(`/client/training/certificates/${encodeURIComponent(cert.id)}/download`, {
        token,
        fallbackFilename: `certificate-${cert.certificateNumber || cert.id}.pdf`,
      });
      setNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingCertId("");
    }
  }

  async function loadCertVerification(cert) {
    setError("");
    try {
      const res = await apiRequest(`/client/training/certificates/${encodeURIComponent(cert.id)}/verification`, { token });
      if (res?.data?.verificationCode) {
        setCertVerification((prev) => ({ ...prev, [cert.id]: res.data.verificationCode }));
      }
    } catch (err) {
      setError(err.message);
    }
  }

  const courseCategories = useMemo(() => {
    const set = new Set();
    for (const c of courses) {
      if (c.category) set.add(c.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    const list = courses.filter((c) => {
      if (courseCategory && c.category !== courseCategory) return false;
      if (isStaff && courseStatus && c.status !== courseStatus) return false;
      if (courseRequirementFilter === "mandatory" && !c.isMandatory) return false;
      if (courseRequirementFilter === "optional" && c.isMandatory) return false;
      if (q) {
        const hay = `${c.title || ""} ${c.description || ""} ${c.category || ""} ${c.learningObjectives || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorted = [...list];
    if (courseSort === "title_asc") sorted.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));
    else if (courseSort === "duration_asc") sorted.sort((a, b) => (Number(a.durationMinutes) || Infinity) - (Number(b.durationMinutes) || Infinity));
    else if (courseSort === "duration_desc") sorted.sort((a, b) => (Number(b.durationMinutes) || 0) - (Number(a.durationMinutes) || 0));
    else if (courseSort === "newest") sorted.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return sorted;
  }, [courseCategory, courseRequirementFilter, courseSearch, courseSort, courseStatus, courses, isStaff]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    return sessions.filter((s) => {
      if (sessionCourseFilter && s.courseId !== sessionCourseFilter) return false;
      if (sessionStatusFilter && s.status !== sessionStatusFilter) return false;
      if (q) {
        const hay = `${s.courseTitle || ""} ${s.organisationName || ""} ${s.trainerName || ""} ${s.location || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sessionCourseFilter, sessionSearch, sessionStatusFilter, sessions]);

  const upcomingSessions = useMemo(() => {
    const now = Date.now();
    return sessions
      .filter((s) => s.status === "scheduled" && new Date(s.startsAt || 0).getTime() >= now - 86400000)
      .sort((a, b) => new Date(a.startsAt || 0) - new Date(b.startsAt || 0));
  }, [sessions]);

  const { mandatory: mandatoryCourses, optional: optionalCourses } = useMemo(
    () => splitCoursesByMandatory(courses),
    [courses],
  );

  const overviewStats = useMemo(() => {
    const stats = [
      { label: "Available courses", value: courses.length, note: `${mandatoryCourses.length} mandatory · ${optionalCourses.length} optional`, tone: "blue" },
      { label: "Training sessions", value: sessions.length, note: `${upcomingSessions.length} upcoming`, tone: "violet" },
    ];
    if (dashboardTraining) {
      stats.push({
        label: "Attendance recorded",
        value: dashboardTraining.attended ?? 0,
        note: `${dashboardTraining.bookings ?? 0} total bookings`,
        tone: "amber",
      });
      stats.push({
        label: "Certificates earned",
        value: dashboardTraining.certificatesIssued ?? certificates.length,
        note: `${renewals.length} renewal${renewals.length === 1 ? "" : "s"} due`,
        tone: "green",
      });
    } else {
      stats.push({
        label: "Certificates earned",
        value: certificates.length,
        note: `${renewals.length} renewal${renewals.length === 1 ? "" : "s"} due`,
        tone: "green",
      });
    }
    return stats;
  }, [certificates.length, courses.length, dashboardTraining, mandatoryCourses.length, optionalCourses.length, renewals.length, sessions.length, upcomingSessions.length]);

  const tabs = isStaff
    ? [
        { id: "overview", label: "Overview" },
        { id: "sessions", label: "Sessions" },
        { id: "courses", label: "Courses" },
        ...(hasTrainingReport ? [
          { id: "progress", label: "Attendance & progress" },
          { id: "certificates", label: "Certificates" },
        ] : []),
        { id: "compliance", label: "Compliance & certificates" },
        ...(canShowAssignmentsTab ? [{ id: "assignments", label: "Assignments" }] : []),
      ]
    : [
        { id: "overview", label: showLearnerDashboard ? "My dashboard" : "Overview" },
        { id: "courses", label: "My courses" },
        { id: "sessions", label: "Sessions" },
        { id: "records", label: "Training records" },
        ...(hasTrainingReport ? [{ id: "progress", label: "Team progress" }] : []),
        ...(canViewCompliance ? [{ id: "compliance", label: "Compliance" }] : []),
        ...(canShowAssignmentsTab ? [{ id: "assignments", label: "Assignments" }] : []),
        { id: "certificates", label: "Certificates" },
      ];

  function viewCourseSessions(courseId) {
    setSessionCourseFilter(courseId);
    setSessionStatusFilter("");
    setSessionSearch("");
    setTab("sessions");
  }

  // Dedicated route-synced Course Builder (Stage 1: Units & Lessons)
  if (courseId && builderMode) {
    return (
      <CourseBuilderPage
        courseId={courseId}
        isStaff={isStaff}
        permissions={permissions}
        token={token}
        onNavigate={onNavigate || (() => {})}
      />
    );
  }

  // Dedicated route-synced Course / Lesson LMS Viewer (D2-MP8)
  if (courseId) {
    return (
      <CourseDetailLmsView
        courseId={courseId}
        initialLessonId={lessonId}
        isStaff={isStaff}
        permissions={permissions}
        token={token}
        onNavigate={onNavigate || (() => {})}
      />
    );
  }

  // Dedicated route-synced Quiz Runner & Attempt History (D2-MP8)
  if (quizId) {
    return (
      <QuizAttemptView
        key={quizId}
        quizId={quizId}
        isStaff={isStaff}
        token={token}
        permissions={permissions}
        onNavigate={onNavigate || (() => {})}
      />
    );
  }

  // Dedicated route-synced Session Detail view when opened via /training/sessions/:sessionId
  if (selectedSession || sessionLoading) {
    return (
      <>
        <PageHeading
          eyebrow={isStaff ? "TRAINING SESSION" : "LEARNING SESSION"}
          title={selectedSession?.courseTitle || "Loading session…"}
          subtitle={
            selectedSession
              ? `${selectedSession.organisationName || "Training"}${selectedSession.courseCategory ? ` · ${label(selectedSession.courseCategory)}` : ""}`
              : "Retrieving session details, materials, and bookings."
          }
          actions={
            <div className="button-row">
              {canManageSession && selectedSession && (
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => setEditingSession((v) => !v)}
                >
                  <EditIcon size={14} /> {editingSession ? "Close editor" : "Edit session"}
                </button>
              )}
              <button type="button" className="button button-secondary button-small" onClick={() => { setEditingSession(false); closeSession(); }}>
                <ChevronLeftIcon size={15} /> Back to training
              </button>
            </div>
          }
        />
        <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
        {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}
        {sessionLoading && !selectedSession ? (
          <PageLoading compact />
        ) : selectedSession ? (
          <section className="panel module-panel">
            {editingSession && canManageSession && (
              <div className="training-session-edit-wrap">
                <SessionEditForm
                  session={selectedSession}
                  token={token}
                  onSaved={(updated) => {
                    if (updated) setSelectedSession(updated);
                    else refreshSession(selectedSession.id);
                    setEditingSession(false);
                    setNotice("Training session updated.");
                    setReload((r) => r + 1);
                  }}
                  onCancel={() => setEditingSession(false)}
                />
              </div>
            )}
            <div className="session-detail-meta">
              <div className="session-meta-item">
                <CalendarIcon size={15} />
                <div>
                  <span className="meta-label">Starts</span>
                  <strong>{formatDateTime(selectedSession.startsAt)}</strong>
                </div>
              </div>
              {selectedSession.endsAt && (
                <div className="session-meta-item">
                  <CalendarIcon size={15} />
                  <div>
                    <span className="meta-label">Ends</span>
                    <strong>{formatDateTime(selectedSession.endsAt)}</strong>
                  </div>
                </div>
              )}
              <div className="session-meta-item">
                <MapPinIcon size={15} />
                <div>
                  <span className="meta-label">Location</span>
                  <strong>{selectedSession.location || "Location TBC"}</strong>
                </div>
              </div>
              <div className="session-meta-item">
                <UserIcon size={15} />
                <div>
                  <span className="meta-label">Trainer</span>
                  <strong>{selectedSession.trainerName || "Trainer TBC"}</strong>
                </div>
              </div>
              {selectedSession.durationMinutes && (
                <div className="session-meta-item">
                  <ClockIcon size={15} />
                  <div>
                    <span className="meta-label">Duration</span>
                    <strong>{formatDuration(selectedSession.durationMinutes)}</strong>
                  </div>
                </div>
              )}
              <div className="session-meta-item">
                <StatusPill status={selectedSession.status} />
                {selectedSession.capacity ? <span className="meta-label">Capacity: {selectedSession.capacity}</span> : null}
              </div>
            </div>

            <div className="dashboard-grid training-detail-grid">
              <div className="training-detail-section">
                <div className="training-section-title">
                  <FileTextIcon size={16} />
                  <h3>Learning materials</h3>
                </div>
                {canUploadMaterial && (
                  <form className="inline-form wrap-form" onSubmit={uploadMaterial} style={{ marginBottom: 14 }}>
                    <input type="file" onChange={(e) => setMaterialFile(e.target.files?.[0] || null)} />
                    <input
                      className="organisation-control"
                      placeholder="Material title"
                      value={materialTitle}
                      onChange={(e) => setMaterialTitle(e.target.value)}
                    />
                    <button type="submit" className="button button-secondary button-small" disabled={!materialFile}>Upload</button>
                  </form>
                )}
                {!isStaff && !canDownloadDocs && selectedSession.materials?.length > 0 && (
                  <p className="training-inline-note">
                    <LockIcon size={14} /> Document downloads require document-read permission on your role. Contact your Beaumont administrator if you need access.
                  </p>
                )}
                {selectedSession.materials?.length ? (
                  <div className="compact-list">
                    {selectedSession.materials.map((m) => {
                      const docId = m.documentId || m.id;
                      return (
                        <div className="compact-row" key={docId}>
                          <div>
                            <strong>{m.title || "Training material"}</strong>
                            <span>
                              {m.currentVersionNumber ? `Version ${m.currentVersionNumber}` : "Shared document"}
                              {m.visibility ? ` · ${label(m.visibility)}` : ""}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={!canDownloadDocs}
                            onClick={() => downloadDocument(docId, m.title || "training-material")}
                          >
                            <DownloadIcon size={14} /> Download
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="muted">No learning materials attached to this session yet.</p>
                )}
              </div>

              <div className="training-detail-section">
                <div className="training-section-title">
                  <CheckCircleIcon size={16} />
                  <h3>{isLearner ? "Your booking & attendance" : "Bookings & attendance"}</h3>
                </div>
                {(canManageSession || canBookClient) && (
                  <form className="inline-form wrap-form" onSubmit={bookAttendee} style={{ marginBottom: 14 }}>
                    <input
                      className="organisation-control"
                      placeholder="Attendee name"
                      value={bookingForm.attendeeName}
                      onChange={(e) => setBookingForm((f) => ({ ...f, attendeeName: e.target.value }))}
                      required
                    />
                    <input
                      className="organisation-control"
                      type="email"
                      placeholder="Attendee email"
                      value={bookingForm.attendeeEmail}
                      onChange={(e) => setBookingForm((f) => ({ ...f, attendeeEmail: e.target.value }))}
                      required
                    />
                    <button type="submit" className="button button-primary button-small">Book attendee</button>
                  </form>
                )}
                {selectedSession.bookings?.length ? (
                  <div className="compact-list">
                    {selectedSession.bookings.map((b) => (
                      <div className="compact-row training-booking-row" key={b.id}>
                        <div>
                          <strong>{b.attendeeName || b.userName || "Attendee"}</strong>
                          <span>
                            {b.attendeeEmail || b.userEmail || ""}
                            {b.certificateNumber ? ` · Cert ${b.certificateNumber}` : ""}
                          </span>
                        </div>
                        <div className="button-row">
                          <StatusPill status={b.attended ? "completed" : b.status}>
                            {b.attended ? "Attended" : label(b.status)}
                          </StatusPill>
                          {b.certificateDocumentId && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={!canDownloadDocs}
                              onClick={() => downloadDocument(b.certificateDocumentId, `${b.certificateNumber || "certificate"}.pdf`)}
                            >
                              <DownloadIcon size={14} /> Cert
                            </button>
                          )}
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
                ) : (
                  <p className="muted">No bookings recorded for this session yet.</p>
                )}
              </div>
            </div>
          </section>
        ) : null}
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow={isStaff ? "LEARNING & DEVELOPMENT" : isLearner ? "LEARNER PORTAL" : "LEARNING & DEVELOPMENT"}
        title={isLearner ? "My training" : "Training"}
        subtitle={
          isLearner
            ? "Access your booked sessions, learning materials, attendance history, and earned certificates."
            : "Browse courses, scheduled sessions, bookings, attendance, materials, and certificates."
        }
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {isLearner && (
        <div className="training-scope-banner" role="note">
          <LockIcon size={15} />
          <span>Learner scope: you see your own booked sessions, attendance records, and earned certificates only.</span>
        </div>
      )}

      <div className="tabs-row training-tabs" role="tablist" aria-label="Training sections">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab-btn ${tab === item.id ? "tab-btn-active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && <PageLoading compact />}

      {!loading && tab === "overview" && isStaff && (
        <ManagerOverviewPanel
          courses={courses}
          sessions={sessions}
          dashboardData={staffDashboard}
          attendanceRows={reportAttendanceRows}
          certificateRows={reportCertificateRows}
          hasTrainingReport={hasTrainingReport}
          onOpenSession={openSession}
          onSwitchTab={setTab}
        />
      )}

      {!loading && tab === "overview" && showLearnerDashboard && (
        <LearnerDashboard
          token={token}
          permissions={permissions}
          certificates={certificates}
          onNavigate={onNavigate}
          onOpenCertificatesTab={() => setTab("certificates")}
        />
      )}

      {!loading && tab === "overview" && !isStaff && !showLearnerDashboard && (
        <>
          <StatGrid stats={overviewStats} />

          {canSelfCerts && (
            <div style={{ marginTop: 18 }}>
              <LearnerRenewalsPanel
                renewals={renewals}
                loading={false}
                error={renewalsError}
                token={token}
                onNavigate={onNavigate}
                onError={setError}
                onNotice={setNotice}
              />
            </div>
          )}

          <div className="dashboard-grid training-overview-grid">
            <section className="panel module-panel">
              <PanelHeading
                title="Upcoming sessions"
                subtitle="Your scheduled training sessions."
                actions={
                  <button type="button" className="button button-secondary button-small" onClick={() => setTab("sessions")}>
                    View all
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
                      onClick={() => openSession(s.id)}
                    >
                      <span className="file-mark" aria-hidden="true"><CalendarIcon size={16} /></span>
                      <div>
                        <strong>{s.courseTitle || "Training session"}</strong>
                        <span>
                          {formatDateTime(s.startsAt)}
                          {s.location ? ` · ${s.location}` : ""}
                        </span>
                      </div>
                      <StatusPill status={s.status} />
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No upcoming sessions"
                  detail={
                    isLearner
                      ? "Sessions will appear here once your organisation books you onto a training session."
                      : "Scheduled training sessions for your organisation will appear here."
                  }
                />
              )}
            </section>

            <section className="panel module-panel">
              <PanelHeading
                title="Earned certificates"
                subtitle="Official completion certificates issued to you or your team."
                actions={
                  <button type="button" className="button button-secondary button-small" onClick={() => setTab("certificates")}>
                    View all
                  </button>
                }
              />
              {certificates.length ? (
                <div className="compact-list">
                  {certificates.slice(0, 5).map((cert) => (
                    <div className="compact-row" key={cert.id}>
                      <span className="file-mark" aria-hidden="true"><AwardIcon size={16} /></span>
                      <div>
                        <strong>{cert.courseTitle || "Certificate"}</strong>
                        <span>
                          {cert.certificateNumber || "Issued"} · {formatDate(cert.issuedAt)}
                        </span>
                      </div>
                      {cert.documentId && canDownloadDocs ? (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => downloadDocument(cert.documentId, `${cert.certificateNumber || "certificate"}.pdf`)}
                        >
                          <DownloadIcon size={14} /> PDF
                        </button>
                      ) : (
                        <StatusPill status="completed">Issued</StatusPill>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title="No certificates issued yet"
                  detail="Certificates appear here automatically once attendance is verified and issued."
                />
              )}
            </section>
          </div>

          <section className="panel module-panel training-catalog-preview">
            <PanelHeading
              title="Available courses"
              subtitle="Active Beaumont training catalogue."
              actions={
                <button type="button" className="button button-secondary button-small" onClick={() => setTab("courses")}>
                  Browse catalogue
                </button>
              }
            />
            {courses.length ? (
              <div className="course-grid">
                {courses.slice(0, 4).map((course) => (
                  <article className="course-card" key={course.id}>
                    <div className="course-card-top">
                      <span className="course-icon-badge" aria-hidden="true"><BookOpenIcon size={17} /></span>
                      <StatusPill status={course.status} />
                    </div>
                    <h3>{course.title}</h3>
                    {course.description && <p className="course-card-desc">{course.description}</p>}
                    <div className="course-card-meta">
                      {course.category && <span>{label(course.category)}</span>}
                      {formatDuration(course.durationMinutes) && <span>{formatDuration(course.durationMinutes)}</span>}
                    </div>
                    <div className="course-card-actions">
                      {onNavigate && (
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={() => onNavigate(`/training/courses/${encodeURIComponent(course.id)}`)}
                        >
                          Open course
                        </button>
                      )}
                      <button type="button" className="button button-secondary button-small" onClick={() => viewCourseSessions(course.id)}>
                        View sessions
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState title="No active courses yet" detail="Active courses published by Beaumont will appear here." />
            )}
          </section>
        </>
      )}

      {!loading && tab === "sessions" && (
        <>
          {canCreateSession && courses.length > 0 && orgs.length > 0 && (
            <section className="panel module-panel training-form-panel">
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

          <section className="panel module-panel training-filter-bar">
            <div className="training-filters">
              <div className="training-search-wrap">
                <SearchIcon size={15} />
                <input
                  className="organisation-control training-search-input"
                  type="search"
                  placeholder="Search sessions, trainers, locations…"
                  value={sessionSearch}
                  onChange={(e) => setSessionSearch(e.target.value)}
                  aria-label="Search sessions"
                />
              </div>
              <select
                className="organisation-control"
                value={sessionCourseFilter}
                onChange={(e) => setSessionCourseFilter(e.target.value)}
                aria-label="Filter by course"
              >
                <option value="">All courses</option>
                {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
              <select
                className="organisation-control"
                value={sessionStatusFilter}
                onChange={(e) => setSessionStatusFilter(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="">All statuses</option>
                {TRAINING_SESSION_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
              </select>
              {(sessionSearch || sessionCourseFilter || sessionStatusFilter) && (
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => { setSessionSearch(""); setSessionCourseFilter(""); setSessionStatusFilter(""); }}
                >
                  Clear
                </button>
              )}
            </div>
          </section>

          <section className="panel table-panel">
            {filteredSessions.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Course</th>
                      {isStaff && <th>Organisation</th>}
                      <th>Trainer</th>
                      <th>Starts</th>
                      <th>Location</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSessions.map((s) => (
                      <tr key={s.id}>
                        <td className="cell-strong">
                          {s.courseTitle || "—"}
                          {formatDuration(s.durationMinutes) && <div className="cell-sub">{formatDuration(s.durationMinutes)}</div>}
                        </td>
                        {isStaff && <td>{s.organisationName || "—"}</td>}
                        <td>{s.trainerName || "TBC"}</td>
                        <td>{formatDateTime(s.startsAt)}</td>
                        <td>{s.location || "—"}</td>
                        <td><StatusPill status={s.status} /></td>
                        <td>
                          <button type="button" className="button button-secondary button-small" onClick={() => openSession(s.id)}>
                            Open
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="No matching training sessions"
                detail={
                  sessions.length
                    ? "Try adjusting your search or status filters."
                    : "Upcoming sessions will appear here once scheduled."
                }
              />
            )}
          </section>
        </>
      )}

      {!loading && tab === "courses" && (
        <>
          {canManageCourses && (
            <section className="panel module-panel training-form-panel">
              <PanelHeading title="Add course" />
              <form className="training-create-course-form" onSubmit={createCourse}>
                <div className="inline-form wrap-form">
                  <input className="organisation-control" placeholder="Course title" value={courseForm.title} onChange={(e) => setCourseForm((f) => ({ ...f, title: e.target.value }))} required />
                  <input className="organisation-control" placeholder="Category" value={courseForm.category} onChange={(e) => setCourseForm((f) => ({ ...f, category: e.target.value }))} />
                  <input className="organisation-control" type="number" min={1} placeholder="Duration (mins)" value={courseForm.durationMinutes} onChange={(e) => setCourseForm((f) => ({ ...f, durationMinutes: e.target.value }))} />
                  <select className="organisation-control" value={courseForm.status} onChange={(e) => setCourseForm((f) => ({ ...f, status: e.target.value }))}>
                    {COURSE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                  </select>
                </div>
                <div className="inline-form wrap-form">
                  <input className="organisation-control" placeholder="Description (optional)" value={courseForm.description} onChange={(e) => setCourseForm((f) => ({ ...f, description: e.target.value }))} />
                  <input className="organisation-control" placeholder="Learning objectives (optional)" value={courseForm.learningObjectives} onChange={(e) => setCourseForm((f) => ({ ...f, learningObjectives: e.target.value }))} />
                  <button type="submit" className="button button-primary button-small">Create course</button>
                </div>
              </form>
            </section>
          )}

          <section className="panel module-panel training-filter-bar">
            <div className="training-filters">
              <div className="training-search-wrap">
                <SearchIcon size={15} />
                <input
                  className="organisation-control training-search-input"
                  type="search"
                  placeholder="Search courses…"
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  aria-label="Search courses"
                />
              </div>
              <select
                className="organisation-control"
                value={courseCategory}
                onChange={(e) => setCourseCategory(e.target.value)}
                aria-label="Filter by category"
              >
                <option value="">All categories</option>
                {courseCategories.map((cat) => <option key={cat} value={cat}>{label(cat)}</option>)}
              </select>
              <select
                className="organisation-control"
                value={courseRequirementFilter}
                onChange={(e) => setCourseRequirementFilter(e.target.value)}
                aria-label="Filter by requirement"
              >
                <option value="">All types</option>
                <option value="mandatory">Mandatory</option>
                <option value="optional">Optional</option>
              </select>
              {isStaff && (
                <select
                  className="organisation-control"
                  value={courseStatus}
                  onChange={(e) => setCourseStatus(e.target.value)}
                  aria-label="Filter by status"
                >
                  <option value="">All statuses</option>
                  {COURSE_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
                </select>
              )}
              <select
                className="organisation-control"
                value={courseSort}
                onChange={(e) => setCourseSort(e.target.value)}
                aria-label="Sort courses"
              >
                <option value="title_asc">Title (A–Z)</option>
                <option value="duration_asc">Shortest duration</option>
                <option value="duration_desc">Longest duration</option>
                <option value="newest">Newest first</option>
              </select>
            </div>
          </section>

          {filteredCourses.length ? (
            <div className="course-grid">
              {filteredCourses.map((c) => {
                const isExpanded = expandedCourseId === c.id;
                const durationLabel = formatDuration(c.durationMinutes);
                return (
                  <article className="course-card" key={c.id}>
                    <div className="course-card-top">
                      <span className="course-icon-badge" aria-hidden="true"><BookOpenIcon size={17} /></span>
                      <div className="button-row">
                        {c.isMandatory && <span className="status-pill status-on_hold">Mandatory</span>}
                        <StatusPill status={c.status} />
                      </div>
                    </div>
                    <h3>{c.title}</h3>
                    <p className="course-card-desc">
                      {c.description || "Session-based Beaumont training course. View scheduled sessions for dates and materials."}
                    </p>
                    <div className="course-card-meta">
                      {c.category && <span>{label(c.category)}</span>}
                      {durationLabel && <span>{durationLabel}</span>}
                    </div>
                    {c.learningObjectives && (
                      <div className="course-objectives">
                        <button
                          type="button"
                          className="text-link-button"
                          onClick={() => setExpandedCourseId(isExpanded ? null : c.id)}
                          aria-expanded={isExpanded}
                        >
                          {isExpanded ? "Hide objectives" : "View learning objectives"}
                        </button>
                        {isExpanded && <p className="course-objectives-text">{c.learningObjectives}</p>}
                      </div>
                    )}
                    <div className="course-card-actions">
                      {onNavigate && (
                        <button
                          type="button"
                          className="button button-primary button-small"
                          onClick={() => onNavigate(`/training/courses/${encodeURIComponent(c.id)}`)}
                        >
                          Open course
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        onClick={() => viewCourseSessions(c.id)}
                      >
                        View sessions
                      </button>
                      {canManageCourses && (
                        <>
                          <button
                            type="button"
                            className="button button-primary button-small"
                            onClick={() => onNavigate && onNavigate(`/training/courses/${encodeURIComponent(c.id)}/builder`)}
                          >
                            Course builder
                          </button>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => setEditingCourse(c)}
                          >
                            <EditIcon size={14} /> Edit
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <section className="panel table-panel">
              <EmptyState
                title="No matching courses"
                detail={
                  courses.length
                    ? "Try clearing your search or category filter."
                    : showLearnerDashboard
                      ? "Courses appear here once they are assigned to you."
                      : "Training courses will appear here."
                }
              />
            </section>
          )}
        </>
      )}

      {!loading && tab === "records" && !isStaff && (
        <>
          <section className="panel table-panel">
          <PanelHeading
            title="Training records"
            subtitle="Real booking, attendance, and certificate records across your visible training sessions."
          />
          {recordsState.truncated && (
            <div className="training-inline-note training-panel-note">
              Showing bookings from your first 25 visible sessions. Open individual sessions for older history.
            </div>
          )}
          {recordsState.status === "loading" && <PageLoading compact message="Loading training records…" />}
          {recordsState.status === "error" && (
            <div className="alert alert-error module-notice" role="alert">{recordsState.error}</div>
          )}
          {recordsState.status === "ready" && (
            recordsState.rows.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Session date</th>
                      <th>Trainer</th>
                      <th>Attendee</th>
                      <th>Attendance</th>
                      <th>Certificate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recordsState.rows.map((row) => (
                      <tr key={row.id}>
                        <td className="cell-strong">
                          <button type="button" className="table-link-button" onClick={() => openSession(row.sessionId)}>
                            {row.courseTitle || "Training session"}
                          </button>
                          {row.courseCategory && <div className="cell-sub">{label(row.courseCategory)}</div>}
                        </td>
                        <td>{formatDateTime(row.sessionStartsAt)}</td>
                        <td>{row.trainerName || "TBC"}</td>
                        <td>{row.attendeeName || "—"}</td>
                        <td>
                          <StatusPill status={row.attended ? "completed" : row.status}>
                            {row.attended ? "Attended" : row.attended === false ? "Absent" : label(row.status)}
                          </StatusPill>
                        </td>
                        <td>
                          {row.certificateNumber ? (
                            <div className="record-cert-cell">
                              <span>{row.certificateNumber}</span>
                              {row.certificateDocumentId && canDownloadDocs && (
                                <button
                                  type="button"
                                  className="button button-secondary button-small"
                                  onClick={() => downloadDocument(row.certificateDocumentId, `${row.certificateNumber}.pdf`)}
                                >
                                  <DownloadIcon size={14} /> PDF
                                </button>
                              )}
                            </div>
                          ) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="No training records yet"
                detail="Your bookings, attendance outcomes, and certificate numbers will appear here."
              />
            )
          )}
        </section>
          {canSelfQuizHistory && <LearnerQuizHistoryPanel token={token} onNavigate={onNavigate} />}
        </>
      )}

      {!loading && tab === "certificates" && !isStaff && (
        <section className="panel table-panel">
          <PanelHeading
            title="Certificates"
            subtitle="Official Beaumont certificates with real expiry status, generated PDF downloads, and verification codes."
          />
          {certificates.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Course</th>
                    <th>Certificate number</th>
                    <th>Source</th>
                    <th>Status</th>
                    <th>Issued</th>
                    <th>Expiry</th>
                    <th>Document</th>
                  </tr>
                </thead>
                <tbody>
                  {certificates.map((cert) => {
                    const vCode = certVerification[cert.id];
                    return (
                      <tr key={cert.id}>
                        <td className="cell-strong">
                          {cert.sessionId ? (
                            <button type="button" className="table-link-button" onClick={() => openSession(cert.sessionId)}>
                              {cert.courseTitle || "—"}
                            </button>
                          ) : (
                            cert.courseTitle || "—"
                          )}
                          {vCode && <div className="cell-sub">Code: <code>{vCode}</code></div>}
                        </td>
                        <td><code>{cert.certificateNumber || "—"}</code></td>
                        <td>{label(cert.source || "session")}</td>
                        <td>
                          <StatusPill status={certStatusTone(cert.status)}>
                            {certStatusLabel(cert.status)}
                          </StatusPill>
                        </td>
                        <td>{formatDate(cert.issuedAt)}</td>
                        <td>{cert.expiresOn || "No expiry"}</td>
                        <td>
                          <div className="button-row">
                            {canSelfCerts && cert.status !== "revoked" ? (
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={downloadingCertId === cert.id}
                                onClick={() => downloadLearnerCertificatePdf(cert)}
                              >
                                <DownloadIcon size={14} /> {downloadingCertId === cert.id ? "PDF…" : "PDF"}
                              </button>
                            ) : cert.documentId && canDownloadDocs ? (
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => downloadDocument(cert.documentId, `${cert.certificateNumber || "certificate"}.pdf`)}
                              >
                                <DownloadIcon size={14} /> Download
                              </button>
                            ) : (
                              <span className="muted">{cert.status === "revoked" ? "Revoked" : "—"}</span>
                            )}
                            {canSelfCerts && (
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => setSelectedLearnerCert(cert)}
                              >
                                Details
                              </button>
                            )}
                            {canSelfCerts && !vCode && (
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => loadCertVerification(cert)}
                              >
                                Verify
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="No certificates issued yet"
              detail="Completed training certificates will appear here once issued by your trainer or passed assessment."
            />
          )}
        </section>
      )}

      {!loading && tab === "progress" && hasTrainingReport && (
        <ManagerAttendanceProgressPanel
          token={token}
          isStaff={isStaff}
          orgs={orgs}
          courses={courses}
          certificateRows={isStaff ? reportCertificateRows : certificates}
          initialRows={isStaff ? reportAttendanceRows : null}
          onError={setError}
          onNotice={setNotice}
        />
      )}

      {!loading && tab === "certificates" && isStaff && hasTrainingReport && (
        <ManagerCertificatesPanel
          token={token}
          isStaff={isStaff}
          orgs={orgs}
          courses={courses}
          initialRows={reportCertificateRows}
          onError={setError}
          onNotice={setNotice}
        />
      )}

      {!loading && tab === "compliance" && (
        <>
          {canViewComplianceDashboard && (
            <TrainingComplianceDashboard
              token={token}
              isStaff={isStaff}
              orgs={orgs}
              courses={courses}
            />
          )}
          {canViewCompliance && (
            <CertificateCompliancePanel
              token={token}
              isStaff={isStaff}
              canRevoke={canRevokeCert}
              hasTrainingReport={hasTrainingReport}
              orgs={orgs}
              courses={courses}
              onNotice={setNotice}
              onError={setError}
            />
          )}
          {isStaff && (
            <div style={canViewCompliance ? { marginTop: 18 } : undefined}>
              <ComplianceDependenciesPanel />
            </div>
          )}
        </>
      )}

      {!loading && tab === "assignments" && canShowAssignmentsTab && (
        <TrainingAssignments
          token={token}
          isStaff={isStaff}
          permissions={permissions}
          canRead={canReadAssignments}
          canManage={canManageAssignments}
          orgs={orgs}
          courses={courses}
          onNotice={setNotice}
          onError={setError}
        />
      )}

      {!loading && tab === "lms" && !isStaff && (
        <section className="panel module-panel">
          <PanelHeading
            title="Self-paced LMS capabilities"
            subtitle="Current integration status of backend LMS, assignment, and certificate lifecycle capabilities."
          />
          <div className="lms-roadmap-grid">
            {LMS_PENDING_CAPABILITIES.map((cap) => (
              <article className="lms-roadmap-card" key={cap.title}>
                <div className="lms-roadmap-top">
                  <span className="lms-lock-badge" aria-hidden="true"><LockIcon size={15} /></span>
                  <span className="status-pill status-draft">Integration status</span>
                </div>
                <h3>{cap.title}</h3>
                <p>{cap.detail}</p>
              </article>
            ))}
          </div>
        </section>
      )}
      {editingCourse && canManageCourses && (
        <CourseEditModal
          course={editingCourse}
          token={token}
          onSaved={() => {
            setEditingCourse(null);
            setNotice("Course updated.");
            setReload((r) => r + 1);
          }}
          onClose={() => setEditingCourse(null)}
        />
      )}

      {selectedLearnerCert && !isStaff && (
        <CertificateDetailModal
          certificateId={selectedLearnerCert.id}
          initialCert={selectedLearnerCert}
          isStaff={false}
          canDownloadLearnerPdf={canSelfCerts}
          token={token}
          onClose={() => setSelectedLearnerCert(null)}
        />
      )}
    </>
  );
}
