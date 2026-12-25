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
import CourseBuilderLessonsPanel from "./CourseBuilderLessonsPanel";
import CourseBuilderUnitsPanel from "./CourseBuilderUnitsPanel";
import { canAccessCourseBuilder } from "./courseBuilderUtils";

export default function CourseBuilderPage({ courseId, isStaff, permissions, token, onNavigate }) {
  const allowed = canAccessCourseBuilder(isStaff, permissions);
  const [state, setState] = useState({ status: allowed ? "loading" : "unauthorized", course: null, units: [], error: "" });
  const [selectedUnitId, setSelectedUnitId] = useState(null);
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

  const selectedUnit = useMemo(
    () => state.units.find((u) => u.id === selectedUnitId) || null,
    [selectedUnitId, state.units],
  );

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
        subtitle="Stage 1: Manage course units and lessons (add, edit, reorder, publish, and delete)."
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
          onSelectUnit={setSelectedUnitId}
          token={token}
          onChanged={(nextSelectedId) => {
            if (nextSelectedId) setSelectedUnitId(nextSelectedId);
            setReload((r) => r + 1);
          }}
          onNotice={setNotice}
          onError={setError}
        />

        <CourseBuilderLessonsPanel
          courseId={courseId}
          unit={selectedUnit}
          token={token}
          onChanged={() => setReload((r) => r + 1)}
          onNotice={setNotice}
          onError={setError}
        />
      </div>
    </div>
  );
}
