# 任务系统

## Sub-features

- 主页顶部积分卡旁的「任务」按钮打开任务面板，固定列出 10 个任务（固定顺序）：

  | id | 名称 | 条件 | 奖励 |
  | --- | --- | --- | --- |
  | `entry-10` | 记账新秀 | 累计记录 ≥ 10 笔 | 10 |
  | `entry-50` | 记账达人 | 累计记录 ≥ 50 笔 | 30 |
  | `entry-100` | 百笔成就 | 累计记录 ≥ 100 笔 | 60 |
  | `mood-10` | 心情记录者 | 带有效心情的记录 ≥ 10 笔 | 15 |
  | `weather-10` | 天气观察员 | 带有效天气的记录 ≥ 10 笔 | 15 |
  | `place-10` | 地点打卡 | 带有效地点的记录 ≥ 10 笔 | 15 |
  | `checkin-7` | 坚持签到 | 最长连续签到 ≥ 7 天 | 30 |
  | `category-all` | 分类全勤 | 当前每个分类都至少记过 1 笔 | 20 |
  | `bookkeeper-2` | 双人账本 | ≥ 2 个不同记账人各有记录 | 10 |
  | `weekend` | 周末记账 | 周六、周日各记过 1 笔 | 10 |

- 进度全部从现有数据派生，不写入账本、不改账本存储键：记录数、心情/天气/地点、分类覆盖、记账人数、周末覆盖来自 `orcabot.ledger.entries.v1`；最长连续签到来自 `orcabot.ledger.points.v1` 的 checkin 事件。
- 卡片展示名称、条件描述、进度 `x/y`（封顶到目标值）、奖励与状态（进行中 / 可领取 / 已领取）。完成后出现「领取 +N」按钮。
- 领取是用户动作：点击后向积分日志追加 `{ id: "task:<任务 id>", type: "task", task: "<任务 id>", amount: 奖励, at }`。`id` 确定性生成，重复领取不追加；余额语义仍是所有事件 `amount` 之和，领取后积分卡即时更新。
- 事件清洗扩展：`task` 事件要求 `id` 非空、`task` 属于固定注册表、`amount` 正好等于该任务奖励；同一 `id` 只保留第一条，非法事件逐条丢弃，读取不改写原始数据。
- 中英文文案齐备（`task.<id>.name` / `task.<id>.description` / `tasks.*`），语言守卫要求键集合与占位符集合对称。

## How to get to it (user POV)

双击打开 `ledger/index.html`，顶部积分卡旁点「任务」即可打开面板。记账或签到让某个任务达标后，回到面板点「领取 +N」；积分余额立即增加，刷新后任务保持「已领取」。

## Driving it with verify.mjs

```js
await ctx.eval("(() => { document.getElementById('tasks-open').click(); return true; })()");
const view = await ctx.snapshot();
// view.tasksButtonText: 入口文案（'任务' / 'Tasks'）
// view.tasksVisible: 面板是否打开
// view.tasksTitle / view.tasksHint: 面板标题与说明
// view.tasks: [{ id, name, description, progress, reward, status, claimable, claimLabel, claimed }]
// view.pointsBalance / view.storedPoints: 积分卡文本与 points 存储键原始文本
```

领取：

```js
await ctx.eval(
  "(() => { document.querySelector('#task-list .task-item[data-task-id=\"entry-10\"] button[data-action=\"claim\"]').click(); return true; })()"
);
```

要快速造出可领取状态：用 `ctx.eval` 直接写入 10 笔记录、6 个分类覆盖、2 个记账人、含周六/周日的日期、每笔带心情/天气/地点，再补 7 天 checkin 事件，然后 `ctx.reload()`。`journeys/tasks.mjs` 就是这套数据。

## Gotchas

- 领取只认「已完成且未领取」：未完成返回 `locked`，已领取返回 `claimed`，两者都不追加事件；不要用点击次数判断幂等，直接比对事件条数。
- `checkin-7` 用的是历史最长连续签到，不是当前连续天数；断档后再签不会把旧链条接回。
- `category-all` 的目标数是当前分类配置长度（会随设置变化），不是固定 6；重复记同一个分类只算覆盖 1 个分类。
- `weekend` 只看记录 `date` 的星期（日期字符串按 UTC 计算，不受本地时区影响），同一天多笔不额外加分。
- `task` 事件会让余额变大，但不会解锁皮肤；皮肤仍只认 `type: "spend"` 事件。
- 任务进度是派生值：删掉记录会让未领取任务的进度回落，但已领取的 `task` 事件不会撤销，余额也不会扣回。
