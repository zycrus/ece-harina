// Scatter slots simulator: play credits only, saved in this browser.
const COLS = 6, ROWS = 5, BET = 10, START = 100;
const REWARD = 10, PASSWORD = "iskater", KEY = "eh-slots";
const SCATTER = "🃏";
// [symbol, weight, pay multiplier for 8-9, 10-11, 12+ anywhere]
const SYMBOLS = [
  ["9♣", 20, 0.4, 1.1, 3],
  ["10♦", 18, 0.6, 1.5, 4.5],
  ["J♠", 16, 0.7, 1.9, 6],
  ["Q♥", 14, 1.1, 3, 9],
  ["K♠", 11, 1.9, 6, 15],
  ["A♥", 8, 6, 15, 37],
  [SCATTER, 2.6],
];
const TOTAL = SYMBOLS.reduce((a, s) => a + s[1], 0);

function pick() {
  let r = Math.random() * TOTAL;
  return (SYMBOLS.find((s) => (r -= s[1]) < 0) || SYMBOLS[0])[0];
}

export function spinGrid() {
  const grid = Array.from({ length: COLS * ROWS }, pick);
  const count = (sym) => grid.filter((g) => g === sym).length;
  let win = 0;
  const winners = new Set();
  for (const [sym, , a, b, c] of SYMBOLS) {
    const n = count(sym);
    if (sym !== SCATTER && n >= 8) {
      win += BET * (n >= 12 ? c : n >= 10 ? b : a);
      winners.add(sym);
    }
  }
  const scatters = count(SCATTER);
  if (scatters >= 4) winners.add(SCATTER);
  return { grid, win: Math.round(win), winners, scatters };
}

function paint(el, card) {
  el.textContent = card;
  el.classList.toggle("red", /[♥♦]/.test(card));
  el.classList.toggle("joker", card === SCATTER);
}

let audio;
function tone(freq, delay = 0, len = 0.08, type = "triangle") {
  try {
    audio ||= new AudioContext();
    audio.resume();
    const at = audio.currentTime + delay;
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + len);
    osc.connect(gain).connect(audio.destination);
    osc.start(at);
    osc.stop(at + len);
  } catch { /* sound is optional */ }
}

let reward = () => {};
export const rewardCorrect = () => reward();

export function initSlots(root) {
  if (!root) return;
  root.innerHTML = `
    <div class="card-title">IS-KA-TER</div>
    <div class="subtitle">Play credits only. Each correct answer earns ${REWARD}. 8+ matching cards anywhere pays. 4+ ${SCATTER} jokers give 10 free spins (5 more on retrigger).</div>
    <div class="slot-grid" aria-label="Slot reels"></div>
    <div class="slot-msg" role="status">Press Spin to play.</div>
    <div class="slot-info subtitle"></div>
    <div class="slot-actions">
      <button type="button" class="btn btn-primary slot-spin"></button>
      <button type="button" class="btn btn-ghost slot-mute" aria-pressed="false">Sound on</button>
    </div>
    <details class="slot-admin">
      <summary class="subtitle">Edit credits</summary>
      <form>
        <input type="password" placeholder="Password" aria-label="Password" autocomplete="off" required />
        <input type="number" placeholder="New credits" aria-label="New credits" min="0" max="1000000" step="1" required />
        <button class="btn btn-ghost">Save credits</button>
      </form>
      <div class="subtitle slot-admin-msg" role="status"></div>
    </details>`;
  const q = (s) => root.querySelector(s);
  const gridEl = q(".slot-grid"), spinBtn = q(".slot-spin"), msg = q(".slot-msg");
  const cells = Array.from({ length: COLS * ROWS }, () => {
    const el = document.createElement("div");
    el.className = "slot-cell";
    paint(el, pick());
    gridEl.appendChild(el);
    return el;
  });

  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* start fresh */ }
  const s = {
    credits: saved.credits ?? START, free: saved.free ?? 0,
    spins: 0, bet: 0, won: 0, busy: false, muted: false,
  };
  const save = (credits = s.credits, free = s.free) => {
    try { localStorage.setItem(KEY, JSON.stringify({ credits, free })); } catch { /* not saved */ }
  };
  const play = (...args) => { if (!s.muted) tone(...args); };
  let pending = null; // result already decided but still animating
  const persist = () =>
    pending ? save(s.credits + pending.win, s.free + pending.added) : save();
  const render = () => {
    spinBtn.textContent = s.free ? `Free spin (${s.free} left)` : `Spin (${BET} credits)`;
    spinBtn.disabled = s.busy || (!s.free && s.credits < BET);
    const rtp = s.bet ? `${((s.won / s.bet) * 100).toFixed(1)}%` : "n/a";
    q(".slot-info").textContent =
      `Credits: ${s.credits} | Spins: ${s.spins} | Bet: ${s.bet} | Won: ${s.won} | Return: ${rtp}`;
  };
  spinBtn.addEventListener("click", () => {
    const inBonus = s.free > 0;
    if (inBonus) s.free--;
    else {
      s.credits -= BET;
      s.bet += BET;
    }
    s.spins++;
    s.busy = true;
    msg.textContent = "Spinning...";
    cells.forEach((c) => c.classList.remove("win", "drop"));
    cells.forEach((c) => c.classList.add("rolling"));
    render();
    const r = spinGrid();
    const added = r.scatters >= 4 ? (inBonus ? 5 : 10) : 0;
    pending = { win: r.win, added };
    persist();

    const flicker = setInterval(() => {
      cells.forEach((c, i) => { if (c.classList.contains("rolling")) paint(c, pick()); });
      play(180 + Math.random() * 60, 0, 0.03, "square");
    }, 80);

    // Columns stop one at a time, left to right.
    for (let col = 0; col < COLS; col++) {
      setTimeout(() => {
        for (let row = 0; row < ROWS; row++) {
          const i = row * COLS + col;
          paint(cells[i], r.grid[i]);
          cells[i].classList.remove("rolling");
          cells[i].classList.add("drop");
        }
        play(320 + col * 40, 0, 0.1);
        if (col < COLS - 1) return;
        clearInterval(flicker);
        cells.forEach((c, i) => {
          if (!r.winners.has(r.grid[i])) return;
          c.classList.remove("drop");
          c.classList.add("win");
        });
        pending = null;
        s.free += added;
        s.credits += r.win;
        s.won += r.win;
        s.busy = false;
        if (r.win) [523, 659, 784, 1047].forEach((f, n) => play(f, 0.15 + n * 0.1, 0.18));
        if (added) [784, 988, 1175, 1568, 1175, 1568].forEach((f, n) => play(f, 0.6 + n * 0.11, 0.2));
        msg.textContent =
          (r.win ? `You won ${r.win} credits.` : "No win.") +
          (added ? ` ${r.scatters} jokers: +${added} free spins.` : "") +
          (!s.free && s.credits < BET ? " Out of credits. Answer questions to earn more." : "");
        persist();
        render();
      }, 600 + col * 180);
    }
  });

  q(".slot-mute").addEventListener("click", (e) => {
    s.muted = !s.muted;
    e.target.textContent = s.muted ? "Sound off" : "Sound on";
    e.target.setAttribute("aria-pressed", s.muted);
  });

  q(".slot-admin form").addEventListener("submit", (e) => {
    e.preventDefault();
    const [pass, amount] = e.target.querySelectorAll("input");
    const note = q(".slot-admin-msg");
    if (pass.value !== PASSWORD) {
      note.textContent = "Wrong password. Credits not changed.";
      return;
    }
    s.credits = Math.floor(Number(amount.value));
    persist();
    render();
    e.target.reset();
    note.textContent = "Credits saved.";
  });

  reward = () => {
    s.credits += REWARD;
    persist();
    render();
    msg.textContent = s.busy ? msg.textContent : `Correct answer: +${REWARD} credits.`;
    play(880);
    play(1320, 0.09, 0.15);
  };
  render();
}
