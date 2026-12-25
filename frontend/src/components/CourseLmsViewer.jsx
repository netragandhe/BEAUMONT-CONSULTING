import { useEffect, useMemo, useRef, useState } from "react";
import { apiDownload, apiRequest, label } from "../api";
import { formatDateTime } from "../constants";
import {
  buildQuizAnswersPayload,
  computeDraftAnsweredCount,
  flattenCourseLessons,
  formatRemainingSeconds,
  isSafeHttpUrl,
  parseVideoEmbed,
} from "../lmsUtils";
import {
  ArrowRightIcon,
  AwardIcon,
  BookOpenIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ClockIcon,
  DownloadIcon,
  FileTextIcon,
  LockIcon,
} from "./Icons";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  PanelHeading,
  StatusPill,
} from "./SharedUI";
import LearnerOutcomes from "./LearnerOutcomes";

function formatDuration(minutes) {
  const mins = Number(minutes);
  if (!Number.isFinite(mins) || mins <= 0) return null;
  if (mins < 60) return `${mins} mins`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
}

function makeIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `quiz-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function downloadErrorText(err) {
  if (err?.code === "SCAN_REQUIRED") {
    return "Security scan required: this material cannot be downloaded until it passes malware scanning.";
  }
  if (err?.status === 403) {
    return "You do not have permission to download this material.";
  }
  return err?.message || "Failed to download lesson material.";
}

function VideoLessonPlayer({ lesson }) {
  const [mediaError, setMediaError] = useState(false);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const embed = parseVideoEmbed(lesson.externalUrl);

  useEffect(() => {
    setMediaError(false);
    setLoadingMedia(embed.kind === "video" || embed.kind === "youtube" || embed.kind === "vimeo");
  }, [embed.kind, embed.src, lesson.id]);

  if (embed.kind === "youtube" || embed.kind === "vimeo") {
    return (
      <div className="lms-video-shell">
        <div className="lms-video-frame">
          <iframe
            src={embed.src}
            title={lesson.title || "Training video"}
            loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-presentation"
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            onLoad={() => setLoadingMedia(false)}
          />
        </div>
        {loadingMedia && <p className="muted lms-video-status">Loading video player…</p>}
        <div className="lms-video-meta">
          <a
            href={lesson.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link-button"
          >
            Open video in new tab
          </a>
        </div>
      </div>
    );
  }

  if (embed.kind === "video") {
    return (
      <div className="lms-video-shell">
        {mediaError ? (
          <div className="alert alert-error" role="alert">
            <span>Unable to load this video stream. Verify your connection or contact your administrator.</span>
          </div>
        ) : (
          <div className="lms-video-frame">
            <video
              controls
              preload="metadata"
              playsInline
              onLoadedData={() => setLoadingMedia(false)}
              onError={() => { setLoadingMedia(false); setMediaError(true); }}
            >
              <source src={embed.src} />
              Your browser does not support embedded video playback.
            </video>
          </div>
        )}
        {loadingMedia && !mediaError && <p className="muted lms-video-status">Loading video…</p>}
      </div>
    );
  }

  if (embed.kind === "link") {
    return (
      <div className="lms-media-notice">
        <p className="muted">This video lesson links to an external resource.</p>
        <a
          href={embed.src}
          target="_blank"
          rel="noopener noreferrer"
          className="button button-primary button-small"
        >
          Open video resource <ArrowRightIcon size={14} />
        </a>
      </div>
    );
  }

  return (
    <div className="lms-media-notice">
      <LockIcon size={16} />
      <div>
        <strong>Video playback unavailable</strong>
        <p className="muted">
          No playable external video URL is configured for this lesson. If a video file is attached below under lesson materials, download it securely using the button provided.
        </p>
      </div>
    </div>
  );
}

export function CourseDetailLmsView({
  courseId,
  initialLessonId = null,
  isStaff,
  permissions = null,
  token,
  onNavigate,
}) {
  const [courseState, setCourseState] = useState({ status: "loading", data: null, error: "" });
  const [expandedModules, setExpandedModules] = useState({});
  const [lessonDetail, setLessonDetail] = useState({ status: "idle", data: null, error: "" });
  const [courseProgress, setCourseProgress] = useState(null);
  const [markingComplete, setMarkingComplete] = useState(false);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [downloadingId, setDownloadingId] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setCourseState((cur) => ({ ...cur, status: "loading", error: "" }));
    const path = isStaff
      ? `/admin/courses/${encodeURIComponent(courseId)}`
      : `/client/training/courses/${encodeURIComponent(courseId)}`;
    apiRequest(path, { token, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        const data = res?.data || null;
        setCourseState({ status: "ready", data, error: "" });
        const mods = data?.modules || [];
        setExpandedModules((prev) => {
          if (Object.keys(prev).length > 0) return prev;
          const next = {};
          for (const mod of mods) next[mod.id] = true;
          return next;
        });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setCourseState({ status: "error", data: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [courseId, isStaff, reload, token]);

  const flatLessons = useMemo(
    () => flattenCourseLessons(courseState.data?.modules || []),
    [courseState.data],
  );

  const activeLessonSummary = useMemo(() => {
    if (!initialLessonId) return null;
    return flatLessons.find((l) => l.id === initialLessonId) || null;
  }, [flatLessons, initialLessonId]);

  const activeIndex = activeLessonSummary
    ? flatLessons.findIndex((l) => l.id === activeLessonSummary.id)
    : -1;
  const prevLesson = activeIndex > 0 ? flatLessons[activeIndex - 1] : null;
  const nextLesson = activeIndex >= 0 && activeIndex < flatLessons.length - 1 ? flatLessons[activeIndex + 1] : null;

  useEffect(() => {
    if (!initialLessonId) {
      setLessonDetail({ status: "idle", data: null, error: "" });
      return undefined;
    }
    if (isStaff) {
      if (activeLessonSummary) {
        setLessonDetail({ status: "ready", data: activeLessonSummary, error: "" });
      } else if (courseState.status === "ready") {
        setLessonDetail({ status: "error", data: null, error: "Lesson not found in this course." });
      }
      return undefined;
    }
    const controller = new AbortController();
    setLessonDetail({ status: "loading", data: null, error: "" });
    apiRequest(
      `/client/training/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(initialLessonId)}`,
      { token, signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setLessonDetail({ status: "ready", data: res?.data || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLessonDetail({ status: "error", data: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [activeLessonSummary, courseId, courseState.status, initialLessonId, isStaff, token]);

  useEffect(() => {
    if (isStaff || !courseId) return undefined;
    const controller = new AbortController();
    apiRequest(`/client/training/courses/${encodeURIComponent(courseId)}/progress`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted && res?.data) setCourseProgress(res.data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [courseId, isStaff, reload, token]);

  useEffect(() => {
    if (isStaff || !courseId || !initialLessonId || lessonDetail.status !== "ready") return undefined;
    const controller = new AbortController();
    apiRequest(
      `/client/training/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(initialLessonId)}/progress`,
      { token, method: "POST", body: { status: "in_progress" }, signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted && res?.data) setCourseProgress(res.data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [courseId, initialLessonId, isStaff, lessonDetail.status, token]);

  async function markLessonComplete(lessonId) {
    if (markingComplete || isStaff) return;
    setMarkingComplete(true);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(
        `/client/training/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/progress`,
        { token, method: "POST", body: { status: "completed" } },
      );
      if (res?.data) setCourseProgress(res.data);
      setNotice("Lesson marked as completed.");
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingComplete(false);
    }
  }

  async function downloadMaterial(lessonId, material) {
    setError("");
    setNotice("");
    setDownloadingId(material.id);
    try {
      const path = isStaff
        ? `/admin/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/materials/${encodeURIComponent(material.id)}/download`
        : `/client/training/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}/materials/${encodeURIComponent(material.id)}/download`;
      const info = await apiDownload(path, {
        token,
        fallbackFilename: material.originalFilename || material.title || "lesson-material",
      });
      setNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      setError(downloadErrorText(err));
    } finally {
      setDownloadingId("");
    }
  }

  function openLesson(lessonId) {
    onNavigate(`/training/courses/${encodeURIComponent(courseId)}/lessons/${encodeURIComponent(lessonId)}`);
  }

  function toggleModule(modId) {
    setExpandedModules((prev) => ({ ...prev, [modId]: !prev[modId] }));
  }

  if (courseState.status === "loading") {
    return (
      <>
        <PageHeading
          eyebrow="COURSE"
          title="Loading course…"
          actions={
            <button type="button" className="button button-secondary button-small" onClick={() => onNavigate("/training")}>
              <ChevronLeftIcon size={15} /> Back to training
            </button>
          }
        />
        <PageLoading compact />
      </>
    );
  }

  if (courseState.status === "error") {
    return (
      <>
        <PageHeading
          eyebrow="COURSE"
          title="Course unavailable"
          actions={
            <button type="button" className="button button-secondary button-small" onClick={() => onNavigate("/training")}>
              <ChevronLeftIcon size={15} /> Back to training
            </button>
          }
        />
        <ErrorPanel message={courseState.error} onRetry={() => setReload((r) => r + 1)} />
      </>
    );
  }

  const course = courseState.data;
  const modules = course?.modules || [];
  const quizzes = course?.quizzes || [];
  const activeLesson = lessonDetail.data;

  return (
    <>
      <PageHeading
        eyebrow={`${label(course.courseType || "course")}${course.code ? ` · ${course.code}` : ""}`}
        title={course.title}
        subtitle={course.description || "Structured course modules, lessons, materials, and assessments."}
        actions={
          <button type="button" className="button button-secondary button-small" onClick={() => onNavigate("/training")}>
            <ChevronLeftIcon size={15} /> Back to training
          </button>
        }
      />

      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <div className="lms-course-meta-row">
        <StatusPill status={course.status} />
        {course.isMandatory && <span className="status-pill status-on_hold">Mandatory</span>}
        {(course.categoryName || course.category) && (
          <span className="lms-meta-chip">{course.categoryName || label(course.category)}</span>
        )}
        {course.difficultyLevel && <span className="lms-meta-chip">{label(course.difficultyLevel)}</span>}
        {formatDuration(course.durationMinutes) && (
          <span className="lms-meta-chip"><ClockIcon size={13} /> {formatDuration(course.durationMinutes)}</span>
        )}
        {course.certificateValidityMonths ? (
          <span className="lms-meta-chip"><AwardIcon size={13} /> Valid {course.certificateValidityMonths} months</span>
        ) : null}
      </div>

      <div className="lms-layout">
        <aside className="panel lms-curriculum" aria-label="Course curriculum">
          <PanelHeading
            title="Course content"
            subtitle={`${modules.length} module${modules.length === 1 ? "" : "s"} · ${flatLessons.length} lesson${flatLessons.length === 1 ? "" : "s"}`}
          />

          {modules.length ? (
            <div className="lms-module-list">
              {modules.map((mod, idx) => {
                const isOpen = Boolean(expandedModules[mod.id]);
                const modLessons = mod.lessons || [];
                return (
                  <div className="lms-module" key={mod.id}>
                    <button
                      type="button"
                      className="lms-module-toggle"
                      aria-expanded={isOpen}
                      onClick={() => toggleModule(mod.id)}
                    >
                      <div>
                        <strong>{idx + 1}. {mod.title}</strong>
                        <span>{modLessons.length} lesson{modLessons.length === 1 ? "" : "s"}</span>
                      </div>
                      <span className={`lms-chevron ${isOpen ? "lms-chevron-open" : ""}`} aria-hidden="true">▾</span>
                    </button>
                    {isOpen && (
                      <div className="lms-lesson-list">
                        {modLessons.length ? modLessons.map((lesson) => {
                          const isActive = initialLessonId === lesson.id;
                          return (
                            <button
                              key={lesson.id}
                              type="button"
                              className={`lms-lesson-btn ${isActive ? "lms-lesson-btn-active" : ""}`}
                              aria-current={isActive ? "true" : undefined}
                              onClick={() => openLesson(lesson.id)}
                            >
                              <span className="lms-lesson-title">{lesson.title}</span>
                              <span className="lms-lesson-sub">
                                {label(lesson.contentType || "lesson")}
                                {formatDuration(lesson.durationMinutes) ? ` · ${formatDuration(lesson.durationMinutes)}` : ""}
                              </span>
                            </button>
                          );
                        }) : <p className="muted lms-module-empty">No lessons published yet.</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              title="No modules published yet"
              detail="Structured course modules will appear here once published."
            />
          )}

          {quizzes.length > 0 && (
            <div className="lms-quiz-sidebar">
              <h3>Assessments</h3>
              <div className="compact-list">
                {quizzes.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    className="lms-lesson-btn"
                    onClick={() => onNavigate(`/training/quizzes/${encodeURIComponent(q.id)}`)}
                  >
                    <span className="lms-lesson-title">{q.title}</span>
                    <span className="lms-lesson-sub">
                      Pass {q.passingPercentage}%
                      {q.questionCount != null ? ` · ${q.questionCount} questions` : ""}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isStaff && courseProgress && (
            <div className="lms-progress-summary" style={{ marginTop: 14 }}>
              <strong>Course progress: {courseProgress.progressPercent ?? 0}%</strong>
              <span className="muted" style={{ display: "block", fontSize: 12 }}>
                {courseProgress.completedItems ?? 0} of {courseProgress.requiredItems ?? 0} items completed
              </span>
            </div>
          )}
        </aside>

        <section className="panel module-panel lms-main">
          {!initialLessonId && (
            <>
              <PanelHeading
                title="Course overview"
                subtitle="Select a lesson from the curriculum to start learning."
              />
              {course.learningObjectives && (
                <div className="lms-objectives-box">
                  <h3>Learning objectives</h3>
                  <p className="lms-text-body">{course.learningObjectives}</p>
                </div>
              )}
              {flatLessons.length > 0 && (
                <div className="button-row" style={{ marginTop: 16 }}>
                  <button
                    type="button"
                    className="button button-primary button-small"
                    onClick={() => openLesson(flatLessons[0].id)}
                  >
                    Start first lesson <ArrowRightIcon size={14} />
                  </button>
                </div>
              )}
              {quizzes.length > 0 && (
                <div className="lms-quizzes-block">
                  <h3>Course quizzes</h3>
                  <div className="compact-list">
                    {quizzes.map((q) => (
                      <div className="compact-row" key={q.id}>
                        <div>
                          <strong>{q.title}</strong>
                          <span>
                            Pass mark {q.passingPercentage}%
                            {q.maxAttempts != null ? ` · Max ${q.maxAttempts} attempts` : " · Unlimited attempts"}
                            {q.timeLimitMinutes != null ? ` · ${q.timeLimitMinutes} min limit` : ""}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => onNavigate(`/training/quizzes/${encodeURIComponent(q.id)}`)}
                        >
                          Open quiz
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {initialLessonId && lessonDetail.status === "loading" && <PageLoading compact message="Loading lesson…" />}
          {initialLessonId && lessonDetail.status === "error" && (
            <ErrorPanel message={lessonDetail.error} onRetry={() => setReload((r) => r + 1)} />
          )}
          {initialLessonId && lessonDetail.status === "ready" && activeLesson && (
            <>
              <PanelHeading
                title={activeLesson.title}
                subtitle={`${label(activeLesson.contentType || "lesson")}${formatDuration(activeLesson.durationMinutes) ? ` · ${formatDuration(activeLesson.durationMinutes)}` : ""}`}
                actions={!isStaff && (() => {
                  // Quiz lessons are completed by passing their quiz, not by a manual tick.
                  if (activeLesson.contentType === "quiz") {
                    const passed = Boolean(courseProgress?.assessments?.items?.some((i) => i.lessonId === activeLesson.id && i.passed));
                    return (
                      <span className={`status-pill ${passed ? "status-completed" : "status-review"}`}>
                        {passed ? "Quiz passed" : "Pass the quiz to complete"}
                      </span>
                    );
                  }
                  const done = Boolean(courseProgress?.lessons?.items?.find((i) => i.lessonId === activeLesson.id)?.completed);
                  return (
                    <button
                      type="button"
                      className={`button ${done ? "button-secondary" : "button-primary"} button-small`}
                      disabled={markingComplete}
                      onClick={() => markLessonComplete(activeLesson.id)}
                    >
                      <CheckCircleIcon size={14} />
                      {markingComplete ? "Saving…" : done ? "Completed" : "Mark lesson complete"}
                    </button>
                  );
                })()}
              />
              {activeLesson.description && <p className="muted lms-lesson-desc">{activeLesson.description}</p>}

              {activeLesson.contentType === "video" && <VideoLessonPlayer lesson={activeLesson} />}

              {activeLesson.textContent && (
                <div className="lms-text-content">
                  <p className="lms-text-body">{activeLesson.textContent}</p>
                </div>
              )}

              {activeLesson.contentType === "external_link" && isSafeHttpUrl(activeLesson.externalUrl) && (
                <div className="lms-media-notice">
                  <p className="muted">This lesson opens an external learning resource in a new tab.</p>
                  <a
                    href={activeLesson.externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="button button-primary button-small"
                  >
                    Open resource <ArrowRightIcon size={14} />
                  </a>
                </div>
              )}

              {(activeLesson.materials || []).length > 0 && (
                <div className="lms-materials-block">
                  <h3><FileTextIcon size={15} /> Lesson materials</h3>
                  <div className="compact-list">
                    {activeLesson.materials.map((mat) => (
                      <div className="compact-row" key={mat.id}>
                        <div>
                          <strong>{mat.title || mat.originalFilename || "Material"}</strong>
                          <span>
                            {label(mat.materialType || "document")}
                            {mat.currentVersionNumber ? ` · v${mat.currentVersionNumber}` : ""}
                          </span>
                        </div>
                        {mat.documentId ? (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={downloadingId === mat.id}
                            onClick={() => downloadMaterial(activeLesson.id, mat)}
                          >
                            <DownloadIcon size={14} /> {downloadingId === mat.id ? "Downloading…" : "Download"}
                          </button>
                        ) : isSafeHttpUrl(mat.externalUrl) ? (
                          <a
                            href={mat.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="button button-secondary button-small"
                          >
                            Open link
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="lms-lesson-nav">
                <button
                  type="button"
                  className="button button-secondary button-small"
                  disabled={!prevLesson}
                  onClick={() => prevLesson && openLesson(prevLesson.id)}
                >
                  <ChevronLeftIcon size={14} /> Previous lesson
                </button>
                <button
                  type="button"
                  className="button button-primary button-small"
                  disabled={!nextLesson}
                  onClick={() => nextLesson && openLesson(nextLesson.id)}
                >
                  Next lesson <ArrowRightIcon size={14} />
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {!isStaff && <LearnerOutcomes courseId={courseId} token={token} permissions={permissions} />}
    </>
  );
}

export function QuizAttemptView({
  quizId,
  isStaff,
  token,
  permissions,
  onNavigate,
}) {
  const canTakeQuiz = !isStaff && permissions.has("client.training.self.complete");
  const canViewHistory = !isStaff && permissions.has("client.training.self.read");

  const [quizState, setQuizState] = useState({ status: "loading", data: null, error: "" });
  const [history, setHistory] = useState([]);
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [draftAnswers, setDraftAnswers] = useState({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [confirmingSubmit, setConfirmingSubmit] = useState(false);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [tickNow, setTickNow] = useState(Date.now());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const submitLockRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    setQuizState((cur) => ({ ...cur, status: "loading", error: "" }));
    const quizPath = isStaff
      ? `/admin/quizzes/${encodeURIComponent(quizId)}`
      : `/client/training/quizzes/${encodeURIComponent(quizId)}`;
    const calls = [apiRequest(quizPath, { token, signal: controller.signal })];
    if (canViewHistory) {
      calls.push(
        apiRequest(`/client/training/quizzes/${encodeURIComponent(quizId)}/attempts?page=1&pageSize=20`, {
          token,
          signal: controller.signal,
        }).catch(() => ({ data: [] })),
      );
    }

    Promise.all(calls)
      .then(([qRes, hRes]) => {
        if (controller.signal.aborted) return;
        setQuizState({ status: "ready", data: qRes?.data || null, error: "" });
        if (canViewHistory) setHistory(Array.isArray(hRes?.data) ? hRes.data : []);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setQuizState({ status: "error", data: null, error: err.message });
        }
      });

    return () => controller.abort();
  }, [canViewHistory, isStaff, quizId, reload, token]);

  // Countdown timer when attempt has server-issued expiresAt.
  useEffect(() => {
    if (!activeAttempt || activeAttempt.status !== "in_progress" || !activeAttempt.expiresAt) {
      return undefined;
    }
    const timer = setInterval(() => setTickNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [activeAttempt]);

  const remainingTime = activeAttempt?.status === "in_progress"
    ? formatRemainingSeconds(activeAttempt.expiresAt, tickNow)
    : null;

  async function startQuizAttempt() {
    if (starting || !canTakeQuiz) return;
    setStarting(true);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`/client/training/quizzes/${encodeURIComponent(quizId)}/attempts`, {
        token,
        method: "POST",
        body: { idempotencyKey: makeIdempotencyKey() },
      });
      setActiveAttempt(res?.data || null);
      setDraftAnswers({});
      setCurrentIdx(0);
      setConfirmingSubmit(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setStarting(false);
    }
  }

  async function openAttempt(attemptId) {
    setError("");
    try {
      const res = await apiRequest(`/client/training/quiz-attempts/${encodeURIComponent(attemptId)}`, { token });
      setActiveAttempt(res?.data || null);
      setDraftAnswers({});
      setCurrentIdx(0);
      setConfirmingSubmit(false);
    } catch (err) {
      setError(err.message);
    }
  }

  function selectSingleOption(questionId, optionId) {
    setDraftAnswers((prev) => ({ ...prev, [questionId]: { selectedOptionIds: [optionId] } }));
  }

  function toggleMultiOption(questionId, optionId) {
    setDraftAnswers((prev) => {
      const current = Array.isArray(prev[questionId]?.selectedOptionIds) ? prev[questionId].selectedOptionIds : [];
      const next = current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId];
      return { ...prev, [questionId]: { selectedOptionIds: next } };
    });
  }

  function setTextAnswer(questionId, value) {
    setDraftAnswers((prev) => ({ ...prev, [questionId]: { textAnswer: value } }));
  }

  async function submitQuiz() {
    if (!activeAttempt || submitLockRef.current || submitting) return;
    submitLockRef.current = true;
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const payload = buildQuizAnswersPayload(activeAttempt.questions || [], draftAnswers);
      const res = await apiRequest(`/client/training/quiz-attempts/${encodeURIComponent(activeAttempt.id)}/submit`, {
        token,
        method: "POST",
        body: payload,
      });
      setActiveAttempt(res?.data || null);
      setConfirmingSubmit(false);
      setNotice("Quiz submitted. Results below are calculated by the backend.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  if (quizState.status === "loading") {
    return (
      <>
        <PageHeading
          eyebrow="QUIZ"
          title="Loading quiz…"
          actions={
            <button type="button" className="button button-secondary button-small" onClick={() => onNavigate("/training")}>
              <ChevronLeftIcon size={15} /> Back to training
            </button>
          }
        />
        <PageLoading compact />
      </>
    );
  }

  if (quizState.status === "error") {
    return (
      <>
        <PageHeading
          eyebrow="QUIZ"
          title="Quiz unavailable"
          actions={
            <button type="button" className="button button-secondary button-small" onClick={() => onNavigate("/training")}>
              <ChevronLeftIcon size={15} /> Back to training
            </button>
          }
        />
        <ErrorPanel message={quizState.error} onRetry={() => setReload((r) => r + 1)} />
      </>
    );
  }

  const quiz = quizState.data;
  const backTarget = quiz?.courseId ? `/training/courses/${encodeURIComponent(quiz.courseId)}` : "/training";
  const questions = activeAttempt?.questions || [];
  const currentQuestion = questions[currentIdx] || null;
  const answeredCount = computeDraftAnsweredCount(questions, draftAnswers);
  const attemptsExhausted = quiz?.attemptsRemaining === 0;

  return (
    <>
      <PageHeading
        eyebrow="ASSESSMENT"
        title={quiz.title}
        subtitle={quiz.description || "Complete all questions and submit for backend-calculated grading."}
        actions={
          <button type="button" className="button button-secondary button-small" onClick={() => onNavigate(backTarget)}>
            <ChevronLeftIcon size={15} /> Back to course
          </button>
        }
      />

      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <div className="lms-course-meta-row">
        <span className="lms-meta-chip">Pass mark: {quiz.passingPercentage}%</span>
        <span className="lms-meta-chip">
          {quiz.maxAttempts != null ? `Max attempts: ${quiz.maxAttempts}` : "Unlimited attempts"}
        </span>
        {!isStaff && quiz.attemptsRemaining != null && (
          <span className="lms-meta-chip">Remaining: {quiz.attemptsRemaining}</span>
        )}
        {quiz.timeLimitMinutes != null && (
          <span className="lms-meta-chip"><ClockIcon size={13} /> {quiz.timeLimitMinutes} min limit</span>
        )}
        {remainingTime && (
          <span className={`status-pill ${remainingTime.totalSeconds <= 60 ? "status-on_hold" : "status-scheduled"}`}>
            Time left: {remainingTime.label}
          </span>
        )}
      </div>

      {/* Active in-progress attempt runner */}
      {activeAttempt && activeAttempt.status === "in_progress" && currentQuestion && (
        <section className="panel module-panel lms-quiz-runner">
          <div className="lms-quiz-progress-head">
            <span>Question {currentIdx + 1} of {questions.length}</span>
            <span className="muted">{answeredCount} answered</span>
          </div>

          <div className="lms-question-pills" role="tablist" aria-label="Quiz questions">
            {questions.map((q, idx) => {
              const isAns = computeDraftAnsweredCount([q], draftAnswers) > 0;
              return (
                <button
                  key={q.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === currentIdx}
                  className={`lms-q-pill ${idx === currentIdx ? "lms-q-pill-active" : ""} ${isAns ? "lms-q-pill-answered" : ""}`}
                  onClick={() => { setCurrentIdx(idx); setConfirmingSubmit(false); }}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="lms-question-card">
            <h3>{currentQuestion.questionText}</h3>
            <p className="muted">
              {label(currentQuestion.questionType)} · {currentQuestion.marks} mark{currentQuestion.marks === 1 ? "" : "s"}
            </p>

            {currentQuestion.questionType === "short_answer" ? (
              <textarea
                className="organisation-control organisation-textarea"
                rows={4}
                aria-label="Your answer"
                placeholder="Type your answer…"
                value={draftAnswers[currentQuestion.id]?.textAnswer || ""}
                onChange={(e) => setTextAnswer(currentQuestion.id, e.target.value)}
              />
            ) : (
              <div className="lms-options-list">
                {(currentQuestion.options || []).map((opt) => {
                  const selectedIds = draftAnswers[currentQuestion.id]?.selectedOptionIds || [];
                  const checked = selectedIds.includes(opt.id);
                  const isMulti = currentQuestion.questionType === "multiple_choice";
                  return (
                    <label className={`lms-option-row ${checked ? "lms-option-row-selected" : ""}`} key={opt.id}>
                      <input
                        type={isMulti ? "checkbox" : "radio"}
                        name={`q-${currentQuestion.id}`}
                        checked={checked}
                        onChange={() => (isMulti ? toggleMultiOption(currentQuestion.id, opt.id) : selectSingleOption(currentQuestion.id, opt.id))}
                      />
                      <span>{opt.optionText}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {confirmingSubmit && (
            <div className="lms-confirm-submit" role="region" aria-label="Confirm quiz submission">
              <span>
                Submit attempt now? You have answered {answeredCount} of {questions.length} questions. Official grading is calculated by the server.
              </span>
              <div className="button-row">
                <button type="button" className="button button-secondary button-small" disabled={submitting} onClick={() => setConfirmingSubmit(false)}>
                  Keep editing
                </button>
                <button type="button" className="button button-primary button-small" disabled={submitting} onClick={submitQuiz}>
                  {submitting ? "Submitting…" : "Confirm & submit"}
                </button>
              </div>
            </div>
          )}

          <div className="lms-lesson-nav">
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={currentIdx === 0 || submitting}
              onClick={() => { setCurrentIdx((i) => Math.max(0, i - 1)); setConfirmingSubmit(false); }}
            >
              <ChevronLeftIcon size={14} /> Previous
            </button>
            <div className="button-row">
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  className="button button-secondary button-small"
                  disabled={submitting}
                  onClick={() => { setCurrentIdx((i) => Math.min(questions.length - 1, i + 1)); setConfirmingSubmit(false); }}
                >
                  Next <ArrowRightIcon size={14} />
                </button>
              ) : null}
              <button
                type="button"
                className="button button-primary button-small"
                disabled={submitting || confirmingSubmit}
                onClick={() => setConfirmingSubmit(true)}
              >
                Submit quiz
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Backend-calculated submitted attempt result */}
      {activeAttempt && activeAttempt.status !== "in_progress" && (
        <section className="panel module-panel lms-result-panel">
          <PanelHeading
            title={`Attempt #${activeAttempt.attemptNumber} result`}
            subtitle={activeAttempt.submittedAt ? `Submitted ${formatDateTime(activeAttempt.submittedAt)}` : label(activeAttempt.status)}
            actions={
              <button type="button" className="button button-secondary button-small" onClick={() => setActiveAttempt(null)}>
                Close result
              </button>
            }
          />
          {activeAttempt.resultsHidden ? (
            <p className="muted">Your answers have been submitted. Scores are hidden for this assessment by the course administrator.</p>
          ) : (
            <>
              <div className="lms-result-summary">
                <StatusPill status={activeAttempt.status === "pending_manual_review" ? "review" : (activeAttempt.passed ? "completed" : "on_hold")}>
                  {activeAttempt.status === "pending_manual_review"
                    ? "Pending manual review"
                    : activeAttempt.passed
                      ? "Passed"
                      : activeAttempt.passed === false
                        ? "Not passed"
                        : label(activeAttempt.status)}
                </StatusPill>
                {activeAttempt.percentage != null && (
                  <strong className="lms-score-text">
                    {activeAttempt.percentage}% ({activeAttempt.awardedMarks} / {activeAttempt.totalMarks} marks)
                  </strong>
                )}
              </div>

              {(activeAttempt.answers || []).length > 0 && (
                <div className="compact-list" style={{ marginTop: 14 }}>
                  {activeAttempt.answers.map((ans, idx) => (
                    <div className="lms-review-item" key={ans.questionId}>
                      <strong>{idx + 1}. {ans.questionText}</strong>
                      <div className="lms-review-meta">
                        {ans.requiresManualReview ? (
                          <span className="status-pill status-review">Awaiting trainer review</span>
                        ) : ans.isCorrect === true ? (
                          <span className="status-pill status-completed"><CheckCircleIcon size={13} /> Correct</span>
                        ) : ans.isCorrect === false ? (
                          <span className="status-pill status-on_hold">Incorrect</span>
                        ) : null}
                        {ans.awardedMarks != null && (
                          <span className="muted">{ans.awardedMarks} / {ans.marks} marks</span>
                        )}
                      </div>
                      {ans.explanation && <p className="muted lms-review-explanation">{ans.explanation}</p>}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Start quiz panel */}
      {!activeAttempt && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading
            title={isStaff ? "Quiz preview" : "Ready to begin?"}
            subtitle={
              isStaff
                ? "Staff accounts can inspect quiz configuration and questions here."
                : "Official scores and pass/fail outcomes are calculated strictly by the backend."
            }
          />
          {canTakeQuiz ? (
            <div className="button-row">
              <button
                type="button"
                className="button button-primary"
                disabled={starting || attemptsExhausted}
                onClick={startQuizAttempt}
              >
                {starting ? "Starting…" : attemptsExhausted ? "No attempts remaining" : "Start quiz attempt"}
              </button>
            </div>
          ) : isStaff ? (
            <div className="compact-list">
              {(quiz.questions || []).map((q, idx) => (
                <div className="compact-row" key={q.id}>
                  <div>
                    <strong>{idx + 1}. {q.questionText}</strong>
                    <span>{label(q.questionType)} · {q.marks} mark{q.marks === 1 ? "" : "s"}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">Your current role does not have permission to attempt quizzes.</p>
          )}
        </section>
      )}

      {/* Attempt history */}
      {canViewHistory && (
        <section className="panel table-panel">
          <PanelHeading title="Attempt history" subtitle="Your previous recorded attempts for this quiz." />
          {history.length ? (
            <div className="table-scroll">
              <table>
                <thead><tr><th>#</th><th>Status</th><th>Started</th><th>Score</th><th>Action</th></tr></thead>
                <tbody>
                  {history.map((att) => (
                    <tr key={att.id}>
                      <td className="cell-strong">{att.attemptNumber}</td>
                      <td>
                        <StatusPill status={att.status === "submitted" && att.passed ? "completed" : att.status}>
                          {att.passed === true ? "Passed" : att.passed === false ? "Not passed" : label(att.status)}
                        </StatusPill>
                      </td>
                      <td>{formatDateTime(att.startedAt)}</td>
                      <td>{att.resultsHidden ? "Hidden" : att.percentage != null ? `${att.percentage}%` : "—"}</td>
                      <td>
                        <button type="button" className="button button-secondary button-small" onClick={() => openAttempt(att.id)}>
                          {att.status === "in_progress" ? "Resume" : "View"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No attempts yet" detail="Start an attempt above to record your progress." />
          )}
        </section>
      )}
    </>
  );
}
