/* 表现层入口：状态机（标题演示/对局/暂停/结算）、输入、HUD、主循环。
 * 规则全部来自 Core，画面全部来自 Renderer，声音全部来自 Audio。 */
"use strict";

const cv = document.getElementById("game");
const $ = id => document.getElementById(id);
const renderer = createRenderer(cv);
const audio = createAudio();

let state = "menu";            // menu | play | pause | over
let diff = "normal";
let st = Core.createState(diff);
let best = Number(localStorage.getItem("neon-serpent-best") || 0);
let acc = 0, lastT = 0;
let overToken = 0, demoResetTimer = 0;

/* ---------- HUD / 横幅 ---------- */
function syncHud() {
  $("stScore").querySelector(".n").textContent = st.score;
  // 标题页的演示蛇不是玩家在玩，它的得分不能算进"最佳"
  $("stBest").querySelector(".n").textContent = state === "menu" ? best : Math.max(best, st.score);
  $("stLevel").querySelector(".n").textContent = st.level;
  $("stLen").querySelector(".n").textContent = st.snake.length;
}
function flashStat(id) { const el = $(id); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
function showBanner(t, s) {
  $("bannerTitle").textContent = t; $("bannerSub").textContent = s;
  const b = $("banner"); b.classList.remove("show"); void b.offsetWidth; b.classList.add("show");
}

/* ---------- 生命周期 ---------- */
function resetGame() {
  st = Core.createState(diff);
  acc = 0; demoResetTimer = 0;
  renderer.resetFx();
  syncHud();
}
function startGame() {
  overToken++;
  resetGame();
  state = "play";
  $("ovStart").classList.remove("show");
  $("ovOver").classList.remove("show");
  $("ovPause").classList.remove("show");
  $("pauseBtn").textContent = "暂停";
}
function toMenu() {
  overToken++;
  resetGame();
  state = "menu";
  $("ovOver").classList.remove("show");
  $("ovPause").classList.remove("show");
  $("ovStart").classList.add("show");
}
function setPause(on) {
  if (on && state === "play") {
    state = "pause"; $("ovPause").classList.add("show"); $("pauseBtn").textContent = "继续";
  } else if (!on && state === "pause") {
    state = "play"; $("ovPause").classList.remove("show"); $("pauseBtn").textContent = "暂停";
    lastT = performance.now();
  }
}
function endRun(win) {
  state = "over";
  renderer.addShake(16);
  renderer.addFlash(win ? "163,230,53" : "251,75,95");
  const h = st.snake[0];
  renderer.burst(h[0], h[1], win ? "163,230,53" : "251,75,95", 46, 6);
  audio.die();
  const isRecord = st.score > best;
  if (isRecord) { best = st.score; localStorage.setItem("neon-serpent-best", String(best)); }
  syncHud();
  const token = ++overToken;
  setTimeout(() => {
    if (token !== overToken || state !== "over") return; // 快速重开时丢弃过期结算
    $("overTitle").textContent = win ? "通关！" : "终局";
    $("overSub").textContent = win ? "PERFECT RUN" : "GAME OVER";
    $("overScore").textContent = st.score;
    $("recordBadge").style.display = isRecord ? "inline-block" : "none";
    $("overMeta").textContent = `身长 ${st.snake.length} · 等级 ${st.level} · 最佳 ${best}`;
    $("ovOver").classList.add("show");
  }, 650);
}

/* ---------- 事件 → 反馈 ---------- */
function consume(ev) {
  for (const e of ev) {
    if (e.t === "turn") { if (state === "play") audio.turn(); }
    else if (e.t === "eat") {
      renderer.burst(e.x, e.y, "244,63,126", 20, 4);
      renderer.addFloat(e.x, e.y, "+" + e.gain, "244,63,126");
      if (state === "play") { audio.eat(); flashStat("stScore"); }
    } else if (e.t === "bonus") {
      renderer.burst(e.x, e.y, "251,191,36", 30, 5);
      renderer.addFloat(e.x, e.y, "+50", "251,191,36");
      renderer.addShake(6);
      if (state === "play") { audio.bonus(); flashStat("stScore"); }
    } else if (e.t === "level") {
      if (state === "play") {
        showBanner("LEVEL " + e.level, "速度提升" + (e.rocks ? " · 岩块出现" : ""));
        renderer.addShake(5);
        audio.level(); flashStat("stLevel");
      }
    } else if (e.t === "die") {
      if (state === "menu") demoResetTimer = 600;
      else endRun(false);
    } else if (e.t === "win") {
      endRun(true);
    }
  }
}

/* ---------- 主循环：固定步长逻辑 + 插值渲染 ---------- */
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(now - lastT, 100);
  lastT = now;
  if (state === "play" || state === "menu") {
    if (state === "menu" && demoResetTimer > 0) {
      demoResetTimer -= dt;
      if (demoResetTimer <= 0) resetGame();
    } else {
      acc += dt;
      let guard = 0;
      while (acc >= st.stepMs && guard++ < 4) {
        acc -= st.stepMs;
        if (state === "menu") {
          const d = Core.autopilotDir(st);
          if (d !== null) st.dir = d;
        }
        consume(Core.step(st));
        syncHud();
        if (state === "over") break;
      }
    }
    Core.expireBonus(st, dt);
  }
  renderer.frame(st, now, Math.min(acc / st.stepMs, 1));
}
requestAnimationFrame(t => { lastT = t; requestAnimationFrame(loop); });

/* ---------- 输入 ---------- */
const KEYMAP = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
document.addEventListener("keydown", e => {
  if (e.code in KEYMAP) { e.preventDefault(); if (state === "play") Core.pushDir(st, KEYMAP[e.code]); return; }
  if (e.code === "Space" || e.code === "KeyP") {
    e.preventDefault();
    if (state === "play") setPause(true);
    else if (state === "pause") setPause(false);
    else if (state === "menu") { audio.unlock(); startGame(); }
    return;
  }
  if (e.code === "KeyR") { if (state !== "menu") { audio.click(); startGame(); } return; }
  if (e.code === "Enter") { if (state === "menu" || state === "over") startGame(); }
});
let touchStart = null;
cv.addEventListener("touchstart", e => { touchStart = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
cv.addEventListener("touchend", e => {
  if (!touchStart) return;
  const dx = e.changedTouches[0].clientX - touchStart[0], dy = e.changedTouches[0].clientY - touchStart[1];
  touchStart = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  if (state === "play") Core.pushDir(st, Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
}, { passive: true });
document.querySelectorAll(".dpad button[data-d]").forEach(b => {
  b.addEventListener("pointerdown", e => { e.preventDefault(); if (state === "play") Core.pushDir(st, Number(b.dataset.d)); });
});
$("dpadPause").addEventListener("click", () => { state === "play" ? setPause(true) : setPause(false); });

$("startBtn").addEventListener("click", () => { audio.unlock(); audio.click(); startGame(); });
$("againBtn").addEventListener("click", () => { audio.click(); startGame(); });
$("menuBtn").addEventListener("click", () => { audio.click(); toMenu(); });
$("resumeBtn").addEventListener("click", () => { audio.click(); setPause(false); });
$("pauseRestartBtn").addEventListener("click", () => { audio.click(); startGame(); });
$("pauseBtn").addEventListener("click", () => { audio.click(); state === "play" ? setPause(true) : setPause(false); });
$("restartBtn").addEventListener("click", () => { audio.click(); startGame(); });
$("diff").addEventListener("change", e => {
  diff = e.target.value; audio.click();
  if (state === "play" || state === "pause") startGame(); else resetGame();
});
const audioBtn = $("audioBtn");
audioBtn.addEventListener("click", () => {
  audio.setOn(!audio.on);
  audioBtn.classList.toggle("off", !audio.on);
  $("audioLabel").textContent = audio.on ? "音效 开" : "音效 关";
  if (audio.on) { audio.unlock(); audio.click(); }
});
document.addEventListener("visibilitychange", () => { if (document.hidden && state === "play") setPause(true); });

syncHud();