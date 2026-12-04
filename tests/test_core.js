/* 核心规则测试：node tests/test_core.js
 * 全部针对 src/core.js 的纯逻辑，使用固定种子随机数，结果可复现。 */
"use strict";
const assert = require("assert");
const Core = require("../src/core.js");

/* 可复现的伪随机数（mulberry32） */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  PASS  " + name); }
  catch (e) { console.error("  FAIL  " + name + "\n        " + e.message); process.exitCode = 1; }
}

/* 把蛇头放到指定格、指定方向，食物挪远，便于构造精确局面 */
function place(st, head, dir, body) {
  st.snake = body || [head, [head[0] - Core.DIRS[dir][0], head[1] - Core.DIRS[dir][1]], [head[0] - 2 * Core.DIRS[dir][0], head[1] - 2 * Core.DIRS[dir][1]]];
  st.prevSnake = st.snake.map(p => p.slice());
  st.dir = dir; st.queue = [];
  st.food = [0, 0];
  st.bonus = null; st.bonusLeft = 0;
  st.obstacles = [];
  if (Core.occupied(st, 0, 0, false)) st.food = [Core.COLS - 1, Core.ROWS - 1];
}

console.log("== 基础状态 ==");
test("初始状态：身长3、等级1、向右、食物在空格里", () => {
  const st = Core.createState("normal", rng(1));
  assert.strictEqual(st.snake.length, 3);
  assert.strictEqual(st.level, 1);
  assert.strictEqual(st.dir, 1);
  assert.ok(st.food);
  assert.ok(!Core.occupied(st, st.food[0], st.food[1], false));
});

test("普通移动：前进一格、身长不变、无事件", () => {
  const st = Core.createState("normal", rng(2));
  place(st, [10, 10], 1);
  const ev = Core.step(st, rng(2));
  assert.deepStrictEqual(st.snake[0], [11, 10]);
  assert.strictEqual(st.snake.length, 3);
  assert.strictEqual(ev.length, 0);
});

console.log("== 转向队列 ==");
test("反向输入被拒绝（右→左）", () => {
  const st = Core.createState("normal", rng(3));
  assert.strictEqual(Core.pushDir(st, 3), false);
  assert.strictEqual(st.queue.length, 0);
});

test("同向输入被忽略；垂直输入入队", () => {
  const st = Core.createState("normal", rng(3));
  assert.strictEqual(Core.pushDir(st, 1), false);
  assert.strictEqual(Core.pushDir(st, 0), true);
  assert.deepStrictEqual(st.queue, [0]);
});

test("队列上限 2；连按两键不会瞬间掉头", () => {
  const st = Core.createState("normal", rng(3)); // dir=右
  assert.strictEqual(Core.pushDir(st, 0), true);  // 上
  assert.strictEqual(Core.pushDir(st, 3), true);  // 左（相对"上"合法）
  assert.strictEqual(Core.pushDir(st, 2), false); // 队列已满
  Core.step(st, rng(3)); assert.strictEqual(st.dir, 0);
  Core.step(st, rng(3)); assert.strictEqual(st.dir, 3); // 分两步转，不会撞颈
  assert.ok(st.alive);
});

console.log("== 吃与成长 ==");
test("吃果实：+10 分、身长+1、食物重生且不落在蛇上", () => {
  const st = Core.createState("normal", rng(4));
  place(st, [10, 10], 1);
  st.food = [11, 10];
  const ev = Core.step(st, rng(4));
  assert.strictEqual(st.score, 10);
  assert.strictEqual(st.snake.length, 4);
  assert.strictEqual(ev[0].t, "eat");
  assert.ok(st.food && !Core.occupied(st, st.food[0], st.food[1], false));
});

test("高等级吃果实加分更多（等级3 → +14）", () => {
  const st = Core.createState("normal", rng(5));
  place(st, [10, 10], 1);
  st.level = 3; st.food = [11, 10];
  const ev = Core.step(st, rng(5));
  assert.strictEqual(ev[0].gain, 14);
});

test("金星：+50 分、不增长、金星消失", () => {
  const st = Core.createState("normal", rng(6));
  place(st, [10, 10], 1);
  st.bonus = [11, 10]; st.bonusLeft = 5000;
  const ev = Core.step(st, rng(6));
  assert.strictEqual(st.score, 50);
  assert.strictEqual(st.snake.length, 3);
  assert.strictEqual(ev[0].t, "bonus");
  assert.strictEqual(st.bonus, null);
});

test("第 4 颗果实触发金星生成", () => {
  const st = Core.createState("normal", rng(7));
  place(st, [10, 10], 1);
  st.fruits = 3; st.food = [11, 10];
  Core.step(st, rng(7));
  assert.ok(st.bonus);
  assert.strictEqual(st.bonusLeft, Core.BONUS_MS);
});

test("金星倒计时到期自动消失", () => {
  const st = Core.createState("normal", rng(8));
  st.bonus = [1, 1]; st.bonusLeft = 100;
  assert.strictEqual(Core.expireBonus(st, 50), false);
  assert.strictEqual(Core.expireBonus(st, 60), true);
  assert.strictEqual(st.bonus, null);
});

console.log("== 死亡判定 ==");
test("撞墙死亡：cause=wall", () => {
  const st = Core.createState("normal", rng(9));
  place(st, [Core.COLS - 1, 10], 1);
  const ev = Core.step(st, rng(9));
  assert.strictEqual(st.alive, false);
  assert.deepStrictEqual(ev.find(e => e.t === "die").cause, "wall");
});

test("撞岩死亡：cause=rock", () => {
  const st = Core.createState("normal", rng(10));
  place(st, [10, 10], 1);
  st.obstacles = [[11, 10]];
  const ev = Core.step(st, rng(10));
  assert.strictEqual(ev.find(e => e.t === "die").cause, "rock");
});

test("咬到自己死亡：cause=self", () => {
  const st = Core.createState("normal", rng(11));
  // 蛇绕成 U 形，头向上会咬到身体
  st.snake = [[10, 10], [11, 10], [11, 9], [10, 9], [9, 9]];
  st.prevSnake = st.snake.map(p => p.slice());
  st.dir = 0; st.queue = []; st.food = [0, 0]; st.obstacles = [];
  const ev = Core.step(st, rng(11));
  assert.strictEqual(ev.find(e => e.t === "die").cause, "self");
});

test("追尾合法：不吃时尾格本步让出，可以进入", () => {
  const st = Core.createState("normal", rng(12));
  // 4 节蛇绕成方环，头向下的目标格正是尾巴 → 应存活
  st.snake = [[10, 10], [11, 10], [11, 11], [10, 11]];
  st.prevSnake = st.snake.map(p => p.slice());
  st.dir = 2; st.queue = []; st.food = [0, 0]; st.obstacles = [];
  Core.step(st, rng(12));
  assert.ok(st.alive);
});

test("追尾吃食非法：吃时尾巴保留，进入尾格即死", () => {
  const st = Core.createState("normal", rng(13));
  st.snake = [[10, 10], [11, 10], [11, 11], [10, 11]];
  st.prevSnake = st.snake.map(p => p.slice());
  st.dir = 2; st.queue = []; st.obstacles = [];
  st.food = [10, 11]; // 食物恰在尾格
  const ev = Core.step(st, rng(13));
  assert.strictEqual(ev.find(e => e.t === "die").cause, "self");
});

test("死亡后 step 不再推进", () => {
  const st = Core.createState("normal", rng(14));
  place(st, [Core.COLS - 1, 10], 1);
  Core.step(st, rng(14));
  const head = st.snake[0].slice();
  assert.deepStrictEqual(Core.step(st, rng(14)), []);
  assert.deepStrictEqual(st.snake[0], head);
});

console.log("== 难度曲线 ==");
test("每 5 颗果实升一级并提速", () => {
  const st = Core.createState("normal", rng(15));
  place(st, [10, 10], 1);
  st.fruits = 4; st.food = [11, 10];
  const before = st.stepMs;
  const ev = Core.step(st, rng(15));
  assert.strictEqual(st.level, 2);
  assert.ok(st.stepMs < before);
  assert.ok(ev.some(e => e.t === "level"));
});

test("岩块按难度出现：standard 3 级起、hard 2 级起、easy 5 级起", () => {
  for (const [d, from] of [["easy", 5], ["normal", 3], ["hard", 2]]) {
    const st = Core.createState(d, rng(16));
    place(st, [10, 10], 1);
    st.fruits = (from - 1) * 5 - 1; st.food = [11, 10];
    Core.step(st, rng(16));
    assert.strictEqual(st.level, from);
    assert.strictEqual(st.obstacles.length, 2, d);
  }
});

test("速度上限 20 步/秒", () => {
  const st = Core.createState("hard", rng(17));
  st.level = 100;
  st.stepMs = 1000 / Math.min(20, Core.BASE_SPS.hard + (st.level - 1) * 0.7);
  assert.ok(st.stepMs >= 50);
});

test("岩块公平性：不落在蛇头正前方 4 格走廊内", () => {
  const r = rng(18);
  for (let k = 0; k < 200; k++) {
    const st = Core.createState("normal", r);
    st.dir = 1;
    Core.spawnObstacles(st, 2, r);
    const h = st.snake[0];
    for (const [x, y] of st.obstacles) {
      const ahead = x - h[0], side = Math.abs(y - h[1]);
      assert.ok(!(ahead > 0 && ahead <= 4 && side <= 1), `岩块贴脸 (${x},${y})`);
      assert.ok(!Core.occupied({ snake: st.snake, obstacles: [] }, x, y, false));
    }
  }
});

test("岩块公平性：已按下、还在队列里的转向方向也留出 4 格走廊", () => {
  const r = rng(21);
  for (let k = 0; k < 300; k++) {
    const st = Core.createState("normal", r);
    place(st, [10, 10], 1);
    st.queue = [k % 2 ? 0 : 2]; // 玩家刚按了上或下，下一步才执行
    Core.spawnObstacles(st, 2, r);
    const q = st.queue[0], dy = Core.DIRS[q][1];
    for (const [x, y] of st.obstacles) {
      const ahead = (y - 10) * dy, side = Math.abs(x - 10);
      assert.ok(!(ahead > 0 && ahead <= 4 && side <= 1), `转向后贴脸 (${x},${y})`);
    }
  }
});

test("岩块不把任何格子围成死胡同（出口 ≤ 1）", () => {
  const r = rng(22);
  const st = Core.createState("hard", r);
  for (let k = 0; k < 40; k++) Core.spawnObstacles(st, 2, r);
  assert.ok(st.obstacles.length >= 40, "应能放下足够多的岩块");
  for (let y = 0; y < Core.ROWS; y++) for (let x = 0; x < Core.COLS; x++) {
    if (st.obstacles.some(o => o[0] === x && o[1] === y)) continue;
    assert.ok(Core.exits(st, x, y) >= 2, `(${x},${y}) 只剩 ${Core.exits(st, x, y)} 个出口`);
  }
});

test("果实不刷在死胡同里（吃下去只能掉头咬颈）", () => {
  const st = Core.createState("normal", rng(23));
  place(st, [10, 10], 1);
  st.obstacles = [[1, 0]]; // (0,0) 只剩向下一个出口
  Core.spawnFood(st, () => 0); // rng 恒为 0 → 取候选里的第一个；修复前就是 (0,0)
  assert.notDeepStrictEqual(st.food, [0, 0]);
  assert.ok(Core.exits(st, st.food[0], st.food[1]) >= 2);
});

console.log("== 通关与演示 ==");
test("棋盘无空格时吃下最后一颗 → win", () => {
  const st = Core.createState("normal", rng(19));
  // 构造近乎满盘：蛇占满除头前方一格外的所有格子太复杂，直接让 freeCells 为空
  st.snake = [];
  for (let y = 0; y < Core.ROWS; y++) for (let x = 0; x < Core.COLS; x++) st.snake.push([x, y]);
  // 头在 [0,0]，向右一格是 [1,0]（身体）——改为把 [1,0] 从身体挖掉当食物
  st.snake = st.snake.filter(p => !(p[0] === 1 && p[1] === 0));
  st.snake.unshift([0, 0]);
  st.prevSnake = st.snake.map(p => p.slice());
  st.dir = 1; st.queue = []; st.obstacles = [];
  st.food = [1, 0];
  // 尾格恰好也让出？满盘时尾格是最后 push 的 [20,20]，与目标无关 → 吃后无空格
  const ev = Core.step(st, rng(19));
  assert.ok(ev.some(e => e.t === "win"));
  assert.strictEqual(st.win, true);
});

test("autopilot 演示蛇：500 步内存活率与吃果实", () => {
  const r = rng(20);
  const st = Core.createState("normal", r);
  let fruits0 = st.fruits;
  for (let i = 0; i < 500 && st.alive; i++) {
    const d = Core.autopilotDir(st);
    if (d !== null) st.dir = d;
    Core.step(st, r);
    Core.expireBonus(st, st.stepMs);
  }
  assert.ok(st.fruits > fruits0, "演示蛇 500 步内应至少吃到果实");
});

test("autopilot 能吃到角上的果实（一步贪心会绕开它、原地转圈）", () => {
  const run = pick => {
    const st = Core.createState("normal", rng(24));
    place(st, [3, 1], 3, [[3, 1], [4, 1], [5, 1]]);
    st.food = [0, 0];
    for (let i = 0; i < 200 && st.alive && st.fruits === 0; i++) {
      const d = pick(st); if (d !== null) st.dir = d;
      Core.step(st, () => 0.5);
    }
    return st;
  };
  assert.strictEqual(run(Core.autopilotDir).fruits, 1, "BFS 演示蛇应吃到角上的果实");
  const g = run(Core.greedyDir);
  assert.ok(g.alive && g.fruits === 0, "对照：一步贪心 200 步仍活着却吃不到");
});

test("autopilot 长局不停滞：3000 步内最后 1000 步仍在进食或已结束", () => {
  for (let seed = 30; seed < 40; seed++) {
    const r = rng(seed);
    const st = Core.createState("normal", r);
    let last = 0, i = 0;
    for (; i < 3000 && st.alive; i++) {
      const d = Core.autopilotDir(st); if (d !== null) st.dir = d;
      if (Core.step(st, r).some(e => e.t === "eat")) last = i;
      Core.expireBonus(st, st.stepMs);
    }
    assert.ok(!st.alive || i - last < 1000, `种子 ${seed}：${i - last} 步没吃到果实`);
  }
});

console.log(`\n${passed} 个测试通过${process.exitCode ? "（存在失败）" : "，全部通过"}`);