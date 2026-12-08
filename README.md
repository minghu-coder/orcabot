# orcabot

一个零依赖的单页记账应用。源码在 `ledger/`，使用原生 HTML/CSS/JavaScript，无构建步骤。

## 使用

双击打开 `ledger/index.html` 即可使用。数据只保存在当前浏览器的 localStorage 中，不会上传。

## 测试

需要 Node.js 18+；浏览器端到端测试需要本机安装 Chrome 或 Edge。在仓库根目录运行：

```sh
node --test "ledger/tests/*.test.js"
node ledger/tests/browser-e2e.mjs
```

## 更多

功能列表、数据格式与存储键见 `ledger/README.md`。
