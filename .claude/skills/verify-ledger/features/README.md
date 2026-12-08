# 功能地图（verify-ledger）

每个文件从用户视角回答四件事：功能是什么、怎么到达、怎么驱动、什么可观察结果算证明。改动 ledger/ 后先看这里，再决定跑哪条 journey。

| 功能 | 文件 | 一句话 |
| --- | --- | --- |
| 记一笔 | [add-entry.md](add-entry.md) | 填表单新增记录，金额精确到分并做输入校验，合计与分类统计即时更新 |
| 明细筛选 | [filtering.md](filtering.md) | 分类 × 记账人 × 心情 × 天气 × 地点五维 AND 叠加 |
| 分类管理 | [settings-categories.md](settings-categories.md) | 设置弹窗里新增/改名/删除分类，校验与使用中保护 |
| 记账人管理 | [settings-bookkeepers.md](settings-bookkeepers.md) | 设置弹窗里新增/改名/删除记账人，至少保留一个，并可选 emoji 头像 |
| 删除与撤销 | [delete-undo.md](delete-undo.md) | 逐笔删除，8 秒内可撤销，合计与统计同步 |
| 签到积分 | [points-checkin.md](points-checkin.md) | 每日签到 +10 积分，连续天数统计，事件日志持久化，重复签到不加分 |
| 任务系统 | [tasks.md](tasks.md) | 33 个固定任务，进度从账本与积分日志派生，完成后手动领取积分 |
| 家园 | [garden.md](garden.md) | 6 块地种花草，种子用积分购买，成熟后收获返还少量积分 |
| 副本轮盘 | [dungeon.md](dungeon.md) | 每日一次 6 扇区轮盘，随机掉落积分或金币，事件写入积分日志 |
| 皮肤与商店 | [settings-skins.md](settings-skins.md) | 设置弹窗里用积分兑换四套皮肤，解锁后即时生效、刷新保留、回退与提示 |
| 语言 | [settings-lang.md](settings-lang.md) | 设置弹窗里切换中文/English，即时生效、刷新保留、坏配置回退中文 |

驱动入口统一是 `node .claude/skills/verify-ledger/verify.mjs --journey <name>`，或写一个导出 `run(ctx)` 的 `.mjs` 用路径运行。证据写到 `.verify/ledger/<runId>/`。

初始化数据：每次运行都是全新的临时 Chrome profile，localStorage 为空，等价于用户第一次双击 `ledger/index.html`。
