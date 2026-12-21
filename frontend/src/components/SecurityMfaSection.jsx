import { useState } from "react";
import { apiRequest } from "../api";
import { NoticeBanner, PageHeading, PanelHeading, StatusPill } from "./SharedUI";

export function MfaChallengeForm({ mfaToken, onVerifySuccess, onCancel }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const result = await apiRequest("/auth/mfa/verify", {
        method: "POST",
        body: { mfaToken, code: code.trim() },
        skipUnauthorizedHook: true,
      });
      if (!result?.token || !result?.user) {
        throw new Error("Invalid MFA verification response.");
      }
      onVerifySuccess(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-form-wrap">
      <span className="eyebrow">TWO-FACTOR AUTHENTICATION</span>
      <h2>Verify your identity</h2>
      <p className="muted">Enter the 6-digit code from your authenticator app or a recovery code.</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      <form className="login-form" onSubmit={submit}>
        <label htmlFor="mfa-code">Authentication or recovery code</label>
        <input
          id="mfa-code"
          type="text"
          autoComplete="one-time-code"
          placeholder="123456"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          required
          minLength={6}
          maxLength={32}
        />
        <button className="button button-primary login-button" disabled={submitting}>
          {submitting ? "Verifying…" : "Verify and sign in"}
        </button>
        <button type="button" className="button button-secondary login-back-btn" onClick={onCancel} disabled={submitting}>
          Back to sign in
        </button>
      </form>
    </div>
  );
}

export function ForgotPasswordPage({ onGoToLogin }) {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [sentMessage, setSentMessage] = useState("");

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setSentMessage("");
    try {
      const result = await apiRequest("/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
      });
      setSentMessage(result?.message || "If an account exists for that email, a password reset link has been sent.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story">
        <div className="brand-lockup brand-lockup-light">
          <span className="brand-mark">B</span>
          <span>Beaumont<span className="brand-subtitle">CONSULTING &amp; TRAINING</span></span>
        </div>
        <div className="story-copy">
          <span className="eyebrow eyebrow-light">Account recovery</span>
          <h1>Reset access securely.</h1>
          <p>We’ll send a single-use reset link to your registered email address.</p>
        </div>
        <div className="story-footer">Security first. Zero shared passwords.</div>
      </section>
      <section className="login-panel">
        <div className="login-form-wrap">
          <span className="eyebrow">PASSWORD RESET</span>
          <h2>Forgot your password?</h2>
          <p className="muted">Enter your account email and we will check for an eligible account.</p>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {sentMessage && <div className="notice" role="status"><span>{sentMessage}</span></div>}
          <form className="login-form" onSubmit={submit}>
            <label htmlFor="reset-email">Email address</label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@organisation.com"
              required
            />
            <button className="button button-primary login-button" disabled={submitting}>
              {submitting ? "Sending…" : "Send reset instructions"}
            </button>
            <button type="button" className="button button-secondary login-back-btn" onClick={onGoToLogin}>
              Back to sign in
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}

export function ResetPasswordPage({ initialToken = "", onGoToLogin }) {
  const [token, setToken] = useState(initialToken);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await apiRequest("/auth/reset-password", {
        method: "POST",
        body: { token: token.trim(), password },
      });
      setPassword("");
      setConfirmPassword("");
      setDone(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story">
        <div className="brand-lockup brand-lockup-light">
          <span className="brand-mark">B</span>
          <span>Beaumont<span className="brand-subtitle">CONSULTING &amp; TRAINING</span></span>
        </div>
        <div className="story-copy">
          <span className="eyebrow eyebrow-light">Set new password</span>
          <h1>Strong protection.</h1>
          <p>Use at least 12 characters containing both letters and numbers.</p>
        </div>
      </section>
      <section className="login-panel">
        <div className="login-form-wrap">
          <span className="eyebrow">CHOOSE A PASSWORD</span>
          <h2>Reset your password</h2>
          {error && <div className="alert alert-error" role="alert">{error}</div>}
          {done ? (
            <>
              <div className="notice" role="status"><span>Your password has been updated. All previous sessions have been revoked.</span></div>
              <button type="button" className="button button-primary login-button" style={{ marginTop: 20 }} onClick={onGoToLogin}>
                Sign in with new password
              </button>
            </>
          ) : (
            <form className="login-form" onSubmit={submit}>
              {!initialToken && (
                <>
                  <label htmlFor="reset-token">Reset token</label>
                  <input id="reset-token" value={token} onChange={(e) => setToken(e.target.value)} required />
                </>
              )}
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <label htmlFor="confirm-password">Confirm new password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              <button className="button button-primary login-button" disabled={submitting}>
                {submitting ? "Updating…" : "Update password"}
              </button>
              <button type="button" className="button button-secondary login-back-btn" onClick={onGoToLogin}>
                Back to sign in
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}

export function SecuritySettingsPage({ user, token, onUserUpdated }) {
  const [setupData, setSetupData] = useState(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [reauthPassword, setReauthPassword] = useState("");
  const [reauthCode, setReauthCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function startSetup() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await apiRequest("/auth/mfa/setup", { token, method: "POST" });
      setSetupData(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmSetup(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest("/auth/mfa/confirm", {
        token,
        method: "POST",
        body: { code: confirmCode.trim() },
      });
      setRecoveryCodes(result?.recoveryCodes || []);
      setSetupData(null);
      setConfirmCode("");
      setNotice("Two-factor authentication is now enabled. Save your recovery codes securely.");
      await onUserUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable(event) {
    event.preventDefault();
    if (!window.confirm("Disable two-factor authentication for your account?")) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest("/auth/mfa/disable", {
        token,
        method: "POST",
        body: { password: reauthPassword, code: reauthCode.trim() },
      });
      setReauthPassword("");
      setReauthCode("");
      setRecoveryCodes([]);
      setNotice("Two-factor authentication disabled. Please sign in again if prompted.");
      await onUserUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerate(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await apiRequest("/auth/mfa/recovery-codes/regenerate", {
        token,
        method: "POST",
        body: { password: reauthPassword, code: reauthCode.trim() },
      });
      setRecoveryCodes(result?.recoveryCodes || []);
      setReauthPassword("");
      setReauthCode("");
      setNotice("New recovery codes generated. Previous recovery codes are no longer valid.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="ACCOUNT SECURITY"
        title="Security & MFA"
        subtitle="Protect your account with time-based two-factor authentication."
      />
      {user.mfaEnrollmentRequired && (
        <div className="alert alert-error module-notice" role="alert">
          MFA enrollment is required for staff accounts before accessing administrative endpoints.
        </div>
      )}
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <PanelHeading
          title="Two-factor authentication (TOTP)"
          subtitle="Compatible with Google Authenticator, Microsoft Authenticator, 1Password, and Authy."
          actions={<StatusPill status={user.mfaEnabled ? "active" : "on_hold"}>{user.mfaEnabled ? "Enabled" : "Not enabled"}</StatusPill>}
        />

        {!user.mfaEnabled && !setupData && (
          <button type="button" className="button button-primary" onClick={startSetup} disabled={busy}>
            {busy ? "Preparing…" : "Set up MFA"}
          </button>
        )}

        {setupData && (
          <div className="stack-md">
            <p className="muted">Add this secret key to your authenticator app, then enter the 6-digit verification code.</p>
            <div className="code-box">
              <strong>Secret key:</strong> <code>{setupData.secret || setupData.manualEntryKey}</code>
            </div>
            <form className="inline-form" onSubmit={confirmSetup}>
              <label className="visually-hidden" htmlFor="mfa-confirm-code">6-digit code</label>
              <input
                id="mfa-confirm-code"
                className="organisation-control"
                placeholder="6-digit code"
                pattern="\d{6}"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                required
              />
              <button type="submit" className="button button-primary" disabled={busy}>Confirm &amp; enable</button>
              <button type="button" className="button button-secondary" onClick={() => setSetupData(null)}>Cancel</button>
            </form>
          </div>
        )}

        {recoveryCodes.length > 0 && (
          <div className="panel inset-panel">
            <strong>Recovery codes (shown once — save them offline):</strong>
            <div className="recovery-grid">
              {recoveryCodes.map((rc) => <code key={rc}>{rc}</code>)}
            </div>
          </div>
        )}

        {user.mfaEnabled && (
          <form className="stack-md" onSubmit={handleRegenerate}>
            <p className="muted">Confirm your password and a current 6-digit code to regenerate recovery codes or disable MFA.</p>
            <div className="form-grid-2">
              <div className="organisation-form-field">
                <label htmlFor="mfa-reauth-pw">Current password</label>
                <input
                  id="mfa-reauth-pw"
                  type="password"
                  className="organisation-control"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  required
                />
              </div>
              <div className="organisation-form-field">
                <label htmlFor="mfa-reauth-code">Authenticator or recovery code</label>
                <input
                  id="mfa-reauth-code"
                  type="text"
                  className="organisation-control"
                  value={reauthCode}
                  onChange={(e) => setReauthCode(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="button-row">
              <button type="submit" className="button button-secondary" disabled={busy}>Regenerate recovery codes</button>
              <button type="button" className="button button-danger" disabled={busy} onClick={handleDisable}>Disable MFA</button>
            </div>
          </form>
        )}
      </section>
    </>
  );
}
