import { useEffect, useState } from "react";
import { apiRequest, formatDate } from "../api";
import { certStatusLabel, certStatusTone } from "../trainingRecordsUtils";
import { BrandLogo } from "./branding/BrandLogo";
import { ErrorPanel, PageLoading, StatusPill } from "./SharedUI";

export default function VerifyCertificatePage({ code, onGoToLogin }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!code) {
      setState({ status: "error", data: null, error: "No verification code was provided." });
      return undefined;
    }
    const controller = new AbortController();
    setState({ status: "loading", data: null, error: "" });
    apiRequest(`/verify/certificates/${encodeURIComponent(code)}`, {
      signal: controller.signal,
      skipUnauthorizedHook: true,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", data: res?.data || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [attempt, code]);

  const cert = state.data;

  return (
    <main className="login-page">
      <section className="login-story">
        <BrandLogo tone="light" />
        <div className="story-copy">
          <span className="eyebrow eyebrow-light">CERTIFICATE VERIFICATION</span>
          <h1>Verify authenticity.<br />Instantly.</h1>
          <p>Check the live validity status of a Beaumont Consulting &amp; Training certificate.</p>
        </div>
        <div className="story-footer">Official verification powered by Beaumont records.</div>
      </section>

      <section className="login-panel">
        <div className="login-form-wrap">
          <BrandLogo tone="dark" className="mobile-brand" />
          <span className="eyebrow">PUBLIC VERIFICATION</span>
          <h2>Certificate status</h2>

          {state.status === "loading" && <PageLoading compact message="Checking certificate record…" />}
          {state.status === "error" && (
            <ErrorPanel message={state.error} onRetry={() => setAttempt((a) => a + 1)} />
          )}

          {state.status === "ready" && cert && (
            <div className="stack-sm" style={{ marginTop: 16 }}>
              <div className="lms-result-summary">
                <StatusPill status={certStatusTone(cert.status)}>
                  {certStatusLabel(cert.status)}
                </StatusPill>
                <strong>{cert.valid ? "Valid certificate" : "Not currently valid"}</strong>
              </div>

              <dl className="organisation-detail-grid" style={{ marginTop: 8 }}>
                <div className="organisation-detail-field">
                  <dt>Certificate number</dt>
                  <dd><code>{cert.certificateNumber || "—"}</code></dd>
                </div>
                <div className="organisation-detail-field">
                  <dt>Holder</dt>
                  <dd>{cert.holderName || "—"}</dd>
                </div>
                <div className="organisation-detail-field">
                  <dt>Course</dt>
                  <dd>{cert.courseTitle || "—"}</dd>
                </div>
                <div className="organisation-detail-field">
                  <dt>Issued</dt>
                  <dd>{formatDate(cert.issuedAt)}</dd>
                </div>
                <div className="organisation-detail-field">
                  <dt>Expiry</dt>
                  <dd>{cert.expiresOn || "Does not expire"}</dd>
                </div>
              </dl>
            </div>
          )}

          <button
            type="button"
            className="button button-secondary login-back-btn"
            onClick={onGoToLogin}
          >
            Go to portal sign in
          </button>
        </div>
        <footer className="login-copyright">© {new Date().getFullYear()} Beaumont. All rights reserved.</footer>
      </section>
    </main>
  );
}
