import { label } from "../api";
import { CloseIcon, InboxEmptyIcon, StatCardIcon } from "./Icons";

export function PageHeading({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="page-heading page-heading-flex">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-heading-actions">{actions}</div>}
    </div>
  );
}

export function StatGrid({ stats }) {
  return (
    <div className={`stat-grid stat-grid-${stats.length}`}>
      {stats.map((stat) => (
        <article className="stat-card" key={stat.label}>
          <div className="stat-card-top">
            <span className="stat-label">{stat.label}</span>
            <div className={`stat-icon stat-icon-${stat.tone || "blue"}`} aria-hidden="true">
              <StatCardIcon tone={stat.tone} name={stat.label} />
            </div>
          </div>
          <strong className="stat-value">{stat.value}</strong>
          <span className="stat-note">{stat.note}</span>
        </article>
      ))}
    </div>
  );
}

export function PanelHeading({ title, subtitle, actions, headingId }) {
  return (
    <div className="panel-heading">
      <div>
        <h2 id={headingId || undefined}>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions || null}
    </div>
  );
}

export function ProgressBar({ value = 0 }) {
  const safeValue = Math.min(100, Math.max(0, Number(value) || 0));
  return (
    <span className="progress-track" role="progressbar" aria-valuenow={safeValue} aria-valuemin={0} aria-valuemax={100}>
      <span className="progress-fill" style={{ width: `${safeValue}%` }} />
    </span>
  );
}

export function StatusPill({ status, children }) {
  const normalized = String(status || "unknown").toLowerCase().replace(/\s+/g, "_");
  return <span className={`status-pill status-${normalized}`}>{children || label(status || "Unknown")}</span>;
}

export function EmptyState({ title, detail, action }) {
  return (
    <div className="empty-state">
      <span className="empty-mark" aria-hidden="true"><InboxEmptyIcon size={20} /></span>
      <strong>{title}</strong>
      <p>{detail}</p>
      {action && <div className="empty-state-action">{action}</div>}
    </div>
  );
}

export function PageLoading({ compact = false, message = "Loading your workspace…" }) {
  return (
    <div className={`page-loading ${compact ? "page-loading-compact" : ""}`} role="status" aria-live="polite">
      <span className="loading-indicator" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }) {
  return (
    <div className="alert alert-error resource-error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="button button-secondary button-small" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function NoticeBanner({ message, onDismiss }) {
  if (!message) return null;
  return (
    <div className="notice module-notice" role="status">
      <span>{message}</span>
      {onDismiss && (
        <button type="button" aria-label="Dismiss message" onClick={onDismiss}><CloseIcon size={15} /></button>
      )}
    </div>
  );
}

export function Pagination({ meta, page, onPageChange, disabled = false }) {
  if (!meta) return null;
  const total = Number(meta.total || 0);
  const pageSize = Number(meta.pageSize || 20);
  const currentPage = Number(meta.page || page || 1);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const firstItem = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const lastItem = Math.min(currentPage * pageSize, total);

  return (
    <div className="organisation-pagination">
      <span>Showing {firstItem}–{lastItem} of {total}</span>
      <div className="organisation-pagination-actions">
        <button
          className="button button-secondary button-small"
          type="button"
          disabled={disabled || currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        >
          Previous
        </button>
        <span>Page {currentPage} of {pageCount}</span>
        <button
          className="button button-secondary button-small"
          type="button"
          disabled={disabled || currentPage >= pageCount}
          onClick={() => onPageChange(Math.min(pageCount, currentPage + 1))}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function UnauthorizedPanel({ onGoHome }) {
  return (
    <section className="panel module-panel">
      <EmptyState
        title="Access restricted"
        detail="Your current role does not have permission to view this page."
        action={
          <button type="button" className="button button-primary" onClick={onGoHome}>
            Return to overview
          </button>
        }
      />
    </section>
  );
}
