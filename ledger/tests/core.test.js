'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

function entry(amount, category, overrides) {
  return Object.assign(
    {
      id: 'id-' + amount + '-' + category,
      amount: amount,
      category: category,
      date: '2026-12-01',
      note: ''
    },
    overrides || {}
  );
}

function makeStorage(seed) {
  const map = new Map();
  if (seed) {
    Object.keys(seed).forEach((key) => map.set(key, String(seed[key])));
  }
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    keys() {
      return Array.from(map.keys());
    }
  };
}

function fixedIds(prefix) {
  let n = 0;
  return function () {
    n += 1;
    return prefix + '-' + n;
  };
}

test('#1 金额以整数分存储，合计按两位小数展示', () => {
  const first = Core.parseAmountToCents('0.1');
  const second = Core.parseAmountToCents('0.2');
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.cents, 10);
  assert.equal(second.cents, 20);
  assert.equal(Number.isInteger(first.cents), true);

  const entries = [entry(first.cents, '餐饮'), entry(second.cents, '餐饮')];
  const total = Core.totalCents(entries);
  assert.equal(total, 30);
  assert.equal(Core.formatCents(total), '0.30');
  assert.match(Core.formatCents(total), /^\d+\.\d{2}$/);
  assert.equal(Core.formatCents(1234), '12.34');
  assert.equal(Core.formatCents(100000), '1,000.00');
  assert.equal(Core.formatCents(1999), '19.99');
});

test('#2 空金额、负金额、非数字与零金额都被拒绝', () => {
  const cases = [
    [null, 'empty'],
    [undefined, 'empty'],
    ['', 'empty'],
    ['   ', 'empty'],
    ['-1', 'not-positive'],
    ['-0.01', 'not-positive'],
    ['0', 'not-positive'],
    ['0.00', 'not-positive'],
    ['abc', 'invalid'],
    ['12a', 'invalid'],
    ['1e3', 'invalid'],
    ['Infinity', 'invalid'],
    ['NaN', 'invalid'],
    ['0x10', 'invalid'],
    ['1,234.56', 'invalid'],
    ['12.3.4', 'invalid'],
    ['10000000000', 'too-large']
  ];
  cases.forEach(([input, code]) => {
    const result = Core.parseAmountToCents(input);
    assert.equal(result.ok, false, '输入 ' + String(input) + ' 应被拒绝');
    assert.equal(result.code, code, '输入 ' + String(input) + ' 的错误码');
  });

  const valid = [
    ['0.1', 10],
    ['0.2', 20],
    ['12.5', 1250],
    ['12.50', 1250],
    ['.5', 50],
    ['+3', 300],
    ['0012.50', 1250],
    ['9999999999.99', 999999999999]
  ];
  valid.forEach(([input, cents]) => {
    const result = Core.parseAmountToCents(input);
    assert.equal(result.ok, true, '输入 ' + input + ' 应被接受');
    assert.equal(result.cents, cents);
    assert.equal(Number.isInteger(result.cents), true);
  });
});

test('#2 表单校验：金额错误、日期错误、备注过长', () => {
  assert.equal(Core.validateDraft({ amount: '', category: '餐饮', date: '2026-12-01' }).errors.amount, 'empty');
  assert.equal(Core.validateDraft({ amount: '-3', category: '餐饮', date: '2026-12-01' }).errors.amount, 'not-positive');
  assert.equal(Core.validateDraft({ amount: 'abc', category: '餐饮', date: '2026-12-01' }).errors.amount, 'invalid');
  assert.equal(Core.validateDraft({ amount: '12', category: '餐饮', date: '2026-02-30' }).errors.date, 'invalid');
  assert.equal(
    Core.validateDraft({ amount: '12', category: '餐饮', date: '2026-12-01', note: 'x'.repeat(81) }).errors.note,
    'too-long'
  );

  const ok = Core.validateDraft({ amount: '12.30', category: '交通', date: '2026-12-01', note: '  地铁  ' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value, { amount: 1230, category: '交通', date: '2026-12-01', note: '地铁' });

  const fallback = Core.validateDraft({ amount: '1', date: '2026-12-01' });
  assert.equal(fallback.ok, true);
  assert.equal(fallback.value.category, '其他');
});

test('#3 记录写入 localStorage 后重新读取仍在', () => {
  const storage = makeStorage();
  const entries = [entry(1250, '交通', { note: '地铁' }), entry(3000, '餐饮', { note: '午饭' })];
  assert.equal(Core.saveEntries(storage, entries), true);

  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.entries, entries);
  assert.equal(Core.totalCents(loaded.entries), 4250);
});

test('#3 损坏的 JSON 不会导致白屏，降级为空账本', () => {
  const storage = makeStorage({ [Core.STORAGE_KEY]: '{"entries": [oops' });
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, 'corrupt');
  assert.deepEqual(loaded.entries, []);

  const wrongShape = makeStorage({ [Core.STORAGE_KEY]: '{"foo": 1}' });
  const loadedWrong = Core.loadEntries(wrongShape, { today: '2026-12-01' });
  assert.equal(loadedWrong.issue, 'corrupt');
  assert.deepEqual(loadedWrong.entries, []);
});

test('#3 旧数据缺字段时补齐默认值，坏记录被忽略', () => {
  const raw = [
    { amount: 500 },
    { id: 'b', amountCents: 250, category: '交通', date: '2026-02-30', note: null },
    'oops',
    null,
    { amount: 0 },
    { amount: -5 },
    { amount: 12.5 },
    { amount: '300' },
    { id: 'c', amount: 900, category: '不存在的类别', date: '2026-01-02', note: '  ' }
  ];
  const sanitized = Core.sanitizeEntries(raw, { today: '2026-12-01', makeId: fixedIds('gen') });

  assert.equal(sanitized.recognized, true);
  assert.equal(sanitized.entries.length, 3);
  assert.equal(sanitized.dropped, 6);
  assert.equal(sanitized.repaired, 3);

  const [first, second, third] = sanitized.entries;
  assert.equal(first.id, 'gen-1');
  assert.equal(first.amount, 500);
  assert.equal(first.category, '其他');
  assert.equal(first.date, '2026-12-01');
  assert.equal(first.note, '');

  assert.equal(second.id, 'b');
  assert.equal(second.amount, 250);
  assert.equal(second.category, '交通');
  assert.equal(second.date, '2026-12-01');

  assert.equal(third.category, '其他');
  assert.equal(third.note, '');
});

test('#3 重复 id 会被重新生成，备注长度受限', () => {
  const sanitized = Core.sanitizeEntries(
    [
      { id: 'dup', amount: 100, category: '餐饮', date: '2026-12-01', note: 'a'.repeat(200) },
      { id: 'dup', amount: 200, category: '餐饮', date: '2026-12-01', note: 'b' }
    ],
    { today: '2026-12-01', makeId: fixedIds('new') }
  );

  assert.equal(sanitized.entries.length, 2);
  assert.equal(sanitized.entries[0].id, 'dup');
  assert.equal(sanitized.entries[1].id, 'new-1');
  assert.equal(sanitized.entries[0].note.length, Core.MAX_NOTE_LENGTH);
  assert.equal(sanitized.repaired, 2);
});

test('#3 存储不可用或写入失败时安全降级', () => {
  const brokenRead = {
    getItem() {
      throw new Error('denied');
    }
  };
  assert.equal(Core.loadEntries(brokenRead).issue, 'unavailable');

  const brokenWrite = {
    setItem() {
      throw new Error('quota');
    }
  };
  assert.equal(Core.saveEntries(brokenWrite, []), false);
  assert.equal(Core.saveEntries(null, []), false);
  assert.equal(Core.loadEntries(null).issue, 'unavailable');

  const empty = makeStorage();
  const loaded = Core.loadEntries(empty, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.entries, []);
});

test('#4 按类别汇总支出金额正确', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a' }),
    entry(1250, '交通', { id: 'b' }),
    entry(500, '餐饮', { id: 'c' }),
    entry(100, '购物', { id: 'd' }),
    { id: 'bad', amount: 9999, category: '未知', date: '2026-12-01', note: '' }
  ];
  const summary = Core.summarizeByCategory(entries);
  assert.equal(summary.total, 2850);
  assert.equal(Core.formatCents(summary.total), '28.50');

  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['餐饮', 1500, 2],
      ['交通', 1250, 1],
      ['购物', 100, 1]
    ]
  );
  assert.equal(summary.rows.reduce((sum, row) => sum + row.amount, 0), summary.total);
  assert.equal(summary.rows[0].share, 1500 / 2850);
});

test('#5 删除单条记录后合计与分类统计同步更新', () => {
  const entries = [entry(1000, '餐饮', { id: 'a' }), entry(2500, '交通', { id: 'b' }), entry(500, '餐饮', { id: 'c' })];
  const removed = Core.removeEntryById(entries, 'a');

  assert.equal(removed.removed.id, 'a');
  assert.equal(removed.index, 0);
  assert.equal(removed.entries.length, 2);
  assert.equal(entries.length, 3, '原数组不被修改');

  assert.equal(Core.totalCents(removed.entries), 3000);
  const summary = Core.summarizeByCategory(removed.entries);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['交通', 2500, 1],
      ['餐饮', 500, 1]
    ]
  );

  const restored = Core.insertEntryAt(removed.entries, removed.removed, removed.index);
  assert.deepEqual(restored.map((item) => item.id), ['a', 'b', 'c']);
  assert.equal(Core.totalCents(restored), 4000);

  const missing = Core.removeEntryById(entries, 'nope');
  assert.equal(missing.removed, null);
  assert.equal(missing.index, -1);
  assert.equal(missing.entries.length, 3);
});

test('日期与格式化工具', () => {
  assert.equal(Core.todayString(new Date(2026, 11, 1)), '2026-12-01');
  assert.equal(Core.todayString(new Date(2026, 0, 9)), '2026-01-09');
  assert.equal(Core.isValidDateString('2026-12-01'), true);
  assert.equal(Core.isValidDateString('2026-02-30'), false);
  assert.equal(Core.isValidDateString('2026-2-1'), false);
  assert.equal(Core.isValidDateString('not-a-date'), false);
  assert.equal(Core.formatCents(0), '0.00');
  assert.equal(Core.formatCents(NaN), '0.00');
});
