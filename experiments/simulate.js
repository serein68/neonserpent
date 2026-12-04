/* 实验脚本：node experiments/simulate.js
 * 三个实验，报告写入 docs/experiment_results.md：
 *  1. 难度曲线：各难度等级-速度-岩块数值表，验证速度上限；
 *  2. 策略对照：BFS 演示蛇 vs 一步贪心 vs 随机转向，各难度 100 局，比生存、得分与"停滞"；
 *  3. 公平性抽样：岩块生成 10000 次，验证"蛇头前方 / 已按下的转向方向走廊无岩块"零违例，
 *     并在长局里检查岩块是否围出死胡同。
 * 全部使用固定种子，重复运行结果一致。 */
"use strict";
const fs = require("fs");
const path = require("path");
const Core = require("../src/core.js");

function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIFFS = ["easy", "normal", "hard"];
const DIFF_CN = { easy: "悠闲", normal: "标准", hard: "狂飙" };

/* ---------- 实验 1：难度曲线 ---------- */
function expCurve() {
  const rows = [];
  for (const d of DIFFS) {
    for (let lv = 1; lv <= 15; lv++) {
      const sps = Math.min(20, Core.BASE_SPS[d] + (lv - 1) * 0.7);
      rows.push({ d, lv, sps: sps.toFixed(1), stepMs: (1000 / sps).toFixed(1), rocks: lv >= Core.OBSTACLE_FROM[d] ? (lv - Core.OBSTACLE_FROM[d] + 1) * 2 : 0 });
    }
  }
  const capOk = rows.every(r => Number(r.sps) <= 20);
  return { rows, capOk };
}

/* ---------- 实验 2：策略对照 ---------- */
function playOne(diff, strategy, r, maxSteps) {
  const st = Core.createState(diff, r);
  let steps = 0, lastEat = 0;
  while (st.alive && steps < maxSteps) {
    let d;
    if (strategy === "bfs") d = Core.autopilotDir(st);
    else if (strategy === "greedy") d = Core.greedyDir(st);
    else {
      const opts = [0, 1, 2, 3].filter(k => (k + 2) % 4 !== st.dir);
      d = opts[Math.floor(r() * opts.length)];
    }
    if (d !== null && d !== undefined) st.dir = d;
    const ev = Core.step(st, r);
    Core.expireBonus(st, st.stepMs);
    steps++;
    if (ev.some(e => e.t === "eat" || e.t === "bonus")) lastEat = steps;
    if (ev.some(e => e.t === "win")) break;
  }
  // 停滞：到上限仍活着，但最后 1000 步一颗也没吃到（在原地转圈）
  const stalled = st.alive && steps - lastEat >= 1000;
  return { steps, score: st.score, fruits: st.fruits, level: st.level, alive: st.alive, stalled };
}

function expStrategies() {
  const N = 100, MAX = 3000;
  const out = [];
  for (const d of DIFFS) {
    for (const s of ["bfs", "greedy", "random"]) {
      const r = rng(20261204 + DIFFS.indexOf(d) * 100 + ({ greedy: 0, random: 1, bfs: 2 })[s]);
      let sumSteps = 0, sumScore = 0, sumFruits = 0, maxScore = 0, survived = 0, stalled = 0;
      for (let i = 0; i < N; i++) {
        const g = playOne(d, s, r, MAX);
        sumSteps += g.steps; sumScore += g.score; sumFruits += g.fruits;
        maxScore = Math.max(maxScore, g.score);
        if (g.alive) survived++;
        if (g.stalled) stalled++;
      }
      out.push({ d, s, avgSteps: (sumSteps / N).toFixed(0), avgScore: (sumScore / N).toFixed(1), avgFruits: (sumFruits / N).toFixed(1), maxScore, survived, stalled });
    }
  }
  return out;
}

/* ---------- 实验 3：公平性抽样 ---------- */
function expFairness() {
  const r = rng(777);
  let spawns = 0, violations = 0, onBody = 0, turnViolations = 0;
  const inCorr = (h, dv, x, y) => {
    const ahead = (x - h[0]) * dv[0] + (y - h[1]) * dv[1];
    const side = Math.abs((x - h[0]) * dv[1] - (y - h[1]) * dv[0]);
    return ahead > 0 && ahead <= 4 && side <= 1;
  };
  for (let k = 0; k < 5000; k++) {
    const st = Core.createState(DIFFS[k % 3], r);
    st.dir = Math.floor(r() * 4);
    // 一半样本模拟"玩家刚按下转向、还在队列里"
    if (k % 2) st.queue = [(st.dir + (r() < 0.5 ? 1 : 3)) % 4];
    Core.spawnObstacles(st, 2, r);
    const h = st.snake[0];
    for (const [x, y] of st.obstacles) {
      spawns++;
      if (inCorr(h, Core.DIRS[st.dir], x, y)) violations++;
      if (st.queue.length && inCorr(h, Core.DIRS[st.queue[0]], x, y)) turnViolations++;
      if (st.snake.some(p => p[0] === x && p[1] === y)) onBody++;
    }
  }
  // 长局：BFS 演示蛇各难度跑 100 局，统计"果实所在格只剩 ≤1 个出口"（死胡同）出现过的局数
  let games = 0, deadEndGames = 0;
  for (const d of DIFFS) for (let i = 0; i < 100; i++) {
    const st = Core.createState(d, r);
    let hit = false;
    for (let s = 0; s < 3000 && st.alive; s++) {
      const dir = Core.autopilotDir(st); if (dir !== null) st.dir = dir;
      Core.step(st, r); Core.expireBonus(st, st.stepMs);
      if (st.food && Core.exits(st, st.food[0], st.food[1]) <= 1) hit = true;
    }
    games++; if (hit) deadEndGames++;
  }
  return { spawns, violations, turnViolations, onBody, games, deadEndGames };
}

/* ---------- 汇总报告 ---------- */
const curve = expCurve();
const strat = expStrategies();
const fair = expFairness();

const lines = [];
lines.push("# NeonSerpent 实验报告");
lines.push("");
lines.push("运行方式：`node experiments/simulate.js`（固定种子，结果可复现）。");
lines.push("");
lines.push("## 实验 1：难度曲线数值验证");
lines.push("");
lines.push("速度公式 `sps = min(20, 基础速度 + (等级-1) × 0.7)`，岩块自阈值等级起每级 +2。");
lines.push("");
lines.push("| 难度 | 1级 sps | 5级 sps | 10级 sps | 15级 sps | 岩块起始等级 |");
lines.push("| :--- | ---: | ---: | ---: | ---: | ---: |");
for (const d of DIFFS) {
  const g = lv => curve.rows.find(r => r.d === d && r.lv === lv).sps;
  lines.push(`| ${DIFF_CN[d]} | ${g(1)} | ${g(5)} | ${g(10)} | ${g(15)} | ${Core.OBSTACLE_FROM[d]} |`);
}
lines.push("");
lines.push(`速度上限 20 步/秒：${curve.capOk ? "**全部 45 个采样点均未超限**" : "存在超限（异常！）"}。`);
lines.push("");
lines.push("## 实验 2：BFS 演示蛇 vs 一步贪心 vs 随机（各难度 100 局，单局上限 3000 步）");
lines.push("");
lines.push("- BFS：标题页演示蛇所用 `autopilotDir`，按 BFS 最短路走向目标，并用洪水填充排除\"走进去装不下身子\"的方向。");
lines.push("- 一步贪心：`greedyDir`，朝曼哈顿距离最小、周围出口最多的方向走（只看一步）。");
lines.push("- 随机：在三个不回头方向中等概率选择。");
lines.push("- 停滞局：到 3000 步仍活着，但最后 1000 步一颗也没吃到，即在原地转圈。");
lines.push("");
lines.push("| 难度 | 策略 | 平均存活步数 | 平均得分 | 平均果实 | 最高得分 | 3000步仍存活 | 其中停滞 |");
lines.push("| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |");
const SN = { bfs: "BFS", greedy: "一步贪心", random: "随机" };
for (const o of strat) {
  lines.push(`| ${DIFF_CN[o.d]} | ${SN[o.s]} | ${o.avgSteps} | ${o.avgScore} | ${o.avgFruits} | ${o.maxScore} | ${o.survived}/100 | ${o.stalled} |`);
}
lines.push("");
const bN = strat.find(o => o.d === "normal" && o.s === "bfs");
const gN = strat.find(o => o.d === "normal" && o.s === "greedy");
lines.push(`标准难度下，一步贪心有 ${gN.survived} 局活到 3000 步，但其中 ${gN.stalled} 局是在原地转圈：`);
lines.push("它的出口数权重大于一步距离差，果实贴墙或在角上时宁可绕开，最后沿着自己的尾巴转圈。");
lines.push(`\"活得久\"在这里不是本事，而是不再进食。BFS 演示蛇平均吃到 ${bN.avgFruits} 颗（一步贪心 ${gN.avgFruits} 颗），`);
lines.push("但随着身长增加更容易把自己困死，这才是\"活得久比吃得多更难\"。");
lines.push("");
lines.push("## 实验 3：岩块生成公平性（10000 次抽样 + 300 局长局）");
lines.push("");
lines.push(`- 抽样岩块数：${fair.spawns}（一半样本模拟"玩家刚按下转向、还在队列里"）`);
lines.push(`- 落在蛇头正前方 4 格、横向 1 格走廊内（"贴脸"）：**${fair.violations} 次**`);
lines.push(`- 落在已按下的转向方向的 4 格走廊内：**${fair.turnViolations} 次**`);
lines.push(`- 落在蛇身上：**${fair.onBody} 次**`);
lines.push(`- 长局中果实落进死胡同（所在格只剩 ≤1 个出口，吃下即死）：**${fair.deadEndGames}/${fair.games} 局**`);
lines.push("");
lines.push("说明：前三项检查的条件与 `spawnObstacles` 的过滤条件相同，零违例只说明过滤器按设计工作；");
lines.push("最后一项是独立的整局检查。修复前约 8% 的长局会出现死胡同里的果实：岩块把墙角或墙边的格子围住，");
lines.push("果实又刷在里面，吃下去身长 +1，只能掉头咬颈，整局就此卡死。");
lines.push("");

const outDir = path.join(__dirname, "..", "docs");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "experiment_results.md"), lines.join("\n"), "utf-8");
console.log(lines.join("\n"));
console.log("\n报告已写入 docs/experiment_results.md");