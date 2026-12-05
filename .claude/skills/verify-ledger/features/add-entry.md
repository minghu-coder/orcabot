# 记一笔

## Sub-features

- 金额必填、必须大于 0；空值、负数、非数字、0、超过两位小数、超过上限都会出现中文错误提示，且不写入。
- 金额以整数「分」存储与累加，界面固定两位小数（`0.1 + 0.2` 显示 `0.30`）。
- 可选字段：记账人（必选）、心情、天气、地点、备注、日期。
- 提交后合计、笔数、明细、分类统计即时更新，并写入 `orcabot.ledger.entries.v1`。
- 刷新后记录仍在；旧记录缺可选字段时显示「未记录/未指定」，不补字段。

## How to get to it (user POV)

打开 `ledger/index.html`（或双击文件）。左侧「记一笔」表单：填金额 → 选类别/日期/记账人 → 可选心情、天气、地点、备注 → 点「添加记录」。

## Driving it with verify.mjs

```js
await ctx.addEntry({ amount: '0.1', category: '餐饮', note: '包子' });
await ctx.addEntry({
  amount: '0.2', category: '交通', note: '地铁',
  mood: 'happy', weather: 'sunny', place: '公司'
});
const view = await ctx.snapshot();
// view.total === '0.30'；view.count === '2 笔'；view.entries[i].amountCents
// view.entries[i].mood / weather / place 是 dataset 里的内部值
// view.stats[i].amountCents；view.storedEntries

await ctx.submitAmount('abc');   // 校验分支
```

自证 journey：`journeys/add-entry.mjs`（`--journey add-entry`），同时覆盖本页与分类统计。

## Gotchas

- 提交走 `entry-form.requestSubmit()`；直接赋值不会触发 `submit`。
- 校验失败后页面**保留**已输入金额并显示错误，已有记录不变；断言要同时看 `amountError.hidden === false` 和 `entries.length` 未变。
- `#amount` 是 `type="text"`，`inputmode="decimal"`，没有浏览器自带数字校验，全部由 `core.js` 判定。
- 金额上限 `MAX_AMOUNT_CENTS = 999999999999`（9,999,999,999.99 元）。
- 每次运行是全新 localStorage；需要“刷新后仍在”必须显式 `ctx.reload()`。
