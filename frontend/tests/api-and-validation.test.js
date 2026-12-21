import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ApiError,
  apiRequest,
  friendlyErrorMessage,
  parseContentDispositionFilename,
  setUnauthorizedHandler,
} from "../src/api.js";
import { formatBytes, toIsoDateTime, validateUploadFile } from "../src/constants.js";

test("friendlyErrorMessage handles all standard HTTP error codes", () => {
  for (const status of [401, 403, 404, 409, 413, 422, 429, 500, 503]) {
    const msg = friendlyErrorMessage(status);
    assert.ok(typeof msg === "string" && msg.length > 10, `expected friendly message for ${status}`);
  }
  assert.equal(friendlyErrorMessage(422, "Backend custom message"), "Backend custom message");
});

test("parseContentDispositionFilename safely decodes RFC 5987 and strips directory paths", () => {
  assert.equal(
    parseContentDispositionFilename('attachment; filename="fallback.pdf"; filename*=UTF-8\'\'Policy%20v2.pdf'),
    "Policy v2.pdf",
  );
  assert.equal(
    parseContentDispositionFilename('attachment; filename="../../etc/passwd.pdf"'),
    "passwd.pdf",
  );
  assert.equal(parseContentDispositionFilename(""), "download");
});

test("validateUploadFile rejects dangerous, double-extension, empty, traversal and oversized files", () => {
  assert.equal(validateUploadFile({ name: "report.pdf", size: 1024 }), "");
  assert.equal(validateUploadFile({ name: "sheet.xlsx", size: 2048 }), "");
  assert.match(validateUploadFile({ name: "shell.php", size: 100 }), /Unsupported file type/i);
  assert.match(validateUploadFile({ name: "xss.svg", size: 100 }), /Unsupported file type/i);
  assert.match(validateUploadFile({ name: "invoice.php.pdf", size: 100 }), /double file extension/i);
  assert.match(validateUploadFile({ name: "../secret.pdf", size: 100 }), /unsafe characters|path sequences/i);
  assert.match(validateUploadFile({ name: "empty.pdf", size: 0 }), /Empty files/i);
  assert.match(validateUploadFile({ name: "huge.pdf", size: 25 * 1024 * 1024 }), /maximum allowed size/i);
  assert.match(validateUploadFile({ name: "noext", size: 100 }), /extension/i);
});

test("formatBytes and toIsoDateTime format cleanly", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(2048), "2.0 KB");
  assert.equal(formatBytes(2 * 1024 * 1024), "2.00 MB");
  assert.match(toIsoDateTime("2026-12-21T10:30"), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(toIsoDateTime(""), null);
});

test("apiRequest sends bearer token, handles 401 expiry hook, and survives non-JSON 500 responses", async () => {
  const originalFetch = globalThis.fetch;
  let capturedAuth = "";
  let expiredCalled = false;
  setUnauthorizedHandler(() => { expiredCalled = true; });

  try {
    // Success with auth header
    globalThis.fetch = async (url, init) => {
      capturedAuth = init.headers.get("Authorization");
      return new Response(JSON.stringify({ data: { ok: true } }), { status: 200 });
    };
    const res = await apiRequest("/auth/me", { token: "tok-123" });
    assert.deepEqual(res, { data: { ok: true } });
    assert.equal(capturedAuth, "Bearer tok-123");

    // 401 triggers unauthorized handler
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "Expired", code: "UNAUTHENTICATED" } }), { status: 401 });
    await assert.rejects(() => apiRequest("/client/documents", { token: "tok-expired" }), (err) => err instanceof ApiError && err.status === 401 && err.code === "UNAUTHENTICATED");
    assert.equal(expiredCalled, true);

    // Non-JSON 500 does not crash with SyntaxError
    globalThis.fetch = async () => new Response("<html>Bad Gateway</html>", { status: 502 });
    await assert.rejects(() => apiRequest("/admin/dashboard", { token: "tok-123" }), (err) => err instanceof ApiError && err.status === 502);
  } finally {
    globalThis.fetch = originalFetch;
    setUnauthorizedHandler(null);
  }
});
