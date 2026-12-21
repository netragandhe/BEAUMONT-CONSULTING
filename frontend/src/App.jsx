import { useEffect, useMemo, useState } from "react";

const API_BASE = "/api/consulting";
const TOKEN_KEY = "beaumont.consulting.token";

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiRequest(path, { token, method = "GET", body, signal } = {}) {
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });

  if (response.status === 204) {
    if (!response.ok) throw new ApiError("The request could not be completed.", response.status);
    return null;
  }

  const payload = await response.json();
  if (!response.ok) {
    throw new ApiError(
      payload?.error?.message || `Request failed (${response.status}).`,
      response.status,
    );
  }
  return payload;
}

function initials(name = "") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function label(value = "") {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(null);
  const [authStatus, setAuthStatus] = useState(() =>
    localStorage.getItem(TOKEN_KEY) ? "checking" : "signed-out",
  );
  const [authError, setAuthError] = useState("");
  const [loginNotice, setLoginNotice] = useState("");
  const [authAttempt, setAuthAttempt] = useState(0);

  useEffect(() => {
    if (!token) {
      setAuthStatus("signed-out");
      setUser(null);
      return undefined;
    }

    const controller = new AbortController();
    setAuthStatus("checking");
    apiRequest("/auth/me", { token, signal: controller.signal })
      .then((session) => {
        setUser(session);
        setAuthError("");
        setAuthStatus("signed-in");
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error.status === 401) {
          localStorage.removeItem(TOKEN_KEY);
          setToken(null);
          setUser(null);
          setAuthStatus("signed-out");
          setLoginNotice("Your session expired. Please sign in again.");
          return;
        }
        setAuthError(error.message);
        setAuthStatus("error");
      });

    return () => controller.abort();
  }, [authAttempt, token]);

  async function handleLogin(email, password) {
    const result = await apiRequest("/auth/login", {
      method: "POST",
      body: { email, password },
    });
    if (!result?.token || !result?.user) {
      throw new Error("The server returned an invalid sign-in response.");
    }
    localStorage.setItem(TOKEN_KEY, result.token);
    setToken(result.token);
    setUser(result.user);
    setAuthError("");
    setLoginNotice("");
    setAuthStatus("signed-in");
  }

  async function handleLogout() {
    let notice = "";
    try {
      await apiRequest("/auth/logout", { method: "POST", token });
    } catch (error) {
      notice = `Could not confirm sign-out with the server: ${error.message}`;
    } finally {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      setUser(null);
      setAuthStatus("signed-out");
      setLoginNotice(notice);
    }
  }

  if (authStatus === "checking") {
    return <LoadingScreen message="Checking your secure session…" />;
  }

  if (authStatus === "error") {
    return (
      <LoadingScreen
        message={authError || "Could not verify your session."}
        action={
          <button
            className="button button-secondary"
            onClick={() => {
              setAuthError("");
              setAuthAttempt((attempt) => attempt + 1);
            }}
          >
            Try again
          </button>
        }
      />
    );
  }

  if (authStatus === "signed-out" || !user) {
    return (
      <LoginPage
        onLogin={handleLogin}
        notice={loginNotice}
        onDismissNotice={() => setLoginNotice("")}
      />
    );
  }

  return <Portal user={user} token={token} onLogout={handleLogout} />;
}

function LoadingScreen({ message, action }) {
  return (
    <main className="loading-screen">
      <div className="loading-brand"><span className="brand-mark">B</span> Beaumont</div>
      <div className="loading-indicator" />
      <p>{message}</p>
      {action}
    </main>
  );
}

function LoginPage({ onLogin, notice, onDismissNotice }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      await onLogin(email.trim(), password);
    } catch (requestError) {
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
          <span className="eyebrow eyebrow-light">A clearer path forward</span>
          <h1>Better work.<br />Together.</h1>
          <p>Your projects, progress and partnership with Beaumont — all in one place.</p>
        </div>
        <div className="story-footer">Practical expertise. Lasting impact.</div>
      </section>

      <section className="login-panel">
        <div className="login-form-wrap">
          <div className="mobile-brand brand-lockup">
            <span className="brand-mark">B</span>
            <span>Beaumont<span className="brand-subtitle">CONSULTING &amp; TRAINING</span></span>
          </div>
          <span className="eyebrow">WELCOME BACK</span>
          <h2>Sign in to your portal</h2>
          <p className="muted">Use your Beaumont account to continue.</p>

          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button aria-label="Dismiss message" onClick={onDismissNotice}>×</button>
            </div>
          )}
          {error && <div className="alert alert-error" role="alert">{error}</div>}

          <form className="login-form" onSubmit={submit}>
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              placeholder="you@organisation.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />

            <div className="field-heading">
              <label htmlFor="password">Password</label>
            </div>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />

            <button className="button button-primary login-button" disabled={submitting}>
              {submitting ? "Signing in…" : "Sign in"}
              {!submitting && <span aria-hidden="true">→</span>}
            </button>
          </form>

          <div className="login-help">
            <span className="help-dot" />
            <span>Need access? Contact your Beaumont account administrator.</span>
          </div>
        </div>
        <footer className="login-copyright">© {new Date().getFullYear()} Beaumont. All rights reserved.</footer>
      </section>
    </main>
  );
}

function Portal({ user, token, onLogout }) {
  const [activePage, setActivePage] = useState("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const permissions = useMemo(() => new Set(user.permissions || []), [user.permissions]);
  const isStaff = user.userType === "staff";

  const navigation = [
    { id: "dashboard", title: "Overview", code: "OV", permission: isStaff ? "dashboard.admin" : "client.dashboard" },
    ...(isStaff
      ? [{ id: "organisations", title: "Organisations", code: "OR", permission: "org.read" }]
      : [{ id: "organisation", title: "My organisation", code: "OR", permission: "client.org.read" }]),
    { id: "projects", title: "Projects", code: "PR", permission: isStaff ? "project.read" : "client.projects.read" },
    { id: "deliverables", title: "Deliverables", code: "DL", permission: isStaff ? "deliverable.read" : "client.deliverables.read" },
  ].filter((item) => permissions.has(item.permission));

  const currentPage = navigation.find((item) => item.id === activePage) || navigation[0];

  function navigate(id) {
    setActivePage(id);
    setMenuOpen(false);
  }

  return (
    <div className="portal">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <span className="brand-mark">B</span>
          <span>Beaumont<span className="brand-subtitle">CONSULTING PORTAL</span></span>
        </div>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={`nav-item ${activePage === item.id ? "nav-item-active" : ""}`}
              onClick={() => navigate(item.id)}
            >
              <span className="nav-code">{item.code}</span>
              <span>{item.title}</span>
              {activePage === item.id && <span className="nav-current" />}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-support">
            <span className="support-icon">?</span>
            <div><strong>Need a hand?</strong><span>Talk to your Beaumont contact.</span></div>
          </div>
          <div className="sidebar-user">
            <Avatar name={user.fullName} />
            <div className="sidebar-user-copy">
              <strong>{user.fullName}</strong>
              <span>{label(user.staffRole || user.clientRole || user.userType)}</span>
            </div>
            <button className="logout-icon" onClick={onLogout} aria-label="Sign out" title="Sign out">↗</button>
          </div>
        </div>
      </aside>

      <main className="portal-main">
        <header className="topbar">
          <button
            className="mobile-menu-button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Toggle navigation"
          >
            ☰
          </button>
          <div className="breadcrumbs"><span>Workspace</span><span className="breadcrumb-separator">/</span><strong>{currentPage?.title || "Overview"}</strong></div>
          <div className="topbar-right">
            <div className="topbar-date">{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(new Date())}</div>
            <Avatar name={user.fullName} small />
          </div>
        </header>

        <div className="page-content">
          {activePage === "dashboard" && <Dashboard user={user} token={token} />}
          {activePage === "organisations" && (
            <ResourcePage
              key="organisations"
              title="Organisations"
              subtitle="Organisations in your Beaumont workspace."
              token={token}
              path="/admin/organisations?page=1&pageSize=100"
              columns={[
                { key: "name", title: "Organisation", strong: true },
                { key: "accountReference", title: "Account reference" },
                { key: "contactName", title: "Main contact" },
                { key: "status", title: "Status", badge: true },
              ]}
            />
          )}
          {activePage === "organisation" && <ClientOrganisation token={token} />}
          {activePage === "projects" && (
            <ResourcePage
              key="projects"
              title="Projects"
              subtitle="Track project progress, ownership and next milestones."
              token={token}
              path={`/${isStaff ? "admin" : "client"}/projects?page=1&pageSize=100`}
              columns={[
                { key: "title", title: "Project", strong: true },
                ...(isStaff ? [{ key: "organisationName", title: "Organisation" }] : []),
                { key: "status", title: "Status", badge: true },
                { key: "progressPercent", title: "Progress", progress: true },
                { key: "expectedCompletionDate", title: "Expected completion", date: true },
              ]}
            />
          )}
          {activePage === "deliverables" && (
            <ResourcePage
              key="deliverables"
              title="Deliverables"
              subtitle="Keep track of work in progress, reviews and due dates."
              token={token}
              path={`/${isStaff ? "admin" : "client"}/deliverables?page=1&pageSize=100`}
              columns={[
                { key: "title", title: "Deliverable", strong: true },
                { key: "projectTitle", title: "Project" },
                { key: "status", title: "Status", badge: true },
                { key: "dueDate", title: "Due date", date: true },
              ]}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function Avatar({ name, small = false }) {
  return <span className={`avatar ${small ? "avatar-small" : ""}`} aria-hidden="true">{initials(name)}</span>;
}

function Dashboard({ user, token }) {
  const isStaff = user.userType === "staff";
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const endpoint = isStaff ? "/admin/dashboard" : "/client/dashboard";
    apiRequest(endpoint, { token, signal: controller.signal })
      .then((result) => setState({ status: "ready", data: result.data, error: "" }))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: null, error: error.message });
        }
      });
    return () => controller.abort();
  }, [isStaff, retryCount, token]);

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") return <ErrorPanel message={state.error} onRetry={() => setRetryCount((count) => count + 1)} />;

  return isStaff
    ? <StaffDashboard user={user} data={state.data} />
    : <ClientDashboard user={user} data={state.data} />;
}

function StaffDashboard({ user, data }) {
  const stats = [
    { label: "Organisations", value: data.clients?.total ?? 0, note: `${data.clients?.active ?? 0} active`, tone: "blue" },
    { label: "Active projects", value: data.projects?.active ?? 0, note: `${data.projects?.nearingCompletion ?? 0} nearing completion`, tone: "violet" },
    { label: "Overdue deliverables", value: data.deliverables?.overdue ?? 0, note: "Needs attention", tone: "amber" },
    { label: "Awaiting client review", value: data.deliverables?.awaitingClientFeedback ?? 0, note: `${data.deliverables?.amendmentsRequired ?? 0} need amendments`, tone: "green" },
  ];

  return (
    <>
      <PageHeading eyebrow="STAFF WORKSPACE" title={`Good to see you, ${user.fullName.split(" ")[0]}.`} subtitle="Here’s an overview of your consulting work." />
      <StatGrid stats={stats} />
      <div className="dashboard-grid">
        <section className="panel activity-panel">
          <PanelHeading title="Recent activity" subtitle="The latest updates across your organisations." />
          {data.recentActivity?.length ? (
            <div className="activity-list">
              {data.recentActivity.slice(0, 8).map((activity, index) => (
                <div className="activity-row" key={`${activity.entityId}-${activity.createdAt}-${index}`}>
                  <span className="activity-mark">{initials(activity.actorName || "B")}</span>
                  <div className="activity-copy">
                    <strong>{label(activity.action)}</strong>
                    <span>{activity.actorName || "Team member"} · {activity.organisationName || label(activity.entityType)}</span>
                  </div>
                  <time>{formatDate(activity.createdAt)}</time>
                </div>
              ))}
            </div>
          ) : <EmptyState title="No activity yet" detail="New activity will appear here as work progresses." />}
        </section>
        <PendingModules modules={data.pendingModules} />
      </div>
    </>
  );
}

function ClientDashboard({ user, data }) {
  const stats = [
    { label: "Active projects", value: data.activeProjects?.length ?? 0, note: data.organisation?.name || "Your organisation", tone: "blue" },
    { label: "Ready for your review", value: data.deliverablesAwaitingYourReview?.length ?? 0, note: "Deliverables awaiting feedback", tone: "violet" },
    { label: "Upcoming deadlines", value: data.upcomingDeadlines?.length ?? 0, note: `Next ${data.upcomingDeadlinesDays ?? 30} days`, tone: "amber" },
  ];

  return (
    <>
      <PageHeading
        eyebrow={data.organisation?.name || "CLIENT WORKSPACE"}
        title={`Welcome, ${data.welcomeName || user.fullName.split(" ")[0]}.`}
        subtitle="Your projects, deliverables and next steps at a glance."
      />
      <StatGrid stats={stats} />
      <div className="dashboard-grid">
        <section className="panel project-panel">
          <PanelHeading title="Your active projects" subtitle="A snapshot of work currently underway." />
          {data.activeProjects?.length ? (
            <div className="client-project-list">
              {data.activeProjects.map((project) => (
                <div className="client-project" key={project.id}>
                  <div className="project-title-line">
                    <div><strong>{project.title}</strong><span>{label(project.status)}</span></div>
                    <span className="project-percent">{project.progressPercent ?? 0}%</span>
                  </div>
                  <ProgressBar value={project.progressPercent} />
                  <div className="project-foot"><span>Expected completion</span><strong>{formatDate(project.expectedCompletionDate)}</strong></div>
                </div>
              ))}
            </div>
          ) : <EmptyState title="No active projects" detail="Your project updates will show here." />}
        </section>
        <section className="panel review-panel">
          <PanelHeading title="Ready for your review" subtitle="Deliverables waiting for your feedback." />
          {data.deliverablesAwaitingYourReview?.length ? (
            <div className="compact-list">
              {data.deliverablesAwaitingYourReview.slice(0, 5).map((item) => (
                <div className="compact-row" key={item.id}>
                  <span className="file-mark">D</span>
                  <div><strong>{item.title}</strong><span>{item.projectTitle || "Project"}</span></div>
                  <span className="status-pill status-review">{label(item.status)}</span>
                </div>
              ))}
            </div>
          ) : <EmptyState title="Nothing to review" detail="We’ll let you know when a deliverable is ready." />}
        </section>
        <PendingModules modules={data.pendingModules} />
      </div>
    </>
  );
}

function ClientOrganisation({ token }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [retryCount, setRetryCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest("/client/organisation", { token, signal: controller.signal })
      .then((result) => setState({ status: "ready", data: result.data, error: "" }))
      .catch((error) => {
        if (!controller.signal.aborted) setState({ status: "error", data: null, error: error.message });
      });
    return () => controller.abort();
  }, [retryCount, token]);

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") return <ErrorPanel message={state.error} onRetry={() => setRetryCount((count) => count + 1)} />;

  const organisation = state.data;
  return (
    <>
      <PageHeading eyebrow="YOUR ACCOUNT" title="My organisation" subtitle="The organisation connected to your Beaumont account." />
      <section className="panel organisation-card">
        <div className="organisation-monogram">{initials(organisation.name)}</div>
        <div className="organisation-details">
          <div className="organisation-title"><h2>{organisation.name}</h2><span className={`status-pill status-${organisation.status}`}>{label(organisation.status)}</span></div>
          <p>Your organisation profile is managed by your Beaumont contact.</p>
        </div>
      </section>
    </>
  );
}

function ResourcePage({ title, subtitle, token, path, columns }) {
  const [state, setState] = useState({ status: "loading", rows: [], error: "" });
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    apiRequest(path, { token, signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result?.data)) {
          throw new Error("The server returned an unexpected list response.");
        }
        setState({ status: "ready", rows: result.data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ status: "error", rows: [], error: error.message });
      });
    return () => controller.abort();
  }, [path, retryCount, token]);

  return (
    <>
      <PageHeading eyebrow="WORKSPACE" title={title} subtitle={subtitle} />
      <section className="panel table-panel">
        {state.status === "loading" && <PageLoading compact />}
        {state.status === "error" && <ErrorPanel message={state.error} onRetry={() => setRetryCount((count) => count + 1)} />}
        {state.status === "ready" && (state.rows.length ? (
          <div className="table-scroll">
            <table>
              <thead><tr>{columns.map((column) => <th key={column.key}>{column.title}</th>)}</tr></thead>
              <tbody>
                {state.rows.map((row) => (
                  <tr key={row.id}>
                    {columns.map((column) => (
                      <td key={column.key} className={column.strong ? "cell-strong" : ""}>
                        {column.badge ? (
                          <span className={`status-pill status-${row[column.key]}`}>{label(row[column.key] || "Unknown")}</span>
                        ) : column.progress ? (
                          <div className="table-progress"><ProgressBar value={row[column.key]} /><span>{row[column.key] ?? 0}%</span></div>
                        ) : column.date ? (
                          formatDate(row[column.key])
                        ) : (
                          row[column.key] || "—"
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title={`No ${title.toLowerCase()} to show`} detail="When records are available, they’ll appear here." />)}
      </section>
    </>
  );
}

function PageHeading({ eyebrow, title, subtitle }) {
  return (
    <div className="page-heading">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}

function StatGrid({ stats }) {
  return (
    <div className={`stat-grid stat-grid-${stats.length}`}>
      {stats.map((stat) => (
        <article className="stat-card" key={stat.label}>
          <div className={`stat-icon stat-icon-${stat.tone}`}><span /></div>
          <span className="stat-label">{stat.label}</span>
          <strong className="stat-value">{stat.value}</strong>
          <span className="stat-note">{stat.note}</span>
        </article>
      ))}
    </div>
  );
}

function PanelHeading({ title, subtitle }) {
  return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><span className="panel-dots">···</span></div>;
}

function PendingModules({ modules = [] }) {
  if (!modules.length) return null;
  return (
    <section className="panel pending-panel">
      <PanelHeading title="Coming soon" subtitle="More tools are being prepared for your workspace." />
      <div className="pending-list">
        {modules.map((module) => (
          <div className="pending-item" key={module}>
            <span className="pending-check">✦</span>
            <span>{label(module)}</span>
            <span className="coming-soon">COMING SOON</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ProgressBar({ value = 0 }) {
  const safeValue = Math.min(100, Math.max(0, Number(value) || 0));
  return <span className="progress-track"><span className="progress-fill" style={{ width: `${safeValue}%` }} /></span>;
}

function EmptyState({ title, detail }) {
  return <div className="empty-state"><span className="empty-mark">—</span><strong>{title}</strong><p>{detail}</p></div>;
}

function PageLoading({ compact = false }) {
  return <div className={`page-loading ${compact ? "page-loading-compact" : ""}`}><span className="loading-indicator" /><span>Loading your workspace…</span></div>;
}

function ErrorPanel({ message, onRetry }) {
  return (
    <div className="alert alert-error resource-error" role="alert">
      <span>{message}</span>
      <button className="button button-secondary button-small" onClick={onRetry}>Retry</button>
    </div>
  );
}

export default App;
