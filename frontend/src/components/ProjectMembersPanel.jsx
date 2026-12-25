import { useEffect, useMemo, useState } from "react";
import { apiRequest, label } from "../api";
import { UserIcon } from "./Icons";
import { EmptyState, ErrorPanel, NoticeBanner, PageLoading, PanelHeading, StatusPill } from "./SharedUI";
import {
  MAX_PROJECT_MEMBERS,
  addMemberId,
  buildProjectMembersPayload,
  removeMemberId,
} from "../projectMembersUtils";

export default function ProjectMembersPanel({
  projectId,
  organisationId,
  initialMembers = [],
  canWrite = false,
  canReadOrgUsers = false,
  token,
  onUpdated,
}) {
  const [members, setMembers] = useState(Array.isArray(initialMembers) ? initialMembers : []);
  const [orgUsersState, setOrgUsersState] = useState({ status: "idle", rows: [], error: "" });
  const [orgUsersReload, setOrgUsersReload] = useState(0);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setMembers(Array.isArray(initialMembers) ? initialMembers : []);
  }, [initialMembers]);

  useEffect(() => {
    if (!canWrite || !canReadOrgUsers || !organisationId) return undefined;
    const controller = new AbortController();
    setOrgUsersState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/admin/organisations/${encodeURIComponent(organisationId)}/users`, {
      token,
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setOrgUsersState({
            status: "ready",
            rows: Array.isArray(res?.data) ? res.data : [],
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setOrgUsersState({ status: "error", rows: [], error: err.message });
        }
      });
    return () => controller.abort();
  }, [canReadOrgUsers, canWrite, organisationId, orgUsersReload, token]);

  const currentIds = useMemo(() => members.map((m) => m.id), [members]);
  const memberIdSet = useMemo(() => new Set(currentIds), [currentIds]);

  const availableUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orgUsersState.rows.filter((u) => {
      if (!u?.id || memberIdSet.has(u.id)) return false;
      if (u.status === "deactivated") return false;
      if (!q) return true;
      return `${u.fullName || ""} ${u.email || ""} ${u.role || ""}`.toLowerCase().includes(q);
    });
  }, [memberIdSet, orgUsersState.rows, searchTerm]);

  useEffect(() => {
    if (!availableUsers.some((u) => u.id === selectedUserId)) {
      setSelectedUserId(availableUsers[0]?.id || "");
    }
  }, [availableUsers, selectedUserId]);

  async function saveMembers(nextUserIds, successMessage) {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const payload = buildProjectMembersPayload(nextUserIds);
      const res = await apiRequest(`/admin/projects/${encodeURIComponent(projectId)}/members`, {
        token,
        method: "PUT",
        body: payload,
      });
      const updated = Array.isArray(res?.data?.clientMembers) ? res.data.clientMembers : null;
      if (updated) {
        setMembers(updated);
      } else {
        const byId = new Map(
          [...members, ...orgUsersState.rows].map((u) => [u.id, { id: u.id, fullName: u.fullName, email: u.email }]),
        );
        setMembers(payload.userIds.map((id) => byId.get(id) || { id, fullName: id, email: "" }));
      }
      setNotice(successMessage);
      if (onUpdated) onUpdated(res?.data || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleAdd(e) {
    e.preventDefault();
    if (!selectedUserId || saving) return;
    if (currentIds.length >= MAX_PROJECT_MEMBERS) {
      setError(`A project can have at most ${MAX_PROJECT_MEMBERS} client members.`);
      return;
    }
    const nextIds = addMemberId(currentIds, selectedUserId);
    const addedUser = orgUsersState.rows.find((u) => u.id === selectedUserId);
    saveMembers(nextIds, `Added ${addedUser?.fullName || "member"} to project.`);
  }

  function handleRemove(member) {
    if (!member?.id || saving) return;
    if (!window.confirm(`Remove ${member.fullName || member.email || "this member"} from this project?`)) {
      return;
    }
    const nextIds = removeMemberId(currentIds, member.id);
    saveMembers(nextIds, `Removed ${member.fullName || "member"} from project.`);
  }

  return (
    <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="project-members-heading">
      <PanelHeading
        title="Client project members"
        subtitle="Project membership controls which projects a Client Manager can see. Client Admins and Client Directors see all projects in their organisation."
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {canWrite && canReadOrgUsers && (
        <div className="inset-panel" style={{ marginBottom: 14 }}>
          {orgUsersState.status === "loading" && <PageLoading compact message="Loading organisation users…" />}
          {orgUsersState.status === "error" && (
            <ErrorPanel message={orgUsersState.error} onRetry={() => setOrgUsersReload((r) => r + 1)} />
          )}
          {orgUsersState.status === "ready" && (
            <form className="form-grid" onSubmit={handleAdd}>
              <div className="field-group">
                <label htmlFor="project-member-search">Filter organisation users</label>
                <input
                  id="project-member-search"
                  type="search"
                  className="organisation-control"
                  placeholder="Search by name, email, or role…"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <div className="field-group">
                <label htmlFor="project-member-select">Add member ({members.length}/{MAX_PROJECT_MEMBERS})</label>
                <select
                  id="project-member-select"
                  className="organisation-control"
                  value={selectedUserId}
                  disabled={saving || availableUsers.length === 0}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                >
                  {availableUsers.length ? (
                    availableUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName || u.email} ({label(u.role || "client")})
                      </option>
                    ))
                  ) : (
                    <option value="">No remaining users to add</option>
                  )}
                </select>
              </div>
              <div className="button-row" style={{ alignItems: "flex-end" }}>
                <button
                  type="submit"
                  className="button button-primary button-small"
                  disabled={saving || !selectedUserId}
                >
                  {saving ? "Saving…" : "Add member"}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {canWrite && !canReadOrgUsers && (
        <p className="muted" style={{ marginBottom: 12 }}>
          Adding new members requires the organisation read permission (`org.read`) to list organisation users.
        </p>
      )}

      {members.length ? (
        <div className="compact-list">
          {members.map((m) => (
            <div className="compact-row" key={m.id}>
              <span className="file-mark" aria-hidden="true"><UserIcon size={16} /></span>
              <div>
                <strong>{m.fullName || "Client user"}</strong>
                <span>{m.email || "—"}</span>
              </div>
              <div className="button-row">
                <StatusPill status="active">Member</StatusPill>
                {canWrite && (
                  <button
                    type="button"
                    className="button button-danger button-small"
                    disabled={saving}
                    onClick={() => handleRemove(m)}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title="No client members assigned"
          detail="Client Admins and Directors can still see this project, but Client Managers will not see it until added here."
        />
      )}
    </section>
  );
}
