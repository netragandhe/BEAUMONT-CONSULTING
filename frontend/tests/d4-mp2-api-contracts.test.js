import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { apiRequest, ApiError, parseContentDispositionFilename, setUnauthorizedHandler } from "../src/api.js";
import { NOTIFICATION_TYPES, REPORT_DEFINITIONS, validateUploadFile } from "../src/constants.js";
import { buildDocumentUploadFields } from "../src/documentLinkUtils.js";
import { buildProjectDeliverablesQuery } from "../src/projectMembersUtils.js";
import { buildAssignmentListQuery, buildCreateAssignmentPayload, buildLearnerPickerQuery } from "../src/trainingAssignmentsUtils.js";
import { buildMyAssignmentsQuery } from "../src/learnerDashboardUtils.js";
import { buildQuizAnswersPayload } from "../src/lmsUtils.js";
import { extractPublicVerifyCode } from "../src/trainingRecordsUtils.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const FE_SRC = path.join(REPO_ROOT, "frontend/src");
const BE_MOD = path.join(REPO_ROOT, "backend/src/modules/consulting");

const MOUNT_MAP = [
  ["auth/auth.routes.js", "router", "/auth"],
  ["organisations/organisation.routes.js", "router", "/admin/organisations"],
  ["staff/staff.routes.js", "staffRouter", "/admin/staff"],
  ["staff/staff.routes.js", "assignmentRouter", "/admin/organisations/:orgId/staff-assignments"],
  ["memberships/membership.routes.js", "adminRouter", "/admin/organisations/:orgId/users"],
  ["memberships/membership.routes.js", "clientRouter", "/client/users"],
  ["projects/project.routes.js", "adminRouter", "/admin"],
  ["projects/project.routes.js", "clientRouter", "/client"],
  ["deliverables/deliverable.routes.js", "adminRouter", "/admin"],
  ["deliverables/deliverable.routes.js", "clientRouter", "/client"],
  ["folders/folder.routes.js", "adminRouter", "/admin"],
  ["folders/folder.routes.js", "clientRouter", "/client"],
  ["documents/document.routes.js", "adminRouter", "/admin"],
  ["documents/document.routes.js", "clientRouter", "/client"],
  ["document-reviews/document-review.routes.js", "adminRouter", "/admin"],
  ["document-reviews/document-review.routes.js", "clientRouter", "/client"],
  ["actions/action.routes.js", "adminRouter", "/admin"],
  ["actions/action.routes.js", "clientRouter", "/client"],
  ["meetings/meeting.routes.js", "adminRouter", "/admin"],
  ["meetings/meeting.routes.js", "clientRouter", "/client"],
  ["training/training.routes.js", "adminRouter", "/admin"],
  ["training/training.routes.js", "clientRouter", "/client"],
  ["training/training.routes.js", "playbackRouter", "/playback"],
  ["certificates/certificate.routes.js", "adminRouter", "/admin"],
  ["certificates/certificate.routes.js", "clientRouter", "/client"],
  ["certificates/certificate.routes.js", "publicRouter", "/verify"],
  ["training-assignments/assignment.routes.js", "adminRouter", "/admin"],
  ["training-assignments/assignment.routes.js", "clientRouter", "/client"],
  ["training-outcomes/outcome.routes.js", "adminRouter", "/admin"],
  ["training-outcomes/outcome.routes.js", "clientRouter", "/client"],
  ["training-submissions/submission.routes.js", "adminRouter", "/admin"],
  ["training-submissions/submission.routes.js", "clientRouter", "/client"],
  ["jobs/monitoring.routes.js", "adminRouter", "/admin"],
  ["jobs/monitoring.routes.js", "clientRouter", "/client"],
  ["messages/message.routes.js", "adminRouter", "/admin"],
  ["messages/message.routes.js", "clientRouter", "/client"],
  ["notifications/notification.routes.js", "adminRouter", "/admin"],
  ["notifications/notification.routes.js", "clientRouter", "/client"],
  ["reports/report.routes.js", "adminRouter", "/admin"],
  ["reports/report.routes.js", "clientRouter", "/client"],
  ["settings/settings.routes.js", "adminRouter", "/admin"],
  ["settings/settings.routes.js", "meRouter", "/me"],
  ["support/support.routes.js", "adminRouter", "/admin"],
  ["support/support.routes.js", "clientRouter", "/client"],
];

function collectBackendRoutes() {
  const routes = [
    "GET /admin/dashboard",
    "GET /admin/clients/search",
    "GET /admin/organisations/:orgId/workspace-summary",
    "GET /admin/roles-permissions",
    "PUT /admin/roles-permissions",
    "POST /admin/roles-permissions/reset",
    "GET /admin/audit-logs",
    "GET /client/dashboard",
    "GET /client/organisation",
    "GET /client/organisation/logo",
  ];
  for (const [rel, routerVar, prefix] of MOUNT_MAP) {
    const txt = fs.readFileSync(path.join(BE_MOD, rel), "utf8");
    const re = new RegExp(`${routerVar}\\.(get|post|put|patch|delete)\\s*\\(\\s*['"]([^'"]+)['"]`, "g");
    for (const m of txt.matchAll(re)) {
      const sub = m[2] === "/" ? "" : m[2];
      routes.push(`${m[1].toUpperCase()} ${prefix}${sub}`);
    }
  }
  return routes.map((r) => {
    const [method, routePath] = r.split(" ");
    return { method, routePath, regex: new RegExp(`^${routePath.replace(/:[A-Za-z0-9_]+/g, "[^/]+")}$`) };
  });
}

function walkJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (fs.statSync(full).isDirectory()) out.push(...walkJsFiles(full));
    else if (/\.(js|jsx)$/.test(entry)) out.push(full);
  }
  return out;
}

test("D4-MP2 contract: every static literal frontend API call matches a mounted backend route and HTTP method", () => {
  const routes = collectBackendRoutes();
  assert.ok(routes.length >= 250, `expected >=250 backend routes, found ${routes.length}`);

  const unmatched = [];
  let checked = 0;
  for (const file of walkJsFiles(FE_SRC)) {
    const txt = fs.readFileSync(file, "utf8");
    const re = /\b(apiRequest|apiDownload|apiUpload|apiFetchBlobUrl)\(/g;
    let m;
    while ((m = re.exec(txt)) !== null) {
      let i = m.index + m[0].length;
      let depth = 1;
      while (i < txt.length && depth > 0) {
        if (txt[i] === "(") depth += 1;
        else if (txt[i] === ")") depth -= 1;
        i += 1;
      }
      const args = txt.slice(m.index + m[0].length, i - 1);
      const urlMatch = args.match(/^\s*([`'"])([^"'`]+)\1/);
      if (!urlMatch || !urlMatch[2].startsWith("/")) continue;
      const methodMatch = args.match(/method:\s*['"]([A-Z]+)['"]/);
      const method = m[1] === "apiUpload" ? "POST" : (methodMatch ? methodMatch[1] : "GET");
      const rawUrl = urlMatch[2].split("?")[0];
      const norm = (area) => rawUrl
        .replace(/\$\{isStaff\s*\?\s*"admin"\s*:\s*"client"\}/g, area)
        .replace(/\$\{encodeURIComponent\([^)]+\)\}/g, "ID")
        .replace(/\$\{[^}]+\}/g, "ID");
      checked += 1;
      const matched = routes.some((r) => r.method === method && (r.regex.test(norm("admin")) || r.regex.test(norm("client"))));
      if (!matched) {
        unmatched.push({ file: path.relative(REPO_ROOT, file), method, rawUrl });
      }
    }
  }
  assert.ok(checked >= 100, `expected >=100 literal frontend calls checked, got ${checked}`);
  assert.deepEqual(unmatched, []);
});

test("D4-MP2 contract: client request builders never leak organisationId or visibility overrides", () => {
  const docFields = buildDocumentUploadFields({
    isStaff: false,
    title: "Policy",
    category: "policy",
    visibility: "internal",
    projectId: "proj-1",
    deliverableId: "del-1",
  });
  assert.equal("visibility" in docFields, false);
  assert.equal("organisationId" in docFields, false);

  const assignmentListUrl = buildAssignmentListQuery(false, { organisationId: "evil-org-id", status: "overdue", page: 1, pageSize: 10 });
  assert.equal(assignmentListUrl.includes("organisationId"), false);

  const learnerPickerUrl = buildLearnerPickerQuery(false, { organisationId: "evil-org-id", search: "sam" });
  assert.equal(learnerPickerUrl.includes("organisationId"), false);

  const myUrl = buildMyAssignmentsQuery({ status: "in_progress", assignmentType: "mandatory", sort: "due_date", order: "asc", page: 1, pageSize: 10 });
  assert.equal(myUrl.startsWith("/client/training/my-assignments?"), true);
  assert.equal(myUrl.includes("organisationId"), false);

  const delQuery = buildProjectDeliverablesQuery(false, "proj-1", { status: "approved", page: 1, pageSize: 20 });
  assert.equal(delQuery.startsWith("/client/deliverables?"), true);
  assert.equal(delQuery.includes("organisationId"), false);
  assert.equal(delQuery.includes("projectId=proj-1"), true);
});

test("D4-MP2 contract: all frontend REPORT_DEFINITIONS exist in backend REPORT_TYPES", () => {
  const beReportVal = fs.readFileSync(path.join(BE_MOD, "reports/report.validation.js"), "utf8");
  const listMatch = beReportVal.match(/REPORT_TYPES\s*=\s*Object\.freeze\(\[([\s\S]*?)\]\)/);
  assert.ok(listMatch, "REPORT_TYPES block missing in report.validation.js");
  const beTypes = new Set([...listMatch[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]));
  for (const def of REPORT_DEFINITIONS) {
    assert.equal(beTypes.has(def.type), true, `Frontend report "${def.type}" missing from backend REPORT_TYPES`);
  }
});

test("D4-MP2 contract: auth error handling preserves status, code, details, and 401 hook semantics", async () => {
  const origFetch = globalThis.fetch;
  let hookCalls = 0;
  setUnauthorizedHandler(() => { hookCalls += 1; });

  try {
    // 401 with token triggers hook
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Expired" } }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
    await assert.rejects(
      () => apiRequest("/client/projects", { token: "tok-1" }),
      (err) => err instanceof ApiError && err.status === 401 && err.code === "UNAUTHENTICATED",
    );
    assert.equal(hookCalls, 1);

    // 401 with skipUnauthorizedHook does not trigger hook
    await assert.rejects(
      () => apiRequest("/verify/certificates/code1234567890", { token: "tok-1", skipUnauthorizedHook: true }),
      (err) => err instanceof ApiError && err.status === 401,
    );
    assert.equal(hookCalls, 1);

    // 422 preserves field details
    globalThis.fetch = async () => new Response(
      JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "Invalid", details: [{ field: "body.dueDate", message: "Past date" }] } }),
      { status: 422, headers: { "Content-Type": "application/json" } },
    );
    await assert.rejects(
      () => apiRequest("/admin/organisations/org-1/training-assignments", { token: "tok-1", method: "POST", body: {} }),
      (err) => err instanceof ApiError && err.status === 422 && err.code === "VALIDATION_FAILED" && err.details?.[0]?.field === "body.dueDate",
    );

    // 403 and 404 surface cleanly without firing 401 hook
    for (const [status, code] of [[403, "FORBIDDEN"], [404, "NOT_FOUND"], [429, "RATE_LIMITED"]]) {
      globalThis.fetch = async () => new Response(
        JSON.stringify({ error: { code, message: `${code} msg` } }),
        { status, headers: { "Content-Type": "application/json" } },
      );
      await assert.rejects(
        () => apiRequest("/client/documents", { token: "tok-1" }),
        (err) => err instanceof ApiError && err.status === status && err.code === code,
      );
    }
    assert.equal(hookCalls, 1);
  } finally {
    globalThis.fetch = origFetch;
    setUnauthorizedHandler(null);
  }
});

test("D4-MP2 contract: LMS quiz payload, assignment creation, upload validation, verification code, and Content-Disposition", () => {
  const quizPayload = buildQuizAnswersPayload(
    [
      { id: "q1", questionType: "single_choice" },
      { id: "q2", questionType: "multiple_choice" },
      { id: "q3", questionType: "short_answer" },
    ],
    {
      q1: { selectedOptionIds: ["o1"] },
      q2: { selectedOptionIds: ["o2", "o2", "o3"] },
      q3: { textAnswer: "Safeguarding steps" },
    },
  );
  assert.deepEqual(quizPayload.answers[1].selectedOptionIds, ["o2", "o3"]);
  assert.equal(quizPayload.answers[2].textAnswer, "Safeguarding steps");

  const assignPayload = buildCreateAssignmentPayload({
    courseId: "course-1",
    targetMode: "users",
    userIds: ["u1", "u1", "u2"],
    assignmentType: "mandatory",
    priority: "high",
    dueDate: "2027-01-15",
    instructions: "Complete promptly",
  });
  assert.deepEqual(assignPayload.userIds, ["u1", "u2"]);
  assert.equal("organisationId" in assignPayload, false);

  assert.equal(validateUploadFile({ name: "report.pdf", size: 1024 }), "");
  assert.notEqual(validateUploadFile({ name: "shell.php.pdf", size: 1024 }), "");
  assert.notEqual(validateUploadFile({ name: "vector.svg", size: 512 }), "");
  assert.equal(extractPublicVerifyCode("/verify-certificate/CERT_2026-abc12345"), "CERT_2026-abc12345");
  assert.equal(parseContentDispositionFilename("attachment; filename*=UTF-8''..%2F..%2Fsecret.pdf"), "secret.pdf");
  assert.equal(NOTIFICATION_TYPES.length, 27);
});
