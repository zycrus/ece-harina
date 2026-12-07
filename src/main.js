import "./style.css";
import { initSlots, rewardCorrect } from "./slots.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { auth, firebaseEnabled } from "./firebase.js";
import { loadProgress, saveProgress } from "./store.js";
import { fetchBank, listBanks } from "./banks.js";
import {
  buildSession,
  evaluateAnswer,
  normalizeExam,
  summarize,
  updateProgress,
} from "./engine.js";

const $ = (id) => document.getElementById(id);
initSlots($("slotsPanel"));

const state = {
  settings: { mc: "ad", mode: "w", shuffleQ: "y", shuffleC: "y" },
  manifest: [],
  fileId: "",
  exam: null,
  examCache: {},
  progress: { sessions_completed: 0, questions: {} },
  questions: [],
  index: 0,
  score: 0,
  answered: false,
  user: null,
  authMode: "signin",
};

// ---------- helpers ----------
const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function loadExam(id) {
  if (state.examCache[id]) return state.examCache[id];
  const entry = state.manifest.find((e) => e.id === id);
  const raw = await fetchBank(id);
  const exam = normalizeExam(raw, entry?.exam || id.toUpperCase());
  state.examCache[id] = exam;
  return exam;
}

function selectPill(group, val, el) {
  state.settings[group] = val;
  document
    .querySelectorAll(`.pill-group[data-group="${group}"] .pill`)
    .forEach((p) => p.classList.remove("active"));
  el.classList.add("active");
}

// ---------- auth UI ----------
function setAuthMessage(msg, isInfo = false) {
  const el = $("authErrorMsg");
  if (!msg) {
    el.textContent = "";
    el.classList.add("hidden");
    el.classList.remove("is-info");
    return;
  }
  el.textContent = msg;
  el.classList.remove("hidden");
  el.classList.toggle("is-info", isInfo);
}

function setAuthTab(mode) {
  state.authMode = mode;
  const signup = mode === "signup";
  $("tabSignUp").classList.toggle("active", signup);
  $("tabSignIn").classList.toggle("active", !signup);
  $("authSubmitBtn").textContent = signup ? "Create Account" : "Sign In with Email";
  $("authPassword").setAttribute("autocomplete", signup ? "new-password" : "current-password");
  setAuthMessage("");
}

function openAuthModal() {
  setAuthTab("signin");
  $("authModal").classList.remove("hidden");
  setTimeout(() => $("authEmail")?.focus(), 20);
}

function closeAuthModal() {
  $("authModal").classList.add("hidden");
  setAuthMessage("");
}

function setupAuthUI() {
  const openBtn = $("openAuthModalBtn");
  const signOutBtn = $("signOutBtn");
  const userLabel = $("userLabel");

  if (!auth) {
    userLabel.textContent = firebaseEnabled ? "Offline" : "Firebase not configured";
    openBtn.classList.add("hidden");
    signOutBtn.classList.add("hidden");
    return;
  }

  openBtn.addEventListener("click", openAuthModal);
  $("closeAuthModalBtn").addEventListener("click", closeAuthModal);
  $("tabSignIn").addEventListener("click", () => setAuthTab("signin"));
  $("tabSignUp").addEventListener("click", () => setAuthTab("signup"));
  $("authModal").addEventListener("click", (e) => {
    if (e.target.id === "authModal") closeAuthModal();
  });

  $("emailAuthForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("authEmail").value.trim();
    const password = $("authPassword").value;
    const btn = $("authSubmitBtn");
    if (!email || !password) return;
    setAuthMessage("");
    btn.disabled = true;
    try {
      if (state.authMode === "signup") await createUserWithEmailAndPassword(auth, email, password);
      else await signInWithEmailAndPassword(auth, email, password);
      e.target.reset();
      closeAuthModal();
    } catch (err) {
      setAuthMessage(err?.message || "Authentication failed.");
    } finally {
      btn.disabled = false;
    }
  });

  $("resetPasswordBtn").addEventListener("click", async () => {
    const email = $("authEmail").value.trim();
    if (!email) return setAuthMessage("Enter your email address first to reset your password.");
    try {
      await sendPasswordResetEmail(auth, email);
      setAuthMessage(`Password reset email sent to ${email}.`, true);
    } catch (err) {
      setAuthMessage(err?.message || "Could not send password reset email.");
    }
  });

  signOutBtn.addEventListener("click", () => signOut(auth));

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (user) {
      userLabel.textContent = user.email || "Signed in";
      openBtn.classList.add("hidden");
      signOutBtn.classList.remove("hidden");
    } else {
      userLabel.textContent = "Signed out";
      openBtn.classList.remove("hidden");
      signOutBtn.classList.add("hidden");
    }
    await loadBanks();
  });
}

// ---------- setup view ----------
function setGate(msg) {
  const gated = Boolean(msg);
  const note = $("gateNotice");
  note.textContent = msg || "";
  note.classList.toggle("hidden", !gated);
  $("summaryPanel").classList.toggle("hidden", gated);
  $("fileSelect").disabled = gated;
  $("startBtn").disabled = gated;
}

async function loadBanks() {
  const sel = $("fileSelect");
  const prev = state.fileId;
  state.examCache = {};

  if (!state.user) {
    state.manifest = [];
    state.fileId = "";
    state.exam = null;
    sel.innerHTML = "";
    $("quizView").classList.add("hidden");
    $("resultsView").classList.add("hidden");
    $("quitBtn").classList.add("hidden");
    $("setupView").classList.remove("hidden");
    $("headerSubtitle").textContent = "Learn and Earn!";
    setGate("Sign in to load the question banks.");
    return;
  }

  try {
    state.manifest = await listBanks();
  } catch (err) {
    console.error(err);
    setGate(`Could not load the question banks (${err.code || err.message}).`);
    return;
  }
  if (!state.manifest.length) {
    setGate("No question banks found. Upload them with `npm run seed` (see README).");
    return;
  }

  setGate("");
  sel.innerHTML = "";
  state.manifest.forEach((f) => {
    const opt = document.createElement("option");
    opt.value = f.id;
    opt.textContent = f.exam || f.id;
    sel.appendChild(opt);
  });
  sel.value = state.manifest.some((f) => f.id === prev) ? prev : state.manifest[0].id;
  await loadFileSummary();
}

async function init() {
  setupAuthUI();
  if (!auth) {
    setGate(
      firebaseEnabled
        ? "Firebase failed to start. Check the browser console."
        : "Firebase is not configured. Fill in the VITE_FIREBASE_* values in .env."
    );
  }
  // With Firebase configured, onAuthStateChanged (in setupAuthUI) calls loadBanks().
}

async function refreshSummary() {
  if (!state.fileId) return;
  state.exam = await loadExam(state.fileId);
  state.progress = await loadProgress(state.user, state.fileId);
  renderSummary();
}

function renderSummary() {
  const s = summarize(state.exam, state.progress.questions, state.progress.sessions_completed);
  $("headerSubtitle").textContent = s.exam || state.fileId;
  $("statSessions").textContent = s.sessions_completed;
  $("statAcc").textContent = `${Number(s.overall_accuracy).toFixed(1)}%`;
  $("statMastered").textContent = `${s.counts.Mastered}/${s.total_questions}`;
  $("statRemaining").textContent = s.total_questions - s.counts.Mastered;

  const tot = Math.max(s.total_questions, 1);
  $("barMastered").style.width = `${(s.counts.Mastered / tot) * 100}%`;
  $("barDeveloping").style.width = `${(s.counts.Developing / tot) * 100}%`;
  $("barPractice").style.width = `${(s.counts["Needs Practice"] / tot) * 100}%`;
  $("barUnseen").style.width = `${(s.counts.Unseen / tot) * 100}%`;
  $("breakdownText").textContent =
    `Mastered: ${s.counts.Mastered} · Developing: ${s.counts.Developing} · Needs Practice: ${s.counts["Needs Practice"]} · Unseen: ${s.counts.Unseen}`;
}

async function loadFileSummary() {
  const id = $("fileSelect").value;
  if (!id) return;
  state.fileId = id;
  try {
    await refreshSummary();
  } catch (err) {
    console.error(err);
    alert("Could not load that question bank.");
  }
}

// ---------- quiz ----------
async function startSession() {
  const id = $("fileSelect").value || state.fileId;
  if (!id) return;
  state.fileId = id;
  try {
    await refreshSummary();
  } catch (err) {
    console.error(err);
    alert("Could not load that question bank.");
    return;
  }
  state.questions = buildSession(state.exam, state.progress.questions, state.settings);
  state.index = 0;
  state.score = 0;

  $("setupView").classList.add("hidden");
  $("resultsView").classList.add("hidden");
  $("quizView").classList.remove("hidden");
  $("quitBtn").classList.remove("hidden");
  renderQuestion();
}

function renderQuestion() {
  const q = state.questions[state.index];
  state.answered = false;

  $("qCounter").textContent = `Question ${state.index + 1} / ${state.questions.length}`;
  $("qIdLabel").textContent = `ID #${q.id}`;
  $("liveScore").textContent = `Score: ${state.score}`;

  const typeBadge = $("qTypeBadge");
  typeBadge.textContent = q.is_solving ? "Solving" : "Concept";
  typeBadge.className = `badge ${q.is_solving ? "badge-solving" : "badge-concept"}`;

  const mBadge = $("qMasteryBadge");
  mBadge.textContent = q.mastery;
  mBadge.className = `badge badge-${q.mastery}`;

  $("qText").textContent = q.question;
  $("feedbackBox").classList.add("hidden");
  $("nextBtn").classList.add("hidden");

  const optsDiv = $("optionsContainer");
  const freeDiv = $("freeResponseContainer");
  optsDiv.innerHTML = "";

  if (q.show_options) {
    optsDiv.classList.remove("hidden");
    freeDiv.classList.add("hidden");
    Object.entries(q.options)
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([key, text]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "option-btn";
        btn.dataset.key = key;
        btn.innerHTML = `<span class="option-key">${key}</span><span>${escapeHtml(text)}</span>`;
        btn.addEventListener("click", () => gradeCurrent(key));
        optsDiv.appendChild(btn);
      });
  } else {
    optsDiv.classList.add("hidden");
    freeDiv.classList.remove("hidden");
    $("adaptiveNote").textContent =
      state.settings.mc === "ad"
        ? "Adaptive mode: Multiple choice hidden for solving question."
        : "Enter exact value or units.";
    const inp = $("freeInput");
    inp.value = "";
    inp.disabled = false;
    $("freeSubmitBtn").disabled = false;
    setTimeout(() => inp.focus(), 30);
  }
}

async function submitFreeAnswer() {
  if (state.answered) return;
  const val = $("freeInput").value.trim();
  if (!val) return;
  await gradeCurrent(val);
}

async function gradeCurrent(userAns) {
  if (state.answered) return;
  state.answered = true;
  const q = state.questions[state.index];

  document.querySelectorAll(".option-btn").forEach((b) => (b.disabled = true));
  $("freeInput").disabled = true;
  $("freeSubmitBtn").disabled = true;

  const result = evaluateAnswer(userAns, q);
  const updated = updateProgress(state.progress.questions[String(q.id)], result.isCorrect);
  state.progress.questions[String(q.id)] = updated;

  if (result.isCorrect) {
    state.score += 1;
    rewardCorrect();
  }
  $("liveScore").textContent = `Score: ${state.score}`;

  if (q.show_options) {
    document.querySelectorAll(".option-btn").forEach((b) => {
      if (b.dataset.key === q.correct_key) b.classList.add("correct");
      else if (b.dataset.key === userAns.toUpperCase() && !result.isCorrect) b.classList.add("wrong");
    });
  }

  const mBadge = $("qMasteryBadge");
  mBadge.textContent = updated.mastery;
  mBadge.className = `badge badge-${updated.mastery}`;

  const fb = $("feedbackBox");
  const title = $("feedbackTitle");
  fb.classList.remove("hidden", "ok", "bad");
  if (result.isCorrect && result.matchType === "near") {
    fb.classList.add("ok");
    title.textContent = `✅ Correct (close/rounded to ${q.correct_key}. ${result.correctText})`;
  } else if (result.isCorrect) {
    fb.classList.add("ok");
    title.textContent = "✅ Correct!";
  } else {
    fb.classList.add("bad");
    title.textContent = `❌ Wrong — Correct answer: ${q.correct_key}. ${result.correctText}`;
  }
  $("feedbackExplanation").textContent = q.explanation ? `💡 ${q.explanation}` : "";

  const nextBtn = $("nextBtn");
  nextBtn.textContent = state.index + 1 >= state.questions.length ? "Finish Session →" : "Next Question →";
  nextBtn.classList.remove("hidden");

  // Save in the background; UI doesn't wait on the network.
  saveProgress(state.user, state.fileId, state.progress);
}

async function nextQuestion() {
  if (state.index + 1 < state.questions.length) {
    state.index += 1;
    renderQuestion();
    return;
  }
  state.progress.sessions_completed = (state.progress.sessions_completed || 0) + 1;
  await saveProgress(state.user, state.fileId, state.progress);
  const summary = summarize(state.exam, state.progress.questions, state.progress.sessions_completed);

  const tot = state.questions.length;
  const pct = tot ? ((state.score / tot) * 100).toFixed(1) : "0.0";
  $("quizView").classList.add("hidden");
  $("resultsView").classList.remove("hidden");
  $("finalScore").textContent = `${state.score} / ${tot}`;
  $("finalPct").textContent = `${pct}% Session Accuracy`;
  $("resultsBreakdown").textContent =
    `Saved to ${state.fileId} · Overall Mastered: ${summary.counts.Mastered}/${summary.total_questions} · Sessions Completed: ${summary.sessions_completed}`;
}

async function returnHome() {
  $("quizView").classList.add("hidden");
  $("resultsView").classList.add("hidden");
  $("quitBtn").classList.add("hidden");
  $("setupView").classList.remove("hidden");
  await loadFileSummary();
}

// ---------- wiring ----------
window.selectPill = selectPill;
window.loadFileSummary = loadFileSummary;
window.startSession = startSession;
window.submitFreeAnswer = submitFreeAnswer;
window.nextQuestion = nextQuestion;
window.returnHome = returnHome;

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("authModal").classList.contains("hidden")) {
    closeAuthModal();
    return;
  }
  if ($("quizView").classList.contains("hidden")) return;
  if (e.target.closest?.("#slotsPanel")) return;
  const q = state.questions[state.index];
  if (!q) return;

  if (!state.answered && q.show_options) {
    if (e.target instanceof HTMLInputElement) return;
    const keyMap = { 1: "A", 2: "B", 3: "C", 4: "D", a: "A", b: "B", c: "C", d: "D" };
    const chosen = keyMap[e.key.toLowerCase()];
    if (chosen && q.options[chosen]) {
      e.preventDefault();
      gradeCurrent(chosen);
    }
  } else if (state.answered && e.key === "Enter") {
    e.preventDefault();
    nextQuestion();
  }
});

init();
