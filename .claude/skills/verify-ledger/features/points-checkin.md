# 签到积分

## Sub-features

- 记账主页顶部积分卡：当前积分余额、连续签到天数、签到按钮。未签到时按钮为「签到 +10」；签过后变「今日已签到」并禁用。
- 点击签到追加一条 checkin 事件（`id` 为 `checkin:YYYY-MM-DD`，`amount` 10），提示「签到成功，获得 10 积分」；同一天再点不会重复加分。连续多天签到，天数从今天往前连续计数。
- 余额与连续天数都由事件日志推导，不存余额字段。`Core.pointsBalance(events)` 求和，`Core.checkInStreak(events, today)` 算连续天数。
- 事件日志单独存 `orcabot.ledger.points.v1`：`{ "version": 1, "events": [...] }`。checkin 事件为 `{ id, type: "checkin", amount: 10, at }`；皮肤兑换产生的 spend 事件为 `{ id: "unlock:<皮肤>", type: "spend", skin, amount: -价格, at }`。事件 `id` 确定性生成，签到与兑换天然幂等。
- 损坏 JSON 按 0 积分处理并显示横幅提示「积分数据无法读取，已从零开始。」；版本不符、非对象、缺 `events` 数组等结构问题同样按 0 积分处理；读取过程不改写原始数据。`localStorage` 不可用时显示共用的存储不可用横幅，积分按 0 显示，页面其它部分照常工作。
- 纯函数不自己取日期：`pointsBalance` / `checkInStreak` / `isCheckedIn` 都显式接收 `today` 字符串；唯一的时钟入口是 `todayString(now)`，不传参数时回落到 `new Date()`（app.js 就是这样调用的）。

## How to get to it (user POV)

双击打开 `ledger/index.html`，顶部积分卡就在合计旁边。点「签到 +10」即可；签到后按钮变「今日已签到」，余额与连续天数立即更新，刷新后保留。

## Driving it with verify.mjs

```js
await ctx.eval("(() => { document.getElementById('checkin-button').click(); return true; })()");
const view = await ctx.snapshot();
// view.pointsBalance: 积分卡余额文本（'0' / '10' / '100'）
// view.checkinStreak: 连续签到文案（'连续签到 N 天'，streak 为 0 时为空串；昨天签过、今天未签也会显示）
// view.checkin: { disabled, label }（'签到 +10' / '今日已签到'）
// view.storedPoints: points 存储键原始文本
```

要快速攒到 100 积分：真实签到一次后，用 `ctx.eval` 把过去 9 天的 checkin 事件补进 `Core.POINTS_STORAGE_KEY`（日期相对本机今天计算），再 `ctx.reload()`。

## Gotchas

- 今天没签时连续天数从昨天往前数，断一天即停；只补历史日期、不补今天时，streak 等于历史链条长度（今天再签会 +1）。journey 先点真实签到，保证今天那条一定存在。
- 余额是推导值。想观察不同余额，改事件日志后刷新，不要写余额字段（读取时会被忽略）。
- 事件 id 确定性去重：同一日期重复 checkin、同一皮肤重复兑换都不会重复记账。
- 签到按钮被禁用时点击不触发任何事件；想断言「重复不加分」也可以直接在禁用状态下点一次再比对日志条数。
- 坏配置横幅与皮肤配置的横幅共用同一个提示区，断言时注意当前页面上是哪种横幅。
