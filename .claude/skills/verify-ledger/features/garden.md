# 家园

## Sub-features

- 积分卡旁的「家园」按钮打开面板：上方种子商店（6 种），下方 6 块地（0–5）。
- 种子注册表（价格 > 收获积分，长期消耗积分；生长按真实时间）：

  | id | 名称 | 价格 | 生长时长 | 收获 |
  | --- | --- | --- | --- | --- |
  | `grass` | 小草 | 20 | 1 分钟 | 15 |
  | `wildflower` | 野花 | 40 | 5 分钟 | 30 |
  | `sunflower` | 向日葵 | 80 | 10 分钟 | 60 |
  | `tree` | 小树 | 150 | 20 分钟 | 110 |
  | `cactus` | 仙人掌 | 240 | 35 分钟 | 180 |
  | `clover` | 四叶草 | 400 | 60 分钟 | 320 |

- 不新增存储键：种下/收获都追加到 `orcabot.ledger.points.v1`。
  - `plant`：`{ id: "plant:<序号>", type: "plant", seed, plot: 0–5, amount: -价格, at }`；序号 = 已有 plant 事件数 + 1。
  - `harvest`：`{ id: "harvest:<序号>", type: "harvest", seed, plot, amount: +收获, at }`；序号 = 已有 harvest 事件数 + 1。
- 地块三态由日志顺序推导：空地 / 生长中（剩余时间 + 进度）/ 可收获。同一地块未收获前不能再种；未成熟不能收获；收获后地块清空。
- 余额语义不变（所有事件 amount 之和）。由于种子价格 > 收获积分，每个种/收循环净消耗积分。
- 积分不足、地块占用、未成熟、空地都有提示且不写事件、不扣分。
- 清洗：plant/harvest 要求 `id` 非空、`seed` 在注册表、`plot` 为 0–5 整数、金额分别等于 `-价格` / `+收获`；同 id 去重，非法逐条丢弃，不改写原始数据。
- 中英文案齐备（`garden.*` / `seed.<id>.name`），语言守卫要求键集合与占位符集合对称。

## How to get to it (user POV)

双击打开 `ledger/index.html`，顶部积分卡旁点「家园」。在种子商店点「种下」，种子会种进第一块空地并立即扣积分；等待生长时长后该地块显示「可收获」，点「收获」返还收获积分并清空地块。刷新后花园与积分保留。

## Driving it with verify.mjs

```js
await ctx.eval("(() => { document.getElementById('garden-open').click(); return true; })()");
const view = await ctx.snapshot();
// view.gardenButtonText: 入口文案（'家园' / 'Garden'）
// view.gardenVisible: 面板是否打开
// view.gardenTitle / view.gardenHint: 标题与说明
// view.gardenSeeds: [{ id, name, price, meta, reward, plantable }]
// view.gardenPlots: [{ index, seed, empty, ready, status, harvestable }]
// view.pointsBalance / view.storedPoints: 积分卡与 points 存储键原始文本
```

种下 / 收获：

```js
await ctx.eval(
  "(() => { document.querySelector('#garden-seeds .seed-card[data-seed=\"grass\"] button[data-action=\"plant\"]').click(); return true; })()"
);
await ctx.eval(
  "(() => { document.querySelector('#garden-plots .garden-plot[data-plot=\"0\"] button[data-action=\"harvest\"]').click(); return true; })()"
);
```

要快速进入可收获状态：种下后读取 `Core.POINTS_STORAGE_KEY`，把该 `plant` 事件的 `at` 改到过去（超过种子生长时长），写回后 `ctx.reload()`；`journeys/garden.mjs` 就是这么做的。

## Gotchas

- 成熟判定用注入的 `now` 参数：`plantSeed` / `harvestSeed` / `gardenState` 都显式接收 `now`（Date 或 ISO 字符串），测试才可控；UI 传 `new Date()`。
- 生长边界是毫秒级：`growMs - 1ms` 仍未熟，恰好 `growMs` 才成熟。
- 收获事件按顺序与地块上最后一株同 `seed` 的植物配对；重复收获在派生状态里会落到「空地」，核心函数返回 `empty`。
- 种下总是进入第一块空地；6 块都占用时提示「没有空地块了」，不会覆盖已有植物。
- 种子价格都高于收获积分（净消耗），这是有意的积分闭环；不要为了“更好玩”改成收获 ≥ 价格。
- 花园面板打开时每秒刷新剩余时间；关闭（×/遮罩/Esc）会清理计时器。
