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

const T0 = '2026-12-08T00:00:00.000Z';
const CHECKIN = { id: 'checkin:2026-12-08', type: 'checkin', amount: 1000, at: '' };

function eventsWith(points) {
  return [{ id: 'checkin:2026-12-08', type: 'checkin', amount: points, at: '' }];
}

test('种子注册表固定 6 种，价格高于收获积分', () => {
  assert.equal(Core.PLOT_COUNT, 6);
  assert.deepEqual(Core.SEED_VALUES, [
    'grass',
    'wildflower',
    'sunflower',
    'tree',
    'cactus',
    'clover'
  ]);
  Core.SEEDS.forEach((seed) => {
    assert.equal(Core.seedInfo(seed.id).id, seed.id);
    assert.ok(seed.price > seed.reward, seed.id + ' 必须净消耗积分');
    assert.ok(seed.growMs >= 60 * 1000 && seed.growMs <= 60 * 60 * 1000);
  });
  assert.equal(Core.seedInfo('missing'), null);
  assert.equal(Core.seedInfo(''), null);
});

test('种下种子扣积分并写入确定性 plant 事件', () => {
  const result = Core.plantSeed(eventsWith(1000), 'grass', 0, T0);
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.event, {
    id: 'plant:1',
    type: 'plant',
    seed: 'grass',
    plot: 0,
    amount: -20,
    at: T0
  });
  assert.equal(Core.pointsBalance(result.events), 980);

  const view = Core.gardenState(result.events, T0);
  assert.equal(view.plots.length, 6);
  assert.equal(view.plots[0].plant.seed, 'grass');
  assert.equal(view.plots[0].plant.mature, false);
  assert.equal(view.plots[1].plant, null);
});

test('积分不足时拒绝种下且不写事件', () => {
  const events = eventsWith(10);
  const result = Core.plantSeed(events, 'grass', 0, T0);
  assert.equal(result.status, 'insufficient');
  assert.deepEqual(result.events, events);
  assert.equal(Core.pointsBalance(result.events), 10);
});

test('地块已有未收获植物时拒绝再种', () => {
  const first = Core.plantSeed(eventsWith(1000), 'grass', 0, T0);
  const second = Core.plantSeed(first.events, 'wildflower', 0, T0);
  assert.equal(second.status, 'occupied');
  assert.deepEqual(second.events, first.events);
});

test('生长边界：差 1ms 未熟，刚好熟', () => {
  const planted = Core.plantSeed(eventsWith(1000), 'grass', 0, T0).events;
  const almost = Core.gardenState(planted, '2026-12-08T00:00:59.999Z');
  assert.equal(almost.plots[0].plant.mature, false);
  assert.equal(almost.plots[0].plant.remainingMs, 1);

  const ripe = Core.gardenState(planted, '2026-12-08T00:01:00.000Z');
  assert.equal(ripe.plots[0].plant.mature, true);
  assert.equal(ripe.plots[0].plant.remainingMs, 0);
  assert.equal(ripe.plots[0].plant.progress, 1);
});

test('收获已成熟植物加分并清空地块，未熟与重复收获被拒绝', () => {
  const planted = Core.plantSeed(eventsWith(1000), 'grass', 0, T0).events;
  const early = Core.harvestSeed(planted, 0, '2026-12-08T00:00:59.999Z');
  assert.equal(early.status, 'growing');
  assert.deepEqual(early.events, planted);

  const harvested = Core.harvestSeed(planted, 0, '2026-12-08T00:01:00.000Z');
  assert.equal(harvested.status, 'ok');
  assert.deepEqual(harvested.event, {
    id: 'harvest:1',
    type: 'harvest',
    seed: 'grass',
    plot: 0,
    amount: 15,
    at: '2026-12-08T00:01:00.000Z'
  });
  assert.equal(Core.pointsBalance(harvested.events), 995);
  assert.equal(Core.gardenState(harvested.events, '2026-12-08T00:02:00.000Z').plots[0].plant, null);

  const again = Core.harvestSeed(harvested.events, 0, '2026-12-08T00:03:00.000Z');
  assert.equal(again.status, 'empty');
  assert.deepEqual(again.events, harvested.events);
});

test('地块边界：0 与 5 合法，-1 与 6 非法', () => {
  assert.equal(Core.plantSeed(eventsWith(1000), 'grass', 0, T0).status, 'ok');
  assert.equal(Core.plantSeed(eventsWith(1000), 'grass', 5, T0).status, 'ok');
  assert.equal(Core.plantSeed(eventsWith(1000), 'grass', -1, T0).status, 'invalid');
  assert.equal(Core.plantSeed(eventsWith(1000), 'grass', 6, T0).status, 'invalid');
  assert.equal(Core.harvestSeed(eventsWith(1000), 6, T0).status, 'invalid');
});

test('积分清洗接受合法 plant/harvest，逐条丢弃非法项，同 id 去重', () => {
  const stored = {
    version: 1,
    events: [
      { id: 'plant:1', type: 'plant', seed: 'grass', plot: 0, amount: -20, at: T0 },
      { id: 'plant:1', type: 'plant', seed: 'grass', plot: 0, amount: -20, at: T0 },
      { id: 'plant:bad-seed', type: 'plant', seed: 'missing', plot: 1, amount: -20, at: T0 },
      { id: 'plant:bad-plot', type: 'plant', seed: 'grass', plot: 6, amount: -20, at: T0 },
      { id: 'plant:bad-amount', type: 'plant', seed: 'grass', plot: 1, amount: -5, at: T0 },
      { id: 'harvest:1', type: 'harvest', seed: 'grass', plot: 0, amount: 15, at: T0 },
      { id: 'harvest:bad-amount', type: 'harvest', seed: 'grass', plot: 0, amount: 20, at: T0 },
      CHECKIN
    ]
  };
  const clean = Core.sanitizePoints(stored);
  assert.equal(clean.issue, null);
  assert.deepEqual(clean.events, [
    { id: 'plant:1', type: 'plant', seed: 'grass', plot: 0, amount: -20, at: T0 },
    { id: 'harvest:1', type: 'harvest', seed: 'grass', plot: 0, amount: 15, at: T0 },
    CHECKIN
  ]);
  assert.equal(Core.pointsBalance(clean.events), 995);
});

test('plant/harvest 事件保存与读取往返，保存只碰积分键', () => {
  const planted = Core.plantSeed(eventsWith(1000), 'clover', 5, T0).events;
  const harvested = Core.harvestSeed(planted, 5, '2026-12-08T01:00:00.000Z').events;
  const storage = makeStorage();
  assert.equal(Core.savePoints(storage, harvested), true);
  assert.deepEqual(storage.keys(), [Core.POINTS_STORAGE_KEY]);
  assert.deepEqual(Core.loadPoints(storage), { events: harvested, issue: null });
  assert.equal(Core.pointsBalance(harvested), 1000 - 400 + 320);
});

test('花园不改写账本，不影响签到与皮肤语义', () => {
  const planted = Core.plantSeed(eventsWith(1000), 'sunflower', 0, T0).events;
  const harvested = Core.harvestSeed(planted, 0, '2026-12-08T00:11:00.000Z').events;
  assert.deepEqual(Core.ownedSkins(harvested), ['ink']);
  assert.equal(Core.checkInStreak(harvested, '2026-12-08'), 1);
});

test('花园与种子中英文案齐备，占位符可用', () => {
  ['zh', 'en'].forEach((lang) => {
    Core.SEEDS.forEach((seed) => {
      assert.equal(typeof Core.MESSAGES[lang]['seed.' + seed.id + '.name'], 'string');
      assert.ok(Core.t(lang, 'seed.' + seed.id + '.name').length > 0);
    });
    ['garden.open', 'garden.title', 'garden.hint', 'garden.shopTitle', 'garden.plotsTitle'].forEach(
      (key) => {
        assert.equal(typeof Core.MESSAGES[lang][key], 'string', key);
      }
    );
    assert.ok(Core.t(lang, 'garden.insufficient', { name: 'X', price: 20 }).includes('20'));
    assert.ok(Core.t(lang, 'garden.harvested', { name: 'X', points: 15 }).includes('15'));
    assert.ok(Core.t(lang, 'garden.time', { minutes: 1, seconds: 2 }).length > 0);
  });
});
