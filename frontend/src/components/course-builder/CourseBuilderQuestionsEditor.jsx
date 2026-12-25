import { useEffect, useState } from "react";
import { apiRequest, label } from "../../api";
import { EmptyState, ErrorPanel, PageLoading, PanelHeading, StatusPill } from "../SharedUI";
import {
  CREATABLE_QUESTION_TYPES,
  buildQuestionCreatePayload,
  buildQuestionReorderPayload,
  buildQuestionUpdatePayload,
  nextQuestionSortOrder,
  swapArrayOrder,
  validateQuestionForm,
} from "./courseBuilderUtils";

function defaultOptionsForType(questionType) {
  if (questionType === "true_false") {
    return [
      { optionText: "True", isCorrect: true },
      { optionText: "False", isCorrect: false },
    ];
  }
  return [
    { optionText: "", isCorrect: true },
    { optionText: "", isCorrect: false },
  ];
}

function QuestionOptionsEditor({ prefix, questionType, options, onChange }) {
  function setOption(idx, patch) {
    const next = options.map((opt, i) => {
      if (i !== idx) {
        // For single_choice / true_false, selecting one correct option unchecks the others.
        if (patch.isCorrect && (questionType === "single_choice" || questionType === "true_false")) {
          return { ...opt, isCorrect: false };
        }
        return opt;
      }
      return { ...opt, ...patch };
    });
    onChange(next);
  }

  function addOption() {
    if (options.length >= 20) return;
    onChange([...options, { optionText: "", isCorrect: false }]);
  }

  function removeOption(idx) {
    if (options.length <= 2) return;
    onChange(options.filter((_, i) => i !== idx));
  }

  return (
    <div className="field-group field-full">
      <div className="picker-header-row">
        <span className="meta-label">Options (max 20)</span>
        {questionType !== "true_false" && options.length < 20 && (
          <button type="button" className="button button-secondary button-small" onClick={addOption}>
            Add option
          </button>
        )}
      </div>
      <div className="stack-sm" style={{ marginTop: 6 }}>
        {options.map((opt, idx) => (
          <div key={`${prefix}-${idx}`} className="inline-form wrap-form">
            <label className="checkbox-inline" title="Mark as correct">
              <input
                type={questionType === "multiple_choice" ? "checkbox" : "radio"}
                name={`${prefix}-correct`}
                checked={Boolean(opt.isCorrect)}
                onChange={(e) => setOption(idx, { isCorrect: e.target.checked })}
              />
              Correct
            </label>
            <input
              type="text"
              className="organisation-control"
              required
              maxLength={1000}
              aria-label={`Option ${idx + 1} text`}
              placeholder={`Option ${idx + 1}`}
              value={opt.optionText}
              onChange={(e) => setOption(idx, { optionText: e.target.value })}
            />
            {questionType !== "true_false" && options.length > 2 && (
              <button
                type="button"
                className="button button-secondary button-small"
                onClick={() => removeOption(idx)}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CourseBuilderQuestionsEditor({
  quizId,
  token,
  onQuizChanged,
  onNotice,
  onError,
}) {
  const [state, setState] = useState({ status: "loading", quiz: null, error: "" });
  const [reload, setReload] = useState(0);

  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({
    questionText: "",
    questionType: "single_choice",
    marks: 1,
    explanation: "",
    isActive: true,
    options: defaultOptionsForType("single_choice"),
  });

  const [editingQuestion, setEditingQuestion] = useState(null);
  const [editForm, setEditForm] = useState({
    questionText: "",
    questionType: "single_choice",
    marks: 1,
    explanation: "",
    isActive: true,
    options: [],
  });

  const [busy, setBusy] = useState(false);
  const [deleteConflict, setDeleteConflict] = useState(null); // { question, message }

  useEffect(() => {
    if (!quizId) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, status: s.quiz?.id === quizId ? "ready" : "loading", error: "" }));
    setShowAdd(false);
    setEditingQuestion(null);
    setDeleteConflict(null);

    apiRequest(`/admin/quizzes/${encodeURIComponent(quizId)}`, { token, signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "ready", quiz: res?.data || null, error: "" });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "error", quiz: null, error: err.message });
        }
      });
    return () => controller.abort();
  }, [quizId, reload, token]);

  if (!quizId) return null;

  const quiz = state.quiz;
  const questions = Array.isArray(quiz?.questions) ? quiz.questions : [];

  function handleAddTypeChange(nextType) {
    setAddForm((f) => ({
      ...f,
      questionType: nextType,
      options: nextType === "true_false"
        ? defaultOptionsForType("true_false")
        : f.questionType === "true_false"
          ? defaultOptionsForType(nextType)
          : f.options,
    }));
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (busy) return;
    onError("");
    onNotice("");
    const errText = validateQuestionForm(addForm);
    if (errText) {
      onError(errText);
      return;
    }

    setBusy(true);
    try {
      await apiRequest(`/admin/quizzes/${encodeURIComponent(quizId)}/questions`, {
        token,
        method: "POST",
        body: buildQuestionCreatePayload({
          ...addForm,
          sortOrder: nextQuestionSortOrder(questions),
        }),
      });
      setAddForm({
        questionText: "",
        questionType: "single_choice",
        marks: 1,
        explanation: "",
        isActive: true,
        options: defaultOptionsForType("single_choice"),
      });
      setShowAdd(false);
      onNotice("Question added.");
      setReload((r) => r + 1);
      if (onQuizChanged) onQuizChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(q) {
    setEditingQuestion(q);
    setDeleteConflict(null);
    setEditForm({
      questionText: q.questionText || "",
      questionType: q.questionType || "single_choice",
      marks: q.marks ?? 1,
      explanation: q.explanation || "",
      isActive: q.isActive !== false,
      options: (q.options || []).map((o) => ({ optionText: o.optionText || "", isCorrect: Boolean(o.isCorrect) })),
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (busy || !editingQuestion) return;
    onError("");
    onNotice("");

    const errText = validateQuestionForm(editForm);
    if (errText) {
      onError(errText);
      return;
    }
    const patch = buildQuestionUpdatePayload(editingQuestion, editForm);
    if (Object.keys(patch).length === 0) {
      setEditingQuestion(null);
      return;
    }

    setBusy(true);
    try {
      await apiRequest(
        `/admin/quizzes/${encodeURIComponent(quizId)}/questions/${encodeURIComponent(editingQuestion.id)}`,
        {
          token,
          method: "PATCH",
          body: patch,
        },
      );
      setEditingQuestion(null);
      onNotice("Question updated.");
      setReload((r) => r + 1);
      if (onQuizChanged) onQuizChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetActive(q, nextActive) {
    if (busy) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/quizzes/${encodeURIComponent(quizId)}/questions/${encodeURIComponent(q.id)}`,
        {
          token,
          method: "PATCH",
          body: { isActive: nextActive },
        },
      );
      onNotice(nextActive ? "Question activated." : "Question deactivated.");
      setReload((r) => r + 1);
      if (onQuizChanged) onQuizChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(q) {
    if (busy) return;
    if (!window.confirm(`Delete question "${q.questionText}"?`)) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      await apiRequest(
        `/admin/quizzes/${encodeURIComponent(quizId)}/questions/${encodeURIComponent(q.id)}`,
        { token, method: "DELETE" },
      );
      onNotice("Question deleted.");
      setReload((r) => r + 1);
      if (onQuizChanged) onQuizChanged();
    } catch (err) {
      if (err.status === 409) {
        setDeleteConflict({ question: q, message: err.message });
      } else {
        onError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleMove(index, direction) {
    if (busy) return;
    const reordered = swapArrayOrder(questions, index, direction);
    if (reordered === questions) return;
    setBusy(true);
    onError("");
    onNotice("");
    try {
      await apiRequest(`/admin/quizzes/${encodeURIComponent(quizId)}/questions/reorder`, {
        token,
        method: "PUT",
        body: buildQuestionReorderPayload(reordered),
      });
      onNotice("Question order updated.");
      setReload((r) => r + 1);
      if (onQuizChanged) onQuizChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inset-panel" style={{ marginTop: 16 }}>
      <PanelHeading
        title={`Questions · ${quiz?.title || "Quiz"}`}
        subtitle="Add, edit, reorder, activate/deactivate, or remove quiz questions."
        actions={
          <button
            type="button"
            className="button button-primary button-small"
            disabled={busy || state.status !== "ready"}
            onClick={() => {
              setDeleteConflict(null);
              setShowAdd((v) => !v);
            }}
          >
            {showAdd ? "Cancel" : "Add question"}
          </button>
        }
      />

      {deleteConflict && (
        <div
          className="alert alert-warning module-notice"
          role="alert"
          style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}
        >
          <span>
            {deleteConflict.message} You can deactivate this question instead so existing attempts remain intact.
          </span>
          {deleteConflict.question.isActive !== false && (
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={busy}
              onClick={() => handleSetActive(deleteConflict.question, false)}
            >
              Deactivate
            </button>
          )}
        </div>
      )}

      {showAdd && (
        <form className="panel form-grid" style={{ padding: 14, marginBottom: 14 }} onSubmit={handleCreate}>
          <div className="field-group field-full">
            <label htmlFor="new-q-text">Question text *</label>
            <textarea
              id="new-q-text"
              rows={2}
              required
              maxLength={5000}
              className="organisation-control organisation-textarea"
              value={addForm.questionText}
              onChange={(e) => setAddForm((f) => ({ ...f, questionText: e.target.value }))}
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-q-type">Question type</label>
            <select
              id="new-q-type"
              className="organisation-control"
              value={addForm.questionType}
              onChange={(e) => handleAddTypeChange(e.target.value)}
            >
              {CREATABLE_QUESTION_TYPES.map((t) => (
                <option key={t} value={t}>{label(t)}</option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="new-q-marks">Marks (1–1000)</label>
            <input
              id="new-q-marks"
              type="number"
              min={1}
              max={1000}
              required
              className="organisation-control"
              value={addForm.marks}
              onChange={(e) => setAddForm((f) => ({ ...f, marks: e.target.value }))}
            />
          </div>

          <QuestionOptionsEditor
            prefix="add-q"
            questionType={addForm.questionType}
            options={addForm.options}
            onChange={(nextOptions) => setAddForm((f) => ({ ...f, options: nextOptions }))}
          />

          <div className="field-group field-full">
            <label htmlFor="new-q-exp">Explanation (optional)</label>
            <input
              id="new-q-exp"
              className="organisation-control"
              maxLength={5000}
              value={addForm.explanation}
              onChange={(e) => setAddForm((f) => ({ ...f, explanation: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={addForm.isActive}
                onChange={(e) => setAddForm((f) => ({ ...f, isActive: e.target.checked }))}
              />
              Active
            </label>
          </div>
          <div className="button-row field-full">
            <button type="submit" className="button button-primary button-small" disabled={busy}>
              {busy ? "Saving…" : "Save question"}
            </button>
          </div>
        </form>
      )}

      {state.status === "loading" && <PageLoading compact message="Loading questions…" />}
      {state.status === "error" && (
        <ErrorPanel message={state.error} onRetry={() => setReload((r) => r + 1)} />
      )}
      {state.status === "ready" && (questions.length ? (
        <div className="compact-list">
          {questions.map((q, idx) => {
            const isShortAnswer = q.questionType === "short_answer";
            const isEditing = editingQuestion?.id === q.id;

            return (
              <div key={q.id} className="builder-unit-card">
                {isEditing ? (
                  <form className="form-grid" onSubmit={handleUpdate}>
                    <div className="field-group field-full">
                      <label htmlFor={`edit-q-text-${q.id}`}>Question text *</label>
                      <textarea
                        id={`edit-q-text-${q.id}`}
                        rows={2}
                        required
                        maxLength={5000}
                        className="organisation-control organisation-textarea"
                        value={editForm.questionText}
                        onChange={(e) => setEditForm((f) => ({ ...f, questionText: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-q-type-${q.id}`}>Question type</label>
                      <select
                        id={`edit-q-type-${q.id}`}
                        className="organisation-control"
                        value={editForm.questionType}
                        onChange={(e) =>
                          setEditForm((f) => ({
                            ...f,
                            questionType: e.target.value,
                            options: e.target.value === "true_false" ? defaultOptionsForType("true_false") : f.options,
                          }))
                        }
                      >
                        {CREATABLE_QUESTION_TYPES.map((t) => (
                          <option key={t} value={t}>{label(t)}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-q-marks-${q.id}`}>Marks (1–1000)</label>
                      <input
                        id={`edit-q-marks-${q.id}`}
                        type="number"
                        min={1}
                        max={1000}
                        required
                        className="organisation-control"
                        value={editForm.marks}
                        onChange={(e) => setEditForm((f) => ({ ...f, marks: e.target.value }))}
                      />
                    </div>

                    <QuestionOptionsEditor
                      prefix={`edit-q-${q.id}`}
                      questionType={editForm.questionType}
                      options={editForm.options}
                      onChange={(nextOptions) => setEditForm((f) => ({ ...f, options: nextOptions }))}
                    />

                    <div className="field-group field-full">
                      <label htmlFor={`edit-q-exp-${q.id}`}>Explanation</label>
                      <input
                        id={`edit-q-exp-${q.id}`}
                        className="organisation-control"
                        maxLength={5000}
                        value={editForm.explanation}
                        onChange={(e) => setEditForm((f) => ({ ...f, explanation: e.target.value }))}
                      />
                    </div>
                    <div className="field-group field-full">
                      <label className="checkbox-inline">
                        <input
                          type="checkbox"
                          checked={editForm.isActive}
                          onChange={(e) => setEditForm((f) => ({ ...f, isActive: e.target.checked }))}
                        />
                        Active
                      </label>
                    </div>
                    <div className="button-row field-full">
                      <button type="submit" className="button button-primary button-small" disabled={busy}>
                        Save
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => setEditingQuestion(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="builder-item-header">
                      <strong>{idx + 1}. {q.questionText}</strong>
                      <div className="button-row">
                        <StatusPill status="info">{label(q.questionType)}</StatusPill>
                        <StatusPill status="default">{q.marks} {q.marks === 1 ? "mark" : "marks"}</StatusPill>
                        <StatusPill status={q.isActive !== false ? "active" : "archived"}>
                          {q.isActive !== false ? "Active" : "Inactive"}
                        </StatusPill>
                      </div>
                    </div>

                    {isShortAnswer ? (
                      <p className="muted builder-item-desc">
                        Short-answer questions are read-only because the backend has no endpoint for staff to read written answers, so they cannot be graded.
                      </p>
                    ) : (
                      Array.isArray(q.options) && q.options.length > 0 && (
                        <ul className="skipped-learners-list" style={{ marginTop: 6 }}>
                          {q.options.map((opt, optIdx) => (
                            <li key={opt.id || optIdx}>
                              {opt.optionText}{" "}
                              {opt.isCorrect && <strong>(Correct)</strong>}
                            </li>
                          ))}
                        </ul>
                      )
                    )}

                    {q.explanation && (
                      <p className="muted builder-item-desc">Explanation: {q.explanation}</p>
                    )}

                    <div className="button-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === 0}
                        aria-label={`Move question ${idx + 1} up`}
                        onClick={() => handleMove(idx, -1)}
                      >
                        Up
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy || idx === questions.length - 1}
                        aria-label={`Move question ${idx + 1} down`}
                        onClick={() => handleMove(idx, 1)}
                      >
                        Down
                      </button>
                      {!isShortAnswer && (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={busy}
                          onClick={() => startEdit(q)}
                        >
                          Edit
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => handleSetActive(q, q.isActive === false)}
                      >
                        {q.isActive !== false ? "Deactivate" : "Activate"}
                      </button>
                      <button
                        type="button"
                        className="button button-danger button-small"
                        disabled={busy}
                        onClick={() => handleDelete(q)}
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title="No questions yet"
          detail="Add at least one active question before activating this quiz."
        />
      ))}
    </div>
  );
}
