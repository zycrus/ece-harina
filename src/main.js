import "./style.css";
import { KINDS, initChallenges, challengesUser, refreshChallenges, saveAttempt } from "./challenges.js";
import { initUpload, showUpload } from "./upload.js";
import { questionImage } from "./images.js";
import { initHub, hubUser, hubLabel, quizAnswer, quizDone } from "./hub.js";
import { initSlots, rewardCorrect } from "./slots.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { auth, db, firebaseEnabled } from "./firebase.js";
import { doc, setDoc, deleteDoc, getDocs, collection } from "firebase/firestore";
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
  challenge: null,
  settings: { reveal: "q", mc: "y", mode: "a", shuffleQ: "n", shuffleC: "n" },
  manifest: [],
  fileId: "",
  exam: null,
  examCache: {},
  progress: { sessions_completed: 0, questions: {} },
  questions: [],
  review: [],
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
    await hubUser(user);
    showUpload(user);
    challengesUser(user);
    if (user) {
      userLabel.textContent = user.email || "Signed in";
      $("accountInfo").textContent = `Signed in as ${user.email || "your account"}`;
      openBtn.classList.add("hidden");
      signOutBtn.classList.remove("hidden");
      hubLabel(); // show the username and picture instead of the email
    } else {
      userLabel.textContent = "Signed out";
      $("accountInfo").textContent = "Signed out";
      openBtn.classList.remove("hidden");
      signOutBtn.classList.add("hidden");
    }
    await loadBanks();
    await syncResume();
    renderResume();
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
  state.challenge = null;
  if (!replaceOk(`bank-${id}`)) return;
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
  state.review = [];

  $("setupView").classList.add("hidden");
  $("resultsView").classList.add("hidden");
  $("quizView").classList.remove("hidden");
  $("quitBtn").classList.remove("hidden");
  renderQuestion();
}

function renderQuestion() {
  const q = state.questions[state.index];
  state.answered = false;
  saveResume();

  $("qCounter").textContent = `Question ${state.index + 1} / ${state.questions.length}`;
  $("qIdLabel").textContent = `ID #${q.id}`;
  $("liveScore").textContent = state.settings.reveal === "e" ? "Score: hidden" : `Score: ${state.score}`;

  const typeBadge = $("qTypeBadge");
  typeBadge.textContent = q.is_solving ? "Solving" : "Concept";
  typeBadge.className = `badge ${q.is_solving ? "badge-solving" : "badge-concept"}`;

  const mBadge = $("qMasteryBadge");
  mBadge.textContent = q.mastery;
  mBadge.className = `badge badge-${q.mastery}`;

  $("qText").textContent = q.question;
  questionImage($("qImage"), state.fileId, q.id, nextQuestion);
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
  const reveal = state.settings.reveal !== "e"; // "e" = hold every answer back until the end
  quizAnswer(result.isCorrect, reveal, !state.challenge?.practice);
  state.review.push({
    n: state.index + 1,
    question: q.question,
    ok: result.isCorrect,
    yours: q.show_options ? `${userAns.toUpperCase()}. ${q.options[userAns.toUpperCase()] ?? ""}` : userAns,
    correct: `${q.correct_key}. ${result.correctText}`,
    why: q.explanation,
  });
  const updated = updateProgress(state.progress.questions[String(q.id)], result.isCorrect);
  state.progress.questions[String(q.id)] = updated;

  if (result.isCorrect) {
    state.score += 1;
    if (reveal && !state.challenge?.practice) rewardCorrect();
  }
  if (!reveal) {
    // Only mark what was chosen; correctness is shown on the results page.
    document.querySelectorAll(".option-btn").forEach((b) => b.dataset.key === userAns.toUpperCase() && b.classList.add("chosen"));
    $("feedbackBox").classList.add("hidden");
    const nextBtn = $("nextBtn");
    nextBtn.textContent = state.index + 1 >= state.questions.length ? "Finish Session →" : "Next Question →";
    nextBtn.classList.remove("hidden");
    if (!state.challenge) saveProgress(state.user, state.fileId, state.progress);
    return;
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
  if (!state.challenge) saveProgress(state.user, state.fileId, state.progress);
}

function renderReview() {
  const box = $("reviewList");
  const held = state.settings.reveal === "e"; // credits were held back only in this mode
  const hold = (held || state.challenge) && state.review.length;
  box.classList.toggle("hidden", !hold);
  if (!hold) return;
  const owed = state.score; // slot credits were held back with the answers
  if (held && owed && !state.challenge?.practice) rewardCorrect(owed);
  showReviewItems(state.review);
}

function showReviewItems(list) {
  const box = $("reviewList");
  box.classList.remove("hidden");
  box.innerHTML = "<div class='card-title'>Answer review</div>" + list.map((r) =>
    `<div class="review-item ${r.ok ? "ok" : "bad"}"><b>${r.n}. ${escapeHtml(r.question)}</b>
      <div>${r.ok ? "✅" : "❌"} Your answer: ${escapeHtml(r.yours)}</div>
      ${r.ok ? "" : `<div>Correct: ${escapeHtml(r.correct)}</div>`}
      ${r.why ? `<div class="subtitle">💡 ${escapeHtml(r.why)}</div>` : ""}</div>`).join("");
}

// Re-open the stored answers of a finished daily or weekly quiz.
function showChallengeReview(kind, bank, done) {
  state.challenge = { kind, id: bank.id, practice: true };
  const score = done.lastScore ?? done.score, total = done.total;
  $("setupView").classList.add("hidden");
  $("quizView").classList.add("hidden");
  $("quitBtn").classList.add("hidden");
  $("resultsView").classList.remove("hidden");
  $("grindAgainBtn").classList.add("hidden");
  $("finalScore").textContent = `${score} / ${total}`;
  $("finalPct").textContent = `${total ? ((score / total) * 100).toFixed(1) : "0.0"}% (${done.lastScore != null ? "last retake" : "first attempt"})`;
  $("resultsBreakdown").textContent = `${KINDS[kind]} review.`;
  showReviewItems(done.review);
}

async function nextQuestion() {
  $("qImage").dataset.key = ""; // drop stale image loads and admin buttons
  $("qImage").innerHTML = "";
  if (state.index + 1 < state.questions.length) {
    state.index += 1;
    renderQuestion();
    return;
  }
  clearResume(slotOf()); // finished, nothing left to continue
  if (state.challenge) {
    const total = state.questions.length;
    await saveAttempt(state.user, state.challenge.kind, state.challenge.id,
      state.challenge.practice ? { lastScore: state.score, total, review: state.review } : { score: state.score, total, review: state.review });
  } else {
    state.progress.sessions_completed = (state.progress.sessions_completed || 0) + 1;
    await saveProgress(state.user, state.fileId, state.progress);
  }
  const summary = summarize(state.exam, state.progress.questions, state.progress.sessions_completed);

  const tot = state.questions.length;
  const pct = tot ? ((state.score / tot) * 100).toFixed(1) : "0.0";
  $("quizView").classList.add("hidden");
  $("resultsView").classList.remove("hidden");
  $("grindAgainBtn").classList.toggle("hidden", !!state.challenge);
  renderReview();
  $("finalScore").textContent = `${state.score} / ${tot}`;
  quizDone();
  $("finalPct").textContent = `${pct}% Session Accuracy`;
  $("resultsBreakdown").textContent = state.challenge ? `${KINDS[state.challenge.kind]} completed.` :
    `Saved to ${state.fileId} · Overall Mastered: ${summary.counts.Mastered}/${summary.total_questions} · Sessions Completed: ${summary.sessions_completed}`;
}

// ---------- continue unfinished quizzes ----------
// Every quiz keeps its own saved spot (one per question bank, one per daily/weekly quiz).
// Saved in this browser and in the account, so it can be continued on another device too.
const slotOf = () => (state.challenge ? `challenge-${state.challenge.kind}` : `bank-${state.fileId}`);
const resumeKey = () => (state.user ? `eh-resume:${state.user.uid}` : null);
const validSnap = (s) => s && typeof s === "object" && typeof s.slot === "string" && Array.isArray(s.questions)
  && Array.isArray(s.review) && Number.isFinite(s.index) && s.index < s.questions.length;
function readSlots() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(resumeKey())); } catch { /* start empty */ }
  if (!raw || typeof raw !== "object") return {};
  // The first version saved one bare snapshot with no slot name. Move it into the new format.
  if (Array.isArray(raw.questions) && raw.fileId) {
    const slot = `bank-${raw.fileId}`;
    raw = { [slot]: { ...raw, slot, savedAt: raw.savedAt || Date.now(), challenge: raw.challenge || null } };
  }
  return Object.fromEntries(Object.entries(raw).filter(([, s]) => validSnap(s)));
}
function writeSlots(slots) {
  try { localStorage.setItem(resumeKey(), JSON.stringify(slots)); } catch { /* storage full: still saved in the account */ }
}
const slotDoc = (slot) => doc(db, "users", state.user.uid, "resume", encodeURIComponent(slot));

function saveResume() {
  if (!state.user || !state.questions.length) return;
  const slot = slotOf();
  const snap = {
    slot, savedAt: Date.now(), fileId: state.fileId, title: state.exam?.exam || state.fileId,
    challenge: state.challenge, questions: state.questions, index: state.index,
    score: state.score, review: state.review, settings: state.settings,
  };
  const slots = readSlots();
  slots[slot] = snap;
  writeSlots(slots);
  const data = JSON.stringify(snap);
  if (db && data.length < 900000) { // Firestore documents are limited to 1 MB
    setDoc(slotDoc(slot), { data, savedAt: snap.savedAt }).catch((e) => console.warn("Resume not synced:", e));
  }
}
function clearResume(slot) {
  if (!state.user) return;
  const slots = readSlots();
  delete slots[slot];
  writeSlots(slots);
  if (db) deleteDoc(slotDoc(slot)).catch((e) => console.warn("Resume not cleared:", e));
  renderResume();
}
// Pull saved spots from the account so quizzes started on another device show up.
async function syncResume() {
  if (!state.user || !db) return;
  try {
    const slots = readSlots();
    for (const d of (await getDocs(collection(db, "users", state.user.uid, "resume"))).docs) {
      const remote = JSON.parse(d.data().data);
      if (!slots[remote.slot] || slots[remote.slot].savedAt < remote.savedAt) slots[remote.slot] = remote;
    }
    writeSlots(slots);
  } catch (e) { console.warn("Resume not loaded:", e); }
}
function renderResume() {
  const box = $("resumeBox");
  const list = state.user ? Object.values(readSlots()).sort((a, b) => b.savedAt - a.savedAt) : [];
  box.classList.toggle("hidden", !list.length);
  if (!list.length) return;
  box.innerHTML = `<div class="card-title">Unfinished quizzes</div>` + list.map((s, i) => `
    <div class="resume-row"><div><b>${escapeHtml(s.title)}</b>${s.challenge ? " (daily/weekly)" : ""}
      <div class="subtitle">Question ${s.index + 1} of ${s.questions.length} | ${s.score} correct so far | ${new Date(s.savedAt).toLocaleString()}</div></div>
      <div><button type="button" class="btn btn-primary" data-go="${i}">Continue</button>
      <button type="button" class="btn btn-ghost" data-drop="${i}">Discard</button></div></div>`).join("");
  box.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => resumeSession(list[b.dataset.go])));
  box.querySelectorAll("[data-drop]").forEach((b) => (b.onclick = () => {
    const s = list[b.dataset.drop];
    if (confirm(`Discard your unfinished "${s.title}" quiz?`)) clearResume(s.slot);
  }));
}
// Starting a quiz replaces its own saved spot, so ask first.
const replaceOk = (slot) => !readSlots()[slot] || confirm("You have an unfinished run of this quiz. Starting again replaces it. Continue?");

async function resumeSession(snap) {
  state.challenge = snap.challenge || null;
  state.fileId = snap.fileId;
  try {
    if (state.challenge) { // one-off bank: rebuild the exam from the saved questions
      state.exam = normalizeExam({ exam: snap.title, questions: snap.questions }, snap.title);
      state.progress = { sessions_completed: 0, questions: {} };
    } else {
      const opt = [...$("fileSelect").options].find((o) => o.value === snap.fileId);
      if (opt) $("fileSelect").value = snap.fileId;
      await refreshSummary();
    }
  } catch (err) {
    console.error(err);
    alert("Could not load that question bank.");
    return;
  }
  state.settings = { ...state.settings, ...snap.settings };
  state.questions = snap.questions;
  state.index = snap.index;
  state.score = snap.score;
  state.review = snap.review.filter((r) => r.n <= snap.index); // drop a half-finished question
  $("setupView").classList.add("hidden");
  $("resultsView").classList.add("hidden");
  $("quizView").classList.remove("hidden");
  $("quitBtn").classList.remove("hidden");
  renderQuestion();
}

// Daily and weekly quizzes run on a one-off bank that is not part of the normal progress tracking.
async function startChallenge(kind, bank, practice = false) {
  if (!replaceOk(`challenge-${kind}`)) return refreshChallenges();
  state.challenge = { kind, id: bank.id, practice };
  state.fileId = `${kind}-${bank.id}`;
  state.exam = normalizeExam({ exam: bank.title, questions: bank.questions }, bank.title);
  state.progress = { sessions_completed: 0, questions: {} };
  state.questions = buildSession(state.exam, {}, { mc: "ad", mode: "a", shuffleQ: "y", shuffleC: "y" });
  state.index = 0;
  state.score = 0;
  state.review = [];
  // The first attempt earns points. Marking it at the start stops quit-and-restart point farming.
  if (!practice) await saveAttempt(state.user, kind, bank.id);
  $("setupView").classList.add("hidden");
  $("resultsView").classList.add("hidden");
  $("quizView").classList.remove("hidden");
  $("quitBtn").classList.remove("hidden");
  renderQuestion();
}

async function returnHome() {
  state.challenge = null;
  refreshChallenges();
  renderResume();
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
  if ($("quizView").classList.contains("hidden") || $("quizView").closest("[data-tab].hidden")) return;
  if (e.target.closest?.("#slotsPanel, #hubPanel, #tabs, #qImage")) return;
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

initChallenges(startChallenge, showChallengeReview);
initUpload($("adminTools"), loadBanks);
initHub(() => ({ fileId: state.fileId, exam: state.exam, load: loadExam }));
init();
