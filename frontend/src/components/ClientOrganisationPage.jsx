import { useEffect, useState } from "react";
import { apiRequest, formatDate, label } from "../api";
import { formatDateTime } from "../constants";
import { OrganisationLogoAvatar } from "./OrganisationLogoCard";
import InviteDeliveryBanner from "./InviteDeliveryBanner";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  PanelHeading,
  StatusPill,
} from "./SharedUI";

const CLIENT_ROLES = [
  "client_admin",
  "client_director",
  "client_manager",
  "client_training_coordinator",
];

function formatAddress(org) {
  return [org.addressLine1, org.addressLine2, org.town, org.postcode]
    .filter(Boolean)
    .join(", ");
}

export default function ClientOrganisationPage({ token, permissions }) {
  const canReadUsers = permissions?.has("client.users.read");
  const canManageUsers = permissions?.has("client.users.manage");

  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [retryCount, setRetryCount] = useState(0);

  const [usersState, setUsersState] = useState({ status: "loading", rows: [], error: "" });
  const [usersReload, setUsersReload] = useState(0);

  const [showInvite, setShowInvite] = useState(false);
  const [inviteForm, setInviteForm] = useState({ fullName: "", email: "", role: "client_manager" });
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [notice, setNotice] = useState("");
  const [userError, setUserError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest("/client/organisation", { token, signal: controller.signal })
      .then((result) => setState({ status: "ready", data: result.data, error: "" }))
      .catch((error) => {
        if (!controller.signal.aborted) setState({ status: "error", data: null, error: error.message });
      });
    return () => controller.abort();
  }, [retryCount, token]);

  useEffect(() => {
    if (!canReadUsers) return undefined;
    const controller = new AbortController();
    setUsersState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest("/client/users", { token, signal: controller.signal })
      .then((result) => setUsersState({ status: "ready", rows: Array.isArray(result?.data) ? result.data : [], error: "" }))
      .catch((error) => {
        if (!controller.signal.aborted) setUsersState({ status: "error", rows: [], error: error.message });
      });
    return () => controller.abort();
  }, [canReadUsers, token, usersReload]);

  async function handleInvite(event) {
    event.preventDefault();
    if (inviting) return;
    setInviting(true);
    setUserError("");
    setNotice("");
    setInviteResult(null);
    try {
      const res = await apiRequest("/client/users", {
        token,
        method: "POST",
        body: {
          fullName: inviteForm.fullName.trim(),
          email: inviteForm.email.trim(),
          role: inviteForm.role,
        },
      });
      setInviteResult({
        invite: res.data?.invite || res.data,
        email: inviteForm.email.trim(),
      });
      setInviteForm({ fullName: "", email: "", role: "client_manager" });
      setShowInvite(false);
      setUsersReload((r) => r + 1);
    } catch (err) {
      setUserError(err.message);
    } finally {
      setInviting(false);
    }
  }

  async function handleResendInvite(member) {
    setUserError("");
    setNotice("");
    try {
      const res = await apiRequest(`/client/users/${encodeURIComponent(member.id)}/resend-invite`, {
        token,
        method: "POST",
      });
      setInviteResult({
        invite: res.data?.invite || res.data,
        email: member.email,
      });
      setNotice(`Invitation resent to ${member.email}.`);
    } catch (err) {
      setUserError(err.message);
    }
  }

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") {
    return <ErrorPanel message={state.error} onRetry={() => setRetryCount((count) => count + 1)} />;
  }

  const org = state.data;
  const address = formatAddress(org);

  return (
    <>
      <PageHeading
        eyebrow="YOUR ACCOUNT"
        title="My organisation"
        subtitle="Your organisation details, contract overview, and authorized team members."
      />

      <section className="panel organisation-card">
        <OrganisationLogoAvatar
          token={token}
          logoPath="/client/organisation/logo"
          logoDocumentId={org.logoDocumentId}
          name={org.name}
        />
        <div className="organisation-details">
          <div className="organisation-title">
            <h2>{org.name}</h2>
            <StatusPill status={org.status} />
          </div>
          <p>
            {org.accountReference ? `Reference: ${org.accountReference} · ` : ""}
            Managed by your Beaumont Consulting &amp; Training contact.
          </p>
        </div>
      </section>

      <section className="panel org-subpanel">
        <PanelHeading
          title="Organisation details"
          subtitle="Read-only profile details maintained by Beaumont."
        />
        <dl className="organisation-detail-grid">
          <div className="organisation-detail-field">
            <dt>Registered name</dt>
            <dd>{org.registeredName || org.name || "—"}</dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Account reference</dt>
            <dd>{org.accountReference || "—"}</dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Primary contact</dt>
            <dd>{org.contactName || "—"}</dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Contact email</dt>
            <dd>{org.contactEmail || "—"}</dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Contact phone</dt>
            <dd>{org.contactPhone || "—"}</dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Address</dt>
            <dd>{address || "—"}</dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Contract period</dt>
            <dd>
              {org.startDate || org.endDate
                ? `${formatDate(org.startDate)} – ${formatDate(org.endDate)}`
                : "—"}
            </dd>
          </div>
          <div className="organisation-detail-field">
            <dt>Services purchased</dt>
            <dd>{org.servicesPurchased || "—"}</dd>
          </div>
        </dl>
      </section>

      {canReadUsers && (
        <section className="panel org-subpanel">
          <PanelHeading
            title="Authorized users"
            subtitle="People in your organisation with access to this portal."
            actions={canManageUsers && (
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() => setShowInvite((v) => !v)}
              >
                {showInvite ? "Cancel" : "Invite user"}
              </button>
            )}
          />

          <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
          {userError && <div className="alert alert-error org-subpanel-alert" role="alert">{userError}</div>}
          {inviteResult?.invite && (
            <InviteDeliveryBanner
              invite={inviteResult.invite}
              recipientEmail={inviteResult.email}
              targetLabel="User invitation"
              onDismiss={() => setInviteResult(null)}
            />
          )}

          {showInvite && canManageUsers && (
            <form className="org-inline-form" onSubmit={handleInvite}>
              <h3>Invite a team member</h3>
              <div className="form-grid-3">
                <div className="organisation-form-field">
                  <label htmlFor="client-invite-name">Full name</label>
                  <input
                    id="client-invite-name"
                    className="organisation-control"
                    maxLength={150}
                    required
                    value={inviteForm.fullName}
                    onChange={(e) => setInviteForm((f) => ({ ...f, fullName: e.target.value }))}
                  />
                </div>
                <div className="organisation-form-field">
                  <label htmlFor="client-invite-email">Email address</label>
                  <input
                    id="client-invite-email"
                    type="email"
                    className="organisation-control"
                    maxLength={254}
                    required
                    value={inviteForm.email}
                    onChange={(e) => setInviteForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
                <div className="organisation-form-field">
                  <label htmlFor="client-invite-role">Role</label>
                  <select
                    id="client-invite-role"
                    className="organisation-control"
                    value={inviteForm.role}
                    onChange={(e) => setInviteForm((f) => ({ ...f, role: e.target.value }))}
                  >
                    {CLIENT_ROLES.map((role) => (
                      <option key={role} value={role}>{label(role)}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="organisation-form-actions">
                <button type="submit" className="button button-primary button-small" disabled={inviting}>
                  {inviting ? "Sending invite…" : "Send invitation"}
                </button>
              </div>
            </form>
          )}

          {usersState.status === "loading" && <PageLoading compact message="Loading organisation users…" />}
          {usersState.status === "error" && (
            <ErrorPanel message={usersState.error} onRetry={() => setUsersReload((r) => r + 1)} />
          )}
          {usersState.status === "ready" && (
            usersState.rows.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Last sign-in</th>
                      {canManageUsers && <th className="table-actions-head">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {usersState.rows.map((member) => (
                      <tr key={member.id}>
                        <td>
                          <div className="cell-strong">{member.fullName}</div>
                          <div className="cell-sub">{member.email}</div>
                        </td>
                        <td>{label(member.role || member.clientRole || "client")}</td>
                        <td><StatusPill status={member.status} /></td>
                        <td>{member.lastLoginAt ? formatDateTime(member.lastLoginAt) : "—"}</td>
                        {canManageUsers && (
                          <td className="table-actions-head">
                            {member.status === "invited" ? (
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                onClick={() => handleResendInvite(member)}
                              >
                                Resend invite
                              </button>
                            ) : "—"}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No users found" detail="Invited organisation users will appear here." />
            )
          )}
        </section>
      )}
    </>
  );
}
