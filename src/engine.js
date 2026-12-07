// Port of the original Rust ReviewEngine (src/engine.rs) to browser JavaScript.
// Pure functions: exam data + progress in, results out.

export function computeMastery(attempts, correct, streak) {
  if (!attempts) return "Unseen";
  const accuracy = correct / attempts;
  if (correct >= 2 && streak >= 2 && accuracy >= 0.75) return "Mastered";
  if (accuracy >= 0.5) return "Developing";
  return "Needs Practice";
}

export const emptyProgress = () => ({
  attempts: 0,
  correct: 0,
  streak: 0,
  mastery: "Unseen",
  last_answered: null,
});

export function updateProgress(prev, isCorrect) {
  const p = { ...emptyProgress(), ...(prev || {}) };
  p.attempts += 1;
  if (isCorrect) {
    p.correct += 1;
    p.streak += 1;
  } else {
    p.streak = 0;
  }
  p.mastery = computeMastery(p.attempts, p.correct, p.streak);
  p.last_answered = new Date().toISOString();
  return p;
}

export function normalizeExam(raw, fallbackTitle) {
  const isArray = Array.isArray(raw);
  const questions = (isArray ? raw : raw.questions || []).map((q, i) => ({
    ...q,
    id: q.id ?? i + 1,
    type: (q.type || "concept").trim() || "concept",
    options: q.options || {},
    answer: String(q.answer ?? ""),
  }));
  const title = (!isArray && (raw.exam || raw.title)) || fallbackTitle;
  return { exam: title, questions };
}

export const isSolving = (q) => q.type.trim().toLowerCase() === "solving";

export function shouldShowOptions(q, mcMode) {
  if (mcMode === "y") return true;
  if (mcMode === "n") return false;
  return !isSolving(q);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function shuffleOptions(q) {
  const keys = Object.keys(q.options).sort();
  const texts = keys.map((k) => q.options[k]);
  const origKey = q.answer.trim().toUpperCase();
  const origText = q.options[origKey] ?? "";
  const shuffled = shuffle(texts);
  const opts = {};
  let newKey = origKey;
  keys.forEach((k, i) => {
    opts[k] = shuffled[i];
    if (shuffled[i] === origText) newKey = k;
  });
  return { options: opts, correctKey: newKey };
}

// progressMap: { [questionId]: progress }
export function summarize(exam, progressMap, sessionsCompleted) {
  const counts = { Mastered: 0, Developing: 0, "Needs Practice": 0, Unseen: 0 };
  let attempts = 0;
  let correct = 0;
  for (const q of exam.questions) {
    const p = progressMap[String(q.id)] || emptyProgress();
    counts[computeMastery(p.attempts, p.correct, p.streak)] += 1;
    attempts += p.attempts;
    correct += p.correct;
  }
  return {
    exam: exam.exam,
    total_questions: exam.questions.length,
    sessions_completed: sessionsCompleted || 0,
    total_attempts: attempts,
    total_correct: correct,
    overall_accuracy: attempts ? Math.round((correct / attempts) * 1000) / 10 : 0,
    counts,
  };
}

export function buildSession(exam, progressMap, { mc, mode, shuffleQ, shuffleC }) {
  const masteryOf = (q) => {
    const p = progressMap[String(q.id)] || emptyProgress();
    return computeMastery(p.attempts, p.correct, p.streak);
  };

  let pool = exam.questions;
  if (mode === "w") {
    const weak = pool.filter((q) => masteryOf(q) !== "Mastered");
    if (weak.length) pool = weak;
  }
  if (shuffleQ === "y") pool = shuffle(pool);

  return pool.map((q) => {
    const hasOpts = Object.keys(q.options).length > 0;
    const { options, correctKey } =
      shuffleC === "y" && hasOpts
        ? shuffleOptions(q)
        : { options: { ...q.options }, correctKey: q.answer.trim().toUpperCase() };
    return {
      id: q.id,
      question: q.question || q.prompt || "",
      explanation: q.explanation || "",
      is_solving: isSolving(q),
      show_options: shouldShowOptions(q, mc),
      mastery: masteryOf(q),
      options,
      correct_key: correctKey,
      numeric_answer: q.numeric_answer ?? null,
      rel_tol: q.rel_tol ?? null,
      abs_tol: q.abs_tol ?? null,
    };
  });
}

export const normalizeText = (t) => t.split(/\s+/).filter(Boolean).join(" ").toLowerCase();

export function extractNumbers(text) {
  const matches = text.toLowerCase().match(/[-+]?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g) || [];
  return matches.map(Number).filter((n) => Number.isFinite(n));
}

// pq is a prepared question from buildSession().
export function evaluateAnswer(userAns, pq) {
  const corrKey = pq.correct_key.trim().toUpperCase();
  const correctText = pq.options[corrKey] ?? "";

  if (pq.show_options) {
    return userAns.trim().toUpperCase() === corrKey
      ? { isCorrect: true, matchType: "exact", correctText }
      : { isCorrect: false, matchType: "wrong", correctText };
  }

  const cleaned = normalizeText(userAns);
  if (Object.prototype.hasOwnProperty.call(pq.options, cleaned.toUpperCase())) {
    const ok = cleaned.toUpperCase() === corrKey;
    return { isCorrect: ok, matchType: ok ? "exact" : "wrong", correctText };
  }

  if (correctText && cleaned === normalizeText(correctText)) {
    return { isCorrect: true, matchType: "exact", correctText };
  }

  if (pq.is_solving) {
    const userNums = extractNumbers(userAns);
    const targets = pq.numeric_answer != null ? [pq.numeric_answer] : extractNumbers(correctText);
    const relTol = pq.rel_tol ?? 0.03;
    const absTol = pq.abs_tol ?? 0.05;
    if (userNums.length && targets.length) {
      const u = userNums[0];
      for (const t of targets) {
        const diff = Math.abs(u - t);
        if (diff <= Math.max(absTol, relTol * Math.abs(t))) {
          return { isCorrect: true, matchType: diff === 0 ? "exact" : "near", correctText };
        }
      }
    }
  }
  return { isCorrect: false, matchType: "wrong", correctText };
}
