# 任务系统

## Sub-features

- 主页顶部积分卡旁的「任务」按钮打开任务面板，固定列出 33 个任务（固定顺序）：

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
  | `note-10` | 备注习惯 | 带非空备注的记录 ≥ 10 笔 | 15 |
  | `big-100` | 一掷百金 | 存在单笔金额 ≥ 10000 分（¥100）的记录 | 10 |
  | `day-3` | 忙碌一天 | 同一天记录 ≥ 3 笔 | 10 |
  | `month-30` | 月度达人 | 同一自然月内记录 ≥ 30 笔 | 30 |
  | `days-30` | 记账 30 天 | 不同记账日期 ≥ 30 个 | 30 |
  | `mood-all` | 心情全收集 | 四种心情各 ≥ 1 笔 | 20 |
  | `weather-all` | 天气全收集 | 五类天气各 ≥ 1 笔 | 20 |
  | `category-20` | 分类专精 | 任一当前分类累计 ≥ 20 笔 | 20 |
  | `checkin-30` | 累计签到 | 不同日期签到 ≥ 30 天（不要求连续） | 30 |
  | `shop-1` | 皮肤收藏家 | 兑换过 ≥ 1 个付费皮肤 | 15 |
  | `checkin-100` | 百日签到 | 不同日期累计签到 ≥ 100 天（非连续） | 60 |
  | `place-kinds-10` | 走遍十地 | 10 个不同地点各有记录 | 25 |
  | `streak-14` | 签到半月 | 最长连续签到 ≥ 14 天 | 60 |
  | `weekday-all` | 工作日全勤 | 周一至周五各 ≥ 1 笔记录 | 20 |
  | `year-100` | 年度冲刺 | 同一自然年记录 ≥ 100 笔 | 60 |
  | `streak-entries-7` | 记账连击 | 最长连续记账 ≥ 7 天 | 30 |
  | `bookkeeper-3` | 三人账本 | ≥ 3 个不同记账人各有记录 | 20 |
  | `day-5` | 单日五笔 | 同一天记录 ≥ 5 笔 | 20 |
  | `checkin-3` | 签到起步 | 最长连续签到 ≥ 3 天 | 10 |
  | `checkin-21` | 三周坚持 | 最长连续签到 ≥ 21 天 | 80 |
  | `checkin-50` | 累计签到 50 天 | 不同日期签到 ≥ 50 天 | 40 |
  | `checkin-month-20` | 月度全勤 | 同一自然月签到 ≥ 20 天 | 30 |
  | `checkin-weekend` | 周末签到 | 周六、周日都签到过 | 15 |

- 进度全部从现有数据派生，不写入账本、不改账本存储键：记录数、金额、备注、心情/天气/地点、日期分布、分类覆盖、记账人数、周末覆盖来自 `orcabot.ledger.entries.v1`；连续/累计签到与已兑换皮肤来自 `orcabot.ledger.points.v1`。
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

要快速造出可领取状态：用 `ctx.eval` 直接写入 10 笔记录、6 个分类覆盖、2 个记账人、含周一与周六/周日的连续 7 天日期、每笔带备注/心情/天气/地点，再补 7 天 checkin 事件，然后 `ctx.reload()`。这套数据会同时满足 `entry-10`、`note-10`、`day-3`、`weekday-all`、`streak-entries-7`、`checkin-3`、`checkin-weekend` 等任务；`journeys/tasks.mjs` 就是这套数据。

## Gotchas

- 领取只认「已完成且未领取」：未完成返回 `locked`，已领取返回 `claimed`，两者都不追加事件；不要用点击次数判断幂等，直接比对事件条数。
- `checkin-7` 用的是历史最长连续签到，不是当前连续天数；断档后再签不会把旧链条接回。`streak-14` 复用同一指标，与 `checkin-7` 形成递进。`checkin-30` 则统计不同日期总数，不要求连续。
- `checkin-100` 复用 `checkin-days` 指标：统计不同日期总数，与是否连续无关；与 `checkin-30` 同源，只是目标 100 天。
- `day-5` 复用 `same-day` 指标：按 `date` 分组取单日最大笔数，目标 5 笔；与 `day-3` 同源，同一天多笔才累加，跨天不合并。
- `place-kinds-10` 按 `normalizePlace` 清理后去重：空白、超长、非字符串以及「未记录」/`__unrecorded__` 等保留名都不计入。
- `weekday-all` 按记录 `date` 的星期覆盖计数（周一至周五各算一天，按 UTC 计算）；周末不计入，同一天多笔不额外加分。
- `year-100` 按 `YYYY` 分组求单年最大记录数，跨年不合并；与 `month-30` 一样只看日期字符串，不受时区影响。
- `streak-entries-7` 只看记录 `date` 的不同日期连续段，与签到事件无关；断一天即重新计数，取历史最长段。
- `bookkeeper-3` 复用 `bookkeepers` 指标（目标 3）。
- `checkin-3` / `checkin-21` 复用 `checkin-streak`（历史最长连续签到），`checkin-50` 复用 `checkin-days`（不同日期总数，不要求连续）。
- `checkin-month-20` 按 `YYYY-MM` 统计单月不同签到日期数，跨月不合并；`checkin-weekend` 统计周六/周日是否都签到过（0–2），只看 checkin 事件日期。
- `category-all` 的目标数是当前分类配置长度（会随设置变化），不是固定 6；重复记同一个分类只算覆盖 1 个分类。`category-20` 只统计当前分类配置里的名称，重命名后记录里的旧名会被改写，因此按当前配置匹配即可。
- `big-100` 只看 `amount` 的整数分值，与 `currency` 无关（JPY 也是 10000 分 = ¥100 语义）；`note-10` 的备注先 trim，纯空白不算。
- `month-30` 按 `YYYY-MM` 分组，跨月不合并；`days-30` 按不同 `date` 去重，同一天多笔只算一天。
- `weekend` 只看记录 `date` 的星期（日期字符串按 UTC 计算，不受本地时区影响），同一天多笔不额外加分。
- `shop-1` 只认积分日志里合法的 `type: "spend"` 事件（`ownedSkins` 去掉默认墨夜）；checkin 与 task 事件不会让它完成。
- `task` 事件会让余额变大，但不会解锁皮肤；皮肤仍只认 `type: "spend"` 事件。
- 任务进度是派生值：删掉记录会让未领取任务的进度回落，但已领取的 `task` 事件不会撤销，余额也不会扣回。
