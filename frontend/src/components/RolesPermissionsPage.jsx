import React, { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../api.js";
import { CheckIcon, CloseIcon } from "./Icons.jsx";
import { EmptyState, PageHeading, PageLoading } from "./SharedUI.jsx";

function humanizePermission(perm) {
  const parts = String(perm || "").split(".");
  return parts
    .map((part) => part.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()))
    .join(" — ");
}

function groupName(perm, tab) {
  const parts = String(perm || "").split(".");
  const key = tab === "client" && parts[0] === "client" ? (parts[1] || "general") : (parts[0] || "general");
  return key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export default function RolesPermissionsPage({ token }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState("staff");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    apiRequest("/admin/roles-permissions", { token, signal: controller.signal })
      .then((res) => {
        setData(res?.data || { staffRoles: [], clientRoles: [], lockedSuperAdminPermissions: [], canEdit: false });
        setLoading(false);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setError(err?.message || "Could not load roles and permissions.");
        setLoading(false);
      });
    return () => controller.abort();
  }, [token]);

  const canEdit = Boolean(data?.canEdit);
  const lockedSet = useMemo(() => new Set(data?.lockedSuperAdminPermissions || []), [data]);

  const roles = useMemo(() => {
    if (!data) return [];
    return tab === "staff" ? data.staffRoles || [] : data.clientRoles || [];
  }, [data, tab]);

  const groupedPermissions = useMemo(() => {
    const all = new Set();
    for (const role of roles) {
      for (const perm of role.permissions || []) all.add(perm);
    }
    // Also include every known permission from the same tab's defaults via union (all roles).
    const q = search.trim().toLowerCase();
    const list = Array.from(all)
      .filter((perm) => !q || perm.toLowerCase().includes(q) || humanizePermission(perm).toLowerCase().includes(q))
      .sort((a, b) => a.localeCompare(b));

    const groups = new Map();
    for (const perm of list) {
      const group = groupName(perm, tab);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(perm);
    }
    return Array.from(groups.entries());
  }, [roles, search, tab]);

  async function togglePermission(role, perm) {
    if (!canEdit || savingKey || resetting) return;
    const isLocked = tab === "staff" && role.key === "super_admin" && lockedSet.has(perm);
    if (isLocked) return;

    const current = new Set(role.permissions || []);
    const willEnable = !current.has(perm);
    if (willEnable) current.add(perm);
    else current.delete(perm);

    const cellKey = `${role.key}:${perm}`;
    setSavingKey(cellKey);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest("/admin/roles-permissions", {
        token,
        method: "PUT",
        body: {
          roleType: tab,
          roleKey: role.key,
          permissions: Array.from(current),
        },
      });
      setData(res?.data || data);
      setNotice(`${role.label}: "${perm}" ${willEnable ? "enabled" : "disabled"}.`);
    } catch (err) {
      setError(err?.message || "Could not update role permissions.");
    } finally {
      setSavingKey("");
    }
  }

  async function handleReset() {
    if (!canEdit || savingKey || resetting) return;
    setResetting(true);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest("/admin/roles-permissions/reset", {
        token,
        method: "POST",
      });
      setData(res?.data || data);
      setNotice("All roles and permissions have been reset to defaults.");
    } catch (err) {
      setError(err?.message || "Could not reset roles and permissions.");
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="ADMINISTRATION"
        title="Roles & permissions"
        subtitle={
          canEdit
            ? "Click any toggle to enable or disable a permission live across the API."
            : "Live access matrix enforced by the backend API across staff and client roles (Super Admin required to edit)."
        }
        actions={canEdit && (
          <button
            type="button"
            className="button button-secondary"
            onClick={handleReset}
            disabled={resetting || Boolean(savingKey)}
          >
            {resetting ? "Resetting…" : "Reset to defaults"}
          </button>
        )}
      />

      {notice && (
        <div className="notice module-notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}><CloseIcon size={15} /></button>
        </div>
      )}
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <div className="roles-toolbar">
          <div className="tabs-row" role="tablist" aria-label="Role type">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "staff"}
              className={`tab-btn ${tab === "staff" ? "tab-btn-active" : ""}`}
              onClick={() => setTab("staff")}
            >
              Staff roles ({data?.staffRoles?.length || 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "client"}
              className={`tab-btn ${tab === "client" ? "tab-btn-active" : ""}`}
              onClick={() => setTab("client")}
            >
              Client roles ({data?.clientRoles?.length || 0})
            </button>
          </div>
          <input
            type="search"
            className="organisation-control roles-search"
            placeholder="Search permission (e.g. org, document, training)..."
            aria-label="Search permissions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {loading ? (
          <PageLoading compact message="Loading roles and permissions…" />
        ) : (
          <>
            <div className="roles-card-grid">
              {roles.map((role) => (
                <div className="roles-summary-card" key={role.key}>
                  <div className="roles-summary-head">
                    <strong>{role.label}</strong>
                    <span className="status-pill">
                      {role.permissions?.length || 0} perms
                    </span>
                  </div>
                  <div className="roles-summary-scope">{role.scope}</div>
                  <code className="roles-summary-code">{role.key}</code>
                </div>
              ))}
            </div>

            {groupedPermissions.length === 0 ? (
              <EmptyState title="No matching permissions" detail={`No permissions match "${search}".`} />
            ) : (
              <div className="panel table-panel">
                <div className="table-scroll">
                  <table className="roles-table">
                    <thead>
                      <tr>
                        <th>Permission</th>
                        {roles.map((role) => (
                          <th key={role.key}>{role.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {groupedPermissions.map(([group, perms]) => (
                        <React.Fragment key={group}>
                          <tr className="roles-group-row">
                            <td colSpan={roles.length + 1}>{group}</td>
                          </tr>
                          {perms.map((perm) => (
                            <tr key={perm}>
                              <td>
                                <div className="roles-perm-title">{humanizePermission(perm)}</div>
                                <code className="roles-perm-code">{perm}</code>
                              </td>
                              {roles.map((role) => {
                                const allowed = (role.permissions || []).includes(perm);
                                const isLocked = tab === "staff" && role.key === "super_admin" && lockedSet.has(perm);
                                const cellKey = `${role.key}:${perm}`;
                                const isBusy = savingKey === cellKey;
                                const disabled = !canEdit || isLocked || Boolean(savingKey) || resetting;
                                const classes = [
                                  "roles-toggle",
                                  allowed ? "roles-toggle-on" : "",
                                  isLocked ? "roles-toggle-locked" : "",
                                  isBusy ? "roles-toggle-busy" : "",
                                ].filter(Boolean).join(" ");

                                return (
                                  <td key={role.key} className="roles-cell-center">
                                    <button
                                      type="button"
                                      className={classes}
                                      disabled={disabled}
                                      onClick={() => togglePermission(role, perm)}
                                      aria-label={`${role.label} ${perm} ${allowed ? "enabled" : "disabled"}`}
                                      aria-pressed={allowed}
                                      title={
                                        isLocked
                                          ? "Required core Super Admin permission (locked)"
                                          : canEdit
                                            ? `Click to ${allowed ? "disable" : "enable"} for ${role.label}`
                                            : (allowed ? "Allowed" : "Not allowed")
                                      }
                                    >
                                      {isBusy ? "…" : (allowed ? <CheckIcon size={14} /> : "—")}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
