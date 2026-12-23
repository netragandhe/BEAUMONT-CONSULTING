import { useState } from "react";
import { apiRequest } from "../api";
import { ArrowRightIcon, EyeIcon, EyeOffIcon } from "./Icons";
import { BrandLogo } from "./branding/BrandLogo";

export default function ResetPasswordPage({ token, onGoToLogin, onGoToForgotPassword }) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resetDone, setResetDone] = useState(false);

  const trimmedToken = (token || "").trim();
  const tokenMissingOrMalformed = !trimmedToken || trimmedToken.length < 20 || trimmedToken.length > 200;

  function validate() {
    const errors = {};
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
    if (tokenMissingOrMalformed) {
      setError("This password reset link is invalid or has expired.");
      return;
    }

    const errors = validate();
    setFieldErrors(errors);
    setError("");
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    try {
      const result = await apiRequest("/auth/reset-password", {
        method: "POST",
        body: { token: trimmedToken, password },
      });
      if (!result?.reset) {
        throw new Error("The server returned an unexpected response.");
      }
      setResetDone(true);
    } catch (requestError) {
      const serverErrors = {};
      for (const detail of Array.isArray(requestError.details) ? requestError.details : []) {
        const fieldName = detail.field?.replace(/^body\./, "");
        if (fieldName === "password") {
          serverErrors.password = detail.message;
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
          <span className="eyebrow eyebrow-light">ACCOUNT RECOVERY</span>
          <h1>Choose a new<br />password.</h1>
          <p>Create a strong password to regain access to your Beaumont portal.</p>
        </div>
        <div className="story-footer">Practical expertise. Lasting impact.</div>
      </section>

      <section className="login-panel">
        <div className="login-form-wrap">
          <BrandLogo tone="dark" className="mobile-brand" />
          <span className="eyebrow">PASSWORD RESET</span>
          <h2>{resetDone ? "Password updated" : "Reset your password"}</h2>
          <p className="muted">
            {resetDone
              ? "Your password has been reset successfully."
              : "Choose a strong password (at least 12 characters with letters and numbers)."}
          </p>

          {error && <div className="alert alert-error" role="alert">{error}</div>}

          {resetDone ? (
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
          ) : tokenMissingOrMalformed ? (
            <div className="invite-success-box">
              <div className="alert alert-error" role="alert">
                This password reset link is invalid or missing a reset token.
              </div>
              <button
                type="button"
                className="button button-primary login-button"
                onClick={onGoToForgotPassword}
              >
                Request a new reset link
                <ArrowRightIcon size={17} />
              </button>
              <button
                type="button"
                className="button button-secondary invite-back-button"
                onClick={onGoToLogin}
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <form className="login-form" onSubmit={handleSubmit} noValidate>
              <label htmlFor="reset-password">New password</label>
              <div className="password-field">
                <input
                  id="reset-password"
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

              <label htmlFor="reset-confirm-password">Confirm password</label>
              <div className="password-field">
                <input
                  id="reset-confirm-password"
                  type={showConfirm ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Re-enter your new password"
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
                disabled={submitting}
              >
                {submitting ? "Resetting password…" : "Reset password"}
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
