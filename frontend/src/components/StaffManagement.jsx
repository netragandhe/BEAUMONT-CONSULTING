import { useEffect, useMemo, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import InviteDeliveryBanner from "./InviteDeliveryBanner";

const STAFF_ROLES = ["super_admin", "admin", "consultant", "trainer"];
const STAFF_EDITABLE_STATUSES = ["active", "deactivated"];

function emptyInviteForm() {
  return {
    email: "",
    fullName: "",
    staffRole: "consultant",
    jobTitle: "",
    phone: "",
  };
}

export default function StaffManagement({ token, currentUser, canManage }) {
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [reloadCount, setReloadCount] = useState(0);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [mode, setMode] = useState(null); // null | { type: "create" } | { type: "edit", user }
  const [inviteInfo, setInviteInfo] = useState(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, status: "loading", error: "" }));
    apiRequest("/admin/staff", { token, signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result?.data)) {
          throw new Error("The server returned an unexpected staff list response.");
        }
        setState({ status: "ready", rows: result.data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState((current) => ({ ...current, status: "error", error: error.message }));
        }
      });
    return () => controller.abort();
  }, [reloadCount, token]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return state.rows.filter((row) => {
      if (roleFilter && row.staffRole !== roleFilter) return false;
      if (!term) return true;
      return (
        row.fullName?.toLowerCase().includes(term) ||
        row.email?.toLowerCase().includes(term) ||
        row.jobTitle?.toLowerCase().includes(term)
      );
    });
  }, [roleFilter, search, state.rows]);

  function handleCreated(result) {
    setMode(null);
    setInviteInfo({
      invite: result.invite,
      targetLabel: `Staff invite for ${result.user.fullName}`,
      recipientEmail: result.user.email,
    });
    setNotice("");
    setReloadCount((c) => c + 1);
  }

  function handleUpdated(updatedUser) {
    setMode(null);
    setInviteInfo(null);
    setNotice(`Updated ${updatedUser.fullName}.`);
    setReloadCount((c) => c + 1);
  }

  if (mode?.type === "create") {
    return (
      <StaffInviteForm
        token={token}
        onCancel={() => setMode(null)}
        onCreated={handleCreated}
      />
    );
  }

  if (mode?.type === "edit") {
    return (
      <StaffEditForm
        token={token}
        staffUser={mode.user}
        onCancel={() => setMode(null)}
        onUpdated={handleUpdated}
      />
    );
  }

  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">ADMINISTRATION</span>
        <h1>Staff accounts</h1>
        <p>View Beaumont staff members, roles and account statuses.</p>
      </div>

      <div className="organisation-toolbar">
        <div className="organisation-search">
          <label className="visually-hidden" htmlFor="staff-search">Search staff</label>
          <input
            id="staff-search"
            className="organisation-control"
            type="search"
            value={search}
            maxLength={100}
            placeholder="Search name, email or job title"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>

        <div className="organisation-toolbar-actions">
          <label className="visually-hidden" htmlFor="staff-role-filter">Filter by role</label>
          <select
            id="staff-role-filter"
            className="organisation-control"
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
          >
            <option value="">All roles</option>
            {STAFF_ROLES.map((role) => (
              <option key={role} value={role}>{label(role)}</option>
            ))}
          </select>
          {canManage && (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setNotice("");
                setInviteInfo(null);
                setMode({ type: "create" });
              }}
            >
              Invite staff
            </button>
          )}
        </div>
      </div>

      {notice && <div className="notice organisation-notice" role="status">{notice}</div>}
      {inviteInfo && (
        <InviteDeliveryBanner
          invite={inviteInfo.invite}
          targetLabel={inviteInfo.targetLabel}
          recipientEmail={inviteInfo.recipientEmail}
          onDismiss={() => setInviteInfo(null)}
        />
      )}

      <section className="panel table-panel">
        {state.status === "loading" && (
          <div className="page-loading page-loading-compact">
            <span className="loading-indicator" />
            <span>Loading staff accounts…</span>
          </div>
        )}
        {state.status === "error" && (
          <div className="alert alert-error resource-error" role="alert">
            <span>{state.error}</span>
            <button type="button" className="button button-secondary button-small" onClick={() => setReloadCount((c) => c + 1)}>
              Retry
            </button>
          </div>
        )}
        {state.status === "ready" && (filteredRows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Job title</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last login</th>
                  {canManage && <th scope="col"><span className="visually-hidden">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((member) => {
                  const isSelf = member.id === currentUser?.id;
                  return (
                    <tr key={member.id}>
                      <td className="cell-strong">{member.fullName}</td>
                      <td>{member.email}</td>
                      <td>{label(member.staffRole)}</td>
                      <td>{member.jobTitle || "—"}</td>
                      <td>
                        <span className={`status-pill status-${member.status}`}>
                          {label(member.status)}
                        </span>
                      </td>
                      <td>{formatDate(member.lastLoginAt)}</td>
                      {canManage && (
                        <td>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={isSelf}
                            title={isSelf ? "You cannot edit your own role or status" : undefined}
                            onClick={() => setMode({ type: "edit", user: member })}
                          >
                            {isSelf ? "Current user" : "Edit"}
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
            <strong>{search || roleFilter ? "No matching staff accounts" : "No staff accounts yet"}</strong>
            <p>{search || roleFilter ? "Try adjusting your search or role filter." : "Invited staff accounts will appear here."}</p>
          </div>
        ))}
      </section>
    </>
  );
}

function StaffInviteForm({ token, onCancel, onCreated }) {
  const [form, setForm] = useState(emptyInviteForm);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function changeField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
    setSubmitError("");
  }

  function validate() {
    const errors = {};
    const email = form.email.trim();
    const fullName = form.fullName.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Enter a valid email address.";
    if (!fullName) errors.fullName = "Full name is required.";
    else if (fullName.length > 150) errors.fullName = "Use 150 characters or fewer.";
    if (!STAFF_ROLES.includes(form.staffRole)) errors.staffRole = "Select a valid staff role.";
    if (form.jobTitle.length > 150) errors.jobTitle = "Use 150 characters or fewer.";
    if (form.phone.length > 50) errors.phone = "Use 50 characters or fewer.";
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validate();
    setFieldErrors(errors);
    setSubmitError("");
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      const result = await apiRequest("/admin/staff", {
        token,
        method: "POST",
        body: {
          email: form.email.trim(),
          fullName: form.fullName.trim(),
          staffRole: form.staffRole,
          jobTitle: form.jobTitle.trim() || null,
          phone: form.phone.trim() || null,
        },
      });
      if (!result?.data?.user?.id) {
        throw new Error("The server returned an unexpected response.");
      }
      onCreated(result.data);
    } catch (error) {
      const serverErrors = {};
      for (const detail of Array.isArray(error.details) ? error.details : []) {
        const fieldName = detail.field?.replace(/^body\./, "");
        if (fieldName) serverErrors[fieldName] = detail.message;
      }
      setFieldErrors((current) => ({ ...current, ...serverErrors }));
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">STAFF MANAGEMENT</span>
        <h1>Invite staff member</h1>
        <p>Create a Beaumont staff account and generate an activation invitation.</p>
      </div>
      {submitError && <div className="alert alert-error organisation-form-error" role="alert">{submitError}</div>}
      <form className="panel organisation-form" onSubmit={handleSubmit} noValidate>
        <div className="organisation-form-grid">
          <div className="organisation-form-field">
            <label htmlFor="staff-fullName">Full name <span aria-hidden="true">*</span></label>
            <input
              id="staff-fullName"
              className="organisation-control"
              type="text"
              maxLength={150}
              value={form.fullName}
              aria-invalid={Boolean(fieldErrors.fullName)}
              onChange={(event) => changeField("fullName", event.target.value)}
            />
            {fieldErrors.fullName && <span className="organisation-field-error">{fieldErrors.fullName}</span>}
          </div>

          <div className="organisation-form-field">
            <label htmlFor="staff-email">Email address <span aria-hidden="true">*</span></label>
            <input
              id="staff-email"
              className="organisation-control"
              type="email"
              maxLength={254}
              value={form.email}
              aria-invalid={Boolean(fieldErrors.email)}
              onChange={(event) => changeField("email", event.target.value)}
            />
            {fieldErrors.email && <span className="organisation-field-error">{fieldErrors.email}</span>}
          </div>

          <div className="organisation-form-field">
            <label htmlFor="staff-role">Staff role <span aria-hidden="true">*</span></label>
            <select
              id="staff-role"
              className="organisation-control"
              value={form.staffRole}
              aria-invalid={Boolean(fieldErrors.staffRole)}
              onChange={(event) => changeField("staffRole", event.target.value)}
            >
              {STAFF_ROLES.map((role) => (
                <option key={role} value={role}>{label(role)}</option>
              ))}
            </select>
            {fieldErrors.staffRole && <span className="organisation-field-error">{fieldErrors.staffRole}</span>}
          </div>

          <div className="organisation-form-field">
            <label htmlFor="staff-jobTitle">Job title</label>
            <input
              id="staff-jobTitle"
              className="organisation-control"
              type="text"
              maxLength={150}
              value={form.jobTitle}
              aria-invalid={Boolean(fieldErrors.jobTitle)}
              onChange={(event) => changeField("jobTitle", event.target.value)}
            />
            {fieldErrors.jobTitle && <span className="organisation-field-error">{fieldErrors.jobTitle}</span>}
          </div>

          <div className="organisation-form-field">
            <label htmlFor="staff-phone">Phone</label>
            <input
              id="staff-phone"
              className="organisation-control"
              type="text"
              maxLength={50}
              value={form.phone}
              aria-invalid={Boolean(fieldErrors.phone)}
              onChange={(event) => changeField("phone", event.target.value)}
            />
            {fieldErrors.phone && <span className="organisation-field-error">{fieldErrors.phone}</span>}
          </div>
        </div>

        <div className="organisation-form-actions">
          <button type="button" className="button button-secondary" onClick={onCancel} disabled={submitting}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={submitting}>
            {submitting ? "Sending invite…" : "Create staff invite"}
          </button>
        </div>
      </form>
    </>
  );
}

function StaffEditForm({ token, staffUser, onCancel, onUpdated }) {
  const isInvited = staffUser.status === "invited";
  const [form, setForm] = useState({
    fullName: staffUser.fullName || "",
    jobTitle: staffUser.jobTitle || "",
    phone: staffUser.phone || "",
    staffRole: staffUser.staffRole || "consultant",
    status: staffUser.status || "active",
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function changeField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
    setSubmitError("");
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = {};
    if (!form.fullName.trim()) errors.fullName = "Full name is required.";
    if (form.jobTitle.length > 150) errors.jobTitle = "Use 150 characters or fewer.";
    if (form.phone.length > 50) errors.phone = "Use 50 characters or fewer.";
    setFieldErrors(errors);
    setSubmitError("");
    if (Object.keys(errors).length) return;

    const payload = {
      fullName: form.fullName.trim(),
      jobTitle: form.jobTitle.trim() || null,
      phone: form.phone.trim() || null,
      staffRole: form.staffRole,
    };
    if (STAFF_EDITABLE_STATUSES.includes(form.status) && form.status !== staffUser.status) {
      payload.status = form.status;
    }

    setSubmitting(true);
    try {
      const result = await apiRequest(`/admin/staff/${encodeURIComponent(staffUser.id)}`, {
        token,
        method: "PATCH",
        body: payload,
      });
      if (!result?.data?.id) {
        throw new Error("The server returned an unexpected response.");
      }
      onUpdated(result.data);
    } catch (error) {
      const serverErrors = {};
      for (const detail of Array.isArray(error.details) ? error.details : []) {
        const fieldName = detail.field?.replace(/^body\./, "");
        if (fieldName) serverErrors[fieldName] = detail.message;
      }
      setFieldErrors((current) => ({ ...current, ...serverErrors }));
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">STAFF MANAGEMENT</span>
        <h1>Edit {staffUser.fullName}</h1>
        <p>{staffUser.email}</p>
      </div>
      {submitError && <div className="alert alert-error organisation-form-error" role="alert">{submitError}</div>}
      <form className="panel organisation-form" onSubmit={handleSubmit} noValidate>
        <div className="organisation-form-grid">
          <div className="organisation-form-field">
            <label htmlFor="edit-staff-fullName">Full name <span aria-hidden="true">*</span></label>
            <input
              id="edit-staff-fullName"
              className="organisation-control"
              type="text"
              maxLength={150}
              value={form.fullName}
              aria-invalid={Boolean(fieldErrors.fullName)}
              onChange={(event) => changeField("fullName", event.target.value)}
            />
            {fieldErrors.fullName && <span className="organisation-field-error">{fieldErrors.fullName}</span>}
          </div>

          <div className="organisation-form-field">
            <label htmlFor="edit-staff-role">Staff role</label>
            <select
              id="edit-staff-role"
              className="organisation-control"
              value={form.staffRole}
              onChange={(event) => changeField("staffRole", event.target.value)}
            >
              {STAFF_ROLES.map((role) => (
                <option key={role} value={role}>{label(role)}</option>
              ))}
            </select>
          </div>

          <div className="organisation-form-field">
            <label htmlFor="edit-staff-status">Status</label>
            <select
              id="edit-staff-status"
              className="organisation-control"
              value={form.status}
              onChange={(event) => changeField("status", event.target.value)}
            >
              {isInvited && <option value="invited">Invited (pending acceptance)</option>}
              {!isInvited && <option value="active">Active</option>}
              <option value="deactivated">Deactivated</option>
            </select>
          </div>

          <div className="organisation-form-field">
            <label htmlFor="edit-staff-jobTitle">Job title</label>
            <input
              id="edit-staff-jobTitle"
              className="organisation-control"
              type="text"
              maxLength={150}
              value={form.jobTitle}
              onChange={(event) => changeField("jobTitle", event.target.value)}
            />
          </div>

          <div className="organisation-form-field">
            <label htmlFor="edit-staff-phone">Phone</label>
            <input
              id="edit-staff-phone"
              className="organisation-control"
              type="text"
              maxLength={50}
              value={form.phone}
              onChange={(event) => changeField("phone", event.target.value)}
            />
          </div>
        </div>

        <div className="organisation-form-actions">
          <button type="button" className="button button-secondary" onClick={onCancel} disabled={submitting}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={submitting}>
            {submitting ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </>
  );
}
