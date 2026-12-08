# 皮肤与商店

## Sub-features

- 设置弹窗「皮肤」页签：四张固定皮肤卡片（墨夜 / 纸白 / 抹茶 / 樱花）。墨夜免费且默认；纸白 100、抹茶 200、樱花 400 积分。
- 卡片状态由用户可见的三态组成：使用中（`is-active`）、已拥有但未使用（「已拥有」）、未拥有（虚线边框 + 「需要 N 积分兑换」价签）。
- 点击已拥有或免费卡片立即切换配色；点击未拥有卡片尝试兑换：余额足够则扣分、追加 spend 事件、切换皮肤并提示「已解锁皮肤「X」」；余额不足只提示「积分不足，需要 N 积分」，不切换也不扣分。
- 皮肤只决定配色与浏览器配色方案：根节点 `data-skin`、CSS 变量（`--bg` 等）与 `meta[name="color-scheme"]` / `meta[name="theme-color"]`，不改动任何账本数据。
- 偏好单独存 `orcabot.ledger.skin.v1`（`{ version: 1, skin }`）；积分事件存 `orcabot.ledger.points.v1`（见 [points-checkin.md](points-checkin.md)）。坏皮肤配置回退默认「墨夜」（`ink`）并显示横幅提示，读取时不改写原始数据。
- 首屏无闪烁：`<head>` 内联脚本在解析阶段按已存皮肤设置 `data-skin`，早于 `core.js` / `app.js` 执行。

## How to get to it (user POV)

记账主页顶部积分卡显示当前余额；右上角「设置」→「皮肤」页签 → 点皮肤卡片。已拥有的立即切换；未拥有的先兑换，兑换成功即切换。

## Driving it with verify.mjs

```js
await ctx.openSettings();
await ctx.tab('skins');
await ctx.selectSkin('paper'); // 点卡片；值来自 Core.SKIN_VALUES：ink / paper / matcha / sakura
const view = await ctx.snapshot();
// view.skin: documentElement.dataset.skin（内部值）
// view.skinScheme: getComputedStyle(documentElement).colorScheme（dark / light）
// view.skinBg: 计算后的 --bg（ink=#0a0d12 / paper=#f6f3ed / matcha=#eef3ea / sakura=#fbf0f2）
// view.skinCards: [{value, label, active, locked, state, price}]（对话框打开时才渲染）
// view.storedSkin / view.storedPoints: 两个存储键的原始文本
// view.pointsBalance: 积分卡上的余额文本
```

先签到攒分再兑换。真实签到一次后，可把过去 9 天的 checkin 事件补进 `POINTS_STORAGE_KEY` 再 `ctx.reload()`（journey 的做法），得到余额 100 来兑换纸白。

## Gotchas

- 余额不等于拥有：卡片是否锁定只看该皮肤有没有 spend 事件。余额够但未兑换时卡片仍显示锁定与价签，点击才扣分。
- 墨夜免费且恒视为已拥有，所以未使用时卡片显示「已拥有」。这是真实行为，断言时应接受。
- 兑换先持久化 spend 事件再切换皮肤；`persistPoints` 失败时余额与皮肤都不变。
- 皮肤卡片只在设置对话框打开、且切到「皮肤」页签后渲染，`skinCards` 平时为空数组。
- 未知皮肤值不会写回修复：坏配置加载后存储里仍是原文本，只是页面按墨夜渲染并提示。
- 深色只有墨夜一套；另外三套都是 `color-scheme: light`。断言配色时用 `--bg` 的计算值，不要读卡片上的预览色（预览只是色板示意）。
- 首屏内联脚本只做宽松校验（版本 1 + 合法字符串格式），真正把未知值归一回墨夜的是 `app.js` 启动时的 `Core.loadSkin`。
