/**
 * Pure LMS presentation & payload helpers for D2-MP8.
 * Never fabricates official quiz scores, progress percentages, video URLs, or answers.
 */

export function isSafeHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function parseVideoEmbed(rawUrl) {
  if (!isSafeHttpUrl(rawUrl)) return { kind: "none", src: null };
  const trimmed = rawUrl.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: "none", src: null };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");

  // YouTube watch / short / embed URLs
  if (host === "youtube.com" || host === "m.youtube.com") {
    if (parsed.pathname === "/watch") {
      const id = parsed.searchParams.get("v");
      if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
        return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` };
      }
    }
    const embedMatch = parsed.pathname.match(/^\/embed\/([A-Za-z0-9_-]{6,20})/);
    if (embedMatch) {
      return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${embedMatch[1]}` };
    }
  }
  if (host === "youtu.be") {
    const id = parsed.pathname.replace(/^\/+/, "").split("/")[0];
    if (id && /^[A-Za-z0-9_-]{6,20}$/.test(id)) {
      return { kind: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` };
    }
  }

  // Vimeo video URLs
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const vmMatch = parsed.pathname.match(/(?:\/video)?\/(\d{5,15})$/);
    if (vmMatch) {
      return { kind: "vimeo", src: `https://player.vimeo.com/video/${vmMatch[1]}` };
    }
  }

  // Direct HTML5 playable video streams over http(s)
  if (/\.(mp4|webm|ogg|m4v)(\?.*)?$/i.test(parsed.pathname)) {
    return { kind: "video", src: trimmed };
  }

  return { kind: "link", src: trimmed };
}

export function flattenCourseLessons(modules = []) {
  const out = [];
  for (const mod of modules) {
    for (const lesson of mod.lessons || []) {
      out.push({
        ...lesson,
        moduleId: mod.id,
        moduleTitle: mod.title,
      });
    }
  }
  return out;
}

export function buildQuizAnswersPayload(questions = [], draftAnswers = {}) {
  const answers = [];
  for (const q of questions) {
    const entry = draftAnswers[q.id];
    if (!entry) continue;
    if (q.questionType === "short_answer") {
      const text = String(entry.textAnswer || "").trim();
      if (text) {
        answers.push({ questionId: q.id, textAnswer: text });
      }
    } else {
      const ids = Array.isArray(entry.selectedOptionIds)
        ? [...new Set(entry.selectedOptionIds.filter(Boolean))]
        : [];
      if (ids.length > 0) {
        answers.push({ questionId: q.id, selectedOptionIds: ids });
      }
    }
  }
  return { answers };
}

export function computeDraftAnsweredCount(questions = [], draftAnswers = {}) {
  let count = 0;
  for (const q of questions) {
    const entry = draftAnswers[q.id];
    if (!entry) continue;
    if (q.questionType === "short_answer") {
      if (String(entry.textAnswer || "").trim().length > 0) count += 1;
    } else if (Array.isArray(entry.selectedOptionIds) && entry.selectedOptionIds.length > 0) {
      count += 1;
    }
  }
  return count;
}

export function formatRemainingSeconds(expiresAtIso, nowMs = Date.now()) {
  if (!expiresAtIso) return null;
  const target = Date.parse(expiresAtIso);
  if (Number.isNaN(target)) return null;
  const secs = Math.max(0, Math.floor((target - nowMs) / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return { totalSeconds: secs, label: `${mins}:${String(rem).padStart(2, "0")}` };
}
