---
name: verify-amounts
description: 穷举验证记账本最核心的承诺——金额按「分」精确解析、展示与累加。改动 ledger/core.js 里的 parseAmountToCents、formatCents、totalCents 或金额常量后使用，也用于排查浮点金额问题。
---

# verify-amounts

在 `ledger/core.js` 上直接跑穷举 + 固定种子生成输入，而不是对函数做一个手工模型。它验证的是代码本身。

## 验证什么（性质与危害）

- **P1 解析精确**：`parseAmountToCents` 接受的任何输入，返回的「分」都等于按十进制字面量精确计算的值；拒绝的输入返回文档规定的错误码。破坏它会让用户记下的金额少一分或多一分（例如浮点乘法把 `2.07` 存成 `2.06`）。
- **P2 展示精确**：`formatCents` 对每个整数分输出两位小数，且与独立实现的 zh-CN 千分位格式一致。破坏它会显示错误的金额，金额越大越难人工发现。
- **P3 累加精确**：`totalCents` 等于各笔有效金额（正整数分）的精确和，忽略结构不合法的条目。破坏它会让合计与明细对不上。

## 工具与理由

仓库是零依赖的浏览器/Node 双端代码，JavaScript 没有本项目可用的模型检查器或 SMT 验证器，因此按 pstack 的规则改用**在真实代码上生成输入**：小范围穷举 + 固定种子随机采样。这样无需安装任何东西，一条命令几秒内可重跑。oracle 用 BigInt 和逐字符扫描独立实现，不复用 `core.js` 的正则或字符串拼接，避免“用同一份逻辑证明自己”。

## 怎么跑

从项目根目录：

```sh
node .claude/skills/verify-amounts/check.mjs
```

- 退出码 `0`：三条性质全部通过，打印各域覆盖的输入数量。
- 退出码 `1`：有反例。每条 `FAIL [P1|P2|P3]` 给出输入、`expected`、`actual`；`input="2.07" expected={"cents":207} actual={"cents":206}` 表示代码把 2.07 元算成了 206 分。
- 反例按代码语言陈述：输入就是用户会敲进金额框的字符串，expected 是按 README 规则应得的「分」。

一次完整运行约 160 万次检查，通常几秒内结束。种子固定，结果可复现。

## 范围与边界（诚实说明）

- **P1**：穷举整数部 `0–9999` × 全部 0–2 位小数（含 `1.`、`.5` 形式）、1–3 个前导零、正负号；再覆盖边界字面量与 5 万条固定种子随机输入（1–12 位整数、0–3 位小数、符号、首尾空白）。12 位以上的超长输入只由边界字面量覆盖其“超过安全整数 → `invalid`”分类，未做全量穷举。
- **P2**：穷举 `0–200000` 分，加 `MAX_AMOUNT_CENTS` 附近边界和 5000 条随机大额。只覆盖 zh-CN 默认格式（千分位逗号、两位小数），不覆盖其它 locale。
- **P3**：2000 组随机记录（1–50 笔，混入非法条目）加非数组输入。总和保持在安全整数范围内。
- **不覆盖**：DOM/UI 交互（用 `verify-ledger`）、localStorage 读取与数据修复（`loadEntries` / `sanitizeEntries`）、筛选逻辑、负数金额（产品上被拒绝）、并发/多标签页写入。
- 通过结论只覆盖上述模型与边界，不等于“整个应用正确”。

## 覆盖的代码与同步提交

| 项 | 值 |
| --- | --- |
| 被验证文件 | `ledger/core.js` |
| 被验证函数/常量 | `parseAmountToCents`、`formatCents`、`totalCents`、`AMOUNT_PATTERN`、`MAX_AMOUNT_CENTS` |
| 语义依据 | `ledger/README.md`「数据格式」与各函数 docstring |
| 上次确认同步的提交 | `b32f287a1e5ad337d759b6303d1811c93a52c06b` |

覆盖代码在这之后有改动时，先判断检查是否还描述当前代码：

```sh
git log --oneline b32f287a1e5ad337d759b6303d1811c93a52c06b..HEAD -- ledger/core.js
git diff b32f287a1e5ad337d759b6303d1811c93a52c06b..HEAD -- ledger/core.js
```

确认后只把本文件的「同步提交」前移到新的 `HEAD`；未复核前不前移。

## 反例：真 bug 还是建模错误

1. 先看 `ledger/README.md` 的「数据格式」和对应函数的 docstring，它们才是产品承诺。
2. 若代码与 README/docstring 不一致，是**真 bug**：保留反例，按代码语言报告给用户，不要修改产品代码（除非用户要求）。
3. 若 oracle 与文档不一致，是**建模错误**：修 `check.mjs` 里的 oracle，并重新证明它能抓到故意破坏。
4. 不要为了让检查通过而放宽性质或删输入域。

## 改动后如何更新

- 金额语义有意改变时：先改 README/docstring，再同步 `check.mjs` 的 oracle 与输入域，最后确认检查在旧代码上会失败、在新代码上通过。
- 每次更新验证后，用故意破坏证明它仍能失败（见下），再把“同步提交”前移到新的 `HEAD`。
- 自证方法：临时把 `parseAmountToCents` 的“分”字符串拼接换成 `Math.trunc(Number(text) * 100)`，运行检查应得到大量 P1 反例（如 `2.07 → 206`）；恢复代码后应重新全绿。

## 相关

- UI 行为验证：`verify-ledger` skill。
- 同步维护：`/pstack:maintain-formal-verification-skill`。
