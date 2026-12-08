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

const TODAY = '2026-12-08';
const AT = '2026-12-08T09:00:00.000Z';
const CHECKIN = { id: 'checkin:2026-12-08', type: 'checkin', amount: 100, at: '' };
const COINS_2 = { id: 'dungeon:2026-12-08', type: 'dungeon', segment: 'coins-2', amount: 0, coins: 2, at: AT };

function spinWith(value) {
  return Core.spinDungeonWheel([], TODAY, AT, () => value);
}

test('轮盘注册表固定 6 个扇区：id 唯一、恰好一种货币、数值固定', () => {
  assert.equal(Core.DUNGEON_WHEEL.length, 6);
  assert.deepEqual(
    Core.DUNGEON_WHEEL.map((segment) => segment.id),
    ['points-5', 'coins-1', 'points-10', 'coins-2', 'points-20', 'coins-5']
  );
  assert.deepEqual(
    Core.DUNGEON_WHEEL.map((segment) => [segment.points, segment.coins]),
    [
      [5, 0],
      [0, 1],
      [10, 0],
      [0, 2],
      [20, 0],
      [0, 5]
    ]
  );
  Core.DUNGEON_WHEEL.forEach((segment) => {
    assert.equal(Core.dungeonSegment(segment.id), segment, segment.id + ' 必须可按 id 查到同一对象');
    assert.ok(
      (segment.points > 0 && segment.coins === 0) || (segment.coins > 0 && segment.points === 0),
      segment.id + ' 只能掉一种货币'
    );
    assert.ok(Number.isInteger(segment.points) && Number.isInteger(segment.coins));
  });
  assert.equal(Core.dungeonSegment('points-4'), null);
  assert.equal(Core.dungeonSegment(''), null);
  assert.equal(Core.dungeonSegment(null), null);
});

test('首次摇奖写入固定形状 dungeon 事件，积分扇区只加积分', () => {
  const result = spinWith(0);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.event, {
    id: 'dungeon:2026-12-08',
    type: 'dungeon',
    segment: 'points-5',
    amount: 5,
    coins: 0,
    at: AT
  });
  assert.deepEqual(result.events, [result.event]);
  assert.equal(Core.pointsBalance(result.events), 5);
  assert.equal(Core.coinBalance(result.events), 0);
});

test('金币扇区只加金币，积分余额保持不变', () => {
  const result = spinWith(0.6);
  assert.equal(result.status, 'ok');
  assert.equal(result.event.segment, 'coins-2');
  assert.deepEqual(result.event, COINS_2);
  assert.equal(Core.pointsBalance([CHECKIN].concat(result.events)), 100);
  assert.equal(Core.coinBalance(result.events), 2);
  assert.equal(
    Core.coinBalance([{ id: 'x', type: 'checkin', amount: 10, coins: 9 }, COINS_2]),
    2,
    '只有 dungeon 事件贡献金币'
  );
  assert.equal(
    Core.coinBalance([
      { id: 'x1', type: 'dungeon', segment: 'coins-2', amount: 0, coins: 1.5, at: '' },
      { id: 'x2', type: 'dungeon', segment: 'coins-1', amount: 0, coins: 1, at: '' }
    ]),
    1,
    '非整数 coins 不计入'
  );
  assert.equal(Core.coinBalance(null), 0);
});

test('同一本地日期只摇一次：重复调用返回 done 且不追加事件', () => {
  const first = spinWith(0);
  const again = Core.spinDungeonWheel(first.events, TODAY, AT, () => 0.6);
  assert.equal(again.status, 'done');
  assert.deepEqual(again.events, first.events);
  assert.equal(again.events.length, 1);
  assert.equal(Core.dungeonEventFor(again.events, TODAY).segment, 'points-5');
  assert.equal(Core.dungeonEventFor(again.events, '2026-12-09'), null);
});

test('非法日期返回 invalid，不写事件；dungeonEventFor 同样拒绝非法输入', () => {
  ['2026-13-01', '2026-02-30', '', null, undefined, 20261208].forEach((date) => {
    const result = Core.spinDungeonWheel([CHECKIN], date, AT, () => 0);
    assert.equal(result.status, 'invalid', String(date));
    assert.deepEqual(result.events, [CHECKIN]);
  });
  assert.equal(Core.dungeonEventFor([CHECKIN], 'bad'), null);
  assert.equal(Core.dungeonEventFor(null, TODAY), null);
});

test('随机数边界夹到 0..5，非有限值与异常函数都按 0 处理且不抛错', () => {
  assert.equal(spinWith(0).event.segment, 'points-5');
  assert.equal(spinWith(1 / 6 - 1e-12).event.segment, 'points-5');
  assert.equal(spinWith(1 / 6).event.segment, 'coins-1');
  assert.equal(spinWith(0.999999).event.segment, 'coins-5');
  assert.equal(spinWith(1).event.segment, 'coins-5', '1 落在最后一格');
  assert.equal(spinWith(-0.2).event.segment, 'points-5', '负数夹到第一格');
  [NaN, Infinity, -Infinity, '0.5', null, undefined, {}].forEach((value) => {
    assert.equal(spinWith(value).event.segment, 'points-5', String(value));
  });
  assert.doesNotThrow(() =>
    Core.spinDungeonWheel([], TODAY, AT, () => {
      throw new Error('rng exploded');
    })
  );
  assert.equal(
    Core.spinDungeonWheel([], TODAY, AT, () => {
      throw new Error('rng exploded');
    }).event.segment,
    'points-5'
  );
});

test('random 不是函数时回退 Math.random', () => {
  const original = Math.random;
  Math.random = () => 0.6;
  try {
    const result = Core.spinDungeonWheel([], TODAY, AT, 'not-a-function');
    assert.equal(result.status, 'ok');
    assert.equal(result.event.segment, 'coins-2');
  } finally {
    Math.random = original;
  }
});

test('清洗按注册表精确核对 segment / amount / coins，逐条丢弃伪造事件并去重', () => {
  const stored = {
    version: 1,
    events: [
      COINS_2,
      COINS_2,
      { id: 'd1', type: 'dungeon', segment: 'coins-3', amount: 0, coins: 3, at: AT },
      { id: 'd2', type: 'dungeon', segment: 'coins-2', amount: 3, coins: 2, at: AT },
      { id: 'd3', type: 'dungeon', segment: 'coins-2', amount: 0, coins: 3, at: AT },
      { id: 'd4', type: 'dungeon', segment: 'coins-2', amount: '0', coins: 2, at: AT },
      { id: 'd5', type: 'dungeon', segment: 'coins-2', amount: 0, coins: '2', at: AT },
      { id: 'd6', type: 'dungeon', segment: 'coins-2', amount: 0, at: AT },
      { id: 'd7', type: 'dungeon', segment: 'points-5', amount: 5, coins: 1, at: AT },
      { id: 'd8', type: 'dungeon', segment: 'coins-1', amount: 1, coins: 1, at: AT },
      { id: 'd9', type: 'dungeon', amount: 5, coins: 0, at: AT },
      { id: 'd10', type: 'dungeon', segment: 'points-5', coins: 0, at: AT },
      CHECKIN
    ]
  };
  const clean = Core.sanitizePoints(stored);
  assert.equal(clean.issue, null);
  assert.deepEqual(clean.events, [COINS_2, CHECKIN]);
  assert.equal(Core.pointsBalance(clean.events), 100);
  assert.equal(Core.coinBalance(clean.events), 2);
});

test('dungeon 事件 save/load 往返，只写积分键', () => {
  const spun = spinWith(0.6).events;
  const storage = makeStorage();
  assert.equal(Core.savePoints(storage, spun), true);
  assert.deepEqual(storage.keys(), [Core.POINTS_STORAGE_KEY]);
  assert.deepEqual(Core.loadPoints(storage), { events: spun, issue: null });
  assert.equal(storage.getItem(Core.POINTS_STORAGE_KEY), JSON.stringify({ version: 1, events: spun }));
});

test('副本事件不影响签到、皮肤与花园语义', () => {
  const events = [CHECKIN, COINS_2];
  assert.equal(Core.isCheckedIn(events, TODAY), true);
  assert.equal(Core.checkInStreak(events, TODAY), 1);
  assert.deepEqual(Core.ownedSkins(events), ['ink']);
  assert.equal(Core.gardenState(events, AT).plots.every((plot) => plot.plant === null), true);
  assert.equal(Core.checkIn(events, '2026-12-09', '').status, 'ok');
  assert.equal(Core.checkIn(events, TODAY, '').status, 'done');
});

test('dungeonEventFor 只认当天的 dungeon 事件', () => {
  const events = [
    { id: 'dungeon:2026-12-08', type: 'checkin', amount: 10, at: '' },
    { id: 'dungeon:2026-12-07', type: 'dungeon', segment: 'points-5', amount: 5, coins: 0, at: '' },
    { id: 'dungeon:2026-12-09', type: 'dungeon', segment: 'coins-1', amount: 0, coins: 1, at: '' },
    COINS_2
  ];
  assert.equal(Core.dungeonEventFor(events, TODAY), COINS_2);
  assert.equal(Core.dungeonEventFor(events, '2026-12-07').segment, 'points-5');
});

test('副本中英文案齐备且占位符可用', () => {
  ['zh', 'en'].forEach((lang) => {
    [
      'dungeon.open',
      'dungeon.title',
      'dungeon.hint',
      'dungeon.close',
      'dungeon.wheelLabel',
      'dungeon.spin',
      'dungeon.spun',
      'dungeon.done',
      'dungeon.result',
      'dungeon.coins',
      'dungeon.won',
      'segment.points',
      'segment.coins',
      'segment.coin'
    ].forEach((key) => {
      assert.equal(typeof Core.MESSAGES[lang][key], 'string', lang + ' 缺文案：' + key);
      assert.ok(Core.t(lang, key).length > 0, lang + ' 文案为空：' + key);
    });
  });
  assert.equal(Core.t('zh', 'segment.points', { points: 5 }), '积分 +5');
  assert.equal(Core.t('en', 'segment.points', { points: 5 }), '5 points');
  assert.equal(Core.t('zh', 'segment.coins', { coins: 2 }), '金币 +2');
  assert.equal(Core.t('en', 'segment.coins', { coins: 2 }), '2 coins');
  assert.equal(Core.t('zh', 'segment.coin', { coins: 1 }), '金币 +1');
  assert.equal(Core.t('en', 'segment.coin', { coins: 1 }), '1 coin', '单数金币不能显示 1 coins');
  assert.ok(Core.t('zh', 'dungeon.result', { prize: '积分 +5' }).includes('积分 +5'));
  assert.ok(Core.t('en', 'dungeon.won', { prize: '2 coins' }).includes('2 coins'));
});
