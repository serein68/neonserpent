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

function isRock(st, x, y) { return st.obstacles.some(o => o[0] === x && o[1] === y); }

/* 静态出口数：四邻中既不出界、也不是岩块的格子数（蛇身会移动，不算）。 */
function exits(st, x, y) {
  let n = 0;
  for (const [dx, dy] of DIRS) if (inBounds(x + dx, y + dy) && !isRock(st, x + dx, y + dy)) n++;
  return n;
}

/* 出口 ≤ 1 的格子是死胡同：果实刷在里面，吃下去身长 +1，只能掉头咬颈。
 * 优先从出口 ≥ 2 的空格里选；都没有时才退回全部空格（满盘判定照旧）。 */
function pickCell(st, rng) {
  const f = freeCells(st);
  if (!f.length) return null;
  const ok = f.filter(([x, y]) => exits(st, x, y) >= 2);
  const pool = ok.length ? ok : f;
  return pool[Math.floor(rng() * pool.length)];
}

function spawnFood(st, rng) {
  st.food = pickCell(st, rng);
}

function spawnBonus(st, rng) {
  const c = pickCell(st, rng);
  if (c) { st.bonus = c; st.bonusLeft = BONUS_MS; }
}

/* 在 (x,y) 放岩块后，它的某个非岩块邻格会不会只剩 ≤ 1 个出口（即被围成死胡同）。 */
function makesDeadEnd(st, x, y) {
  for (const [dx, dy] of DIRS) {
    const ax = x + dx, ay = y + dy;
    if (inBounds(ax, ay) && !isRock(st, ax, ay) && exits(st, ax, ay) <= 2) return true;
  }
  return false;
}

/* 公平性约束：不在蛇头正前方 4 格、横向 1 格的走廊内生成岩块，
 * 保证玩家始终有反应距离，而不是被"贴脸"刷出的墙堵死。
 * 玩家已经按下、还在队列里的转向也算"前方"：否则刚按完转向，
 * 岩块可能正好刷在转过去的第一格。
 * 另外不让岩块把任何格子围成死胡同（见 makesDeadEnd）。 */
function inCorridor(h, d, x, y) {
  const ahead = (x - h[0]) * d[0] + (y - h[1]) * d[1];
  const side = Math.abs((x - h[0]) * d[1] - (y - h[1]) * d[0]);
  return ahead > 0 && ahead <= 4 && side <= 1;
}
function spawnObstacles(st, n, rng) {
  const h = st.snake[0];
  const dirs = [st.dir, ...st.queue].map(k => DIRS[k]);
  for (let k = 0; k < n; k++) {
    const f = freeCells(st).filter(([x, y]) => !dirs.some(d => inCorridor(h, d, x, y)) && !makesDeadEnd(st, x, y));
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

/* 一步贪心：朝目标曼哈顿距离最小、且下一步仍有出口的方向走。
 * 只看一步，出口数的权重（2.5/个）大于一步距离差，所以目标贴墙或在角上时
 * 会宁可绕开，最后沿着自己的尾巴转圈、再也吃不到果实。保留它作为实验 2 的对照组。 */
function greedyDir(st) {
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

/* 障碍网格：岩块与蛇身（尾格本步会让出，不算）记为 1。O(格数 + L + R)。 */
function blockedGrid(st) {
  const g = new Uint8Array(COLS * ROWS);
  for (const o of st.obstacles) g[o[1] * COLS + o[0]] = 1;
  for (let i = 0; i < st.snake.length - 1; i++) g[st.snake[i][1] * COLS + st.snake[i][0]] = 1;
  return g;
}

/* 从目标格出发做一次 BFS，得到每个格子到目标的最短步数（不可达为 -1）。 */
function bfsFrom(g, tx, ty) {
  const dist = new Int16Array(COLS * ROWS).fill(-1);
  const q = new Int16Array(COLS * ROWS);
  let head = 0, tail = 0;
  dist[ty * COLS + tx] = 0; q[tail++] = ty * COLS + tx;
  while (head < tail) {
    const c = q[head++], x = c % COLS, y = (c - x) / COLS;
    for (const [dx, dy] of DIRS) {
      const ax = x + dx, ay = y + dy, a = ay * COLS + ax;
      if (!inBounds(ax, ay) || g[a] || dist[a] >= 0) continue;
      dist[a] = dist[c] + 1; q[tail++] = a;
    }
  }
  return dist;
}

/* 从 (sx,sy) 出发能走到的格子数（洪水填充），数到 limit 即停。 */
function floodArea(g, sx, sy, limit) {
  const seen = new Uint8Array(COLS * ROWS);
  const stack = [sy * COLS + sx];
  seen[stack[0]] = 1;
  let n = 0;
  while (stack.length && n < limit) {
    const c = stack.pop(), x = c % COLS, y = (c - x) / COLS;
    n++;
    for (const [dx, dy] of DIRS) {
      const ax = x + dx, ay = y + dy, a = ay * COLS + ax;
      if (!inBounds(ax, ay) || g[a] || seen[a]) continue;
      seen[a] = 1; stack.push(a);
    }
  }
  return n;
}

function lexGreater(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/* 标题页演示蛇：BFS 最短路 + 洪水填充防自困。
 * 依次比较：走过去后剩余空间是否装得下身长 → 到目标的 BFS 距离 → 剩余空间 → 是否直行。
 * 每步 O(格数)：一次 BFS 加至多三次洪水填充。 */
function autopilotDir(st) {
  const h = st.snake[0];
  const g = blockedGrid(st);
  const targets = [st.bonus, st.food].filter(Boolean).map(t => bfsFrom(g, t[0], t[1]));
  let bestD = null, bestKey = null;
  for (let d = 0; d < 4; d++) {
    if ((d + 2) % 4 === st.dir) continue;
    const nx = h[0] + DIRS[d][0], ny = h[1] + DIRS[d][1];
    if (!inBounds(nx, ny) || g[ny * COLS + nx]) continue;
    const area = floodArea(g, nx, ny, st.snake.length);
    let dist = Infinity;
    for (const t of targets) { const v = t[ny * COLS + nx]; if (v >= 0 && v < dist) dist = v; }
    const key = [area >= st.snake.length ? 1 : 0, -dist, area, d === st.dir ? 1 : 0];
    if (!bestKey || lexGreater(key, bestKey)) { bestKey = key; bestD = d; }
  }
  return bestD;
}

const Core = {
  COLS, ROWS, DIRS, BASE_SPS, OBSTACLE_FROM, BONUS_MS,
  inBounds, occupied, freeCells, exits, spawnFood, spawnBonus, spawnObstacles,
  createState, pushDir, expireBonus, step, autopilotDir, greedyDir,
};

if (typeof module !== "undefined" && module.exports) module.exports = Core;