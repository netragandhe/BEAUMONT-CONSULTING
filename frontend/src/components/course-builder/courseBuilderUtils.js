export const LESSON_CONTENT_TYPES = [
  "video",
  "pdf",
  "document",
  "text",
  "external_link",
  "quiz",
];

export const MATERIAL_LINK_TYPES = [
  "video",
  "pdf",
  "document",
  "text",
  "external_link",
];

// mp4 and webm uploads are not supported; video is URL-only.
export const MATERIAL_UPLOAD_TYPES = ["pdf", "document"];

export const QUIZ_STATUSES = ["draft", "active", "archived"];
export const CREATABLE_QUESTION_TYPES = ["single_choice", "multiple_choice", "true_false"];

export function validateQuizForm({
  title = "",
  passingPercentage = 80,
  maxAttempts = "",
  timeLimitMinutes = "",
} = {}) {
  if (!String(title || "").trim()) return "Quiz title is required.";
  const pass = Number(passingPercentage);
  if (!Number.isInteger(pass) || pass < 0 || pass > 100) {
    return "Passing percentage must be a whole number between 0 and 100.";
  }
  if (maxAttempts !== "" && maxAttempts !== null && maxAttempts !== undefined) {
    const attempts = Number(maxAttempts);
    if (!Number.isInteger(attempts) || attempts < 1 || attempts > 100) {
      return "Max attempts must be between 1 and 100 (or blank for unlimited).";
    }
  }
  if (timeLimitMinutes !== "" && timeLimitMinutes !== null && timeLimitMinutes !== undefined) {
    const mins = Number(timeLimitMinutes);
    if (!Number.isInteger(mins) || mins < 1 || mins > 600) {
      return "Time limit must be between 1 and 600 minutes (or blank for no limit).";
    }
  }
  return null;
}

export function canActivateQuiz(quiz) {
  if (!quiz) return false;
  if (Array.isArray(quiz.questions)) {
    return quiz.questions.some((q) => q.isActive !== false);
  }
  const activeCount = quiz.activeQuestionCount ?? quiz.questionCount ?? 0;
  return Number(activeCount) > 0;
}

export function buildQuizCreatePayload({
  title = "",
  description = "",
  lessonId = "",
  passingPercentage = 80,
  maxAttempts = "",
  timeLimitMinutes = "",
  shuffleQuestions = false,
  showResultsImmediately = true,
  showCorrectAnswersAfterSubmit = false,
  status = "draft",
} = {}) {
  const payload = {
    title: String(title || "").trim(),
    lessonId: lessonId ? String(lessonId).trim() : null,
    passingPercentage: Number(passingPercentage),
    maxAttempts: maxAttempts === "" || maxAttempts === null ? null : Number(maxAttempts),
    timeLimitMinutes: timeLimitMinutes === "" || timeLimitMinutes === null ? null : Number(timeLimitMinutes),
    shuffleQuestions: Boolean(shuffleQuestions),
    showResultsImmediately: Boolean(showResultsImmediately),
    showCorrectAnswersAfterSubmit: Boolean(showCorrectAnswersAfterSubmit),
    status: QUIZ_STATUSES.includes(status) ? status : "draft",
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;
  return payload;
}

export function buildQuizUpdatePayload(form = {}) {
  const payload = {
    title: String(form.title || "").trim(),
    description: String(form.description || "").trim() || null,
    lessonId: form.lessonId ? String(form.lessonId).trim() : null,
    passingPercentage: Number(form.passingPercentage),
    maxAttempts: form.maxAttempts === "" || form.maxAttempts === null ? null : Number(form.maxAttempts),
    timeLimitMinutes: form.timeLimitMinutes === "" || form.timeLimitMinutes === null ? null : Number(form.timeLimitMinutes),
    shuffleQuestions: Boolean(form.shuffleQuestions),
    showResultsImmediately: Boolean(form.showResultsImmediately),
    showCorrectAnswersAfterSubmit: Boolean(form.showCorrectAnswersAfterSubmit),
  };
  if (form.status !== undefined) payload.status = form.status;
  return payload;
}

export function validateQuestionForm({
  questionText = "",
  questionType = "single_choice",
  marks = 1,
  options = [],
} = {}) {
  if (!String(questionText || "").trim()) return "Question text is required.";
  const m = Number(marks);
  if (!Number.isInteger(m) || m < 1 || m > 1000) {
    return "Marks must be a whole number between 1 and 1000.";
  }
  const list = Array.isArray(options) ? options : [];
  if (list.length > 20) return "A question can have at most 20 options.";
  if (list.some((o) => !String(o?.optionText || "").trim())) {
    return "Every option must have non-empty text.";
  }
  const correctCount = list.filter((o) => Boolean(o?.isCorrect)).length;

  if (questionType === "single_choice") {
    if (list.length < 2) return "Single-choice questions require at least 2 options.";
    if (correctCount !== 1) return "Single-choice questions must have exactly 1 correct option.";
  } else if (questionType === "multiple_choice") {
    if (list.length < 2) return "Multiple-choice questions require at least 2 options.";
    if (correctCount < 1) return "Multiple-choice questions must have at least 1 correct option.";
  } else if (questionType === "true_false") {
    if (list.length !== 2) return "True/False questions must have exactly 2 options.";
    if (correctCount !== 1) return "True/False questions must have exactly 1 correct option.";
  }
  return null;
}

export function normalizeQuestionOptions(options = []) {
  return (Array.isArray(options) ? options : []).map((o) => ({
    optionText: String(o?.optionText || "").trim(),
    isCorrect: Boolean(o?.isCorrect),
  }));
}

export function areQuestionOptionsEqual(a = [], b = []) {
  const normA = normalizeQuestionOptions(a);
  const normB = normalizeQuestionOptions(b);
  if (normA.length !== normB.length) return false;
  return normA.every((item, idx) => item.optionText === normB[idx].optionText && item.isCorrect === normB[idx].isCorrect);
}

export function buildQuestionCreatePayload({
  questionText = "",
  questionType = "single_choice",
  marks = 1,
  explanation = "",
  isActive = true,
  sortOrder = 0,
  options = [],
} = {}) {
  const payload = {
    questionText: String(questionText || "").trim(),
    questionType,
    marks: Number(marks) || 1,
    sortOrder: Number.isFinite(Number(sortOrder)) ? Math.max(0, Math.round(Number(sortOrder))) : 0,
    isActive: Boolean(isActive),
    options: normalizeQuestionOptions(options),
  };
  const exp = String(explanation || "").trim();
  if (exp) payload.explanation = exp;
  return payload;
}

/**
 * Build PATCH payload for updating an existing question.
 * When editing only text, marks, explanation, or isActive, does NOT send `options` or `questionType`.
 */
export function buildQuestionUpdatePayload(original, form) {
  const payload = {};
  const nextText = String(form.questionText || "").trim();
  if (nextText !== (original.questionText || "")) {
    payload.questionText = nextText;
  }
  const nextMarks = Number(form.marks);
  if (Number.isFinite(nextMarks) && nextMarks !== Number(original.marks)) {
    payload.marks = nextMarks;
  }
  const nextExp = String(form.explanation || "").trim() || null;
  if (nextExp !== (original.explanation || null)) {
    payload.explanation = nextExp;
  }
  if (form.isActive !== undefined && Boolean(form.isActive) !== Boolean(original.isActive)) {
    payload.isActive = Boolean(form.isActive);
  }
  const typeChanged = form.questionType && form.questionType !== original.questionType;
  if (typeChanged) {
    payload.questionType = form.questionType;
  }
  if (typeChanged || !areQuestionOptionsEqual(original.options || [], form.options || [])) {
    payload.options = normalizeQuestionOptions(form.options || []);
  }
  return payload;
}

/** Sort order that places a new question last, even when earlier deletions left gaps. */
export function nextQuestionSortOrder(questions = []) {
  const orders = (Array.isArray(questions) ? questions : []).map((q) => Number(q?.sortOrder) || 0);
  return orders.length ? Math.max(...orders) + 1 : 0;
}

export function buildQuestionReorderPayload(questions = []) {
  return {
    questionIds: (Array.isArray(questions) ? questions : []).map((q) => q.id).filter(Boolean),
  };
}

export function availableCourseStatusActions(status = "draft") {
  if (status === "active") return ["unpublish", "archive"];
  if (status === "archived") return ["unpublish", "publish"];
  return ["publish", "archive"];
}

export function evaluateCoursePublishReadiness({ units = [], quizzes = [], outcomes = [] } = {}) {
  const unitList = Array.isArray(units) ? units : [];
  const quizList = Array.isArray(quizzes) ? quizzes : [];
  const outcomeList = Array.isArray(outcomes) ? outcomes : [];

  const hasPublishedLesson = unitList.some(
    (u) => Boolean(u?.isPublished) && Array.isArray(u.lessons) && u.lessons.some((l) => Boolean(l?.isPublished)),
  );
  const emptyActiveQuizzes = quizList.filter((q) => q?.status === "active" && !canActivateQuiz(q));
  const noEmptyActiveQuizzes = emptyActiveQuizzes.length === 0;
  const hasOutcomes = outcomeList.some((o) => o?.isActive !== false);

  const checks = [
    {
      id: "published_lesson",
      label: "At least one published unit containing a published lesson",
      passed: hasPublishedLesson,
      warning: "No published unit contains a published lesson yet. Learners will not see any lessons until at least one unit and lesson are published.",
    },
    {
      id: "active_quizzes",
      label: "No active quiz without active questions",
      passed: noEmptyActiveQuizzes,
      warning: `${emptyActiveQuizzes.length} active ${emptyActiveQuizzes.length === 1 ? "quiz has" : "quizzes have"} no active questions.`,
    },
    {
      id: "learning_outcomes",
      label: "Learning outcomes added",
      passed: hasOutcomes,
      warning: "No active learning outcomes have been added to this course.",
    },
  ];

  return {
    ready: checks.every((c) => c.passed),
    checks,
  };
}

export function isValidHttpUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateLessonContent({ contentType = "text", externalUrl = "" } = {}) {
  const url = String(externalUrl || "").trim();
  if (contentType === "external_link") {
    if (!url) return "External URL is required when content type is External Link.";
    if (!isValidHttpUrl(url)) return "External URL must be a valid http:// or https:// address.";
  }
  if (contentType === "video" && url && !isValidHttpUrl(url)) {
    return "Video URL must be a valid http:// or https:// address.";
  }
  return null;
}

export function buildLessonContentPayload({
  contentType = "text",
  textContent = "",
  externalUrl = "",
  durationMinutes = "",
} = {}) {
  const payload = {
    contentType: LESSON_CONTENT_TYPES.includes(contentType) ? contentType : "text",
    textContent: String(textContent || "").trim() || null,
    externalUrl: String(externalUrl || "").trim() || null,
  };
  if (durationMinutes === "" || durationMinutes === null || durationMinutes === undefined) {
    payload.durationMinutes = null;
  } else {
    const mins = Number.parseInt(String(durationMinutes), 10);
    payload.durationMinutes = Number.isFinite(mins) && mins >= 1 ? mins : null;
  }
  return payload;
}

export function validateMaterialLink({ materialType = "external_link", externalUrl = "" } = {}, { isDocumentBacked = false } = {}) {
  if (isDocumentBacked) return null;
  const url = String(externalUrl || "").trim();
  if (materialType !== "text") {
    if (!url) return "Please provide an http:// or https:// URL for this material.";
    if (!isValidHttpUrl(url)) return "Material URL must be a valid http:// or https:// address.";
  } else if (url && !isValidHttpUrl(url)) {
    return "Material URL must be a valid http:// or https:// address.";
  }
  return null;
}

export function inferMaterialTypeFromFile(file) {
  const name = String(file?.name || "").trim().toLowerCase();
  return name.endsWith(".pdf") ? "pdf" : "document";
}

export function buildMaterialLinkPayload({
  materialType = "external_link",
  title = "",
  description = "",
  externalUrl = "",
} = {}) {
  const payload = {
    materialType: MATERIAL_LINK_TYPES.includes(materialType) ? materialType : "external_link",
    title: String(title || "").trim(),
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;
  const url = String(externalUrl || "").trim();
  if (url) payload.externalUrl = url;
  return payload;
}

export function buildMaterialUpdatePayload(
  { title, description, materialType, externalUrl } = {},
  { isDocumentBacked = false } = {},
) {
  const payload = {};
  if (title !== undefined) payload.title = String(title || "").trim();
  if (description !== undefined) {
    const desc = String(description || "").trim();
    payload.description = desc || null;
  }
  if (materialType !== undefined) payload.materialType = materialType;
  if (!isDocumentBacked && externalUrl !== undefined) {
    const url = String(externalUrl || "").trim();
    payload.externalUrl = url || null;
  }
  return payload;
}

export function buildMaterialUploadFields({
  organisationId = "",
  title = "",
  description = "",
  materialType = "document",
  visibility = "shared",
} = {}) {
  const fields = {
    organisationId: String(organisationId || "").trim(),
    materialType: MATERIAL_UPLOAD_TYPES.includes(materialType) ? materialType : "document",
    visibility: visibility === "internal" ? "internal" : "shared",
  };
  const trimmedTitle = String(title || "").trim();
  if (trimmedTitle) fields.title = trimmedTitle;
  const trimmedDesc = String(description || "").trim();
  if (trimmedDesc) fields.description = trimmedDesc;
  return fields;
}

export function canAccessCourseBuilder(isStaff, permissions) {
  return Boolean(
    isStaff &&
      permissions &&
      typeof permissions.has === "function" &&
      permissions.has("training.course.manage"),
  );
}

/**
 * Swap an item one position up (-1) or down (+1) and return a new array.
 */
export function swapArrayOrder(items = [], index, direction) {
  const list = Array.isArray(items) ? [...items] : [];
  const target = index + direction;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list;
  }
  const [moved] = list.splice(index, 1);
  list.splice(target, 0, moved);
  return list;
}

export function buildModuleReorderPayload(modules = []) {
  return {
    moduleIds: (Array.isArray(modules) ? modules : []).map((m) => m.id).filter(Boolean),
  };
}

export function buildLessonReorderPayload(lessons = []) {
  return {
    lessonIds: (Array.isArray(lessons) ? lessons : []).map((l) => l.id).filter(Boolean),
  };
}

export function buildModulePayload({ title, description = "", isPublished = false } = {}) {
  const payload = {
    title: String(title || "").trim(),
    isPublished: Boolean(isPublished),
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;
  else if (description === null) payload.description = null;
  return payload;
}

export function buildLessonCreatePayload({
  title,
  description = "",
  contentType = "text",
  textContent = "",
  externalUrl = "",
  durationMinutes = "",
  isPublished = false,
} = {}) {
  const payload = {
    title: String(title || "").trim(),
    contentType: LESSON_CONTENT_TYPES.includes(contentType) ? contentType : "text",
    isPublished: Boolean(isPublished),
  };
  const desc = String(description || "").trim();
  if (desc) payload.description = desc;

  const text = String(textContent || "").trim();
  if (text) payload.textContent = text;

  const url = String(externalUrl || "").trim();
  if (url) payload.externalUrl = url;

  if (durationMinutes !== "" && durationMinutes !== null && durationMinutes !== undefined) {
    const mins = Number.parseInt(String(durationMinutes), 10);
    if (Number.isFinite(mins) && mins >= 1) payload.durationMinutes = mins;
  }

  return payload;
}

export function buildLessonUpdatePayload({
  title,
  description,
  contentType,
  textContent,
  externalUrl,
  durationMinutes,
  isPublished,
} = {}) {
  const payload = {};
  if (title !== undefined) payload.title = String(title || "").trim();
  if (description !== undefined) {
    const desc = String(description || "").trim();
    payload.description = desc || null;
  }
  if (contentType !== undefined) payload.contentType = contentType;
  if (textContent !== undefined) {
    const text = String(textContent || "").trim();
    payload.textContent = text || null;
  }
  if (externalUrl !== undefined) {
    const url = String(externalUrl || "").trim();
    payload.externalUrl = url || null;
  }
  if (durationMinutes !== undefined) {
    if (durationMinutes === "" || durationMinutes === null) {
      payload.durationMinutes = null;
    } else {
      const mins = Number.parseInt(String(durationMinutes), 10);
      if (Number.isFinite(mins) && mins >= 1) payload.durationMinutes = mins;
    }
  }
  if (isPublished !== undefined) payload.isPublished = Boolean(isPublished);
  return payload;
}
