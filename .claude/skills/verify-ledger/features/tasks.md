# 任务成就

## Sub-features

- 设置弹窗「任务」页签：固定在「记账人」与「皮肤」之间，列出 10 个任务；每行有名称、说明、进度条、`current/target`、奖励积分，完成的行带「已完成」徽标与满进度。
- 10 个任务来自 `Core.TASK_DEFS` 注册表（id / points / metric / target），合计 150 分：第一笔账 5（笔数 1）、入门十笔 10（笔数 10）、记账五十 20（笔数 50）、百笔达成 30（笔数 100）、三天有账 10（不同日期 3）、连续七天 30（最长连续天数 7）、分类尝鲜 10（分类数 3）、分类行家 15（分类数 5）、备注习惯 10（带备注 5）、心情手账 10（带心情 5）。
- 达标的瞬间自动完成并发奖，没有领取按钮。奖励是追加到积分日志的 `task` 事件：`{ id: "task:<任务 id>", type: "task", task: "<任务 id>", amount: <固定积分>, at }`；事件 id 确定性生成，所以刷新、重复加载、多标签页都不会重复发奖。
- 进度不存 per-task 布尔值，全部从记录推导：`Core.entryStats(entries)` 给出 count / distinctDays / dayStreak / categoryCount / notedCount / moodCount，`Core.tasksProgress(entries, events)` 把指标封顶到目标并合并已完成状态。`dayStreak` 是最长连续天数，用本地日期逐日比较，输入乱序也正确。
- 成就是单向的：删除记录不会追回已发积分，已完成状态仍来自日志里的 `task` 事件。
- 结算时机：首次加载（对已有记录补发）、新增记录后、撤销删除后；删除记录不结算。写入失败只显示横幅，不改内存状态。
- 任务事件与签到、兑换共用 `orcabot.ledger.points.v1`，不新增存储键、不改版本号。清洗规则：`task` 必须是 10 个任务之一，`amount` 必须正好等于该任务的固定积分，否则整条丢弃。

## How to get to it (user POV)

双击打开 `ledger/index.html` → 右上角「设置」→「任务」页签。空账本里每个任务都是 0 进度；回主页记一笔，再回到「任务」，第一笔账变成 1/1 并显示「已完成」，顶部积分卡 +5，toast 提示「任务完成：第一笔账，+5 积分」。刷新后积分与完成状态都还在。

## Driving it with verify.mjs

```js
await ctx.openSettings();
await ctx.tab('tasks');
const before = await ctx.eval(`(() => {
  const rows = Array.from(document.querySelectorAll('#task-list .task-row'));
  return rows.map((row) => ({
    id: row.dataset.task,
    done: row.classList.contains('is-done'),
    progress: row.querySelector('.task-progress-text').textContent,
    width: row.querySelector('.task-progress-fill').style.width
  }));
})()`);
// before.length === 10；before.find((row) => row.id === 'first-entry').progress === '0/1'

await ctx.closeSettings();
await ctx.addEntry({ amount: '12.00', category: '餐饮', note: '午饭' });
const view = await ctx.snapshot();
// view.pointsBalance === '5'；view.toastText === '任务完成：第一笔账，+5 积分'
// 奖励事件：ctx.eval("localStorage.getItem(window.LedgerCore.POINTS_STORAGE_KEY)")
```

要一次触发多个任务：先用 `ctx.eval` 直接写入多条 entries（覆盖日期、分类、备注、心情），再 `ctx.reload()`，加载时会把所有达标任务一次补齐；日志里每个任务最多一条 `task:<id>` 事件。

## Gotchas

- 已完成状态只认日志里的 `task` 事件。只改 entries 不改 points 再刷新会触发补发；想制造「已完成但积分日志为空」的状态需要手动删掉对应事件。
- 积分日志损坏（坏 JSON / 版本不符 / 缺 `events`）时加载不会补发任务：此时写盘会用干净日志覆盖原始坏数据，所以 app.js 显式跳过。修好日志后下一次刷新才会补发。
- 进度封顶：已完成任务的 `current` 固定等于 `target`，进度条宽度 100%；删记录后不会退回。
- 任务奖励与皮肤兑换共享余额：断言余额时要把 `checkin`、`spend`、`task` 三类事件一起算。
- 连续天数按「最长连续段」统计，不是当前连续段；与签到卡片的 `points.streak`（从今天往回数）语义不同。
- 任务页签没有输入框，切换过去不会抢焦点；`ctx.tab('tasks')` 依赖 verify.mjs 的页签映射。
