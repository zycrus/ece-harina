// Settings, profile, quiz effects, code-based PvP and rankings.
import { doc, getDoc, setDoc, updateDoc, onSnapshot, runTransaction, increment,
  collection, query, orderBy, limit, getDocs } from "firebase/firestore";
import { db } from "./firebase.js";
import { questionImage, isAdmin } from "./images.js";
import { setSlotSound } from "./slots.js";
import { TEMPLATES, OLD_DEFAULTS } from "./themes.js";
import { buildSession } from "./engine.js";

const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const PICKERS = ["bg", "surface", "accent", "text"];
const prefs = { slots: "bottom", sound: true, slotSound: true, anim: true, theme: "paper", colors: {} };
try { Object.assign(prefs, JSON.parse(localStorage.getItem("eh-prefs"))); } catch { /* defaults */ }
if (!TEMPLATES[prefs.theme]) prefs.theme = "paper";
// Older versions saved all four colors. Default sets are dropped; anything custom stays as an override.
if (OLD_DEFAULTS.some((old) => Object.keys(old).every((k) => prefs.colors[k] === old[k]))) prefs.colors = {};
let user = null, profile = {}, ctx, match = null, stop = null;

function apply() {
  setSlotSound(prefs.slotSound);
  const vars = { ...TEMPLATES[prefs.theme].vars, ...prefs.colors };
  if (prefs.colors.accent) { // a custom accent also drives its hover and soft tints
    vars["accent-hover"] = prefs.colors.accent;
    vars["accent-soft"] = `color-mix(in srgb, ${prefs.colors.accent} 16%, transparent)`;
  }
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(`--${k}`, v);
  const slots = $("slotsPanel");
  slots.classList.toggle("hidden", prefs.slots === "hidden");
  slots.classList.toggle("slots-float", prefs.slots === "float");
  for (const side of ["left", "right"]) document.body.classList.toggle(`slots-${side}`, prefs.slots === side);
  if (prefs.slots === "top") $("tabs").after(slots);
  else $("adminPanel").after(slots);
  try { localStorage.setItem("eh-prefs", JSON.stringify(prefs)); } catch { /* not saved */ }
}

let audio;
function sound(notes) {
  if (!prefs.sound) return;
  audio ||= new AudioContext();
  audio.resume();
  notes.forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * 0.11;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.15);
  });
}
function effect(el, name) {
  if (!prefs.anim) return;
  el.classList.remove("fx-pop", "fx-shake");
  void el.offsetWidth;
  el.classList.add(name);
}

const points = (quiz, ranked) => user && setDoc(doc(db, "players", user.uid),
  { name: profile.name || "Player", quiz: increment(quiz), ranked: increment(ranked), total: increment(quiz + ranked) },
  { merge: true }).catch((e) => console.warn("Score not saved:", e));

export function quizAnswer(ok, reveal = true, award = true) {
  if (reveal) {
    sound(ok ? [660, 990] : [220, 160]);
    effect($("feedbackBox"), ok ? "fx-pop" : "fx-shake");
  } else sound([440]); // same tone for right and wrong
  if (ok && award) points(10, 0);
}
export const quizDone = () => { sound([523, 659, 784, 1047]); effect($("finalScore"), "fx-pop"); };

function showUser() {
  if (!user) return;
  $("userLabel").innerHTML = (profile.photo ? `<img class="avatar" alt="" src="${esc(profile.photo)}"> ` : "") +
    esc(profile.name || user.email);
}

export const hubLabel = () => showUser();

export async function hubUser(u) {
  stop?.(); stop = null; match = null;
  user = u; profile = {};
  featuresUser(u);
  $("pvpArena").classList.add("hidden");
  $("pvpBody").textContent = "";
  $("rankBody").textContent = "";
  if (u) {
    try { profile = (await getDoc(doc(db, "players", u.uid))).data() || {}; }
    catch (e) { console.warn("Profile not loaded:", e); }
  }
  for (const k of ["name", "school", "bio"]) $("pf-" + k).value = profile[k] || "";
  showUser();
}

const shrink = async (file) => {
  const img = await createImageBitmap(file), c = document.createElement("canvas");
  c.width = c.height = 96;
  const s = Math.min(img.width, img.height);
  c.getContext("2d").drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 96, 96);
  return c.toDataURL("image/jpeg", 0.8);
};

async function saveProfile(e) {
  e.preventDefault();
  const note = $("pf-note");
  if (!user) return (note.textContent = "Sign in to save your profile.");
  try {
    const data = {};
    for (const k of ["name", "school", "bio"]) data[k] = $("pf-" + k).value.trim();
    const file = $("pf-photo").files[0];
    if (file) data.photo = await shrink(file);
    await setDoc(doc(db, "players", user.uid),
      { ...data, quiz: increment(0), ranked: increment(0), total: increment(0) }, { merge: true });
    Object.assign(profile, data);
    showUser();
    note.textContent = "Profile saved.";
  } catch (err) { note.textContent = `Could not save profile (${err.code || err.message}).`; }
}

// ---------- PvP ----------
const say = (t) => ($("pvpNote").textContent = t);
const me = () => ({ name: profile.name || "Player", score: 0, at: 0, streak: 0, dmg: 0 });

// Hit = 100, plus up to 100 for speed (fades over 15s), plus 25 per streak step (max 100).
const HULL = 2750; // the most damage 10 questions can deal
const damage = (ms, streak) =>
  100 + Math.round(100 * Math.max(0, 1 - ms / 15000)) + Math.min(100, 25 * (streak - 1));

function arena(m, seen) {
  const box = $("pvpArena");
  const mine = m.players[user.uid];
  const [otherId, other] = Object.entries(m.players).find(([id]) => id !== user.uid) || [];
  box.classList.remove("hidden");
  const sides = [["me", mine, other], ["foe", other, mine]];
  for (const [side, p, enemy] of sides) {
    const el = box.querySelector(`.ship-${side}`);
    const hp = Math.max(0, HULL - (enemy?.score || 0));
    el.querySelector(".ship-name").textContent = p ? p.name : "Scanning...";
    el.querySelector(".hull i").style.width = `${(hp / HULL) * 100}%`;
    el.querySelector(".ship-stats").textContent = p ? `Hull ${hp} | Streak ${p.streak || 0}` : "";
    el.querySelector(".ship").style.visibility = p ? "visible" : "hidden";
  }
  // Fire for every answer that arrived since the last update.
  for (const [side, p, id] of [["me", mine, user.uid], ["foe", other, otherId]]) {
    if (!p) continue;
    if (seen[id] !== undefined && p.at > seen[id]) fire(side, p.dmg);
    seen[id] = p.at;
  }
}

function fire(side, dmg) {
  const space = $("pvpArena").querySelector(".space");
  const target = $("pvpArena").querySelector(`.ship-${side === "me" ? "foe" : "me"} .ship`);
  sound(dmg ? [1400, 700, 350] : [180]);
  const shot = Object.assign(document.createElement("span"), { className: `laser from-${side}${dmg ? "" : " miss"}` });
  const text = Object.assign(document.createElement("b"), { className: `hit on-${side === "me" ? "foe" : "me"}`, textContent: dmg ? `-${dmg}` : "MISS" });
  if (prefs.anim) space.append(shot);
  setTimeout(() => {
    shot.remove();
    space.append(text);
    if (dmg) effect(target, "fx-shake");
    setTimeout(() => text.remove(), 900);
  }, prefs.anim ? 450 : 0);
}

async function createMatch() {
  const { fileId, exam } = ctx();
  if (!features.pvp) return say("PvP is turned off by the admin.");
  if (!user || !exam) return say("Sign in and pick a question bank first.");
  const ids = buildSession(exam, {}, { mc: "y", mode: "a", shuffleQ: "y", shuffleC: "n" })
    .filter((q) => Object.keys(q.options).length).slice(0, 10).map((q) => q.id);
  const code = Math.random().toString(36).slice(2, 8).toUpperCase();
  await setDoc(doc(db, "matches", code), { host: user.uid, fileId, ids, players: { [user.uid]: me() } });
  watch(code);
}

async function joinMatch() {
  if (!features.pvp) return say("PvP is turned off by the admin.");
  const code = $("pvpCode").value.trim().toUpperCase();
  if (!user || !code) return say("Sign in and enter a match code.");
  const ref = doc(db, "matches", code);
  await runTransaction(db, async (tx) => {
    const m = (await tx.get(ref)).data();
    if (!m) throw new Error("No match with that code");
    if (m.players[user.uid]) return;
    if (Object.keys(m.players).length >= 2) throw new Error("Match is full");
    tx.update(ref, { [`players.${user.uid}`]: me() });
  });
  watch(code);
}

function watch(code) {
  stop?.();
  $("pvpArena").querySelectorAll(".ship").forEach((el) => (el.textContent = "🚀"));
  let shown = "";
  const seen = {};
  stop = onSnapshot(doc(db, "matches", code), async (snap) => {
    const m = snap.data(), list = Object.values(m.players), mine = m.players[user.uid];
    arena(m, seen);
    say(`Code ${code} | ` + list.map((p) => `${p.name}: ${p.score} dmg (${p.at}/${m.ids.length})`).join(" vs "));
    const body = $("pvpBody");
    if (list.length < 2) return (body.textContent = "Share the code. Waiting for an opponent...");
    if (mine.at >= m.ids.length) {
      const other = list.find((p) => p !== mine);
      if (other.at < m.ids.length) return (body.textContent = "Out of ammo. Waiting for your opponent...");
      const diff = mine.score - other.score;
      const gain = diff > 0 ? 30 : diff < 0 ? 5 : 15;
      body.textContent = `${diff > 0 ? "Victory! Enemy ship defeated." : diff < 0 ? "Defeat. Your ship went down." : "Draw. Both ships survived."} +${gain} ranked points.`;
      if (diff) $("pvpArena").querySelector(`.ship-${diff > 0 ? "foe" : "me"} .ship`).textContent = "💥";
      const key = `eh-match:${user.uid}:${code}`;
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, "1");
        points(0, gain);
        sound(diff > 0 ? [523, 784, 1047] : [330, 262]);
      }
      return;
    }
    // Lockstep: the next question opens only after both players answer this one.
    if (list.some((p) => p.at < mine.at))
      return (body.textContent = "Answer locked in. Waiting for your opponent...");
    const turn = `${mine.at}`;
    if (shown === turn) return;
    shown = turn;
    const exam = await ctx().load(m.fileId);
    const q = exam.questions.find((x) => x.id === m.ids[mine.at]);
    body.innerHTML = `<p class="q-text">${esc(q.question || q.prompt)}</p><div class="options-list">` +
      Object.keys(q.options).sort().map((k) =>
        `<button type="button" class="option-btn" data-k="${esc(k)}">${esc(k)}. ${esc(q.options[k])}</button>`).join("") + "</div>";
    const pic = document.createElement("div");
    body.querySelector(".q-text").after(pic);
    questionImage(pic, m.fileId, q.id);
    // Remembered so that rejoining does not restart the speed timer.
    const timerKey = `eh-timer:${user.uid}:${code}:${mine.at}`;
    const started = Number(localStorage.getItem(timerKey)) || Date.now();
    localStorage.setItem(timerKey, started);
    body.querySelectorAll("button").forEach((b) => (b.onclick = async () => {
      body.querySelectorAll("button").forEach((x) => (x.disabled = true));
      const ok = b.dataset.k === q.answer.trim().toUpperCase();
      const streak = ok ? (mine.streak || 0) + 1 : 0;
      const dmg = ok ? damage(Date.now() - started, streak) : 0;
      b.classList.add(ok ? "correct" : "wrong");
      sound(ok ? [660, 990] : [220, 160]);
      effect(b, ok ? "fx-pop" : "fx-shake");
      await new Promise((r) => setTimeout(r, 700));
      updateDoc(snap.ref, {
        [`players.${user.uid}.score`]: mine.score + dmg,
        [`players.${user.uid}.streak`]: streak,
        [`players.${user.uid}.dmg`]: dmg,
        [`players.${user.uid}.at`]: mine.at + 1,
      }).catch((e) => say(`Answer not sent (${e.code}).`));
    }));
  }, (e) => say(`Match error (${e.code}).`));
}

async function rankings() {
  const body = $("rankBody");
  if (!user) return (body.textContent = "Sign in to see rankings.");
  try {
    const snap = await getDocs(query(collection(db, "players"), orderBy("total", "desc"), limit(20)));
    body.innerHTML = "<table class='ranks'><tr><th>#</th><th>Player</th><th>Quiz</th><th>PvP</th><th>Total</th></tr>" +
      snap.docs.map((d, i) => {
        const p = d.data();
        return `<tr><td>${i + 1}</td><td>${p.photo ? `<img class="avatar" alt="" src="${esc(p.photo)}"> ` : ""}${esc(p.name || "Player")}<div class="subtitle">${esc(p.school)} ${esc(p.bio)}</div></td><td>${esc(p.quiz)}</td><td>${esc(p.ranked)}</td><td>${esc(p.total)}</td></tr>`;
      }).join("") + "</table>";
  } catch (e) { body.textContent = `Could not load rankings (${e.code || e.message}).`; }
}

const icon = (file) => `<img src="${import.meta.env.BASE_URL}${file}" alt="">`;
const GEAR = icon("settings-icon.svg");
const BACK = icon("back-button.svg");
let tab = "quiz";
const features = { pvp: true, rankings: true };

function showTab(name) {
  if (features[name] === false) name = "quiz"; // a feature the admin switched off
  tab = name;
  document.querySelectorAll("[data-tab]").forEach((el) => el.classList.toggle("hidden", el.dataset.tab !== name));
  $("tabs").querySelectorAll("button").forEach((b) => {
    b.classList.toggle("active", b.dataset.go === name);
    b.setAttribute("aria-current", b.dataset.go === name);
  });
  const open = name === "settings"; // the corner button doubles as the way back
  $("settingsBtn").innerHTML = open ? BACK : GEAR;
  $("settingsBtn").setAttribute("aria-label", open ? "Back to the quiz" : "Settings");
  $("settingsBtn").title = open ? "Back" : "Settings";
  if (name === "rankings") rankings();
}

// Admin switches for the PvP and Rankings features (stored for everyone in settings/features).
let stopFeatures = null;
function applyFeatures(data = {}) {
  features.pvp = data.pvp !== false;
  features.rankings = data.rankings !== false;
  for (const k of ["pvp", "rankings"]) document.querySelector(`[data-go="${k}"]`).classList.toggle("hidden", !features[k]);
  if (features[tab] === false) showTab("quiz");
}
async function featuresUser(u) {
  stopFeatures?.(); stopFeatures = null;
  applyFeatures();
  const box = $("adminFeatures");
  box.innerHTML = "";
  if (!u) return;
  stopFeatures = onSnapshot(doc(db, "settings", "features"), (s) => {
    applyFeatures(s.data());
    box.querySelectorAll("input").forEach((i) => (i.checked = features[i.dataset.f]));
  }, () => {});
  if (!(await isAdmin(u.uid))) return;
  box.innerHTML = `<div class="card-title">Features for everyone</div>
    <label><input type="checkbox" data-f="pvp"> PvP tab</label>
    <label><input type="checkbox" data-f="rankings"> Rankings tab</label>`;
  box.querySelectorAll("input").forEach((i) => {
    i.checked = features[i.dataset.f];
    i.onchange = () => setDoc(doc(db, "settings", "features"), { [i.dataset.f]: i.checked }, { merge: true })
      .catch((e) => { i.checked = !i.checked; console.warn("Setting not saved:", e); });
  });
}

export function initHub(context) {
  ctx = context;
  const opt = (v, t) => `<option value="${v}">${t}</option>`;
  $("hubPanel").innerHTML = `
    <div class="card hidden" data-tab="settings"><div class="card-title">Profile</div>
      <form id="pf-form" class="auth-form">
        <input type="text" id="pf-name" placeholder="Username" maxlength="24" required>
        <input type="text" id="pf-school" placeholder="School" maxlength="60">
        <input type="text" id="pf-bio" placeholder="About you" maxlength="120">
        <label>Profile picture<input type="file" id="pf-photo" accept="image/*"></label>
        <button class="btn btn-primary">Save profile</button><div id="pf-note" class="subtitle"></div>
      </form>
    </div>
    <div class="card hidden" data-tab="settings"><div class="card-title">Appearance and sound</div>
      <label>Slots position<select id="set-slots">${opt("bottom", "Bottom")}${opt("top", "Top")}${opt("left", "Left")}${opt("right", "Right")}${opt("float", "Floating corner")}${opt("hidden", "Hidden")}</select></label>
      <label><input type="checkbox" id="set-sound"> Quiz and PvP sounds</label>
      <label><input type="checkbox" id="set-slotSound"> Slot sounds</label>
      <label><input type="checkbox" id="set-anim"> Quiz and PvP animations</label>
      <label>Theme template<select id="set-theme">${Object.entries(TEMPLATES).map(([k, v]) => opt(k, v.name)).join("")}</select></label>
      <div class="subtitle">Fine-tune the colors below, or pick a template again to start over.</div>
      ${Object.entries({ bg: "Background", surface: "Panels", accent: "Accent", text: "Text" })
        .map(([k, t]) => `<label>${t} <input type="color" id="c-${k}"></label>`).join("")}
      <button type="button" class="btn btn-ghost" id="c-reset">Reset to template</button>
    </div>
    <div class="card hidden" data-tab="pvp">
      <p class="subtitle">Space battle: 10 questions from the selected bank. Correct answers fire your lasers. Faster answers and streaks hit harder.</p>
      <div id="pvpArena" class="space-wrap hidden"><div class="space">${["me", "foe"].map((s) =>
        `<div class="pilot ship-${s}"><div class="ship-name"></div><div class="hull"><i></i></div><div class="ship">🚀</div><div class="ship-stats"></div></div>`).join("")}</div></div>
      <button type="button" class="btn btn-primary" id="pvpCreate">Create match</button>
      <input type="text" id="pvpCode" placeholder="Match code" maxlength="6">
      <button type="button" class="btn btn-ghost" id="pvpJoin">Join match</button>
      <p id="pvpNote" role="status"></p><div id="pvpBody"></div>
    </div>
    <div class="card hidden" data-tab="rankings"><div id="rankBody"></div></div>`;
  const sync = () => {
    $("set-slots").value = prefs.slots;
    $("set-sound").checked = prefs.sound;
    $("set-slotSound").checked = prefs.slotSound;
    $("set-anim").checked = prefs.anim;
    $("set-theme").value = prefs.theme;
    for (const k of PICKERS) $("c-" + k).value = prefs.colors[k] || TEMPLATES[prefs.theme].vars[k];
    apply();
  };
  $("set-slots").onchange = (e) => { prefs.slots = e.target.value; apply(); };
  $("set-sound").onchange = (e) => { prefs.sound = e.target.checked; apply(); };
  $("set-slotSound").onchange = (e) => { prefs.slotSound = e.target.checked; apply(); };
  $("set-anim").onchange = (e) => { prefs.anim = e.target.checked; apply(); };
  $("set-theme").onchange = (e) => { prefs.theme = e.target.value; prefs.colors = {}; sync(); };
  for (const k of PICKERS) $("c-" + k).oninput = (e) => { prefs.colors[k] = e.target.value; apply(); };
  $("c-reset").onclick = () => { prefs.colors = {}; sync(); };
  $("pf-form").onsubmit = saveProfile;
  const run = (fn) => () => fn().catch((e) => say(e.code || e.message));
  $("pvpCreate").onclick = run(createMatch);
  $("pvpJoin").onclick = run(joinMatch);
  $("settingsBtn").onclick = () => showTab(tab === "settings" ? "quiz" : "settings");
  $("tabs").onclick = (e) => e.target.dataset.go && showTab(e.target.dataset.go);
  $("quitBtn").addEventListener("click", () => showTab("quiz"));
  showTab("quiz");
  sync();
}
