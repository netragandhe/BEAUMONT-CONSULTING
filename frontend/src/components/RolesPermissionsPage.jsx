import React, { useEffect, useMemo, useState } from "react";
import { apiRequest } from "../api.js";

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
    <div className="page-section">
      <div className="page-heading">
        <div>
          <span className="eyebrow">ADMINISTRATION</span>
          <h1>Roles &amp; permissions</h1>
          <p className="muted">
            {canEdit
              ? "Click any toggle to enable or disable a permission live across the API."
              : "Live access matrix enforced by the backend API across staff and client roles (Super Admin required to edit)."}
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            className="button button-secondary"
            onClick={handleReset}
            disabled={resetting || Boolean(savingKey)}
          >
            {resetting ? "Resetting…" : "Reset to defaults"}
          </button>
        )}
      </div>

      {notice && (
        <div className="notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button>
        </div>
      )}
      {error && <div className="alert alert-error" role="alert">{error}</div>}

      <div className="panel" style={{ padding: "20px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", justifyContent: "space-between", alignItems: "center", marginBottom: "18px" }}>
          <div style={{ display: "flex", gap: "8px" }} role="tablist" aria-label="Role type">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "staff"}
              className={`button ${tab === "staff" ? "button-primary" : "button-secondary"}`}
              onClick={() => setTab("staff")}
            >
              Staff roles ({data?.staffRoles?.length || 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "client"}
              className={`button ${tab === "client" ? "button-primary" : "button-secondary"}`}
              onClick={() => setTab("client")}
            >
              Client roles ({data?.clientRoles?.length || 0})
            </button>
          </div>
          <input
            type="search"
            placeholder="Search permission (e.g. org, document, training)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ minWidth: "260px", maxWidth: "360px", flex: "1 1 260px", height: "40px", padding: "0 12px", border: "1px solid #dfe4ed", borderRadius: "8px" }}
          />
        </div>

        {loading ? (
          <p className="muted">Loading roles and permissions…</p>
        ) : (
          <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px", marginBottom: "20px" }}>
              {roles.map((role) => (
                <div
                  key={role.key}
                  style={{ border: "1px solid #e6eaf2", borderRadius: "10px", padding: "14px", background: "#fafbfe" }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <strong style={{ color: "#17233b", fontSize: "14px" }}>{role.label}</strong>
                    <span className="status-badge" style={{ fontSize: "11px" }}>
                      {role.permissions?.length || 0} perms
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: "12px", marginTop: "6px" }}>{role.scope}</div>
                  <code style={{ display: "inline-block", fontSize: "11px", color: "#5d6a82", marginTop: "6px" }}>{role.key}</code>
                </div>
              ))}
            </div>

            {groupedPermissions.length === 0 ? (
              <p className="muted">No permissions match "{search}".</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table className="data-table" style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: "left", padding: "10px 12px", borderBottom: "1px solid #e6eaf2" }}>Permission</th>
                      {roles.map((role) => (
                        <th key={role.key} style={{ textAlign: "center", padding: "10px 12px", borderBottom: "1px solid #e6eaf2", whiteSpace: "nowrap" }}>
                          {role.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {groupedPermissions.map(([group, perms]) => (
                      <React.Fragment key={group}>
                        <tr>
                          <td
                            colSpan={roles.length + 1}
                            style={{ background: "#f4f6fb", color: "#495670", fontWeight: 700, fontSize: "11px", letterSpacing: "0.06em", textTransform: "uppercase", padding: "8px 12px" }}
                          >
                            {group}
                          </td>
                        </tr>
                        {perms.map((perm) => (
                          <tr key={perm}>
                            <td style={{ padding: "10px 12px", borderBottom: "1px solid #f0f2f7" }}>
                              <div style={{ fontWeight: 600, fontSize: "13px", color: "#17233b" }}>{humanizePermission(perm)}</div>
                              <code style={{ fontSize: "11px", color: "#768198" }}>{perm}</code>
                            </td>
                            {roles.map((role) => {
                              const allowed = (role.permissions || []).includes(perm);
                              const isLocked = tab === "staff" && role.key === "super_admin" && lockedSet.has(perm);
                              const cellKey = `${role.key}:${perm}`;
                              const isBusy = savingKey === cellKey;
                              const disabled = !canEdit || isLocked || Boolean(savingKey) || resetting;

                              return (
                                <td key={role.key} style={{ textAlign: "center", padding: "10px 12px", borderBottom: "1px solid #f0f2f7" }}>
                                  <button
                                    type="button"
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
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      width: "28px",
                                      height: "28px",
                                      padding: 0,
                                      borderRadius: "999px",
                                      border: allowed ? "1px solid #bbf7d0" : "1px solid #e2e8f0",
                                      background: allowed ? "#e8f7ee" : "#f8fafc",
                                      color: allowed ? "#15803d" : "#94a3b8",
                                      fontWeight: 700,
                                      fontSize: "13px",
                                      cursor: disabled ? (isLocked ? "not-allowed" : "default") : "pointer",
                                      opacity: isBusy ? 0.55 : (isLocked ? 0.85 : 1),
                                      transition: "transform .12s, background .12s, border-color .12s",
                                    }}
                                  >
                                    {isBusy ? "…" : (allowed ? "✓" : "—")}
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
            )}
          </>
        )}
      </div>
    </div>
  );
}
