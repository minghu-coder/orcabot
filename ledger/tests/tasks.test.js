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

test('任务注册表固定 33 项，既有 28 项顺序与奖励不变', () => {
  assert.equal(Core.TASKS.length, 33);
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
    'weekend',
    'note-10',
    'big-100',
    'day-3',
    'month-30',
    'days-30',
    'mood-all',
    'weather-all',
    'category-20',
    'checkin-30',
    'shop-1',
    'checkin-100',
    'place-kinds-10',
    'streak-14',
    'weekday-all',
    'year-100',
    'streak-entries-7',
    'bookkeeper-3',
    'day-5',
    'checkin-3',
    'checkin-21',
    'checkin-50',
    'checkin-month-20',
    'checkin-weekend'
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
    weekend: 10,
    'note-10': 15,
    'big-100': 10,
    'day-3': 10,
    'month-30': 30,
    'days-30': 30,
    'mood-all': 20,
    'weather-all': 20,
    'category-20': 20,
    'checkin-30': 30,
    'shop-1': 15,
    'checkin-100': 60,
    'place-kinds-10': 25,
    'streak-14': 60,
    'weekday-all': 20,
    'year-100': 60,
    'streak-entries-7': 30,
    'bookkeeper-3': 20,
    'day-5': 20,
    'checkin-3': 10,
    'checkin-21': 80,
    'checkin-50': 40,
    'checkin-month-20': 30,
    'checkin-weekend': 15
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

test('备注习惯：带非空备注 9 笔不完成、10 笔完成，空白备注不算', () => {
  const nine = entries(9, { note: '午饭' });
  nine.push(entry({ note: '   ' }));
  let status = statusOf(Core.taskStatus(nine, CATEGORIES, []), 'note-10');
  assert.equal(status.current, 9);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(10, { note: '地铁' }), CATEGORIES, []), 'note-10');
  assert.equal(status.current, 10);
  assert.equal(status.complete, true);
});

test('一掷百金：9999 分不完成、10000 分完成，币种不影响判定', () => {
  let status = statusOf(Core.taskStatus([entry({ amount: 9999 })], CATEGORIES, []), 'big-100');
  assert.equal(status.current, 0);
  assert.equal(status.target, 1);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus([entry({ amount: 10000 })], CATEGORIES, []), 'big-100');
  assert.equal(status.current, 1);
  assert.equal(status.complete, true);

  status = statusOf(
    Core.taskStatus([entry({ amount: 10000, currency: 'JPY' })], CATEGORIES, []),
    'big-100'
  );
  assert.equal(status.complete, true);
});

test('忙碌一天：同一天 2 笔不完成、3 笔完成，跨天合计不算', () => {
  let status = statusOf(
    Core.taskStatus([entry({ date: '2026-12-08' }), entry({ date: '2026-12-08' })], CATEGORIES, []),
    'day-3'
  );
  assert.equal(status.current, 2);
  assert.equal(status.complete, false);

  status = statusOf(
    Core.taskStatus(
      [
        entry({ date: '2026-12-08' }),
        entry({ date: '2026-12-08' }),
        entry({ date: '2026-12-08' })
      ],
      CATEGORIES,
      []
    ),
    'day-3'
  );
  assert.equal(status.current, 3);
  assert.equal(status.complete, true);

  status = statusOf(
    Core.taskStatus(
      [
        entry({ date: '2026-12-08' }),
        entry({ date: '2026-12-09' }),
        entry({ date: '2026-12-10' })
      ],
      CATEGORIES,
      []
    ),
    'day-3'
  );
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);
});

test('月度达人：同一自然月 29 笔不完成、30 笔完成，跨月不合并', () => {
  let status = statusOf(Core.taskStatus(entries(29), CATEGORIES, []), 'month-30');
  assert.equal(status.current, 29);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(30), CATEGORIES, []), 'month-30');
  assert.equal(status.current, 30);
  assert.equal(status.complete, true);

  const split = entries(15, { date: '2026-12-15' }).concat(
    entries(15, { date: '2027-01-15' })
  );
  status = statusOf(Core.taskStatus(split, CATEGORIES, []), 'month-30');
  assert.equal(status.current, 15);
  assert.equal(status.complete, false);
});

test('记账 30 天：不同日期 29 天不完成、30 天完成，重复日期只算一天', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index) * 86400000).toISOString().slice(0, 10);

  const twentyNine = [];
  for (let i = 0; i < 29; i += 1) {
    twentyNine.push(entry({ date: dateAt(i) }));
  }
  twentyNine.push(entry({ date: dateAt(0) }));
  let status = statusOf(Core.taskStatus(twentyNine, CATEGORIES, []), 'days-30');
  assert.equal(status.current, 29);
  assert.equal(status.complete, false);

  const thirty = [];
  for (let i = 0; i < 30; i += 1) {
    thirty.push(entry({ date: dateAt(i) }));
  }
  status = statusOf(Core.taskStatus(thirty, CATEGORIES, []), 'days-30');
  assert.equal(status.current, 30);
  assert.equal(status.complete, true);
});

test('心情全收集：3 种不完成、4 种完成，重复与非法值不算新种类', () => {
  const three = ['happy', 'calm', 'heartache'].map((mood) => entry({ mood }));
  three.push(entry({ mood: 'happy' }));
  three.push(entry({ mood: 'nope' }));
  let status = statusOf(Core.taskStatus(three, CATEGORIES, []), 'mood-all');
  assert.equal(status.current, 3);
  assert.equal(status.complete, false);

  const four = ['happy', 'calm', 'heartache', 'impulsive'].map((mood) => entry({ mood }));
  status = statusOf(Core.taskStatus(four, CATEGORIES, []), 'mood-all');
  assert.equal(status.current, 4);
  assert.equal(status.complete, true);
});

test('天气全收集：4 类不完成、5 类完成', () => {
  const four = ['sunny', 'cloudy', 'overcast', 'rain'].map((weather) => entry({ weather }));
  let status = statusOf(Core.taskStatus(four, CATEGORIES, []), 'weather-all');
  assert.equal(status.current, 4);
  assert.equal(status.complete, false);

  const five = ['sunny', 'cloudy', 'overcast', 'rain', 'snow'].map((weather) =>
    entry({ weather })
  );
  status = statusOf(Core.taskStatus(five, CATEGORIES, []), 'weather-all');
  assert.equal(status.current, 5);
  assert.equal(status.complete, true);
});

test('分类专精：任一当前分类 19 笔不完成、20 笔完成，按当前分类配置匹配', () => {
  let status = statusOf(Core.taskStatus(entries(19, { category: '餐饮' }), CATEGORIES, []), 'category-20');
  assert.equal(status.current, 19);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(20, { category: '餐饮' }), CATEGORIES, []), 'category-20');
  assert.equal(status.current, 20);
  assert.equal(status.complete, true);

  const renamed = entries(20, { category: '吃饭' });
  status = statusOf(Core.taskStatus(renamed, ['吃饭', '交通'], []), 'category-20');
  assert.equal(status.current, 20);
  assert.equal(status.complete, true);

  status = statusOf(Core.taskStatus(entries(20, { category: '餐饮' }), ['吃饭'], []), 'category-20');
  assert.equal(status.current, 0);
  assert.equal(status.complete, false);
});

test('累计签到：不同日期 29 天不完成、30 天完成，不要求连续', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index * 2) * 86400000).toISOString().slice(0, 10);

  const twentyNine = [];
  for (let i = 0; i < 29; i += 1) {
    twentyNine.push(checkinEvent(dateAt(i)));
  }
  twentyNine.push(checkinEvent(dateAt(0)));
  let status = statusOf(Core.taskStatus([], CATEGORIES, twentyNine), 'checkin-30');
  assert.equal(status.current, 29);
  assert.equal(status.complete, false);

  const thirty = [];
  for (let i = 0; i < 30; i += 1) {
    thirty.push(checkinEvent(dateAt(i)));
  }
  status = statusOf(Core.taskStatus([], CATEGORIES, thirty), 'checkin-30');
  assert.equal(status.current, 30);
  assert.equal(Core.longestCheckInStreak(thirty), 1);
  assert.equal(status.complete, true);
});

test('皮肤收藏家：没有 spend 事件不完成，兑换 1 个付费皮肤即完成', () => {
  const checkin = checkinEvent('2026-12-08');
  let status = statusOf(Core.taskStatus([], CATEGORIES, [checkin]), 'shop-1');
  assert.equal(status.current, 0);
  assert.equal(status.complete, false);

  const spend = { id: 'unlock:paper', type: 'spend', skin: 'paper', amount: -100, at: '' };
  status = statusOf(Core.taskStatus([], CATEGORIES, [checkin, spend]), 'shop-1');
  assert.equal(status.current, 1);
  assert.equal(status.complete, true);
});

test('百日签到：99 个不同日期不完成、100 个完成，不要求连续', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index * 2) * 86400000).toISOString().slice(0, 10);

  const ninetyNine = [];
  for (let i = 0; i < 99; i += 1) {
    ninetyNine.push(checkinEvent(dateAt(i)));
  }
  ninetyNine.push(checkinEvent(dateAt(0)));
  let status = statusOf(Core.taskStatus([], CATEGORIES, ninetyNine), 'checkin-100');
  assert.equal(status.current, 99);
  assert.equal(status.complete, false);

  const hundred = [];
  for (let i = 0; i < 100; i += 1) {
    hundred.push(checkinEvent(dateAt(i)));
  }
  status = statusOf(Core.taskStatus([], CATEGORIES, hundred), 'checkin-100');
  assert.equal(status.current, 100);
  assert.equal(Core.longestCheckInStreak(hundred), 1);
  assert.equal(status.complete, true);
});

test('走遍十地：9 个不同地点不完成、10 个完成，空白/超长/保留名不计', () => {
  const nine = [];
  for (let i = 0; i < 9; i += 1) {
    nine.push(entry({ place: '地点' + i }));
  }
  nine.push(entry({ place: '地点0' }));
  nine.push(entry({ place: '   ' }));
  nine.push(entry({ place: '未记录' }));
  nine.push(entry({ place: '__unrecorded__' }));
  nine.push(entry({ place: 'x'.repeat(21) }));
  let status = statusOf(Core.taskStatus(nine, CATEGORIES, []), 'place-kinds-10');
  assert.equal(status.current, 9);
  assert.equal(status.complete, false);

  const ten = nine.concat([entry({ place: '地点9' })]);
  status = statusOf(Core.taskStatus(ten, CATEGORIES, []), 'place-kinds-10');
  assert.equal(status.current, 10);
  assert.equal(status.complete, true);
});

test('签到半月：连续 13 天不完成、14 天完成，断档只取最长', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index) * 86400000).toISOString().slice(0, 10);

  const thirteen = [];
  for (let i = 0; i < 13; i += 1) {
    thirteen.push(checkinEvent(dateAt(i)));
  }
  let status = statusOf(Core.taskStatus([], CATEGORIES, thirteen), 'streak-14');
  assert.equal(status.current, 13);
  assert.equal(status.complete, false);

  const fourteen = thirteen.concat([checkinEvent(dateAt(13))]);
  status = statusOf(Core.taskStatus([], CATEGORIES, fourteen), 'streak-14');
  assert.equal(status.current, 14);
  assert.equal(status.complete, true);

  const broken = [];
  for (let i = 0; i < 7; i += 1) {
    broken.push(checkinEvent(dateAt(i)));
  }
  for (let i = 9; i < 16; i += 1) {
    broken.push(checkinEvent(dateAt(i)));
  }
  status = statusOf(Core.taskStatus([], CATEGORIES, broken), 'streak-14');
  assert.equal(status.current, 7);
  assert.equal(status.complete, false);
});

test('新增任务 checkin-100 的领取幂等与 task 事件清洗生效', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const events = [];
  for (let i = 0; i < 100; i += 1) {
    const date = new Date((start + i * 2) * 86400000).toISOString().slice(0, 10);
    events.push(checkinEvent(date));
  }
  const first = Core.claimTask([], CATEGORIES, events, 'checkin-100', '');
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.event, {
    id: 'task:checkin-100',
    type: 'task',
    task: 'checkin-100',
    amount: 60,
    at: ''
  });
  assert.equal(Core.pointsBalance(first.events), 1060);
  const again = Core.claimTask([], CATEGORIES, first.events, 'checkin-100', '');
  assert.equal(again.status, 'claimed');
  assert.deepEqual(again.events, first.events);

  const clean = Core.sanitizePoints({
    version: 1,
    events: [
      first.event,
      first.event,
      { id: 'task:day-5', type: 'task', task: 'day-5', amount: 20, at: '' },
      { id: 'task:day-bad', type: 'task', task: 'day-5', amount: 10, at: '' },
      { id: 'task:place-kinds-10', type: 'task', task: 'place-kinds-10', amount: 25, at: '' }
    ]
  });
  assert.deepEqual(
    clean.events.map((event) => event.id + ':' + event.amount),
    ['task:checkin-100:60', 'task:day-5:20', 'task:place-kinds-10:25']
  );
});

test('工作日全勤：4 个工作日不完成、5 个完成，周末不算', () => {
  const four = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08'].map((date) =>
    entry({ date })
  );
  four.push(entry({ date: '2026-01-10' }));
  four.push(entry({ date: '2026-01-11' }));
  let status = statusOf(Core.taskStatus(four, CATEGORIES, []), 'weekday-all');
  assert.equal(status.current, 4);
  assert.equal(status.complete, false);

  const five = four.concat([entry({ date: '2026-01-09' })]);
  status = statusOf(Core.taskStatus(five, CATEGORIES, []), 'weekday-all');
  assert.equal(status.current, 5);
  assert.equal(status.complete, true);
});

test('年度冲刺：同年 99 笔不完成、100 笔完成，跨年不合并', () => {
  let status = statusOf(Core.taskStatus(entries(99), CATEGORIES, []), 'year-100');
  assert.equal(status.current, 99);
  assert.equal(status.complete, false);

  status = statusOf(Core.taskStatus(entries(100), CATEGORIES, []), 'year-100');
  assert.equal(status.current, 100);
  assert.equal(status.complete, true);

  const split = entries(60, { date: '2025-06-01' }).concat(
    entries(60, { date: '2026-06-01' })
  );
  status = statusOf(Core.taskStatus(split, CATEGORIES, []), 'year-100');
  assert.equal(status.current, 60);
  assert.equal(status.complete, false);

  const crossMonth = entries(50, { date: '2026-01-15' }).concat(
    entries(50, { date: '2026-02-15' })
  );
  status = statusOf(Core.taskStatus(crossMonth, CATEGORIES, []), 'year-100');
  assert.equal(status.current, 100);
  assert.equal(status.complete, true);
});

test('记账连击：连续 6 天不完成、7 天完成，断档重计', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index) * 86400000).toISOString().slice(0, 10);

  const six = [];
  for (let i = 0; i < 6; i += 1) {
    six.push(entry({ date: dateAt(i) }));
  }
  six.push(entry({ date: dateAt(0) }));
  let status = statusOf(Core.taskStatus(six, CATEGORIES, []), 'streak-entries-7');
  assert.equal(status.current, 6);
  assert.equal(status.complete, false);

  const seven = six.concat([entry({ date: dateAt(6) })]);
  status = statusOf(Core.taskStatus(seven, CATEGORIES, []), 'streak-entries-7');
  assert.equal(status.current, 7);
  assert.equal(status.complete, true);

  const broken = [];
  for (let i = 0; i < 3; i += 1) {
    broken.push(entry({ date: dateAt(i) }));
  }
  for (let i = 5; i < 9; i += 1) {
    broken.push(entry({ date: dateAt(i) }));
  }
  status = statusOf(Core.taskStatus(broken, CATEGORIES, []), 'streak-entries-7');
  assert.equal(status.current, 4);
  assert.equal(status.complete, false);
});

test('三人账本：2 个记账人不完成、3 个完成', () => {
  const two = entries(5, { bookkeeper: '我' }).concat(entries(5, { bookkeeper: '小明' }));
  let status = statusOf(Core.taskStatus(two, CATEGORIES, []), 'bookkeeper-3');
  assert.equal(status.current, 2);
  assert.equal(status.complete, false);

  const three = two.concat(entries(5, { bookkeeper: '小红' }));
  status = statusOf(Core.taskStatus(three, CATEGORIES, []), 'bookkeeper-3');
  assert.equal(status.current, 3);
  assert.equal(status.complete, true);
});

test('单日五笔：同一天 4 笔不完成、5 笔完成，跨天不合并', () => {
  const four = entries(4, { date: '2026-12-08' });
  let status = statusOf(Core.taskStatus(four, CATEGORIES, []), 'day-5');
  assert.equal(status.current, 4);
  assert.equal(status.complete, false);

  const five = four.concat([entry({ date: '2026-12-08' })]);
  status = statusOf(Core.taskStatus(five, CATEGORIES, []), 'day-5');
  assert.equal(status.current, 5);
  assert.equal(status.complete, true);

  const start = Date.UTC(2026, 0, 1) / 86400000;
  const spread = [];
  for (let i = 0; i < 5; i += 1) {
    const date = new Date((start + i) * 86400000).toISOString().slice(0, 10);
    spread.push(entry({ date }));
  }
  status = statusOf(Core.taskStatus(spread, CATEGORIES, []), 'day-5');
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);
});

test('签到起步：连续 2 天不完成、3 天完成', () => {
  const two = ['2026-12-01', '2026-12-02'].map(checkinEvent);
  let status = statusOf(Core.taskStatus([], CATEGORIES, two), 'checkin-3');
  assert.equal(status.current, 2);
  assert.equal(status.complete, false);

  const three = two.concat([checkinEvent('2026-12-03')]);
  status = statusOf(Core.taskStatus([], CATEGORIES, three), 'checkin-3');
  assert.equal(status.current, 3);
  assert.equal(status.complete, true);
});

test('三周坚持：连续 20 天不完成、21 天完成', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index) * 86400000).toISOString().slice(0, 10);

  const twenty = [];
  for (let i = 0; i < 20; i += 1) {
    twenty.push(checkinEvent(dateAt(i)));
  }
  let status = statusOf(Core.taskStatus([], CATEGORIES, twenty), 'checkin-21');
  assert.equal(status.current, 20);
  assert.equal(status.complete, false);

  const twentyOne = twenty.concat([checkinEvent(dateAt(20))]);
  status = statusOf(Core.taskStatus([], CATEGORIES, twentyOne), 'checkin-21');
  assert.equal(status.current, 21);
  assert.equal(status.complete, true);
});

test('累计签到 50 天：49 个不同日期不完成、50 个完成，不要求连续', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000;
  const dateAt = (index) => new Date((start + index * 2) * 86400000).toISOString().slice(0, 10);

  const fortyNine = [];
  for (let i = 0; i < 49; i += 1) {
    fortyNine.push(checkinEvent(dateAt(i)));
  }
  fortyNine.push(checkinEvent(dateAt(0)));
  let status = statusOf(Core.taskStatus([], CATEGORIES, fortyNine), 'checkin-50');
  assert.equal(status.current, 49);
  assert.equal(status.complete, false);

  const fifty = [];
  for (let i = 0; i < 50; i += 1) {
    fifty.push(checkinEvent(dateAt(i)));
  }
  status = statusOf(Core.taskStatus([], CATEGORIES, fifty), 'checkin-50');
  assert.equal(status.current, 50);
  assert.equal(Core.longestCheckInStreak(fifty), 1);
  assert.equal(status.complete, true);
});

test('月度全勤：同月 19 天不完成、20 天完成，跨月不合并', () => {
  const nineteen = [];
  for (let day = 1; day <= 19; day += 1) {
    nineteen.push(checkinEvent('2026-01-' + String(day).padStart(2, '0')));
  }
  let status = statusOf(Core.taskStatus([], CATEGORIES, nineteen), 'checkin-month-20');
  assert.equal(status.current, 19);
  assert.equal(status.complete, false);

  const twenty = nineteen.concat([checkinEvent('2026-01-20')]);
  status = statusOf(Core.taskStatus([], CATEGORIES, twenty), 'checkin-month-20');
  assert.equal(status.current, 20);
  assert.equal(status.complete, true);

  const split = [];
  for (let day = 1; day <= 10; day += 1) {
    split.push(checkinEvent('2026-01-' + String(day).padStart(2, '0')));
    split.push(checkinEvent('2026-02-' + String(day).padStart(2, '0')));
  }
  status = statusOf(Core.taskStatus([], CATEGORIES, split), 'checkin-month-20');
  assert.equal(status.current, 10);
  assert.equal(status.complete, false);
});

test('周末签到：只签到周六不完成，周六与周日都签到完成', () => {
  let status = statusOf(
    Core.taskStatus([], CATEGORIES, [checkinEvent('2026-12-05')]),
    'checkin-weekend'
  );
  assert.equal(status.current, 1);
  assert.equal(status.complete, false);

  status = statusOf(
    Core.taskStatus([], CATEGORIES, [
      checkinEvent('2026-12-05'),
      checkinEvent('2026-12-06')
    ]),
    'checkin-weekend'
  );
  assert.equal(status.current, 2);
  assert.equal(status.complete, true);
});

test('单日五笔领取幂等：同一天 5 笔领取 +20，重复领取不追加', () => {
  const five = entries(5, { date: '2026-12-08' });
  const first = Core.claimTask(five, CATEGORIES, [], 'day-5', '2026-12-08T00:00:00.000Z');
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.event, {
    id: 'task:day-5',
    type: 'task',
    task: 'day-5',
    amount: 20,
    at: '2026-12-08T00:00:00.000Z'
  });
  assert.equal(Core.pointsBalance(first.events), 20);

  const again = Core.claimTask(five, CATEGORIES, first.events, 'day-5', '2026-12-09T00:00:00.000Z');
  assert.equal(again.status, 'claimed');
  assert.deepEqual(again.events, first.events);
  assert.equal(Core.pointsBalance(again.events), 20);
});

test('新增任务 weekday-all 的领取幂等与 task 事件清洗生效', () => {
  const week = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09'].map(
    (date) => entry({ date })
  );
  const first = Core.claimTask(week, CATEGORIES, [], 'weekday-all', '');
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.event, {
    id: 'task:weekday-all',
    type: 'task',
    task: 'weekday-all',
    amount: 20,
    at: ''
  });
  assert.equal(Core.pointsBalance(first.events), 20);
  assert.equal(Core.claimTask(week, CATEGORIES, first.events, 'weekday-all', '').status, 'claimed');

  const clean = Core.sanitizePoints({
    version: 1,
    events: [
      first.event,
      first.event,
      { id: 'task:year-100', type: 'task', task: 'year-100', amount: 60, at: '' },
      { id: 'task:year-bad', type: 'task', task: 'year-100', amount: 30, at: '' },
      { id: 'task:day-5', type: 'task', task: 'day-5', amount: 20, at: '' }
    ]
  });
  assert.deepEqual(
    clean.events.map((event) => event.id + ':' + event.amount),
    ['task:weekday-all:20', 'task:year-100:60', 'task:day-5:20']
  );
});

test('新任务的领取幂等与 task 事件清洗同样生效', () => {
  const noted = entries(10, { note: 'n' });
  const first = Core.claimTask(noted, CATEGORIES, [], 'note-10', '');
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.event, {
    id: 'task:note-10',
    type: 'task',
    task: 'note-10',
    amount: 15,
    at: ''
  });
  assert.equal(Core.pointsBalance(first.events), 15);
  const again = Core.claimTask(noted, CATEGORIES, first.events, 'note-10', '');
  assert.equal(again.status, 'claimed');
  assert.deepEqual(again.events, first.events);

  const clean = Core.sanitizePoints({
    version: 1,
    events: [
      { id: 'task:note-10', type: 'task', task: 'note-10', amount: 15, at: '' },
      { id: 'task:note-10', type: 'task', task: 'note-10', amount: 15, at: '' },
      { id: 'task:shop-1', type: 'task', task: 'shop-1', amount: 15, at: '' },
      { id: 'task:shop-1-bad', type: 'task', task: 'shop-1', amount: 10, at: '' },
      { id: 'task:big-100', type: 'task', task: 'big-100', amount: 10, at: '' }
    ]
  });
  assert.deepEqual(
    clean.events.map((event) => event.id + ':' + event.amount),
    ['task:note-10:15', 'task:shop-1:15', 'task:big-100:10']
  );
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

test('33 个任务的中英文案齐备，领取提示带奖励数字', () => {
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
