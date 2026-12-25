import { useEffect, useMemo, useRef, useState } from "react";
import { apiRequest, formatDate, initials, label, setUnauthorizedHandler, TOKEN_KEY } from "./api";
import { buildNavigation, defaultRouteForUser, normalizePath, resolvePortalRoute } from "./routes";
import AcceptInvitePage from "./components/AcceptInvitePage";
import ForgotPasswordPage from "./components/ForgotPasswordPage";
import VerifyCertificatePage from "./components/VerifyCertificatePage";
import { extractPublicVerifyCode } from "./trainingRecordsUtils";
import MfaSecurityPage from "./components/MfaSecurityPage";
import { OrganisationLogoAvatar, OrganisationLogoCard } from "./components/OrganisationLogoCard";
import OrganisationUsersSection from "./components/OrganisationUsersSection";
import ResetPasswordPage from "./components/ResetPasswordPage";
import StaffAssignmentsSection from "./components/StaffAssignmentsSection";
import StaffManagement from "./components/StaffManagement";
import RolesPermissionsPage from "./components/RolesPermissionsPage";
import ClientOrganisationPage from "./components/ClientOrganisationPage";
import DocumentsPage from "./components/DocumentsPage";
import ProjectsPage from "./components/ProjectsPage";
import DeliverablesPage from "./components/DeliverablesPage";
import ActionsPage from "./components/ActionsPage";
import MeetingsPage from "./components/MeetingsPage";
import TrainingPage from "./components/TrainingPage";
import MessagesPage from "./components/MessagesPage";
import NotificationsPage, { NotificationBell } from "./components/NotificationsPanel";
import ReportsPage from "./components/ReportsPage";
import { AuditLogsPage, SettingsPage, SupportPage } from "./components/SettingsSupportPage";
import { UnauthorizedPanel } from "./components/SharedUI";
import { BrandLogo } from "./components/branding/BrandLogo";
import { AuthProvider } from "./auth/AuthContext";
import {
  ArrowRightIcon,
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  HelpCircleIcon,
  InboxEmptyIcon,
  LogoutIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SparkleIcon,
  StatCardIcon,
} from "./components/Icons";

const NAV_GROUPS = [
  { key: "core", label: "Core", ids: ["dashboard", "organisations", "organisation", "staff"] },
  { key: "delivery", label: "Delivery", ids: ["projects", "deliverables", "documents", "actions", "meetings", "training"] },
  { key: "collab", label: "Communication", ids: ["messages", "notifications", "reports"] },
  { key: "admin", label: "Account & Admin", ids: ["roles", "support", "settings", "audit", "security"] },
];

function groupNavigationItems(items) {
  const used = new Set();
  const groups = [];
  for (const def of NAV_GROUPS) {
    const matched = def.ids
      .map((id) => items.find((item) => item.id === id))
      .filter(Boolean);
    if (matched.length) {
      matched.forEach((m) => used.add(m.id));
      groups.push({ key: def.key, label: def.label, items: matched });
    }
  }
  const rest = items.filter((item) => !used.has(item.id));
  if (rest.length) {
    groups.push({ key: "other", label: "Workspace", items: rest });
  }
  return groups;
}

const ORGANISATION_STATUSES = ["onboarding", "active", "on_hold", "completed", "archived"];
const ORGANISATION_PAGE_SIZE = 10;

const DEMO_ACCOUNTS = [
  { label: "Super Admin", role: "Staff", badge: "staff", email: "superadmin@demo.beaumont.test", password: "DemoPassword123" },
  { label: "Admin", role: "Staff", badge: "staff", email: "admin@demo.beaumont.test", password: "DemoPassword123" },
  { label: "Consultant", role: "Staff", badge: "staff", email: "consultant@demo.beaumont.test", password: "DemoPassword123" },
  { label: "Trainer", role: "Staff", badge: "staff", email: "trainer@demo.beaumont.test", password: "DemoPassword123" },
  { label: "Client Admin", role: "Client", badge: "client", email: "admin@abc-care.demo.test", password: "DemoPassword123" },
  { label: "Client Manager", role: "Client", badge: "client", email: "manager@abc-care.demo.test", password: "DemoPassword123" },
  { label: "Learner", role: "Learner", badge: "client", email: "learner@abc-care.demo.test", password: "DemoPassword123" },
];

function readPublicAuthRoute() {
  const hash = window.location.hash || "";
  if (hash.startsWith("#/")) {
    try {
      const parsed = new URL(hash.slice(1), window.location.origin);
      const hashPath = normalizePath(parsed.pathname);
      if (hashPath === "/accept-invite" || hashPath === "/forgot-password" || hashPath === "/reset-password") {
        return { route: hashPath, token: parsed.searchParams.get("token") || "" };
      }
      const hashVerifyCode = extractPublicVerifyCode(hashPath);
      if (hashVerifyCode) {
        return { route: "/verify-certificate", code: hashVerifyCode };
      }
    } catch {
      // Ignore malformed hash
    }
  }
  const path = normalizePath(window.location.pathname);
  if (path === "/accept-invite" || path === "/forgot-password" || path === "/reset-password") {
    return { route: path, token: new URLSearchParams(window.location.search).get("token") || "" };
  }
  const verifyCode = extractPublicVerifyCode(path);
  if (verifyCode) {
    return { route: "/verify-certificate", code: verifyCode };
  }
  return null;
}

const ORGANISATION_FORM_FIELDS = [
  { name: "name", label: "Organisation name", maxLength: 200, required: true },
  { name: "registeredName", label: "Registered name", maxLength: 200 },
  { name: "accountReference", label: "Account reference", maxLength: 50, required: true, pattern: "[A-Za-z0-9._-]+" },
  { name: "addressLine1", label: "Address line 1", maxLength: 200 },
  { name: "addressLine2", label: "Address line 2", maxLength: 200 },
  { name: "town", label: "Town / city", maxLength: 100 },
  { name: "postcode", label: "Postcode", maxLength: 20 },
  { name: "contactName", label: "Main contact", maxLength: 150 },
  { name: "contactEmail", label: "Contact email", type: "email", maxLength: 254 },
  { name: "contactPhone", label: "Contact phone", maxLength: 50 },
  { name: "startDate", label: "Start date", type: "date" },
  { name: "endDate", label: "End date", type: "date" },
  { name: "servicesPurchased", label: "Services purchased", type: "textarea", maxLength: 5000 },
  { name: "contractInfo", label: "Contract information", type: "textarea", maxLength: 5000 },
];

function App() {
  const [pathname, setPathname] = useState(() => normalizePath(window.location.pathname));
  const [publicAuthRoute, setPublicAuthRoute] = useState(() => readPublicAuthRoute());
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState(null);
  const [authStatus, setAuthStatus] = useState(() =>
    localStorage.getItem(TOKEN_KEY) ? "checking" : "signed-out",
  );
  const [authError, setAuthError] = useState("");
  const [loginNotice, setLoginNotice] = useState("");
  const [authAttempt, setAuthAttempt] = useState(0);
  const [mfaPendingToken, setMfaPendingToken] = useState("");
  const verifiedTokenRef = useRef(null);

  function navigateTo(nextPath, { replace = false } = {}) {
    const normalized = normalizePath(nextPath);
    const hasHash = Boolean(window.location.hash);
    if (normalizePath(window.location.pathname) === normalized && !hasHash) return;
    if (replace) {
      window.history.replaceState({}, "", normalized);
    } else {
      window.history.pushState({}, "", normalized);
    }
    setPathname(normalized);
    setPublicAuthRoute(readPublicAuthRoute());
  }

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      verifiedTokenRef.current = null;
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      setUser(null);
      setAuthStatus("signed-out");
      setLoginNotice(msg || "Your session expired. Please sign in again.");
      navigateTo("/", { replace: true });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    function syncLocation() {
      setPathname(normalizePath(window.location.pathname));
      setPublicAuthRoute(readPublicAuthRoute());
    }
    window.addEventListener("popstate", syncLocation);
    window.addEventListener("hashchange", syncLocation);
    return () => {
      window.removeEventListener("popstate", syncLocation);
      window.removeEventListener("hashchange", syncLocation);
    };
  }, []);

  useEffect(() => {
    if (publicAuthRoute) return undefined;
    if (pathname === "/accept-invite" || pathname === "/forgot-password" || pathname === "/reset-password") return undefined;
    if (!token) {
      verifiedTokenRef.current = null;
      setAuthStatus("signed-out");
      setUser(null);
      return undefined;
    }

    // Token came directly from /auth/login or /auth/mfa/verify, which already returns the full
    // describe(principal) session object. Skipping the immediate /auth/me re-check avoids unmounting
    // the dashboard and canceling its initial API calls right after sign-in.
    if (verifiedTokenRef.current === token && authAttempt === 0) {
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
  }, [authAttempt, publicAuthRoute, token]);

  if (publicAuthRoute?.route === "/accept-invite") {
    return (
      <AcceptInvitePage
        initialToken={publicAuthRoute.token}
        onGoToLogin={() => navigateTo("/")}
      />
    );
  }

  if (publicAuthRoute?.route === "/forgot-password") {
    return (
      <ForgotPasswordPage
        onGoToLogin={() => navigateTo("/")}
      />
    );
  }

  if (publicAuthRoute?.route === "/reset-password") {
    return (
      <ResetPasswordPage
        token={publicAuthRoute.token}
        onGoToLogin={() => navigateTo("/")}
        onGoToForgotPassword={() => navigateTo("/forgot-password")}
      />
    );
  }

  if (publicAuthRoute?.route === "/verify-certificate") {
    return (
      <VerifyCertificatePage
        code={publicAuthRoute.code}
        onGoToLogin={() => navigateTo("/")}
      />
    );
  }

  function completeSignIn(result) {
    verifiedTokenRef.current = result.token;
    localStorage.setItem(TOKEN_KEY, result.token);
    setToken(result.token);
    setUser(result.user);
    setAuthError("");
    setLoginNotice("");
    setAuthAttempt(0);
    setAuthStatus("signed-in");

    const userIsStaff = result.user?.userType === "staff";
    const userPerms = new Set(result.user?.permissions || []);
    const nav = buildNavigation(userIsStaff, userPerms);
    const landingPath = defaultRouteForUser(result.user, nav);
    const isAuthEntryPath =
      pathname === "/" ||
      pathname === "/learner/login" ||
      pathname === "/accept-invite" ||
      pathname === "/forgot-password" ||
      pathname === "/reset-password";

    if (isAuthEntryPath) {
      navigateTo(landingPath, { replace: true });
      return;
    }

    const deepLink = resolvePortalRoute(pathname, userIsStaff, userPerms);
    if (!deepLink || deepLink.page === "unauthorized") {
      navigateTo(landingPath, { replace: true });
    }
  }

  async function handleLogin(email, password) {
    const result = await apiRequest("/auth/login", {
      method: "POST",
      body: { email, password },
    });
    if (result?.mfaRequired && result?.mfaToken) {
      return {
        mfaRequired: true,
        mfaToken: result.mfaToken,
        expiresIn: result.expiresIn,
      };
    }
    if (!result?.token || !result?.user) {
      throw new Error("The server returned an invalid sign-in response.");
    }
    completeSignIn(result);
    return { mfaRequired: false };
  }

  async function handleVerifyMfa(mfaToken, code) {
    const result = await apiRequest("/auth/mfa/verify", {
      method: "POST",
      body: { mfaToken, code },
      skipUnauthorizedHook: true,
    });
    if (!result?.token || !result?.user) {
      throw new Error("The server returned an invalid verification response.");
    }
    completeSignIn(result);
  }

  async function refreshSession() {
    if (!token) return;
    const session = await apiRequest("/auth/me", { token });
    setUser(session);
  }

  function handleMfaDisabled() {
    verifiedTokenRef.current = null;
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setAuthStatus("signed-out");
    setLoginNotice("Two-factor authentication has been disabled. Please sign in again.");
    navigateTo("/", { replace: true });
  }

  async function handleLogout() {
    let notice = "";
    try {
      await apiRequest("/auth/logout", { method: "POST", token });
    } catch (error) {
      notice = `Could not confirm sign-out with the server: ${error.message}`;
    } finally {
      verifiedTokenRef.current = null;
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      setUser(null);
      setAuthStatus("signed-out");
      setLoginNotice(notice);
      navigateTo("/", { replace: true });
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
    const hashPath = (window.location.hash || "").startsWith("#/")
      ? normalizePath(window.location.hash.slice(1).split("?")[0])
      : "";
    const isLearnerEntry = pathname === "/learner/login" || hashPath === "/learner/login";
    return (
      <LoginPage
        isLearnerEntry={isLearnerEntry}
        onSwitchLoginEntry={() => navigateTo(isLearnerEntry ? "/" : "/learner/login")}
        onLogin={handleLogin}
        onVerifyMfa={handleVerifyMfa}
        onForgotPassword={() => navigateTo("/forgot-password")}
        notice={loginNotice}
        onDismissNotice={() => setLoginNotice("")}
      />
    );
  }

  return (
    <AuthProvider
      user={user}
      token={token}
      onLogout={handleLogout}
      onRefreshSession={refreshSession}
    >
      <Portal
        user={user}
        token={token}
        pathname={pathname}
        onNavigate={navigateTo}
        onRefreshSession={refreshSession}
        onMfaDisabled={handleMfaDisabled}
        onLogout={handleLogout}
      />
    </AuthProvider>
  );
}

function LoadingScreen({ message, action }) {
  return (
    <main className="loading-screen">
      <div className="loading-brand"><BrandLogo tone="dark" /></div>
      <div className="loading-indicator" />
      <p>{message}</p>
      {action}
    </main>
  );
}

function LoginPage({ isLearnerEntry = false, onSwitchLoginEntry, onLogin, onVerifyMfa, onForgotPassword, notice, onDismissNotice }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState(null);
  const [mfaCode, setMfaCode] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (submitting) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const outcome = await onLogin(trimmedEmail, password);
      if (outcome?.mfaRequired) {
        setMfaChallenge({ mfaToken: outcome.mfaToken, expiresIn: outcome.expiresIn });
        setMfaCode("");
        setPassword("");
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function quickLogin(account) {
    if (submitting) return;
    setEmail(account.email);
    setPassword(account.password);
    setSubmitting(true);
    setError("");
    try {
      const outcome = await onLogin(account.email, account.password);
      if (outcome?.mfaRequired) {
        setMfaChallenge({ mfaToken: outcome.mfaToken, expiresIn: outcome.expiresIn });
        setMfaCode("");
        setPassword("");
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitMfa(event) {
    event.preventDefault();
    if (submitting || !mfaChallenge) return;
    const trimmedCode = mfaCode.trim();
    if (trimmedCode.length < 6 || trimmedCode.length > 32) {
      setError("Enter a 6-digit authenticator code or a recovery code.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onVerifyMfa(mfaChallenge.mfaToken, trimmedCode);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  function exitMfa() {
    setMfaChallenge(null);
    setMfaCode("");
    setError("");
  }

  return (
    <main className="login-page">
      <section className="login-story">
        <BrandLogo tone="light" />
        <div className="story-copy">
          <span className="eyebrow eyebrow-light">A clearer path forward</span>
          <h1>Better work.<br />Together.</h1>
          <p>Your projects, progress and partnership with Beaumont — all in one place.</p>
        </div>
        <div className="story-footer">Practical expertise. Lasting impact.</div>
      </section>

      <section className="login-panel">
        <div className="login-form-wrap">
          <BrandLogo tone="dark" className="mobile-brand" />
          <span className="eyebrow">{mfaChallenge ? "TWO-FACTOR AUTHENTICATION" : (isLearnerEntry ? "LEARNER TRAINING PORTAL" : "WELCOME BACK")}</span>
          <h2>{mfaChallenge ? "Verify your identity" : (isLearnerEntry ? "Learner sign in" : "Sign in to your portal")}</h2>
          <p className="muted">
            {mfaChallenge
              ? "Enter the 6-digit code from your authenticator app or a recovery code."
              : (isLearnerEntry
                ? "Sign in with your learner account to access assigned courses and certificates."
                : "Use your Beaumont account to continue.")}
          </p>

          {notice && (
            <div className="notice" role="status">
              <span>{notice}</span>
              <button type="button" aria-label="Dismiss message" onClick={onDismissNotice}><CloseIcon size={15} /></button>
            </div>
          )}
          {error && <div className="alert alert-error" role="alert">{error}</div>}

          {mfaChallenge ? (
            <form className="login-form" onSubmit={submitMfa} noValidate>
              <label htmlFor="mfa-code">Verification or recovery code</label>
              <input
                id="mfa-code"
                type="text"
                autoComplete="one-time-code"
                placeholder="123456 or recovery code"
                maxLength={32}
                value={mfaCode}
                onChange={(event) => {
                  setMfaCode(event.target.value);
                  setError("");
                }}
                required
              />

              <button className="button button-primary login-button" disabled={submitting}>
                {submitting ? "Verifying…" : "Verify & sign in"}
                {!submitting && <ArrowRightIcon size={17} />}
              </button>

              <button
                type="button"
                className="button button-secondary invite-back-button"
                onClick={exitMfa}
                disabled={submitting}
              >
                Back to sign in
              </button>
            </form>
          ) : (
            <form className="login-form" onSubmit={submit} autoComplete="off" noValidate>
              <label htmlFor="email">Email address</label>
              <input
                id="email"
                type="email"
                autoComplete="off"
                placeholder="you@organisation.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />

              <div className="field-heading">
                <label htmlFor="password">Password</label>
                <button type="button" className="text-link-button" onClick={onForgotPassword}>
                  Forgot password?
                </button>
              </div>
              <div className="password-field">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>

              <button className="button button-primary login-button" disabled={submitting}>
                {submitting ? "Signing in…" : "Sign in"}
                {!submitting && <ArrowRightIcon size={17} />}
              </button>
            </form>
          )}

          <div className="login-help">
            <span className="help-dot" />
            <span>Need access? Contact your Beaumont account administrator.</span>
          </div>
          {!mfaChallenge && onSwitchLoginEntry && (
            <div style={{ marginTop: 10, textAlign: "center" }}>
              <button type="button" className="text-link-button" onClick={onSwitchLoginEntry}>
                {isLearnerEntry ? "Standard staff & client sign in" : "Learner portal sign in"}
              </button>
            </div>
          )}

          {!mfaChallenge && (import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === "true") && (
            <div className="demo-access">
              <div className="demo-access-header">
                <span className="eyebrow">DEMO ACCESS</span>
                <span className="demo-access-pass">Password: <code>DemoPassword123</code></span>
              </div>
              <div className="demo-access-grid">
                {DEMO_ACCOUNTS.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    className="demo-access-btn"
                    disabled={submitting}
                    onClick={() => quickLogin(account)}
                    title={account.email}
                    aria-label={`Sign in as ${account.label} (${account.role})`}
                  >
                    <strong>{account.label}</strong>
                    <span className={`demo-role-badge-${account.badge}`}>{account.role}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <footer className="login-copyright">© {new Date().getFullYear()} Beaumont. All rights reserved.</footer>
      </section>
    </main>
  );
}

function Portal({ user, token, pathname, onNavigate, onRefreshSession, onMfaDisabled, onLogout }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const mainRef = useRef(null);
  const permissions = useMemo(() => new Set(user.permissions || []), [user.permissions]);
  const isStaff = user.userType === "staff";
  const mfaLocked = Boolean(user.mfaEnrollmentRequired && !user.mfaEnabled);

  const fullNavigation = useMemo(() => buildNavigation(isStaff, permissions), [isStaff, permissions]);
  const navigation = mfaLocked
    ? [{ id: "security", path: "/security", title: "Security & MFA", code: "SC" }]
    : fullNavigation;
  const navGroups = useMemo(() => groupNavigationItems(navigation), [navigation]);

  const fallbackPath = mfaLocked ? "/security" : defaultRouteForUser(user, navigation);
  const rawResolved = resolvePortalRoute(pathname, isStaff, permissions);
  const resolvedRoute = mfaLocked
    ? (rawResolved?.page === "security" ? rawResolved : null)
    : rawResolved;

  useEffect(() => {
    if (!resolvedRoute) {
      onNavigate(fallbackPath, { replace: true });
    }
  }, [fallbackPath, onNavigate, resolvedRoute]);

  const activePage = resolvedRoute?.page || "";
  const currentPage =
    activePage === "security"
      ? { title: "Security & MFA" }
      : (navigation.find((item) => item.id === activePage) || navigation[0]);
  const canNotifications = permissions.has(isStaff ? "notification.read" : "client.notifications.read");

  useEffect(() => {
    if (!menuOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKey(event) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  function navigate(path) {
    onNavigate(path);
    setMenuOpen(false);
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (!resolvedRoute) {
    return <PageLoading />;
  }

  return (
    <div className={`portal ${sidebarCollapsed ? "portal-collapsed" : ""}`}>
      {menuOpen && <div className="mobile-nav-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="sidebar-top-row">
          <BrandLogo tone="light" compact subtitle="CONSULTING & TRAINING" />
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <PanelLeftOpenIcon size={16} /> : <PanelLeftCloseIcon size={16} />}
          </button>
        </div>

        <nav className="main-nav" aria-label="Main navigation">
          {navGroups.map((group) => (
            <div className="nav-group" key={group.key}>
              <div className="nav-group-label">{group.label}</div>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`nav-item ${activePage === item.id ? "nav-item-active" : ""}`}
                  onClick={() => navigate(item.path)}
                  title={sidebarCollapsed ? item.title : undefined}
                  aria-current={activePage === item.id ? "page" : undefined}
                >
                  {activePage === item.id && <span className="nav-current" aria-hidden="true" />}
                  <span className="nav-icon-wrap"><NavIcon id={item.id} code={item.code} /></span>
                  <span className="nav-item-label">{item.title}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-user">
            <Avatar name={user.fullName} />
            <div className="sidebar-user-copy">
              <strong>{user.fullName}</strong>
              <span>{label(user.staffRole || user.clientRole || user.userType)}</span>
            </div>
            <button
              type="button"
              className="sidebar-logout-icon-btn"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
            >
              <LogoutIcon size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="portal-main" ref={mainRef}>
        <header className="topbar">
          <button
            type="button"
            className="mobile-menu-button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <CloseIcon size={18} /> : <MenuIcon size={19} />}
          </button>
          <div className="breadcrumbs"><button type="button" className="breadcrumb-link" onClick={() => navigate(fallbackPath)}>Workspace</button><span className="breadcrumb-separator">/</span><strong>{activePage === "unauthorized" ? "Access restricted" : (currentPage?.title || "Workspace")}</strong></div>
          <div className="topbar-right">
            <div className="topbar-date">{new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" }).format(new Date())}</div>
            {canNotifications && <NotificationBell isStaff={isStaff} token={token} onOpen={() => navigate("/notifications")} />}
            <ProfileMenu user={user} onLogout={onLogout} />
          </div>
        </header>

        <div className="page-content">
          {user.mfaEnrollmentRequired && activePage !== "security" && (
            <div className="alert alert-error module-notice" role="alert">
              <span>MFA enrollment is required for staff accounts. Please complete setup under Security &amp; MFA.</span>
              <button type="button" className="button button-secondary button-small" onClick={() => navigate("/security")}>Open Security &amp; MFA</button>
            </div>
          )}
          {activePage === "unauthorized" && <UnauthorizedPanel onGoHome={() => navigate(fallbackPath)} />}
          {activePage === "dashboard" && isStaff && <Dashboard user={user} token={token} permissions={permissions} onNavigate={navigate} />}
          {activePage === "organisations" && (
            <OrganisationManagement
              token={token}
              screen={resolvedRoute.screen || { type: "list" }}
              onNavigate={onNavigate}
              canCreate={permissions.has("org.create")}
              canUpdate={permissions.has("org.update")}
              canArchive={permissions.has("org.archive")}
              canManageUsers={permissions.has("org.users.manage")}
              canAssignStaff={permissions.has("org.staff.assign")}
              canReadStaff={permissions.has("staff.read")}
            />
          )}
          {activePage === "staff" && (
            <StaffManagement
              token={token}
              currentUser={user}
              canManage={permissions.has("staff.manage")}
            />
          )}
          {activePage === "roles" && <RolesPermissionsPage token={token} />}
          {activePage === "organisation" && (
            <ClientOrganisationPage token={token} permissions={permissions} />
          )}
          {activePage === "projects" && (
            <ProjectsPage user={user} token={token} permissions={permissions} projectId={resolvedRoute.projectId} onNavigate={onNavigate} />
          )}
          {activePage === "deliverables" && (
            <DeliverablesPage user={user} token={token} permissions={permissions} deliverableId={resolvedRoute.deliverableId} onNavigate={onNavigate} />
          )}
          {activePage === "security" && (
            <MfaSecurityPage
              user={user}
              token={token}
              onMfaEnabled={onRefreshSession}
              onMfaDisabled={onMfaDisabled}
            />
          )}
          {activePage === "documents" && (
            <DocumentsPage user={user} token={token} permissions={permissions} documentId={resolvedRoute.documentId} onNavigate={onNavigate} />
          )}
          {activePage === "actions" && (
            <ActionsPage user={user} token={token} permissions={permissions} actionId={resolvedRoute.actionId} onNavigate={navigate} />
          )}
          {activePage === "meetings" && (
            <MeetingsPage user={user} token={token} permissions={permissions} meetingId={resolvedRoute.meetingId} onNavigate={navigate} />
          )}
          {activePage === "training" && (
            <TrainingPage
              user={user}
              token={token}
              permissions={permissions}
              sessionId={resolvedRoute.sessionId}
              courseId={resolvedRoute.courseId}
              lessonId={resolvedRoute.lessonId}
              quizId={resolvedRoute.quizId}
              builderMode={Boolean(resolvedRoute.builderMode)}
              onNavigate={navigate}
            />
          )}
          {activePage === "messages" && (
            <MessagesPage user={user} token={token} permissions={permissions} threadId={resolvedRoute.threadId} onNavigate={onNavigate} />
          )}
          {activePage === "notifications" && <NotificationsPage user={user} token={token} onNavigate={onNavigate} />}
          {activePage === "reports" && <ReportsPage user={user} token={token} permissions={permissions} />}
          {activePage === "support" && (
            <SupportPage user={user} token={token} permissions={permissions} requestId={resolvedRoute.requestId} onNavigate={navigate} />
          )}
          {activePage === "settings" && <SettingsPage user={user} token={token} permissions={permissions} />}
          {activePage === "audit" && <AuditLogsPage token={token} />}
        </div>
      </main>
    </div>
  );
}

function emptyOrganisationForm() {
  return {
    name: "",
    registeredName: "",
    accountReference: "",
    addressLine1: "",
    addressLine2: "",
    town: "",
    postcode: "",
    contactName: "",
    contactEmail: "",
    contactPhone: "",
    startDate: "",
    endDate: "",
    servicesPurchased: "",
    contractInfo: "",
    assignedConsultantId: "",
    status: "onboarding",
  };
}

function organisationFormValues(organisation) {
  const form = emptyOrganisationForm();
  for (const field of ORGANISATION_FORM_FIELDS) {
    const value = organisation[field.name];
    form[field.name] = value == null
      ? ""
      : field.type === "date"
        ? String(value).slice(0, 10)
        : String(value);
  }
  form.assignedConsultantId = organisation.assignedConsultantId || "";
  form.status = organisation.status;
  return form;
}

function validateOrganisationForm(form) {
  const errors = {};
  const name = form.name.trim();
  const accountReference = form.accountReference.trim();

  if (!name) errors.name = "Organisation name is required.";
  else if (name.length > 200) errors.name = "Use 200 characters or fewer.";

  if (!accountReference) errors.accountReference = "Account reference is required.";
  else if (accountReference.length > 50 || !/^[A-Za-z0-9._-]+$/.test(accountReference)) {
    errors.accountReference = "Use up to 50 letters, numbers, dots, dashes or underscores.";
  }

  if (form.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim())) {
    errors.contactEmail = "Enter a valid email address.";
  }

  if (form.startDate && form.endDate && form.endDate < form.startDate) {
    errors.endDate = "End date must be on or after the start date.";
  }

  if (!ORGANISATION_STATUSES.includes(form.status)) {
    errors.status = "Choose a valid organisation status.";
  }

  for (const field of ORGANISATION_FORM_FIELDS) {
    if (field.maxLength && form[field.name].length > field.maxLength) {
      errors[field.name] = `Use ${field.maxLength} characters or fewer.`;
    }
  }

  return errors;
}

function organisationPayload(form) {
  const nullableText = (value) => value.trim() || null;
  return {
    name: form.name.trim(),
    accountReference: form.accountReference.trim(),
    registeredName: nullableText(form.registeredName),
    addressLine1: nullableText(form.addressLine1),
    addressLine2: nullableText(form.addressLine2),
    town: nullableText(form.town),
    postcode: nullableText(form.postcode),
    contactName: nullableText(form.contactName),
    contactEmail: nullableText(form.contactEmail),
    contactPhone: nullableText(form.contactPhone),
    startDate: form.startDate || null,
    endDate: form.endDate || null,
    servicesPurchased: nullableText(form.servicesPurchased),
    contractInfo: nullableText(form.contractInfo),
    assignedConsultantId: form.assignedConsultantId || null,
    status: form.status,
  };
}

function OrganisationManagement({ token, screen, onNavigate, canCreate, canUpdate, canArchive, canManageUsers, canAssignStaff, canReadStaff }) {
  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState({ search: "", status: "" });
  const [page, setPage] = useState(1);
  const [reloadCount, setReloadCount] = useState(0);
  const [listState, setListState] = useState({ status: "loading", rows: [], meta: null, error: "" });
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");
  const [archivingId, setArchivingId] = useState("");

  useEffect(() => {
    if (screen.type !== "list") return undefined;

    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(ORGANISATION_PAGE_SIZE),
    });
    if (filters.search) query.set("search", filters.search);
    if (filters.status) query.set("status", filters.status);

    setListState((current) => ({ ...current, status: "loading", error: "" }));
    apiRequest(`/admin/organisations?${query.toString()}`, { token, signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result?.data) || !result?.meta) {
          throw new Error("The server returned an unexpected organisation list response.");
        }
        setListState({ status: "ready", rows: result.data, meta: result.meta, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setListState((current) => ({ ...current, status: "error", error: error.message }));
        }
      });

    return () => controller.abort();
  }, [filters.search, filters.status, page, reloadCount, screen.type, token]);

  function applySearch(event) {
    event.preventDefault();
    setFilters((current) => ({ ...current, search: searchText.trim() }));
    setPage(1);
    setNotice("");
  }

  function clearSearch() {
    setSearchText("");
    setFilters((current) => ({ ...current, search: "" }));
    setPage(1);
    setNotice("");
  }

  function handleSaved(action) {
    onNavigate("/organisations");
    setPage(1);
    setReloadCount((count) => count + 1);
    setNotice(`Organisation ${action} successfully.`);
    setActionError("");
  }

  async function handleArchive(organisation) {
    if (!window.confirm(`Archive "${organisation.name}"? Its client users will no longer be able to sign in.`)) {
      return;
    }
    setArchivingId(organisation.id);
    setActionError("");
    setNotice("");
    try {
      await apiRequest(`/admin/organisations/${encodeURIComponent(organisation.id)}/archive`, {
        token,
        method: "POST",
      });
      setNotice(`Organisation "${organisation.name}" archived.`);
      setReloadCount((count) => count + 1);
    } catch (error) {
      setActionError(error.message);
    } finally {
      setArchivingId("");
    }
  }

  if (screen.type === "detail") {
    return (
      <OrganisationDetail
        key={screen.id}
        id={screen.id}
        token={token}
        canUpdate={canUpdate}
        canManageUsers={canManageUsers}
        canAssignStaff={canAssignStaff}
        canReadStaff={canReadStaff}
        onBack={() => onNavigate("/organisations")}
        onEdit={() => onNavigate(`/organisations/${encodeURIComponent(screen.id)}/edit`)}
      />
    );
  }

  if (screen.type === "form") {
    return (
      <OrganisationForm
        key={`${screen.mode}-${screen.id || "new"}`}
        token={token}
        mode={screen.mode}
        id={screen.id}
        canReadStaff={canReadStaff}
        onCancel={() => onNavigate(screen.id ? `/organisations/${encodeURIComponent(screen.id)}` : "/organisations")}
        onSaved={() => handleSaved(screen.mode === "create" ? "created" : "updated")}
      />
    );
  }

  const meta = listState.meta;
  const total = Number(meta?.total || 0);
  const pageSize = Number(meta?.pageSize || ORGANISATION_PAGE_SIZE);
  const currentPage = Number(meta?.page || page);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const firstItem = total === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const lastItem = Math.min(currentPage * pageSize, total);

  return (
    <>
      <PageHeading
        eyebrow="ADMINISTRATION"
        title="Organisations"
        subtitle="Search and manage organisations in your Beaumont workspace."
      />

      <div className="organisation-toolbar">
        <form className="organisation-search" role="search" onSubmit={applySearch}>
          <label className="visually-hidden" htmlFor="organisation-search">Search organisations</label>
          <input
            id="organisation-search"
            className="organisation-control"
            type="search"
            value={searchText}
            maxLength={100}
            placeholder="Search name or account reference"
            onChange={(event) => setSearchText(event.target.value)}
          />
          <button className="button button-secondary" type="submit">Search</button>
          {(searchText || filters.search) && (
            <button className="button button-secondary" type="button" onClick={clearSearch}>Clear</button>
          )}
        </form>

        <div className="organisation-toolbar-actions">
          <label className="visually-hidden" htmlFor="organisation-status-filter">Filter by status</label>
          <select
            id="organisation-status-filter"
            className="organisation-control"
            value={filters.status}
            onChange={(event) => {
              setFilters((current) => ({ ...current, status: event.target.value }));
              setPage(1);
              setNotice("");
            }}
          >
            <option value="">All statuses</option>
            {ORGANISATION_STATUSES.map((status) => (
              <option key={status} value={status}>{label(status)}</option>
            ))}
          </select>
          {canCreate && (
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                setNotice("");
                onNavigate("/organisations/new");
              }}
            >
              Create organisation
            </button>
          )}
        </div>
      </div>

      {actionError && <div className="alert alert-error organisation-notice" role="alert">{actionError}</div>}
      {notice && <div className="notice organisation-notice" role="status">{notice}</div>}

      <section className="panel table-panel">
        {listState.status === "loading" && <PageLoading compact />}
        {listState.status === "error" && (
          <ErrorPanel message={listState.error} onRetry={() => setReloadCount((count) => count + 1)} />
        )}
        {listState.status === "ready" && (listState.rows.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Organisation</th>
                    <th scope="col">Account reference</th>
                    <th scope="col">Main contact</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="table-actions-head">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {listState.rows.map((organisation) => (
                    <tr key={organisation.id}>
                      <td className="cell-strong">{organisation.name}</td>
                      <td>{organisation.accountReference}</td>
                      <td>{organisation.contactName || "—"}</td>
                      <td>
                        <span className={`status-pill status-${organisation.status}`}>
                          {label(organisation.status)}
                        </span>
                      </td>
                      <td>
                        <div className="organisation-row-actions">
                          <button
                            className="icon-action-btn icon-action-view"
                            type="button"
                            aria-label={`View ${organisation.name}`}
                            title="View"
                            onClick={() => onNavigate(`/organisations/${encodeURIComponent(organisation.id)}`)}
                          >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          </button>
                          {canUpdate && (
                            <button
                              className="icon-action-btn icon-action-edit"
                              type="button"
                              aria-label={`Edit ${organisation.name}`}
                              title="Edit"
                              onClick={() => onNavigate(`/organisations/${encodeURIComponent(organisation.id)}/edit`)}
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                              </svg>
                            </button>
                          )}
                          {canArchive && (
                            <button
                              className="icon-action-btn icon-action-danger"
                              type="button"
                              disabled={organisation.status === "archived" || archivingId === organisation.id}
                              aria-label={organisation.status === "archived" ? `${organisation.name} is archived` : `Archive ${organisation.name}`}
                              title={organisation.status === "archived" ? "Already archived" : "Archive / Delete"}
                              onClick={() => handleArchive(organisation)}
                            >
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M3 6h18" />
                                <path d="M8 6V4h8v2" />
                                <path d="M19 6l-1 14H6L5 6" />
                                <path d="M10 11v6" />
                                <path d="M14 11v6" />
                              </svg>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="organisation-pagination">
              <span>Showing {firstItem}–{lastItem} of {total}</span>
              <div className="organisation-pagination-actions">
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={currentPage <= 1 || listState.status === "loading"}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                >
                  Previous
                </button>
                <span>Page {currentPage} of {pageCount}</span>
                <button
                  className="button button-secondary button-small"
                  type="button"
                  disabled={currentPage >= pageCount || listState.status === "loading"}
                  onClick={() => setPage((value) => Math.min(pageCount, value + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        ) : <EmptyState
          title={filters.search || filters.status ? "No matching organisations" : "No organisations yet"}
          detail={filters.search || filters.status ? "Try a different search or status filter." : "Organisations will appear here when they are created."}
        />)}
      </section>
    </>
  );
}

function OrganisationDetail({ id, token, canUpdate, canManageUsers, canAssignStaff, canReadStaff, onBack, onEdit }) {
  const [state, setState] = useState({ status: "loading", data: null, error: "" });
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: "loading", data: null, error: "" });
    apiRequest(`/admin/organisations/${encodeURIComponent(id)}`, { token, signal: controller.signal })
      .then((result) => {
        if (!result?.data || result.data.id !== id) {
          throw new Error("The server returned an unexpected organisation detail response.");
        }
        setState({ status: "ready", data: result.data, error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", data: null, error: error.message });
        }
      });

    return () => controller.abort();
  }, [id, retryCount, token]);

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") {
    return (
      <>
        <PageHeading eyebrow="ORGANISATION DETAILS" title="Organisation details" subtitle="Could not load this organisation." />
        <ErrorPanel message={state.error} onRetry={() => setRetryCount((count) => count + 1)} />
        <button className="button button-secondary" type="button" onClick={onBack}>Back to organisations</button>
      </>
    );
  }

  const organisation = state.data;
  const fields = [
    ["Registered name", organisation.registeredName],
    ["Account reference", organisation.accountReference],
    ["Status", label(organisation.status)],
    ["Address line 1", organisation.addressLine1],
    ["Address line 2", organisation.addressLine2],
    ["Town / city", organisation.town],
    ["Postcode", organisation.postcode],
    ["Main contact", organisation.contactName],
    ["Contact email", organisation.contactEmail],
    ["Contact phone", organisation.contactPhone],
    ["Start date", formatDate(organisation.startDate)],
    ["End date", formatDate(organisation.endDate)],
    ["Services purchased", organisation.servicesPurchased],
    ["Contract information", organisation.contractInfo],
  ];

  return (
    <>
      <PageHeading eyebrow="ORGANISATION DETAILS" title={organisation.name} subtitle="Organisation profile and contact information." />
      <section className="panel organisation-detail-panel">
        <div className="organisation-detail-actions">
          <button className="button button-secondary" type="button" onClick={onBack}>Back to organisations</button>
          {canUpdate && <button className="button button-primary" type="button" onClick={onEdit}>Edit organisation</button>}
        </div>
        <OrganisationLogoCard
          organisation={organisation}
          token={token}
          canUpdate={canUpdate}
          onUpdated={(updated) => setState((current) => ({ ...current, data: updated }))}
        />
        <dl className="organisation-detail-grid">
          {fields.map(([title, value]) => (
            <div className="organisation-detail-field" key={title}>
              <dt>{title}</dt>
              <dd>{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </section>

      <OrganisationUsersSection
        orgId={organisation.id}
        token={token}
        canManageUsers={canManageUsers}
      />

      <StaffAssignmentsSection
        orgId={organisation.id}
        leadConsultantId={organisation.assignedConsultantId}
        token={token}
        canAssignStaff={canAssignStaff}
        canReadStaff={canReadStaff}
      />
    </>
  );
}

function OrganisationForm({ token, mode, id, canReadStaff, onCancel, onSaved }) {
  const [form, setForm] = useState(emptyOrganisationForm);
  const [staffOptions, setStaffOptions] = useState([]);
  const [originalStatus, setOriginalStatus] = useState("");
  const [loadState, setLoadState] = useState({ status: mode === "edit" ? "loading" : "ready", error: "" });
  const [loadRetryCount, setLoadRetryCount] = useState(0);
  const [submitError, setSubmitError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!canReadStaff) return undefined;
    const controller = new AbortController();
    apiRequest("/admin/staff", { token, signal: controller.signal })
      .then((result) => {
        if (Array.isArray(result?.data)) {
          setStaffOptions(result.data.filter((u) => u.status === "active"));
        }
      })
      .catch(() => {
        // Non-fatal: dropdown remains optional if staff list fails to load.
      });
    return () => controller.abort();
  }, [canReadStaff, token]);

  useEffect(() => {
    if (mode !== "edit") {
      setForm(emptyOrganisationForm());
      setOriginalStatus("");
      setLoadState({ status: "ready", error: "" });
      return undefined;
    }

    const controller = new AbortController();
    setLoadState({ status: "loading", error: "" });
    apiRequest(`/admin/organisations/${encodeURIComponent(id)}`, { token, signal: controller.signal })
      .then((result) => {
        if (!result?.data || result.data.id !== id) {
          throw new Error("The server returned an unexpected organisation detail response.");
        }
        setForm(organisationFormValues(result.data));
        setOriginalStatus(result.data.status);
        setLoadState({ status: "ready", error: "" });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadState({ status: "error", error: error.message });
      });

    return () => controller.abort();
  }, [id, loadRetryCount, mode, token]);

  function changeField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: "" }));
    setSubmitError("");
  }

  async function submit(event) {
    event.preventDefault();
    const errors = validateOrganisationForm(form);
    setFieldErrors(errors);
    setSubmitError("");
    if (Object.keys(errors).length) return;
    if (form.status === "archived" && originalStatus !== "archived"
      && !window.confirm("Archiving this organisation will prevent its client users from signing in. Continue?")) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiRequest(
        mode === "create" ? "/admin/organisations" : `/admin/organisations/${encodeURIComponent(id)}`,
        {
          token,
          method: mode === "create" ? "POST" : "PATCH",
          body: organisationPayload(form),
        },
      );
      if (!result?.data?.id) {
        throw new Error("The server returned an unexpected save response.");
      }
      onSaved();
    } catch (error) {
      const serverErrors = {};
      for (const detail of Array.isArray(error.details) ? error.details : []) {
        const fieldName = detail.field?.replace(/^body\./, "");
        if (ORGANISATION_FORM_FIELDS.some((field) => field.name === fieldName) || fieldName === "status" || fieldName === "assignedConsultantId") {
          serverErrors[fieldName] = detail.message;
        }
      }
      setFieldErrors((current) => ({ ...current, ...serverErrors }));
      setSubmitError(error.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (loadState.status === "loading") return <PageLoading />;
  if (loadState.status === "error") {
    return (
      <>
        <PageHeading eyebrow="ORGANISATION" title="Edit organisation" subtitle="Could not load this organisation." />
        <ErrorPanel message={loadState.error} onRetry={() => setLoadRetryCount((count) => count + 1)} />
        <button className="button button-secondary" type="button" onClick={onCancel}>Cancel</button>
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="ORGANISATION MANAGEMENT"
        title={mode === "create" ? "Create organisation" : "Edit organisation"}
        subtitle={mode === "create" ? "Add an organisation to your Beaumont workspace." : "Update organisation details."}
      />
      {submitError && <div className="alert alert-error organisation-form-error" role="alert">{submitError}</div>}
      <form className="panel organisation-form" onSubmit={submit} noValidate>
        <div className="organisation-form-grid">
          {ORGANISATION_FORM_FIELDS.map((field) => {
            const fieldId = `organisation-${field.name}`;
            const errorId = `${fieldId}-error`;
            const commonProps = {
              id: fieldId,
              name: field.name,
              value: form[field.name],
              maxLength: field.maxLength,
              required: Boolean(field.required),
              "aria-invalid": Boolean(fieldErrors[field.name]),
              "aria-describedby": fieldErrors[field.name] ? errorId : undefined,
              onChange: (event) => changeField(field.name, event.target.value),
            };

            return (
              <div className={`organisation-form-field ${field.type === "textarea" ? "organisation-form-field-wide" : ""}`} key={field.name}>
                <label htmlFor={fieldId}>{field.label}{field.required && <span aria-hidden="true"> *</span>}</label>
                {field.type === "textarea" ? (
                  <textarea className="organisation-control organisation-textarea" {...commonProps} rows={3} />
                ) : (
                  <input
                    className="organisation-control"
                    type={field.type || "text"}
                    pattern={field.pattern}
                    title={field.pattern ? "Use letters, numbers, dots, dashes or underscores only." : undefined}
                    {...commonProps}
                  />
                )}
                {fieldErrors[field.name] && <span className="organisation-field-error" id={errorId}>{fieldErrors[field.name]}</span>}
              </div>
            );
          })}

          <div className="organisation-form-field">
            <label htmlFor="organisation-status">Status</label>
            <select
              id="organisation-status"
              className="organisation-control"
              value={form.status}
              aria-invalid={Boolean(fieldErrors.status)}
              aria-describedby={fieldErrors.status ? "organisation-status-error" : undefined}
              onChange={(event) => changeField("status", event.target.value)}
            >
              {ORGANISATION_STATUSES.map((status) => (
                <option key={status} value={status}>{label(status)}</option>
              ))}
            </select>
            {fieldErrors.status && <span className="organisation-field-error" id="organisation-status-error">{fieldErrors.status}</span>}
          </div>

          {canReadStaff && (
            <div className="organisation-form-field">
              <label htmlFor="organisation-assignedConsultantId">Lead consultant</label>
              <select
                id="organisation-assignedConsultantId"
                className="organisation-control"
                value={form.assignedConsultantId}
                aria-invalid={Boolean(fieldErrors.assignedConsultantId)}
                aria-describedby={fieldErrors.assignedConsultantId ? "organisation-assignedConsultantId-error" : undefined}
                onChange={(event) => changeField("assignedConsultantId", event.target.value)}
              >
                <option value="">Unassigned</option>
                {staffOptions.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.fullName} ({label(member.staffRole)})
                  </option>
                ))}
              </select>
              {fieldErrors.assignedConsultantId && (
                <span className="organisation-field-error" id="organisation-assignedConsultantId-error">
                  {fieldErrors.assignedConsultantId}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="organisation-form-actions">
          <button className="button button-secondary" type="button" onClick={onCancel} disabled={submitting}>Cancel</button>
          <button className="button button-primary" type="submit" disabled={submitting}>
            {submitting ? "Saving…" : mode === "create" ? "Create organisation" : "Save changes"}
          </button>
        </div>
      </form>
    </>
  );
}

function ProfileMenu({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function handleOutsideClick(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpen(false);
      }
    }
    function handleEscape(event) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open]);

  return (
    <div className="profile-menu-wrap" ref={menuRef}>
      <button
        type="button"
        className="profile-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        title={user.fullName}
      >
        <Avatar name={user.fullName} small />
      </button>
      {open && (
        <div className="profile-dropdown" role="menu">
          <div className="profile-dropdown-header">
            <strong>{user.fullName}</strong>
            <span>{user.email}</span>
            <span className="profile-role-tag">
              {label(user.staffRole || user.clientRole || user.userType)}
              {user.organisation?.name ? ` · ${user.organisation.name}` : ""}
            </span>
          </div>
          <button
            type="button"
            className="profile-logout-item"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function NavIcon({ id, code }) {
  const props = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.75",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  switch (id) {
    case "dashboard":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "organisations":
    case "organisation":
      return (
        <svg {...props}>
          <path d="M3 21h18" />
          <path d="M5 21V7l7-4 7 4v14" />
          <path d="M9 10h2" />
          <path d="M13 10h2" />
          <path d="M9 14h2" />
          <path d="M13 14h2" />
        </svg>
      );
    case "staff":
      return (
        <svg {...props}>
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "roles":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "projects":
      return (
        <svg {...props}>
          <path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7-4H4a2 2 0 0 0-2 2Z" />
          <path d="M8 12h8" />
          <path d="M8 16h5" />
        </svg>
      );
    case "deliverables":
      return (
        <svg {...props}>
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case "documents":
      return (
        <svg {...props}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6" />
          <path d="M8 13h8" />
          <path d="M8 17h6" />
        </svg>
      );
    case "actions":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "meetings":
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4" />
          <path d="M8 2v4" />
          <path d="M3 10h18" />
        </svg>
      );
    case "training":
      return (
        <svg {...props}>
          <path d="m22 10-10-5-10 5 10 5 10-5Z" />
          <path d="M6 12v5c0 2 3 3 6 3s6-1 6-3v-5" />
        </svg>
      );
    case "messages":
      return (
        <svg {...props}>
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
        </svg>
      );
    case "notifications":
      return (
        <svg {...props}>
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
      );
    case "reports":
      return (
        <svg {...props}>
          <path d="M3 3v18h18" />
          <path d="M7 16v-4" />
          <path d="M12 16V8" />
          <path d="M17 16v-6" />
        </svg>
      );
    case "support":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <path d="M12 17h.01" />
        </svg>
      );
    case "settings":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.79 1 1.51 1H21a2 2 0 0 1 0 4h-.09c-.72 0-1.25.4-1.51 1Z" />
        </svg>
      );
    case "audit":
      return (
        <svg {...props}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
          <path d="M9 12h6" />
          <path d="M9 16h4" />
        </svg>
      );
    case "security":
      return (
        <svg {...props}>
          <rect x="3" y="11" width="18" height="11" rx="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      );
    default:
      return code;
  }
}

function Avatar({ name, small = false }) {
  return <span className={`avatar ${small ? "avatar-small" : ""}`} aria-hidden="true">{initials(name)}</span>;
}

function Dashboard({ user, token, permissions, onNavigate }) {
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
    ? <StaffDashboard user={user} data={state.data} permissions={permissions} onNavigate={onNavigate} />
    : <ClientDashboard user={user} data={state.data} permissions={permissions} onNavigate={onNavigate} />;
}

function QuickActions({ actions }) {
  if (!actions.length) return null;
  return (
    <div className="quick-actions-row" role="navigation" aria-label="Quick actions">
      {actions.map((action) => (
        <button
          key={action.path}
          type="button"
          className="button button-secondary button-small quick-action-btn"
          onClick={action.onClick}
        >
          <span>{action.label}</span>
          <ArrowRightIcon size={14} />
        </button>
      ))}
    </div>
  );
}

function StaffDashboard({ user, data, permissions, onNavigate }) {
  const roleLabel = label(user.staffRole || "staff");
  const stats = [];

  if (data.clients !== null && data.clients !== undefined) {
    stats.push({ label: "Organisations", value: data.clients.total ?? 0, note: `${data.clients.active ?? 0} active`, tone: "blue" });
  }
  if (data.projects !== null && data.projects !== undefined) {
    stats.push({ label: "Active projects", value: data.projects.active ?? 0, note: `${data.projects.nearingCompletion ?? 0} nearing completion`, tone: "violet" });
  }
  if (data.deliverables !== null && data.deliverables !== undefined) {
    stats.push({ label: "Overdue deliverables", value: data.deliverables.overdue ?? 0, note: "Needs attention", tone: "amber" });
    stats.push({ label: "Awaiting client review", value: data.deliverables.awaitingClientFeedback ?? 0, note: `${data.deliverables.amendmentsRequired ?? 0} need amendments`, tone: "green" });
  }
  if (data.documents !== null && data.documents !== undefined) {
    stats.push({ label: "Documents awaiting review", value: data.documents.awaitingReview ?? 0, note: "Shared review queue", tone: "violet" });
  }
  if (data.actions !== null && data.actions !== undefined) {
    stats.push({ label: "Open actions", value: data.actions.outstanding ?? 0, note: `${data.actions.overdue ?? 0} overdue`, tone: "amber" });
  }
  if (data.meetings !== null && data.meetings !== undefined) {
    stats.push({ label: "Upcoming meetings", value: data.meetings.upcoming ?? 0, note: "Scheduled ahead", tone: "blue" });
  }
  if (data.training !== null && data.training !== undefined) {
    stats.push({ label: "Training bookings", value: data.training.bookings ?? 0, note: `${data.training.attended ?? 0} attended · ${data.training.certificatesIssued ?? 0} certificates`, tone: "green" });
  }

  const quickActions = [
    permissions?.has("org.read") && { label: "Organisations", path: "/organisations", onClick: () => onNavigate("/organisations") },
    permissions?.has("project.read") && { label: "Projects", path: "/projects", onClick: () => onNavigate("/projects") },
    permissions?.has("deliverable.read") && { label: "Deliverables", path: "/deliverables", onClick: () => onNavigate("/deliverables") },
    permissions?.has("document.read") && { label: "Documents", path: "/documents", onClick: () => onNavigate("/documents") },
    permissions?.has("training.session.read") && { label: "Training", path: "/training", onClick: () => onNavigate("/training") },
    permissions?.has("staff.manage") && { label: "Roles & permissions", path: "/roles-permissions", onClick: () => onNavigate("/roles-permissions") },
  ].filter(Boolean);

  return (
    <>
      <PageHeading
        eyebrow={`STAFF WORKSPACE · ${roleLabel.toUpperCase()}`}
        title={`Good to see you, ${user.fullName.split(" ")[0]}.`}
        subtitle={
          user.staffRole === "trainer"
            ? "Your training sessions, attendance, certificates and documents at a glance."
            : "Here’s a live overview of the organisations and work in your scope."
        }
      />
      <QuickActions actions={quickActions} />
      {stats.length > 0 && <StatGrid stats={stats} />}
      <div className={`dashboard-grid ${data.pendingModules?.length ? "" : "dashboard-grid-single"}`}>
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

function ClientDashboard({ user, data, permissions, onNavigate }) {
  const roleLabel = label(user.clientRole || "client");
  const stats = [];

  if (data.activeProjects !== null && data.activeProjects !== undefined) {
    stats.push({ label: "Active projects", value: data.activeProjects.length, note: data.organisation?.name || "Your organisation", tone: "blue" });
  }
  if (data.deliverablesAwaitingYourReview !== null && data.deliverablesAwaitingYourReview !== undefined) {
    stats.push({ label: "Ready for your review", value: data.deliverablesAwaitingYourReview.length, note: "Deliverables awaiting feedback", tone: "violet" });
  }
  if (data.upcomingDeadlines !== null && data.upcomingDeadlines !== undefined) {
    stats.push({ label: "Upcoming deadlines", value: data.upcomingDeadlines.length, note: `Next ${data.upcomingDeadlinesDays ?? 30} days`, tone: "amber" });
  }
  if (data.documents !== null && data.documents !== undefined) {
    stats.push({ label: "Documents awaiting review", value: data.documents.awaitingReview ?? 0, note: "Shared with your team", tone: "violet" });
  }
  if (data.actions !== null && data.actions !== undefined) {
    stats.push({ label: "Open actions", value: data.actions.outstanding ?? 0, note: `${data.actions.overdue ?? 0} overdue`, tone: "amber" });
  }
  if (data.meetings !== null && data.meetings !== undefined) {
    stats.push({ label: "Upcoming meetings", value: data.meetings.upcoming ?? 0, note: "Scheduled sessions", tone: "blue" });
  }
  if (data.training !== null && data.training !== undefined) {
    stats.push({ label: "Training bookings", value: data.training.bookings ?? 0, note: `${data.training.attended ?? 0} attended · ${data.training.certificatesIssued ?? 0} certificates`, tone: "green" });
  }

  const quickActions = [
    permissions?.has("client.projects.read") && { label: "View projects", path: "/projects", onClick: () => onNavigate("/projects") },
    permissions?.has("client.deliverables.read") && { label: "Review deliverables", path: "/deliverables", onClick: () => onNavigate("/deliverables") },
    permissions?.has("client.documents.read") && { label: "Documents", path: "/documents", onClick: () => onNavigate("/documents") },
    permissions?.has("client.training.read") && { label: "Training", path: "/training", onClick: () => onNavigate("/training") },
    permissions?.has("client.messages.read") && { label: "Messages", path: "/messages", onClick: () => onNavigate("/messages") },
  ].filter(Boolean);

  const hasProjects = data.activeProjects !== null && data.activeProjects !== undefined;
  const hasReview = data.deliverablesAwaitingYourReview !== null && data.deliverablesAwaitingYourReview !== undefined;
  const hasDeadlines = Array.isArray(data.upcomingDeadlines) && data.upcomingDeadlines.length > 0;

  return (
    <>
      <PageHeading
        eyebrow={`${data.organisation?.name || "CLIENT WORKSPACE"} · ${roleLabel.toUpperCase()}`}
        title={`Welcome, ${data.welcomeName || user.fullName.split(" ")[0]}.`}
        subtitle={
          user.clientRole === "client_learner"
            ? "Your training sessions, attendance and earned certificates at a glance."
            : user.clientRole === "client_training_coordinator"
              ? "Your training sessions, attendance, certificates and shared documents at a glance."
              : "Your projects, deliverables and next steps at a glance."
        }
      />
      <QuickActions actions={quickActions} />
      {stats.length > 0 && <StatGrid stats={stats} />}
      {(hasProjects || hasReview) && (
        <div className={`dashboard-grid ${(hasProjects && hasReview) ? "" : "dashboard-grid-single"}`}>
          {hasProjects && (
            <section className="panel project-panel">
              <PanelHeading title="Your active projects" subtitle="A snapshot of work currently underway." />
              {data.activeProjects.length ? (
                <div className="client-project-list">
                  {data.activeProjects.map((project) => (
                    <button
                      type="button"
                      className="client-project client-project-btn"
                      key={project.id}
                      onClick={() => onNavigate(`/projects/${encodeURIComponent(project.id)}`)}
                    >
                      <div className="project-title-line">
                        <div><strong>{project.title}</strong><span>{label(project.status)}</span></div>
                        <span className="project-percent">{project.progressPercent ?? 0}%</span>
                      </div>
                      <ProgressBar value={project.progressPercent} />
                      <div className="project-foot"><span>Expected completion</span><strong>{formatDate(project.expectedCompletionDate)}</strong></div>
                    </button>
                  ))}
                </div>
              ) : <EmptyState title="No active projects" detail="Your project updates will show here." />}
            </section>
          )}
          {hasReview && (
            <section className="panel review-panel">
              <PanelHeading title="Ready for your review" subtitle="Deliverables waiting for your feedback." />
              {data.deliverablesAwaitingYourReview.length ? (
                <div className="compact-list">
                  {data.deliverablesAwaitingYourReview.slice(0, 5).map((item) => (
                    <button
                      type="button"
                      className="compact-row compact-row-btn"
                      key={item.id}
                      onClick={() => onNavigate(`/deliverables/${encodeURIComponent(item.id)}`)}
                    >
                      <span className="file-mark" aria-hidden="true"><FileTextIcon size={16} /></span>
                      <div><strong>{item.title}</strong><span>{item.projectTitle || "Project"}</span></div>
                      <span className="status-pill status-review">{label(item.status)}</span>
                    </button>
                  ))}
                </div>
              ) : <EmptyState title="Nothing to review" detail="We’ll let you know when a deliverable is ready." />}
            </section>
          )}
          <PendingModules modules={data.pendingModules} />
        </div>
      )}
      {hasDeadlines && (
        <section className="panel module-panel dashboard-deadlines-panel">
          <PanelHeading title="Upcoming deadlines" subtitle={`Deliverables due in the next ${data.upcomingDeadlinesDays ?? 30} days.`} />
          <div className="compact-list">
            {data.upcomingDeadlines.slice(0, 6).map((item) => (
              <button
                type="button"
                className="compact-row compact-row-btn"
                key={item.id}
                onClick={() => onNavigate(`/deliverables/${encodeURIComponent(item.id)}`)}
              >
                <span className="file-mark" aria-hidden="true"><FileTextIcon size={16} /></span>
                <div><strong>{item.title}</strong><span>{item.projectTitle || "Project"} · Due {formatDate(item.dueDate)}</span></div>
                <span className={`status-pill status-${item.status}`}>{label(item.status)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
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
        <OrganisationLogoAvatar
          token={token}
          logoPath="/client/organisation/logo"
          logoDocumentId={organisation.logoDocumentId}
          name={organisation.name}
        />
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
          <div className="stat-card-top">
            <span className="stat-label">{stat.label}</span>
            <div className={`stat-icon stat-icon-${stat.tone}`} aria-hidden="true">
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

function PanelHeading({ title, subtitle }) {
  return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div></div>;
}

function PendingModules({ modules = [] }) {
  if (!modules.length) return null;
  return (
    <section className="panel pending-panel">
      <PanelHeading title="Coming soon" subtitle="More tools are being prepared for your workspace." />
      <div className="pending-list">
        {modules.map((module) => (
          <div className="pending-item" key={module}>
            <span className="pending-check" aria-hidden="true"><SparkleIcon size={14} /></span>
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
  return <div className="empty-state"><span className="empty-mark" aria-hidden="true"><InboxEmptyIcon size={20} /></span><strong>{title}</strong><p>{detail}</p></div>;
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
