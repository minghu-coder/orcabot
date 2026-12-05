# 删除与撤销

## Sub-features

- 每条明细右侧「删除」按钮；点击后记录立即消失，合计、笔数、分类统计同步更新。
- 删除后底部 toast 出现「已删除」与「撤销」按钮，8 秒内可撤销。
- 撤销把记录插回原位置，可选字段（心情/天气/地点/记账人）一并恢复。
- 撤销恢复时若分类已被删除，记录落到当前默认分类；筛选里消失的地点会自动重置。
- 删除与撤销都会写回 localStorage，刷新后状态保持。

## How to get to it (user POV)

明细卡片里点某一行的「删除」→ 看底部 toast 与更新后的合计/统计 → 8 秒内点「撤销」。

## Driving it with verify.mjs

```js
const before = await ctx.snapshot();
const target = before.entries[0];
await ctx.deleteEntry(target.id);
let view = await ctx.snapshot();
// view.entries 少一行；view.total/ view.count/ view.stats 已同步
// view.toast.visible === true；view.toast.undoVisible === true
await ctx.undoDelete();
view = await ctx.snapshot();
// 记录回到原位置，可选字段与合计恢复
```

## Gotchas

- 删除按钮是行内 `button[data-action="delete"]`；用 `#entry-list .entry[data-id="<id>"]` 定位该行。
- 用 `view.toast.visible` 判断 toast；8 秒是真实计时器，驱动要立刻撤销，不要先 `ctx.sleep` 太久。
- 撤销后记录顺序应回到删除前的位置，断言可以比较 `entries.map(e => e.id)`。
- 删除后如果筛选出来的地点不再存在，`view.filterValues.place` 会自动变回空字符串——这是预期行为。
- 撤销写入的旧分类若已不在分类列表，会被归一化到默认分类，这是预期行为。
