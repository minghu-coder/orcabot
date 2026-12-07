# 语言设置

## Sub-features

- 设置弹窗「语言」页签：两张固定语言卡片（中文 / English），点击立即生效。
- 切换语言把 `<html lang>` 换成对应 BCP 47（`zh-CN` / `en`），并通过 `data-i18n` 重渲染全部界面文案；分类名、备注、地点等用户数据不翻译。
- 偏好单独存 `orcabot.ledger.lang.v1`（`{ version: 1, lang }`）；坏 JSON、缺字段、版本不符与未知值都回退默认中文（`zh`）并显示横幅提示，读取时不改写原始数据。
- 首屏无闪烁：`<head>` 内联脚本在解析阶段按已存语言声明 `<html lang>`，早于 `core.js` / `app.js` 执行。
- 语言与皮肤互不覆盖：各自只写自己的存储键。

## How to get to it (user POV)

右上角「设置」→「语言」页签 → 点「English」或「中文」，整页界面文案立即切换；当前语言卡片带「使用中 / In use」标记。

## Driving it with verify.mjs

```js
await ctx.openSettings();
await ctx.tab('lang');
await ctx.selectLang('en'); // zh / en
const view = await ctx.snapshot();
// view.lang: documentElement.lang（zh-CN / en）
// view.langCards: [{value, code, label, active}]（初始化即渲染，与设置是否打开无关）
// view.storedLang: 语言存储键原始文本
// 页面文案读具体节点：ctx.eval("document.querySelector('h1').textContent")
```

## Gotchas

- 语言卡片在页面初始化时就渲染（`renderAll()` → `renderLangList()`），设置关闭时 `snapshot().langCards` 依然能读到两张卡片，不是空数组。
- 未知语言值不会写回修复：坏配置加载后存储里仍是原文本，只是页面按中文渲染并提示。
- 用户数据（分类名、记账人、备注、地点）不翻译；「未记录」「未指定」等界面文案会跟着语言变化。
- 语言页与皮肤页共用 `.skin-grid` / `.skin-option` 布局类，语言卡片额外带 `.lang-code`（`ZH` / `EN`）。
- 首屏内联脚本只做宽松校验（版本 1 + `zh`/`en`），真正把未知值归一回中文的是 `app.js` 启动时的 `Core.loadLang`。
