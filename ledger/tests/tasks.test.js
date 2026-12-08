'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

// 与 points.test.js 同款的 localStorage 替身：一个 Map 加三个方法。
function makeStorage(seed) {
  const data = new Map(Object.entries(seed || {}));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    keys() {
      return Array.from(data.keys());
    }
  };
}

function makeEntry(id, date, category, note, mood) {
  const entry = { id, amount: 100, category, date, note: note || '' };
  if (mood) {
    entry.mood = mood;
  }
  return entry;
}

// 10 笔记录、3 个日期、3 个分类、5 条备注、5 条心情：正好触发 6 个任务。
function richEntries() {
  const rows = [];
  for (let i = 0; i < 10; i += 1) {
    const day = '2026-12-' + String(i < 4 ? 1 : i < 7 ? 2 : 3).padStart(2, '0');
    const category = ['餐饮', '交通', '购物'][i % 3];
    rows.push(makeEntry('e' + i, day, category, i < 5 ? '午饭' : '', i < 5 ? 'happy' : ''));
  }
  return rows;
}

test('任务注册表固定 10 个任务，共 150 分（T1）', () => {
  assert.equal(Core.TASK_DEFS.length, 10);
  assert.ok(Object.isFrozen(Core.TASK_DEFS), '注册表整体冻结');
  assert.equal(
    Core.TASK_DEFS.map((def) => def.id).join(','),
    'first-entry,entries-10,entries-50,entries-100,days-3,streak-7,categories-3,categories-5,notes-5,moods-5'
  );

  const seen = new Set();
  const metrics = ['count', 'distinctDays', 'dayStreak', 'categoryCount', 'notedCount', 'moodCount'];
  let total = 0;
  for (const def of Core.TASK_DEFS) {
    assert.ok(Object.isFrozen(def), def.id + ' 定义冻结');
    assert.equal(seen.has(def.id), false, '任务 id 不重复：' + def.id);
    seen.add(def.id);
    assert.ok(metrics.includes(def.metric), def.id + ' 使用受支持的指标');
    assert.ok(Number.isInteger(def.points) && def.points > 0, def.id + ' 积分是正整数');
    assert.ok(Number.isInteger(def.target) && def.target >= 1, def.id + ' 目标是正整数');
    total += def.points;
  }
  assert.equal(total, 150);
  assert.equal(Core.POINTS_STORAGE_VERSION, 1, '任务不改变积分日志版本');
});

test('entryStats 从记录推导全部指标（T2）', () => {
  assert.deepEqual(Core.entryStats([]), {
    count: 0,
    distinctDays: 0,
    dayStreak: 0,
    categoryCount: 0,
    notedCount: 0,
    moodCount: 0
  });
  assert.deepEqual(Core.entryStats(null), {
    count: 0,
    distinctDays: 0,
    dayStreak: 0,
    categoryCount: 0,
    notedCount: 0,
    moodCount: 0
  });

  const entries = [
    makeEntry('a', '2026-12-01', '餐饮', '早餐', 'happy'),
    makeEntry('b', '2026-12-01', '餐饮', '', ''),
    makeEntry('c', '2026-12-03', '交通', '地铁', 'calm'),
    makeEntry('d', '2026-12-02', '餐饮', '   ', 'happy'),
    makeEntry('e', 'bad-date', '购物', '书', ''),
    makeEntry('f', '2026-12-03', '', '', '')
  ];
  assert.deepEqual(Core.entryStats(entries), {
    count: 6,
    distinctDays: 3, // 12-01 / 12-02 / 12-03；bad-date 不算
    dayStreak: 3,
    categoryCount: 3, // 餐饮 / 交通 / 购物；空分类不算
    notedCount: 3, // a / c / e；纯空白不算
    moodCount: 3 // a / c / d
  });
});

test('dayStreak 取最长连续段，输入乱序、跨月、断档都正确（T3）', () => {
  const unsorted = [
    makeEntry('a', '2026-12-02', '餐饮', ''),
    makeEntry('b', '2026-12-01', '餐饮', ''),
    makeEntry('c', '2026-12-03', '餐饮', ''),
    makeEntry('d', '2026-12-06', '餐饮', '')
  ];
  assert.equal(Core.entryStats(unsorted).dayStreak, 3, '乱序不影响最长连续天数');

  const crossMonth = [
    makeEntry('a', '2026-11-29', '餐饮', ''),
    makeEntry('b', '2026-11-30', '餐饮', ''),
    makeEntry('c', '2026-12-01', '餐饮', ''),
    makeEntry('d', '2026-12-02', '餐饮', '')
  ];
  assert.equal(Core.entryStats(crossMonth).dayStreak, 4, '跨月按本地日期连续');

  const gapped = [
    makeEntry('a', '2026-12-01', '餐饮', ''),
    makeEntry('b', '2026-12-02', '餐饮', ''),
    makeEntry('c', '2026-12-05', '餐饮', ''),
    makeEntry('d', '2026-12-06', '餐饮', ''),
    makeEntry('e', '2026-12-07', '餐饮', '')
  ];
  assert.equal(Core.entryStats(gapped).dayStreak, 3, '最长段在断档之后');

  const duplicatedDay = [
    makeEntry('a', '2026-12-01', '餐饮', ''),
    makeEntry('b', '2026-12-01', '交通', ''),
    makeEntry('c', '2026-12-02', '餐饮', '')
  ];
  assert.equal(Core.entryStats(duplicatedDay).distinctDays, 2);
  assert.equal(Core.entryStats(duplicatedDay).dayStreak, 2, '同一天多笔只算一天');
});

test('applyTaskCompletions 一次补齐所有达标任务，事件形状固定（T4）', () => {
  const at = '2026-12-08T10:00:00.000Z';
  const result = Core.applyTaskCompletions([], richEntries(), at);
  assert.equal(result.status, 'ok');
  assert.deepEqual(
    result.completed,
    [
      { id: 'first-entry', points: 5 },
      { id: 'entries-10', points: 10 },
      { id: 'days-3', points: 10 },
      { id: 'categories-3', points: 10 },
      { id: 'notes-5', points: 10 },
      { id: 'moods-5', points: 10 }
    ]
  );
  assert.deepEqual(result.events, [
    { id: 'task:first-entry', type: 'task', task: 'first-entry', amount: 5, at },
    { id: 'task:entries-10', type: 'task', task: 'entries-10', amount: 10, at },
    { id: 'task:days-3', type: 'task', task: 'days-3', amount: 10, at },
    { id: 'task:categories-3', type: 'task', task: 'categories-3', amount: 10, at },
    { id: 'task:notes-5', type: 'task', task: 'notes-5', amount: 10, at },
    { id: 'task:moods-5', type: 'task', task: 'moods-5', amount: 10, at }
  ]);
  assert.equal(Core.pointsBalance(result.events), 55);
});

test('applyTaskCompletions 幂等：第二次调用不发奖，删记录也不回撤（T5）', () => {
  const entries = richEntries();
  const first = Core.applyTaskCompletions([], entries, '2026-12-08T10:00:00.000Z');
  const second = Core.applyTaskCompletions(first.events, entries, '2026-12-09T10:00:00.000Z');
  assert.equal(second.status, 'none');
  assert.deepEqual(second.completed, []);
  assert.deepEqual(second.events, first.events, '重复调用不追加事件');

  const afterDelete = Core.applyTaskCompletions([], [], '2026-12-10T10:00:00.000Z');
  assert.equal(afterDelete.status, 'none', '没有达标任务时不发奖');
  assert.deepEqual(afterDelete.events, [], '空日志保持空');

  const revoked = Core.applyTaskCompletions(first.events, [], '2026-12-10T10:00:00.000Z');
  assert.equal(revoked.status, 'none');
  assert.deepEqual(revoked.events, first.events, '删光记录也不回撤已发奖励');
  assert.equal(Core.pointsBalance(revoked.events), 55);
});

test('applyTaskCompletions 只补发尚未记录的任务（T6）', () => {
  const existing = [
    { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' },
    { id: 'task:first-entry', type: 'task', task: 'first-entry', amount: 5, at: '' }
  ];
  const result = Core.applyTaskCompletions(existing, richEntries(), '2026-12-08T10:00:00.000Z');
  assert.equal(result.status, 'ok');
  assert.deepEqual(
    result.completed.map((item) => item.id),
    ['entries-10', 'days-3', 'categories-3', 'notes-5', 'moods-5'],
    '已记录的 first-entry 不重复发'
  );
  assert.equal(result.events.length, existing.length + 5);
  assert.equal(Core.pointsBalance(result.events), 65);
});

test('tasksProgress 封顶在目标值，已完成任务显示满进度（T7）', () => {
  const progress = Core.tasksProgress([makeEntry('a', '2026-12-01', '餐饮', '')], []);
  assert.deepEqual(
    progress.map((task) => [task.id, task.current, task.target, task.done]),
    [
      ['first-entry', 1, 1, false],
      ['entries-10', 1, 10, false],
      ['entries-50', 1, 50, false],
      ['entries-100', 1, 100, false],
      ['days-3', 1, 3, false],
      ['streak-7', 1, 7, false],
      ['categories-3', 1, 3, false],
      ['categories-5', 1, 5, false],
      ['notes-5', 0, 5, false],
      ['moods-5', 0, 5, false]
    ]
  );

  const awarded = [{ id: 'task:first-entry', type: 'task', task: 'first-entry', amount: 5, at: '' }];
  const doneProgress = Core.tasksProgress([], awarded);
  const firstTask = doneProgress.find((task) => task.id === 'first-entry');
  assert.deepEqual(firstTask, { id: 'first-entry', points: 5, target: 1, current: 1, done: true });

  const capped = Core.tasksProgress(richEntries(), []);
  assert.equal(capped.find((task) => task.id === 'entries-10').current, 10, '进度不超过目标');
  assert.equal(capped.find((task) => task.id === 'entries-50').current, 10);
});

test('任务事件可保存读取，金额与 id 防伪（T8）', () => {
  const event = {
    id: 'task:first-entry',
    type: 'task',
    task: 'first-entry',
    amount: 5,
    at: '2026-12-08T10:00:00.000Z'
  };
  assert.deepEqual(Core.sanitizePointsEvent(event), event);

  const storage = makeStorage();
  assert.equal(Core.savePoints(storage, [event]), true);
  assert.equal(storage.getItem(Core.POINTS_STORAGE_KEY), JSON.stringify({ version: 1, events: [event] }));
  assert.deepEqual(Core.loadPoints(storage), { events: [event], issue: null });

  assert.equal(
    Core.sanitizePointsEvent({ ...event, id: 'task:first-entry-forged', amount: 50 }),
    null,
    '超额奖励被丢弃'
  );
  assert.equal(Core.sanitizePointsEvent({ ...event, amount: 10 }), null, '少于固定积分也被丢弃');
  assert.equal(Core.sanitizePointsEvent({ ...event, task: 'unknown-task' }), null);
  assert.equal(Core.sanitizePointsEvent({ ...event, task: undefined }), null);
  assert.equal(Core.sanitizePointsEvent({ ...event, amount: '5' }), null);
});

test('清洗任务日志：重复 id 去重，余额含任务积分（T9）', () => {
  const checkin = { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' };
  const task = { id: 'task:first-entry', type: 'task', task: 'first-entry', amount: 5, at: '' };
  const clean = Core.sanitizePoints({
    version: 1,
    events: [
      checkin,
      task,
      task,
      { id: 'task:notes-5', type: 'task', task: 'notes-5', amount: 99, at: '' },
      { id: 'task:unknown', type: 'task', task: 'nope', amount: 5, at: '' }
    ]
  });
  assert.deepEqual(clean, { events: [checkin, task], issue: null });
  assert.equal(Core.pointsBalance(clean.events), 15);
});

test('任务辅助函数按 id 工作（T10）', () => {
  assert.equal(Core.taskEventId('first-entry'), 'task:first-entry');
  assert.deepEqual(Core.taskInfo('first-entry'), {
    id: 'first-entry',
    points: 5,
    metric: 'count',
    target: 1
  });
  assert.equal(Core.taskInfo('nope'), null);
  assert.equal(Core.isTaskDone([], 'first-entry'), false);
  assert.equal(Core.isTaskDone(null, 'first-entry'), false);
  assert.equal(
    Core.isTaskDone([{ id: 'task:first-entry', type: 'task', task: 'first-entry', amount: 5, at: '' }], 'first-entry'),
    true
  );
  assert.equal(
    Core.isTaskDone([{ id: 'task:first-entry', type: 'task', task: 'first-entry', amount: 5, at: '' }], 'entries-10'),
    false
  );
});

test('任务文案中英齐备且占位符可用（T11）', () => {
  assert.equal(Core.t('zh', 'tabs.tasks'), '任务');
  assert.equal(Core.t('en', 'tabs.tasks'), 'Tasks');
  assert.equal(Core.t('zh', 'settings.tasksHint'), '完成任务自动获得积分，每个任务只奖励一次。');
  assert.equal(Core.t('en', 'settings.tasksHint'), 'Tasks award points automatically when complete; each task rewards once.');
  assert.equal(Core.t('zh', 'tasks.reward', { points: 10 }), '+10 积分');
  assert.equal(Core.t('en', 'tasks.reward', { points: 10 }), '+10 points');
  assert.equal(Core.t('zh', 'tasks.done'), '已完成');
  assert.equal(Core.t('en', 'tasks.done'), 'Done');
  assert.equal(Core.t('zh', 'toast.taskDone', { name: '第一笔账', points: 5 }), '任务完成：第一笔账，+5 积分');
  assert.equal(Core.t('en', 'toast.taskDone', { name: 'First entry', points: 5 }), 'Task complete: First entry, +5 points');
  assert.equal(Core.t('zh', 'toast.tasksDone', { count: 2, points: 15 }), '完成任务 2 个，+15 积分');
  assert.equal(Core.t('en', 'toast.tasksDone', { count: 2, points: 15 }), '2 tasks complete, +15 points');

  for (const def of Core.TASK_DEFS) {
    assert.notEqual(Core.t('zh', 'task.' + def.id + '.name'), 'task.' + def.id + '.name', def.id + ' 中文名缺失');
    assert.notEqual(Core.t('zh', 'task.' + def.id + '.desc'), 'task.' + def.id + '.desc', def.id + ' 中文描述缺失');
    assert.notEqual(Core.t('en', 'task.' + def.id + '.name'), 'task.' + def.id + '.name', def.id + ' 英文名缺失');
    assert.notEqual(Core.t('en', 'task.' + def.id + '.desc'), 'task.' + def.id + '.desc', def.id + ' 英文描述缺失');
    assert.equal(/[一-鿿]/.test(Core.t('en', 'task.' + def.id + '.name')), false, def.id + ' 英文名含中文');
    assert.equal(/[一-鿿]/.test(Core.t('en', 'task.' + def.id + '.desc')), false, def.id + ' 英文描述含中文');
  }
});
