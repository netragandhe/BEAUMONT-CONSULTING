import { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../../api";
import {
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  StatusPill,
  UnauthorizedPanel,
} from "../SharedUI";
import CourseBuilderLessonContentPanel from "./CourseBuilderLessonContentPanel";
import CourseBuilderLessonsPanel from "./CourseBuilderLessonsPanel";
import CourseBuilderOutcomesPanel from "./CourseBuilderOutcomesPanel";
import CourseBuilderUnitsPanel from "./CourseBuilderUnitsPanel";
import { canAccessCourseBuilder } from "./courseBuilderUtils";

export default function CourseBuilderPage({ courseId, isStaff, permissions, token, onNavigate }) {
  const allowed = canAccessCourseBuilder(isStaff, permissions);
  const canUploadMaterials = Boolean(allowed && permissions?.has("document.write"));
  const [state, setState] = useState({ status: allowed ? "loading" : "unauthorized", course: null, units: [], error: "" });
  const [orgsState, setOrgsState] = useState({ status: canUploadMaterials ? "loading" : "idle", rows: [], error: "" });
  const [orgsReload, setOrgsReload] = useState(0);
  const [selectedUnitId, setSelectedUnitId] = useState(null);
  const [selectedLessonId, setSelectedLessonId] = useState(null);
  const [materialUploading, setMaterialUploading] = useState(false);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!allowed || !courseId) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: s.course ? "ready" : "loading", error: "" }));
    Promise.all([
      apiRequest(`/admin/courses/${encodeURIComponent(courseId)}`, { token, signal: controller.signal }),
      apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/modules`, { token, signal: controller.signal }),
    ])
      .then(([courseRes, modulesRes]) => {
        if (controller.signal.aborted) return;
        const unitRows = Array.isArray(modulesRes?.data) ? modulesRes.data : [];
        setState({
          status: "ready",
          course: courseRes?.data || null,
          units: unitRows,
          error: "",
        });
        setSelectedUnitId((cur) => (cur && unitRows.some((u) => u.id === cur) ? cur : unitRows[0]?.id || null));
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", course: null, units: [], error: err.message });
        }
      });
    return () => controller.abort();
  }, [allowed, courseId, reload, token]);

  useEffect(() => {
    if (!canUploadMaterials) return undefined;
    const controller = new AbortController();
    setOrgsState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setOrgsState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setOrgsState({
            status: "error",
            rows: [],
            error: err?.message || "Unable to load organisations.",
          });
        }
      });
    return () => controller.abort();
  }, [canUploadMaterials, orgsReload, token]);

  const selectedUnit = useMemo(
    () => state.units.find((u) => u.id === selectedUnitId) || null,
    [selectedUnitId, state.units],
  );

  const selectedLesson = useMemo(() => {
    const lessons = selectedUnit?.lessons || [];
    if (!lessons.length) return null;
    return lessons.find((l) => l.id === selectedLessonId) || lessons[0];
  }, [selectedLessonId, selectedUnit]);

  if (!allowed) {
    return <UnauthorizedPanel onGoHome={() => onNavigate("/training")} />;
  }

  if (state.status === "loading") return <PageLoading message="Loading course builder…" />;
  if (state.status === "error") {
    return (
      <>
        <PageHeading eyebrow="COURSE BUILDER" title="Course builder" />
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
        <button type="button" className="button button-secondary" onClick={() => onNavigate("/training")}>
          Back to training
        </button>
      </>
    );
  }

  const course = state.course;

  return (
    <div className="course-builder-page">
      <PageHeading
        eyebrow="COURSE BUILDER"
        title={course?.title || "Course builder"}
        subtitle="Manage course units, lessons, content by type, and lesson materials."
        actions={
          <div className="button-row">
            <StatusPill status={course?.status || "draft"} />
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => onNavigate(`/training/courses/${encodeURIComponent(courseId)}`)}
            >
              Preview course
            </button>
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => onNavigate("/training")}
            >
              Back to training
            </button>
          </div>
        }
      />

      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <div className="builder-grid">
        <CourseBuilderUnitsPanel
          courseId={courseId}
          units={state.units}
          selectedUnitId={selectedUnitId}
          onSelectUnit={(id) => {
            if (!materialUploading) setSelectedUnitId(id);
          }}
          disabled={materialUploading}
          token={token}
          onChanged={(nextSelectedId) => {
            if (nextSelectedId && !materialUploading) setSelectedUnitId(nextSelectedId);
            setReload((r) => r + 1);
          }}
          onNotice={setNotice}
          onError={setError}
        />

        <CourseBuilderLessonsPanel
          courseId={courseId}
          unit={selectedUnit}
          selectedLessonId={selectedLesson?.id || null}
          onSelectLesson={(id) => {
            if (!materialUploading) setSelectedLessonId(id);
          }}
          disabled={materialUploading}
          token={token}
          onChanged={() => setReload((r) => r + 1)}
          onNotice={setNotice}
          onError={setError}
        />
      </div>

      <CourseBuilderLessonContentPanel
        courseId={courseId}
        lesson={selectedLesson}
        orgsState={orgsState}
        onRetryOrgs={() => setOrgsReload((r) => r + 1)}
        onUploadingChange={setMaterialUploading}
        canUploadMaterials={canUploadMaterials}
        token={token}
        onChanged={() => setReload((r) => r + 1)}
        onNotice={setNotice}
        onError={setError}
      />

      <CourseBuilderOutcomesPanel
        courseId={courseId}
        units={state.units}
        token={token}
        onNotice={setNotice}
        onError={setError}
      />
    </div>
  );
}
