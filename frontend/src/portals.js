/**
 * Three-portal experience boundaries for Beaumont Consulting & Training (D2-MP1).
 *
 * Strictly aligned to actual backend roles defined in:
 *   docs/consulting-portal/ROLE_PERMISSIONS.md
 *   backend/src/core/middleware/authorize.js
 *
 * Does NOT invent backend roles or endpoints. Future learner-portal capabilities
 * require Developer 1 to define the dedicated backend role/contract first.
 */

export const PORTAL_EXPERIENCES = Object.freeze({
  CONSULTING: "consulting",
  LEARNER: "learner",
  MANAGER: "manager",
});

export const PORTAL_METADATA = Object.freeze({
  [PORTAL_EXPERIENCES.CONSULTING]: Object.freeze({
    id: PORTAL_EXPERIENCES.CONSULTING,
    title: "Consulting Client Portal",
    baseRoute: "/overview",
    roles: ["client_admin", "client_director", "client_manager", "client_training_coordinator"],
    backendReady: true,
    plannedModules: [
      "dashboard",
      "organisation",
      "projects",
      "deliverables",
      "documents",
      "actions",
      "meetings",
      "training",
      "messages",
      "notifications",
      "reports",
      "support",
      "settings",
    ],
  }),
  [PORTAL_EXPERIENCES.LEARNER]: Object.freeze({
    id: PORTAL_EXPERIENCES.LEARNER,
    title: "Learner Training Portal",
    baseRoute: "/training",
    // Backend defines client_learner for session-based bookings/attendance/certificates,
    // while modules/lessons/videos/quizzes/renewals endpoints are still pending.
    roles: ["client_learner"],
    backendReady: false,
    plannedModules: [
      "learner_dashboard",
      "assigned_courses",
      "training_videos",
      "learning_materials",
      "online_quizzes",
      "certificates",
      "training_records",
      "renewal_reminders",
    ],
  }),
  [PORTAL_EXPERIENCES.MANAGER]: Object.freeze({
    id: PORTAL_EXPERIENCES.MANAGER,
    title: "Manager & Administration Portal",
    baseRoute: "/overview",
    roles: ["super_admin", "admin", "consultant", "trainer"],
    backendReady: true,
    plannedModules: [
      "dashboard",
      "organisations",
      "staff",
      "roles",
      "projects",
      "deliverables",
      "documents",
      "actions",
      "meetings",
      "training",
      "messages",
      "notifications",
      "reports",
      "support",
      "settings",
      "audit",
    ],
  }),
});

/**
 * Resolve which portal experience a signed-in user belongs to based strictly
 * on the backend-issued `userType` and role fields.
 */
export function resolvePortalExperience(user) {
  if (!user) return null;
  if (user.userType === "staff") return PORTAL_EXPERIENCES.MANAGER;
  if (user.userType === "client") {
    return user.clientRole === "client_learner"
      ? PORTAL_EXPERIENCES.LEARNER
      : PORTAL_EXPERIENCES.CONSULTING;
  }
  return null;
}

export function defaultPortalBaseRoute(user) {
  const experience = resolvePortalExperience(user);
  return (experience && PORTAL_METADATA[experience]?.baseRoute) || "/overview";
}
