import { createContext, useContext, useMemo } from "react";
import { UnauthorizedPanel } from "../components/SharedUI";

const AuthContext = createContext(null);

/**
 * Reusable authentication context boundary for upcoming D2-MP2+ modules.
 * Holds only backend-verified user DTO & in-memory session callbacks —
 * never persists passwords, MFA tokens, or secrets in browser storage.
 */
export function AuthProvider({ user, token, onLogout, onRefreshSession, children }) {
  const permissions = useMemo(() => new Set(user?.permissions || []), [user?.permissions]);

  const value = useMemo(() => ({
    user: user || null,
    token: token || "",
    isAuthenticated: Boolean(user && token),
    isStaff: user?.userType === "staff",
    isClient: user?.userType === "client",
    permissions,
    hasPermission: (perm) => permissions.has(perm),
    hasAnyPermission: (list = []) => list.some((perm) => permissions.has(perm)),
    logout: onLogout,
    refreshSession: onRefreshSession,
  }), [onLogout, onRefreshSession, permissions, token, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}

/**
 * Declarative permission guard wrapper (UI usability only — backend enforces all access).
 */
export function ProtectedRoute({ permission, anyOf, onGoHome, children }) {
  const { hasPermission, hasAnyPermission } = useAuth();
  const allowed = permission
    ? hasPermission(permission)
    : (Array.isArray(anyOf) && anyOf.length ? hasAnyPermission(anyOf) : true);

  if (!allowed) {
    return <UnauthorizedPanel onGoHome={onGoHome} />;
  }
  return children;
}
