import { useEffect, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import InviteDeliveryBanner from "./InviteDeliveryBanner";

const CLIENT_ROLES = [
  "client_admin",
  "client_director",
  "client_manager",
  "client_training_coordinator",
  "client_learner",
];
const EDITABLE_STATUSES = ["active", "deactivated"];

function emptyClientInviteForm() {
  return {
    email: "",
    fullName: "",
    role: "client_admin",
    jobTitle: "",
    phone: "",
  };
}

export default function OrganisationUsersSection({ orgId, token, canManageUsers }) {
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [reloadCount, setReloadCount] = useState(0);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [resendingId, setResendingId] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [inviteInfo, setInviteInfo] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, status: "loading", error: "" }));
    apiRequest(`/admin/organisations/${encodeURIComponent(orgId)}/users`, {
      token,
      signal: controller.signal,
    })
      .then((result) => {
        if (!Array.isArray(result?.data)) {
          throw new Error("The server returned an unexpected organisation users response.");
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

  async function handleResendInvite(user) {
    setResendingId(user.id);
    setActionError("");
    setNotice("");
    setInviteInfo(null);
    try {
      const result = await apiRequest(
        `/admin/organisations/${encodeURIComponent(orgId)}/users/${encodeURIComponent(user.id)}/resend-invite`,
        { token, method: "POST" },
      );
      setInviteInfo({
        invite: result?.data?.invite,
        targetLabel: `Resent invitation for ${user.fullName}`,
        recipientEmail: user.email,
      });
    } catch (error) {
      setActionError(error.message);
    } finally {
      setResendingId("");
    }
  }

  return (
    <section className="panel org-subpanel">
      <div className="panel-heading org-subpanel-heading">
        <div>
          <h2>Organisation users</h2>
          <p>Client accounts associated with this organisation.</p>
        </div>
        {canManageUsers && !showInviteForm && !editingUser && (
          <button
            type="button"
            className="button button-primary button-small"
            onClick={() => {
              setActionError("");
              setNotice("");
              setInviteInfo(null);
              setShowInviteForm(true);
            }}
          >
            Invite user
          </button>
        )}
      </div>

      {actionError && <div className="alert alert-error org-subpanel-alert" role="alert">{actionError}</div>}
      {notice && <div className="notice org-subpanel-alert" role="status">{notice}</div>}
      {inviteInfo && (
        <InviteDeliveryBanner
          invite={inviteInfo.invite}
          targetLabel={inviteInfo.targetLabel}
          recipientEmail={inviteInfo.recipientEmail}
          onDismiss={() => setInviteInfo(null)}
        />
      )}

      {showInviteForm && (
        <OrgUserInviteForm
          orgId={orgId}
          token={token}
          onCancel={() => setShowInviteForm(false)}
          onInvited={(result) => {
            setShowInviteForm(false);
            setInviteInfo({
              invite: result.invite,
              targetLabel: `Invitation for ${result.user.fullName}`,
              recipientEmail: result.user.email,
            });
            setReloadCount((c) => c + 1);
          }}
        />
      )}

      {editingUser && (
        <OrgUserEditForm
          orgId={orgId}
          token={token}
          user={editingUser}
          onCancel={() => setEditingUser(null)}
          onUpdated={(updated) => {
            setEditingUser(null);
            setNotice(`Updated ${updated.fullName}.`);
            setReloadCount((c) => c + 1);
          }}
        />
      )}

      {state.status === "loading" && (
        <div className="page-loading page-loading-compact">
          <span className="loading-indicator" />
          <span>Loading organisation users…</span>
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
                <th scope="col">Status</th>
                <th scope="col">Last login</th>
                {canManageUsers && <th scope="col"><span className="visually-hidden">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {state.rows.map((user) => (
                <tr key={user.id}>
                  <td className="cell-strong">{user.fullName}</td>
                  <td>{user.email}</td>
                  <td>{label(user.role)}</td>
                  <td>
                    <span className={`status-pill status-${user.status}`}>
                      {label(user.status)}
                    </span>
                  </td>
                  <td>{formatDate(user.lastLoginAt)}</td>
                  {canManageUsers && (
                    <td>
                      <div className="organisation-row-actions">
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => {
                            setShowInviteForm(false);
                            setActionError("");
                            setNotice("");
                            setEditingUser(user);
                          }}
                        >
                          Edit
                        </button>
                        {user.status === "invited" && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={resendingId === user.id}
                            onClick={() => handleResendInvite(user)}
                          >
                            {resendingId === user.id ? "Resending…" : "Resend invite"}
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <span className="empty-mark">—</span>
          <strong>No client users yet</strong>
          <p>Invite a client user to give them access to this organisation.</p>
        </div>
      ))}
    </section>
  );
}

function OrgUserInviteForm({ orgId, token, onCancel, onInvited }) {
  const [form, setForm] = useState(emptyClientInviteForm);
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
    if (!CLIENT_ROLES.includes(form.role)) errors.role = "Choose a valid client role.";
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
      const result = await apiRequest(`/admin/organisations/${encodeURIComponent(orgId)}/users`, {
        token,
        method: "POST",
        body: {
          email: form.email.trim(),
          fullName: form.fullName.trim(),
          role: form.role,
          jobTitle: form.jobTitle.trim() || null,
          phone: form.phone.trim() || null,
        },
      });
      if (!result?.data?.user?.id) {
        throw new Error("The server returned an unexpected response.");
      }
      onInvited(result.data);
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
    <form className="org-inline-form" onSubmit={handleSubmit} noValidate>
      <h3>Invite client user</h3>
      {submitError && <div className="alert alert-error org-subpanel-alert" role="alert">{submitError}</div>}
      <div className="organisation-form-grid">
        <div className="organisation-form-field">
          <label htmlFor="org-user-fullName">Full name <span aria-hidden="true">*</span></label>
          <input
            id="org-user-fullName"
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
          <label htmlFor="org-user-email">Email address <span aria-hidden="true">*</span></label>
          <input
            id="org-user-email"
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
          <label htmlFor="org-user-role">Role <span aria-hidden="true">*</span></label>
          <select
            id="org-user-role"
            className="organisation-control"
            value={form.role}
            onChange={(event) => changeField("role", event.target.value)}
          >
            {CLIENT_ROLES.map((role) => (
              <option key={role} value={role}>{label(role)}</option>
            ))}
          </select>
        </div>

        <div className="organisation-form-field">
          <label htmlFor="org-user-jobTitle">Job title</label>
          <input
            id="org-user-jobTitle"
            className="organisation-control"
            type="text"
            maxLength={150}
            value={form.jobTitle}
            onChange={(event) => changeField("jobTitle", event.target.value)}
          />
        </div>

        <div className="organisation-form-field">
          <label htmlFor="org-user-phone">Phone</label>
          <input
            id="org-user-phone"
            className="organisation-control"
            type="text"
            maxLength={50}
            value={form.phone}
            onChange={(event) => changeField("phone", event.target.value)}
          />
        </div>
      </div>

      <div className="organisation-form-actions">
        <button type="button" className="button button-secondary button-small" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" className="button button-primary button-small" disabled={submitting}>
          {submitting ? "Inviting…" : "Create user invite"}
        </button>
      </div>
    </form>
  );
}

function OrgUserEditForm({ orgId, token, user, onCancel, onUpdated }) {
  const isInvited = user.status === "invited";
  const [form, setForm] = useState({
    fullName: user.fullName || "",
    jobTitle: user.jobTitle || "",
    phone: user.phone || "",
    role: user.role || "client_admin",
    status: user.status || "active",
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
    setFieldErrors(errors);
    setSubmitError("");
    if (Object.keys(errors).length) return;

    const payload = {
      fullName: form.fullName.trim(),
      jobTitle: form.jobTitle.trim() || null,
      phone: form.phone.trim() || null,
      role: form.role,
    };
    if (EDITABLE_STATUSES.includes(form.status) && form.status !== user.status) {
      payload.status = form.status;
    }

    setSubmitting(true);
    try {
      const result = await apiRequest(
        `/admin/organisations/${encodeURIComponent(orgId)}/users/${encodeURIComponent(user.id)}`,
        { token, method: "PATCH", body: payload },
      );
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
    <form className="org-inline-form" onSubmit={handleSubmit} noValidate>
      <h3>Edit {user.fullName}</h3>
      {submitError && <div className="alert alert-error org-subpanel-alert" role="alert">{submitError}</div>}
      <div className="organisation-form-grid">
        <div className="organisation-form-field">
          <label htmlFor="edit-org-user-fullName">Full name <span aria-hidden="true">*</span></label>
          <input
            id="edit-org-user-fullName"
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
          <label htmlFor="edit-org-user-role">Role</label>
          <select
            id="edit-org-user-role"
            className="organisation-control"
            value={form.role}
            onChange={(event) => changeField("role", event.target.value)}
          >
            {CLIENT_ROLES.map((role) => (
              <option key={role} value={role}>{label(role)}</option>
            ))}
          </select>
        </div>

        <div className="organisation-form-field">
          <label htmlFor="edit-org-user-status">Status</label>
          <select
            id="edit-org-user-status"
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
          <label htmlFor="edit-org-user-jobTitle">Job title</label>
          <input
            id="edit-org-user-jobTitle"
            className="organisation-control"
            type="text"
            maxLength={150}
            value={form.jobTitle}
            onChange={(event) => changeField("jobTitle", event.target.value)}
          />
        </div>

        <div className="organisation-form-field">
          <label htmlFor="edit-org-user-phone">Phone</label>
          <input
            id="edit-org-user-phone"
            className="organisation-control"
            type="text"
            maxLength={50}
            value={form.phone}
            onChange={(event) => changeField("phone", event.target.value)}
          />
        </div>
      </div>

      <div className="organisation-form-actions">
        <button type="button" className="button button-secondary button-small" onClick={onCancel} disabled={submitting}>
          Cancel
        </button>
        <button type="submit" className="button button-primary button-small" disabled={submitting}>
          {submitting ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
