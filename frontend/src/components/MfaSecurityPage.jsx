import { useEffect, useState } from "react";
import { apiRequest } from "../api";

function extractSecret(otpauthUri = "") {
  try {
    const parsed = new URL(otpauthUri);
    return parsed.searchParams.get("secret") || "";
  } catch {
    return "";
  }
}

export default function MfaSecurityPage({
  user,
  token,
  onMfaEnabled,
  onMfaDisabled,
}) {
  const [setupData, setSetupData] = useState(null); // { otpauthUri, secret }
  const [confirmCode, setConfirmCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [copiedKey, setCopiedKey] = useState("");

  const [regenPassword, setRegenPassword] = useState("");
  const [regenCode, setRegenCode] = useState("");

  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");

  const [busyAction, setBusyAction] = useState(""); // "" | "setup" | "confirm" | "regen" | "disable"
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => () => {
    setRecoveryCodes([]);
    setSetupData(null);
  }, []);

  async function copyText(key, text) {
    if (!text || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
    } catch {
      setCopiedKey("");
    }
  }

  function downloadRecoveryCodes() {
    if (!recoveryCodes.length) return;
    const content = [
      "Beaumont Consulting & Training - MFA Recovery Codes",
      `Account: ${user.email}`,
      `Generated: ${new Date().toISOString()}`,
      "",
      ...recoveryCodes,
      "",
      "Each code can be used once. Store these codes in a safe place.",
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "beaumont-mfa-recovery-codes.txt";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  async function handleStartSetup() {
    if (busyAction) return;
    setBusyAction("setup");
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/auth/mfa/setup", { token, method: "POST" });
      if (!result?.otpauthUri) {
        throw new Error("The server returned an invalid MFA setup response.");
      }
      setSetupData({
        otpauthUri: result.otpauthUri,
        secret: extractSecret(result.otpauthUri),
      });
      setConfirmCode("");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  async function handleConfirmSetup(event) {
    event.preventDefault();
    if (busyAction) return;
    const code = confirmCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter a valid 6-digit authenticator code.");
      return;
    }
    setBusyAction("confirm");
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/auth/mfa/confirm", {
        token,
        method: "POST",
        body: { code },
      });
      if (!result?.mfaEnabled) {
        throw new Error("The server could not confirm MFA enrollment.");
      }
      setSetupData(null);
      setConfirmCode("");
      setRecoveryCodes(Array.isArray(result.recoveryCodes) ? result.recoveryCodes : []);
      setNotice("Two-factor authentication is now enabled.");
      await onMfaEnabled();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  async function handleRegenerate(event) {
    event.preventDefault();
    if (busyAction) return;
    const code = regenCode.trim();
    if (!regenPassword || code.length < 6) {
      setError("Enter your current password and a 6-digit authenticator code.");
      return;
    }
    setBusyAction("regen");
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/auth/mfa/recovery-codes/regenerate", {
        token,
        method: "POST",
        body: { password: regenPassword, code },
      });
      if (!Array.isArray(result?.recoveryCodes)) {
        throw new Error("The server returned an invalid recovery codes response.");
      }
      setRecoveryCodes(result.recoveryCodes);
      setRegenPassword("");
      setRegenCode("");
      setNotice("New recovery codes generated. Previous unused codes are no longer valid.");
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  async function handleDisable(event) {
    event.preventDefault();
    if (busyAction) return;
    const code = disableCode.trim();
    if (!disablePassword || code.length < 6 || code.length > 32) {
      setError("Enter your current password and a valid authenticator or recovery code.");
      return;
    }
    setBusyAction("disable");
    setError("");
    setNotice("");
    try {
      const result = await apiRequest("/auth/mfa/disable", {
        token,
        method: "POST",
        body: { password: disablePassword, code },
      });
      if (result?.mfaEnabled !== false) {
        throw new Error("The server could not disable MFA.");
      }
      setRecoveryCodes([]);
      onMfaDisabled();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAction("");
    }
  }

  return (
    <>
      <div className="page-heading">
        <span className="eyebrow">ACCOUNT SECURITY</span>
        <h1>Security &amp; MFA</h1>
        <p>Manage two-factor authentication and recovery codes for {user.email}.</p>
      </div>

      {user.mfaEnrollmentRequired && !user.mfaEnabled && (
        <div className="alert alert-error organisation-notice" role="alert">
          Multi-factor authentication is required for your staff account. Complete MFA setup below before accessing other portal pages.
        </div>
      )}

      {error && <div className="alert alert-error organisation-notice" role="alert">{error}</div>}
      {notice && <div className="notice organisation-notice" role="status">{notice}</div>}

      <section className="panel mfa-panel">
        <div className="mfa-status-row">
          <div>
            <h2>Two-factor authentication</h2>
            <p className="muted">Protect your account with an authenticator app (TOTP).</p>
          </div>
          <span className={`status-pill ${user.mfaEnabled ? "status-active" : "status-onboarding"}`}>
            {user.mfaEnabled ? "Enabled" : "Not enabled"}
          </span>
        </div>

        {!user.mfaEnabled && !setupData && (
          <div className="mfa-action-row">
            <button
              type="button"
              className="button button-primary"
              disabled={Boolean(busyAction)}
              onClick={handleStartSetup}
            >
              {busyAction === "setup" ? "Starting setup…" : "Enable MFA"}
            </button>
          </div>
        )}

        {!user.mfaEnabled && setupData && (
          <div className="mfa-setup-box">
            <h3>1. Add account to your authenticator app</h3>
            <p className="muted">Copy the setup key or full otpauth URI into Google Authenticator, Microsoft Authenticator, or 1Password.</p>

            {setupData.secret && (
              <div className="mfa-copy-row">
                <span className="mfa-copy-label">Manual setup key</span>
                <code className="invite-dev-code">{setupData.secret}</code>
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => copyText("secret", setupData.secret)}
                >
                  {copiedKey === "secret" ? "Copied" : "Copy key"}
                </button>
              </div>
            )}

            <div className="mfa-copy-row">
              <span className="mfa-copy-label">Authenticator URI</span>
              <code className="invite-dev-code">{setupData.otpauthUri}</code>
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => copyText("uri", setupData.otpauthUri)}
              >
                {copiedKey === "uri" ? "Copied" : "Copy URI"}
              </button>
            </div>

            <form className="mfa-inline-form" onSubmit={handleConfirmSetup} noValidate>
              <h3>2. Confirm with a 6-digit code</h3>
              <div className="organisation-form-grid">
                <div className="organisation-form-field">
                  <label htmlFor="mfa-confirm-code">Authenticator code</label>
                  <input
                    id="mfa-confirm-code"
                    className="organisation-control"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    value={confirmCode}
                    onChange={(event) => {
                      setConfirmCode(event.target.value);
                      setError("");
                    }}
                    required
                  />
                </div>
              </div>
              <div className="organisation-form-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  disabled={Boolean(busyAction)}
                  onClick={() => {
                    setSetupData(null);
                    setConfirmCode("");
                    setError("");
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === "confirm" ? "Confirming…" : "Confirm & enable MFA"}
                </button>
              </div>
            </form>
          </div>
        )}
      </section>

      {recoveryCodes.length > 0 && (
        <section className="panel mfa-panel">
          <div className="mfa-status-row">
            <div>
              <h2>Recovery codes</h2>
              <p className="muted">
                Save these codes now. They are shown only once and will be cleared when you leave this page.
              </p>
            </div>
            <div className="organisation-row-actions">
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => copyText("codes", recoveryCodes.join("\n"))}
              >
                {copiedKey === "codes" ? "Copied" : "Copy codes"}
              </button>
              <button
                type="button"
                className="button button-primary button-small"
                onClick={downloadRecoveryCodes}
              >
                Download .txt
              </button>
            </div>
          </div>
          <div className="mfa-recovery-grid">
            {recoveryCodes.map((code) => (
              <code className="mfa-recovery-code" key={code}>{code}</code>
            ))}
          </div>
        </section>
      )}

      {user.mfaEnabled && (
        <div className="mfa-manage-grid">
          <section className="panel mfa-panel">
            <h2>Regenerate recovery codes</h2>
            <p className="muted">Replace all existing unused recovery codes. Requires your password and a 6-digit TOTP code.</p>
            <form className="mfa-inline-form" onSubmit={handleRegenerate} noValidate>
              <div className="organisation-form-field">
                <label htmlFor="regen-password">Current password</label>
                <input
                  id="regen-password"
                  className="organisation-control"
                  type="password"
                  autoComplete="current-password"
                  value={regenPassword}
                  onChange={(event) => {
                    setRegenPassword(event.target.value);
                    setError("");
                  }}
                  required
                />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="regen-code">Authenticator code</label>
                <input
                  id="regen-code"
                  className="organisation-control"
                  type="text"
                  maxLength={32}
                  placeholder="123456"
                  value={regenCode}
                  onChange={(event) => {
                    setRegenCode(event.target.value);
                    setError("");
                  }}
                  required
                />
              </div>
              <div className="mfa-action-row">
                <button type="submit" className="button button-secondary" disabled={Boolean(busyAction)}>
                  {busyAction === "regen" ? "Regenerating…" : "Regenerate recovery codes"}
                </button>
              </div>
            </form>
          </section>

          <section className="panel mfa-panel">
            <h2>Disable MFA</h2>
            <p className="muted">Turning off MFA will immediately sign out your active session.</p>
            <form className="mfa-inline-form" onSubmit={handleDisable} noValidate>
              <div className="organisation-form-field">
                <label htmlFor="disable-password">Current password</label>
                <input
                  id="disable-password"
                  className="organisation-control"
                  type="password"
                  autoComplete="current-password"
                  value={disablePassword}
                  onChange={(event) => {
                    setDisablePassword(event.target.value);
                    setError("");
                  }}
                  required
                />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="disable-code">Authenticator or recovery code</label>
                <input
                  id="disable-code"
                  className="organisation-control"
                  type="text"
                  maxLength={32}
                  placeholder="123456 or recovery code"
                  value={disableCode}
                  onChange={(event) => {
                    setDisableCode(event.target.value);
                    setError("");
                  }}
                  required
                />
              </div>
              <div className="mfa-action-row">
                <button type="submit" className="button button-danger" disabled={Boolean(busyAction)}>
                  {busyAction === "disable" ? "Disabling…" : "Disable MFA"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
