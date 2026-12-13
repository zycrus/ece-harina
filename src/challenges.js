// Daily and weekly quizzes. Admins upload a JSON bank for each; users take it from the Quiz tab.
//   challenges/{daily|weekly}              -> { id, title, questions[], at }
//   users/{uid}/challenges/{daily|weekly}  -> { id, score?, total? }   (one attempt per upload)
import { doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import { db } from "./firebase.js";
import { isAdmin } from "./images.js";
import { normalizeExam } from "./engine.js";
import { listBanks, fetchBank } from "./banks.js";
import { writeBank, bankExists, bankIdFromName } from "./upload.js";

export const KINDS = { daily: "Daily quiz", weekly: "Weekly quiz", emerging: "Weekly Emerging Technologies quiz" };
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
let user = null, start = () => {}, review = () => {};

export async function saveAttempt(u, kind, id, extra = {}) {
  if (!u) return;
  await setDoc(doc(db, "users", u.uid, "challenges", kind), { id, ...extra }, { merge: true })
    .catch((e) => console.warn("Challenge result not saved:", e));
}

async function load(kind) {
  try {
    const bank = (await getDoc(doc(db, "challenges", kind))).data();
    if (!bank) return null;
    const mine = user ? (await getDoc(doc(db, "users", user.uid, "challenges", kind))).data() : null;
    return { bank, done: mine?.id === bank.id ? mine : null };
  } catch (e) { console.warn("Challenge not loaded:", e); return null; }
}

export async function refreshChallenges() {
  const box = $("challengeBox");
  if (!box) return;
  if (!user) return box.classList.add("hidden");
  const rows = [];
  for (const kind of Object.keys(KINDS)) {
    const c = await load(kind);
    if (!c) continue;
    const { bank, done } = c;
    const last = done?.lastScore != null ? ` (last retake ${done.lastScore}/${done.total})` : "";
    const status = !done ? `${bank.questions.length} questions` : done.total != null ? `Completed: ${done.score}/${done.total}${last}` : "Attempted";
    rows.push(`<div class="challenge-row"><div><b>${KINDS[kind]}</b><div class="subtitle">${esc(bank.title)} | ${status}${done ? " | retakes earn no points" : ""}</div></div>
      ${done?.review ? `<button type="button" class="btn btn-ghost" data-review="${kind}">Review</button>` : ""}
      <button type="button" class="btn btn-primary" data-kind="${kind}">${done ? "Retake" : "Start"}</button></div>`);
  }
  box.classList.toggle("hidden", !rows.length);
  box.innerHTML = `<div class="card-title">Daily and weekly quizzes</div>${rows.join("")}`;
  box.querySelectorAll("button[data-kind]").forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const c = await load(b.dataset.kind);
    if (!c) return refreshChallenges();
    start(b.dataset.kind, c.bank, !!c.done); // retakes are practice: no points or credits
  }));
  box.querySelectorAll("button[data-review]").forEach((b) => (b.onclick = async () => {
    const c = await load(b.dataset.review);
    if (c?.done?.review) review(b.dataset.review, c.bank, c.done);
  }));
}

const strip = (exam) => exam.questions.map(({ progress, ...q }) => q);

async function publish(kind, exam, note, extra = {}) {
  const bank = { id: Date.now().toString(36), title: exam.exam, questions: strip(exam), at: new Date().toISOString(), ...extra };
  if (JSON.stringify(bank).length > 900000) throw new Error("too large (limit about 900 KB); pick fewer questions");
  await setDoc(doc(db, "challenges", kind), bank);
  note.textContent = `${KINDS[kind]} published: ${bank.questions.length} questions.`;
}

const parse = async (file) => {
  const raw = JSON.parse(await file.text());
  const title = (!Array.isArray(raw) && (raw.exam || raw.title)) || `${KINDS.daily} ${new Date().toLocaleDateString()}`;
  const exam = normalizeExam(raw, title);
  if (!exam.questions.length) throw new Error("no questions found");
  const bad = exam.questions.findIndex((q) => !String(q.question || "").trim() || !q.answer.trim());
  if (bad >= 0) throw new Error(`question ${bad + 1} needs "question" and "answer"`);
  return exam;
};

// A new upload replaces the live quiz and is also kept as a normal question bank.
async function upload(kind, file, note) {
  const exam = await parse(file);
  const bankId = bankIdFromName(file.name) || `${kind}_${new Date().toISOString().slice(0, 10)}`;
  const replaces = await bankExists(bankId);
  if (!confirm(`Replace the current ${KINDS[kind]} with "${exam.exam}" (${exam.questions.length} questions)? Everyone can take it again.\n\nIt will also be saved to the question banks as "${bankId}"${replaces ? ", replacing the bank with that name" : ""}.`)) return;
  await publish(kind, exam, note, { bankId });
  await writeBank(bankId, exam);
  note.textContent += ` Saved to question banks as "${bankId}".`;
}

// Publish a random selection from a bank that is already uploaded.
async function fromBank(kind, bankId, title, count, note) {
  const { questions } = await fetchBank(bankId);
  const pool = questions.map((q) => ({ ...q }));
  for (let i = pool.length - 1; i > 0; i--) { // shuffle, then take the first `count`
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picked = pool.slice(0, Math.max(1, Math.min(count || pool.length, pool.length)));
  const exam = normalizeExam({ exam: title, questions: picked }, title);
  if (!confirm(`Replace the current ${KINDS[kind]} with ${exam.questions.length} random questions from "${title}"? Everyone can take it again.`)) return;
  await publish(kind, exam, note, { bankId });
}

function renderAdmin() {
  const panel = $("adminChallenges");
  panel.innerHTML = `<div class="card-title">Daily and weekly quizzes</div>
    <p class="subtitle">Upload a JSON file (also saved to the question banks) or pick questions from a bank that is already uploaded. Publishing replaces the current quiz and lets everyone take it once.</p>` +
    Object.entries(KINDS).map(([kind, label]) => `<div class="challenge-block"><div class="challenge-row"><div><b>${label}</b><div class="subtitle" id="adm-${kind}-note"></div></div>
      <input type="file" accept=".json,application/json" id="adm-${kind}" hidden>
      <button type="button" class="btn btn-primary" data-up="${kind}">Upload JSON</button>
      <button type="button" class="btn btn-ghost" data-rm="${kind}">Remove</button></div>
      <div class="challenge-pick"><select data-bank="${kind}" aria-label="Question bank"><option value="">Choose a question bank...</option></select>
        <input type="number" min="1" max="200" value="${kind === "daily" ? 10 : 20}" data-count="${kind}" aria-label="Number of questions">
        <button type="button" class="btn btn-ghost" data-use="${kind}">Publish from bank</button></div></div>`).join("");

  let banks = [];
  const fillBanks = async () => {
    try { banks = await listBanks(); } catch (e) { console.warn("Banks not loaded:", e); }
    panel.querySelectorAll("select[data-bank]").forEach((sel) => {
      const keep = sel.value;
      sel.innerHTML = '<option value="">Choose a question bank...</option>' +
        banks.map((b) => `<option value="${esc(b.id)}">${esc(b.exam)} (${b.count})</option>`).join("");
      sel.value = keep;
    });
  };
  fillBanks();

  for (const kind of Object.keys(KINDS)) {
    const input = $(`adm-${kind}`), note = $(`adm-${kind}-note`);
    load(kind).then((c) => { note.textContent = c ? `Current: ${c.bank.title} (${c.bank.questions.length} questions)` : "Nothing published."; });
    panel.querySelector(`[data-up="${kind}"]`).onclick = () => input.click();
    input.onchange = async () => {
      try { if (input.files[0]) { await upload(kind, input.files[0], note); fillBanks(); } }
      catch (e) { note.textContent = `Not published (${e.code || e.message})`; }
      input.value = "";
      refreshChallenges();
    };
    panel.querySelector(`[data-use="${kind}"]`).onclick = async () => {
      const id = panel.querySelector(`select[data-bank="${kind}"]`).value;
      if (!id) return (note.textContent = "Choose a question bank first.");
      const count = Number(panel.querySelector(`input[data-count="${kind}"]`).value);
      try { await fromBank(kind, id, banks.find((b) => b.id === id)?.exam || id, count, note); }
      catch (e) { note.textContent = `Not published (${e.code || e.message})`; }
      refreshChallenges();
    };
    panel.querySelector(`[data-rm="${kind}"]`).onclick = async () => {
      if (!confirm(`Remove the ${KINDS[kind]}?`)) return;
      try { await deleteDoc(doc(db, "challenges", kind)); note.textContent = "Removed."; refreshChallenges(); }
      catch (e) { note.textContent = `Not removed (${e.code || e.message})`; }
    };
  }
}

export function initChallenges(onStart, onReview) { start = onStart; review = onReview; }

export async function challengesUser(u) {
  user = u;
  const admin = !!u && (await isAdmin(u.uid));
  $("adminPanel").classList.toggle("admin-off", !admin); // the Admin section only exists for admins
  if (admin) renderAdmin();
  else $("adminChallenges").innerHTML = "";
  refreshChallenges();
}
