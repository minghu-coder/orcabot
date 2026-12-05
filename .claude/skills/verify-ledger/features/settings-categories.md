# 分类管理

## Sub-features

- 设置弹窗「分类」页签：新增、改名、删除分类。
- 名称 1–12 个 Unicode 码点、去首尾空白、全角空格归一、不能重名、不能含控制字符；最多 50 个。
- 改名会同步改写历史记录与统计；有记录使用的分类不能删除；至少保留一个分类。
- 分类配置单独存 `orcabot.ledger.categories.v1`，刷新后保留；坏数据回退默认分类。
- 「默认」徽标标出兜底分类；行内显示「N 笔记录」。

## How to get to it (user POV)

页面右上角「设置」→ 弹窗默认在「分类」页签 → 输入框填新名称点「添加分类」；每行的「改名」「删除」按钮。

## Driving it with verify.mjs

```js
await ctx.openSettings();
await ctx.tab('categories');
await ctx.addCategory('奶茶');
await ctx.renameRow('categories', '奶茶', '饮品');
await ctx.removeCategory('饮品');
const view = await ctx.snapshot();
// view.settingsCategories: [{name, usage, isDefault, editing, error}]
// view.categoryError: 新增分类的全局错误
// view.formOptions.category: 记账表单里的类别选项
// view.filterOptions.category: 明细筛选里的类别选项
```

## Gotchas

- 改名是两步：先点行内「改名」进入编辑态（出现 `.rename-input`），再点「保存」；直接改文本不会保存。
- 错误分两处：新增表单错误在 `#category-error`，行内操作错误在 `.category-row-error`（该行内）。
- 删除被使用的分类、或删除最后一个分类都会被拒，错误显示在行内。
- 行定位用 `row.dataset.category`，改名前后的名称都是归一化后的值（全角空格→空格、去首尾）。
- 设置弹窗打开时背景内容仍在 DOM 里，`snapshot()` 能同时读到列表与设置行；断言设置态时看 `view.settingsVisible`。
