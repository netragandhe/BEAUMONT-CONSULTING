import { useEffect, useRef, useState } from "react";
import { apiFetchBlobUrl, apiRequest, apiUpload, initials } from "../api";

const ALLOWED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

export function OrganisationLogoAvatar({ token, logoPath, logoDocumentId, name, cacheKey = "" }) {
  const [logoState, setLogoState] = useState({ url: "", failed: false });

  useEffect(() => {
    if (!logoDocumentId || !logoPath || !token) {
      setLogoState({ url: "", failed: false });
      return undefined;
    }

    const controller = new AbortController();
    let activeUrl = "";

    apiFetchBlobUrl(logoPath, { token, signal: controller.signal })
      .then((objectUrl) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        activeUrl = objectUrl;
        setLogoState({ url: objectUrl, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLogoState({ url: "", failed: true });
        }
      });

    return () => {
      controller.abort();
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [token, logoPath, logoDocumentId, cacheKey]);

  if (logoState.url && !logoState.failed) {
    return (
      <div className="organisation-monogram organisation-monogram-image">
        <img
          className="organisation-logo-img"
          src={logoState.url}
          alt={`${name || "Organisation"} logo`}
          onError={() => setLogoState({ url: "", failed: true })}
        />
      </div>
    );
  }

  return <div className="organisation-monogram">{initials(name)}</div>;
}

export function OrganisationLogoCard({ organisation, token, canUpdate, onUpdated }) {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError("");
    setNotice("");

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError("Please select a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("Logo image must be 5 MB or smaller.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    setBusy("uploading");
    try {
      const result = await apiUpload(`/admin/organisations/${organisation.id}/logo`, {
        token,
        formData,
      });
      setVersion((v) => v + 1);
      setNotice("Organisation logo updated.");
      if (result?.data && onUpdated) onUpdated(result.data);
    } catch (err) {
      setError(err.message || "Failed to upload organisation logo.");
    } finally {
      setBusy("");
    }
  }

  async function handleRemove() {
    setError("");
    setNotice("");
    setBusy("removing");
    try {
      const result = await apiRequest(`/admin/organisations/${organisation.id}/logo`, {
        method: "DELETE",
        token,
      });
      setVersion((v) => v + 1);
      setNotice("Organisation logo removed.");
      if (result?.data && onUpdated) onUpdated(result.data);
    } catch (err) {
      setError(err.message || "Failed to remove organisation logo.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="organisation-logo-bar">
      <div className="organisation-logo-identity">
        <OrganisationLogoAvatar
          token={token}
          logoPath={`/admin/organisations/${organisation.id}/logo`}
          logoDocumentId={organisation.logoDocumentId}
          name={organisation.name}
          cacheKey={String(version)}
        />
        <div>
          <strong className="organisation-logo-title">Organisation logo</strong>
          <p className="organisation-logo-subtitle">
            {organisation.logoDocumentId
              ? "Logo uploaded. Displayed in the portal for this organisation."
              : "No logo uploaded yet. Showing organisation initials."}
          </p>
        </div>
      </div>

      {canUpdate && (
        <div className="organisation-logo-controls">
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="visually-hidden"
            onChange={handleFileChange}
          />
          <button
            className="button button-secondary"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => inputRef.current?.click()}
          >
            {busy === "uploading"
              ? "Uploading..."
              : organisation.logoDocumentId
              ? "Replace logo"
              : "Upload logo"}
          </button>
          {organisation.logoDocumentId && (
            <button
              className="button button-secondary"
              type="button"
              disabled={Boolean(busy)}
              onClick={handleRemove}
            >
              {busy === "removing" ? "Removing..." : "Remove logo"}
            </button>
          )}
        </div>
      )}

      {error && <div className="form-alert organisation-logo-feedback" role="alert">{error}</div>}
      {notice && <div className="inline-notice organisation-logo-feedback">{notice}</div>}
    </div>
  );
}
