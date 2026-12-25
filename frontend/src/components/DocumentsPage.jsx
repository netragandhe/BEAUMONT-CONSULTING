import { useEffect, useMemo, useRef, useState } from "react";
import { apiDownload, apiRequest, apiUpload, formatDate, label } from "../api";
import { DownloadIcon, EyeIcon } from "./Icons";
import {
  buildDocumentUploadFields,
  buildFolderPayload,
  filterDeliverablesForProject,
  formatScannerUploadError,
  validateSubfolderProject,
} from "../documentLinkUtils";
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  CLIENT_DOCUMENT_REVIEW_ACTIONS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_VISIBILITIES,
  formatBytes,
  formatDateTime,
  validateUploadFile,
} from "../constants";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  Pagination,
  PanelHeading,
  ProgressBar,
  StatusPill,
} from "./SharedUI";

function flattenFolders(nodes = [], depth = 0) {
  const out = [];
  for (const node of nodes) {
    out.push({ ...node, depth });
    if (Array.isArray(node.children) && node.children.length) {
      out.push(...flattenFolders(node.children, depth + 1));
    }
  }
  return out;
}

export default function DocumentsPage({ user, token, permissions, documentId, onNavigate }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff ? permissions.has("document.write") : permissions.has("client.documents.upload");
  const canReview = !isStaff && permissions.has("client.documents.review");

  const [orgs, setOrgs] = useState([]);
  const [selectedOrgId, setSelectedOrgId] = useState(() => (isStaff ? "" : user.organisation?.id || ""));
  const [projects, setProjects] = useState([]);
  const [tree, setTree] = useState([]);
  const [selectedFolderId, setSelectedFolderId] = useState(""); // "" = all, "root" = root only, uuid = folder
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState({ search: "", category: "", visibility: "", projectId: "" });
  const [page, setPage] = useState(1);
  const [reloadCount, setReloadCount] = useState(0);
  const [docsState, setDocsState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderProjectId, setNewFolderProjectId] = useState("");
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [editingFolder, setEditingFolder] = useState(null);
  const [editFolderName, setEditFolderName] = useState("");
  const [editFolderProjectId, setEditFolderProjectId] = useState("");

  // Load org list (staff) and project list for selectors.
  useEffect(() => {
    const controller = new AbortController();
    if (isStaff) {
      apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: controller.signal })
        .then((res) => {
          const rows = res?.data || [];
          setOrgs(rows);
          setSelectedOrgId((cur) => cur || rows[0]?.id || "");
        })
        .catch(() => {});
    }
    apiRequest(`/${isStaff ? "admin" : "client"}/projects?page=1&pageSize=100`, { token, signal: controller.signal })
      .then((res) => setProjects(res?.data || []))
      .catch(() => {});
    return () => controller.abort();
  }, [isStaff, token]);

  // Load folder tree for active organisation.
  useEffect(() => {
    if (isStaff && !selectedOrgId) {
      setTree([]);
      return undefined;
    }
    const controller = new AbortController();
    const path = isStaff
      ? `/admin/organisations/${encodeURIComponent(selectedOrgId)}/folders/tree`
      : "/client/folders/tree";
    apiRequest(path, { token, signal: controller.signal })
      .then((res) => setTree(Array.isArray(res?.data) ? res.data : []))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      });
    return () => controller.abort();
  }, [isStaff, reloadCount, selectedOrgId, token]);

  // Load document list.
  useEffect(() => {
    if (documentId) return undefined;
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (isStaff && selectedOrgId) query.set("organisationId", selectedOrgId);
    if (selectedFolderId) query.set("folderId", selectedFolderId);
    if (filters.search) query.set("search", filters.search);
    if (filters.category) query.set("category", filters.category);
    if (isStaff && filters.visibility) query.set("visibility", filters.visibility);
    if (filters.projectId) query.set("projectId", filters.projectId);

    setDocsState((cur) => ({ ...cur, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/documents?${query.toString()}`, { token, signal: controller.signal })
      .then((res) => setDocsState({ status: "ready", rows: res?.data || [], meta: res?.meta || null, error: "" }))
      .catch((err) => {
        if (!controller.signal.aborted) setDocsState({ status: "error", rows: [], meta: null, error: err.message });
      });
    return () => controller.abort();
  }, [documentId, filters, isStaff, page, reloadCount, selectedFolderId, selectedOrgId, token]);

  const flatFolders = useMemo(() => flattenFolders(tree), [tree]);
  const orgProjects = useMemo(
    () => (isStaff && selectedOrgId ? projects.filter((p) => p.organisationId === selectedOrgId) : projects),
    [isStaff, projects, selectedOrgId],
  );
  const projectTitleById = useMemo(
    () => new Map(projects.map((p) => [p.id, p.title])),
    [projects],
  );
  const activeParentFolder = useMemo(
    () => (selectedFolderId && selectedFolderId !== "root" ? flatFolders.find((f) => f.id === selectedFolderId) || null : null),
    [flatFolders, selectedFolderId],
  );

  useEffect(() => {
    if (activeParentFolder) {
      setNewFolderProjectId(activeParentFolder.projectId || "");
    }
  }, [activeParentFolder]);

  async function handleCreateFolder(event) {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    if (isStaff && !selectedOrgId) {
      setError("Select an organisation before creating a folder.");
      return;
    }
    const effectiveProjectId = activeParentFolder ? (activeParentFolder.projectId || "") : newFolderProjectId;
    const mismatchErr = validateSubfolderProject(activeParentFolder, effectiveProjectId);
    if (mismatchErr) {
      setError(mismatchErr);
      return;
    }
    setCreatingFolder(true);
    setError("");
    setNotice("");
    try {
      const path = isStaff
        ? `/admin/organisations/${encodeURIComponent(selectedOrgId)}/folders`
        : "/client/folders";
      const body = buildFolderPayload({
        name,
        parentId: activeParentFolder ? activeParentFolder.id : undefined,
        projectId: effectiveProjectId || undefined,
      });
      await apiRequest(path, { token, method: "POST", body });
      setNewFolderName("");
      if (!activeParentFolder) setNewFolderProjectId("");
      setNotice(`Folder "${name}" created.`);
      setReloadCount((c) => c + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleRenameFolder(event) {
    event.preventDefault();
    if (!editingFolder || !editFolderName.trim()) return;
    const parent = editingFolder.parentId ? flatFolders.find((f) => f.id === editingFolder.parentId) || null : null;
    const mismatchErr = validateSubfolderProject(parent, editFolderProjectId);
    if (mismatchErr) {
      setError(mismatchErr);
      return;
    }
    setError("");
    try {
      const body = buildFolderPayload(
        {
          name: editFolderName.trim(),
          projectId: editFolderProjectId || null,
        },
        { isEdit: true },
      );
      await apiRequest(`/${isStaff ? "admin" : "client"}/folders/${encodeURIComponent(editingFolder.id)}`, {
        token,
        method: "PATCH",
        body,
      });
      setEditingFolder(null);
      setEditFolderName("");
      setEditFolderProjectId("");
      setNotice("Folder updated.");
      setReloadCount((c) => c + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleArchiveFolder(folder) {
    if (!window.confirm(`Archive folder "${folder.name}"? Only empty folders can be archived.`)) return;
    setError("");
    try {
      await apiRequest(`/admin/folders/${encodeURIComponent(folder.id)}`, { token, method: "DELETE" });
      if (selectedFolderId === folder.id) setSelectedFolderId("");
      setNotice(`Folder "${folder.name}" archived.`);
      setReloadCount((c) => c + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleQuickDownload(doc) {
    setError("");
    setNotice("");
    try {
      const info = await apiDownload(`/${isStaff ? "admin" : "client"}/documents/${encodeURIComponent(doc.id)}/download`, {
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

  if (documentId) {
    return (
      <DocumentDetail
        documentId={documentId}
        isStaff={isStaff}
        canWrite={canWrite}
        canReview={canReview}
        token={token}
        folders={flatFolders}
        projects={projects}
        onBack={() => {
          setReloadCount((c) => c + 1);
          onNavigate("/documents");
        }}
      />
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="PRIVATE DOCUMENT LIBRARY"
        title="Documents"
        subtitle="Encrypted, tenant-isolated storage with version history, malware scanning, and authorized downloads."
        actions={
          canWrite && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => setShowUpload((open) => !open)}
            >
              {showUpload ? "Close upload" : "Upload document"}
            </button>
          )
        }
      />

      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showUpload && canWrite && (
        <UploadDocumentPanel
          isStaff={isStaff}
          token={token}
          orgs={orgs}
          selectedOrgId={selectedOrgId}
          folders={flatFolders}
          projects={orgProjects}
          defaultFolderId={selectedFolderId && selectedFolderId !== "root" ? selectedFolderId : ""}
          onUploaded={(doc) => {
            setShowUpload(false);
            setNotice(`Uploaded "${doc.title}" (v${doc.currentVersionNumber}). File availability respects backend security scan status.`);
            setReloadCount((c) => c + 1);
          }}
          onCancel={() => setShowUpload(false)}
        />
      )}

      <div className="docs-layout">
        <aside className="panel docs-folders">
          <PanelHeading title="Folders" subtitle={isStaff && orgs.length ? "Scoped by organisation" : "Your library"} />
          {isStaff && (
            <div className="organisation-form-field" style={{ marginBottom: 12 }}>
              <label htmlFor="docs-org-select">Organisation</label>
              <select
                id="docs-org-select"
                className="organisation-control"
                value={selectedOrgId}
                onChange={(e) => {
                  setSelectedOrgId(e.target.value);
                  setSelectedFolderId("");
                  setPage(1);
                }}
              >
                <option value="">All accessible organisations</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
          )}

          <div className="folder-list" role="tree" aria-label="Document folders">
            <button
              type="button"
              className={`folder-item ${selectedFolderId === "" ? "folder-item-active" : ""}`}
              onClick={() => { setSelectedFolderId(""); setPage(1); }}
            >
              All documents
            </button>
            <button
              type="button"
              className={`folder-item ${selectedFolderId === "root" ? "folder-item-active" : ""}`}
              onClick={() => { setSelectedFolderId("root"); setPage(1); }}
            >
              Root (unfiled)
            </button>
            {flatFolders.map((folder) => {
              const linkedProject = folder.projectTitle || (folder.projectId ? projectTitleById.get(folder.projectId) : "");
              return (
                <div className="folder-row" key={folder.id} style={{ paddingLeft: folder.depth * 14 }}>
                  <button
                    type="button"
                    className={`folder-item ${selectedFolderId === folder.id ? "folder-item-active" : ""}`}
                    onClick={() => { setSelectedFolderId(folder.id); setPage(1); }}
                  >
                    <span>{folder.name}</span>
                    {linkedProject && <span className="cell-sub"> · {linkedProject}</span>}
                  </button>
                  {canWrite && (
                    <div className="folder-actions">
                      <button
                        type="button"
                        className="link-btn"
                        title="Edit folder"
                        aria-label={`Edit ${folder.name}`}
                        onClick={() => {
                          setEditingFolder(folder);
                          setEditFolderName(folder.name);
                          setEditFolderProjectId(folder.projectId || "");
                        }}
                      >
                        Edit
                      </button>
                      {isStaff && (
                        <button
                          type="button"
                          className="link-btn link-danger"
                          title="Archive folder"
                          aria-label={`Archive ${folder.name}`}
                          onClick={() => handleArchiveFolder(folder)}
                        >
                          Del
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {editingFolder && (
            <form className="inline-stack" onSubmit={handleRenameFolder} style={{ marginTop: 12 }}>
              <input
                className="organisation-control"
                value={editFolderName}
                onChange={(e) => setEditFolderName(e.target.value)}
                aria-label="Folder name"
                maxLength={150}
                required
              />
              <select
                className="organisation-control"
                aria-label="Linked project"
                value={editFolderProjectId}
                disabled={Boolean(editingFolder.parentId)}
                onChange={(e) => setEditFolderProjectId(e.target.value)}
              >
                <option value="">No project link</option>
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
              <div className="button-row">
                <button type="submit" className="button button-primary button-small">Save</button>
                <button type="button" className="button button-secondary button-small" onClick={() => setEditingFolder(null)}>Cancel</button>
              </div>
            </form>
          )}

          {canWrite && (
            <form className="inline-stack" onSubmit={handleCreateFolder} style={{ marginTop: 14 }}>
              <label className="visually-hidden" htmlFor="new-folder-name">New folder name</label>
              <input
                id="new-folder-name"
                className="organisation-control"
                placeholder={selectedFolderId && selectedFolderId !== "root" ? "New subfolder name" : "New folder name"}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                maxLength={150}
              />
              <label className="visually-hidden" htmlFor="new-folder-project">Linked project (optional)</label>
              <select
                id="new-folder-project"
                className="organisation-control"
                value={activeParentFolder ? (activeParentFolder.projectId || "") : newFolderProjectId}
                disabled={Boolean(activeParentFolder)}
                onChange={(e) => setNewFolderProjectId(e.target.value)}
              >
                <option value="">No project link</option>
                {orgProjects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
              {activeParentFolder && (
                <span className="muted" style={{ fontSize: "0.8rem" }}>
                  Subfolder project matches parent ({activeParentFolder.projectId ? (projectTitleById.get(activeParentFolder.projectId) || "linked project") : "none"}).
                </span>
              )}
              <button
                type="submit"
                className="button button-secondary button-small"
                disabled={creatingFolder || !newFolderName.trim()}
              >
                {creatingFolder ? "Creating…" : "Create folder"}
              </button>
            </form>
          )}
        </aside>

        <section className="panel table-panel docs-main">
          <div className="organisation-toolbar module-toolbar">
            <form
              className="organisation-search"
              onSubmit={(e) => {
                e.preventDefault();
                setFilters((f) => ({ ...f, search: searchText.trim() }));
                setPage(1);
              }}
            >
              <input
                className="organisation-control"
                type="search"
                aria-label="Search documents"
                placeholder="Search title or filename"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              <button className="button button-secondary button-small" type="submit">Search</button>
            </form>
            <div className="organisation-toolbar-actions">
              <select
                className="organisation-control"
                aria-label="Filter by category"
                value={filters.category}
                onChange={(e) => { setFilters((f) => ({ ...f, category: e.target.value })); setPage(1); }}
              >
                <option value="">All categories</option>
                {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
              </select>
              {isStaff && (
                <select
                  className="organisation-control"
                  aria-label="Filter by visibility"
                  value={filters.visibility}
                  onChange={(e) => { setFilters((f) => ({ ...f, visibility: e.target.value })); setPage(1); }}
                >
                  <option value="">All visibility</option>
                  {DOCUMENT_VISIBILITIES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
                </select>
              )}
              <select
                className="organisation-control"
                aria-label="Filter by project"
                value={filters.projectId}
                onChange={(e) => { setFilters((f) => ({ ...f, projectId: e.target.value })); setPage(1); }}
              >
                <option value="">All projects</option>
                {orgProjects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </div>
          </div>

          {docsState.status === "loading" && <PageLoading compact />}
          {docsState.status === "error" && (
            <ErrorPanel message={docsState.error} onRetry={() => setReloadCount((c) => c + 1)} />
          )}
          {docsState.status === "ready" && (docsState.rows.length ? (
            <>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Category</th>
                      {isStaff && <th>Visibility</th>}
                      <th>Version</th>
                      <th>Size</th>
                      <th>Uploaded</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docsState.rows.map((doc) => (
                      <tr key={doc.id}>
                        <td className="cell-strong">
                          <button type="button" className="table-link" onClick={() => onNavigate(`/documents/${encodeURIComponent(doc.id)}`)}>
                            {doc.title}
                          </button>
                          <div className="cell-sub">{doc.originalFilename}{doc.folderName ? ` · ${doc.folderName}` : ""}</div>
                        </td>
                        <td>{doc.category ? label(doc.category) : "—"}</td>
                        {isStaff && <td><StatusPill status={doc.visibility} /></td>}
                        <td>v{doc.currentVersionNumber}</td>
                        <td>{formatBytes(doc.sizeBytes)}</td>
                        <td>{formatDate(doc.lastUploadedAt)}<div className="cell-sub">{doc.lastUploadedByName || "—"}</div></td>
                        <td>
                          <div className="button-row" style={{ flexWrap: "nowrap" }}>
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              style={{ padding: "6px 8px" }}
                              title="Open document"
                              aria-label={`Open ${doc.title}`}
                              onClick={() => onNavigate(`/documents/${encodeURIComponent(doc.id)}`)}
                            >
                              <EyeIcon size={15} />
                            </button>
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              style={{ padding: "6px 8px" }}
                              title="Download document"
                              aria-label={`Download ${doc.title}`}
                              onClick={() => handleQuickDownload(doc)}
                            >
                              <DownloadIcon size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={docsState.meta} page={page} onPageChange={setPage} />
            </>
          ) : (
            <EmptyState
              title="No documents found"
              detail="Upload a document or adjust your folder and search filters."
            />
          ))}
        </section>
      </div>
    </>
  );
}

function UploadDocumentPanel({ isStaff, token, orgs, selectedOrgId, folders, projects, defaultFolderId, onUploaded, onCancel }) {
  const inputRef = useRef(null);
  const [orgId, setOrgId] = useState(selectedOrgId || orgs[0]?.id || "");
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("general");
  const [visibility, setVisibility] = useState("shared");
  const [folderId, setFolderId] = useState(defaultFolderId || "");
  const [projectId, setProjectId] = useState("");
  const [deliverableId, setDeliverableId] = useState("");
  const [projectDeliverables, setProjectDeliverables] = useState([]);
  const [changeNote, setChangeNote] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setDeliverableId("");
    if (!projectId) {
      setProjectDeliverables([]);
      return undefined;
    }
    const controller = new AbortController();
    apiRequest(`/${isStaff ? "admin" : "client"}/deliverables?projectId=${encodeURIComponent(projectId)}&page=1&pageSize=100`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setProjectDeliverables(filterDeliverablesForProject(res?.data || [], projectId));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setProjectDeliverables([]);
      });
    return () => controller.abort();
  }, [isStaff, projectId, token]);

  function pickFile(chosen) {
    setError("");
    const validationError = validateUploadFile(chosen);
    if (validationError) {
      setFile(null);
      setError(validationError);
      return;
    }
    setFile(chosen);
    if (!title) setTitle(chosen.name.replace(/\.[^.]+$/, ""));
  }

  async function submit(event) {
    event.preventDefault();
    if (isStaff && !orgId) {
      setError("Please select an organisation.");
      return;
    }
    const validationError = validateUploadFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    const fields = buildDocumentUploadFields({
      isStaff,
      title,
      description,
      category,
      visibility,
      folderId,
      projectId,
      deliverableId,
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
    try {
      const endpoint = isStaff
        ? `/admin/organisations/${encodeURIComponent(orgId)}/documents`
        : "/client/documents";
      const result = await apiUpload(endpoint, { token, formData, onProgress: setProgress });
      onUploaded(result.data);
    } catch (err) {
      setError(formatScannerUploadError(err));
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="panel module-panel" style={{ marginBottom: 18 }}>
      <PanelHeading
        title="Upload secure document"
        subtitle={`Allowed types: ${ALLOWED_UPLOAD_EXTENSIONS.join(", ")} (max 20 MB). Uploads are validated and scanned by the server.`}
      />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}
      <form className="stack-md" onSubmit={submit}>
        <div
          className={`upload-dropzone ${dragOver ? "upload-dropzone-active" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.[0]) pickFile(e.dataTransfer.files[0]);
          }}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          aria-label="Drop a file here or press Enter to choose a file"
        >
          <input
            ref={inputRef}
            type="file"
            className="visually-hidden"
            onChange={(e) => e.target.files?.[0] && pickFile(e.target.files[0])}
          />
          {file ? (
            <div><strong>{file.name}</strong> · {formatBytes(file.size)}</div>
          ) : (
            <div><strong>Drag &amp; drop a file here</strong> or click to browse</div>
          )}
        </div>

        <div className="form-grid-3">
          {isStaff && (
            <div className="organisation-form-field">
              <label htmlFor="upload-org">Organisation *</label>
              <select id="upload-org" className="organisation-control" value={orgId} onChange={(e) => setOrgId(e.target.value)} required>
                <option value="">Select organisation</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
          )}
          <div className="organisation-form-field">
            <label htmlFor="upload-title">Title</label>
            <input id="upload-title" className="organisation-control" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </div>
          <div className="organisation-form-field">
            <label htmlFor="upload-category">Category</label>
            <select id="upload-category" className="organisation-control" value={category} onChange={(e) => setCategory(e.target.value)}>
              {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
            </select>
          </div>
          {isStaff && (
            <div className="organisation-form-field">
              <label htmlFor="upload-visibility">Visibility</label>
              <select id="upload-visibility" className="organisation-control" value={visibility} onChange={(e) => setVisibility(e.target.value)}>
                {DOCUMENT_VISIBILITIES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
              </select>
            </div>
          )}
          <div className="organisation-form-field">
            <label htmlFor="upload-folder">Folder</label>
            <select id="upload-folder" className="organisation-control" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">Root (unfiled)</option>
              {folders.map((f) => <option key={f.id} value={f.id}>{"— ".repeat(f.depth)}{f.name}</option>)}
            </select>
          </div>
          <div className="organisation-form-field">
            <label htmlFor="upload-project">Project</label>
            <select id="upload-project" className="organisation-control" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">None</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          </div>
          <div className="organisation-form-field">
            <label htmlFor="upload-deliverable">Deliverable (optional)</label>
            <select
              id="upload-deliverable"
              className="organisation-control"
              value={deliverableId}
              disabled={!projectId}
              onChange={(e) => setDeliverableId(e.target.value)}
            >
              <option value="">{projectId ? "None" : "Select a project first"}</option>
              {projectDeliverables.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
            </select>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="organisation-form-field">
            <label htmlFor="upload-description">Description</label>
            <input id="upload-description" className="organisation-control" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
          </div>
          <div className="organisation-form-field">
            <label htmlFor="upload-note">Version note</label>
            <input id="upload-note" className="organisation-control" placeholder="Initial upload" value={changeNote} onChange={(e) => setChangeNote(e.target.value)} maxLength={500} />
          </div>
        </div>

        {uploading && (
          <div className="stack-sm">
            <ProgressBar value={progress} />
            <span className="muted">Uploading &amp; verifying security scan… {progress}%</span>
          </div>
        )}

        <div className="button-row">
          <button type="submit" className="button button-primary" disabled={uploading || !file}>
            {uploading ? "Uploading…" : "Upload securely"}
          </button>
          <button type="button" className="button button-secondary" onClick={onCancel} disabled={uploading}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

function DocumentDetail({ documentId, isStaff, canWrite, canReview, token, folders, projects, onBack }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [reviews, setReviews] = useState([]);
  const [reload, setReload] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  // Edit metadata form
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ title: "", description: "", category: "", folderId: "", projectId: "", visibility: "shared" });

  // New version upload
  const [versionFile, setVersionFile] = useState(null);
  const [versionNote, setVersionNote] = useState("");
  const [versionProgress, setVersionProgress] = useState(0);
  const [uploadingVersion, setUploadingVersion] = useState(false);

  // Reviews
  const [reviewAction, setReviewAction] = useState("comment");
  const [reviewComment, setReviewComment] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading", data: null, error: "" });
    const prefix = isStaff ? "/admin" : "/client";
    Promise.all([
      apiRequest(`${prefix}/documents/${encodeURIComponent(documentId)}`, { token, signal: controller.signal }),
      apiRequest(`${prefix}/documents/${encodeURIComponent(documentId)}/reviews`, { token, signal: controller.signal }).catch(() => ({ data: [] })),
    ])
      .then(([docRes, revRes]) => {
        const doc = docRes?.data;
        setState({ status: "ready", data: doc, error: "" });
        setReviews(revRes?.data || []);
        setEditForm({
          title: doc.title || "",
          description: doc.description || "",
          category: doc.category || "",
          folderId: doc.folderId || "",
          projectId: doc.projectId || "",
          visibility: doc.visibility || "shared",
        });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setState({ status: "error", data: null, error: err.message });
      });
    return () => controller.abort();
  }, [documentId, isStaff, reload, token]);

  async function downloadVersion(version) {
    setError("");
    setNotice("");
    try {
      const info = await apiDownload(
        `/${isStaff ? "admin" : "client"}/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(version.id)}/download`,
        { token, fallbackFilename: version.originalFilename || "document" },
      );
      setNotice(`Downloaded v${version.versionNumber}: ${info.filename}`);
    } catch (err) {
      if (err.code === "SCAN_REQUIRED") {
        setError("Security scan required: this version cannot be downloaded until it passes malware scanning.");
      } else {
        setError(err.message);
      }
    }
  }

  async function saveMetadata(event) {
    event.preventDefault();
    setError("");
    try {
      const body = {
        title: editForm.title.trim(),
        description: editForm.description.trim() || null,
        category: editForm.category || null,
        folderId: editForm.folderId || null,
        projectId: editForm.projectId || null,
      };
      if (isStaff) body.visibility = editForm.visibility;
      await apiRequest(`/${isStaff ? "admin" : "client"}/documents/${encodeURIComponent(documentId)}`, {
        token,
        method: "PATCH",
        body,
      });
      setEditing(false);
      setNotice("Document metadata updated.");
      setReload((c) => c + 1);
    } catch (err) {
      setError(err.message);
    }
  }

  async function uploadNewVersion(event) {
    event.preventDefault();
    const invalid = validateUploadFile(versionFile);
    if (invalid) {
      setError(invalid);
      return;
    }
    const formData = new FormData();
    formData.append("file", versionFile);
    if (versionNote.trim()) formData.append("changeNote", versionNote.trim());
    setUploadingVersion(true);
    setVersionProgress(0);
    setError("");
    try {
      await apiUpload(`/${isStaff ? "admin" : "client"}/documents/${encodeURIComponent(documentId)}/versions`, {
        token,
        formData,
        onProgress: setVersionProgress,
      });
      setVersionFile(null);
      setVersionNote("");
      setNotice("New version uploaded.");
      setReload((c) => c + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingVersion(false);
    }
  }

  async function archiveDocument() {
    if (!window.confirm("Archive this document? It will be hidden from active lists while retaining version history for compliance.")) return;
    setError("");
    try {
      await apiRequest(`/admin/documents/${encodeURIComponent(documentId)}`, { token, method: "DELETE" });
      onBack();
    } catch (err) {
      setError(err.message);
    }
  }

  async function requestReview(event) {
    event.preventDefault();
    setSubmittingReview(true);
    setError("");
    try {
      await apiRequest(
        `/admin/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(state.data.currentVersionId)}/request-review`,
        { token, method: "POST", body: reviewComment.trim() ? { comment: reviewComment.trim() } : {} },
      );
      setReviewComment("");
      setNotice("Client review requested for the current version.");
      setReload((c) => c + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingReview(false);
    }
  }

  async function submitClientReview(event) {
    event.preventDefault();
    setSubmittingReview(true);
    setError("");
    try {
      await apiRequest(
        `/client/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(state.data.currentVersionId)}/reviews`,
        { token, method: "POST", body: { action: reviewAction, comment: reviewComment.trim() || undefined } },
      );
      setReviewComment("");
      setNotice("Review submitted.");
      setReload((c) => c + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingReview(false);
    }
  }

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") {
    return (
      <>
        <PageHeading eyebrow="DOCUMENT" title="Document details" />
        <ErrorPanel message={state.error} onRetry={() => setReload((c) => c + 1)} />
        <button type="button" className="button button-secondary" onClick={onBack}>Back to documents</button>
      </>
    );
  }

  const doc = state.data;
  return (
    <>
      <PageHeading
        eyebrow="DOCUMENT DETAILS"
        title={doc.title}
        subtitle={`${doc.originalFilename} · Version ${doc.currentVersionNumber} · ${formatBytes(doc.sizeBytes)}`}
        actions={
          <div className="button-row">
            <button type="button" className="button button-secondary" onClick={onBack}>Back</button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => downloadVersion({
                id: doc.currentVersionId,
                versionNumber: doc.currentVersionNumber,
                originalFilename: doc.originalFilename,
              })}
            >
              Download current
            </button>
          </div>
        }
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <PanelHeading
          title="Metadata"
          subtitle="Private storage metadata (internal storage keys and paths are never exposed)."
          actions={
            canWrite && (
              <div className="button-row">
                <button type="button" className="button button-secondary button-small" onClick={() => setEditing((v) => !v)}>
                  {editing ? "Cancel edit" : "Edit metadata"}
                </button>
                {isStaff && (
                  <button type="button" className="button button-danger button-small" onClick={archiveDocument}>
                    Archive
                  </button>
                )}
              </div>
            )
          }
        />

        {editing ? (
          <form className="stack-md" onSubmit={saveMetadata}>
            <div className="form-grid-3">
              <div className="organisation-form-field">
                <label htmlFor="edit-doc-title">Title</label>
                <input id="edit-doc-title" className="organisation-control" value={editForm.title} onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="edit-doc-cat">Category</label>
                <select id="edit-doc-cat" className="organisation-control" value={editForm.category} onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}>
                  <option value="">None</option>
                  {DOCUMENT_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="edit-doc-folder">Folder</label>
                <select id="edit-doc-folder" className="organisation-control" value={editForm.folderId} onChange={(e) => setEditForm((f) => ({ ...f, folderId: e.target.value }))}>
                  <option value="">Root (unfiled)</option>
                  {folders.map((f) => <option key={f.id} value={f.id}>{"— ".repeat(f.depth)}{f.name}</option>)}
                </select>
              </div>
              <div className="organisation-form-field">
                <label htmlFor="edit-doc-project">Project</label>
                <select id="edit-doc-project" className="organisation-control" value={editForm.projectId} onChange={(e) => setEditForm((f) => ({ ...f, projectId: e.target.value }))}>
                  <option value="">None</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </div>
              {isStaff && (
                <div className="organisation-form-field">
                  <label htmlFor="edit-doc-vis">Visibility</label>
                  <select id="edit-doc-vis" className="organisation-control" value={editForm.visibility} onChange={(e) => setEditForm((f) => ({ ...f, visibility: e.target.value }))}>
                    {DOCUMENT_VISIBILITIES.map((v) => <option key={v} value={v}>{label(v)}</option>)}
                  </select>
                </div>
              )}
            </div>
            <div className="organisation-form-field">
              <label htmlFor="edit-doc-desc">Description</label>
              <textarea id="edit-doc-desc" rows={2} className="organisation-control organisation-textarea" value={editForm.description} onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            <button type="submit" className="button button-primary button-small">Save changes</button>
          </form>
        ) : (
          <dl className="organisation-detail-grid">
            <div className="organisation-detail-field"><dt>Organisation</dt><dd>{doc.organisationName || "—"}</dd></div>
            <div className="organisation-detail-field"><dt>Folder</dt><dd>{doc.folderName || "Root"}</dd></div>
            <div className="organisation-detail-field"><dt>Project</dt><dd>{doc.projectTitle || "—"}</dd></div>
            <div className="organisation-detail-field"><dt>Category</dt><dd>{doc.category ? label(doc.category) : "—"}</dd></div>
            <div className="organisation-detail-field"><dt>Visibility</dt><dd><StatusPill status={doc.visibility} /></dd></div>
            <div className="organisation-detail-field"><dt>MIME type</dt><dd>{doc.mimeType}</dd></div>
            <div className="organisation-detail-field"><dt>Uploaded by</dt><dd>{doc.lastUploadedByName || "—"}</dd></div>
            <div className="organisation-detail-field"><dt>Last updated</dt><dd>{formatDateTime(doc.lastUploadedAt)}</dd></div>
            <div className="organisation-detail-field organisation-form-field-wide"><dt>SHA-256 checksum</dt><dd><code className="mono-wrap">{doc.sha256Checksum}</code></dd></div>
            <div className="organisation-detail-field organisation-form-field-wide"><dt>Description</dt><dd>{doc.description || "—"}</dd></div>
          </dl>
        )}
      </section>

      <section className="panel module-panel" style={{ marginTop: 18 }}>
        <PanelHeading title="Version history" subtitle="Append-only immutable versions. Previous versions remain downloadable if permitted." />
        {canWrite && (
          <form className="inline-form wrap-form" onSubmit={uploadNewVersion} style={{ marginBottom: 16 }}>
            <input
              type="file"
              aria-label="Choose new version file"
              onChange={(e) => setVersionFile(e.target.files?.[0] || null)}
            />
            <input
              className="organisation-control"
              placeholder="Change note (optional)"
              value={versionNote}
              onChange={(e) => setVersionNote(e.target.value)}
              maxLength={500}
            />
            <button type="submit" className="button button-primary button-small" disabled={uploadingVersion || !versionFile}>
              {uploadingVersion ? `Uploading ${versionProgress}%` : "Upload new version"}
            </button>
          </form>
        )}
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>Version</th><th>Filename</th><th>Size</th><th>Uploaded by</th><th>Date</th><th>Change note</th><th>Download</th></tr>
            </thead>
            <tbody>
              {(doc.versions || []).map((v) => (
                <tr key={v.id}>
                  <td className="cell-strong">v{v.versionNumber}</td>
                  <td>{v.originalFilename}</td>
                  <td>{formatBytes(v.sizeBytes)}</td>
                  <td>{v.uploadedByName || "—"}</td>
                  <td>{formatDateTime(v.createdAt)}</td>
                  <td>{v.changeNote || "—"}</td>
                  <td>
                    <button type="button" className="button button-secondary button-small" onClick={() => downloadVersion(v)}>
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel module-panel" style={{ marginTop: 18 }}>
        <PanelHeading title="Document reviews & approvals" subtitle="Version-scoped review history." />
        {isStaff && canWrite && (
          <form className="inline-form wrap-form" onSubmit={requestReview} style={{ marginBottom: 16 }}>
            <input
              className="organisation-control"
              placeholder="Optional note for client reviewers"
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
            />
            <button type="submit" className="button button-primary button-small" disabled={submittingReview}>
              Request client review (v{doc.currentVersionNumber})
            </button>
          </form>
        )}
        {canReview && (
          <form className="inline-form wrap-form" onSubmit={submitClientReview} style={{ marginBottom: 16 }}>
            <select
              className="organisation-control"
              aria-label="Review decision"
              value={reviewAction}
              onChange={(e) => setReviewAction(e.target.value)}
            >
              {CLIENT_DOCUMENT_REVIEW_ACTIONS.map((a) => <option key={a} value={a}>{label(a)}</option>)}
            </select>
            <input
              className="organisation-control"
              placeholder="Review comment"
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              required={reviewAction !== "approved"}
            />
            <button type="submit" className="button button-primary button-small" disabled={submittingReview}>
              Submit review
            </button>
          </form>
        )}
        {reviews.length ? (
          <div className="activity-list">
            {reviews.map((rev) => (
              <div className="activity-row" key={rev.id}>
                <StatusPill status={rev.action} />
                <div className="activity-copy">
                  <strong>{rev.comment || label(rev.action)}</strong>
                  <span>{rev.actorName || "User"} · v{rev.versionNumber ?? "?"}</span>
                </div>
                <time>{formatDateTime(rev.createdAt)}</time>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="No review activity yet" detail="Review requests and client approvals will appear here." />
        )}
      </section>
    </>
  );
}
