# 记账本

一个单页记账应用：原生 HTML/CSS/JavaScript，无外部依赖、无构建步骤，双击 `index.html` 即可使用。

## 功能

- **精确金额**：金额以整数「分」存储与累加，界面统一显示两位小数（`0.1 + 0.2` 显示为 `0.30`，不会出现浮点长串）。
- **输入校验**：金额必填且必须大于 0；空值、负数、非数字、零都会被拦下并给出中文提示。
- **本地持久化**：记录写入 `localStorage`，刷新或重新打开后仍在；损坏的 JSON、缺字段的旧数据会被安全处理，不会白屏。
- **分类统计**：按 餐饮 / 交通 / 购物 / 住房 / 娱乐 / 其他 汇总支出，展示金额、笔数、占比与条形图。
- **逐笔删除**：每条记录可单独删除，删除后 8 秒内可撤销；合计与分类统计即时同步。

## 使用

直接双击打开 `ledger/index.html`（也可放到任意静态服务器上）。数据只保存在当前浏览器的 `localStorage` 中，不会上传。

## 数据格式

存储键：`orcabot.ledger.entries.v1`

```json
{
  "version": 1,
  "entries": [
    {
      "id": "c8f2c1b4-...",
      "amount": 1250,
      "category": "交通",
      "date": "2026-12-01",
      "note": "地铁"
    }
  ]
}
```

`amount` 的单位是**分**（`1250` 表示 12.50 元）。读取时会兼容裸数组与 `{ version, entries }` 两种形态；缺 `id` / `category` / `date` / `note` 的记录会自动补齐默认值，无法解析的条目会被忽略。

## 测试

需要 Node.js 18+；浏览器端到端测试需要本机安装 Chrome 或 Edge（可用 `CHROME_PATH` 指定路径）。在仓库根目录运行：

```sh
# 核心逻辑单元测试（金额解析、格式化、持久化、统计、删除）
node --test ledger/tests/core.test.js

# 无头 Chrome 端到端测试（真实 file:// 页面 + localStorage + 刷新）
node ledger/tests/browser-e2e.mjs

# 可选：运行 E2E 并输出页面截图
E2E_SCREENSHOT=/path/to/shot.png E2E_VIEWPORT_WIDTH=1280 node ledger/tests/browser-e2e.mjs
```

端到端测试覆盖 issue #1–#5 的验收点：0.1 + 0.2 的两位小数合计、空/负/非数字金额拦截、刷新后数据仍在、按类别统计、删除后合计与统计同步更新以及撤销。
