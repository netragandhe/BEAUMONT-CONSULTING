const isDevServer = typeof import.meta !== "undefined" && Boolean(import.meta.env?.DEV);
const configuredBase = typeof import.meta !== "undefined" && import.meta.env?.VITE_API_BASE_URL
  ? String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, "")
  : "";

export const API_BASE = isDevServer ? "/api/consulting" : (configuredBase || "/api/consulting");
export const TOKEN_KEY = "beaumont.consulting.token";
export const DEFAULT_TIMEOUT_MS = 30000;

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === "function" ? fn : null;
}

export class ApiError extends Error {
  constructor(message, status, details, code = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
    this.code = code;
  }
}

export function friendlyErrorMessage(status, fallback) {
  if (fallback) return fallback;
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 404) return "The requested resource was not found.";
  if (status === 409) return "This record was modified or conflicts with existing data. Please refresh and try again.";
  if (status === 413) return "The uploaded file is larger than the allowed limit.";
  if (status === 422) return "One or more submitted fields are invalid.";
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  if (status === 503) return "This service is temporarily unavailable. Please try again later.";
  return status >= 500
    ? "An unexpected server error occurred. Please try again."
    : `Request failed (${status}).`;
}

function combineSignals(externalSignal, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  const onAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
    },
  };
}

export function parseContentDispositionFilename(header, fallback = "download") {
  const raw = String(header || "");
  const utf8 = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(raw);
  if (utf8) {
    try {
      const decoded = decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ""));
      if (decoded) return decoded.split(/[\\/]/).pop() || fallback;
    } catch {
      // fall through to ASCII filename
    }
  }
  const ascii = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\s]+)/i.exec(raw);
  const candidate = (ascii?.[1] || ascii?.[2] || "").trim();
  return candidate ? (candidate.split(/[\\/]/).pop() || fallback) : fallback;
}

async function safeParseJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function apiRequest(path, { token, method = "GET", body, signal, timeoutMs = DEFAULT_TIMEOUT_MS, skipUnauthorizedHook = false } = {}) {
  const headers = new Headers({ Accept: "application/json" });
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const { signal: mergedSignal, cleanup } = combineSignals(signal, timeoutMs);
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: mergedSignal,
    });
  } catch (err) {
    cleanup();
    if (signal?.aborted) throw err;
    if (mergedSignal.aborted) {
      throw new ApiError("The request timed out. Please try again.", 408, null, "TIMEOUT");
    }
    throw new ApiError("Network error. Check your connection and try again.", 0, null, "NETWORK_ERROR");
  }
  cleanup();

  if (response.status === 204) {
    if (!response.ok) throw new ApiError(friendlyErrorMessage(response.status), response.status);
    return null;
  }

  const payload = await safeParseJson(response);
  if (!response.ok) {
    const code = payload?.error?.code || null;
    const message = friendlyErrorMessage(response.status, payload?.error?.message);
    if (response.status === 401 && token && !skipUnauthorizedHook && unauthorizedHandler) {
      unauthorizedHandler(message);
    }
    throw new ApiError(message, response.status, payload?.error?.details, code);
  }
  return payload;
}

/**
 * Authenticated multipart upload with real progress reporting via XMLHttpRequest.
 * Never logs tokens, filenames, or payloads; surfaces backend validation/AV/rate-limit codes verbatim.
 */
export function apiUpload(path, { token, formData, signal, onProgress, timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}${path}`, true);
    xhr.timeout = timeoutMs;
    xhr.setRequestHeader("Accept", "application/json");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException("Upload cancelled", "AbortError"));
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    const cleanup = () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    };

    if (xhr.upload && typeof onProgress === "function") {
      xhr.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      });
    }

    xhr.onload = () => {
      cleanup();
      let payload = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === "function") onProgress(100);
        resolve(payload);
        return;
      }
      const code = payload?.error?.code || null;
      const message = friendlyErrorMessage(xhr.status, payload?.error?.message);
      if (xhr.status === 401 && token && unauthorizedHandler) {
        unauthorizedHandler(message);
      }
      reject(new ApiError(message, xhr.status, payload?.error?.details, code));
    };

    xhr.onerror = () => {
      cleanup();
      reject(new ApiError("Network error during upload. Please try again.", 0, null, "NETWORK_ERROR"));
    };

    xhr.ontimeout = () => {
      cleanup();
      reject(new ApiError("Upload timed out. Please try again.", 408, null, "TIMEOUT"));
    };

    xhr.send(formData);
  });
}

/**
 * Authenticated private file/report download using Authorization header (never public URLs).
 * Triggers a safe browser download from an ephemeral blob URL and immediately revokes it.
 */
export async function apiDownload(path, { token, fallbackFilename = "download", signal, timeoutMs = 60000 } = {}) {
  const headers = new Headers();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const { signal: mergedSignal, cleanup } = combineSignals(signal, timeoutMs);
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method: "GET", headers, signal: mergedSignal });
  } catch (err) {
    cleanup();
    if (signal?.aborted) throw err;
    throw new ApiError("Network error while downloading file.", 0, null, "NETWORK_ERROR");
  }
  cleanup();

  if (!response.ok) {
    const payload = await safeParseJson(response);
    const code = payload?.error?.code || null;
    const message = friendlyErrorMessage(response.status, payload?.error?.message);
    if (response.status === 401 && token && unauthorizedHandler) {
      unauthorizedHandler(message);
    }
    throw new ApiError(message, response.status, payload?.error?.details, code);
  }

  const blob = await response.blob();
  const filename = parseContentDispositionFilename(response.headers.get("content-disposition"), fallbackFilename);
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = "noopener noreferrer";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return { filename, sizeBytes: blob.size, contentType: blob.type };
}

export async function apiFetchBlobUrl(path, { token, signal, timeoutMs = 60000 } = {}) {
  const { signal: mergedSignal, cleanup } = combineSignals(signal, timeoutMs);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method: "GET", headers, signal: mergedSignal });
  } catch (err) {
    cleanup();
    if (err?.name === "AbortError") throw new ApiError(signal?.aborted ? "Request cancelled" : "Request timed out", 0, null, "ABORTED");
    throw new ApiError("Unable to reach the server. Check your connection and try again.", 0, null, "NETWORK_ERROR");
  }
  cleanup();

  if (!response.ok) {
    const payload = await safeParseJson(response);
    const code = payload?.error?.code || null;
    const message = friendlyErrorMessage(response.status, payload?.error?.message);
    if (response.status === 401 && token && unauthorizedHandler) unauthorizedHandler(message);
    throw new ApiError(message, response.status, payload?.error?.details, code);
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export function initials(name = "") {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

export function label(value = "") {
  return String(value)
    .replaceAll("_", " ")
    .replaceAll(".", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function buildAcceptInviteUrl(devInviteToken) {
  if (!devInviteToken) return "";
  return `${window.location.origin}/accept-invite?token=${encodeURIComponent(devInviteToken)}`;
}
