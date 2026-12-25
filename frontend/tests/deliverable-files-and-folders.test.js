import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildDocumentUploadFields,
  buildFolderPayload,
  filterDeliverablesForProject,
  formatScannerUploadError,
  validateSubfolderProject,
} from "../src/documentLinkUtils.js";

test("buildDocumentUploadFields enforces role-specific fields (never sends visibility or orgId for clients)", () => {
  const staffFields = buildDocumentUploadFields({
    isStaff: true,
    title: "Draft Report",
    category: "deliverable",
    visibility: "internal",
    projectId: "proj-1",
    deliverableId: "del-1",
    changeNote: "Initial draft",
  });
  assert.deepEqual(staffFields, {
    title: "Draft Report",
    category: "deliverable",
    visibility: "internal",
    projectId: "proj-1",
    deliverableId: "del-1",
    changeNote: "Initial draft",
  });

  const clientFields = buildDocumentUploadFields({
    isStaff: false,
    title: "Client Evidence",
    category: "deliverable",
    visibility: "internal", // must be stripped for clients
    projectId: "proj-1",
    deliverableId: "del-1",
    changeNote: "   ",
  });
  assert.deepEqual(clientFields, {
    title: "Client Evidence",
    category: "deliverable",
    projectId: "proj-1",
    deliverableId: "del-1",
  });
  assert.equal("visibility" in clientFields, false);
  assert.equal("organisationId" in clientFields, false);
  assert.equal("changeNote" in clientFields, false);
});

test("validateSubfolderProject enforces that subfolder project matches parent folder project", () => {
  assert.equal(validateSubfolderProject(null, "proj-1"), null);
  assert.equal(validateSubfolderProject({ id: "f1", projectId: "proj-1" }, "proj-1"), null);
  assert.equal(validateSubfolderProject({ id: "f1", projectId: null }, ""), null);

  assert.ok(validateSubfolderProject({ id: "f1", projectId: "proj-1" }, "proj-2"));
  assert.ok(validateSubfolderProject({ id: "f1", projectId: "proj-1" }, ""));
  assert.ok(validateSubfolderProject({ id: "f1", projectId: null }, "proj-1"));
});

test("buildFolderPayload formats create and edit payloads cleanly", () => {
  assert.deepEqual(
    buildFolderPayload({ name: "  ISO Evidence  ", parentId: "p1", projectId: "proj-1" }),
    { name: "ISO Evidence", parentId: "p1", projectId: "proj-1" },
  );
  assert.deepEqual(
    buildFolderPayload({ name: "Root Folder", projectId: "" }),
    { name: "Root Folder" },
  );
  assert.deepEqual(
    buildFolderPayload({ name: "Updated", projectId: null }, { isEdit: true }),
    { name: "Updated", projectId: null },
  );
});

test("filterDeliverablesForProject and formatScannerUploadError behave as expected", () => {
  const deliverables = [
    { id: "d1", projectId: "p1", title: "D1" },
    { id: "d2", projectId: "p2", title: "D2" },
    { id: "d3", projectId: "p1", title: "D3" },
  ];
  assert.deepEqual(filterDeliverablesForProject(deliverables, ""), []);
  assert.deepEqual(
    filterDeliverablesForProject(deliverables, "p1").map((d) => d.id),
    ["d1", "d3"],
  );

  assert.match(
    formatScannerUploadError({ status: 503, code: "SCANNER_UNAVAILABLE", message: "ClamAV down" }),
    /Security scanner unavailable/,
  );
  assert.match(
    formatScannerUploadError({ status: 422, message: "Rejected by security scan" }),
    /File rejected by security scan/,
  );
});

test("DeliverableFiles never exposes storage keys", () => {
  const src = fs.readFileSync(path.resolve("frontend/src/components/DeliverableFiles.jsx"), "utf8");
  assert.equal(/storageKey|storage_key/i.test(src), false, "Must never display storage keys or paths");
});
