# 副本轮盘

## Sub-features

- 积分卡旁的「副本」按钮打开面板：金币余额、6 扇区轮盘、当天结果与摇奖按钮。
- 轮盘注册表固定 6 个等概率扇区，顺序从顶部起顺时针：

  | id | 掉落 |
  | --- | --- |
  | `points-5` | 积分 +5 |
  | `coins-1` | 金币 +1 |
  | `points-10` | 积分 +10 |
  | `coins-2` | 金币 +2 |
  | `points-20` | 积分 +20 |
  | `coins-5` | 金币 +5 |

- 每个本地日期只能摇一次（本地日期口径同 `Core.todayString()`）。不新增存储键，事件追加到 `orcabot.ledger.points.v1`：
  - `{ id: "dungeon:<YYYY-MM-DD>", type: "dungeon", segment: "coins-2", amount: 0, coins: 2, at }`
  - `amount` 恒等于该扇区 `points`，`coins` 恒等于该扇区 `coins`，两者都是整数且始终存在。
- 余额推导：`pointsBalance` 仍是所有事件 `amount` 之和（金币扇区为 0）；`coinBalance(events)` 只累加 `type === "dungeon"` 的整数 `coins`，其它事件类型不参与。
- 清洗：`segment` 必须在注册表，`amount` / `coins` 必须分别精确等于该扇区数值；非法逐条丢弃，同 `id` 只留第一条。
- 随机可注入：`spinDungeonWheel(events, today, at, random)` 用 `floor(random() * 6)` 并夹到 0–5；`random` 非函数回退 `Math.random`，非有限返回值按 0 处理，任何取值都不抛错。
- UI：摇奖后轮盘停在且仅停在中奖扇区，中奖扇区 `data-winning="true"` 高亮；刷新后仍高亮当天结果。已摇时按钮禁用并显示「今天已经摇过了」，结果行显示当天掉落。
- 摇奖成功先写日志、再更新内存（沿用 `persistPoints`）；toast 显示掉落内容，积分中奖即时更新顶部积分，金币中奖即时更新面板金币。
- 关闭路径 × / 遮罩 / Esc；打开聚焦弹窗，关闭焦点回按钮。420px 无横向溢出，`prefers-reduced-motion` 下不播放旋转动画。
- 中英文案齐备（`dungeon.*` / `segment.*`），语言守卫要求键集合与占位符集合对称。

## How to get to it (user POV)

双击打开 `ledger/index.html`，顶部积分卡旁点「副本」。点「摇奖」后轮盘转停在中奖扇区，面板显示金币余额、当天掉落，顶部积分同步变化。刷新后按钮仍显示「今天已经摇过了」，轮盘仍高亮当天结果；同一天再次触发不会重复记账。

## Driving it with verify.mjs

```js
await ctx.eval("(() => { document.getElementById('dungeon-open').click(); return true; })()");
const view = await ctx.snapshot();
// view.dungeonButtonText: 入口文案（'副本' / 'Dungeon'）
// view.dungeonVisible: 面板是否打开
// view.dungeonTitle / view.dungeonHint: 标题与说明
// view.dungeonCoins: 金币余额文本
// view.dungeonSegments: [{ id, points, coins, winning, label }]
// view.dungeonSpin: { disabled, label }
// view.dungeonResult: 结果行文本
// view.pointsBalance / view.storedPoints: 积分卡与 points 存储键原始文本
```

摇奖（强制积分扇区，避免随机结果）：

```js
await ctx.eval(`(() => {
  window.__dungeonOriginalRandom = Math.random;
  Math.random = () => 0.01; // floor(0.01 * 6) = 0 => points-5
  document.getElementById('dungeon-spin').click();
  Math.random = window.__dungeonOriginalRandom;
  return true;
})()`);
```

刷新后重新打开面板读取 `dungeonSpin.disabled`、`dungeonResult` 与 `dungeonSegments[].winning` 验证持久化；`journeys/dungeon.mjs` 就是这么做的。

## Gotchas

- 每日一次由事件 `id` 的日期决定，不按写入时间；跨午夜后 `Core.todayString()` 变化才可再次摇奖。
- `amount` 与 `coins` 双字段都必须存在且精确匹配注册表，否则清洗会整条丢弃；不要用「金额非 0 才算积分」之类的推导代替显式字段。
- `coinBalance` 只看 `type === "dungeon"`；给其它事件加 `coins` 字段不会影响金币余额。
- 摇奖按钮点击后 DOM 状态立即更新；旋转只是 CSS 过渡，`prefers-reduced-motion: reduce` 下全局禁用过渡。
- 轮盘标签由 `buildDungeonWheel` 建一次，语言切换时由 `renderDungeon` 更新文字；E2E 依赖 `.wheel-segment[data-segment][data-points][data-coins][data-winning]`。
