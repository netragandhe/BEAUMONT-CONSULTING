import { useEffect, useMemo, useState } from "react";
import { apiRequest, formatDate, label } from "../api";

export default function StaffAssignmentsSection({
  orgId,
  leadConsultantId,
  token,
  canAssignStaff,
  canReadStaff,
}) {
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [staffList, setStaffList] = useState([]);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, status: "loading", error: "" }));
    apiRequest(`/admin/organisations/${encodeURIComponent(orgId)}/staff-assignments`, {
      token,
      signal: controller.signal,
    })
      .then((result) => {
        if (!Array.isArray(result?.data)) {
          throw new Error("The server returned an unexpected staff assignments response.");
        }
        setState({ status: "ready", rows: result.data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState((current) => ({ ...current, status: "error", error: error.message }));
        }
      });

    return () => controller.abort();
  }, [orgId, reloadCount, token]);

  useEffect(() => {
    if (!canAssignStaff || !canReadStaff) return undefined;
    const controller = new AbortController();
    apiRequest("/admin/staff", { token, signal: controller.signal })
      .then((result) => {
        if (Array.isArray(result?.data)) {
          setStaffList(result.data.filter((u) => u.status !== "deactivated"));
        }
      })
      .catch(() => {
        // Non-fatal: assignment dropdown will show empty if staff list cannot be loaded.
      });
    return () => controller.abort();
  }, [canAssignStaff, canReadStaff, token]);

  const assignableStaff = useMemo(() => {
    const assignedIds = new Set(state.rows.map((row) => row.userId));
    return staffList.filter((staff) => !assignedIds.has(staff.id));
  }, [staffList, state.rows]);

  async function handleAssign(event) {
    event.preventDefault();
    if (!selectedUserId) return;
    setSubmitting(true);
    setActionError("");
    setNotice("");
    try {
      const result = await apiRequest(
        `/admin/organisations/${encodeURIComponent(orgId)}/staff-assignments`,
        {
          token,
          method: "POST",
          body: { userId: selectedUserId },
        },
      );
      if (Array.isArray(result?.data)) {
        setState({ status: "ready", rows: result.data, error: "" });
      } else {
        setReloadCount((c) => c + 1);
      }
      setSelectedUserId("");
      setNotice("Staff member assigned to organisation.");
    } catch (error) {
      setActionError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemove(assignment) {
    setRemovingId(assignment.userId);
    setActionError("");
    setNotice("");
    try {
      await apiRequest(
        `/admin/organisations/${encodeURIComponent(orgId)}/staff-assignments/${encodeURIComponent(assignment.userId)}`,
        { token, method: "DELETE" },
      );
      setNotice(`Removed ${assignment.fullName} from this organisation.`);
      setReloadCount((c) => c + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setRemovingId("");
    }
  }

  return (
    <section className="panel org-subpanel">
      <div className="panel-heading org-subpanel-heading">
        <div>
          <h2>Assigned Beaumont staff</h2>
          <p>Consultants and trainers with access to this organisation.</p>
        </div>
      </div>

      {canAssignStaff && (
        <form className="staff-assign-bar" onSubmit={handleAssign}>
          <label className="visually-hidden" htmlFor="assign-staff-select">Select staff member to assign</label>
          <select
            id="assign-staff-select"
            className="organisation-control"
            value={selectedUserId}
            onChange={(event) => {
              setSelectedUserId(event.target.value);
              setActionError("");
            }}
          >
            <option value="">
              {assignableStaff.length ? "Select a staff member to assign…" : "No unassigned active staff available"}
            </option>
            {assignableStaff.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.fullName} ({label(staff.staffRole)})
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="button button-primary button-small"
            disabled={!selectedUserId || submitting}
          >
            {submitting ? "Assigning…" : "Assign staff"}
          </button>
        </form>
      )}

      {actionError && <div className="alert alert-error org-subpanel-alert" role="alert">{actionError}</div>}
      {notice && <div className="notice org-subpanel-alert" role="status">{notice}</div>}

      {state.status === "loading" && (
        <div className="page-loading page-loading-compact">
          <span className="loading-indicator" />
          <span>Loading staff assignments…</span>
        </div>
      )}

      {state.status === "error" && (
        <div className="alert alert-error org-subpanel-alert" role="alert">
          <span>{state.error}</span>
          <button type="button" className="button button-secondary button-small" onClick={() => setReloadCount((c) => c + 1)}>
            Retry
          </button>
        </div>
      )}

      {state.status === "ready" && (state.rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Assigned</th>
                {canAssignStaff && <th scope="col"><span className="visually-hidden">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {state.rows.map((assignment) => {
                const isLead = assignment.userId === leadConsultantId;
                return (
                  <tr key={assignment.id}>
                    <td className="cell-strong">
                      {assignment.fullName}
                      {isLead && <span className="status-pill status-active lead-badge">Lead consultant</span>}
                    </td>
                    <td>{assignment.email}</td>
                    <td>{label(assignment.staffRole)}</td>
                    <td>{formatDate(assignment.createdAt)}</td>
                    {canAssignStaff && (
                      <td>
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={isLead || removingId === assignment.userId}
                          title={isLead ? "Change the organisation's lead consultant before removing" : undefined}
                          onClick={() => handleRemove(assignment)}
                        >
                          {removingId === assignment.userId ? "Removing…" : "Remove"}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <span className="empty-mark">—</span>
          <strong>No staff assigned</strong>
          <p>Assign consultants or trainers to grant them access to this organisation.</p>
        </div>
      ))}
    </section>
  );
}
