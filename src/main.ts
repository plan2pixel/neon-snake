import { sfx, setMuted, isMuted, unlockAudio } from "./sound";
import { store } from "./store";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

type Edges = "walls" | "wrap";
type Control = "tap" | "pad" | "swipe";
type State = "menu" | "countdown" | "playing" | "dying" | "paused" | "over";
type Cell = { x: number; y: number };

const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const PINK = "#ff5fa2", CYAN = "#5ce1e6", GOLD = "#ffd23f";
const SHORT_SIDE = 17; // cells along the shorter side of the board
const BONUS_SECS = 6;

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("game");
const ctx = canvas.getContext("2d")!;
const ui = {
  hud: $("hud"), score: $("hud-score"), len: $("hud-len"), best: $("hud-best"),
  mute: $("btn-mute"), toast: $("toast"), countdown: $("countdown"), pad: $("pad"), zones: $("tap-zones"),
  start: $("screen-start"), pauseScreen: $("screen-pause"), over: $("screen-over"),
  startBest: $("start-best"), pauseStats: $("pause-stats"),
  overTitle: $("over-title"), overStars: $("over-stars"), overScore: $("over-score"), overNewBest: $("over-newbest"), overStats: $("over-stats"),
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const touchFirst = window.matchMedia("(pointer: coarse)").matches;
let edges: Edges = (store.get("edges") as Edges) || "wrap";
let control: Control = (store.get("control") as Control) || (touchFirst ? "tap" : "swipe");
let state: State = "menu";

let cols = 24, rows = 17, cell = 24, boardX = 0, boardY = 0, dpr = 1;
let snake: Cell[] = [];
let dir = 1;
let queue: number[] = [];
let food: Cell = { x: 0, y: 0 };
let bonus: (Cell & { t: number }) | null = null;
let grow = 0, score = 0, eaten = 0, bonuses = 0, playTime = 0, turns = 0;
let tickT = 0, countdownT = 0, countdownN = 0, dyingT = 0, toastTimer = 0, zonesT = 0;
let pulses: { x: number; y: number; t: number; color: string }[] = [];
let last = performance.now();

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

function playArea() {
  const w = window.innerWidth, h = window.innerHeight;
  const top = 70, side = 12;
  let bottom = 12;
  const portrait = h > w;
  if (state !== "menu" && control === "pad" && portrait) bottom = 230;
  return { x: side, y: top, w: w - side * 2, h: h - top - bottom };
}

function chooseGrid() {
  const a = playArea();
  const c = Math.max(12, Math.floor(Math.min(a.w, a.h) / SHORT_SIDE));
  cols = Math.max(10, Math.min(40, Math.floor(a.w / c)));
  rows = Math.max(10, Math.min(40, Math.floor(a.h / c)));
}

function layout() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  if (state === "menu") chooseGrid();
  const a = playArea();
  cell = Math.max(6, Math.floor(Math.min(a.w / cols, a.h / rows)));
  boardX = Math.round(a.x + (a.w - cols * cell) / 2);
  boardY = Math.round(a.y + (a.h - rows * cell) / 2);
}

// ---------------------------------------------------------------------------
// Game
// ---------------------------------------------------------------------------

const speedMs = () => Math.max(62, 150 - eaten * 2.4);
const isFree = (x: number, y: number) => !snake.some((s) => s.x === x && s.y === y) && !(food.x === x && food.y === y) && !(bonus && bonus.x === x && bonus.y === y);

function randomFree(): Cell {
  for (let i = 0; i < 500; i++) {
    const x = (Math.random() * cols) | 0, y = (Math.random() * rows) | 0;
    if (isFree(x, y)) return { x, y };
  }
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (isFree(x, y)) return { x, y };
  return { x: 0, y: 0 };
}

function turnTo(d: number) {
  if (state !== "playing" && state !== "countdown") return;
  const lastDir = queue.length ? queue[queue.length - 1] : dir;
  if (d === lastDir || d === (lastDir + 2) % 4 || queue.length >= 2) return;
  queue.push(d);
  turns++;
  sfx.turn();
}

function turnRelative(side: -1 | 1) {
  const lastDir = queue.length ? queue[queue.length - 1] : dir;
  turnTo((lastDir + (side === 1 ? 1 : 3)) % 4);
}

function step() {
  if (queue.length) dir = queue.shift()!;
  const head = snake[0];
  let nx = head.x + DX[dir], ny = head.y + DY[dir];
  if (edges === "wrap") { nx = (nx + cols) % cols; ny = (ny + rows) % rows; }
  else if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) { die(); return; }
  // The tail moves away this step unless we are growing
  const body = grow > 0 ? snake : snake.slice(0, -1);
  if (body.some((s) => s.x === nx && s.y === ny)) { die(); return; }

  snake.unshift({ x: nx, y: ny });
  if (grow > 0) grow--; else snake.pop();

  if (nx === food.x && ny === food.y) {
    eaten++;
    score += 1;
    grow += 1;
    pulses.push({ x: nx, y: ny, t: 0.5, color: PINK });
    sfx.eat(eaten);
    food = randomFree();
    if (eaten % 5 === 0 && !bonus) { bonus = { ...randomFree(), t: BONUS_SECS }; showToast("★ Bonus star!", 1); }
    if (eaten % 10 === 0) showToast(`${eaten} dots!`, 1);
    renderHud();
  } else if (bonus && nx === bonus.x && ny === bonus.y) {
    bonuses++;
    score += 5;
    grow += 2;
    pulses.push({ x: nx, y: ny, t: 0.7, color: GOLD });
    bonus = null;
    sfx.bonus();
    renderHud();
  }
}

function die() {
  state = "dying";
  dyingT = 0.9;
  sfx.crash();
  show(ui.zones, false);
}

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------

const show = (el: HTMLElement, on: boolean) => { el.hidden = !on; };

function goMenu() {
  state = "menu";
  layout();
  demoSnake();
  show(ui.start, true); show(ui.pauseScreen, false); show(ui.over, false); show(ui.hud, false);
  show(ui.countdown, false); show(ui.pad, false); show(ui.zones, false);
  renderStart();
}

function demoSnake() {
  const y = Math.floor(rows / 2);
  snake = Array.from({ length: 8 }, (_, i) => ({ x: Math.floor(cols / 2) - i, y }));
  dir = 1; queue = []; bonus = null;
  food = { x: Math.min(cols - 2, Math.floor(cols / 2) + 5), y };
}

function startGame() {
  unlockAudio();
  state = "countdown"; // so layout reserves room for the pad
  chooseGrid();
  layout();
  const y = Math.floor(rows / 2), x = Math.floor(cols / 3);
  snake = [{ x, y }, { x: x - 1, y }, { x: x - 2, y }];
  dir = 1; queue = []; grow = 0; score = 0; eaten = 0; bonuses = 0; playTime = 0; turns = 0;
  bonus = null; pulses = [];
  food = randomFree();
  show(ui.start, false); show(ui.over, false); show(ui.pauseScreen, false); show(ui.hud, true);
  show(ui.pad, control === "pad");
  renderHud();
  zonesT = 3;
  beginCountdown();
}

function beginCountdown() {
  state = "countdown";
  countdownN = 3;
  countdownT = 0.7;
  tickT = 0;
  show(ui.countdown, true);
  ui.countdown.innerHTML = `<span>3</span>`;
  showZones();
  sfx.tick();
}

function showZones() {
  show(ui.zones, control === "tap");
  ui.zones.classList.toggle("fade", zonesT <= 0);
}

function pause() {
  if (state !== "playing" && state !== "countdown") return;
  state = "paused";
  show(ui.countdown, false); show(ui.zones, false);
  ui.pauseStats.textContent = `Score ${score} · Length ${snake.length}`;
  show(ui.pauseScreen, true);
  $<HTMLButtonElement>("btn-resume").focus({ preventScroll: true });
}

function resume() {
  if (state !== "paused") return;
  show(ui.pauseScreen, false);
  last = performance.now();
  beginCountdown();
}

function endGame(title: string) {
  if (state === "over") return;
  state = "over";
  show(ui.pauseScreen, false); show(ui.countdown, false); show(ui.hud, false); show(ui.pad, false); show(ui.zones, false);

  const key = `best-${edges}`;
  const prev = Number(store.get(key) || 0);
  const isBest = score > prev;
  if (isBest) store.set(key, String(score));
  const best = Math.max(prev, score);
  if (isBest) sfx.best(); else sfx.over();

  const stars = score >= 50 ? 3 : score >= 25 ? 2 : score >= 10 ? 1 : 0;
  ui.overTitle.textContent = title;
  ui.overScore.textContent = String(score);
  ui.overNewBest.hidden = !isBest;
  ui.overStars.innerHTML = [0, 1, 2].map(() => `<span>⭐</span>`).join("");
  ui.overStars.querySelectorAll("span").forEach((s, i) => { if (i < stars) setTimeout(() => s.classList.add("on"), 250 + i * 280); });

  const tiles: [string, string][] = [
    ["Length", String(snake.length)],
    ["Dots eaten", String(eaten)],
    ["Bonus stars", String(bonuses)],
    ["Turns", String(turns)],
    ["Time", fmtTime(playTime)],
    ["Best", String(best)],
  ];
  ui.overStats.innerHTML = tiles.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  show(ui.over, true);
  $<HTMLButtonElement>("btn-again").focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------

function update(dt: number) {
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) ui.toast.classList.remove("show");
  for (const p of pulses) p.t -= dt;
  pulses = pulses.filter((p) => p.t > 0);

  if (state === "menu") {
    // A little demo snake chases its dot behind the start screen
    tickT += dt * 1000;
    if (tickT > 140) {
      tickT = 0;
      const h = snake[0];
      const want = food.x > h.x ? 1 : food.x < h.x ? 3 : food.y > h.y ? 2 : 0;
      if (want !== (dir + 2) % 4) dir = want;
      const nx = (h.x + DX[dir] + cols) % cols, ny = (h.y + DY[dir] + rows) % rows;
      snake.unshift({ x: nx, y: ny });
      snake.pop();
      if (nx === food.x && ny === food.y) food = { x: (Math.random() * cols) | 0, y: (Math.random() * rows) | 0 };
    }
    return;
  }

  if (state === "countdown") {
    countdownT -= dt;
    if (countdownT <= 0) {
      countdownN--;
      if (countdownN > 0) { ui.countdown.innerHTML = `<span>${countdownN}</span>`; countdownT = 0.7; sfx.tick(); }
      else if (countdownN === 0) { ui.countdown.innerHTML = `<span>Go!</span>`; countdownT = 0.4; sfx.go(); }
      else { show(ui.countdown, false); state = "playing"; }
    }
    return;
  }

  if (state === "dying") {
    dyingT -= dt;
    if (dyingT <= 0) endGame(edges === "walls" ? "Bonk!" : "Game over");
    return;
  }

  if (state !== "playing") return;
  playTime += dt;
  if (zonesT > 0 && (zonesT -= dt) <= 0) ui.zones.classList.add("fade");
  if (bonus && (bonus.t -= dt) <= 0) bonus = null;

  tickT += dt * 1000;
  let guard = 0;
  while (tickT >= speedMs() && state === "playing" && guard++ < 3) {
    tickT -= speedMs();
    step();
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = window.innerWidth, h = window.innerHeight;
  ctx.fillStyle = "#0d0d12";
  ctx.fillRect(0, 0, w, h);

  const bw = cols * cell, bh = rows * cell;
  // Board
  ctx.fillStyle = "#121219";
  ctx.fillRect(boardX, boardY, bw, bh);
  ctx.fillStyle = "rgba(255,255,255,.06)";
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) ctx.fillRect(boardX + x * cell + cell / 2 - 1, boardY + y * cell + cell / 2 - 1, 2, 2);
  ctx.save();
  ctx.shadowColor = edges === "walls" ? PINK : CYAN;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = edges === "walls" ? PINK : "rgba(92,225,230,.45)";
  ctx.lineWidth = edges === "walls" ? 3 : 2;
  if (edges === "wrap") ctx.setLineDash([8, 8]);
  ctx.strokeRect(boardX - 2, boardY - 2, bw + 4, bh + 4);
  ctx.restore();

  const t = performance.now() / 1000;
  // Food
  const fx = boardX + food.x * cell + cell / 2, fy = boardY + food.y * cell + cell / 2;
  glowDot(fx, fy, cell * (0.3 + Math.sin(t * 6) * 0.04), CYAN);
  // Bonus star
  if (bonus) {
    const bx = boardX + bonus.x * cell + cell / 2, by = boardY + bonus.y * cell + cell / 2;
    const blink = bonus.t < 2 && Math.sin(t * 20) > 0;
    if (!blink) starShape(bx, by, cell * 0.48, cell * 0.22, GOLD, t);
    // timer ring
    ctx.strokeStyle = "rgba(255,210,63,.5)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(bx, by, cell * 0.62, -Math.PI / 2, -Math.PI / 2 + (bonus.t / BONUS_SECS) * Math.PI * 2); ctx.stroke();
  }

  // Snake
  const dyingFlash = state === "dying" && Math.sin(t * 30) > 0;
  ctx.save();
  ctx.shadowColor = PINK;
  ctx.shadowBlur = 12;
  for (let i = snake.length - 1; i >= 0; i--) {
    const s = snake[i];
    const f = i / Math.max(1, snake.length - 1);
    ctx.fillStyle = dyingFlash ? "#ffffff" : mix(PINK, "#7a2a55", f * 0.7);
    const pad = i === 0 ? 1 : 2 + f * 2;
    roundRect(boardX + s.x * cell + pad, boardY + s.y * cell + pad, cell - pad * 2, cell - pad * 2, cell * 0.3);
    ctx.fill();
  }
  ctx.restore();
  // Eyes
  if (snake.length) {
    const hd = snake[0];
    const cx = boardX + hd.x * cell + cell / 2, cy = boardY + hd.y * cell + cell / 2;
    const px = -DY[dir], py = DX[dir];
    for (const side of [-1, 1]) {
      const ex = cx + DX[dir] * cell * 0.12 + px * side * cell * 0.2;
      const ey = cy + DY[dir] * cell * 0.12 + py * side * cell * 0.2;
      ctx.fillStyle = "#fff"; circle(ex, ey, cell * 0.13);
      ctx.fillStyle = "#0d0d12"; circle(ex + DX[dir] * cell * 0.05, ey + DY[dir] * cell * 0.05, cell * 0.07);
    }
  }

  for (const p of pulses) {
    ctx.strokeStyle = p.color;
    ctx.globalAlpha = p.t * 2;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(boardX + p.x * cell + cell / 2, boardY + p.y * cell + cell / 2, cell * (1.6 - p.t * 2), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function glowDot(x: number, y: number, r: number, color: string) {
  ctx.save();
  ctx.shadowColor = color; ctx.shadowBlur = 16; ctx.fillStyle = color;
  circle(x, y, r);
  ctx.restore();
}

function starShape(x: number, y: number, R: number, r: number, color: string, t: number) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(Math.sin(t * 3) * 0.3);
  ctx.shadowColor = color; ctx.shadowBlur = 16; ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r : R;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function circle(x: number, y: number, r: number) { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2); ctx.fill(); }
function roundRect(x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function mix(a: string, b: string, f: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - f) + ((pb >> s) & 255) * f);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}
function fmtTime(s: number) { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`; }

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

function renderHud() {
  ui.score.textContent = String(score);
  ui.len.textContent = `Length ${snake.length + grow}`;
  const best = Number(store.get(`best-${edges}`) || 0);
  ui.best.textContent = best ? `Best ${best}` : "";
  ui.mute.textContent = isMuted() ? "🔇" : "🔊";
}

function renderStart() {
  document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) => {
    const on = b.dataset.mode === edges;
    b.classList.toggle("active", on); b.setAttribute("aria-checked", String(on));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-control]").forEach((b) => {
    const on = b.dataset.control === control;
    b.classList.toggle("active", on); b.setAttribute("aria-checked", String(on));
  });
  const best = Number(store.get(`best-${edges}`) || 0);
  ui.startBest.textContent = best ? `Your best with ${edges === "walls" ? "walls" : "wrap around"}: ${best}` : "";
}

function showToast(text: string, secs = 1.2) {
  ui.toast.textContent = text;
  ui.toast.classList.add("show");
  toastTimer = secs;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

let swipeStart: { x: number; y: number } | null = null;

canvas.addEventListener("pointerdown", (e) => {
  if (state !== "playing" && state !== "countdown") return;
  if (control === "tap") {
    const side = e.clientX < window.innerWidth / 2 ? -1 : 1;
    turnRelative(side);
    const zone = ui.zones.children[side === -1 ? 0 : 1] as HTMLElement;
    zone.classList.add("flash");
    setTimeout(() => zone.classList.remove("flash"), 120);
  } else {
    swipeStart = { x: e.clientX, y: e.clientY };
  }
});
canvas.addEventListener("pointermove", (e) => {
  if (!swipeStart || control === "tap") return;
  const dx = e.clientX - swipeStart.x, dy = e.clientY - swipeStart.y;
  if (Math.hypot(dx, dy) < 24) return;
  turnTo(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
  swipeStart = { x: e.clientX, y: e.clientY };
});
const endSwipe = () => { swipeStart = null; };
canvas.addEventListener("pointerup", endSwipe);
canvas.addEventListener("pointercancel", endSwipe);

ui.pad.querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
  b.addEventListener("pointerdown", (e) => { e.preventDefault(); turnTo(Number(b.dataset.dir)); }),
);

const KEY_DIR: Record<string, number> = { ArrowUp: 0, w: 0, W: 0, ArrowRight: 1, d: 1, D: 1, ArrowDown: 2, s: 2, S: 2, ArrowLeft: 3, a: 3, A: 3 };
window.addEventListener("keydown", (e) => {
  if (e.key in KEY_DIR && (state === "playing" || state === "countdown")) { e.preventDefault(); turnTo(KEY_DIR[e.key]); }
  if (e.key === "p" || e.key === "P" || e.key === "Escape") {
    if (state === "playing" || state === "countdown") pause();
    else if (state === "paused") resume();
  }
});

document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });
window.addEventListener("blur", pause);
window.addEventListener("resize", layout);

document.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((b) =>
  b.addEventListener("click", () => { edges = b.dataset.mode as Edges; store.set("edges", edges); renderStart(); }),
);
document.querySelectorAll<HTMLButtonElement>("[data-control]").forEach((b) =>
  b.addEventListener("click", () => { control = b.dataset.control as Control; store.set("control", control); renderStart(); }),
);
$("btn-start").addEventListener("click", startGame);
$("btn-pause").addEventListener("click", pause);
$("btn-resume").addEventListener("click", resume);
$("btn-restart").addEventListener("click", startGame);
$("btn-end").addEventListener("click", () => endGame("Game over"));
$("btn-pause-menu").addEventListener("click", goMenu);
$("btn-again").addEventListener("click", startGame);
$("btn-menu").addEventListener("click", goMenu);
ui.mute.addEventListener("click", () => { unlockAudio(); setMuted(!isMuted()); renderHud(); });

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

goMenu();
requestAnimationFrame(frame);

// Handy for automated checks
(window as unknown as { __game: object }).__game = {
  get state() { return state; },
  get score() { return score; },
  get length() { return snake.length; },
  autopilot() {
    // Greedy chase that avoids walls and its own body one step ahead
    const h = snake[0];
    const target = bonus ?? food;
    const options = [0, 1, 2, 3].filter((d) => d !== (dir + 2) % 4).map((d) => {
      let nx = h.x + DX[d], ny = h.y + DY[d];
      if (edges === "wrap") { nx = (nx + cols) % cols; ny = (ny + rows) % rows; }
      const blocked = nx < 0 || ny < 0 || nx >= cols || ny >= rows || snake.slice(0, -1).some((s) => s.x === nx && s.y === ny);
      return { d, blocked, dist: Math.abs(nx - target.x) + Math.abs(ny - target.y) };
    }).filter((o) => !o.blocked).sort((a, b) => a.dist - b.dist);
    if (options.length && options[0].d !== dir && !queue.length) turnTo(options[0].d);
  },
};
