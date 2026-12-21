import { useEffect, useState } from "react";
import { apiRequest, label } from "../api";
import { formatDateTime } from "../constants";
import { EmptyState, ErrorPanel, PageHeading, PageLoading, PanelHeading } from "./SharedUI";

export function NotificationBell({ isStaff, token, onOpen }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let active = true;
    const prefix = isStaff ? "/admin" : "/client";

    async function load() {
      if (document.hidden) return;
      try {
        const res = await apiRequest(`${prefix}/notifications/unread-count`, { token });
        if (active) setCount(Number(res?.data?.count ?? res?.data?.unreadCount ?? 0));
      } catch {
        // Silent background refresh
      }
    }

    load();
    const timer = setInterval(load, 60000);
    return () => {
      active = false;
      clearInterval(timer);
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
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    setState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`${prefix}/notifications?page=1&pageSize=50`, { token, signal: c.signal })
      .then((res) => setState({ status: "ready", rows: res?.data || [], error: "" }))
      .catch((err) => { if (!c.signal.aborted) setState({ status: "error", rows: [], error: err.message }); });
    return () => c.abort();
  }, [prefix, reload, token]);

  async function markRead(item) {
    try {
      await apiRequest(`${prefix}/notifications/${encodeURIComponent(item.id)}/read`, { token, method: "POST" });
      setReload((r) => r + 1);
      if (item.linkPath) onNavigate(item.linkPath);
    } catch {
      setReload((r) => r + 1);
    }
  }

  async function markAllRead() {
    try {
      await apiRequest(`${prefix}/notifications/read-all`, { token, method: "POST" });
      setReload((r) => r + 1);
    } catch {
      // handled on refresh
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="UPDATES"
        title="Notifications"
        subtitle="Alerts about documents, reviews, actions, meetings, training, and messages."
        actions={
          <button type="button" className="button button-secondary button-small" onClick={markAllRead}>
            Mark all as read
          </button>
        }
      />
      <section className="panel module-panel">
        <PanelHeading title="Your inbox" />
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />}
        {state.status === "ready" && (state.rows.length ? (
          <div className="activity-list">
            {state.rows.map((item) => (
              <div className={`activity-row ${item.readAt ? "" : "notification-unread"}`} key={item.id}>
                <div className="activity-copy">
                  <strong>{item.title}</strong>
                  <span>{label(item.type)}</span>
                </div>
                <div className="button-row">
                  <time>{formatDateTime(item.createdAt)}</time>
                  <button type="button" className="button button-secondary button-small" onClick={() => markRead(item)}>
                    {item.readAt ? "Open" : "Mark read"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : <EmptyState title="You’re all caught up" detail="New notifications will appear here." />)}
      </section>
    </>
  );
}
