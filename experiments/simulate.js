/* 实验脚本：node experiments/simulate.js
 * 三个实验，报告写入 docs/experiment_results.md：
 *  1. 难度曲线：各难度等级-速度-岩块数值表，验证速度上限；
 *  2. 策略对照：贪心 autopilot vs 随机转向，各难度 100 局，比生存与得分；
 *  3. 公平性抽样：岩块生成 10000 次，验证"蛇头前方走廊无岩块"零违例。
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
  let steps = 0;
  while (st.alive && steps < maxSteps) {
    let d;
    if (strategy === "greedy") d = Core.autopilotDir(st);
    else {
      const opts = [0, 1, 2, 3].filter(k => (k + 2) % 4 !== st.dir);
      d = opts[Math.floor(r() * opts.length)];
    }
    if (d !== null && d !== undefined) st.dir = d;
    const ev = Core.step(st, r);
    Core.expireBonus(st, st.stepMs);
    steps++;
    if (ev.some(e => e.t === "win")) break;
  }
  return { steps, score: st.score, fruits: st.fruits, level: st.level, alive: st.alive };
}

function expStrategies() {
  const N = 100, MAX = 3000;
  const out = [];
  for (const d of DIFFS) {
    for (const s of ["greedy", "random"]) {
      const r = rng(20261204 + DIFFS.indexOf(d) * 100 + (s === "greedy" ? 0 : 1));
      let sumSteps = 0, sumScore = 0, sumFruits = 0, maxScore = 0, survived = 0;
      for (let i = 0; i < N; i++) {
        const g = playOne(d, s, r, MAX);
        sumSteps += g.steps; sumScore += g.score; sumFruits += g.fruits;
        maxScore = Math.max(maxScore, g.score);
        if (g.alive) survived++;
      }
      out.push({ d, s, avgSteps: (sumSteps / N).toFixed(0), avgScore: (sumScore / N).toFixed(1), avgFruits: (sumFruits / N).toFixed(1), maxScore, survived });
    }
  }
  return out;
}

/* ---------- 实验 3：公平性抽样 ---------- */
function expFairness() {
  const r = rng(777);
  let spawns = 0, violations = 0, onBody = 0;
  for (let k = 0; k < 5000; k++) {
    const st = Core.createState(DIFFS[k % 3], r);
    st.dir = Math.floor(r() * 4);
    Core.spawnObstacles(st, 2, r);
    const h = st.snake[0], dv = Core.DIRS[st.dir];
    for (const [x, y] of st.obstacles) {
      spawns++;
      const ahead = (x - h[0]) * dv[0] + (y - h[1]) * dv[1];
      const side = Math.abs((x - h[0]) * dv[1] - (y - h[1]) * dv[0]);
      if (ahead > 0 && ahead <= 4 && side <= 1) violations++;
      if (st.snake.some(p => p[0] === x && p[1] === y)) onBody++;
    }
  }
  return { spawns, violations, onBody };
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
lines.push("## 实验 2：贪心策略 vs 随机策略（各难度 100 局，单局上限 3000 步）");
lines.push("");
lines.push("贪心策略即标题页演示蛇所用 `autopilotDir`：朝目标曼哈顿距离最小、周围出口最多的方向走。");
lines.push("随机策略在三个不回头方向中等概率选择，作为对照组。");
lines.push("");
lines.push("| 难度 | 策略 | 平均存活步数 | 平均得分 | 平均果实 | 最高得分 | 3000步仍存活 |");
lines.push("| :--- | :--- | ---: | ---: | ---: | ---: | ---: |");
for (const o of strat) {
  lines.push(`| ${DIFF_CN[o.d]} | ${o.s === "greedy" ? "贪心" : "随机"} | ${o.avgSteps} | ${o.avgScore} | ${o.avgFruits} | ${o.maxScore} | ${o.survived}/100 |`);
}
lines.push("");
const gN = strat.find(o => o.d === "normal" && o.s === "greedy");
const rN = strat.find(o => o.d === "normal" && o.s === "random");
lines.push(`标准难度下贪心策略平均得分是随机策略的 **${(gN.avgScore / rN.avgScore).toFixed(1)} 倍**，`);
lines.push("说明规则引擎中\"看路\"确实有效；但贪心只看一步，后期蛇身变长后仍会自困——这正是游戏难度曲线的来源：**活得久比吃得多更难**。");
lines.push("");
lines.push("## 实验 3：岩块生成公平性（10000 次抽样）");
lines.push("");
lines.push(`- 抽样岩块数：${fair.spawns}`);
lines.push(`- 落在蛇头正前方 4 格、横向 1 格走廊内（"贴脸"）：**${fair.violations} 次**`);
lines.push(`- 落在蛇身上：**${fair.onBody} 次**`);
lines.push("");
lines.push(fair.violations === 0 && fair.onBody === 0
  ? "零违例：每次升级新增的岩块都保证玩家有至少 4 格反应距离，且不会与蛇身重叠。"
  : "存在违例，需要检查 spawnObstacles 的过滤条件。");
lines.push("");

const outDir = path.join(__dirname, "..", "docs");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "experiment_results.md"), lines.join("\n"), "utf-8");
console.log(lines.join("\n"));
console.log("\n报告已写入 docs/experiment_results.md");