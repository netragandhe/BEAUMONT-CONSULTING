import { REPORT_DEFINITIONS } from "./constants.js";

export function normalizePath(pathname = "/") {
  if (!pathname || pathname === "/") return "/";
  return pathname.replace(/\/+$/, "") || "/";
}

export function isLearnerUser(user) {
  return Boolean(user && user.userType === "client" && user.clientRole === "client_learner");
}

export function defaultRouteForUser(user, navigation = []) {
  if (isLearnerUser(user)) {
    const trainingItem = navigation.find((item) => item.id === "training");
    if (trainingItem?.path) return trainingItem.path;
  }
  if (user?.userType === "staff") {
    const dashboardItem = navigation.find((item) => item.id === "dashboard");
    return dashboardItem?.path || navigation[0]?.path || "/security";
  }
  const preferredOrder = ["projects", "training", "documents"];
  for (const id of preferredOrder) {
    const item = navigation.find((entry) => entry.id === id);
    if (item?.path) return item.path;
  }
  return navigation[0]?.path || "/security";
}

export function availableReports(isStaff, permissions) {
  return REPORT_DEFINITIONS.filter((report) => {
    const needed = isStaff ? report.staffPerm : report.clientPerm;
    return Boolean(needed && permissions.has(needed));
  });
}

export function buildNavigation(isStaff, permissions) {
  const canReports = availableReports(isStaff, permissions).length > 0;
  const items = [
    ...(isStaff
      ? [{ id: "dashboard", path: "/overview", title: "Overview", code: "OV", allowed: permissions.has("dashboard.admin") }]
      : []),
    ...(isStaff
      ? [
          { id: "organisations", path: "/organisations", title: "Organisations", code: "OR", allowed: permissions.has("org.read") },
          { id: "staff", path: "/staff", title: "Staff", code: "ST", allowed: permissions.has("staff.read") },
          { id: "roles", path: "/roles-permissions", title: "Roles & permissions", code: "RL", allowed: permissions.has("staff.manage") },
        ]
      : [{ id: "organisation", path: "/organisation", title: "My organisation", code: "OR", allowed: permissions.has("client.org.read") }]),
    { id: "projects", path: "/projects", title: "Projects", code: "PR", allowed: permissions.has(isStaff ? "project.read" : "client.projects.read") },
    { id: "deliverables", path: "/deliverables", title: "Deliverables", code: "DL", allowed: permissions.has(isStaff ? "deliverable.read" : "client.deliverables.read") },
    { id: "documents", path: "/documents", title: "Documents", code: "DC", allowed: permissions.has(isStaff ? "document.read" : "client.documents.read") },
    { id: "actions", path: "/actions", title: "Actions", code: "AC", allowed: permissions.has(isStaff ? "action.read" : "client.actions.read") },
    { id: "meetings", path: "/meetings", title: "Meetings", code: "MT", allowed: permissions.has(isStaff ? "meeting.read" : "client.meetings.read") },
    { id: "training", path: "/training", title: "Training", code: "TR", allowed: permissions.has(isStaff ? "training.session.read" : "client.training.read") || (isStaff && permissions.has("training.course.read")) },
    { id: "messages", path: "/messages", title: "Messages", code: "MS", allowed: permissions.has(isStaff ? "message.read" : "client.messages.read") },
    { id: "notifications", path: "/notifications", title: "Notifications", code: "NT", allowed: permissions.has(isStaff ? "notification.read" : "client.notifications.read") },
    { id: "reports", path: "/reports", title: "Reports", code: "RP", allowed: canReports },
    { id: "support", path: "/support", title: "Support", code: "SP", allowed: permissions.has(isStaff ? "support.read" : "client.support.read") },
    { id: "settings", path: "/settings", title: "Settings", code: "SG", allowed: permissions.has(isStaff ? "settings.read" : "client.preferences.manage") || (isStaff && permissions.has("preferences.manage")) },
    ...(isStaff
      ? [{ id: "audit", path: "/audit-logs", title: "Audit logs", code: "AU", allowed: permissions.has("audit.read") }]
      : []),
  ];
  return items.filter((item) => item.allowed);
}

/**
 * Resolve a pathname against the current user's role area and permissions.
 * Returns:
 *   - { page, path, ... } when authorized
 *   - { page: "unauthorized", path } when path is a known portal route the user cannot access
 *   - null when path is root or unrecognized (caller redirects to default route)
 */
export function resolvePortalRoute(pathname, isStaff, permissions) {
  const path = normalizePath(pathname);

  if (path === "/overview") {
    return isStaff && permissions.has("dashboard.admin")
      ? { page: "dashboard", path }
      : { page: "unauthorized", path };
  }
  if (path === "/organisations") {
    return isStaff && permissions.has("org.read")
      ? { page: "organisations", screen: { type: "list" }, path }
      : { page: "unauthorized", path };
  }
  if (path === "/organisations/new") {
    return isStaff && permissions.has("org.create")
      ? { page: "organisations", screen: { type: "form", mode: "create" }, path }
      : { page: "unauthorized", path };
  }
  const orgEditMatch = path.match(/^\/organisations\/([^/]+)\/edit$/);
  if (orgEditMatch) {
    return isStaff && permissions.has("org.update")
      ? { page: "organisations", screen: { type: "form", mode: "edit", id: decodeURIComponent(orgEditMatch[1]) }, path }
      : { page: "unauthorized", path };
  }
  const orgDetailMatch = path.match(/^\/organisations\/([^/]+)$/);
  if (orgDetailMatch) {
    return isStaff && permissions.has("org.read")
      ? { page: "organisations", screen: { type: "detail", id: decodeURIComponent(orgDetailMatch[1]) }, path }
      : { page: "unauthorized", path };
  }
  if (path === "/organisation") {
    return !isStaff && permissions.has("client.org.read")
      ? { page: "organisation", path }
      : { page: "unauthorized", path };
  }
  if (path === "/staff") {
    return isStaff && permissions.has("staff.read")
      ? { page: "staff", path }
      : { page: "unauthorized", path };
  }
  if (path === "/roles-permissions") {
    return isStaff && permissions.has("staff.manage")
      ? { page: "roles", path }
      : { page: "unauthorized", path };
  }
  if (path === "/projects") {
    return permissions.has(isStaff ? "project.read" : "client.projects.read")
      ? { page: "projects", projectId: null, path }
      : { page: "unauthorized", path };
  }
  const projMatch = path.match(/^\/projects\/([^/]+)$/);
  if (projMatch) {
    return permissions.has(isStaff ? "project.read" : "client.projects.read")
      ? { page: "projects", projectId: decodeURIComponent(projMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/deliverables") {
    return permissions.has(isStaff ? "deliverable.read" : "client.deliverables.read")
      ? { page: "deliverables", deliverableId: null, path }
      : { page: "unauthorized", path };
  }
  const delMatch = path.match(/^\/deliverables\/([^/]+)$/);
  if (delMatch) {
    return permissions.has(isStaff ? "deliverable.read" : "client.deliverables.read")
      ? { page: "deliverables", deliverableId: decodeURIComponent(delMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/documents") {
    return permissions.has(isStaff ? "document.read" : "client.documents.read")
      ? { page: "documents", documentId: null, path }
      : { page: "unauthorized", path };
  }
  const docMatch = path.match(/^\/documents\/([^/]+)$/);
  if (docMatch) {
    return permissions.has(isStaff ? "document.read" : "client.documents.read")
      ? { page: "documents", documentId: decodeURIComponent(docMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/actions") {
    return permissions.has(isStaff ? "action.read" : "client.actions.read")
      ? { page: "actions", actionId: null, path }
      : { page: "unauthorized", path };
  }
  const actMatch = path.match(/^\/actions\/([^/]+)$/);
  if (actMatch) {
    return permissions.has(isStaff ? "action.read" : "client.actions.read")
      ? { page: "actions", actionId: decodeURIComponent(actMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/meetings") {
    return permissions.has(isStaff ? "meeting.read" : "client.meetings.read")
      ? { page: "meetings", meetingId: null, path }
      : { page: "unauthorized", path };
  }
  const mtgMatch = path.match(/^\/meetings\/([^/]+)$/);
  if (mtgMatch) {
    return permissions.has(isStaff ? "meeting.read" : "client.meetings.read")
      ? { page: "meetings", meetingId: decodeURIComponent(mtgMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/training") {
    const ok = isStaff
      ? (permissions.has("training.session.read") || permissions.has("training.course.read"))
      : permissions.has("client.training.read");
    return ok ? { page: "training", sessionId: null, courseId: null, lessonId: null, quizId: null, path } : { page: "unauthorized", path };
  }
  const trnMatch = path.match(/^\/training\/sessions\/([^/]+)$/);
  if (trnMatch) {
    const ok = isStaff ? permissions.has("training.session.read") : permissions.has("client.training.read");
    return ok ? { page: "training", sessionId: decodeURIComponent(trnMatch[1]), courseId: null, lessonId: null, quizId: null, path } : { page: "unauthorized", path };
  }
  const trnBuilderMatch = path.match(/^\/training\/courses\/([^/]+)\/builder$/);
  if (trnBuilderMatch) {
    const ok = isStaff && permissions.has("training.course.manage");
    return ok
      ? { page: "training", sessionId: null, courseId: decodeURIComponent(trnBuilderMatch[1]), lessonId: null, quizId: null, builderMode: true, path }
      : { page: "unauthorized", path };
  }
  const trnLessonMatch = path.match(/^\/training\/courses\/([^/]+)\/lessons\/([^/]+)$/);
  if (trnLessonMatch) {
    const ok = isStaff ? permissions.has("training.course.read") : permissions.has("client.training.read");
    return ok
      ? { page: "training", sessionId: null, courseId: decodeURIComponent(trnLessonMatch[1]), lessonId: decodeURIComponent(trnLessonMatch[2]), quizId: null, path }
      : { page: "unauthorized", path };
  }
  const trnCourseMatch = path.match(/^\/training\/courses\/([^/]+)$/);
  if (trnCourseMatch) {
    const ok = isStaff ? permissions.has("training.course.read") : permissions.has("client.training.read");
    return ok
      ? { page: "training", sessionId: null, courseId: decodeURIComponent(trnCourseMatch[1]), lessonId: null, quizId: null, path }
      : { page: "unauthorized", path };
  }
  const trnQuizMatch = path.match(/^\/training\/quizzes\/([^/]+)$/);
  if (trnQuizMatch) {
    const ok = isStaff ? permissions.has("training.course.read") : permissions.has("client.training.read");
    return ok
      ? { page: "training", sessionId: null, courseId: null, lessonId: null, quizId: decodeURIComponent(trnQuizMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/messages") {
    return permissions.has(isStaff ? "message.read" : "client.messages.read")
      ? { page: "messages", threadId: null, path }
      : { page: "unauthorized", path };
  }
  const msgMatch = path.match(/^\/messages\/([^/]+)$/);
  if (msgMatch) {
    return permissions.has(isStaff ? "message.read" : "client.messages.read")
      ? { page: "messages", threadId: decodeURIComponent(msgMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/notifications") {
    return permissions.has(isStaff ? "notification.read" : "client.notifications.read")
      ? { page: "notifications", path }
      : { page: "unauthorized", path };
  }
  if (path === "/reports") {
    return availableReports(isStaff, permissions).length > 0
      ? { page: "reports", path }
      : { page: "unauthorized", path };
  }
  if (path === "/support") {
    return permissions.has(isStaff ? "support.read" : "client.support.read")
      ? { page: "support", requestId: null, path }
      : { page: "unauthorized", path };
  }
  const supMatch = path.match(/^\/support\/([^/]+)$/);
  if (supMatch) {
    return permissions.has(isStaff ? "support.read" : "client.support.read")
      ? { page: "support", requestId: decodeURIComponent(supMatch[1]), path }
      : { page: "unauthorized", path };
  }
  if (path === "/settings") {
    const ok = isStaff
      ? (permissions.has("settings.read") || permissions.has("preferences.manage"))
      : permissions.has("client.preferences.manage");
    return ok ? { page: "settings", path } : { page: "unauthorized", path };
  }
  if (path === "/audit-logs") {
    return isStaff && permissions.has("audit.read")
      ? { page: "audit", path }
      : { page: "unauthorized", path };
  }
  if (path === "/security") {
    return { page: "security", path };
  }
  return null;
}
