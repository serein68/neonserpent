/* 核心规则：纯逻辑，无 DOM 依赖，可在 Node 中直接测试。
 * 状态对象 st 由 createState 生成；step 推进一步并返回事件列表，
 * 表现层（渲染/音效/HUD）只消费事件，不反过来改规则。 */
"use strict";

const COLS = 21, ROWS = 21;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // 上 右 下 左
const BASE_SPS = { easy: 6, normal: 8.5, hard: 11.5 };
const OBSTACLE_FROM = { easy: 5, normal: 3, hard: 2 };
const BONUS_MS = 6000;

function inBounds(x, y) { return x >= 0 && y >= 0 && x < COLS && y < ROWS; }

function occupied(st, x, y, ignoreTail) {
  for (const o of st.obstacles) if (o[0] === x && o[1] === y) return true;
  const n = st.snake.length - (ignoreTail ? 1 : 0);
  for (let i = 0; i < n; i++) if (st.snake[i][0] === x && st.snake[i][1] === y) return true;
  return false;
}

function freeCells(st) {
  const out = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    if (occupied(st, x, y, false)) continue;
    if (st.food && st.food[0] === x && st.food[1] === y) continue;
    if (st.bonus && st.bonus[0] === x && st.bonus[1] === y) continue;
    out.push([x, y]);
  }
  return out;
}

function spawnFood(st, rng) {
  const f = freeCells(st);
  st.food = f.length ? f[Math.floor(rng() * f.length)] : null;
}

function spawnBonus(st, rng) {
  const f = freeCells(st);
  if (f.length) { st.bonus = f[Math.floor(rng() * f.length)]; st.bonusLeft = BONUS_MS; }
}

/* 公平性约束：不在蛇头正前方 4 格、横向 1 格的走廊内生成岩块，
 * 保证玩家始终有反应距离，而不是被"贴脸"刷出的墙堵死。 */
function spawnObstacles(st, n, rng) {
  const h = st.snake[0], d = DIRS[st.dir];
  for (let k = 0; k < n; k++) {
    const f = freeCells(st).filter(([x, y]) => {
      const ahead = (x - h[0]) * d[0] + (y - h[1]) * d[1];
      const side = Math.abs((x - h[0]) * d[1] - (y - h[1]) * d[0]);
      return !(ahead > 0 && ahead <= 4 && side <= 1);
    });
    if (!f.length) return;
    st.obstacles.push(f[Math.floor(rng() * f.length)]);
  }
}

function createState(diff, rng) {
  rng = rng || Math.random;
  const cy = Math.floor(ROWS / 2);
  const st = {
    diff,
    snake: [[5, cy], [4, cy], [3, cy]],
    prevSnake: [[5, cy], [4, cy], [3, cy]],
    dir: 1, queue: [],
    food: null, bonus: null, bonusLeft: 0,
    obstacles: [],
    score: 0, fruits: 0, level: 1,
    stepMs: 1000 / BASE_SPS[diff],
    alive: true, win: false,
  };
  spawnFood(st, rng);
  return st;
}

/* 转向队列：最多缓冲 2 次输入；禁止与"上一次有效方向"相反，
 * 避免一帧内连按两键导致直接掉头咬颈。 */
function pushDir(st, d) {
  const last = st.queue.length ? st.queue[st.queue.length - 1] : st.dir;
  if (d === last || (d + 2) % 4 === last) return false;
  if (st.queue.length >= 2) return false;
  st.queue.push(d);
  return true;
}

function expireBonus(st, dt) {
  if (!st.bonus) return false;
  st.bonusLeft -= dt;
  if (st.bonusLeft <= 0) { st.bonus = null; st.bonusLeft = 0; return true; }
  return false;
}

/* 推进一步。返回事件：turn / eat / bonus / level / die / win。 */
function step(st, rng) {
  rng = rng || Math.random;
  const ev = [];
  if (!st.alive) return ev;
  st.prevSnake = st.snake.map(p => p.slice());
  if (st.queue.length) { st.dir = st.queue.shift(); ev.push({ t: "turn" }); }
  const h = st.snake[0];
  const nx = h[0] + DIRS[st.dir][0], ny = h[1] + DIRS[st.dir][1];
  const eatFood = !!st.food && nx === st.food[0] && ny === st.food[1];
  const eatBonus = !!st.bonus && nx === st.bonus[0] && ny === st.bonus[1];
  const hitWall = !inBounds(nx, ny);
  const hitRock = st.obstacles.some(o => o[0] === nx && o[1] === ny);
  // 不吃果实时尾格本步会让出，可以进入；吃果实时尾格保留，进入即撞自己
  const hitSelf = occupied(st, nx, ny, !eatFood);
  if (hitWall || hitRock || hitSelf) {
    st.alive = false;
    ev.push({ t: "die", x: h[0], y: h[1], cause: hitWall ? "wall" : hitRock ? "rock" : "self" });
    return ev;
  }
  st.snake.unshift([nx, ny]);
  if (eatFood) {
    st.fruits++;
    const gain = 10 + (st.level - 1) * 2;
    st.score += gain;
    ev.push({ t: "eat", x: nx, y: ny, gain });
    spawnFood(st, rng);
    if (st.fruits % 4 === 0 && !st.bonus) spawnBonus(st, rng);
    const nl = 1 + Math.floor(st.fruits / 5);
    if (nl > st.level) {
      st.level = nl;
      st.stepMs = 1000 / Math.min(20, BASE_SPS[st.diff] + (st.level - 1) * 0.7);
      const rocks = st.level >= OBSTACLE_FROM[st.diff];
      if (rocks) spawnObstacles(st, 2, rng);
      ev.push({ t: "level", level: st.level, rocks });
    }
    if (!st.food) { st.win = true; st.alive = false; ev.push({ t: "win" }); return ev; }
  } else if (eatBonus) {
    st.score += 50;
    st.bonus = null; st.bonusLeft = 0;
    st.snake.pop(); // 金星只加分不增长
    ev.push({ t: "bonus", x: nx, y: ny });
  } else {
    st.snake.pop();
  }
  return ev;
}

/* 标题页演示蛇的贪心策略：朝目标曼哈顿距离最小、且下一步仍有出口的方向走。 */
function autopilotDir(st) {
  const h = st.snake[0], target = st.bonus || st.food;
  let bestD = null, bestScore = -1e9;
  for (let d = 0; d < 4; d++) {
    if ((d + 2) % 4 === st.dir) continue;
    const nx = h[0] + DIRS[d][0], ny = h[1] + DIRS[d][1];
    if (!inBounds(nx, ny) || occupied(st, nx, ny, true)) continue;
    let s = target ? -(Math.abs(nx - target[0]) + Math.abs(ny - target[1])) : 0;
    let space = 0;
    for (let e = 0; e < 4; e++) {
      const ax = nx + DIRS[e][0], ay = ny + DIRS[e][1];
      if (inBounds(ax, ay) && !occupied(st, ax, ay, true)) space++;
    }
    s += space * 2.5 + (d === st.dir ? 1.2 : 0);
    if (s > bestScore) { bestScore = s; bestD = d; }
  }
  return bestD;
}

const Core = {
  COLS, ROWS, DIRS, BASE_SPS, OBSTACLE_FROM, BONUS_MS,
  inBounds, occupied, freeCells, spawnFood, spawnBonus, spawnObstacles,
  createState, pushDir, expireBonus, step, autopilotDir,
};

if (typeof module !== "undefined" && module.exports) module.exports = Core;