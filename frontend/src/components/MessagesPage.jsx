import { useEffect, useState } from "react";
import { apiRequest } from "../api";
import { formatDateTime } from "../constants";
import {
  EmptyState,
  ErrorPanel,
  NoticeBanner,
  PageHeading,
  PageLoading,
  PanelHeading,
} from "./SharedUI";

export default function MessagesPage({ user, token, permissions, threadId, onNavigate }) {
  const isStaff = user.userType === "staff";
  const canWrite = isStaff ? permissions.has("message.write") : permissions.has("client.messages.write");

  const [orgs, setOrgs] = useState([]);
  const [threadsState, setThreadsState] = useState({ status: "loading", rows: [], error: "" });
  const [messagesState, setMessagesState] = useState({ status: "idle", thread: null, rows: [], error: "" });
  const [reload, setReload] = useState(0);
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({ organisationId: "", subject: "", body: "" });
  const [replyBody, setReplyBody] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isStaff) return undefined;
    const c = new AbortController();
    apiRequest("/admin/organisations?page=1&pageSize=100", { token, signal: c.signal })
      .then((res) => {
        const rows = res?.data || [];
        setOrgs(rows);
        setNewForm((f) => ({ ...f, organisationId: f.organisationId || rows[0]?.id || "" }));
      })
      .catch(() => {});
    return () => c.abort();
  }, [isStaff, token]);

  useEffect(() => {
    const c = new AbortController();
    setThreadsState((s) => ({ ...s, status: "loading", error: "" }));
    apiRequest(`/${isStaff ? "admin" : "client"}/messages/threads?page=1&pageSize=50`, { token, signal: c.signal })
      .then((res) => setThreadsState({ status: "ready", rows: res?.data || [], error: "" }))
      .catch((err) => { if (!c.signal.aborted) setThreadsState({ status: "error", rows: [], error: err.message }); });
    return () => c.abort();
  }, [isStaff, reload, token]);

  useEffect(() => {
    if (!threadId) {
      setMessagesState({ status: "idle", thread: null, rows: [], error: "" });
      return undefined;
    }
    const c = new AbortController();
    const prefix = isStaff ? "/admin" : "/client";
    setMessagesState({ status: "loading", thread: null, rows: [], error: "" });
    Promise.all([
      apiRequest(`${prefix}/messages/threads/${encodeURIComponent(threadId)}`, { token, signal: c.signal }),
      apiRequest(`${prefix}/messages/threads/${encodeURIComponent(threadId)}/messages?page=1&pageSize=100`, { token, signal: c.signal }),
    ])
      .then(([tRes, mRes]) => {
        setMessagesState({ status: "ready", thread: tRes.data, rows: mRes.data || [], error: "" });
        apiRequest(`${prefix}/messages/threads/${encodeURIComponent(threadId)}/read`, { token, method: "POST" }).catch(() => {});
      })
      .catch((err) => { if (!c.signal.aborted) setMessagesState({ status: "error", thread: null, rows: [], error: err.message }); });
    return () => c.abort();
  }, [isStaff, reload, threadId, token]);

  async function createThread(event) {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      const path = isStaff
        ? `/admin/organisations/${encodeURIComponent(newForm.organisationId)}/messages/threads`
        : "/client/messages/threads";
      const res = await apiRequest(path, {
        token,
        method: "POST",
        body: { subject: newForm.subject.trim(), body: newForm.body.trim() },
      });
      setShowNew(false);
      setNewForm((f) => ({ ...f, subject: "", body: "" }));
      setNotice("Message thread started.");
      setReload((r) => r + 1);
      if (res?.data?.id) onNavigate(`/messages/${encodeURIComponent(res.data.id)}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function sendReply(event) {
    event.preventDefault();
    if (!threadId || !replyBody.trim()) return;
    setSending(true);
    setError("");
    try {
      await apiRequest(`/${isStaff ? "admin" : "client"}/messages/threads/${encodeURIComponent(threadId)}/messages`, {
        token,
        method: "POST",
        body: { body: replyBody.trim() },
      });
      setReplyBody("");
      setReload((r) => r + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="COMMUNICATION"
        title="Messages"
        subtitle="Secure, tenant-scoped conversation threads with your consulting team."
        actions={canWrite && (
          <button type="button" className="button button-primary" onClick={() => setShowNew((v) => !v)}>
            {showNew ? "Cancel" : "New message"}
          </button>
        )}
      />
      <NoticeBanner message={notice} onDismiss={() => setNotice("")} />
      {error && <div className="alert alert-error module-notice" role="alert">{error}</div>}

      {showNew && canWrite && (
        <section className="panel module-panel" style={{ marginBottom: 18 }}>
          <PanelHeading title="Start a conversation" />
          <form className="stack-sm" onSubmit={createThread}>
            {isStaff && (
              <div className="organisation-form-field">
                <label htmlFor="msg-org">Organisation *</label>
                <select id="msg-org" className="organisation-control" value={newForm.organisationId} onChange={(e) => setNewForm((f) => ({ ...f, organisationId: e.target.value }))} required>
                  {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
            )}
            <div className="organisation-form-field">
              <label htmlFor="msg-subject">Subject *</label>
              <input id="msg-subject" className="organisation-control" value={newForm.subject} onChange={(e) => setNewForm((f) => ({ ...f, subject: e.target.value }))} required maxLength={200} />
            </div>
            <div className="organisation-form-field">
              <label htmlFor="msg-body">Message *</label>
              <textarea id="msg-body" rows={3} className="organisation-control organisation-textarea" value={newForm.body} onChange={(e) => setNewForm((f) => ({ ...f, body: e.target.value }))} required />
            </div>
            <button type="submit" className="button button-primary button-small" disabled={sending}>{sending ? "Sending…" : "Send message"}</button>
          </form>
        </section>
      )}

      <div className="messages-layout">
        <aside className="panel messages-list">
          <PanelHeading title="Threads" />
          {threadsState.status === "loading" && <PageLoading compact />}
          {threadsState.status === "error" && <ErrorPanel message={threadsState.error} onRetry={() => setReload((r) => r + 1)} />}
          {threadsState.status === "ready" && (threadsState.rows.length ? (
            <div className="thread-list">
              {threadsState.rows.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`thread-item ${t.id === threadId ? "thread-item-active" : ""}`}
                  onClick={() => onNavigate(`/messages/${encodeURIComponent(t.id)}`)}
                >
                  <div className="thread-item-top">
                    <strong>{t.subject}</strong>
                    {Number(t.unreadCount || 0) > 0 && <span className="unread-badge">{t.unreadCount}</span>}
                  </div>
                  <span>{t.organisationName || t.projectTitle || "General"}</span>
                </button>
              ))}
            </div>
          ) : <EmptyState title="No messages yet" detail="Start a thread to communicate securely." />)}
        </aside>

        <section className="panel module-panel messages-view">
          {!threadId && <EmptyState title="Select a thread" detail="Choose a conversation from the left to read or reply." />}
          {threadId && messagesState.status === "loading" && <PageLoading compact />}
          {threadId && messagesState.status === "error" && <ErrorPanel message={messagesState.error} onRetry={() => setReload((r) => r + 1)} />}
          {threadId && messagesState.status === "ready" && (
            <>
              <PanelHeading title={messagesState.thread?.subject || "Conversation"} subtitle={messagesState.thread?.organisationName || ""} />
              <div className="message-bubbles">
                {messagesState.rows.map((m) => {
                  const mine = m.senderUserId === user.id;
                  return (
                    <article key={m.id} className={`message-bubble ${mine ? "message-bubble-mine" : ""}`}>
                      <div className="message-meta"><strong>{m.senderName || "User"}</strong><time>{formatDateTime(m.createdAt)}</time></div>
                      <p>{m.body}</p>
                    </article>
                  );
                })}
              </div>
              {canWrite && (
                <form className="stack-sm" onSubmit={sendReply} style={{ marginTop: 14 }}>
                  <textarea
                    className="organisation-control organisation-textarea"
                    rows={2}
                    placeholder="Write a reply…"
                    value={replyBody}
                    onChange={(e) => setReplyBody(e.target.value)}
                    required
                  />
                  <button type="submit" className="button button-primary button-small" disabled={sending || !replyBody.trim()}>
                    {sending ? "Sending…" : "Send reply"}
                  </button>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
