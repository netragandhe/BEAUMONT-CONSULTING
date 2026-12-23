import { useState } from "react";
import { apiRequest } from "../api";
import { ArrowRightIcon, EyeIcon, EyeOffIcon } from "./Icons";
import { BrandLogo } from "./branding/BrandLogo";

export default function AcceptInvitePage({ initialToken, onGoToLogin }) {
  const [token, setToken] = useState(() => (initialToken || "").trim());
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const hasToken = token.trim().length > 0;

  function validate() {
    const errors = {};
    const trimmedToken = token.trim();
    if (!trimmedToken) {
      errors.token = "An invitation token is required.";
    } else if (trimmedToken.length < 20 || trimmedToken.length > 200) {
      errors.token = "This invitation token format is invalid.";
    }

    if (password.length < 12) {
      errors.password = "Password must be at least 12 characters.";
    } else if (password.length > 128) {
      errors.password = "Password must be 128 characters or fewer.";
    } else if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      errors.password = "Password must contain both letters and numbers.";
    }

    if (confirmPassword !== password) {
      errors.confirmPassword = "Passwords do not match.";
    }
    return errors;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validate();
    setFieldErrors(errors);
    setError("");
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      const result = await apiRequest("/auth/accept-invite", {
        method: "POST",
        body: { token: token.trim(), password },
      });
      if (!result?.accepted) {
        throw new Error("The server returned an unexpected response.");
      }
      setAccepted(true);
    } catch (requestError) {
      const serverErrors = {};
      for (const detail of Array.isArray(requestError.details) ? requestError.details : []) {
        const fieldName = detail.field?.replace(/^body\./, "");
        if (fieldName === "token" || fieldName === "password") {
          serverErrors[fieldName] = detail.message;
        }
      }
      setFieldErrors((current) => ({ ...current, ...serverErrors }));
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-story">
        <BrandLogo tone="light" />
        <div className="story-copy">
          <span className="eyebrow eyebrow-light">ACCOUNT ACTIVATION</span>
          <h1>Welcome to<br />Beaumont.</h1>
          <p>Set your password to activate your account and access your workspace.</p>
        </div>
        <div className="story-footer">Practical expertise. Lasting impact.</div>
      </section>

      <section className="login-panel">
        <div className="login-form-wrap">
          <BrandLogo tone="dark" className="mobile-brand" />
          <span className="eyebrow">INVITATION</span>
          <h2>{accepted ? "Account activated" : "Set your password"}</h2>
          <p className="muted">
            {accepted
              ? "Your password has been saved and your account is now active."
              : "Choose a strong password (at least 12 characters with letters and numbers)."}
          </p>

          {error && <div className="alert alert-error" role="alert">{error}</div>}

          {accepted ? (
            <div className="invite-success-box">
              <div className="notice" role="status">
                <span>You can now sign in with your email address and new password.</span>
              </div>
              <button
                type="button"
                className="button button-primary login-button"
                onClick={onGoToLogin}
              >
                Continue to sign in
                <ArrowRightIcon size={17} />
              </button>
            </div>
          ) : (
            <form className="login-form" onSubmit={handleSubmit} noValidate>
              {!initialToken && (
                <>
                  <label htmlFor="invite-token">Invitation token</label>
                  <input
                    id="invite-token"
                    type="text"
                    placeholder="Paste your invitation token"
                    value={token}
                    onChange={(event) => {
                      setToken(event.target.value);
                      setFieldErrors((c) => ({ ...c, token: "" }));
                      setError("");
                    }}
                    aria-invalid={Boolean(fieldErrors.token)}
                    required
                  />
                  {fieldErrors.token && <span className="organisation-field-error invite-field-error">{fieldErrors.token}</span>}
                </>
              )}

              {initialToken && fieldErrors.token && (
                <div className="alert alert-error" role="alert">{fieldErrors.token}</div>
              )}

              <label htmlFor="invite-password">New password</label>
              <div className="password-field">
                <input
                  id="invite-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="At least 12 characters, letters and numbers"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setFieldErrors((c) => ({ ...c, password: "" }));
                    setError("");
                  }}
                  aria-invalid={Boolean(fieldErrors.password)}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
              {fieldErrors.password && <span className="organisation-field-error invite-field-error">{fieldErrors.password}</span>}

              <label htmlFor="invite-confirm-password">Confirm password</label>
              <div className="password-field">
                <input
                  id="invite-confirm-password"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    setFieldErrors((c) => ({ ...c, confirmPassword: "" }));
                    setError("");
                  }}
                  aria-invalid={Boolean(fieldErrors.confirmPassword)}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowConfirm((prev) => !prev)}
                  aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"}
                  aria-pressed={showConfirm}
                >
                  {showConfirm ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
              {fieldErrors.confirmPassword && (
                <span className="organisation-field-error invite-field-error">{fieldErrors.confirmPassword}</span>
              )}

              <button
                type="submit"
                className="button button-primary login-button"
                disabled={submitting || (!hasToken && Boolean(initialToken))}
              >
                {submitting ? "Activating account…" : "Activate account"}
                {!submitting && <ArrowRightIcon size={17} />}
              </button>

              <button
                type="button"
                className="button button-secondary invite-back-button"
                onClick={onGoToLogin}
              >
                Back to sign in
              </button>
            </form>
          )}
        </div>
        <footer className="login-copyright">© {new Date().getFullYear()} Beaumont. All rights reserved.</footer>
      </section>
    </main>
  );
}
