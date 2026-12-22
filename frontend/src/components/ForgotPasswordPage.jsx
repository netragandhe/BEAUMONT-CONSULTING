import { useState } from "react";
import { apiRequest } from "../api";
import { ArrowRightIcon } from "./Icons";

export default function ForgotPasswordPage({ onGoToLogin }) {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function validate() {
    const trimmed = email.trim();
    if (!trimmed) return "Email address is required.";
    if (trimmed.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return "Enter a valid email address.";
    }
    return "";
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const emailErr = validate();
    setFieldError(emailErr);
    setError("");
    if (emailErr) return;

    setSubmitting(true);
    try {
      const result = await apiRequest("/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
      });
      setSuccessMessage(
        result?.message || "If an account exists for that email, a password reset link has been sent.",
      );
    } catch (requestError) {
      const details = Array.isArray(requestError.details) ? requestError.details : [];
      const emailDetail = details.find((d) => d.field === "body.email");
      if (emailDetail) setFieldError(emailDetail.message);
      setError(requestError.message);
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
          <span className="eyebrow eyebrow-light">ACCOUNT RECOVERY</span>
          <h1>Reset your<br />password.</h1>
          <p>Enter your account email and we will send you a link to choose a new password.</p>
        </div>
        <div className="story-footer">Practical expertise. Lasting impact.</div>
      </section>

      <section className="login-panel">
        <div className="login-form-wrap">
          <div className="mobile-brand brand-lockup">
            <span className="brand-mark">B</span>
            <span>Beaumont<span className="brand-subtitle">CONSULTING &amp; TRAINING</span></span>
          </div>
          <span className="eyebrow">PASSWORD RESET</span>
          <h2>Forgot your password?</h2>
          <p className="muted">Enter your email address to receive a password reset link.</p>

          {error && <div className="alert alert-error" role="alert">{error}</div>}

          {successMessage ? (
            <div className="invite-success-box">
              <div className="notice" role="status">
                <span>{successMessage}</span>
              </div>
              <button
                type="button"
                className="button button-primary login-button"
                onClick={onGoToLogin}
              >
                Back to sign in
                <ArrowRightIcon size={17} />
              </button>
            </div>
          ) : (
            <form className="login-form" onSubmit={handleSubmit} noValidate>
              <label htmlFor="forgot-email">Email address</label>
              <input
                id="forgot-email"
                type="email"
                autoComplete="email"
                placeholder="you@organisation.com"
                maxLength={254}
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setFieldError("");
                  setError("");
                }}
                aria-invalid={Boolean(fieldError)}
                required
              />
              {fieldError && <span className="organisation-field-error invite-field-error">{fieldError}</span>}

              <button
                type="submit"
                className="button button-primary login-button"
                disabled={submitting}
              >
                {submitting ? "Sending reset link…" : "Send reset link"}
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
