'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

// 与 core.test.js 同款的 localStorage 替身：一个 Map 加三个方法。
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

const DAY = { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' };

test('积分常量与事件 id 保持约定形状（P1）', () => {
  assert.equal(Core.POINTS_STORAGE_KEY, 'orcabot.ledger.points.v1');
  assert.equal(Core.POINTS_STORAGE_VERSION, 1);
  assert.equal(Core.CHECKIN_POINTS, 10);
  assert.equal(Core.checkinEventId('2026-12-08'), 'checkin:2026-12-08');
  assert.equal(Core.unlockEventId('paper'), 'unlock:paper');
});

test('皮肤价格按表定义，墨夜为默认免费皮肤（P2）', () => {
  assert.equal(Core.skinInfo('ink').price, 0);
  assert.equal(Core.skinInfo('paper').price, 100);
  assert.equal(Core.skinInfo('matcha').price, 200);
  assert.equal(Core.skinInfo('sakura').price, 400);
  assert.equal(Core.DEFAULT_SKIN, 'ink');
});

test('签到首次得 10 分，同日重复只算一次，非法日期不写入（P3）', () => {
  const first = Core.checkIn([], '2026-12-08', '2026-12-08T09:00:00');
  assert.equal(first.status, 'ok');
  assert.deepEqual(first.event, {
    id: 'checkin:2026-12-08',
    type: 'checkin',
    amount: 10,
    at: '2026-12-08T09:00:00'
  });
  assert.equal(Core.pointsBalance(first.events), 10);

  const again = Core.checkIn(first.events, '2026-12-08', '2026-12-08T20:00:00');
  assert.equal(again.status, 'done');
  assert.deepEqual(again.events, first.events, '重复签到不追加事件');
  assert.equal(Core.pointsBalance(again.events), 10);

  const bad = Core.checkIn(first.events, '2026-13-01', '2026-12-08T20:00:00');
  assert.equal(bad.status, 'invalid');
  assert.deepEqual(bad.events, first.events, '非法日期不追加事件');

  const next = Core.checkIn(first.events, '2026-12-09', '2026-12-09T09:00:00');
  assert.equal(next.status, 'ok');
  assert.equal(Core.pointsBalance(next.events), 20);
});

test('积分保存与读取往返，写入形状固定且只碰自己的键（P4）', () => {
  const storage = makeStorage();
  const events = [DAY];
  assert.equal(Core.savePoints(storage, events), true);
  assert.equal(storage.getItem(Core.POINTS_STORAGE_KEY), JSON.stringify({ version: 1, events: events }));
  assert.deepEqual(storage.keys(), [Core.POINTS_STORAGE_KEY], '保存积分不创建其它键');
  assert.deepEqual(Core.loadPoints(storage), { events: events, issue: null });

  assert.deepEqual(Core.loadPoints(makeStorage()), { events: [], issue: null });
});

test('积分读取区分空、损坏、版本不符与不可用（P5）', () => {
  assert.deepEqual(Core.loadPoints(makeStorage({ [Core.POINTS_STORAGE_KEY]: '{oops' })), {
    events: [],
    issue: 'corrupt'
  });
  assert.deepEqual(Core.loadPoints(makeStorage({ [Core.POINTS_STORAGE_KEY]: '{"version":2,"events":[]}' })), {
    events: [],
    issue: 'invalid'
  });
  assert.deepEqual(Core.loadPoints(makeStorage({ [Core.POINTS_STORAGE_KEY]: '{"version":1}' })), {
    events: [],
    issue: 'invalid'
  });
  assert.deepEqual(Core.loadPoints(null), { events: [], issue: 'unavailable' });

  const throwing = {
    getItem() {
      throw new Error('blocked');
    }
  };
  assert.deepEqual(Core.loadPoints(throwing), { events: [], issue: 'unavailable' });

  const events = [DAY];
  const unsettable = {
    setItem() {
      throw new Error('quota');
    }
  };
  assert.equal(Core.savePoints(unsettable, events), false);
  assert.equal(Core.savePoints(null, events), false);
});

test('积分清洗丢弃坏事件、按 id 去重、拒绝价格不符的兑换（P6）', () => {
  const spend = { id: 'unlock:paper', type: 'spend', skin: 'paper', amount: -100, at: '' };
  const raw = {
    version: 1,
    events: [
      DAY,
      DAY,
      null,
      'nope',
      { id: '', type: 'checkin', amount: 10 },
      { id: 'b1', type: 'checkin', amount: 0 },
      { id: 'b2', type: 'checkin', amount: 1.5 },
      { id: 'b3', type: 'checkin', amount: '10' },
      { id: 'b4', type: 'spend', skin: 'plaid', amount: -100 },
      { id: 'b5', type: 'spend', skin: 'paper', amount: -50 },
      { id: 'b6', type: 'spend', skin: 'ink', amount: 0 },
      { id: 'b7', type: 'gift', amount: 5 },
      spend
    ]
  };
  const clean = Core.sanitizePoints(raw);
  assert.equal(clean.issue, null);
  assert.deepEqual(clean.events, [DAY, spend], '保留首条合法事件并去重，丢弃其余');

  assert.deepEqual(Core.sanitizePoints({ version: 3, events: [] }), { events: [], issue: 'invalid' });
  assert.deepEqual(Core.sanitizePoints(null), { events: [], issue: 'invalid' });
});

test('余额求和与已解锁皮肤都从事件日志推导（P7）', () => {
  const events = [
    { id: 'checkin:2026-12-07', type: 'checkin', amount: 10, at: '' },
    { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' },
    { id: 'unlock:paper', type: 'spend', skin: 'paper', amount: -100, at: '' }
  ];
  assert.equal(Core.pointsBalance(events), -80);
  assert.equal(Core.pointsBalance(null), 0);
  assert.equal(
    Core.pointsBalance([{ amount: 10 }, { amount: 'x' }, null, { amount: 5 }]),
    15,
    '非整数金额不计入'
  );

  assert.deepEqual(Core.ownedSkins([]), ['ink'], '墨夜永远拥有');
  assert.deepEqual(Core.ownedSkins(events), ['ink', 'paper'], '按皮肤表顺序返回');
  assert.deepEqual(
    Core.ownedSkins([
      { type: 'spend', skin: 'sakura', amount: -400 },
      { type: 'spend', skin: 'paper', amount: -100 }
    ]),
    ['ink', 'paper', 'sakura']
  );
});

test('兑换皮肤足额才记账，已拥有与积分不足都不追加事件（P8）', () => {
  const rich = [
    { id: 'checkin:2026-12-01', type: 'checkin', amount: 100, at: '' },
    { id: 'checkin:2026-12-02', type: 'checkin', amount: 100, at: '' }
  ];
  const ok = Core.redeemSkin(rich, 'paper', '2026-12-08T10:00:00');
  assert.equal(ok.status, 'ok');
  assert.deepEqual(ok.event, {
    id: 'unlock:paper',
    type: 'spend',
    skin: 'paper',
    amount: -100,
    at: '2026-12-08T10:00:00'
  });
  assert.equal(Core.pointsBalance(ok.events), 100);
  assert.deepEqual(Core.ownedSkins(ok.events), ['ink', 'paper']);

  const repeat = Core.redeemSkin(ok.events, 'paper', '2026-12-08T11:00:00');
  assert.equal(repeat.status, 'owned');
  assert.deepEqual(repeat.events, ok.events, '重复兑换不追加事件');

  const ink = Core.redeemSkin(ok.events, 'ink', '');
  assert.equal(ink.status, 'owned', '默认皮肤无需兑换，也不会记 0 分支出');

  const poor = Core.redeemSkin(rich, 'sakura', '2026-12-08T10:00:00');
  assert.equal(poor.status, 'insufficient', '200 分买不起 400 分的皮肤');
  assert.deepEqual(poor.events, rich, '积分不足不追加事件');

  const bad = Core.redeemSkin(rich, 'plaid', '');
  assert.equal(bad.status, 'invalid');
  assert.deepEqual(bad.events, rich);
});

test('连续签到按本地日期回溯，断档即停（P9）', () => {
  const chain = [
    { id: 'checkin:2026-12-06', type: 'checkin', amount: 10, at: '' },
    { id: 'checkin:2026-12-07', type: 'checkin', amount: 10, at: '' },
    { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' }
  ];
  assert.equal(Core.checkInStreak(chain, '2026-12-08'), 3);
  assert.equal(Core.checkInStreak(chain, '2026-12-09'), 3, '今天还没签时从昨天算起');

  const gapped = [
    { id: 'checkin:2026-12-05', type: 'checkin', amount: 10, at: '' },
    { id: 'checkin:2026-12-07', type: 'checkin', amount: 10, at: '' },
    { id: 'checkin:2026-12-08', type: 'checkin', amount: 10, at: '' }
  ];
  assert.equal(Core.checkInStreak(gapped, '2026-12-08'), 2, '断一天就停');

  assert.equal(Core.checkInStreak(chain, '2026-12-11'), 0);
  assert.equal(Core.checkInStreak([], '2026-12-08'), 0);
  assert.equal(Core.checkInStreak(chain, '2026-13-01'), 0);

  assert.equal(Core.isCheckedIn(chain, '2026-12-08'), true);
  assert.equal(Core.isCheckedIn(chain, '2026-12-09'), false);
  assert.equal(Core.isCheckedIn(chain, 'bad'), false);
});

test('积分提示文案中英齐备且占位符可用（P10）', () => {
  assert.equal(Core.t('zh', 'checkin.button', { points: Core.CHECKIN_POINTS }), '签到 +10');
  assert.equal(Core.t('en', 'checkin.button', { points: Core.CHECKIN_POINTS }), 'Check in +10');
  assert.equal(Core.t('zh', 'points.streak', { days: 3 }), '连续签到 3 天');
  assert.equal(Core.t('en', 'points.streak', { days: 3 }), '3-day check-in streak');
  assert.equal(Core.t('zh', 'shop.locked', { price: 100 }), '需要 100 积分兑换');
  assert.equal(Core.t('en', 'toast.pointsInsufficient', { price: 400 }), 'Not enough points; this needs 400');
});
