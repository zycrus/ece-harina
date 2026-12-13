// Scatter slots simulator: play credits only, saved in this browser.
const COLS = 6, ROWS = 5, BET = 10, START = 100;
const REWARD = 10, PASSWORD = "iskater", KEY = "eh-slots";
const SCATTER = "🃏";
const BETS = [1, 2, 5, 10, 20, 50, 100];
const round = (n) => Math.round(n * 100) / 100; // small bets pay fractions
const SCALE = 1.45, BUY = 47; // payout scale; buy price as a multiple of the bet
// Multiplier ladder: one step up for each consecutive tumble.
const LADDER = [1, 2, 3, 5], FREE_LADDER = [2, 4, 6, 10];
// [symbol, weight, pay multiplier for 8-9, 10-11, 12+ anywhere]
const SYMBOLS = [
  ["7♦", 20, 0.25, 0.8, 2],
  ["8♠", 19, 0.3, 0.9, 2.5],
  ["9♣", 18, 0.4, 1.1, 3],
  ["10♦", 16, 0.6, 1.5, 4.5],
  ["J♠", 14, 0.7, 1.9, 6],
  ["Q♥", 12, 1.1, 3, 9],
  ["K♠", 10, 1.9, 6, 15],
  ["A♥", 8, 6, 15, 37],
  [SCATTER, 2.3],
];
const TOTAL = SYMBOLS.reduce((a, s) => a + s[1], 0);

function pick() {
  let r = Math.random() * TOTAL;
  return (SYMBOLS.find((s) => (r -= s[1]) < 0) || SYMBOLS[0])[0];
}

// One full spin: tumbles until nothing pays. Bought bonuses start one step up (x4).
export function spinGrid(bet = BET, bonus = false, bought = false) {
  const ladder = bonus ? FREE_LADDER : LADDER;
  const start = bonus && bought ? 1 : 0;
  const count = (g, sym) => g.filter((c) => c === sym).length;
  let grid = Array.from({ length: COLS * ROWS }, pick);
  const steps = [];
  let total = 0;
  for (;;) {
    const level = Math.min(start + steps.length, ladder.length - 1);
    const winners = new Set();
    let base = 0;
    for (const [sym, , a, b, c] of SYMBOLS) {
      const n = count(grid, sym);
      if (sym !== SCATTER && n >= 8) {
        base += bet * SCALE * (n >= 12 ? c : n >= 10 ? b : a);
        winners.add(sym);
      }
    }
    total += base * ladder[level];
    steps.push({ grid, winners, level });
    if (!winners.size) break;
    // Winning cards vanish, the rest fall, new cards fill from the top.
    const next = [...grid];
    for (let col = 0; col < COLS; col++) {
      const keep = [];
      for (let row = 0; row < ROWS; row++) {
        const card = grid[row * COLS + col];
        if (!winners.has(card)) keep.push(card);
      }
      while (keep.length < ROWS) keep.unshift(pick());
      keep.forEach((card, row) => (next[row * COLS + col] = card));
    }
    grid = next;
  }
  const scatters = count(grid, SCATTER);
  const scatterPay = scatters >= 6 ? 100 : scatters === 5 ? 5 : scatters === 4 ? 3 : 0;
  const added = bonus ? (scatters >= 3 ? 5 : 0) : scatters >= 4 ? 15 : 0;
  if (added) steps.at(-1).winners.add(SCATTER);
  return { steps, win: round(total + bet * SCALE * scatterPay), added, scatters };
}

// Card art lives in public/cards. "7♦" -> card-7-diamonds.svg, the joker -> card-joker-scatter.svg.
const SUITS = { "♠": "spades", "♥": "hearts", "♦": "diamonds", "♣": "clubs" };
const base = import.meta.env?.BASE_URL ?? "/";
const cardName = (card) => (card === SCATTER ? "joker" : `${card.slice(0, -1)}-${SUITS[card.slice(-1)]}`);
const cardUrl = (card) => `${base}cards/card-${card === SCATTER ? "joker-scatter" : cardName(card)}.svg`;

function paint(el, card) {
  el.dataset.card = card;
  let img = el.firstElementChild;
  if (!img) img = el.appendChild(document.createElement("img"));
  img.src = cardUrl(card);
  img.alt = card === SCATTER ? "Joker (scatter)" : cardName(card).replace("-", " of ");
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

let muted = false; // controlled from the Settings tab
export const setSlotSound = (on) => { muted = !on; };

let reward = () => {};
export const rewardCorrect = (n = 1) => reward(n);

export function initSlots(root) {
  if (!root) return;
  root.innerHTML = `
    <div class="card-title">IS-KA-TER</div>
    <div class="slot-mult" aria-label="Multiplier"></div>
    <div class="slot-grid" aria-label="Slot reels"></div>
    <div class="slot-msg" role="status">Press Spin to play.</div>
    <div class="slot-info subtitle"></div>
    <div class="slot-actions">
      <label class="subtitle">Bet <select class="slot-bet">${BETS.map((b) => `<option>${b}</option>`).join("")}</select></label>
      <button type="button" class="btn btn-ghost slot-buy"></button>
    </div>
    <div class="slot-actions">
      <button type="button" class="btn btn-primary slot-spin"></button>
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
  SYMBOLS.forEach(([card]) => { new Image().src = cardUrl(card); });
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
    freeBet: saved.freeBet ?? BET, bought: saved.bought ?? false, spins: 0, bet: 0, won: 0, busy: false,
  };
  const save = (credits = s.credits, free = s.free) => {
    try { localStorage.setItem(KEY, JSON.stringify({ credits, free, freeBet: s.freeBet, bought: s.bought })); } catch { /* not saved */ }
  };
  const play = (...args) => { if (!muted) tone(...args); };
  let pending = null; // result already decided but still animating
  const persist = () =>
    pending ? save(round(s.credits + pending.win), s.free + pending.added) : save();
  const betEl = q(".slot-bet"), buyBtn = q(".slot-buy"), multEl = q(".slot-mult");
  const stake = () => Number(betEl.value);
  const showMult = (free, level) => {
    multEl.innerHTML = (free ? FREE_LADDER : LADDER)
      .map((m, i) => `<span${i === level ? ' class="on" aria-current="true"' : ""}>×${m}</span>`).join("");
  };
  const idle = () => showMult(s.free > 0, s.free > 0 && s.bought ? 1 : 0);
  betEl.value = BET;
  idle();
  let autoTimer = null;
  // Free spins play themselves; they wait while the slots are hidden.
  const autoSpin = () => {
    autoTimer = null;
    if (!s.free || s.busy) return;
    if (root.classList.contains("hidden")) autoTimer = setTimeout(autoSpin, 1000);
    else spin();
  };
  const render = () => {
    if (s.free && !s.busy && !autoTimer) autoTimer = setTimeout(autoSpin, 1600);
    // Free spins stay at the bet that triggered or bought them.
    if (s.free) betEl.value = s.freeBet;
    betEl.disabled = s.busy || s.free > 0;
    buyBtn.textContent = `Buy 15 free spins (${BUY * stake()})`;
    buyBtn.disabled = s.busy || s.free > 0 || s.credits < BUY * stake();
    spinBtn.textContent = s.free ? `Auto spinning (${s.free} free left)` : `Spin (${stake()} credits)`;
    spinBtn.disabled = s.busy || s.free > 0 || s.credits < stake();
    const rtp = s.bet ? `${((s.won / s.bet) * 100).toFixed(1)}%` : "n/a";
    q(".slot-info").textContent =
      `Credits: ${s.credits} | Spins: ${s.spins} | Bet: ${s.bet} | Won: ${s.won} | Return: ${rtp}`;
  };
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const spin = async () => {
    if (s.busy) return;
    const inBonus = s.free > 0;
    if (inBonus) s.free--;
    else {
      if (s.credits < stake()) return;
      s.credits -= stake();
      s.bet += stake();
      s.freeBet = stake();
      s.bought = false;
    }
    s.spins++;
    s.busy = true;
    msg.textContent = "Spinning...";
    showMult(inBonus, inBonus && s.bought ? 1 : 0);
    cells.forEach((c) => c.classList.remove("win", "drop"));
    cells.forEach((c) => c.classList.add("rolling"));
    render();
    const r = spinGrid(s.freeBet, inBonus, s.bought);
    pending = { win: r.win, added: r.added };
    persist();

    const flicker = setInterval(() => {
      cells.forEach((c) => { if (c.classList.contains("rolling")) paint(c, pick()); });
      play(180 + Math.random() * 60, 0, 0.03, "square");
    }, 80);
    await sleep(500);
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) {
        const i = row * COLS + col;
        paint(cells[i], r.steps[0].grid[i]);
        cells[i].classList.remove("rolling");
        cells[i].classList.add("drop");
      }
      play(320 + col * 40, 0, 0.1);
      await sleep(160);
    }
    clearInterval(flicker);

    for (let n = 0; n < r.steps.length; n++) {
      const { grid, winners, level } = r.steps[n];
      showMult(inBonus, level);
      cells.forEach((c, i) => {
        const changed = n > 0 && c.dataset.card !== grid[i];
        paint(c, grid[i]);
        c.classList.remove("drop", "win");
        void c.offsetWidth;
        if (winners.has(grid[i])) c.classList.add("win");
        else if (changed) c.classList.add("drop");
      });
      if (!winners.size) break;
      msg.textContent = `Tumble ${n + 1}...`;
      [523, 659, 784].forEach((f, k) => play(f * (1 + n * 0.12), k * 0.08, 0.15));
      await sleep(750);
    }

    pending = null;
    s.free += r.added;
    s.credits = round(s.credits + r.win);
    s.won = round(s.won + r.win);
    s.busy = false;
    if (r.added) [784, 988, 1175, 1568, 1175, 1568].forEach((f, k) => play(f, 0.3 + k * 0.11, 0.2));
    msg.textContent =
      (r.win ? `You won ${r.win} credits.` : "No win.") +
      (r.added ? ` ${r.scatters} jokers: +${r.added} free spins.` : "") +
      (!s.free && s.credits < stake() ? " Not enough credits for this bet. Lower it or answer questions." : "");
    persist();
    render();
  };
  spinBtn.addEventListener("click", spin);

  betEl.addEventListener("change", render);
  buyBtn.addEventListener("click", () => {
    const cost = BUY * stake();
    if (s.busy || s.free || s.credits < cost) return;
    if (!buyBtn.dataset.armed) {
      buyBtn.dataset.armed = "1";
      buyBtn.textContent = `Tap again to spend ${cost}`;
      setTimeout(() => { delete buyBtn.dataset.armed; render(); }, 3000);
      return;
    }
    delete buyBtn.dataset.armed;
    s.credits -= cost;
    s.bet += cost;
    s.freeBet = stake();
    s.free = 15;
    s.bought = true;
    idle();
    msg.textContent = "Bought 15 free spins, starting at x4.";
    persist();
    render();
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

  reward = (n = 1) => {
    s.credits = round(s.credits + REWARD * n);
    persist();
    render();
    msg.textContent = s.busy ? msg.textContent : `Correct answers: +${REWARD * n} credits.`;
  };
  render();
}
