import { StatCardIcon } from "../Icons";
import { EmptyState, ErrorPanel, PageLoading } from "../SharedUI";

/**
 * Single KPI stat card reusable across Consulting, Learner, and Manager dashboards.
 */
export function StatCard({ label, value, note, tone = "blue" }) {
  return (
    <article className="stat-card">
      <div className="stat-card-top">
        <span className="stat-label">{label}</span>
        <div className={`stat-icon stat-icon-${tone}`} aria-hidden="true">
          <StatCardIcon tone={tone} name={label} />
        </div>
      </div>
      <strong className="stat-value">{value}</strong>
      {note && <span className="stat-note">{note}</span>}
    </article>
  );
}

/**
 * Standardized accessible data table wrapper with built-in loading, error, empty,
 * and mobile horizontal-scroll containment.
 */
export function DataTable({
  caption,
  columns = [],
  rows = [],
  rowKey = (row, idx) => row.id ?? idx,
  status = "ready",
  error = "",
  onRetry,
  emptyTitle = "No records found",
  emptyDetail = "Records will appear here when available.",
  className = "",
}) {
  if (status === "loading") return <PageLoading compact />;
  if (status === "error") return <ErrorPanel message={error || "Failed to load data."} onRetry={onRetry} />;
  if (!rows.length) return <EmptyState title={emptyTitle} detail={emptyDetail} />;

  return (
    <div className={`table-scroll ${className}`.trim()}>
      <table>
        {caption && <caption className="visually-hidden">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} className={col.headerClassName || undefined}>
                {col.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={rowKey(row, rowIndex)}>
              {columns.map((col) => (
                <td key={col.key} className={col.cellClassName || undefined}>
                  {col.render ? col.render(row, rowIndex) : (row[col.key] ?? "—")}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
