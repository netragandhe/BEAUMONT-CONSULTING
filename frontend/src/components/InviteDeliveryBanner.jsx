import { useState } from "react";
import { buildAcceptInviteUrl } from "../api";
import { CloseIcon } from "./Icons";

function deliverySummary(invite, targetLabel, recipientEmail) {
  const target = recipientEmail ? ` to ${recipientEmail}` : "";
  if (invite.delivery === "smtp") {
    return `${targetLabel} created and invitation email sent via SMTP${target}.`;
  }
  if (invite.delivery === "sent") {
    return `${targetLabel} created and invitation email sent${target}.`;
  }
  if (invite.delivery === "console" || invite.delivery === "email_console") {
    return `${targetLabel} created (development mode: logged to server console, no email was sent${target}).`;
  }
  if (invite.delivery === "failed") {
    return `${targetLabel} created, but the invitation email could not be sent${target}.`;
  }
  if (invite.delivery === "not_sent_email_service_pending") {
    return `${targetLabel} created, but email delivery is pending (no email was sent).`;
  }
  return `${targetLabel} created.`;
}

export default function InviteDeliveryBanner({
  invite,
  targetLabel = "Invitation",
  recipientEmail = "",
  onDismiss,
}) {
  const [copied, setCopied] = useState(false);

  if (!invite) return null;
  const inviteUrl = buildAcceptInviteUrl(invite.devInviteToken);
  const isFailed = invite.delivery === "failed";
  const boxClass = isFailed ? "alert alert-error invite-delivery-notice" : "notice invite-delivery-notice";

  async function copyLink() {
    if (!inviteUrl || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={boxClass} role={isFailed ? "alert" : "status"}>
      <div className="invite-delivery-copy">
        <strong>{deliverySummary(invite, targetLabel, recipientEmail)}</strong>
        {invite.expiresAt && (
          <span className="invite-delivery-meta">Expires: {new Date(invite.expiresAt).toLocaleString("en-GB")}</span>
        )}
        {inviteUrl && (
          <div className="invite-dev-link-row">
            <span className="invite-delivery-meta">Development invite link:</span>
            <code className="invite-dev-code">{inviteUrl}</code>
            <button type="button" className="button button-secondary button-small" onClick={copyLink}>
              {copied ? "Copied" : "Copy link"}
            </button>
          </div>
        )}
      </div>
      {onDismiss && (
        <button type="button" aria-label="Dismiss message" onClick={onDismiss}><CloseIcon size={15} /></button>
      )}
    </div>
  );
}
