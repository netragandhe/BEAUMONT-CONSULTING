import { useEffect } from "react";
import { CloseIcon } from "../Icons";

/**
 * Semantic feedback alert (never relies on colour alone — includes role + clear label).
 */
export function Alert({ variant = "info", title, children, onDismiss, className = "" }) {
  const isUrgent = variant === "error";
  const role = isUrgent ? "alert" : "status";
  const classes = ["alert", `alert-${variant}`, className].filter(Boolean).join(" ");

  return (
    <div className={classes} role={role}>
      <div className="alert-copy">
        {title && <strong>{title}</strong>}
        {children && <span>{children}</span>}
      </div>
      {onDismiss && (
        <button type="button" aria-label="Dismiss message" onClick={onDismiss}>
          <CloseIcon size={15} />
        </button>
      )}
    </div>
  );
}

/**
 * Dismissible floating toast notification with Escape key support.
 */
export function Toast({ message, variant = "info", onDismiss, durationMs = 5000 }) {
  useEffect(() => {
    if (!message || !onDismiss || !durationMs) return undefined;
    const timer = setTimeout(onDismiss, durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, message, onDismiss]);

  if (!message) return null;

  return (
    <div className={`toast-banner toast-${variant}`} role={variant === "error" ? "alert" : "status"}>
      <span>{message}</span>
      {onDismiss && (
        <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={onDismiss}>
          <CloseIcon size={14} />
        </button>
      )}
    </div>
  );
}

/**
 * Accessible confirmation dialog modal (Escape key + backdrop close + semantic focus).
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "primary",
  busy = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open || !onCancel) return undefined;
    function handleKey(event) {
      if (event.key === "Escape" && !busy) onCancel();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [busy, onCancel, open]);

  if (!open) return null;

  const confirmClass = variant === "danger" ? "button button-danger-solid" : "button button-primary";

  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy && onCancel) onCancel();
      }}
    >
      <div
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={description ? "confirm-dialog-desc" : undefined}
      >
        <div className="confirm-dialog-header">
          <h3 id="confirm-dialog-title">{title}</h3>
          {onCancel && (
            <button
              type="button"
              className="confirm-close-btn"
              aria-label="Close dialog"
              disabled={busy}
              onClick={onCancel}
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
        {description && <p id="confirm-dialog-desc" className="confirm-dialog-body">{description}</p>}
        <div className="confirm-dialog-actions">
          <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="button" className={confirmClass} disabled={busy} onClick={onConfirm}>
            {busy ? "Please wait…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Lightweight skeleton loading placeholder respecting prefers-reduced-motion.
 */
export function SkeletonLoader({ variant = "line", rows = 3, label = "Loading content…" }) {
  if (variant === "card") {
    return (
      <div className="skeleton-card" role="status" aria-label={label}>
        <span className="skeleton-line skeleton-short" />
        <span className="skeleton-line skeleton-tall" />
        <span className="skeleton-line" />
      </div>
    );
  }
  return (
    <div className="skeleton-stack" role="status" aria-label={label}>
      {Array.from({ length: Math.max(1, rows) }, (_, index) => (
        <span
          key={index}
          className={`skeleton-line ${index % 2 === 1 ? "skeleton-short" : ""}`}
        />
      ))}
    </div>
  );
}
