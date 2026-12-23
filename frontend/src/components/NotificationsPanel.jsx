import { useEffect, useMemo, useState } from "react";
import { apiRequest, label } from "../api";
import { formatDateTime } from "../constants";
import { isCertificateNotification } from "../trainingRecordsUtils";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  Pagination,
  PanelHeading,
} from "./SharedUI";

export const NOTIFY_REFRESH_EVENT = "beaumont:notifications-updated";

export function isSafeInternalPath(path) {
  if (typeof path !== "string") return false;
  const trimmed = path.trim();
  return trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("://");
}

function emitNotificationsUpdated() {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent(NOTIFY_REFRESH_EVENT));
  }
}

export function NotificationBell({ isStaff, token, onOpen }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    let controller = null;
    const prefix = isStaff ? "/admin" : "/client";

    async function load() {
      if (document.hidden || !token) return;
      if (controller) controller.abort();
      controller = new AbortController();
      try {
        const res = await apiRequest(`${prefix}/notifications/unread-count`, {
          token,
          signal: controller.signal,
        });
        if (active) setCount(Number(res?.data?.count ?? res?.data?.unreadCount ?? 0));
      } catch {
        // Silent background refresh
      }
    }

    function handleVisibility() {
      if (!document.hidden) load();
    }

    load();
    const timer = setInterval(load, 60000);
    window.addEventListener(NOTIFY_REFRESH_EVENT, load);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      active = false;
      if (controller) controller.abort();
      clearInterval(timer);
      window.removeEventListener(NOTIFY_REFRESH_EVENT, load);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isStaff, token]);

  return (
    <button
      type="button"
      className="bell-button"
      onClick={onOpen}
      aria-label={`Notifications${count > 0 ? ` (${count} unread)` : ""}`}
      title="Notifications"
    >
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {count > 0 && <span className="unread-badge bell-badge">{count > 99 ? "99+" : count}</span>}
    </button>
  );
}

export default function NotificationsPage({ user, token, onNavigate }) {
  const isStaff = user.userType === "staff";
  const prefix = isStaff ? "/admin" : "/client";
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [renewalsOnly, setRenewalsOnly] = useState(false);
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [reload, setReload] = useState(0);
  const [busyId, setBusyId] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (unreadOnly) query.set("unreadOnly", "true");

    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`${prefix}/notifications?${query.toString()}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", rows: res?.data || [], meta: res?.meta || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", rows: [], meta: null, error: err.message });
        }
      });

    return () => controller.abort();
  }, [page, prefix, reload, token, unreadOnly]);

  const availableTypes = useMemo(() => {
    const set = new Set();
    for (const row of state.rows) {
      if (row.type) set.add(row.type);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [state.rows]);

  const visibleRows = useMemo(
    () => state.rows.filter((row) => {
      if (renewalsOnly && !isCertificateNotification(row.type)) return false;
      if (typeFilter && row.type !== typeFilter) return false;
      return true;
    }),
    [renewalsOnly, state.rows, typeFilter],
  );

  const hasUnreadOnPage = useMemo(() => state.rows.some((row) => !row.readAt), [state.rows]);

  async function markRead(item, navigateAfter = false) {
    if (busyId || markingAll) return;
    setError("");
    setNotice("");

    if (item.readAt) {
      if (navigateAfter && isSafeInternalPath(item.linkPath)) onNavigate(item.linkPath);
      return;
    }

    setBusyId(item.id);
    try {
      await apiRequest(`${prefix}/notifications/${encodeURIComponent(item.id)}/read`, { token, method: "POST" });
      emitNotificationsUpdated();
      if (navigateAfter && isSafeInternalPath(item.linkPath)) {
        onNavigate(item.linkPath);
        return;
      }
      setNotice("Notification marked as read.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function markAllRead() {
    if (markingAll || busyId) return;
    setMarkingAll(true);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`${prefix}/notifications/read-all`, { token, method: "POST" });
      const count = Number(res?.data?.markedRead ?? 0);
      emitNotificationsUpdated();
      setNotice(count > 0 ? `Marked ${count} notification${count === 1 ? "" : "s"} as read.` : "All notifications are already read.");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="UPDATES"
        title="Notifications"
        subtitle="Real-time inbox alerts for documents, reviews, actions, meetings, training, messages, and support."
        actions={
          <button
            type="button"
            className="button button-secondary button-small"
            disabled={markingAll || (!hasUnreadOnPage && !unreadOnly)}
            onClick={markAllRead}
          >
            {markingAll ? "Marking…" : "Mark all as read"}
          </button>
        }
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      <section className="panel module-panel">
        <PanelHeading
          title="Your inbox"
          subtitle="Email alerts depend on server notification settings; deadline alerts run via the scheduled backend job."
        />

        <div className="notification-toolbar">
          <div className="tabs-row notification-filter-tabs" role="tablist" aria-label="Filter notifications">
            <button
              type="button"
              role="tab"
              aria-selected={!unreadOnly && !renewalsOnly}
              className={`tab-btn ${!unreadOnly && !renewalsOnly ? "tab-btn-active" : ""}`}
              onClick={() => { setUnreadOnly(false); setRenewalsOnly(false); setPage(1); }}
            >
              All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={unreadOnly && !renewalsOnly}
              className={`tab-btn ${unreadOnly && !renewalsOnly ? "tab-btn-active" : ""}`}
              onClick={() => { setUnreadOnly(true); setRenewalsOnly(false); setPage(1); }}
            >
              Unread only
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={renewalsOnly}
              className={`tab-btn ${renewalsOnly ? "tab-btn-active" : ""}`}
              onClick={() => { setRenewalsOnly(true); setUnreadOnly(false); setPage(1); }}
            >
              Renewals &amp; expiry
            </button>
          </div>
          {availableTypes.length > 0 && (
            <select
              className="organisation-control notification-type-select"
              aria-label="Filter by notification category"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="">All categories</option>
              {availableTypes.map((type) => (
                <option key={type} value={type}>{label(type.replaceAll(".", " "))}</option>
              ))}
            </select>
          )}
        </div>

        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (visibleRows.length ? (
          <>
            <div className="activity-list">
              {visibleRows.map((item) => {
                const isBusy = busyId === item.id;
                const canOpen = isSafeInternalPath(item.linkPath);
                return (
                  <div className={`activity-row notification-item-row ${item.readAt ? "" : "notification-unread"}`} key={item.id}>
                    <div className="activity-copy">
                      <strong>{item.title}</strong>
                      <span>
                        {label(String(item.type || "").replaceAll(".", " "))}
                        {!item.readAt ? " · Unread" : ""}
                      </span>
                    </div>
                    <div className="notification-item-actions">
                      <time>{formatDateTime(item.createdAt)}</time>
                      <div className="button-row">
                        {!item.readAt && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={isBusy || markingAll}
                            onClick={() => markRead(item, false)}
                          >
                            {isBusy ? "Saving…" : "Mark read"}
                          </button>
                        )}
                        {canOpen && (
                          <button
                            type="button"
                            className="button button-primary button-small"
                            disabled={isBusy || markingAll}
                            onClick={() => markRead(item, true)}
                          >
                            Open
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <Pagination meta={state.meta} page={page} onPageChange={setPage} />
          </>
        ) : (
          <EmptyState
            title={renewalsOnly ? "No renewal or expiry notifications" : unreadOnly ? "No unread notifications" : "You’re all caught up"}
            detail={renewalsOnly || typeFilter ? "Try clearing your filter to view other alerts." : "New notifications will appear here."}
          />
        ))}
      </section>
    </>
  );
}
