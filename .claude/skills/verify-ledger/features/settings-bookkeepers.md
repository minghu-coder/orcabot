# 记账人管理

## Sub-features

- 设置弹窗「记账人」页签：新增、改名、删除记账人。
- 名称 1–12 个 Unicode 码点、不能重名、不能是保留名「未指定」；最多 50 个，至少保留 1 个。
- 改名会把历史记录里的旧名字改写为新名字；有记录使用的记账人不能删除。
- 记账表单必选记账人；明细显示「记账人 名字」，旧记录无该字段时显示「未指定」。
- 配置存 `orcabot.ledger.bookkeepers.v1`，坏数据回退默认记账人「我」。

## How to get to it (user POV)

右上角「设置」→「记账人」页签 → 输入新名称点「添加记账人」；每行的「改名」「删除」。

## Driving it with verify.mjs

```js
await ctx.openSettings();
await ctx.tab('bookkeepers');
await ctx.addBookkeeper('小明');
await ctx.renameRow('bookkeepers', '小明', '小李');
await ctx.removeBookkeeper('小李');
const view = await ctx.snapshot();
// view.settingsBookkeepers: [{name, usage, editing, error}]
// view.bookkeeperError: 新增表单错误
// view.formOptions.bookkeeper / view.filterOptions.bookkeeper
```

## Gotchas

- 行既有 `category-row` 也有 `bookkeeper-row` 类；用 `#bookkeeper-list .bookkeeper-row` 定位，dataset 键是 `bookkeeper`。
- 「未指定」和内部筛选值 `__unassigned__` 都是保留名，不能新增或改名成它们。
- 删除最后一个记账人会被拒；删除有记录使用的记账人也会被拒，错误在行内 `.category-row-error`。
- 旧记录没有 `bookkeeper` 字段时，存储里保持为空，展示「未指定」；不要断言成默认记账人。
