import { useEffect, useState } from "react";
import { apiDownload, apiRequest, apiUpload, label } from "../api";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  DOCUMENT_VISIBILITIES,
  formatBytes,
  formatDateTime,
  validateUploadFile,
} from "../constants";
import { CloseIcon, DownloadIcon } from "./Icons";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageLoading,
  Pagination,
  PanelHeading,
  ProgressBar,
  StatusPill,
} from "./SharedUI";
import { buildDocumentUploadFields, formatScannerUploadError } from "../documentLinkUtils";

function DeliverableVersionsModal({ doc, isStaff, canWrite, token, onClose, onVersionUploaded }) {
  const prefix = isStaff ? "/admin" : "/client";
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [reload, setReload] = useState(0);
  const [file, setFile] = useState(null);
  const [changeNote, setChangeNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    function handleKey(event) {
      if (event.key === "Escape" && !uploading) onClose();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose, uploading]);

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`${prefix}/documents/${encodeURIComponent(doc.id)}/versions`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", rows: Array.isArray(res?.data) ? res.data : [], error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", rows: [], error: err.message });
        }
      });
    return () => controller.abort();
  }, [doc.id, prefix, reload, token]);

  async function handleDownloadVersion(version) {
    setError("");
    setNotice("");
    try {
      const info = await apiDownload(
        `${prefix}/documents/${encodeURIComponent(doc.id)}/versions/${encodeURIComponent(version.id)}/download`,
        {
          token,
          fallbackFilename: version.originalFilename || `${doc.title}-v${version.versionNumber}`,
        },
      );
      setNotice(`Downloaded "${info.filename}".`);
    } catch (err) {
      if (err.code === "SCAN_REQUIRED") {
        setError("Security scan required: this file cannot be downloaded until it passes malware scanning.");
      } else {
        setError(err.message);
      }
    }
  }

  async function handleUploadVersion(e) {
    e.preventDefault();
    if (uploading) return;
    const validationErr = validateUploadFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    const formData = new FormData();
    formData.append("file", file);
    if (changeNote.trim()) formData.append("changeNote", changeNote.trim());

    setUploading(true);
    setProgress(0);
    setError("");
    setNotice("");
    try {
      await apiUpload(`${prefix}/documents/${encodeURIComponent(doc.id)}/versions`, {
        token,
        formData,
        onProgress: setProgress,
      });
      setFile(null);
      setChangeNote("");
      setNotice("New version uploaded.");
      setReload((r) => r + 1);
      if (onVersionUploaded) onVersionUploaded();
    } catch (err) {
      setError(formatScannerUploadError(err));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="deliverable-versions-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !uploading) onClose();
      }}
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-header">
          <div>
            <p className="eyebrow">VERSION HISTORY</p>
            <h2 id="deliverable-versions-title">{doc.title}</h2>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close version history"
            disabled={uploading}
            onClick={onClose}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
        {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

        <div className="modal-body">
          {canWrite && (
            <form className="panel form-grid" style={{ padding: 14, marginBottom: 16 }} onSubmit={handleUploadVersion}>
              <div className="field-group">
                <label htmlFor="del-version-file">New version file</label>
                <input
                  id="del-version-file"
                  type="file"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="del-version-note">Version note (optional)</label>
                <input
                  id="del-version-note"
                  type="text"
                  maxLength={500}
                  placeholder="Describe what changed…"
                  value={changeNote}
                  onChange={(e) => setChangeNote(e.target.value)}
                />
              </div>
              {uploading && (
                <div className="field-full">
                  <ProgressBar value={progress} />
                  <span className="muted">Uploading version… {progress}%</span>
                </div>
              )}
              <div className="button-row field-full">
                <button type="submit" className="button button-primary button-small" disabled={uploading || !file}>
                  {uploading ? `Uploading ${progress}%` : "Upload new version"}
                </button>
              </div>
            </form>
          )}

          {state.status === "loading" && <PageLoading compact message="Loading versions…" />}
          {state.status === "error" && (
            <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
          )}
          {state.status === "ready" && (state.rows.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Filename</th>
                    <th>Size</th>
                    <th>Scan</th>
                    <th>Uploaded</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {state.rows.map((v) => (
                    <tr key={v.id}>
                      <td className="cell-strong">v{v.versionNumber}</td>
                      <td>
                        {v.originalFilename || "—"}
                        {v.changeNote && <div className="cell-sub">{v.changeNote}</div>}
                      </td>
                      <td>{formatBytes(v.sizeBytes)}</td>
                      <td><StatusPill status={v.scanStatus || "pending"} /></td>
                      <td>{formatDateTime(v.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => handleDownloadVersion(v)}
                        >
                          <DownloadIcon size={14} /> Download
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No versions recorded" detail="Uploaded versions will appear here." />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function DeliverableFiles({
  deliverable,
  isStaff,
  permissions,
  token,
  onNavigate,
}) {
  const canRead = Boolean(permissions?.has(isStaff ? "document.read" : "client.documents.read"));
  const canWrite = Boolean(permissions?.has(isStaff ? "document.write" : "client.documents.upload"));
  const prefix = isStaff ? "/admin" : "/client";

  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [state, setState] = useState({ status: canRead ? "loading" : "idle", rows: [], meta: null, error: "" });

  const [showUpload, setShowUpload] = useState(false);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [changeNote, setChangeNote] = useState("");
  const [visibility, setVisibility] = useState("shared");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const [versionDoc, setVersionDoc] = useState(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!canRead || !deliverable?.id) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(
      `${prefix}/documents?deliverableId=${encodeURIComponent(deliverable.id)}&page=${page}&pageSize=20`,
      { token, signal: controller.signal },
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            meta: res?.meta || null,
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [canRead, deliverable?.id, page, prefix, reload, token]);

  if (!canRead) return null;

  function handleFileChange(chosen) {
    setError("");
    if (!chosen) {
      setFile(null);
      return;
    }
    const validationErr = validateUploadFile(chosen);
    if (validationErr) {
      setFile(null);
      setError(validationErr);
      return;
    }
    setFile(chosen);
    if (!title) setTitle(chosen.name.replace(/\.[^.]+$/, ""));
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (uploading || !deliverable?.id) return;
    if (isStaff && !deliverable.organisationId) {
      setError("Deliverable organisation is missing.");
      return;
    }
    const validationErr = validateUploadFile(file);
    if (validationErr) {
      setError(validationErr);
      return;
    }

    const fields = buildDocumentUploadFields({
      isStaff,
      title,
      category: "deliverable",
      visibility,
      projectId: deliverable.projectId || "",
      deliverableId: deliverable.id,
      changeNote,
    });

    const formData = new FormData();
    formData.append("file", file);
    for (const [k, v] of Object.entries(fields)) {
      formData.append(k, v);
    }

    setUploading(true);
    setProgress(0);
    setError("");
    setNotice("");
    try {
      const endpoint = isStaff
        ? `/admin/organisations/${encodeURIComponent(deliverable.organisationId)}/documents`
        : "/client/documents";
      const res = await apiUpload(endpoint, { token, formData, onProgress: setProgress });
      setFile(null);
      setTitle("");
      setChangeNote("");
      setShowUpload(false);
      setNotice(`Uploaded "${res?.data?.title || "deliverable file"}".`);
      setReload((r) => r + 1);
    } catch (err) {
      setError(formatScannerUploadError(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleDownload(doc) {
    setError("");
    setNotice("");
    try {
      const info = await apiDownload(`${prefix}/documents/${encodeURIComponent(doc.id)}/download`, {
        token,
        fallbackFilename: doc.originalFilename || `${doc.title || "document"}.${doc.extension || "bin"}`,
      });
      setNotice(`Downloaded "${info.filename}" (${formatBytes(info.sizeBytes)}).`);
    } catch (err) {
      if (err.code === "SCAN_REQUIRED") {
        setError("Security scan required: this file cannot be downloaded until it passes malware scanning.");
      } else {
        setError(err.message);
      }
    }
  }

  return (
    <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="deliverable-files-heading">
      <PanelHeading
        title="Deliverable files"
        subtitle="Supporting files and version history linked to this deliverable."
        actions={
          canWrite && (
            <button
              type="button"
              className="button button-primary button-small"
              onClick={() => {
                setError("");
                setShowUpload((v) => !v);
              }}
            >
              {showUpload ? "Cancel" : "Upload file"}
            </button>
          )
        }
      />

      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showUpload && canWrite && (
        <form className="inset-panel stack-md" style={{ marginBottom: 16 }} onSubmit={handleUpload}>
          <p className="muted" style={{ margin: 0 }}>
            Allowed types: {ALLOWED_UPLOAD_EXTENSIONS.join(", ")} (max 20 MB). Uploaded with category{" "}
            <strong>Deliverable</strong>.
          </p>
          <div className="form-grid-3">
            <div className="organisation-form-field">
              <label htmlFor="del-file-input">File *</label>
              <input
                id="del-file-input"
                type="file"
                onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                required
              />
            </div>
            <div className="organisation-form-field">
              <label htmlFor="del-file-title">Title</label>
              <input
                id="del-file-title"
                className="organisation-control"
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="organisation-form-field">
              <label htmlFor="del-file-note">Version note</label>
              <input
                id="del-file-note"
                className="organisation-control"
                maxLength={500}
                placeholder="Initial deliverable upload"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
              />
            </div>
            {isStaff && (
              <div className="organisation-form-field">
                <label htmlFor="del-file-visibility">Visibility</label>
                <select
                  id="del-file-visibility"
                  className="organisation-control"
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value)}
                >
                  {DOCUMENT_VISIBILITIES.map((v) => (
                    <option key={v} value={v}>{label(v)}</option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {uploading && (
            <div className="stack-sm">
              <ProgressBar value={progress} />
              <span className="muted">Uploading &amp; verifying security scan… {progress}%</span>
            </div>
          )}

          <div className="button-row">
            <button type="submit" className="button button-primary button-small" disabled={uploading || !file}>
              {uploading ? `Uploading ${progress}%` : "Upload securely"}
            </button>
          </div>
        </form>
      )}

      {state.status === "loading" && <PageLoading compact message="Loading deliverable files…" />}
      {state.status === "error" && (
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
      )}
      {state.status === "ready" && (state.rows.length ? (
        <>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Version</th>
                  {isStaff && <th>Visibility</th>}
                  <th>Scan</th>
                  <th>Size</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {state.rows.map((doc) => (
                  <tr key={doc.id}>
                    <td className="cell-strong">
                      {onNavigate ? (
                        <button
                          type="button"
                          className="table-link"
                          onClick={() => onNavigate(`/documents/${encodeURIComponent(doc.id)}`)}
                        >
                          {doc.title}
                        </button>
                      ) : (
                        doc.title
                      )}
                      <div className="cell-sub">{doc.originalFilename}</div>
                    </td>
                    <td>v{doc.currentVersionNumber ?? 1}</td>
                    {isStaff && <td><StatusPill status={doc.visibility} /></td>}
                    <td><StatusPill status={doc.latestScanStatus || "pending"} /></td>
                    <td>{formatBytes(doc.sizeBytes)}</td>
                    <td>
                      <div className="button-row">
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => handleDownload(doc)}
                        >
                          <DownloadIcon size={14} /> Download
                        </button>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => setVersionDoc(doc)}
                        >
                          Versions
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            meta={state.meta}
            page={page}
            onPageChange={setPage}
            disabled={state.status === "loading"}
          />
        </>
      ) : (
        <EmptyState
          title="No files attached yet"
          detail="Upload files for this deliverable above."
        />
      ))}

      {versionDoc && (
        <DeliverableVersionsModal
          doc={versionDoc}
          isStaff={isStaff}
          canWrite={canWrite}
          token={token}
          onClose={() => setVersionDoc(null)}
          onVersionUploaded={() => setReload((r) => r + 1)}
        />
      )}
    </section>
  );
}
