# 明细筛选

## Sub-features

- 五个下拉：分类、记账人、心情、天气、地点；可任意叠加，关系是 AND。
- 心情/天气筛选有「未记录」选项（内部值 `__unrecorded__`）；记账人有「未指定」（`__unassigned__`）。
- 分类/记账人选项随设置实时同步；地点选项从已有记录动态生成（去重、按中文排序）。
- 选中的地点因记录删除而消失时，自动回到「全部地点」。
- 筛选只影响明细列表；合计与分类统计始终基于全部记录。

## How to get to it (user POV)

明细卡片右上角一排下拉：先选任一条件，再叠加其它条件。每选一次，列表立即收窄，`#list-count` 显示可见笔数。

## Driving it with verify.mjs

```js
await ctx.selectFilter('category', '交通');
await ctx.selectFilter('mood', 'happy');
await ctx.selectFilter('place', '公司');
const view = await ctx.snapshot();
// view.filterValues.{category,bookkeeper,mood,weather,place}
// view.entries 只含同时满足全部条件的行
// view.filterOptions.place 包含记录里出现过的地点
// view.total 不受筛选影响，仍是全量合计
```

## Gotchas

- `select.value = ...` 在选项不存在时会被静默置空，所以断言要回读 `view.filterValues`，确认筛选真的生效。
- 未知筛选值（不在选项里）匹配不到任何记录，不会退化成「全部」。
- 「未记录」的内部值是 `__unrecorded__`，不是展示文案。
- 地点筛选比较的是 `normalizePlace` 后的值（去首尾空白，1–20 个码点）；非法旧值按「未记录」参与筛选。
- 分类筛选按忽略空白差异的 key 比较；记账人同理。
