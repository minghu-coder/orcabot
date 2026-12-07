---
name: verify-ledger
description: 用无头 Chrome 驱动本项目真实的「记账本」单页应用（ledger/index.html），像用户一样记账、筛选、改设置、删除撤销并抓取证据。改动 ledger/ 下的 HTML/CSS/JS 后，或需要证明 UI 行为真的生效时使用。
---

# verify-ledger

驱动 `ledger/index.html` 的真实单页应用（file:// + localStorage），证明用户路径上的行为，而不是只跑核心逻辑单测。

**次要界面（本 skill 不覆盖）：** 项目根目录的 `index.html` 是一个单文件「科学计算器」，没有脚本化驱动，也没有测试。需要验证它时先给它补一套驱动，或手工在浏览器里检查。

## Launch

所有命令都从项目根目录（本 worktree 的根）执行：

```sh
node .claude/skills/verify-ledger/verify.mjs --doctor
node .claude/skills/verify-ledger/verify.mjs --journey add-entry
```

- `verify.mjs` 自己启动无头 Chrome（`--headless=new`），用 `mkdtempSync` 创建临时 `--user-data-dir`，因此 localStorage 与用户日常浏览器完全隔离，空数据目录即可用。
- 窗口固定 `--window-size=1280,900`（桌面布局；`styles.css` 在 860px 以下切移动单列，Chrome 默认窗口（约 764×485）只会覆盖移动布局）。journey 与 doctor 都断言窗口为 1280×900 且视口宽度大于 860（Windows 上视口实测 1264×805，差值是窗口边框尺寸），实际数值写进 `result.json` 的 `viewport` 字段。
- 页面以 `file://` 打开，和用户双击 `ledger/index.html` 的路径一致。
- “就绪”的判据是：`Page.loadEventFired` 之后，页面里同时存在 `window.LedgerCore`、`#entry-form`、`#total-amount`。
- 没有常驻服务需要保活；脚本跑完会自己关闭它启动的那个 Chrome 进程并删除临时 profile。

## Doctor

先跑只读体检：

```sh
node .claude/skills/verify-ledger/verify.mjs --doctor
```

它检查 Node ≥ 18、`ledger/{index.html,core.js,app.js,styles.css}` 存在、找得到 Chrome/Edge（找不到时设置 `CHROME_PATH`）、页面可加载、`LedgerCore.parseAmountToCents` 可用、localStorage 可写、窗口 1280×900 且视口宽度 > 860（桌面布局）、控制台无错误。输出 `DOCTOR OK` 才值得继续驱动。任何异常先修环境，不要绕过。

## Drive

journey 是普通 ES module，导出 `async function run(ctx)`。内置的 `add-entry` 是自证样例；写新 journey 时照抄它的结构，放在任意 `.mjs` 里并用 `--journey <path>` 运行。

`ctx` API（全部直接操作真实 DOM 事件，不走内部 setter）：

| 方法 | 作用 |
| --- | --- |
| `ctx.eval(expression)` | 在页面里求值，`awaitPromise` + `returnByValue` |
| `ctx.snapshot()` | 一次取回合计、笔数、明细行（dataset 原值 + 文案）、分类统计、筛选值/选项、设置行、错误与 toast |
| `ctx.addEntry({amount, category, bookkeeper, mood, weather, place, note, date})` | 填表单并 `requestSubmit()`，未传的字段保持默认 |
| `ctx.submitAmount(value)` | 只填金额并提交，用来测校验 |
| `ctx.selectFilter(dim, value)` | `dim` 为 `category` / `bookkeeper` / `mood` / `weather` / `place`，会派发 `change` |
| `ctx.openSettings()` / `ctx.closeSettings()` / `ctx.tab('categories'\|'bookkeepers'\|'skins'\|'lang')` | 设置弹窗与四个页签（分类/记账人/皮肤/语言） |
| `ctx.selectSkin(value)` / `ctx.selectLang(value)` | 点击设置里的皮肤卡片（`ink`/`paper`/`matcha`/`sakura`）或语言卡片（`zh`/`en`） |
| `ctx.addCategory(name)` / `ctx.addBookkeeper(name)` | 通过设置表单提交；新名称会把焦点留在输入框，错误显示在 `#category-error` / `#bookkeeper-error` |
| `ctx.rowAction(list, name, action)` | 点击设置行内 `button[data-action]`，`list` 为 `categories` 或 `bookkeepers` |
| `ctx.renameRow(list, from, to)` | 点改名 → 填 `.rename-input` → 点保存 |
| `ctx.removeCategory(name)` / `ctx.removeBookkeeper(name)` | 点删除；被使用或只剩一个时行内出现错误 |
| `ctx.deleteEntry(id)` / `ctx.undoDelete()` | 明细行的删除按钮 / toast 的撤销按钮 |
| `ctx.reload()` | 重新加载页面并等应用就绪，用来验证 localStorage 持久化 |
| `ctx.waitFor(expression, timeoutMs)` | 轮询页面条件 |
| `ctx.expect(name, condition, detail)` | 记录一条检查；失败不中断，最后汇总 |
| `ctx.screenshot(name)` | 把 PNG 写进本次证据目录 |
| `ctx.frame()` | 抓一帧写进 `<证据目录>/frames/frame-NNN.png`，同时缓存给 GIF |
| `ctx.gif(name, options)` | 把已采的帧编码成 `<证据目录>/<name>.gif`；`options.delay` 单位 0.01 秒，默认 80 |
| `ctx.sleep(ms)` | 等待动画/异步渲染 |

稳定句柄优先用页面已有的 id 与 `data-*`：`#entry-list .entry[data-id]`、`.entry[data-mood]`、`.entry[data-weather]`、`.entry[data-place]`、`#stats .stat[data-category]`、`.category-row[data-category]`、`.bookkeeper-row[data-bookkeeper]`、`#skin-list .skin-option[data-skin-choice]`、`#lang-list .lang-option[data-lang-choice]`、`[data-action="delete|rename|save"]`。

## Evidence

每次运行生成 `.verify/ledger/<ISO 时间戳>/`（项目根下）：

- `result.json`：journey 名、状态、每条 `expect` 的 PASS/FAIL 与 detail、`screenshots` 与 `gifs` 列表、控制台错误。
- `<name>.png`：`ctx.screenshot()` 抓的页面截图。
- `frames/frame-NNN.png`：`ctx.frame()` 采的原始帧，按采集顺序编号。
- `<name>.gif`：`ctx.gif()` 生成的动图（GIF89a、无限循环），用来展示一段操作过程。
- `final.png`：运行结束时自动抓的最后一帧，journey 失败或抛错时也会留下，用来证明当时页面停在哪。

证明标准：

- **必须有一份功能操作 GIF。** 在关键步骤后 `ctx.frame()` 采帧，结尾 `ctx.gif('<journey 名>')` 出图；`verify.mjs` 会检查本次 `gifs` 非空，没有 GIF 直接判失败，不看 journey 自己的断言有多绿。
- 走真实用户路径（填表单、点按钮、换筛选），不要调 `LedgerCore` 内部函数或测试专用接口。
- 同时抓“动作”和“结果状态”：例如新增后 `total`、`count`、`entries`、`stats`、`storedEntries` 一起看。
- 校验类断言必须确认“没写进去”：错误提示可见 + 记录数/合计未变。
- 持久化必须 `ctx.reload()` 后重新取 `snapshot()`，不能只看提交后的内存状态。
- `.verify/` 是临时证据目录，不要提交；清理只删实例和临时 profile，不删证据。

## Cleanup

`verify.mjs` 在 `finally` 里做清理：Windows 上 `taskkill /pid <child.pid> /T /F` 只杀自己启动的那个 Chrome 进程树（绝不按进程名杀），然后删除本次的临时 `--user-data-dir`。证据目录保留。journey 抛错时同样会清理并写出 `result.json`（`status: "error"`）。这套清理由 `ledger/tests/browser-driver.mjs` 的 `stopBrowser` 统一实现，`browser-e2e.mjs` 也复用它，避免两套清理逻辑漂移。

两个实例可以并行：每次运行独立临时 profile、`--remote-debugging-port=0`，互不共享 localStorage。

## Helpers

- `.claude/skills/verify-ledger/verify.mjs` — 启动、体检、CDP 驱动、证据、清理；`--doctor` / `--journey <name|path>` / `--help`。
- `ledger/tests/browser-driver.mjs` — 浏览器查找/启动/CDP/进程清理的唯一实现，`verify.mjs` 与 `ledger/tests/browser-e2e.mjs` 共用；不要在 skill 或测试里再复制一份。
- `.claude/skills/verify-ledger/gif.mjs` — 零依赖 PNG → GIF 编码器（纯 Node 同步实现），供 `ctx.gif()` 使用。
- `.claude/skills/verify-ledger/journeys/add-entry.mjs` — 自证 journey（0.1 + 0.2 = 0.30、校验、可选字段、分类统计、刷新持久化）。
- `.claude/skills/verify-ledger/features/` — 功能地图，见 `features/README.md`。

动图证据：journey 里先 `await ctx.frame()` 采若干帧，末尾 `await ctx.gif('名字', { delay: 80 })` 把它们编码成 GIF。至少两帧，`delay` 单位 0.01 秒。

## Feature map

`features/README.md` 列出用户可触达的功能。覆盖一个功能前先读对应文件；地图里的每条用户路径都是验证来源，只驱动一个方便的入口不算完成。

维护地图用 `/pstack:maintain-verification-skill`。
