# NeonSerpent 设计说明

## 1. 模块划分与依赖方向

```text
index.html ──加载──> src/core.js   (规则，纯逻辑，Node 可测)
                    src/audio.js  (WebAudio 合成音效)
                    src/render.js (Canvas 画面与特效，只读规则状态)
                    src/main.js   (状态机 / 输入 / HUD / 主循环)
```

依赖单向：`main → core/render/audio`，`render → core`（只读常量与状态）。
`core.js` 末尾 `if (typeof module !== "undefined") module.exports = Core;`
使同一份文件既能在浏览器当经典脚本、又能在 Node 被 `require` 测试——没有第二份"测试专用逻辑"。

## 2. 状态表示

- 网格 21×21；方向编号 0上 1右 2下 3左，`DIRS` 给出位移向量，反向即 `(d+2)%4`。
- 蛇：`snake` 坐标数组，头在 `[0]`；`prevSnake` 保存上一步位置供渲染插值。
- 局面 `st`：`food / bonus / bonusLeft / obstacles / score / fruits / level / stepMs / alive / win / queue`。
- 难度参数表：`BASE_SPS = {easy:6, normal:8.5, hard:11.5}`（步/秒），
  `OBSTACLE_FROM = {easy:5, normal:3, hard:2}`（岩块起始等级）。

## 3. 主循环：固定步长 + 插值

```js
acc += dt;                      // dt 截断到 100ms，防切后台回来爆步
while (acc >= st.stepMs && guard++ < 4) {
  acc -= st.stepMs;
  consume(Core.step(st));       // 规则推进一步，返回事件
  syncHud();
}
renderer.frame(st, now, acc / st.stepMs);   // 在 prevSnake→snake 间插值
```

逻辑步速（6–20 步/秒）与渲染帧率（60fps）解耦：慢速档画面不卡顿，快速档不丢步；
单帧补步上限 4 防止极端掉帧时"死亡螺旋"。

## 4. 关键规则与边界

- **转向队列**（`pushDir`）：缓冲上限 2；与队列末方向（无队列时与当前方向）相同或相反则拒绝。
  保证"右→上→左"这类连按分两步执行，不会一帧掉头咬颈。
- **追尾判定**：`occupied(st, x, y, ignoreTail = !eatFood)`。
  不吃时尾巴本步让出 → 头可进入尾格；吃时尾巴保留 → 进入尾格即死。
  金星不保留尾巴（只加分不增长），故追尾判定只看是否吃果实。
- **死亡优先级**：墙 > 岩 > 自身，事件带 `cause` 便于测试与结算文案。
- **升级**：`level = 1 + floor(fruits/5)`；`sps = min(20, base + (level-1)*0.7)`；
  达到 `OBSTACLE_FROM[diff]` 后每级 `spawnObstacles(st, 2)`。
- **公平走廊**：岩块候选格过滤 `ahead∈(0,4] 且 side≤1`（相对蛇头当前方向的投影），
  转向队列里已按下的方向也做同样过滤，玩家至少有 4 格反应距离；候选为空时放弃本次生成而不是硬塞。
- **不围死胡同**：出口（四邻中不出界、非岩块的格子）≤ 1 的格子是死胡同，果实刷在里面吃下即死。
  岩块不放在会让某个邻格只剩 ≤ 1 个出口的位置；果实与金星优先刷在出口 ≥ 2 的空格。
- **金星**：第 4、8、12… 颗果实且场上无金星时生成，`bonusLeft = 6000ms` 由主循环按真实 dt 递减，
  暂停时不递减（暂停冻结整个逻辑与计时）。
- **通关**：吃果实后若无空格可刷食物（`food === null`）判 win。

## 5. 事件驱动的反馈

`step()` 返回事件数组，`main.js consume()` 逐条映射：

| 事件 | 画面 | 声音 | HUD |
| :--- | :--- | :--- | :--- |
| eat | 粉色粒子 + 漂浮 `+gain` | 吃果音 | 得分闪 |
| bonus | 金色粒子 + 震屏 | 金星音 | 得分闪 |
| level | 升级横幅 + 震屏 | 升级音 | 等级闪 |
| die | 大粒子 + 红闪 + 震屏 | 终局音 | 结算面板 |
| win | 绿闪 + 粒子 | 终局音 | 通关面板 |

菜单演示蛇死亡不弹结算，600ms 后自动重开一局继续演示。

## 6. 健壮性细节

- **过期结算守卫**：`overToken` 在开局/回标题/死亡时自增；650ms 延迟弹结算前核对 token 与状态，
  快速重开不会把上一局的结算盖在新局上（回归用例验证）。
- **切后台自动暂停**：`visibilitychange` 隐藏且对局中 → 暂停，回来不会"瞬间撞墙"。
- **音频降级**：WebAudio 构造失败时静默降级，游戏不受影响；静音开关顶栏可见。
- **减少动效**：`prefers-reduced-motion` 下粒子数量封顶、震屏关闭。
- **高分屏**：`devicePixelRatio` 封顶 2，`ResizeObserver` 随容器重算格宽。

## 7. 复杂度

- 单步：碰撞扫描 O(L + R)（身长 L、岩块数 R），移动 O(L)。
- 刷食物/金星/岩块：空格扫描 O(441)，岩块另加走廊过滤 O(441)。
- 渲染：每帧 O(441) 网格点 + O(L) 蛇身 + 粒子数；粒子有寿命上限自然回收。
- 21×21 规模下全部远小于 16ms 帧预算，故不做空间哈希/脏矩形等优化（取舍：可读性优先）。