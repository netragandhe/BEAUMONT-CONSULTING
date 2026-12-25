import { useMemo, useState } from "react";
import { apiRequest, label } from "../../api";
import { EmptyState, PanelHeading, StatusPill } from "../SharedUI";
import CourseBuilderQuestionsEditor from "./CourseBuilderQuestionsEditor";
import {
  buildQuizCreatePayload,
  buildQuizUpdatePayload,
  canActivateQuiz,
  validateQuizForm,
} from "./courseBuilderUtils";

export default function CourseBuilderQuizzesPanel({
  courseId,
  units = [],
  quizzes = [],
  selectedQuizId = null,
  onSelectQuiz,
  token,
  onChanged,
  onNotice,
  onError,
}) {
  const allLessons = useMemo(() => {
    const out = [];
    for (const u of units) {
      for (const l of u.lessons || []) {
        out.push({ id: l.id, title: l.title, unitTitle: u.title });
      }
    }
    return out;
  }, [units]);

  const lessonTitleById = useMemo(
    () => new Map(allLessons.map((l) => [l.id, `${l.unitTitle} → ${l.title}`])),
    [allLessons],
  );

  const [showAdd, setShowAdd] = useState(false);
  const [addForm, setAddForm] = useState({
    title: "",
    description: "",
    lessonId: "",
    passingPercentage: 80,
    maxAttempts: "",
    timeLimitMinutes: "",
    shuffleQuestions: false,
    showResultsImmediately: true,
    showCorrectAnswersAfterSubmit: false,
  });

  const [editingQuizId, setEditingQuizId] = useState(null);
  const [editForm, setEditForm] = useState({
    title: "",
    description: "",
    lessonId: "",
    passingPercentage: 80,
    maxAttempts: "",
    timeLimitMinutes: "",
    shuffleQuestions: false,
    showResultsImmediately: true,
    showCorrectAnswersAfterSubmit: false,
    status: "draft",
  });

  const [busy, setBusy] = useState(false);
  const [deleteConflict, setDeleteConflict] = useState(null); // { quiz, message }

  async function handleCreate(e) {
    e.preventDefault();
    if (busy) return;
    onError("");
    onNotice("");
    const errText = validateQuizForm(addForm);
    if (errText) {
      onError(errText);
      return;
    }
    setBusy(true);
    setDeleteConflict(null);
    try {
      const res = await apiRequest(`/admin/courses/${encodeURIComponent(courseId)}/quizzes`, {
        token,
        method: "POST",
        body: buildQuizCreatePayload({ ...addForm, status: "draft" }),
      });
      setAddForm({
        title: "",
        description: "",
        lessonId: "",
        passingPercentage: 80,
        maxAttempts: "",
        timeLimitMinutes: "",
        shuffleQuestions: false,
        showResultsImmediately: true,
        showCorrectAnswersAfterSubmit: false,
      });
      setShowAdd(false);
      onNotice(`Quiz "${res?.data?.title || "Quiz"}" created.`);
      if (res?.data?.id && onSelectQuiz) onSelectQuiz(res.data.id);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(quiz) {
    setEditingQuizId(quiz.id);
    setDeleteConflict(null);
    setEditForm({
      title: quiz.title || "",
      description: quiz.description || "",
      lessonId: quiz.lessonId || "",
      passingPercentage: quiz.passingPercentage ?? 80,
      maxAttempts: quiz.maxAttempts ?? "",
      timeLimitMinutes: quiz.timeLimitMinutes ?? "",
      shuffleQuestions: Boolean(quiz.shuffleQuestions),
      showResultsImmediately: quiz.showResultsImmediately !== false,
      showCorrectAnswersAfterSubmit: Boolean(quiz.showCorrectAnswersAfterSubmit),
      status: quiz.status || "draft",
    });
  }

  async function handleUpdate(e) {
    e.preventDefault();
    if (busy || !editingQuizId) return;
    onError("");
    onNotice("");
    const errText = validateQuizForm(editForm);
    if (errText) {
      onError(errText);
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/admin/quizzes/${encodeURIComponent(editingQuizId)}`, {
        token,
        method: "PATCH",
        body: buildQuizUpdatePayload(editForm),
      });
      setEditingQuizId(null);
      onNotice("Quiz updated.");
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(quiz, nextStatus) {
    if (busy) return;
    onError("");
    onNotice("");
    if (nextStatus === "active" && !canActivateQuiz(quiz)) {
      onError("Cannot activate a quiz that has no active questions. Add or activate at least one question first.");
      return;
    }
    setBusy(true);
    setDeleteConflict(null);
    try {
      await apiRequest(`/admin/quizzes/${encodeURIComponent(quiz.id)}`, {
        token,
        method: "PATCH",
        body: { status: nextStatus },
      });
      onNotice(`Quiz "${quiz.title}" marked ${label(nextStatus)}.`);
      onChanged();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(quiz) {
    if (busy) return;
    if (!window.confirm(`Delete quiz "${quiz.title}"?`)) return;
    setBusy(true);
    setDeleteConflict(null);
    onError("");
    onNotice("");
    try {
      await apiRequest(`/admin/quizzes/${encodeURIComponent(quiz.id)}`, {
        token,
        method: "DELETE",
      });
      if (selectedQuizId === quiz.id && onSelectQuiz) onSelectQuiz(null);
      onNotice(`Deleted quiz "${quiz.title}".`);
      onChanged();
    } catch (err) {
      if (err.status === 409) {
        setDeleteConflict({ quiz, message: err.message });
      } else {
        onError(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel module-panel" style={{ marginTop: 18 }} aria-labelledby="builder-quizzes-heading">
      <PanelHeading
        title="Quizzes & questions"
        subtitle="Create course or lesson quizzes, configure pass marks, and edit questions."
        actions={
          <button
            type="button"
            className="button button-primary button-small"
            disabled={busy}
            onClick={() => {
              setDeleteConflict(null);
              setShowAdd((v) => !v);
            }}
          >
            {showAdd ? "Cancel" : "Add quiz"}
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
            {deleteConflict.message} You can archive this quiz instead to preserve existing learner attempts.
          </span>
          {deleteConflict.quiz.status !== "archived" && (
            <button
              type="button"
              className="button button-secondary button-small"
              disabled={busy}
              onClick={() => handleStatusChange(deleteConflict.quiz, "archived")}
            >
              Archive
            </button>
          )}
        </div>
      )}

      {showAdd && (
        <form className="inset-panel form-grid" style={{ marginBottom: 14 }} onSubmit={handleCreate}>
          <div className="field-group">
            <label htmlFor="new-quiz-title">Quiz title *</label>
            <input
              id="new-quiz-title"
              className="organisation-control"
              required
              maxLength={200}
              value={addForm.title}
              onChange={(e) => setAddForm((f) => ({ ...f, title: e.target.value }))}
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-quiz-lesson">Linked lesson (optional)</label>
            <select
              id="new-quiz-lesson"
              className="organisation-control"
              value={addForm.lessonId}
              onChange={(e) => setAddForm((f) => ({ ...f, lessonId: e.target.value }))}
            >
              <option value="">Whole course</option>
              {allLessons.map((l) => (
                <option key={l.id} value={l.id}>{l.unitTitle} → {l.title}</option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="new-quiz-pass">Passing % (0–100)</label>
            <input
              id="new-quiz-pass"
              type="number"
              min={0}
              max={100}
              className="organisation-control"
              value={addForm.passingPercentage}
              onChange={(e) => setAddForm((f) => ({ ...f, passingPercentage: e.target.value }))}
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-quiz-attempts">Max attempts (blank = unlimited)</label>
            <input
              id="new-quiz-attempts"
              type="number"
              min={1}
              max={100}
              className="organisation-control"
              value={addForm.maxAttempts}
              onChange={(e) => setAddForm((f) => ({ ...f, maxAttempts: e.target.value }))}
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-quiz-time">Time limit minutes (blank = none)</label>
            <input
              id="new-quiz-time"
              type="number"
              min={1}
              max={600}
              className="organisation-control"
              value={addForm.timeLimitMinutes}
              onChange={(e) => setAddForm((f) => ({ ...f, timeLimitMinutes: e.target.value }))}
            />
          </div>
          <div className="field-group field-full">
            <label htmlFor="new-quiz-desc">Description</label>
            <textarea
              id="new-quiz-desc"
              rows={2}
              maxLength={5000}
              className="organisation-control organisation-textarea"
              value={addForm.description}
              onChange={(e) => setAddForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>
          <div className="field-group field-full checkbox-group-row">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={addForm.shuffleQuestions}
                onChange={(e) => setAddForm((f) => ({ ...f, shuffleQuestions: e.target.checked }))}
              />
              Shuffle questions
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={addForm.showResultsImmediately}
                onChange={(e) => setAddForm((f) => ({ ...f, showResultsImmediately: e.target.checked }))}
              />
              Show results immediately
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={addForm.showCorrectAnswersAfterSubmit}
                onChange={(e) => setAddForm((f) => ({ ...f, showCorrectAnswersAfterSubmit: e.target.checked }))}
              />
              Show correct answers after submit
            </label>
          </div>
          <div className="button-row field-full">
            <button type="submit" className="button button-primary button-small" disabled={busy}>
              {busy ? "Creating…" : "Create quiz (draft)"}
            </button>
          </div>
        </form>
      )}

      {quizzes.length ? (
        <div className="compact-list">
          {quizzes.map((quiz) => {
            const isEditing = editingQuizId === quiz.id;
            const isSelected = selectedQuizId === quiz.id;
            const linkedLabel = quiz.lessonId
              ? (lessonTitleById.get(quiz.lessonId) || "Linked lesson")
              : "Whole course";

            return (
              <div
                key={quiz.id}
                className={`builder-unit-card ${isSelected ? "builder-unit-card-active" : ""}`}
              >
                {isEditing ? (
                  <form className="form-grid" onSubmit={handleUpdate}>
                    <div className="field-group">
                      <label htmlFor={`edit-quiz-title-${quiz.id}`}>Quiz title *</label>
                      <input
                        id={`edit-quiz-title-${quiz.id}`}
                        className="organisation-control"
                        required
                        maxLength={200}
                        value={editForm.title}
                        onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-quiz-lesson-${quiz.id}`}>Linked lesson</label>
                      <select
                        id={`edit-quiz-lesson-${quiz.id}`}
                        className="organisation-control"
                        value={editForm.lessonId}
                        onChange={(e) => setEditForm((f) => ({ ...f, lessonId: e.target.value }))}
                      >
                        <option value="">Whole course</option>
                        {allLessons.map((l) => (
                          <option key={l.id} value={l.id}>{l.unitTitle} → {l.title}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-quiz-pass-${quiz.id}`}>Passing %</label>
                      <input
                        id={`edit-quiz-pass-${quiz.id}`}
                        type="number"
                        min={0}
                        max={100}
                        className="organisation-control"
                        value={editForm.passingPercentage}
                        onChange={(e) => setEditForm((f) => ({ ...f, passingPercentage: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-quiz-attempts-${quiz.id}`}>Max attempts</label>
                      <input
                        id={`edit-quiz-attempts-${quiz.id}`}
                        type="number"
                        min={1}
                        max={100}
                        className="organisation-control"
                        value={editForm.maxAttempts}
                        onChange={(e) => setEditForm((f) => ({ ...f, maxAttempts: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor={`edit-quiz-time-${quiz.id}`}>Time limit (mins)</label>
                      <input
                        id={`edit-quiz-time-${quiz.id}`}
                        type="number"
                        min={1}
                        max={600}
                        className="organisation-control"
                        value={editForm.timeLimitMinutes}
                        onChange={(e) => setEditForm((f) => ({ ...f, timeLimitMinutes: e.target.value }))}
                      />
                    </div>
                    <div className="field-group field-full">
                      <label htmlFor={`edit-quiz-desc-${quiz.id}`}>Description</label>
                      <textarea
                        id={`edit-quiz-desc-${quiz.id}`}
                        rows={2}
                        maxLength={5000}
                        className="organisation-control organisation-textarea"
                        value={editForm.description}
                        onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                      />
                    </div>
                    <div className="field-group field-full checkbox-group-row">
                      <label className="checkbox-inline">
                        <input
                          type="checkbox"
                          checked={editForm.shuffleQuestions}
                          onChange={(e) => setEditForm((f) => ({ ...f, shuffleQuestions: e.target.checked }))}
                        />
                        Shuffle questions
                      </label>
                      <label className="checkbox-inline">
                        <input
                          type="checkbox"
                          checked={editForm.showResultsImmediately}
                          onChange={(e) => setEditForm((f) => ({ ...f, showResultsImmediately: e.target.checked }))}
                        />
                        Show results immediately
                      </label>
                      <label className="checkbox-inline">
                        <input
                          type="checkbox"
                          checked={editForm.showCorrectAnswersAfterSubmit}
                          onChange={(e) => setEditForm((f) => ({ ...f, showCorrectAnswersAfterSubmit: e.target.checked }))}
                        />
                        Show correct answers after submit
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
                        onClick={() => setEditingQuizId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="builder-item-header">
                      <strong>{quiz.title}</strong>
                      <div className="button-row">
                        <StatusPill status={quiz.status || "draft"}>{label(quiz.status || "draft")}</StatusPill>
                        <StatusPill status="info">{linkedLabel}</StatusPill>
                      </div>
                    </div>
                    {quiz.description && <p className="muted builder-item-desc">{quiz.description}</p>}
                    <div className="builder-item-meta">
                      <span>
                        {quiz.questionCount ?? 0} questions · {quiz.totalMarks ?? 0} total marks · Pass:{" "}
                        {quiz.passingPercentage ?? 80}%
                      </span>
                    </div>
                    <div className="button-row" style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className={`button button-small ${isSelected ? "button-primary" : "button-secondary"}`}
                        disabled={busy}
                        onClick={() => onSelectQuiz && onSelectQuiz(isSelected ? null : quiz.id)}
                      >
                        {isSelected ? "Hide questions" : "Manage questions"}
                      </button>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => startEdit(quiz)}
                      >
                        Edit
                      </button>
                      {quiz.status !== "active" && (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={busy}
                          onClick={() => handleStatusChange(quiz, "active")}
                        >
                          Activate
                        </button>
                      )}
                      {quiz.status !== "archived" && (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={busy}
                          onClick={() => handleStatusChange(quiz, "archived")}
                        >
                          Archive
                        </button>
                      )}
                      <button
                        type="button"
                        className="button button-danger button-small"
                        disabled={busy}
                        onClick={() => handleDelete(quiz)}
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
          title="No quizzes yet"
          detail="Create a quiz above to add assessment questions to this course."
        />
      )}

      {selectedQuizId && (
        <CourseBuilderQuestionsEditor
          quizId={selectedQuizId}
          token={token}
          onQuizChanged={onChanged}
          onNotice={onNotice}
          onError={onError}
        />
      )}
    </section>
  );
}
