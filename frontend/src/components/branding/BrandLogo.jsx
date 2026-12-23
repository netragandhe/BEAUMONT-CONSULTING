import beaumontLogoUrl from "../../assets/branding/beaumont-icon.png";

export const APP_NAME = "Beaumont Consulting & Training";
export const APP_SHORT_NAME = "Beaumont";
export const APP_SUBTITLE = "CONSULTING & TRAINING";

/**
 * Reusable Beaumont brand lockup.
 * Preserves the exact aspect ratio of the supplied official logo asset when `showAsset` is true,
 * and falls back cleanly to the Charcoal + Champagne + Coral "B" monogram lockup.
 */
export function BrandLogo({
  tone = "dark",
  subtitle = APP_SUBTITLE,
  compact = false,
  showAsset = true,
  className = "",
}) {
  const lockupClass = [
    compact ? "sidebar-brand" : "brand-lockup",
    tone === "light" ? "brand-lockup-light" : "",
    className,
  ].filter(Boolean).join(" ");

  return (
    <div className={lockupClass}>
      {showAsset ? (
        <span className="brand-logo-frame" aria-hidden="true">
          <img
            src={beaumontLogoUrl}
            alt="Beaumont Consulting & Training"
            className="brand-logo-img"
          />
        </span>
      ) : (
        <span className="brand-mark" aria-hidden="true">B</span>
      )}
      <span className={compact ? "sidebar-brand-text" : undefined}>
        {APP_SHORT_NAME}
        {subtitle && <span className="brand-subtitle">{subtitle}</span>}
      </span>
    </div>
  );
}

/**
 * Full-screen branded loading state used while verifying the user session.
 */
export function BrandLoader({ message = "Loading Beaumont Consulting & Training…" }) {
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="loading-brand">
        <BrandLogo tone="dark" subtitle={APP_SUBTITLE} />
      </div>
      <span className="loading-indicator" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
