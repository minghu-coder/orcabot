# 皮肤设置

## Sub-features

- 设置弹窗「皮肤」页签：四张固定皮肤卡片（墨夜 / 纸白 / 抹茶 / 樱花），点击立即生效。
- 皮肤只决定配色与浏览器配色方案：根节点 `data-skin`、CSS 变量（`--bg` 等）与 `meta[name="color-scheme"]` / `meta[name="theme-color"]`，不改动任何账本数据。
- 偏好单独存 `orcabot.ledger.skin.v1`（`{ version: 1, skin }`）；坏 JSON、缺字段、版本不符与未知值都回退默认「墨夜」（`ink`）并显示横幅提示，读取时不改写原始数据。
- 首屏无闪烁：`<head>` 内联脚本在解析阶段按已存皮肤设置 `data-skin`，早于 `core.js` / `app.js` 执行。

## How to get to it (user POV)

右上角「设置」→「皮肤」页签 → 点任意皮肤卡片，整页配色立即切换；选中的卡片有「使用中」标记。

## Driving it with verify.mjs

```js
await ctx.openSettings();
await ctx.tab('skins');
await ctx.selectSkin('paper'); // 点卡片；值来自 Core.SKIN_VALUES：ink / paper / matcha / sakura
const view = await ctx.snapshot();
// view.skin: documentElement.dataset.skin（内部值）
// view.skinScheme: getComputedStyle(documentElement).colorScheme（dark / light）
// view.skinBg: 计算后的 --bg（ink=#0a0d12 / paper=#f6f3ed / matcha=#eef3ea / sakura=#fbf0f2）
// view.skinCards: [{value, label, active}]（对话框打开时才渲染）
// view.storedSkin: 皮肤存储键原始文本
```

## Gotchas

- 皮肤卡片只在设置对话框打开、且切到「皮肤」页签后渲染，`skinCards` 平时为空数组。
- 未知皮肤值不会写回修复：坏配置加载后存储里仍是原文本，只是页面按墨夜渲染并提示。
- 深色只有墨夜一套；另外三套都是 `color-scheme: light`。断言配色时用 `--bg` 的计算值，不要读卡片上的预览色（预览只是色板示意）。
- 首屏内联脚本只做宽松校验（版本 1 + 合法字符串格式），真正把未知值归一回墨夜的是 `app.js` 启动时的 `Core.loadSkin`。
