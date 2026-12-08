'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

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

const CATEGORIES = ['餐饮', '交通', '购物', '住房', '娱乐', '其他'];

let nextId = 0;

function entry(overrides) {
  nextId += 1;
  return Object.assign(
    {
      id: 'task-entry-' + nextId,
      amount: 100,
      category: '餐饮',
      date: '2026-12-01',
      note: ''
    },
    overrides
  );
}

function entries(count, overrides) {
  const list = [];
  for (let i = 0; i < count; i += 1) {
    list.push(entry(overrides));
  }
  return list;
}

function statusOf(statuses, id) {
  return statuses.find((item) => item.id === id);
}

function checkinEvent(date) {
  return { id: 'checkin:' + date, type: 'checkin', amount: 10, at: '' };
}

test('任务注册表固定 10 项，id 唯一、奖励与规格一致', () => {
  assert.equal(Core.TASKS.length, 10);
  assert.deepEqual(Core.TASK_VALUES, [
    'entry-10',
    'entry-50',
    'entry-100',
    'mood-10',
    'weather-10',
    'place-10',
    'checkin-7',
    'category-all',
    'bookkeeper-2',
    'weekend'
  ]);
  const rewards = {};
  Core.TASKS.forEach((task) => {
    rewards[task.id] = task.reward;
  });
  assert.deepEqual(rewards, {
    'entry-10': 10,
    'entry-50': 30,
    'entry-100': 60,
    'mood-10': 15,
    'weather-10': 15,
    'place-10': 15,
    'checkin-7': 30,
    'category-all': 20,
    'bookkeeper-2': 10,
    weekend: 10
  });
  assert.equal(Core.taskInfo('entry-10').id, 'entry-10');
  assert.equal(Core.taskInfo('missing'), null);
  assert.equal(Core.taskInfo(''), null);
  assert.equal(Core.taskEventId('entry-10'), 'task:entry-10');
});

test('记账笔数任务：差 1 笔不完成，刚好达标即完成', () => {
  let status = statusOf(Core.taskStatus(entries(9), CATEGORIES, []), 'entry-10');
  assert.equal(status.current, 9);
  assert.equal(status.target, 10);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(10), CATEGORIES, []), 'entry-10');
  assert.equal(status.current, 10);
  assert.equal(status.complete, true);

  assert.equal(statusOf(Core.taskStatus(entries(49), CATEGORIES, []), 'entry-50').complete, false);
  assert.equal(statusOf(Core.taskStatus(entries(50), CATEGORIES, []), 'entry-50').complete, true);
  assert.equal(statusOf(Core.taskStatus(entries(99), CATEGORIES, []), 'entry-100').complete, false);
  assert.equal(statusOf(Core.taskStatus(entries(100), CATEGORIES, []), 'entry-100').complete, true);
});

test('心情、天气、地点任务只统计有效值，差 1 笔不完成', () => {
  const nineMoods = entries(9, { mood: 'happy' });
  nineMoods.push(entry({ mood: 'nope' }));
  let status = statusOf(Core.taskStatus(nineMoods, CATEGORIES, []), 'mood-10');
  assert.equal(status.current, 9);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(10, { mood: 'calm' }), CATEGORIES, []), 'mood-10');
  assert.equal(status.current, 10);
  assert.equal(status.complete, true);

  const nineWeathers = entries(9, { weather: 'sunny' });
  nineWeathers.push(entry({ weather: 'SUNNY' }));
  status = statusOf(Core.taskStatus(nineWeathers, CATEGORIES, []), 'weather-10');
  assert.equal(status.current, 9);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(10, { weather: 'rain' }), CATEGORIES, []), 'weather-10');
  assert.equal(status.complete, true);

  const ninePlaces = entries(9, { place: '公司' });
  ninePlaces.push(entry({ place: '   ' }));
  status = statusOf(Core.taskStatus(ninePlaces, CATEGORIES, []), 'place-10');
  assert.equal(status.current, 9);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(10, { place: '地铁站' }), CATEGORIES, []), 'place-10');
  assert.equal(status.complete, true);
});

test('最长连续签到从积分日志推导：6 天不完成、7 天完成，断档重新计数', () => {
  const sixDays = [
    '2026-12-01',
    '2026-12-02',
    '2026-12-03',
    '2026-12-04',
    '2026-12-05',
    '2026-12-06'
  ].map(checkinEvent);
  assert.equal(Core.longestCheckInStreak(sixDays), 6);
  assert.equal(statusOf(Core.taskStatus([], CATEGORIES, sixDays), 'checkin-7').complete, false);

  const sevenDays = sixDays.concat([checkinEvent('2026-12-07')]);
  assert.equal(Core.longestCheckInStreak(sevenDays), 7);
  const status = statusOf(Core.taskStatus([], CATEGORIES, sevenDays), 'checkin-7');
  assert.equal(status.current, 7);
  assert.equal(status.complete, true);

  const split = [
    checkinEvent('2026-12-01'),
    checkinEvent('2026-12-02'),
    checkinEvent('2026-12-03'),
    checkinEvent('2026-12-06'),
    checkinEvent('2026-12-07'),
    checkinEvent('2026-12-08')
  ];
  assert.equal(Core.longestCheckInStreak(split), 3);
  assert.equal(statusOf(Core.taskStatus([], CATEGORIES, split), 'checkin-7').complete, false);

  const junk = [{ id: 'checkin:nope', type: 'checkin', amount: 10, at: '' }, checkinEvent('2026-12-08')];
  assert.equal(Core.longestCheckInStreak(junk), 1);
});

test('分类全勤：当前每个分类至少一笔，重复记同一分类不能凑数', () => {
  const five = CATEGORIES.slice(0, 5).map((category) => entry({ category }));
  let status = statusOf(Core.taskStatus(five, CATEGORIES, []), 'category-all');
  assert.equal(status.current, 5);
  assert.equal(status.target, 6);
  assert.equal(status.complete, false);

  five.push(entry({ category: '其他' }));
  status = statusOf(Core.taskStatus(five, CATEGORIES, []), 'category-all');
  assert.equal(status.current, 6);
  assert.equal(status.complete, true);

  status = statusOf(Core.taskStatus(entries(20, { category: '餐饮' }), CATEGORIES, []), 'category-all');
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus([], CATEGORIES, []), 'category-all');
  assert.equal(status.target, 6);
  assert.equal(status.complete, false);
  assert.equal(statusOf(Core.taskStatus([], [], []), 'category-all').complete, false);
});

test('双人账本：至少 2 个不同记账人各有记录，空白名不算', () => {
  let status = statusOf(Core.taskStatus(entries(10, { bookkeeper: '我' }), CATEGORIES, []), 'bookkeeper-2');
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);

  const two = entries(5, { bookkeeper: '我' }).concat(entries(5, { bookkeeper: '小明' }));
  status = statusOf(Core.taskStatus(two, CATEGORIES, []), 'bookkeeper-2');
  assert.equal(status.current, 2);
  assert.equal(status.complete, true);

  const blanks = entries(3, { bookkeeper: '   ' }).concat(entries(3, { bookkeeper: '我' }));
  status = statusOf(Core.taskStatus(blanks, CATEGORIES, []), 'bookkeeper-2');
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);
});

test('周末记账：周六与周日各一笔才完成', () => {
  let status = statusOf(Core.taskStatus([entry({ date: '2026-12-05' })], CATEGORIES, []), 'weekend');
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);

  status = statusOf(
    Core.taskStatus([entry({ date: '2026-12-05' }), entry({ date: '2026-12-06' })], CATEGORIES, []),
    'weekend'
  );
  assert.equal(status.current, 2);
  assert.equal(status.complete, true);

  status = statusOf(Core.taskStatus([entry({ date: '2026-12-02' })], CATEGORIES, []), 'weekend');
  assert.equal(status.current, 0);
  assert.equal(status.complete, false);
});

test('任务完成才能领取：事件形状固定、余额增加、重复领取不追加', () => {
  const ten = entries(10);
  const locked = Core.claimTask(entries(9), CATEGORIES, [], 'entry-10', '2026-12-08T00:00:00Z');
  assert.equal(locked.status, 'locked');
  assert.equal(locked.events.length, 0);

  const first = Core.claimTask(ten, CATEGORIES, [], 'entry-10', '2026-12-08T00:00:00Z');
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.event, {
    id: 'task:entry-10',
    type: 'task',
    task: 'entry-10',
    amount: 10,
    at: '2026-12-08T00:00:00Z'
  });
  assert.equal(Core.pointsBalance(first.events), 10);

  const again = Core.claimTask(ten, CATEGORIES, first.events, 'entry-10', '2026-12-09T00:00:00Z');
  assert.equal(again.status, 'claimed');
  assert.deepEqual(again.events, first.events);
  assert.equal(Core.pointsBalance(again.events), 10);

  const status = statusOf(Core.taskStatus(ten, CATEGORIES, first.events), 'entry-10');
  assert.equal(status.claimed, true);

  assert.equal(Core.claimTask(ten, CATEGORIES, [], 'missing', '').status, 'invalid');
});

test('积分清洗接受合法 task 事件，逐条丢弃未知任务、金额不符与重复 id', () => {
  const stored = {
    version: 1,
    events: [
      { id: 'task:entry-10', type: 'task', task: 'entry-10', amount: 10, at: '' },
      { id: 'task:entry-10', type: 'task', task: 'entry-10', amount: 10, at: '' },
      { id: '', type: 'task', task: 'entry-10', amount: 10, at: '' },
      { id: 'task:unknown', type: 'task', task: 'missing', amount: 10, at: '' },
      { id: 'task:wrong-amount', type: 'task', task: 'entry-50', amount: 10, at: '' },
      { id: 'task:no-task', type: 'task', amount: 10, at: '' },
      { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' }
    ]
  };
  const clean = Core.sanitizePoints(stored);
  assert.equal(clean.issue, null);
  assert.deepEqual(clean.events, [
    { id: 'task:entry-10', type: 'task', task: 'entry-10', amount: 10, at: '' },
    { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' }
  ]);
  assert.equal(Core.pointsBalance(clean.events), 20);

  const storage = makeStorage();
  assert.equal(Core.savePoints(storage, clean.events), true);
  assert.deepEqual(Core.loadPoints(storage), { events: clean.events, issue: null });
  assert.equal(Core.loadPoints(storage).events[0].task, 'entry-10');
});

test('task 事件不改写账本，也不影响签到与皮肤语义', () => {
  const ten = entries(10);
  const before = JSON.stringify(ten);
  const claimed = Core.claimTask(ten, CATEGORIES, [], 'entry-10', '');
  assert.equal(JSON.stringify(ten), before);
  assert.deepEqual(Core.ownedSkins(claimed.events), ['ink']);
  assert.equal(Core.checkInStreak(claimed.events, '2026-12-08'), 0);
});

test('10 个任务的中英文案齐备，领取提示带奖励数字', () => {
  ['zh', 'en'].forEach((lang) => {
    Core.TASKS.forEach((task) => {
      assert.equal(typeof Core.MESSAGES[lang]['task.' + task.id + '.name'], 'string');
      assert.equal(typeof Core.MESSAGES[lang]['task.' + task.id + '.description'], 'string');
      assert.ok(Core.t(lang, 'task.' + task.id + '.name').length > 0);
      assert.ok(Core.t(lang, 'task.' + task.id + '.description').length > 0);
      assert.ok(Core.t(lang, 'tasks.claim', { points: task.reward }).indexOf(String(task.reward)) >= 0);
    });
    assert.equal(typeof Core.MESSAGES[lang]['tasks.progress'], 'string');
    assert.equal(typeof Core.MESSAGES[lang]['tasks.status.claimed'], 'string');
  });
});
