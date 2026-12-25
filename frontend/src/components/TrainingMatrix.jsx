import { useEffect, useMemo, useState } from "react";
import { apiDownload, apiRequest, formatDate } from "../api";
import { EmptyState, ErrorPanel, PageLoading, Pagination, PanelHeading, StatusPill } from "./SharedUI";
import { buildMatrixQuery, matrixStateLabel, matrixStateTone } from "../trainingSubmissionsUtils";

const PAGE_SIZE = 20;

function MatrixCell({ cell }) {
  if (!cell) return <span className="muted" title="Not assigned">—</span>;
  let detail = "";
  if (cell.state === "completed" && cell.completedAt) detail = formatDate(cell.completedAt);
  else if (cell.state === "expired" && cell.validUntil) detail = `Expired ${formatDate(cell.validUntil)}`;
  else if (cell.dueDate) detail = `Due ${formatDate(cell.dueDate)}`;
  return (
    <>
      <StatusPill status={matrixStateTone(cell.state)}>{matrixStateLabel(cell.state)}</StatusPill>
      {detail && <div className="cell-sub">{detail}</div>}
      {cell.assignmentType === "optional" && <div className="cell-sub">Optional</div>}
    </>
  );
}

/** Learner x course grid for one organisation. Staff choose the organisation in the dashboard filter. */
export default function TrainingMatrix({ token, isStaff, organisationId, courseId, search, onSelectLearner }) {
  const filterKey = `${organisationId}|${courseId}|${search}`;
  const [paging, setPaging] = useState({ key: filterKey, page: 1 });
  const page = paging.key === filterKey ? paging.page : 1;
  const [state, setState] = useState({ status: "idle", data: null, meta: null, error: "" });
  const [reload, setReload] = useState(0);
  const [exporting, setExporting] = useState("");
  const [exportError, setExportError] = useState("");
  const needsOrganisation = isStaff && !organisationId;

  useEffect(() => {
    if (needsOrganisation) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: "" }));
    setExportError("");
    apiRequest(buildMatrixQuery(isStaff, { organisationId, courseId, search, page, pageSize: PAGE_SIZE }), {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) setState({ status: "ready", data: res?.data, meta: res?.meta || null, error: "" });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: null, meta: null, error: err?.message || "Unable to load the training matrix." });
        }
      });
    return () => controller.abort();
  }, [courseId, isStaff, needsOrganisation, organisationId, page, reload, search, token]);

  const courses = state.data?.courses || [];
  const rows = useMemo(
    () => (state.data?.rows || []).map((r) => ({ ...r, byCourse: new Map(r.cells.map((c) => [c.courseId, c])) })),
    [state.data],
  );

  async function handleExport(format) {
    if (exporting) return;
    setExporting(format);
    setExportError("");
    try {
      await apiDownload(buildMatrixQuery(isStaff, { organisationId, courseId, search, format }), {
        token,
        fallbackFilename: `training-matrix-report.${format}`,
      });
    } catch (err) {
      setExportError(err?.details?.[0]?.message || err?.message || "Unable to export the training matrix.");
    } finally {
      setExporting("");
    }
  }

  const hasGrid = !needsOrganisation && state.status === "ready" && rows.length > 0 && courses.length > 0;

  return (
    <section className="panel table-panel" aria-labelledby="training-matrix-heading">
      <PanelHeading
        headingId="training-matrix-heading"
        title="Training matrix"
        subtitle="Every learner against every assigned course, mandatory and optional."
        actions={hasGrid ? (
          <div className="button-row">
            {["csv", "xlsx", "pdf"].map((format) => (
              <button
                key={format}
                type="button"
                className="button button-secondary button-small"
                disabled={Boolean(exporting)}
                onClick={() => handleExport(format)}
              >
                {exporting === format ? "Exporting…" : `Export ${format.toUpperCase()}`}
              </button>
            ))}
          </div>
        ) : null}
      />
      {exportError && <div className="alert alert-error module-notice" role="alert">{exportError}</div>}
      {needsOrganisation && (
        <EmptyState title="Choose an organisation" detail="Select an organisation in the filter above to see its training matrix." />
      )}
      {!needsOrganisation && state.status === "loading" && <PageLoading compact message="Loading training matrix…" />}
      {!needsOrganisation && state.status === "error" && (
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
      )}
      {!needsOrganisation && state.status === "ready" && !hasGrid && (
        <EmptyState title="Nothing to show" detail="No learners or assigned courses match these filters." />
      )}
      {hasGrid && (
        <>
          <div className="table-scroll" role="region" aria-label="Training matrix" tabIndex={0}>
            <table className="training-matrix">
              <thead>
                <tr>
                  <th scope="col">Learner</th>
                  {courses.map((c) => <th scope="col" key={c.id}>{c.title}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.learner.id}>
                    <th scope="row">
                      <button type="button" className="link-btn" onClick={() => onSelectLearner(r.learner)}>
                        {r.learner.fullName}
                      </button>
                    </th>
                    {courses.map((c) => <td key={c.id}><MatrixCell cell={r.byCourse.get(c.id)} /></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={state.meta} page={page} onPageChange={(next) => setPaging({ key: filterKey, page: next })} />
        </>
      )}
    </section>
  );
}
