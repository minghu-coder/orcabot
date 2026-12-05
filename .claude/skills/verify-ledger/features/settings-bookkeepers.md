# 记账人管理

## Sub-features

- 设置弹窗「记账人」页签：新增、改名、删除记账人。
- 名称 1–12 个 Unicode 码点、不能重名、不能是保留名「未指定」；最多 50 个，至少保留 1 个。
- 改名会把历史记录里的旧名字改写为新名字；有记录使用的记账人不能删除。
- 记账表单必选记账人；明细显示「记账人 名字」，旧记录无该字段时显示「未指定」。
- 每个记账人有一个固定 emoji 头像，设置行里可切换（8 项），明细里显示在记账人前；没选过时按名字确定性分配默认头像。
- 头像以内部值稀疏存在记账人配置的 `avatars` 映射里，只记录显式选择；改名搬移、删除清理，旧配置不写回也不触发修复。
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
await ctx.selectAvatar('小明', 'panda');
const view = await ctx.snapshot();
// view.settingsBookkeepers: [{name, usage, avatar, editing, error}]
// view.entries[i].avatar: 明细行 data-bookkeeper-avatar（内部值，未指定时为空）
// view.storedBookkeepers: 配置里的 avatars 映射
// view.bookkeeperError: 新增表单错误
// view.formOptions.bookkeeper / view.filterOptions.bookkeeper
```

## Gotchas

- 行既有 `category-row` 也有 `bookkeeper-row` 类；用 `#bookkeeper-list .bookkeeper-row` 定位，dataset 键是 `bookkeeper`。
- 「未指定」和内部筛选值 `__unassigned__` 都是保留名，不能新增或改名成它们。
- 删除最后一个记账人会被拒；删除有记录使用的记账人也会被拒，错误在行内 `.category-row-error`。
- 旧记录没有 `bookkeeper` 字段时，存储里保持为空，展示「未指定」；不要断言成默认记账人。
- 头像选择框是行内 `.avatar-select`，值是内部值（`fox` / `panda` 等），文案是「emoji 标签」；`selectAvatar` 会派发 `change`，改完设置行会重建，要用新的 `snapshot()` 读。
- 没选过头像的记账人按名字确定性分配默认值（`Core.defaultAvatarFor(name)`）；改名后若之前没选过，默认头像会随新名字变化，这是预期行为。
