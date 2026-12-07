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

test('#2 金额最多两位小数：超出拒绝，不再静默四舍五入', () => {
  const tooMany = ['12.999', '1.005', '0.001', '0.000', '-12.999', '1.230'];
  tooMany.forEach((input) => {
    const result = Core.parseAmountToCents(input);
    assert.equal(result.ok, false, '输入 ' + input + ' 应被拒绝');
    assert.equal(result.code, 'too-many-decimals', '输入 ' + input + ' 的错误码');
  });

  const exact = [
    ['0.30', 30],
    ['0.1', 10],
    ['0.2', 20],
    ['12.3', 1230],
    ['1.10', 110],
    ['.5', 50],
    ['+1.20', 120],
    ['1.', 100],
    ['00.10', 10]
  ];
  exact.forEach(([input, cents]) => {
    const result = Core.parseAmountToCents(input);
    assert.equal(result.ok, true, '输入 ' + input + ' 应被接受');
    assert.equal(result.cents, cents, '输入 ' + input + ' 的分数');
    assert.equal(Number.isInteger(result.cents), true);
  });

  const first = Core.parseAmountToCents('0.1');
  const second = Core.parseAmountToCents('0.2');
  assert.equal(Core.totalCents([entry(first.cents, '餐饮'), entry(second.cents, '餐饮')]), 30);
  assert.equal(Core.formatCents(30), '0.30');

  // 0.001 是正数，错误必须指向小数位，而不是提示“必须大于 0”。
  assert.equal(Core.parseAmountToCents('0.001').code, 'too-many-decimals');
  assert.equal(
    Core.validateDraft({ amount: '12.999', category: '餐饮', date: '2026-12-01' }).errors.amount,
    'too-many-decimals'
  );

  // 原有语义保持不变。
  assert.equal(Core.parseAmountToCents('').code, 'empty');
  assert.equal(Core.parseAmountToCents('-1').code, 'not-positive');
  assert.equal(Core.parseAmountToCents('10000000000').code, 'too-large');
  assert.equal(Core.parseAmountToCents('99999999999999999999').code, 'invalid');
  assert.equal(Core.parseAmountToCents('1e3').code, 'invalid');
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

test('#8 新增分类：空、超长、重名被拒，合法名称规范化后写入', () => {
  const base = Core.DEFAULT_CATEGORIES.slice();

  ['', '   ', '　　', null, undefined, 123].forEach((raw) => {
    const result = Core.addCategory(base, raw);
    assert.equal(result.ok, false, '输入 ' + String(raw) + ' 应被拒绝');
    assert.equal(result.error, 'empty');
    assert.deepEqual(result.categories, base);
  });

  const tooLong = Core.addCategory(base, '一'.repeat(13));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.error, 'too-long');
  assert.deepEqual(tooLong.categories, base);

  const maxLength = Core.addCategory(base, '一'.repeat(12));
  assert.equal(maxLength.ok, true);
  assert.equal(maxLength.name, '一'.repeat(12));

  const duplicate = Core.addCategory(base, ' 餐饮 ');
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'duplicate');

  const fullWidthDuplicate = Core.addCategory(base, '餐　饮');
  assert.equal(fullWidthDuplicate.ok, false);
  assert.equal(fullWidthDuplicate.error, 'duplicate');

  const valid = Core.addCategory(base, '  宠物　零食 ');
  assert.equal(valid.ok, true);
  assert.equal(valid.name, '宠物 零食');
  assert.equal(base.length, 6, '原分类列表不被修改');
});

test('#8 改名分类：历史记录与统计同步，重名被拒', () => {
  const categories = Core.DEFAULT_CATEGORIES.slice();
  const entries = [
    entry(1000, '餐饮', { id: 'a' }),
    entry(500, '餐饮', { id: 'b' }),
    entry(1250, '交通', { id: 'c' })
  ];

  const rename = Core.renameCategory(categories, '餐饮', '吃饭');
  assert.equal(rename.ok, true);
  assert.equal(rename.renamed, true);
  assert.equal(rename.name, '吃饭');
  assert.deepEqual(rename.categories.slice(0, 2), ['吃饭', '交通']);

  const updated = Core.renameCategoryInEntries(entries, rename.previous, rename.name);
  assert.equal(updated[0].category, '吃饭');
  assert.equal(updated[1].category, '吃饭');
  assert.equal(updated[2].category, '交通');
  assert.equal(entries[0].category, '餐饮', '原记录不被修改');

  const summary = Core.summarizeByCategory(updated, rename.categories);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['吃饭', 1500, 2],
      ['交通', 1250, 1]
    ]
  );

  const duplicate = Core.renameCategory(rename.categories, '吃饭', ' 交通 ');
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'duplicate');
  assert.deepEqual(duplicate.categories, rename.categories);

  const self = Core.renameCategory(rename.categories, '吃饭', ' 吃饭 ');
  assert.equal(self.ok, true);
  assert.equal(self.renamed, false);
  assert.deepEqual(self.categories, rename.categories);

  const missing = Core.renameCategory(rename.categories, '不存在', '新名称');
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'missing');
});

test('#8 删除分类：使用中被拒，未使用时成功', () => {
  const categories = ['餐饮', '交通', '自定义'];
  const entries = [entry(1000, '自定义', { id: 'a' }), entry(100, '自定义', { id: 'b' })];

  const blocked = Core.removeCategory(categories, '自定义', entries);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, 'in-use');
  assert.equal(blocked.usage, 2);
  assert.deepEqual(blocked.categories, categories);

  const removed = Core.removeCategory(categories, '交通', entries);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.categories, ['餐饮', '自定义']);

  const last = Core.removeCategory(['餐饮'], '餐饮', []);
  assert.equal(last.ok, false);
  assert.equal(last.error, 'last');

  const missing = Core.removeCategory(categories, '不存在', entries);
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'missing');

  assert.equal(Core.countEntriesUsingCategory(entries, '自定义'), 2);
  assert.equal(Core.countEntriesUsingCategory(entries, '不存在'), 0);
});

test('#8 分类配置持久化往返并带版本号', () => {
  const storage = makeStorage();
  const categories = ['餐饮', '交通', '宠物', '其他'];
  assert.equal(Core.saveCategories(storage, categories, '其他'), true);

  const raw = JSON.parse(storage.getItem(Core.CATEGORY_STORAGE_KEY));
  assert.deepEqual(raw, { version: 1, categories: categories, default: '其他' });

  const loaded = Core.loadCategories(storage);
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.categories, categories);
  assert.equal(loaded.defaultCategory, '其他');

  // 重复加载结果一致，不会反复改写
  const again = Core.loadCategories(storage);
  assert.deepEqual(again, loaded);
  assert.deepEqual(JSON.parse(storage.getItem(Core.CATEGORY_STORAGE_KEY)), raw);

  // 默认分类不在列表时回退到第一个分类
  const second = makeStorage();
  assert.equal(Core.saveCategories(second, ['A', 'B'], 'missing'), true);
  const loadedSecond = Core.loadCategories(second);
  assert.equal(loadedSecond.defaultCategory, 'A');
  assert.equal(Core.resolveDefaultCategory(['餐饮', '交通'], '交通'), '交通');
  assert.equal(Core.resolveDefaultCategory(['餐饮', '交通'], '不存在'), '餐饮');

  assert.equal(Core.saveCategories(null, categories, '其他'), false);
  assert.equal(Core.saveCategories(makeStorage(), [], '其他'), false);
  assert.equal(Core.loadCategories(null).issue, 'unavailable');
  assert.deepEqual(Core.loadCategories(null).categories, Core.DEFAULT_CATEGORIES);
});

test('#8 分类配置坏数据与旧格式回退默认分类', () => {
  const defaults = Core.DEFAULT_CATEGORIES.slice();
  const cases = [
    null,
    'oops',
    [],
    {},
    { version: 1 },
    { version: 1, categories: [] },
    { version: 1, categories: ['餐饮', '餐饮'], default: '餐饮' },
    { version: 1, categories: ['餐饮', ''], default: '餐饮' },
    { version: 1, categories: ['餐饮', null], default: '餐饮' },
    { version: 1, categories: ['餐饮'], default: '不存在' },
    { version: 1, categories: ['一'.repeat(13)], default: '一'.repeat(13) },
    { version: 2, categories: ['餐饮'], default: '餐饮' }
  ];

  cases.forEach((raw, index) => {
    const sanitized = Core.sanitizeCategories(raw);
    assert.equal(sanitized.issue, 'invalid', '用例 ' + index + ' 的 issue');
    assert.deepEqual(sanitized.categories, defaults, '用例 ' + index + ' 回退默认分类');
    assert.equal(sanitized.defaultCategory, '其他');
  });

  const corrupt = makeStorage({ [Core.CATEGORY_STORAGE_KEY]: '{not valid json' });
  const loadedCorrupt = Core.loadCategories(corrupt);
  assert.equal(loadedCorrupt.issue, 'corrupt');
  assert.deepEqual(loadedCorrupt.categories, defaults);

  const empty = makeStorage();
  const loadedEmpty = Core.loadCategories(empty);
  assert.equal(loadedEmpty.issue, null);
  assert.deepEqual(loadedEmpty.categories, defaults);
  assert.equal(loadedEmpty.defaultCategory, '其他');
});

test('#8 分类列表参数化后原有校验、清洗与统计不回归', () => {
  const categories = ['吃饭', '出行', '其它'];
  const options = { categories: categories, defaultCategory: '其它' };

  const valid = Core.validateDraft({ amount: '10', category: '出行', date: '2026-12-01' }, options);
  assert.equal(valid.ok, true);
  assert.equal(valid.value.category, '出行');

  const fallback = Core.validateDraft({ amount: '10', date: '2026-12-01' }, options);
  assert.equal(fallback.ok, true);
  assert.equal(fallback.value.category, '其它');

  const unknown = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01' }, options);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.errors.category, 'invalid');

  const arrayForm = Core.validateDraft({ amount: '1', category: '吃饭', date: '2026-12-01' }, categories);
  assert.equal(arrayForm.ok, true);
  assert.equal(arrayForm.value.category, '吃饭');

  const sanitized = Core.sanitizeEntries(
    [
      { id: 'a', amount: 100, category: '吃饭', date: '2026-12-01', note: '' },
      { id: 'b', amount: 200, category: '餐饮', date: '2026-12-01', note: '' }
    ],
    { today: '2026-12-01', categories: categories, defaultCategory: '其它' }
  );
  assert.equal(sanitized.entries[0].category, '吃饭');
  assert.equal(sanitized.entries[1].category, '其它');
  assert.equal(sanitized.repaired, 1);

  const summary = Core.summarizeByCategory(sanitized.entries, categories);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['其它', 200, 1],
      ['吃饭', 100, 1]
    ]
  );

  const storage = makeStorage();
  assert.equal(Core.saveEntries(storage, sanitized.entries), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01', categories: categories, defaultCategory: '其它' });
  assert.deepEqual(
    loaded.entries.map((item) => item.category),
    ['吃饭', '其它']
  );

  // 不传分类列表时保持原有默认行为
  assert.equal(Core.validateDraft({ amount: '1', category: '餐饮', date: '2026-12-01' }).ok, true);
  assert.equal(Core.validateDraft({ amount: '1', date: '2026-12-01' }).value.category, '其他');
  assert.equal(Core.summarizeByCategory([entry(100, '餐饮')]).rows[0].category, '餐饮');
});

test('#8 分类总数上限 50：第 50 个可加，第 51 个被拒', () => {
  const categories = [];
  for (let i = 1; i <= 49; i += 1) {
    categories.push('分类' + String(i).padStart(2, '0'));
  }

  const atLimit = Core.addCategory(categories, '最后一名');
  assert.equal(atLimit.ok, true);
  assert.equal(atLimit.categories.length, 50);
  assert.equal(atLimit.categories.length, Core.MAX_CATEGORY_COUNT);

  const over = Core.addCategory(atLimit.categories, '第 51 个');
  assert.equal(over.ok, false);
  assert.equal(over.error, 'too-many');
  assert.deepEqual(over.categories, atLimit.categories);
});

test('#8 分类下拉与校验不再静默截断，最后一个分类可正常提交', () => {
  const categories = [];
  for (let i = 1; i <= 50; i += 1) {
    categories.push('类' + String(i).padStart(2, '0'));
  }
  const options = { categories: categories, defaultCategory: categories[0] };

  const resolved = Core.resolveCategoryOptions(options);
  assert.equal(resolved.categories.length, 50);
  assert.equal(resolved.categories[49], '类50');

  const last = Core.validateDraft({ amount: '1', category: '类50', date: '2026-12-01' }, options);
  assert.equal(last.ok, true);
  assert.equal(last.value.category, '类50');

  // 超过上限的原始列表也不应被静默截断（上限由 addCategory 把关）
  const overflow = categories.concat('类51');
  const resolvedOverflow = Core.resolveCategoryOptions(overflow);
  assert.equal(resolvedOverflow.categories.length, 51);
  assert.equal(resolvedOverflow.categories[50], '类51');
  assert.equal(Core.validateDraft({ amount: '1', category: '类51', date: '2026-12-01' }, overflow).ok, true);
});

test('#8 撤销恢复的分类按当前列表归一化，合计与统计一致', () => {
  const categories = ['餐饮', '交通', '杂项'];
  const options = { categories: categories, defaultCategory: '杂项' };

  const stale = entry(2500, '娱乐', { id: 'undo-1' });
  const normalized = Core.normalizeEntryCategory(stale, options);
  assert.equal(normalized.category, '杂项');
  assert.equal(normalized.amount, 2500);
  assert.equal(stale.category, '娱乐', '原记录不被修改');
  assert.notEqual(normalized, stale);

  const current = Core.normalizeEntryCategory(entry(1000, ' 餐饮 ', { id: 'a' }), options);
  assert.equal(current.category, '餐饮');

  // 参数为数组时按原有默认规则回退（优先「其他」，否则第一项）
  assert.equal(Core.normalizeEntryCategory(stale, ['餐饮', '交通']).category, '餐饮');
  assert.equal(Core.normalizeEntryCategory(stale, { categories: categories }).category, '餐饮');

  const entries = [normalized, current];
  const total = Core.totalCents(entries);
  const summary = Core.summarizeByCategory(entries, options);
  assert.equal(total, 3500);
  assert.equal(summary.total, total);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount]),
    [
      ['杂项', 2500],
      ['餐饮', 1000]
    ]
  );
});

test('#11 新增记账人：空、超长、重名被拒，合法名称规范化后写入', () => {
  const base = ['我'];

  ['', '   ', '　　', null, undefined, 123].forEach((raw) => {
    const result = Core.addBookkeeper(base, raw);
    assert.equal(result.ok, false, '输入 ' + String(raw) + ' 应被拒绝');
    assert.equal(result.error, 'empty');
    assert.deepEqual(result.bookkeepers, base);
  });

  const tooLong = Core.addBookkeeper(base, '一'.repeat(13));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.error, 'too-long');
  assert.deepEqual(tooLong.bookkeepers, base);

  const maxLength = Core.addBookkeeper(base, '一'.repeat(12));
  assert.equal(maxLength.ok, true);
  assert.equal(maxLength.name, '一'.repeat(12));

  const duplicate = Core.addBookkeeper(base, ' 我 ');
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'duplicate');

  const fullWidthDuplicate = Core.addBookkeeper(base, '　我　');
  assert.equal(fullWidthDuplicate.ok, false);
  assert.equal(fullWidthDuplicate.error, 'duplicate');

  const spaced = Core.addBookkeeper(base, '  张　三 ');
  assert.equal(spaced.ok, true);
  assert.equal(spaced.name, '张 三');
  const spacedDuplicate = Core.addBookkeeper(spaced.bookkeepers, '张三');
  assert.equal(spacedDuplicate.ok, false);
  assert.equal(spacedDuplicate.error, 'duplicate');

  assert.deepEqual(base, ['我'], '原记账人列表不被修改');
});

test('#11 记账人总数上限 50：第 50 个可加，第 51 个被拒', () => {
  const bookkeepers = ['我'];
  for (let i = 1; i <= 48; i += 1) {
    bookkeepers.push('人' + String(i).padStart(2, '0'));
  }

  const atLimit = Core.addBookkeeper(bookkeepers, '最后一名');
  assert.equal(atLimit.ok, true);
  assert.equal(atLimit.bookkeepers.length, 50);
  assert.equal(atLimit.bookkeepers.length, Core.MAX_BOOKKEEPER_COUNT);

  const over = Core.addBookkeeper(atLimit.bookkeepers, '第51个');
  assert.equal(over.ok, false);
  assert.equal(over.error, 'too-many');
  assert.deepEqual(over.bookkeepers, atLimit.bookkeepers);
});

test('#11 改名记账人：历史记录同步，重名被拒，加载幂等', () => {
  const bookkeepers = ['我', '小明'];
  const entries = [
    entry(1000, '餐饮', { id: 'a', bookkeeper: '小明' }),
    entry(500, '交通', { id: 'b', bookkeeper: '我' }),
    entry(300, '购物', { id: 'c' })
  ];

  const rename = Core.renameBookkeeper(bookkeepers, '小明', '小李');
  assert.equal(rename.ok, true);
  assert.equal(rename.renamed, true);
  assert.equal(rename.name, '小李');
  assert.deepEqual(rename.bookkeepers, ['我', '小李']);

  const updated = Core.renameBookkeeperInEntries(entries, rename.previous, rename.name);
  assert.equal(updated[0].bookkeeper, '小李');
  assert.equal(updated[1].bookkeeper, '我');
  assert.equal('bookkeeper' in updated[2], false, '旧记录保持未指定');
  assert.equal(entries[0].bookkeeper, '小明', '原记录不被修改');

  // 重写后的记录按当前配置清洗是幂等的，不会再次改写
  const loaded = Core.sanitizeEntries(updated, {
    today: '2026-12-01',
    bookkeepers: rename.bookkeepers,
    defaultBookkeeper: '我'
  });
  assert.deepEqual(
    loaded.entries.map((item) => item.bookkeeper),
    ['小李', '我', undefined]
  );
  assert.equal(loaded.repaired, 0, '带新名的记录加载时不需要再次改写');
  const reloaded = Core.sanitizeEntries(loaded.entries, {
    today: '2026-12-01',
    bookkeepers: rename.bookkeepers,
    defaultBookkeeper: '我'
  });
  assert.deepEqual(reloaded.entries, loaded.entries);

  const duplicate = Core.renameBookkeeper(rename.bookkeepers, '小李', ' 我 ');
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error, 'duplicate');
  assert.deepEqual(duplicate.bookkeepers, rename.bookkeepers);

  const fullWidthDuplicate = Core.renameBookkeeper(rename.bookkeepers, '小李', '　我　');
  assert.equal(fullWidthDuplicate.ok, false);
  assert.equal(fullWidthDuplicate.error, 'duplicate');

  const self = Core.renameBookkeeper(rename.bookkeepers, '小李', ' 小李 ');
  assert.equal(self.ok, true);
  assert.equal(self.renamed, false);
  assert.deepEqual(self.bookkeepers, rename.bookkeepers);

  const tooLong = Core.renameBookkeeper(rename.bookkeepers, '小李', '一'.repeat(13));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.error, 'too-long');

  const missing = Core.renameBookkeeper(rename.bookkeepers, '不存在', '新名称');
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'missing');
});

test('#11 删除记账人：使用中被拒，未使用时成功，最后一个被拒', () => {
  const bookkeepers = ['我', '小明', '临时'];
  const entries = [
    entry(1000, '餐饮', { id: 'a', bookkeeper: '小明' }),
    entry(100, '交通', { id: 'b', bookkeeper: '小明' }),
    entry(500, '购物', { id: 'c', bookkeeper: '我' })
  ];

  const blocked = Core.removeBookkeeper(bookkeepers, '小明', entries);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error, 'in-use');
  assert.equal(blocked.usage, 2);
  assert.deepEqual(blocked.bookkeepers, bookkeepers);

  const removed = Core.removeBookkeeper(bookkeepers, '临时', entries);
  assert.equal(removed.ok, true);
  assert.deepEqual(removed.bookkeepers, ['我', '小明']);

  const last = Core.removeBookkeeper(['我'], '我', []);
  assert.equal(last.ok, false);
  assert.equal(last.error, 'last');

  const missing = Core.removeBookkeeper(bookkeepers, '不存在', entries);
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'missing');

  assert.equal(Core.countEntriesUsingBookkeeper(entries, '小明'), 2);
  assert.equal(Core.countEntriesUsingBookkeeper(entries, '不存在'), 0);
  // 没有记账人的旧记录不参与使用统计
  assert.equal(Core.countEntriesUsingBookkeeper([entry(100, '餐饮', { id: 'old' })], '我'), 0);
});

test('#11 记账人配置持久化往返并带版本号', () => {
  const storage = makeStorage();
  const bookkeepers = ['我', '小明', '小红'];
  assert.equal(Core.saveBookkeepers(storage, bookkeepers, '我'), true);

  const raw = JSON.parse(storage.getItem(Core.BOOKKEEPER_STORAGE_KEY));
  assert.deepEqual(raw, { version: 1, bookkeepers: bookkeepers, default: '我', avatars: {} });

  const loaded = Core.loadBookkeepers(storage);
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.bookkeepers, bookkeepers);
  assert.equal(loaded.defaultBookkeeper, '我');

  // 重复加载结果一致，不会反复改写
  const again = Core.loadBookkeepers(storage);
  assert.deepEqual(again, loaded);
  assert.deepEqual(JSON.parse(storage.getItem(Core.BOOKKEEPER_STORAGE_KEY)), raw);

  // 默认记账人不在列表时回退到第一个
  const second = makeStorage();
  assert.equal(Core.saveBookkeepers(second, ['A', 'B'], 'missing'), true);
  const loadedSecond = Core.loadBookkeepers(second);
  assert.equal(loadedSecond.defaultBookkeeper, 'A');
  assert.equal(Core.resolveDefaultBookkeeper(['我', '小明'], '小明'), '小明');
  assert.equal(Core.resolveDefaultBookkeeper(['我', '小明'], '不存在'), '我');

  assert.equal(Core.saveBookkeepers(null, bookkeepers, '我'), false);
  assert.equal(Core.saveBookkeepers(makeStorage(), [], '我'), false);
  assert.equal(Core.saveBookkeepers(makeStorage(), ['我', '我'], '我'), false);
  assert.equal(Core.loadBookkeepers(null).issue, 'unavailable');
  assert.deepEqual(Core.loadBookkeepers(null).bookkeepers, Core.DEFAULT_BOOKKEEPERS);
});

test('#11 记账人配置坏数据与空列表回退默认记账人', () => {
  const defaults = Core.DEFAULT_BOOKKEEPERS.slice();
  const cases = [
    null,
    'oops',
    [],
    {},
    { version: 1 },
    { version: 1, bookkeepers: [] },
    { version: 1, bookkeepers: ['我', '我'], default: '我' },
    { version: 1, bookkeepers: ['我', ''], default: '我' },
    { version: 1, bookkeepers: ['我', null], default: '我' },
    { version: 1, bookkeepers: ['我'], default: '不存在' },
    { version: 1, bookkeepers: ['我', '小明'] },
    { version: 1, bookkeepers: ['一'.repeat(13)], default: '一'.repeat(13) },
    { version: 2, bookkeepers: ['我'], default: '我' }
  ];

  cases.forEach((raw, index) => {
    const sanitized = Core.sanitizeBookkeepers(raw);
    assert.equal(sanitized.issue, 'invalid', '用例 ' + index + ' 的 issue');
    assert.deepEqual(sanitized.bookkeepers, defaults, '用例 ' + index + ' 回退默认记账人');
    assert.equal(sanitized.defaultBookkeeper, '我');
  });

  const corrupt = makeStorage({ [Core.BOOKKEEPER_STORAGE_KEY]: '{not valid json' });
  const loadedCorrupt = Core.loadBookkeepers(corrupt);
  assert.equal(loadedCorrupt.issue, 'corrupt');
  assert.deepEqual(loadedCorrupt.bookkeepers, defaults);

  const empty = makeStorage();
  const loadedEmpty = Core.loadBookkeepers(empty);
  assert.equal(loadedEmpty.issue, null);
  assert.deepEqual(loadedEmpty.bookkeepers, defaults);
  assert.equal(loadedEmpty.defaultBookkeeper, '我');
});

test('#11 旧记录没有记账人时保留未指定，合计与分类统计不受影响', () => {
  const options = {
    today: '2026-12-01',
    bookkeepers: ['我', '小明'],
    defaultBookkeeper: '我'
  };
  const raw = [
    { id: 'old', amount: 1000, category: '餐饮', date: '2026-12-01', note: '' },
    { id: 'a', amount: 2500, category: '交通', date: '2026-12-01', note: '', bookkeeper: '小明' },
    { id: 'b', amount: 500, category: '餐饮', date: '2026-12-01', note: '', bookkeeper: '已删除' },
    { id: 'c', amount: 300, category: '餐饮', date: '2026-12-01', note: '', bookkeeper: 7 },
    { id: 'd', amount: 200, category: '餐饮', date: '2026-12-01', note: '', bookkeeper: ' 小明 ' }
  ];

  const sanitized = Core.sanitizeEntries(raw, options);
  assert.equal(sanitized.entries.length, 5);
  assert.equal('bookkeeper' in sanitized.entries[0], false, '旧记录保持未指定');
  assert.equal(sanitized.entries[1].bookkeeper, '小明');
  assert.equal(sanitized.entries[2].bookkeeper, '我', '过期名字落到默认记账人');
  assert.equal('bookkeeper' in sanitized.entries[3], false);
  assert.equal(sanitized.entries[4].bookkeeper, '小明');
  assert.equal(sanitized.repaired, 3);

  const total = Core.totalCents(sanitized.entries);
  assert.equal(total, 4500);
  const summary = Core.summarizeByCategory(sanitized.entries);
  assert.equal(summary.total, total);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['交通', 2500, 1],
      ['餐饮', 2000, 4]
    ]
  );

  // 存储往返后「未指定」仍是未指定
  const storage = makeStorage();
  assert.equal(Core.saveEntries(storage, sanitized.entries), true);
  const loaded = Core.loadEntries(storage, options);
  assert.deepEqual(loaded.entries, sanitized.entries);
  assert.equal(Core.totalCents(loaded.entries), 4500);
});

test('#11 按记账人筛选明细，未指定单独一组', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', bookkeeper: '小明' }),
    entry(500, '交通', { id: 'b', bookkeeper: '我' }),
    entry(300, '购物', { id: 'c' }),
    entry(200, '餐饮', { id: 'd', bookkeeper: ' 小明 ' })
  ];

  assert.deepEqual(
    Core.filterEntriesByBookkeeper(entries, '').map((item) => item.id),
    ['a', 'b', 'c', 'd']
  );
  assert.deepEqual(
    Core.filterEntriesByBookkeeper(entries, '小明').map((item) => item.id),
    ['a', 'd']
  );
  assert.deepEqual(
    Core.filterEntriesByBookkeeper(entries, Core.BOOKKEEPER_FILTER_UNASSIGNED).map((item) => item.id),
    ['c']
  );
  assert.deepEqual(Core.filterEntriesByBookkeeper(entries, '不存在'), []);
  assert.equal(entries.length, 4, '原数组不被修改');
});

test('#11 撤销恢复按当前记账人列表归一化，合计与统计一致', () => {
  const options = { bookkeepers: ['我', '小明'], defaultBookkeeper: '我' };

  const stale = entry(2500, '餐饮', { id: 'undo-1', bookkeeper: '已删除' });
  const normalized = Core.normalizeEntryBookkeeper(stale, options);
  assert.equal(normalized.bookkeeper, '我');
  assert.equal(normalized.amount, 2500);
  assert.equal(stale.bookkeeper, '已删除', '原记录不被修改');
  assert.notEqual(normalized, stale);

  const renamedAway = entry(1000, '交通', { id: 'undo-2', bookkeeper: '小明' });
  const afterRename = Core.normalizeEntryBookkeeper(renamedAway, {
    bookkeepers: ['我', '小李'],
    defaultBookkeeper: '我'
  });
  assert.equal(afterRename.bookkeeper, '我', '改名后的过期名字落到默认记账人');

  const current = Core.normalizeEntryBookkeeper(
    entry(800, '餐饮', { id: 'undo-3', bookkeeper: ' 小明 ' }),
    options
  );
  assert.equal(current.bookkeeper, '小明');

  const old = entry(300, '购物', { id: 'undo-4' });
  const normalizedOld = Core.normalizeEntryBookkeeper(old, options);
  assert.equal('bookkeeper' in normalizedOld, false, '旧记录仍为未指定');

  const entries = [normalized, afterRename, current, normalizedOld];
  const total = Core.totalCents(entries);
  const summary = Core.summarizeByCategory(entries);
  assert.equal(total, 4600);
  assert.equal(summary.total, total);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount]),
    [
      ['餐饮', 3300],
      ['交通', 1000],
      ['购物', 300]
    ]
  );
});

test('#11 表单校验：记账人默认、非法值被拒并返回错误码', () => {
  const options = {
    categories: Core.DEFAULT_CATEGORIES.slice(),
    defaultCategory: '其他',
    bookkeepers: ['我', '小明'],
    defaultBookkeeper: '我'
  };

  const valid = Core.validateDraft(
    { amount: '10', category: '餐饮', date: '2026-12-01', bookkeeper: '小明' },
    options
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.value.bookkeeper, '小明');

  const invalid = Core.validateDraft(
    { amount: '10', category: '餐饮', date: '2026-12-01', bookkeeper: '幽灵' },
    options
  );
  assert.equal(invalid.ok, false);
  assert.equal(invalid.errors.bookkeeper, 'invalid');

  const fallback = Core.validateDraft(
    { amount: '10', category: '餐饮', date: '2026-12-01', bookkeeper: '' },
    options
  );
  assert.equal(fallback.ok, true);
  assert.equal(fallback.value.bookkeeper, '我');

  const spaced = Core.validateDraft(
    { amount: '10', category: '餐饮', date: '2026-12-01', bookkeeper: ' 小明 ' },
    options
  );
  assert.equal(spaced.ok, true);
  assert.equal(spaced.value.bookkeeper, '小明');
});

test('#11 记账人保留名「未指定」新增与改名都被拒，正常名字不受影响', () => {
  const base = ['我', '小明'];

  ['未指定', ' 未指定 ', '　未　指定　', '未 指定'].forEach((raw) => {
    const result = Core.addBookkeeper(base, raw);
    assert.equal(result.ok, false, '输入 ' + JSON.stringify(raw) + ' 应被拒绝');
    assert.equal(result.error, 'reserved');
    assert.deepEqual(result.bookkeepers, base);
  });

  const normal = Core.addBookkeeper(base, '未指定的人');
  assert.equal(normal.ok, true);
  assert.equal(normal.name, '未指定的人');

  const normalShort = Core.addBookkeeper(base, '指定');
  assert.equal(normalShort.ok, true);

  ['未指定', ' 未指定 ', '　未　指定　', '未 指定'].forEach((raw) => {
    const result = Core.renameBookkeeper(base, '小明', raw);
    assert.equal(result.ok, false, '改名为 ' + JSON.stringify(raw) + ' 应被拒绝');
    assert.equal(result.error, 'reserved');
    assert.equal(result.renamed, false);
    assert.deepEqual(result.bookkeepers, base);
  });

  const renameNormal = Core.renameBookkeeper(base, '小明', '小明子');
  assert.equal(renameNormal.ok, true);
  assert.equal(renameNormal.name, '小明子');
  assert.equal(base[1], '小明', '原记账人列表不被修改');
});

test('#14 四种心情以内部值存取，未选/缺失/非法值都按未记录处理', () => {
  assert.deepEqual(Core.MOOD_VALUES, ['happy', 'calm', 'heartache', 'impulsive']);
  Core.MOOD_VALUES.forEach((value) => {
    assert.equal(Core.normalizeMood(value), value);
  });
  assert.equal(Core.normalizeMood(null), '');
  assert.equal(Core.normalizeMood(undefined), '');
  assert.equal(Core.normalizeMood(123), '');
  assert.equal(Core.normalizeMood('unknown'), '');
  assert.equal(Core.normalizeMood(Core.MOOD_FILTER_UNRECORDED), '');
  assert.equal(Core.MOOD_VALUES.includes(Core.MOOD_FILTER_UNRECORDED), false, '筛选值与心情内部值不冲突');

  assert.equal(Core.moodLabel('happy'), '😄 开心');
  assert.equal(Core.moodLabel('calm'), '🙂 平静');
  assert.equal(Core.moodLabel('heartache'), '😣 心疼');
  assert.equal(Core.moodLabel('impulsive'), '😡 冲动');
  assert.equal(Core.moodLabel(''), Core.UNRECORDED_MOOD_LABEL);
  assert.equal(Core.moodLabel(undefined), '未记录');
  assert.equal(Core.moodLabel('unknown'), '未记录');

  const happy = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01', mood: 'happy' });
  assert.equal(happy.ok, true);
  assert.equal(happy.value.mood, 'happy');

  // 不传心情、传空值、传非法值都不阻断提交，按未记录处理。
  const omitted = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01' });
  assert.equal(omitted.ok, true);
  assert.equal('mood' in omitted.value, false);
  const blank = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01', mood: '' });
  assert.equal(blank.ok, true);
  assert.equal('mood' in blank.value, false);
  const illegal = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01', mood: 'ecstatic' });
  assert.equal(illegal.ok, true);
  assert.deepEqual(illegal.errors, {});
  assert.equal('mood' in illegal.value, false);

  // 持久化往返：四种心情都能读回，没选的那条保持没有 mood 字段。
  const storage = makeStorage();
  const entries = [
    entry(1000, '餐饮', { id: 'a', mood: 'happy' }),
    entry(2000, '交通', { id: 'b', mood: 'calm' }),
    entry(3000, '购物', { id: 'c', mood: 'heartache' }),
    entry(4000, '住房', { id: 'd', mood: 'impulsive' }),
    entry(5000, '娱乐', { id: 'e' })
  ];
  assert.equal(Core.saveEntries(storage, entries), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.entries, entries);
  assert.deepEqual(
    loaded.entries.map((item) => item.mood),
    ['happy', 'calm', 'heartache', 'impulsive', undefined]
  );
  assert.equal('mood' in loaded.entries[4], false);
});

test('#14 旧数据没有心情：不补字段、不计修复、不改写，合计与分类统计不受影响', () => {
  const raw = [
    { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
    { id: 'new-1', amount: 1000, category: '交通', date: '2026-12-01', note: '新记录', mood: 'calm' }
  ];
  const sanitized = Core.sanitizeEntries(raw, { today: '2026-12-01' });
  assert.equal(sanitized.repaired, 0, '缺心情不算字段缺失修复');
  assert.equal(sanitized.dropped, 0);
  assert.equal('mood' in sanitized.entries[0], false, '旧记录保持未记录');
  assert.equal(sanitized.entries[1].mood, 'calm');

  // 加载旧数据不产生修复提示，也不会改写存储。
  const storage = makeStorage({ [Core.STORAGE_KEY]: JSON.stringify(raw) });
  const before = storage.getItem(Core.STORAGE_KEY);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.equal(storage.getItem(Core.STORAGE_KEY), before, '读取时不改写原始数据');

  // 非法心情同样按未记录：忽略、不计修复、可重复读取。
  const invalidRaw = [
    { id: 'x', amount: 100, category: '餐饮', date: '2026-12-01', note: '', mood: 'ecstatic' },
    { id: 'y', amount: 200, category: '餐饮', date: '2026-12-01', note: '', mood: 42 },
    { id: 'z', amount: 300, category: '餐饮', date: '2026-12-01', note: '', mood: null }
  ];
  const invalid = Core.sanitizeEntries(invalidRaw, { today: '2026-12-01' });
  assert.equal(invalid.repaired, 0, '非法心情不按修复处理');
  assert.equal(invalid.entries.length, 3);
  invalid.entries.forEach((item) => {
    assert.equal('mood' in item, false);
  });
  const again = Core.sanitizeEntries(invalid.entries, { today: '2026-12-01' });
  assert.deepEqual(again.entries, invalid.entries);
  assert.equal(again.repaired, 0);

  const total = Core.totalCents(invalid.entries);
  assert.equal(total, 600);
  const summary = Core.summarizeByCategory(invalid.entries);
  assert.equal(summary.total, total);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [['餐饮', 600, 3]]
  );
});

test('#14 按心情筛选：全部、单个心情、未记录、未知值', () => {
  const entries = [
    entry(100, '餐饮', { id: 'happy-1', mood: 'happy' }),
    entry(200, '餐饮', { id: 'calm-1', mood: 'calm' }),
    entry(300, '交通', { id: 'none-1' }),
    entry(400, '交通', { id: 'bad-1', mood: 'ecstatic' })
  ];

  assert.deepEqual(
    Core.filterEntriesByMood(entries, '').map((item) => item.id),
    ['happy-1', 'calm-1', 'none-1', 'bad-1']
  );
  assert.deepEqual(
    Core.filterEntriesByMood(entries, 'happy').map((item) => item.id),
    ['happy-1']
  );
  assert.deepEqual(
    Core.filterEntriesByMood(entries, 'calm').map((item) => item.id),
    ['calm-1']
  );
  assert.deepEqual(Core.filterEntriesByMood(entries, 'heartache'), []);
  assert.deepEqual(
    Core.filterEntriesByMood(entries, Core.MOOD_FILTER_UNRECORDED).map((item) => item.id),
    ['none-1', 'bad-1'],
    '缺失与非法值都算未记录'
  );
  assert.deepEqual(Core.filterEntriesByMood(entries, 'unknown'), [], '未知筛选值不匹配任何记录');
  assert.equal(entries.length, 4, '原数组不被修改');
});

test('#14 三滤镜组合：分类 × 记账人 × 心情按 AND 生效', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', bookkeeper: '我', mood: 'happy' }),
    entry(2000, '餐饮', { id: 'b', bookkeeper: '小明', mood: 'happy' }),
    entry(3000, '交通', { id: 'c', bookkeeper: '我', mood: 'happy' }),
    entry(4000, '餐饮', { id: 'd', bookkeeper: '我', mood: 'calm' }),
    entry(5000, '餐饮', { id: 'e', bookkeeper: '我' })
  ];
  const ids = (filters) => Core.filterEntries(entries, filters).map((item) => item.id);

  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(ids({ category: '餐饮' }), ['a', 'b', 'd', 'e']);
  assert.deepEqual(ids({ bookkeeper: '小明' }), ['b']);
  assert.deepEqual(ids({ mood: 'happy' }), ['a', 'b', 'c']);
  assert.deepEqual(ids({ mood: Core.MOOD_FILTER_UNRECORDED }), ['e']);
  assert.deepEqual(ids({ category: '餐饮', bookkeeper: '我', mood: 'happy' }), ['a']);
  assert.deepEqual(ids({ category: '餐饮', bookkeeper: '小明', mood: 'happy' }), ['b']);
  assert.deepEqual(ids({ category: '交通', bookkeeper: '我', mood: 'happy' }), ['c']);
  assert.deepEqual(ids({ category: '餐饮', bookkeeper: '小明', mood: 'calm' }), [], '三滤镜无交集时为空');
  assert.deepEqual(ids({ category: '餐饮', mood: 'heartache' }), []);
  assert.deepEqual(
    ids({ mood: 'happy', bookkeeper: '我', category: '餐饮' }),
    ids({ category: '餐饮', bookkeeper: '我', mood: 'happy' }),
    '筛选顺序不影响结果'
  );
  assert.deepEqual(ids({ bookkeeper: Core.BOOKKEEPER_FILTER_UNASSIGNED, mood: 'happy' }), []);
  assert.deepEqual(ids({ category: '餐饮', mood: 'unknown' }), [], '未知心情筛选值不匹配');
  assert.equal(entries.length, 5);
  assert.deepEqual(
    entries.map((item) => item.id),
    ['a', 'b', 'c', 'd', 'e'],
    '原数组不被修改'
  );
});

test('#14 心情不参与合计与分类统计', () => {
  const withMoods = [
    entry(1000, '餐饮', { id: 'a', mood: 'happy' }),
    entry(2000, '交通', { id: 'b', mood: 'heartache' }),
    entry(3000, '餐饮', { id: 'c' })
  ];
  const withoutMoods = withMoods.map((item) => {
    const copy = Object.assign({}, item);
    delete copy.mood;
    return copy;
  });

  assert.equal(Core.totalCents(withMoods), 6000);
  assert.equal(Core.totalCents(withMoods), Core.totalCents(withoutMoods));
  assert.deepEqual(Core.summarizeByCategory(withMoods), Core.summarizeByCategory(withoutMoods));
  assert.deepEqual(
    Core.summarizeByCategory(withMoods).rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['餐饮', 4000, 2],
      ['交通', 2000, 1]
    ]
  );
});

test('#14 撤销删除连同心情一起恢复', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', mood: 'impulsive' }),
    entry(2000, '交通', { id: 'b' })
  ];
  const removed = Core.removeEntryById(entries, 'a');
  assert.equal(removed.removed.mood, 'impulsive');

  const restored = Core.insertEntryAt(removed.entries, removed.removed, removed.index);
  assert.deepEqual(
    restored.map((item) => item.id),
    ['a', 'b']
  );
  assert.equal(restored[0].mood, 'impulsive');

  // 撤销时按当前分类/记账人归一化不会丢掉心情。
  const normalized = Core.normalizeEntryBookkeeper(
    Core.normalizeEntryCategory(removed.removed, {
      categories: ['餐饮', '交通'],
      defaultCategory: '餐饮'
    }),
    { bookkeepers: ['我', '小明'], defaultBookkeeper: '我' }
  );
  assert.equal(normalized.mood, 'impulsive');
  assert.equal(normalized.amount, 1000);

  const storage = makeStorage();
  assert.equal(Core.saveEntries(storage, restored), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.entries[0].mood, 'impulsive');
});

test('#15 五种天气以内部值存取，允许值由清单派生，未选/缺失/非法值都按未记录处理', () => {
  // 单一清单派生允许值：改清单即可，不需要同步第二份列表。
  assert.deepEqual(
    Core.WEATHERS.map((item) => item.value),
    ['sunny', 'cloudy', 'overcast', 'rain', 'snow']
  );
  assert.deepEqual(Core.WEATHER_VALUES, Core.WEATHERS.map((item) => item.value));
  assert.equal(new Set(Core.WEATHER_VALUES).size, Core.WEATHER_VALUES.length, '允许值不重复');

  Core.WEATHER_VALUES.forEach((value) => {
    assert.equal(Core.normalizeWeather(value), value);
  });
  assert.equal(Core.normalizeWeather(' sunny '), 'sunny', '首尾空白会被去掉');
  assert.equal(Core.normalizeWeather(null), '');
  assert.equal(Core.normalizeWeather(undefined), '');
  assert.equal(Core.normalizeWeather(123), '');
  assert.equal(Core.normalizeWeather('unknown'), '');
  // 大小写错误属于非法值，按未记录处理。
  assert.equal(Core.normalizeWeather('Sunny'), '');
  assert.equal(Core.normalizeWeather('RAIN'), '');
  assert.equal(Core.normalizeWeather(Core.WEATHER_FILTER_UNRECORDED), '');
  assert.equal(
    Core.WEATHER_VALUES.includes(Core.WEATHER_FILTER_UNRECORDED),
    false,
    '筛选值与天气内部值不冲突'
  );
  assert.equal(
    Core.WEATHER_VALUES.some((value) => Core.MOOD_VALUES.includes(value)),
    false,
    '天气不混用心情的内部值'
  );

  assert.equal(Core.weatherLabel('sunny'), '☀️ 晴');
  assert.equal(Core.weatherLabel('cloudy'), '⛅ 多云');
  assert.equal(Core.weatherLabel('overcast'), '☁️ 阴');
  assert.equal(Core.weatherLabel('rain'), '🌧️ 雨');
  assert.equal(Core.weatherLabel('snow'), '❄️ 雪');
  assert.equal(Core.weatherLabel(''), Core.UNRECORDED_WEATHER_LABEL);
  assert.equal(Core.weatherLabel(undefined), '未记录');
  assert.equal(Core.weatherLabel('Sunny'), '未记录');

  const sunny = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01', weather: 'sunny' });
  assert.equal(sunny.ok, true);
  assert.equal(sunny.value.weather, 'sunny');

  // 不传天气、传空值、传非法值都不阻断提交，按未记录处理。
  const omitted = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01' });
  assert.equal(omitted.ok, true);
  assert.equal('weather' in omitted.value, false);
  const blank = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01', weather: '' });
  assert.equal(blank.ok, true);
  assert.equal('weather' in blank.value, false);
  const illegal = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01', weather: 'Sunny' });
  assert.equal(illegal.ok, true);
  assert.deepEqual(illegal.errors, {});
  assert.equal('weather' in illegal.value, false);

  // 持久化往返：五种天气都能读回，没选的那条保持没有 weather 字段。
  const storage = makeStorage();
  const entries = [
    entry(1000, '餐饮', { id: 'a', weather: 'sunny' }),
    entry(2000, '交通', { id: 'b', weather: 'cloudy' }),
    entry(3000, '购物', { id: 'c', weather: 'overcast' }),
    entry(4000, '住房', { id: 'd', weather: 'rain' }),
    entry(5000, '娱乐', { id: 'e', weather: 'snow' }),
    entry(6000, '其他', { id: 'f' })
  ];
  assert.equal(Core.saveEntries(storage, entries), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.entries, entries);
  assert.deepEqual(
    loaded.entries.map((item) => item.weather),
    ['sunny', 'cloudy', 'overcast', 'rain', 'snow', undefined]
  );
  assert.equal('weather' in loaded.entries[5], false);
});

test('#15 旧数据没有天气：不补字段、不计修复、不改写，合计与分类统计不受影响', () => {
  const raw = [
    { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
    { id: 'new-1', amount: 1000, category: '交通', date: '2026-12-01', note: '新记录', weather: 'rain' }
  ];
  const sanitized = Core.sanitizeEntries(raw, { today: '2026-12-01' });
  assert.equal(sanitized.repaired, 0, '缺天气不算字段缺失修复');
  assert.equal(sanitized.dropped, 0);
  assert.equal('weather' in sanitized.entries[0], false, '旧记录保持未记录');
  assert.equal(sanitized.entries[1].weather, 'rain');

  // 加载旧数据不产生修复提示，也不会改写存储。
  const storage = makeStorage({ [Core.STORAGE_KEY]: JSON.stringify(raw) });
  const before = storage.getItem(Core.STORAGE_KEY);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.equal(storage.getItem(Core.STORAGE_KEY), before, '读取时不改写原始数据');

  // 非法天气（含大小写错误）同样按未记录：忽略、不计修复、可重复读取。
  const invalidRaw = [
    { id: 'x', amount: 100, category: '餐饮', date: '2026-12-01', note: '', weather: 'Sunny' },
    { id: 'y', amount: 200, category: '餐饮', date: '2026-12-01', note: '', weather: 42 },
    { id: 'z', amount: 300, category: '餐饮', date: '2026-12-01', note: '', weather: null }
  ];
  const invalid = Core.sanitizeEntries(invalidRaw, { today: '2026-12-01' });
  assert.equal(invalid.repaired, 0, '非法天气不按修复处理');
  assert.equal(invalid.entries.length, 3);
  invalid.entries.forEach((item) => {
    assert.equal('weather' in item, false);
  });
  const again = Core.sanitizeEntries(invalid.entries, { today: '2026-12-01' });
  assert.deepEqual(again.entries, invalid.entries);
  assert.equal(again.repaired, 0);

  const total = Core.totalCents(invalid.entries);
  assert.equal(total, 600);
  const summary = Core.summarizeByCategory(invalid.entries);
  assert.equal(summary.total, total);
  assert.deepEqual(
    summary.rows.map((row) => [row.category, row.amount, row.count]),
    [['餐饮', 600, 3]]
  );
});

test('#15 按天气筛选：全部、单个天气、未记录、未知值', () => {
  const entries = [
    entry(100, '餐饮', { id: 'sunny-1', weather: 'sunny' }),
    entry(200, '餐饮', { id: 'rain-1', weather: 'rain' }),
    entry(300, '交通', { id: 'none-1' }),
    entry(400, '交通', { id: 'bad-1', weather: 'Sunny' })
  ];

  assert.deepEqual(
    Core.filterEntriesByWeather(entries, '').map((item) => item.id),
    ['sunny-1', 'rain-1', 'none-1', 'bad-1']
  );
  assert.deepEqual(
    Core.filterEntriesByWeather(entries, 'sunny').map((item) => item.id),
    ['sunny-1']
  );
  assert.deepEqual(
    Core.filterEntriesByWeather(entries, 'rain').map((item) => item.id),
    ['rain-1']
  );
  assert.deepEqual(Core.filterEntriesByWeather(entries, 'snow'), []);
  assert.deepEqual(
    Core.filterEntriesByWeather(entries, Core.WEATHER_FILTER_UNRECORDED).map((item) => item.id),
    ['none-1', 'bad-1'],
    '缺失与非法值都算未记录'
  );
  assert.deepEqual(Core.filterEntriesByWeather(entries, 'unknown'), [], '未知筛选值不匹配任何记录');
  assert.deepEqual(Core.filterEntriesByWeather(entries, 'Sunny'), [], '大小写错误的筛选值不匹配任何记录');
  assert.equal(entries.length, 4, '原数组不被修改');
});

test('#15 四滤镜组合：分类 × 记账人 × 心情 × 天气按 AND 生效', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', bookkeeper: '我', mood: 'happy', weather: 'sunny' }),
    entry(2000, '餐饮', { id: 'b', bookkeeper: '小明', mood: 'happy', weather: 'sunny' }),
    entry(3000, '交通', { id: 'c', bookkeeper: '我', mood: 'happy', weather: 'rain' }),
    entry(4000, '餐饮', { id: 'd', bookkeeper: '我', mood: 'calm', weather: 'sunny' }),
    entry(5000, '餐饮', { id: 'e', bookkeeper: '我' }),
    entry(6000, '餐饮', { id: 'f', bookkeeper: '我', mood: 'happy', weather: 'Sunny' })
  ];
  const ids = (filters) => Core.filterEntries(entries, filters).map((item) => item.id);

  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(ids({ weather: 'sunny' }), ['a', 'b', 'd']);
  assert.deepEqual(ids({ weather: Core.WEATHER_FILTER_UNRECORDED }), ['e', 'f']);
  assert.deepEqual(ids({ category: '餐饮', weather: 'sunny' }), ['a', 'b', 'd']);
  assert.deepEqual(ids({ bookkeeper: '我', mood: 'happy', weather: 'sunny' }), ['a']);
  assert.deepEqual(ids({ category: '餐饮', bookkeeper: '我', mood: 'calm', weather: 'sunny' }), ['d']);
  assert.deepEqual(
    ids({ category: '餐饮', bookkeeper: '小明', mood: 'happy', weather: 'rain' }),
    [],
    '四滤镜无交集时为空'
  );
  assert.deepEqual(
    ids({ category: '餐饮', mood: 'happy', weather: Core.WEATHER_FILTER_UNRECORDED }),
    ['f']
  );
  assert.deepEqual(ids({ mood: 'happy', bookkeeper: '我', weather: 'sunny', category: '餐饮' }), ['a']);
  assert.deepEqual(
    ids({ weather: 'sunny', mood: 'happy', bookkeeper: '我', category: '餐饮' }),
    ids({ category: '餐饮', bookkeeper: '我', mood: 'happy', weather: 'sunny' }),
    '筛选顺序不影响结果'
  );
  assert.deepEqual(ids({ category: '餐饮', weather: 'unknown' }), [], '未知天气筛选值不匹配');
  assert.equal(entries.length, 6);
  assert.deepEqual(
    entries.map((item) => item.id),
    ['a', 'b', 'c', 'd', 'e', 'f'],
    '原数组不被修改'
  );
});

test('#15 天气不参与合计与分类统计', () => {
  const withWeathers = [
    entry(1000, '餐饮', { id: 'a', weather: 'sunny' }),
    entry(2000, '交通', { id: 'b', weather: 'rain' }),
    entry(3000, '餐饮', { id: 'c' })
  ];
  const withoutWeathers = withWeathers.map((item) => {
    const copy = Object.assign({}, item);
    delete copy.weather;
    return copy;
  });

  assert.equal(Core.totalCents(withWeathers), 6000);
  assert.equal(Core.totalCents(withWeathers), Core.totalCents(withoutWeathers));
  assert.deepEqual(Core.summarizeByCategory(withWeathers), Core.summarizeByCategory(withoutWeathers));
  assert.deepEqual(
    Core.summarizeByCategory(withWeathers).rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['餐饮', 4000, 2],
      ['交通', 2000, 1]
    ]
  );
});

test('#15 撤销删除连同天气一起恢复', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', weather: 'snow', mood: 'happy' }),
    entry(2000, '交通', { id: 'b' })
  ];
  const removed = Core.removeEntryById(entries, 'a');
  assert.equal(removed.removed.weather, 'snow');

  const restored = Core.insertEntryAt(removed.entries, removed.removed, removed.index);
  assert.deepEqual(
    restored.map((item) => item.id),
    ['a', 'b']
  );
  assert.equal(restored[0].weather, 'snow');
  assert.equal(restored[0].mood, 'happy');

  // 撤销时按当前分类/记账人归一化不会丢掉天气。
  const normalized = Core.normalizeEntryBookkeeper(
    Core.normalizeEntryCategory(removed.removed, {
      categories: ['餐饮', '交通'],
      defaultCategory: '餐饮'
    }),
    { bookkeepers: ['我', '小明'], defaultBookkeeper: '我' }
  );
  assert.equal(normalized.weather, 'snow');
  assert.equal(normalized.amount, 1000);

  const storage = makeStorage();
  assert.equal(Core.saveEntries(storage, restored), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.entries[0].weather, 'snow');
});

test('#16 地点按码点裁剪：去首尾空白，空白/超长/非字符串都视为未记录', () => {
  assert.equal(Core.MAX_PLACE_LENGTH, 20);
  assert.equal(Core.normalizePlace('公司'), '公司');
  assert.equal(Core.normalizePlace('  公司  '), '公司');
  assert.equal(Core.normalizePlace('　公司　'), '公司');
  assert.equal(Core.normalizePlace('地铁 站'), '地铁 站', '内部空格保留');
  assert.equal(Core.normalizePlace('一'.repeat(20)), '一'.repeat(20));
  assert.equal(Core.normalizePlace('一'.repeat(21)), '');
  assert.equal(Core.normalizePlace('😀'.repeat(20)), '😀'.repeat(20), '按 Unicode 码点计数');
  assert.equal(Core.normalizePlace('😀'.repeat(21)), '');
  assert.equal(Core.normalizePlace('   '), '');
  assert.equal(Core.normalizePlace('　　'), '');
  assert.equal(Core.normalizePlace(''), '');
  assert.equal(Core.normalizePlace(null), '');
  assert.equal(Core.normalizePlace(undefined), '');
  assert.equal(Core.normalizePlace(42), '');
  assert.equal(Core.normalizePlace({ place: '公司' }), '');

  assert.equal(Core.placeLabel('公司'), '公司');
  assert.equal(Core.placeLabel('  公司  '), '公司');
  assert.equal(Core.placeLabel(''), Core.UNRECORDED_PLACE_LABEL);
  assert.equal(Core.placeLabel(undefined), '未记录');
  assert.equal(Core.placeLabel('一'.repeat(21)), '未记录');
});

test('#16 表单校验：地点不填可提交，只有空白/超长被拦下并给出错误码', () => {
  const base = { amount: '10', category: '餐饮', date: '2026-12-01' };

  const omitted = Core.validateDraft(base);
  assert.equal(omitted.ok, true);
  assert.equal('place' in omitted.value, false);

  const blank = Core.validateDraft(Object.assign({}, base, { place: '' }));
  assert.equal(blank.ok, true);
  assert.equal('place' in blank.value, false);

  const trimmed = Core.validateDraft(Object.assign({}, base, { place: '  公司  ' }));
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.value.place, '公司');

  const fullWidthTrimmed = Core.validateDraft(Object.assign({}, base, { place: '　地铁 站　' }));
  assert.equal(fullWidthTrimmed.ok, true);
  assert.equal(fullWidthTrimmed.value.place, '地铁 站');

  const exactly20 = Core.validateDraft(Object.assign({}, base, { place: '一'.repeat(20) }));
  assert.equal(exactly20.ok, true);
  assert.equal(exactly20.value.place, '一'.repeat(20));

  const spaces = Core.validateDraft(Object.assign({}, base, { place: '   ' }));
  assert.equal(spaces.ok, false);
  assert.equal(spaces.errors.place, 'empty');
  assert.equal(spaces.value, null);

  const tooLong = Core.validateDraft(Object.assign({}, base, { place: '一'.repeat(21) }));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.errors.place, 'too-long');

  const nonString = Core.validateDraft(Object.assign({}, base, { place: 42 }));
  assert.equal(nonString.ok, false);
  assert.equal(nonString.errors.place, 'invalid');
});

test('#16 地点保留名「未记录」与 __unrecorded__ 被拒，普通地名不受影响', () => {
  const base = { amount: '10', category: '餐饮', date: '2026-12-01' };
  const reserved = [
    '未记录',
    ' 未记录 ',
    '　未记录　',
    '未　记录',
    '未 记 录',
    '　未　记　录　',
    '__unrecorded__',
    ' __unrecorded__ ',
    '　__unrecorded__　',
    '__unrecorded __',
    '__ unrecorded__',
    '__un\trecorded__'
  ];
  reserved.forEach((raw) => {
    const result = Core.validateDraft(Object.assign({}, base, { place: raw }));
    assert.equal(result.ok, false, '输入 ' + JSON.stringify(raw) + ' 应被拒绝');
    assert.equal(result.errors.place, 'reserved', '输入 ' + JSON.stringify(raw) + ' 的错误码');
    assert.equal(result.value, null);
  });

  const allowed = [
    ['未记录的店', '未记录的店'],
    [' 未记录的店 ', '未记录的店'],
    ['未记录店', '未记录店'],
    ['记录', '记录'],
    ['unrecorded', 'unrecorded'],
    ['__x__', '__x__'],
    ['__unrecorded___', '__unrecorded___'],
    ['未记录 的店', '未记录 的店']
  ];
  allowed.forEach(([raw, expected]) => {
    const result = Core.validateDraft(Object.assign({}, base, { place: raw }));
    assert.equal(result.ok, true, '输入 ' + JSON.stringify(raw) + ' 应被接受');
    assert.equal(result.value.place, expected);
  });

  // 空白归一键只用于保留名比较，不改变普通地点的保存值。
  assert.equal(Core.placeKey('　未　记　录　'), '未记录');
  assert.equal(Core.placeKey(' __unrecorded__ '), '__unrecorded__');
  assert.equal(Core.placeKey('未记录的店'), '未记录的店');
  assert.equal(Core.placeKey(null), '');
});

test('#16 地点随记录持久化；旧数据缺地点不补字段、不计修复、不改写', () => {
  const storage = makeStorage();
  const entries = [
    entry(1000, '餐饮', { id: 'a', place: '公司' }),
    entry(2000, '交通', { id: 'b' })
  ];
  assert.equal(Core.saveEntries(storage, entries), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.entries, entries);
  assert.equal('place' in loaded.entries[1], false, '未填地点保持缺字段');
  assert.equal(Core.totalCents(loaded.entries), 3000);

  const raw = [
    { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
    { id: 'new-1', amount: 1000, category: '交通', date: '2026-12-01', note: '新记录', place: ' 公司 ' }
  ];
  const sanitized = Core.sanitizeEntries(raw, { today: '2026-12-01' });
  assert.equal(sanitized.repaired, 0, '缺地点不算字段缺失修复');
  assert.equal(sanitized.dropped, 0);
  assert.equal('place' in sanitized.entries[0], false, '旧记录保持未记录');
  assert.equal(sanitized.entries[1].place, '公司', '读取时去掉首尾空格');

  // 加载旧数据不产生修复提示，也不会改写存储。
  const legacyStorage = makeStorage({ [Core.STORAGE_KEY]: JSON.stringify(raw) });
  const before = legacyStorage.getItem(Core.STORAGE_KEY);
  const legacyLoaded = Core.loadEntries(legacyStorage, { today: '2026-12-01' });
  assert.equal(legacyLoaded.issue, null);
  assert.equal(legacyStorage.getItem(Core.STORAGE_KEY), before, '读取时不改写原始数据');

  // 非法地点（非字符串、超过 20 个码点）同样按未记录：忽略、不计修复、可重复读取。
  const invalidRaw = [
    { id: 'x', amount: 100, category: '餐饮', date: '2026-12-01', note: '', place: 42 },
    { id: 'y', amount: 200, category: '餐饮', date: '2026-12-01', note: '', place: '一'.repeat(21) },
    { id: 'z', amount: 300, category: '餐饮', date: '2026-12-01', note: '', place: '   ' },
    { id: 'w', amount: 400, category: '餐饮', date: '2026-12-01', note: '', place: null }
  ];
  const invalid = Core.sanitizeEntries(invalidRaw, { today: '2026-12-01' });
  assert.equal(invalid.repaired, 0, '非法地点不按修复处理');
  assert.equal(invalid.entries.length, 4);
  invalid.entries.forEach((item) => {
    assert.equal('place' in item, false);
  });
  const again = Core.sanitizeEntries(invalid.entries, { today: '2026-12-01' });
  assert.deepEqual(again.entries, invalid.entries);
  assert.equal(again.repaired, 0);
  assert.equal(Core.totalCents(invalid.entries), 1000);
});

test('#16 地点列表从记录收集：去重、去空、忽略非法值并按中文排序', () => {
  const entries = [
    entry(100, '餐饮', { id: 'a', place: '上海' }),
    entry(100, '餐饮', { id: 'b', place: '北京' }),
    entry(100, '餐饮', { id: 'c', place: ' 上海 ' }),
    entry(100, '餐饮', { id: 'd' }),
    entry(100, '餐饮', { id: 'e', place: '   ' }),
    entry(100, '餐饮', { id: 'f', place: '广州' }),
    entry(100, '餐饮', { id: 'g', place: 42 }),
    entry(100, '餐饮', { id: 'h', place: '一'.repeat(21) }),
    null
  ];
  assert.deepEqual(Core.collectPlaces(entries), ['北京', '广州', '上海']);
  assert.deepEqual(Core.collectPlaces([]), []);
  assert.deepEqual(Core.collectPlaces(null), []);

  // 记录删除后地点列表同步消失；筛选不再命中任何记录（界面据此回退「全部」）。
  const removed = Core.removeEntryById(entries, 'b');
  assert.deepEqual(Core.collectPlaces(removed.entries), ['广州', '上海']);
  assert.deepEqual(Core.filterEntries(removed.entries, { place: '北京' }), []);
});

test('#16 按地点筛选：全部、单个地点、未记录、未知值', () => {
  const entries = [
    entry(100, '餐饮', { id: 'company-1', place: '公司' }),
    entry(200, '餐饮', { id: 'subway-1', place: '地铁站' }),
    entry(300, '交通', { id: 'none-1' }),
    entry(400, '交通', { id: 'bad-1', place: '一'.repeat(21) }),
    entry(500, '交通', { id: 'blank-1', place: '   ' })
  ];

  assert.deepEqual(
    Core.filterEntriesByPlace(entries, '').map((item) => item.id),
    ['company-1', 'subway-1', 'none-1', 'bad-1', 'blank-1']
  );
  assert.deepEqual(
    Core.filterEntriesByPlace(entries, '公司').map((item) => item.id),
    ['company-1']
  );
  assert.deepEqual(
    Core.filterEntriesByPlace(entries, ' 公司 ').map((item) => item.id),
    ['company-1'],
    '筛选值同样去掉首尾空格'
  );
  assert.deepEqual(Core.filterEntriesByPlace(entries, '地铁站').map((item) => item.id), ['subway-1']);
  assert.deepEqual(
    Core.filterEntriesByPlace(entries, Core.PLACE_FILTER_UNRECORDED).map((item) => item.id),
    ['none-1', 'bad-1', 'blank-1'],
    '缺失、空白与非法值都算未记录'
  );
  assert.deepEqual(Core.filterEntriesByPlace(entries, '不存在'), [], '未知筛选值不匹配任何记录');
  assert.deepEqual(
    Core.filterEntriesByPlace(entries, '一'.repeat(21)),
    [],
    '超长筛选值不匹配任何记录'
  );
  assert.equal(entries.length, 5, '原数组不被修改');
});

test('#16 五滤镜组合：分类 × 记账人 × 心情 × 天气 × 地点按 AND 生效', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', bookkeeper: '我', mood: 'happy', weather: 'sunny', place: '公司' }),
    entry(2000, '餐饮', { id: 'b', bookkeeper: '小明', mood: 'happy', weather: 'sunny', place: '公司' }),
    entry(3000, '交通', { id: 'c', bookkeeper: '我', mood: 'happy', weather: 'rain', place: '地铁站' }),
    entry(4000, '餐饮', { id: 'd', bookkeeper: '我', mood: 'calm', weather: 'sunny', place: '公司' }),
    entry(5000, '餐饮', { id: 'e', bookkeeper: '我' }),
    entry(6000, '餐饮', { id: 'f', bookkeeper: '我', mood: 'happy', weather: 'Sunny', place: '   ' })
  ];
  const ids = (filters) => Core.filterEntries(entries, filters).map((item) => item.id);

  assert.deepEqual(ids({}), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(ids({ place: '公司' }), ['a', 'b', 'd']);
  assert.deepEqual(ids({ place: Core.PLACE_FILTER_UNRECORDED }), ['e', 'f']);
  assert.deepEqual(ids({ category: '餐饮', place: '公司' }), ['a', 'b', 'd']);
  assert.deepEqual(
    ids({ bookkeeper: '我', mood: 'happy', weather: 'sunny', place: '公司' }),
    ['a']
  );
  assert.deepEqual(
    ids({ category: '餐饮', bookkeeper: '我', mood: 'calm', weather: 'sunny', place: '公司' }),
    ['d']
  );
  assert.deepEqual(
    ids({ category: '餐饮', bookkeeper: '小明', mood: 'happy', weather: 'rain', place: '地铁站' }),
    [],
    '五滤镜无交集时为空'
  );
  assert.deepEqual(
    ids({ category: '餐饮', mood: 'happy', weather: Core.WEATHER_FILTER_UNRECORDED, place: Core.PLACE_FILTER_UNRECORDED }),
    ['f']
  );
  assert.deepEqual(
    ids({ place: '公司', weather: 'sunny', mood: 'happy', bookkeeper: '我', category: '餐饮' }),
    ids({ category: '餐饮', bookkeeper: '我', mood: 'happy', weather: 'sunny', place: '公司' }),
    '筛选顺序不影响结果'
  );
  assert.deepEqual(ids({ category: '餐饮', place: '不存在' }), [], '未知地点筛选值不匹配');
  assert.equal(entries.length, 6);
  assert.deepEqual(
    entries.map((item) => item.id),
    ['a', 'b', 'c', 'd', 'e', 'f'],
    '原数组不被修改'
  );
});

test('#16 地点不参与合计与分类统计', () => {
  const withPlaces = [
    entry(1000, '餐饮', { id: 'a', place: '公司' }),
    entry(2000, '交通', { id: 'b', place: '地铁站' }),
    entry(3000, '餐饮', { id: 'c' })
  ];
  const withoutPlaces = withPlaces.map((item) => {
    const copy = Object.assign({}, item);
    delete copy.place;
    return copy;
  });

  assert.equal(Core.totalCents(withPlaces), 6000);
  assert.equal(Core.totalCents(withPlaces), Core.totalCents(withoutPlaces));
  assert.deepEqual(Core.summarizeByCategory(withPlaces), Core.summarizeByCategory(withoutPlaces));
  assert.deepEqual(
    Core.summarizeByCategory(withPlaces).rows.map((row) => [row.category, row.amount, row.count]),
    [
      ['餐饮', 4000, 2],
      ['交通', 2000, 1]
    ]
  );
});

test('#16 撤销删除连同地点一起恢复', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'a', place: '公司', mood: 'happy', weather: 'sunny' }),
    entry(2000, '交通', { id: 'b' })
  ];
  const removed = Core.removeEntryById(entries, 'a');
  assert.equal(removed.removed.place, '公司');

  const restored = Core.insertEntryAt(removed.entries, removed.removed, removed.index);
  assert.deepEqual(
    restored.map((item) => item.id),
    ['a', 'b']
  );
  assert.equal(restored[0].place, '公司');
  assert.equal(restored[0].mood, 'happy');
  assert.equal(restored[0].weather, 'sunny');

  // 撤销时按当前分类/记账人归一化不会丢掉地点。
  const normalized = Core.normalizeEntryBookkeeper(
    Core.normalizeEntryCategory(removed.removed, {
      categories: ['餐饮', '交通'],
      defaultCategory: '餐饮'
    }),
    { bookkeepers: ['我', '小明'], defaultBookkeeper: '我' }
  );
  assert.equal(normalized.place, '公司');
  assert.equal(normalized.amount, 1000);

  const storage = makeStorage();
  assert.equal(Core.saveEntries(storage, restored), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.entries[0].place, '公司');
});

test('记账人头像：固定八项注册表，内部值稳定且可规范化', () => {
  assert.equal(Core.AVATARS.length, 8);
  assert.deepEqual(
    Core.AVATARS.map((item) => item.value),
    ['fox', 'cat', 'dog', 'panda', 'rabbit', 'bear', 'koala', 'tiger']
  );
  assert.deepEqual(Core.AVATAR_VALUES, Core.AVATARS.map((item) => item.value));
  assert.equal(new Set(Core.AVATAR_VALUES).size, Core.AVATAR_VALUES.length, '头像内部值不重复');

  const fox = Core.AVATARS.find((item) => item.value === 'fox');
  assert.equal(fox.emoji, '🦊');
  assert.equal(fox.label, '狐狸');
  Core.AVATARS.forEach((item) => {
    assert.equal(typeof item.emoji, 'string');
    assert.notEqual(item.emoji, '');
    assert.equal(typeof item.label, 'string');
  });

  Core.AVATAR_VALUES.forEach((value) => {
    assert.equal(Core.normalizeAvatar(value), value);
  });
  assert.equal(Core.normalizeAvatar(' fox '), 'fox', '首尾空白会被去掉');
  assert.equal(Core.normalizeAvatar(null), '');
  assert.equal(Core.normalizeAvatar(undefined), '');
  assert.equal(Core.normalizeAvatar(42), '');
  assert.equal(Core.normalizeAvatar('unknown'), '');
  assert.equal(Core.normalizeAvatar('Foxy'), '', '大小写错误属于非法值');
});

test('头像默认分配按名字码点确定性散列，显式选择优先', () => {
  const first = Core.defaultAvatarFor('我');
  assert.equal(Core.AVATAR_VALUES.includes(first), true);
  assert.equal(Core.defaultAvatarFor('我'), first, '同一名字结果稳定');
  assert.equal(Core.defaultAvatarFor(' 我 '), first, '空白差异不影响结果');
  assert.equal(Core.defaultAvatarFor('小明'), Core.defaultAvatarFor('小明'));
  assert.equal(Core.defaultAvatarFor(''), '');
  assert.equal(Core.defaultAvatarFor(null), '');

  const names = ['我', '小明', '小红', '小李', '张三', '李四'];
  const values = new Set(names.map((name) => Core.defaultAvatarFor(name)));
  assert.ok(values.size > 1, '不同名字不应全部落到同一个头像');

  const avatars = { 我: 'fox' };
  assert.equal(Core.avatarFor('我', avatars), 'fox');
  assert.equal(Core.avatarFor(' 我 ', avatars), 'fox', '按空白归一匹配显式头像');
  assert.equal(Core.avatarFor('小明', avatars), Core.defaultAvatarFor('小明'));
  assert.equal(Core.avatarFor('小明', {}), Core.defaultAvatarFor('小明'));
  assert.equal(Core.avatarFor('小明', null), Core.defaultAvatarFor('小明'));
  assert.equal(Core.avatarFor('', avatars), '');
  assert.equal(Core.avatarFor('我', { 我: 'unknown' }), Core.defaultAvatarFor('我'), '非法显式值按默认处理');
});

test('setBookkeeperAvatar 纯函数：合法值写入新 map，非法值忽略', () => {
  const base = { 我: 'fox' };
  const next = Core.setBookkeeperAvatar(base, '小明', 'cat');
  assert.deepEqual(next, { 我: 'fox', 小明: 'cat' });
  assert.deepEqual(base, { 我: 'fox' }, '原 map 不被修改');
  assert.notEqual(next, base);

  assert.deepEqual(Core.setBookkeeperAvatar(base, ' 小明 ', ' cat '), { 我: 'fox', 小明: 'cat' });
  assert.deepEqual(Core.setBookkeeperAvatar(base, '小明', 'unknown'), base);
  assert.deepEqual(Core.setBookkeeperAvatar(base, '小明', null), base);
  assert.deepEqual(Core.setBookkeeperAvatar(base, '', 'cat'), base);
  assert.deepEqual(Core.setBookkeeperAvatar(base, '  ', 'cat'), base);
  assert.deepEqual(Core.setBookkeeperAvatar(null, '我', 'fox'), { 我: 'fox' });
  assert.deepEqual(Core.setBookkeeperAvatar({ 我: 'unknown' }, '小明', 'cat'), { 小明: 'cat' }, '清洗非法旧值');
});

test('renameBookkeeperAvatar 搬移头像，removeBookkeeperAvatar 删除头像，均不改入参', () => {
  const base = { 我: 'fox', 小明: 'cat' };
  const renamed = Core.renameBookkeeperAvatar(base, '小明', '小李');
  assert.deepEqual(renamed, { 我: 'fox', 小李: 'cat' });
  assert.deepEqual(base, { 我: 'fox', 小明: 'cat' }, '原 map 不被修改');
  assert.deepEqual(Core.renameBookkeeperAvatar(base, ' 小明 ', '小李'), { 我: 'fox', 小李: 'cat' });
  assert.deepEqual(Core.renameBookkeeperAvatar({ 我: 'fox' }, '小明', '小李'), { 我: 'fox' }, '没有显式头像不产生空条目');
  assert.deepEqual(Core.renameBookkeeperAvatar(base, '不存在', '小李'), base);
  assert.deepEqual(Core.renameBookkeeperAvatar(null, '小明', '小李'), {});

  assert.deepEqual(Core.removeBookkeeperAvatar(base, '小明'), { 我: 'fox' });
  assert.deepEqual(base, { 我: 'fox', 小明: 'cat' }, '原 map 不被修改');
  assert.deepEqual(Core.removeBookkeeperAvatar(base, ' 小明 '), { 我: 'fox' });
  assert.deepEqual(Core.removeBookkeeperAvatar(base, '不存在'), base);
  assert.deepEqual(Core.removeBookkeeperAvatar(null, '我'), {});
});

test('sanitizeBookkeepers 保留合法头像、丢弃未知名字与非法值，缺失时为空对象', () => {
  const sanitized = Core.sanitizeBookkeepers({
    version: 1,
    bookkeepers: ['我', '小明'],
    default: '我',
    avatars: { 我: 'fox', 小明: 'unknown', 幽灵: 'cat', ' 小明 ': 'cat' }
  });
  assert.equal(sanitized.issue, null);
  assert.deepEqual(sanitized.bookkeepers, ['我', '小明']);
  assert.deepEqual(sanitized.avatars, { 我: 'fox', 小明: 'cat' });

  const missing = Core.sanitizeBookkeepers({ version: 1, bookkeepers: ['我'], default: '我' });
  assert.equal(missing.issue, null);
  assert.deepEqual(missing.avatars, {});

  [{}, [], 'oops', null].forEach((avatars) => {
    const result = Core.sanitizeBookkeepers({
      version: 1,
      bookkeepers: ['我'],
      default: '我',
      avatars: avatars
    });
    assert.equal(result.issue, null, '坏头像数据不让整份配置回退');
    assert.deepEqual(result.avatars, {});
  });

  const fallback = Core.sanitizeBookkeepers({ version: 2, bookkeepers: ['我'], avatars: { 我: 'fox' } });
  assert.equal(fallback.issue, 'invalid');
  assert.deepEqual(fallback.avatars, {}, '整份配置回退时头像也给空对象');
});

test('saveBookkeepers 写入头像后可由 loadBookkeepers 读回，缺省头像写为空对象', () => {
  const storage = makeStorage();
  assert.equal(Core.saveBookkeepers(storage, ['我', '小明'], '我', { 我: 'fox', 小明: 'cat' }), true);
  const raw = JSON.parse(storage.getItem(Core.BOOKKEEPER_STORAGE_KEY));
  assert.deepEqual(raw.avatars, { 我: 'fox', 小明: 'cat' });

  const loaded = Core.loadBookkeepers(storage);
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.bookkeepers, ['我', '小明']);
  assert.deepEqual(loaded.avatars, { 我: 'fox', 小明: 'cat' });

  const blank = makeStorage();
  assert.equal(Core.saveBookkeepers(blank, ['我'], '我'), true);
  assert.deepEqual(JSON.parse(blank.getItem(Core.BOOKKEEPER_STORAGE_KEY)).avatars, {});
  assert.deepEqual(Core.loadBookkeepers(blank).avatars, {});

  const filtered = makeStorage();
  assert.equal(
    Core.saveBookkeepers(filtered, ['我'], '我', { 我: 'dog', 小明: 'cat', 幽灵: 'unknown' }),
    true
  );
  assert.deepEqual(Core.loadBookkeepers(filtered).avatars, { 我: 'dog' });

  const legacy = makeStorage({
    [Core.BOOKKEEPER_STORAGE_KEY]: JSON.stringify({ version: 1, bookkeepers: ['我'], default: '我' })
  });
  const before = legacy.getItem(Core.BOOKKEEPER_STORAGE_KEY);
  const legacyLoaded = Core.loadBookkeepers(legacy);
  assert.equal(legacyLoaded.issue, null);
  assert.deepEqual(legacyLoaded.avatars, {});
  assert.equal(legacy.getItem(Core.BOOKKEEPER_STORAGE_KEY), before, '读取时不改写原始配置');
});

test('#17 币种常量表：六种 code 与符号固定，未知值一律降级 CNY', () => {
  assert.deepEqual(Core.CURRENCY_CODES, ['CNY', 'USD', 'EUR', 'HKD', 'JPY', 'GBP']);
  assert.equal(Core.DEFAULT_CURRENCY, 'CNY');

  const symbols = {};
  Core.CURRENCIES.forEach((item) => {
    symbols[item.code] = item.symbol;
  });
  assert.deepEqual(symbols, {
    CNY: '¥',
    USD: '$',
    EUR: '€',
    HKD: 'HK$',
    JPY: 'JP¥',
    GBP: '£'
  });
  assert.equal(Core.CURRENCIES.length, Core.CURRENCY_CODES.length);

  Core.CURRENCY_CODES.forEach((code) => {
    assert.equal(Core.normalizeCurrency(code), code);
  });
  // 缺省、非字符串、未知 code、大小写不一致都只认常量表，一律 CNY。
  [null, undefined, '', 'usd', 'RMB', 'CNY ', 7, {}, []].forEach((raw) => {
    assert.equal(Core.normalizeCurrency(raw), 'CNY', String(raw));
  });
  assert.equal(Core.currencySymbol('USD'), '$');
  assert.equal(Core.currencySymbol('XYZ'), '¥');
});

test('#17 旧记录没有 currency：读成 CNY，不补字段不计修复，分组与展示按 CNY', () => {
  const raw = [
    { id: 'old-1', amount: 123456, category: '餐饮', date: '2026-12-01', note: '' },
    { id: 'new-1', amount: 2000, category: '交通', date: '2026-12-01', note: '', currency: 'USD' }
  ];
  const sanitized = Core.sanitizeEntries(raw, { today: '2026-12-01' });
  assert.equal(sanitized.repaired, 0, '缺币种不算字段缺失修复');
  assert.equal(sanitized.dropped, 0);
  assert.equal('currency' in sanitized.entries[0], false, '旧记录不补字段');
  assert.equal(sanitized.entries[1].currency, 'USD');

  const summary = Core.sumByCurrency(sanitized.entries);
  assert.deepEqual(summary.rows.map((row) => row.currency), ['CNY', 'USD']);
  assert.equal(summary.rows[0].amount, 123456, '缺币种按 CNY 汇总');
  assert.equal(summary.mixed, true);
  assert.equal(
    Core.formatCurrency(sanitized.entries[0].amount, sanitized.entries[0].currency),
    '¥1,234.56',
    '缺币种在展示层按 CNY'
  );

  // 持久化往返后旧记录仍不补字段，也不产生修复提示。
  const storage = makeStorage();
  assert.equal(Core.saveEntries(storage, sanitized.entries), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.equal('currency' in loaded.entries[0], false);
  assert.equal(Core.sumByCurrency(loaded.entries).rows[0].currency, 'CNY');
});

test('#17 非法/未知币种降级为 CNY：清洗与表单校验都不阻断提交', () => {
  const raw = [
    { id: 'a', amount: 100, category: '餐饮', date: '2026-12-01', note: '', currency: 'XYZ' },
    { id: 'b', amount: 200, category: '餐饮', date: '2026-12-01', note: '', currency: 'usd' },
    { id: 'c', amount: 300, category: '餐饮', date: '2026-12-01', note: '', currency: 123 },
    { id: 'd', amount: 400, category: '餐饮', date: '2026-12-01', note: '', currency: 'CNY' }
  ];
  const sanitized = Core.sanitizeEntries(raw, { today: '2026-12-01' });
  assert.equal(sanitized.dropped, 0);
  assert.equal(sanitized.repaired, 0, '非法币种降级不记为字段修复');
  assert.deepEqual(
    sanitized.entries.map((item) => item.currency),
    ['CNY', 'CNY', 'CNY', 'CNY']
  );
  const summary = Core.sumByCurrency(sanitized.entries);
  assert.equal(summary.rows.length, 1);
  assert.equal(summary.rows[0].currency, 'CNY');
  assert.equal(summary.rows[0].amount, 1000);
  assert.equal(summary.rows[0].count, 4);

  const invalid = Core.validateDraft({
    amount: '10',
    category: '餐饮',
    date: '2026-12-01',
    currency: 'XYZ'
  });
  assert.equal(invalid.ok, true);
  assert.deepEqual(invalid.errors, {});
  assert.equal(invalid.value.currency, 'CNY');

  const valid = Core.validateDraft({
    amount: '10',
    category: '餐饮',
    date: '2026-12-01',
    currency: 'HKD'
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.value.currency, 'HKD');

  // 不传币种保持旧调用结构：value 里没有 currency 字段，语义为 CNY。
  const omitted = Core.validateDraft({ amount: '10', category: '餐饮', date: '2026-12-01' });
  assert.equal(omitted.ok, true);
  assert.equal('currency' in omitted.value, false);
});

test('#17 按币种分组汇总：CNY 与 USD 各一行，顺序稳定且不混加', () => {
  const entries = [
    entry(1000, '餐饮', { id: 'u1', currency: 'USD' }),
    entry(2500, '交通', { id: 'c1', currency: 'CNY' }),
    entry(500, '购物', { id: 'u2', currency: 'USD' }),
    entry(700, '住房', { id: 'x1', currency: 'ZZZ' }),
    entry(0, '餐饮', { id: 'zero' }),
    { id: 'bad', amount: 12.5, category: '餐饮', date: '2026-12-01' }
  ];
  const result = Core.sumByCurrency(entries);
  assert.deepEqual(result.rows, [
    { currency: 'CNY', symbol: '¥', label: '人民币', amount: 3200, count: 2 },
    { currency: 'USD', symbol: '$', label: '美元', amount: 1500, count: 2 }
  ]);
  assert.equal(result.mixed, true);

  // 输出顺序跟常量表，不跟输入顺序。
  assert.deepEqual(
    Core.sumByCurrency(entries.slice().reverse()).rows.map((row) => row.currency),
    ['CNY', 'USD']
  );

  const single = Core.sumByCurrency([entry(1234, '餐饮', { id: 's', currency: 'CNY' })]);
  assert.equal(single.mixed, false);
  assert.equal(single.rows.length, 1);
  assert.equal(single.rows[0].amount, 1234);

  assert.deepEqual(Core.sumByCurrency(null), { rows: [], mixed: false });
  assert.deepEqual(Core.sumByCurrency([]), { rows: [], mixed: false });

  // totalCents 保留旧语义：不分币种直接相加，只适合单币种账本。
  assert.equal(Core.totalCents(entries), 4700);
});

test('#17 formatCurrency：符号前缀、两位小数、千分位，未知 code 降级 CNY', () => {
  assert.equal(Core.formatCurrency(123456, 'CNY'), '¥1,234.56');
  assert.equal(Core.formatCurrency(123456, 'USD'), '$1,234.56');
  assert.equal(Core.formatCurrency(123456, 'EUR'), '€1,234.56');
  assert.equal(Core.formatCurrency(123456, 'HKD'), 'HK$1,234.56');
  assert.equal(Core.formatCurrency(123456, 'JPY'), 'JP¥1,234.56', 'JPY 也保留两位小数');
  assert.equal(Core.formatCurrency(123456, 'GBP'), '£1,234.56');
  assert.equal(Core.formatCurrency(123456), '¥1,234.56');
  assert.equal(Core.formatCurrency(123456, 'XYZ'), '¥1,234.56');
  assert.equal(Core.formatCurrency(0, 'USD'), '$0.00');
  assert.equal(Core.formatCurrency(5, 'USD'), '$0.05');
  assert.equal(Core.formatCurrency(Number.NaN, 'USD'), '$0.00');
});

test('#17 币种不改变金额解析与整数分存储：旧规则逐项一致', () => {
  assert.deepEqual(Core.parseAmountToCents('12.34'), { ok: true, cents: 1234 });
  assert.deepEqual(Core.parseAmountToCents('0.1'), { ok: true, cents: 10 });
  assert.equal(Core.parseAmountToCents('1.005').code, 'too-many-decimals');
  assert.equal(Core.parseAmountToCents('1e3').code, 'invalid');

  const bad = Core.validateDraft({
    amount: '1.005',
    category: '餐饮',
    date: '2026-12-01',
    currency: 'USD'
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.amount, 'too-many-decimals');

  const good = Core.validateDraft({
    amount: '1234.56',
    category: '餐饮',
    date: '2026-12-01',
    currency: 'USD'
  });
  assert.equal(good.ok, true);
  assert.equal(good.value.amount, 123456, '仍然落到整数分');
  assert.equal(good.value.currency, 'USD');

  // 币种与整数分一起持久化往返，与旧记录混合也不影响解析结果。
  const storage = makeStorage();
  const entries = [
    entry(123456, '餐饮', { id: 'a', currency: 'USD' }),
    entry(1000, '餐饮', { id: 'b' })
  ];
  assert.equal(Core.saveEntries(storage, entries), true);
  const loaded = Core.loadEntries(storage, { today: '2026-12-01' });
  assert.equal(loaded.issue, null);
  assert.deepEqual(loaded.entries, entries);
  assert.equal(Core.totalCents(loaded.entries), 124456);
});
test('皮肤：固定四项清单，内部值稳定，默认墨夜且只有它是深色', () => {
  assert.equal(Core.SKIN_STORAGE_KEY, 'orcabot.ledger.skin.v1');
  assert.equal(Core.SKIN_STORAGE_VERSION, 1);
  assert.equal(Core.DEFAULT_SKIN, 'ink');
  assert.deepEqual(Core.SKIN_VALUES, ['ink', 'paper', 'matcha', 'sakura']);
  assert.deepEqual(
    Core.SKINS.map((skin) => [skin.value, skin.label]),
    [
      ['ink', '墨夜'],
      ['paper', '纸白'],
      ['matcha', '抹茶'],
      ['sakura', '樱花']
    ]
  );
  Core.SKINS.forEach((skin) => {
    assert.equal(Object.isFrozen(skin), true);
    assert.equal(typeof skin.description, 'string');
    assert.ok(skin.description.length > 0);
    assert.ok(skin.scheme === 'dark' || skin.scheme === 'light');
    assert.match(skin.themeColor, /^#[0-9a-f]{6}$/);
    assert.deepEqual(Object.keys(skin.preview).sort(), ['accent', 'bg', 'panel']);
    Object.values(skin.preview).forEach((color) => assert.match(color, /^#[0-9a-f]{6}$/));
  });
  assert.equal(Core.SKINS.filter((skin) => skin.scheme === 'dark').length, 1, '只有墨夜是深色');
  assert.equal(Core.skinInfo(Core.DEFAULT_SKIN), Core.SKINS[0], '默认皮肤排在清单首位');
});

test('normalizeSkin：合法值去空白保留，未知/非字符串回到空串', () => {
  ['ink', 'paper', 'matcha', 'sakura'].forEach((value) => {
    assert.equal(Core.normalizeSkin(value), value);
    assert.equal(Core.normalizeSkin('  ' + value + '\t'), value, '首尾空白不影响');
  });
  ['', '   ', null, undefined, 42, true, {}, [], 'Paper', 'PAPER', 'neon', 'ink-night', '__unrecorded__'].forEach(
    (raw) => {
      assert.equal(Core.normalizeSkin(raw), '', '非法输入 ' + JSON.stringify(raw));
    }
  );
});

test('skinInfo：未知值回退默认皮肤墨夜', () => {
  assert.equal(Core.skinInfo('paper').label, '纸白');
  assert.equal(Core.skinInfo('matcha').scheme, 'light');
  assert.equal(Core.skinInfo('sakura').themeColor, '#fbf0f2');
  assert.equal(Core.skinInfo(' paper '), Core.SKINS[1], '按空白归一匹配');
  assert.equal(Core.skinInfo('neon'), Core.SKINS[0]);
  assert.equal(Core.skinInfo(null), Core.SKINS[0]);
  assert.equal(Core.skinInfo(42).value, 'ink');
});

test('sanitizeSkin：坏结构/缺字段/未知值/版本不符都回退墨夜并标记 invalid', () => {
  assert.deepEqual(Core.sanitizeSkin({ version: 1, skin: 'paper' }), { skin: 'paper', issue: null });
  assert.deepEqual(Core.sanitizeSkin({ version: 1, skin: ' paper ' }), { skin: 'paper', issue: null });
  assert.deepEqual(Core.sanitizeSkin({ version: 1, skin: 'matcha', extra: true }), {
    skin: 'matcha',
    issue: null
  });

  [
    undefined,
    null,
    'oops',
    42,
    [],
    {},
    { skin: 'paper' },
    { version: 1 },
    { version: 1, skin: 'neon' },
    { version: 1, skin: 42 },
    { version: 2, skin: 'paper' },
    { version: '1', skin: 'paper' }
  ].forEach((raw) => {
    assert.deepEqual(Core.sanitizeSkin(raw), { skin: 'ink', issue: 'invalid' }, JSON.stringify(raw));
  });
});

test('loadSkin：无数据回默认且不提示，坏 JSON/未知值/存储异常安全降级且不改写原始数据', () => {
  assert.deepEqual(Core.loadSkin(makeStorage()), { skin: 'ink', issue: null });

  const corrupt = makeStorage({ [Core.SKIN_STORAGE_KEY]: '{oops' });
  assert.deepEqual(Core.loadSkin(corrupt), { skin: 'ink', issue: 'corrupt' });
  assert.equal(corrupt.getItem(Core.SKIN_STORAGE_KEY), '{oops', '读取时不改写原始数据');

  const unknown = makeStorage({ [Core.SKIN_STORAGE_KEY]: JSON.stringify({ version: 1, skin: 'neon' }) });
  const before = unknown.getItem(Core.SKIN_STORAGE_KEY);
  assert.deepEqual(Core.loadSkin(unknown), { skin: 'ink', issue: 'invalid' });
  assert.equal(unknown.getItem(Core.SKIN_STORAGE_KEY), before, '非法值不被修复改写');

  assert.deepEqual(Core.loadSkin(null), { skin: 'ink', issue: 'unavailable' });
  assert.deepEqual(Core.loadSkin({}), { skin: 'ink', issue: 'unavailable' });
  const throwing = {
    getItem() {
      throw new Error('denied');
    }
  };
  assert.deepEqual(Core.loadSkin(throwing), { skin: 'ink', issue: 'unavailable' });
});

test('saveSkin 与 loadSkin 往返一致；非法值与存储异常不写入、不抛错、不动账本数据', () => {
  const storage = makeStorage();
  assert.equal(Core.saveSkin(storage, 'paper'), true);
  assert.deepEqual(JSON.parse(storage.getItem(Core.SKIN_STORAGE_KEY)), { version: 1, skin: 'paper' });
  assert.deepEqual(Core.loadSkin(storage), { skin: 'paper', issue: null });
  assert.equal(Core.saveSkin(storage, ' sakura '), true, '首尾空白归一后保存');
  assert.deepEqual(Core.loadSkin(storage), { skin: 'sakura', issue: null });

  ['neon', '', '   ', null, undefined, 42].forEach((raw) => {
    const blank = makeStorage();
    assert.equal(Core.saveSkin(blank, raw), false, '非法值 ' + JSON.stringify(raw));
    assert.equal(blank.getItem(Core.SKIN_STORAGE_KEY), null, '非法值不写入');
  });
  const throwSet = {
    setItem() {
      throw new Error('quota');
    }
  };
  assert.equal(Core.saveSkin(throwSet, 'ink'), false);
  assert.equal(Core.saveSkin(null, 'ink'), false);
  assert.equal(Core.saveSkin({}, 'ink'), false);

  const seeded = makeStorage({
    [Core.STORAGE_KEY]: JSON.stringify([entry(100, '餐饮')]),
    [Core.CATEGORY_STORAGE_KEY]: JSON.stringify({
      version: 1,
      categories: Core.DEFAULT_CATEGORIES.slice(),
      default: Core.DEFAULT_CATEGORY
    }),
    [Core.BOOKKEEPER_STORAGE_KEY]: JSON.stringify({
      version: 1,
      bookkeepers: Core.DEFAULT_BOOKKEEPERS.slice(),
      default: Core.DEFAULT_BOOKKEEPER
    })
  });
  const keys = ['STORAGE_KEY', 'CATEGORY_STORAGE_KEY', 'BOOKKEEPER_STORAGE_KEY'];
  const before = keys.map((key) => seeded.getItem(Core[key]));
  assert.equal(Core.saveSkin(seeded, 'sakura'), true);
  const after = keys.map((key) => seeded.getItem(Core[key]));
  assert.deepEqual(after, before, '皮肤只写自己的键，不动账本/分类/记账人数据');
  assert.equal(Core.loadEntries(seeded, { today: '2026-12-01' }).entries.length, 1);
  assert.equal(Core.loadSkin(seeded).skin, 'sakura');
});

test('语言：固定两项清单，内部值与 BCP 47 稳定，默认中文', () => {
  assert.equal(Core.LANG_STORAGE_KEY, 'orcabot.ledger.lang.v1');
  assert.equal(Core.LANG_STORAGE_VERSION, 1);
  assert.equal(Core.DEFAULT_LANG, 'zh');
  assert.deepEqual(Core.LANG_VALUES, ['zh', 'en']);
  assert.deepEqual(
    Core.LANGS.map((lang) => [lang.value, lang.label, lang.bcp47]),
    [
      ['zh', '中文', 'zh-CN'],
      ['en', 'English', 'en']
    ]
  );
  Core.LANGS.forEach((lang) => assert.equal(Object.isFrozen(lang), true));
  assert.equal(Core.langInfo(Core.DEFAULT_LANG), Core.LANGS[0], '默认语言排在清单首位');
});

test('normalizeLang 与 langInfo：合法值去空白保留，未知/非字符串回到默认', () => {
  ['zh', 'en'].forEach((value) => {
    assert.equal(Core.normalizeLang(value), value);
    assert.equal(Core.normalizeLang('  ' + value + '\t'), value, '首尾空白不影响');
  });
  ['', '   ', null, undefined, 42, true, {}, [], 'EN', 'En', 'zh-CN', 'fr', '__unrecorded__'].forEach((raw) => {
    assert.equal(Core.normalizeLang(raw), '', '非法输入 ' + JSON.stringify(raw));
  });

  assert.equal(Core.langInfo('en').label, 'English');
  assert.equal(Core.langInfo('en').bcp47, 'en');
  assert.equal(Core.langInfo(' zh ').bcp47, 'zh-CN');
  ['fr', null, 42, undefined].forEach((raw) => {
    assert.equal(Core.langInfo(raw).value, 'zh', '未知语言回退中文：' + JSON.stringify(raw));
  });
});

test('sanitizeLang：坏结构/缺字段/未知值/版本不符都回退中文并标记 invalid', () => {
  assert.deepEqual(Core.sanitizeLang({ version: 1, lang: 'en' }), { lang: 'en', issue: null });
  assert.deepEqual(Core.sanitizeLang({ version: 1, lang: ' en ' }), { lang: 'en', issue: null });
  assert.deepEqual(Core.sanitizeLang({ version: 1, lang: 'zh', extra: true }), { lang: 'zh', issue: null });

  [
    undefined,
    null,
    'oops',
    42,
    [],
    {},
    { lang: 'en' },
    { version: 1 },
    { version: 1, lang: 'fr' },
    { version: 1, lang: 42 },
    { version: 2, lang: 'en' },
    { version: '1', lang: 'en' }
  ].forEach((raw) => {
    assert.deepEqual(Core.sanitizeLang(raw), { lang: 'zh', issue: 'invalid' }, JSON.stringify(raw));
  });
});

test('loadLang：无数据回默认且不提示，坏 JSON/未知值/存储异常安全降级且不改写原始数据', () => {
  assert.deepEqual(Core.loadLang(makeStorage()), { lang: 'zh', issue: null });

  const corrupt = makeStorage({ [Core.LANG_STORAGE_KEY]: '{oops' });
  assert.deepEqual(Core.loadLang(corrupt), { lang: 'zh', issue: 'corrupt' });
  assert.equal(corrupt.getItem(Core.LANG_STORAGE_KEY), '{oops', '读取时不改写原始数据');

  const unknown = makeStorage({ [Core.LANG_STORAGE_KEY]: JSON.stringify({ version: 1, lang: 'fr' }) });
  const before = unknown.getItem(Core.LANG_STORAGE_KEY);
  assert.deepEqual(Core.loadLang(unknown), { lang: 'zh', issue: 'invalid' });
  assert.equal(unknown.getItem(Core.LANG_STORAGE_KEY), before, '非法值不被修复改写');

  assert.deepEqual(Core.loadLang(null), { lang: 'zh', issue: 'unavailable' });
  assert.deepEqual(Core.loadLang({}), { lang: 'zh', issue: 'unavailable' });
  const throwing = {
    getItem() {
      throw new Error('denied');
    }
  };
  assert.deepEqual(Core.loadLang(throwing), { lang: 'zh', issue: 'unavailable' });
});

test('saveLang 与 loadLang 往返一致；非法值不写入；切换语言不动账本数据', () => {
  const storage = makeStorage();
  assert.equal(Core.saveLang(storage, 'en'), true);
  assert.deepEqual(JSON.parse(storage.getItem(Core.LANG_STORAGE_KEY)), { version: 1, lang: 'en' });
  assert.deepEqual(Core.loadLang(storage), { lang: 'en', issue: null });
  assert.equal(Core.saveLang(storage, ' zh '), true, '首尾空白归一后保存');
  assert.deepEqual(Core.loadLang(storage), { lang: 'zh', issue: null });

  ['fr', '', '   ', null, undefined, 42].forEach((raw) => {
    const blank = makeStorage();
    assert.equal(Core.saveLang(blank, raw), false, '非法值 ' + JSON.stringify(raw));
    assert.equal(blank.getItem(Core.LANG_STORAGE_KEY), null, '非法值不写入');
  });
  const throwSet = {
    setItem() {
      throw new Error('quota');
    }
  };
  assert.equal(Core.saveLang(throwSet, 'en'), false);
  assert.equal(Core.saveLang(null, 'en'), false);
  assert.equal(Core.saveLang({}, 'en'), false);

  const seeded = makeStorage({
    [Core.STORAGE_KEY]: JSON.stringify([entry(100, '餐饮', { note: '午饭', place: '公司' })]),
    [Core.CATEGORY_STORAGE_KEY]: JSON.stringify({
      version: 1,
      categories: Core.DEFAULT_CATEGORIES.slice(),
      default: Core.DEFAULT_CATEGORY
    }),
    [Core.BOOKKEEPER_STORAGE_KEY]: JSON.stringify({
      version: 1,
      bookkeepers: Core.DEFAULT_BOOKKEEPERS.slice(),
      default: Core.DEFAULT_BOOKKEEPER
    })
  });
  const keys = ['STORAGE_KEY', 'CATEGORY_STORAGE_KEY', 'BOOKKEEPER_STORAGE_KEY'];
  const before = keys.map((key) => seeded.getItem(Core[key]));
  assert.equal(Core.saveLang(seeded, 'en'), true);
  assert.equal(Core.saveLang(seeded, 'zh'), true);
  assert.deepEqual(
    keys.map((key) => seeded.getItem(Core[key])),
    before,
    '语言只写自己的键，不动账本/分类/记账人数据'
  );
  const loaded = Core.loadEntries(seeded, { today: '2026-12-01' }).entries;
  assert.deepEqual(loaded[0], entry(100, '餐饮', { note: '午饭', place: '公司' }), '用户数据原样保留');
  assert.equal(Core.loadLang(seeded).lang, 'zh');
});

test('t：占位替换、缺 key 返回键名、未知语言回退中文', () => {
  assert.equal(Core.t('zh', 'form.title'), '记一笔');
  assert.equal(Core.t('en', 'form.title'), 'New entry');
  assert.equal(Core.t('zh', 'total.count', { count: 3 }), '3 笔');
  assert.equal(Core.t('en', 'total.count', { count: 3 }), '3 entries');
  assert.equal(
    Core.t('en', 'toast.renamed', { from: '餐饮', to: 'Food' }),
    'Renamed “餐饮” to “Food”',
    '占位符按参数替换，可插入用户数据'
  );
  assert.equal(
    Core.t('en', 'entry.deleteLabel', { category: '餐饮', date: '2026-12-01', amount: '¥1.00' }),
    'Delete the 餐饮 2026-12-01 ¥1.00 entry'
  );
  assert.equal(Core.t('zh', 'toast.renamed', { from: 'A' }), '已将「A」改名为「{to}」', '缺参数时保留占位符原文');
  assert.equal(Core.t('zh', 'no.such.key'), 'no.such.key', '缺 key 返回 key 本身');
  assert.equal(Core.t('fr', 'form.title'), '记一笔', '未知语言回退中文');
  assert.equal(Core.t('__proto__', 'form.title'), '记一笔', '原型链上的名字不当作语言');
  assert.equal(Core.t('en', 'toString'), 'toString', '原型链上的名字不当作文案');
});

test('英文文案：代表性展示与校验消息按英文输出，中文默认不变', () => {
  assert.equal(Core.moodLabel('happy', 'en'), '😄 Happy');
  assert.equal(Core.moodLabel('', 'en'), 'Not recorded');
  assert.equal(Core.moodLabel('happy'), '😄 开心', '缺省仍为中文');
  assert.equal(Core.weatherLabel('sunny', 'en'), '☀️ Sunny');
  assert.equal(Core.weatherLabel('unknown', 'en'), 'Not recorded');
  assert.equal(Core.placeLabel('', 'en'), 'Not recorded');
  assert.equal(Core.placeLabel('公司', 'en'), '公司', '地点是用户数据，不翻译');
  assert.equal(Core.t('en', 'error.amount.empty'), 'Enter an amount.');
  assert.equal(
    Core.t('en', 'error.amount.too-large'),
    'Amount is too large; a single entry cannot exceed 9,999,999,999.99.'
  );
  assert.equal(
    Core.t('en', 'error.category.too-long', { max: Core.MAX_CATEGORY_NAME_LENGTH }),
    'Category name cannot exceed 12 characters.'
  );
  assert.equal(
    Core.t('en', 'error.place.too-long', { max: Core.MAX_PLACE_LENGTH }),
    'Place cannot exceed 20 characters.'
  );
  assert.equal(
    Core.t('en', 'error.note.too-long', { max: Core.MAX_NOTE_LENGTH }),
    'Note cannot exceed 80 characters.'
  );
  assert.equal(Core.t('en', 'error.category.choose'), 'Choose a valid category.');
  assert.equal(Core.t('en', 'error.date.invalid'), 'Choose a valid date.');
  assert.equal(Core.t('en', 'error.bookkeeper.choose'), 'Choose a valid bookkeeper.');
  assert.equal(Core.t('en', 'error.place.invalid'), 'Enter a valid place.');

  const englishSamples = [
    'app.title',
    'app.subtitle',
    'form.amount',
    'form.submit',
    'stats.title',
    'list.empty',
    'filter.allCategories',
    'settings.categoriesTitle',
    'settings.categoriesHint',
    'settings.bookkeepersHint',
    'settings.langHint',
    'tabs.lang',
    'footer.note',
    'entry.noNote',
    'bookkeeper.unassigned',
    'avatar.fox',
    'mood.calm',
    'weather.snow',
    'skin.paper.description'
  ];
  englishSamples.forEach((key) => {
    const text = Core.t('en', key);
    assert.notEqual(text, key, '英文文案存在：' + key);
    assert.ok(!/[一-鿿]/.test(text), '英文文案不残留中文：' + key + ' = ' + text);
  });
});

test('首屏内联脚本与 core.js 使用同一个皮肤与语言存储键', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  const keys = [...head.matchAll(/localStorage\.getItem\('([^']+)'\)/g)].map((match) => match[1]);
  assert.deepEqual(
    keys.sort(),
    [Core.LANG_STORAGE_KEY, Core.SKIN_STORAGE_KEY].sort(),
    '内联脚本的存储键必须与核心常量一致，否则首屏皮肤或语言失效'
  );
});


test('MESSAGES 中英文案对称：键集合完全相同，每个键的 {占位符} 集合一致', () => {
  const zh = Core.MESSAGES.zh;
  const en = Core.MESSAGES.en;
  assert.ok(zh && en, 'MESSAGES 必须同时包含 zh 与 en');

  const zhKeys = Object.keys(zh).sort();
  const enKeys = Object.keys(en).sort();
  const missingInEn = zhKeys.filter((key) => !Object.prototype.hasOwnProperty.call(en, key));
  const extraInEn = enKeys.filter((key) => !Object.prototype.hasOwnProperty.call(zh, key));
  assert.deepEqual(
    { missingInEn, extraInEn },
    { missingInEn: [], extraInEn: [] },
    'zh/en 键集合必须完全相同；en 缺：' +
      (missingInEn.join(', ') || '（无）') +
      '；en 多：' +
      (extraInEn.join(', ') || '（无）')
  );

  const placeholdersOf = (text) =>
    Array.from(String(text).matchAll(/\{(\w+)\}/g), (match) => match[1]).sort();
  const mismatches = [];
  zhKeys.forEach((key) => {
    assert.equal(typeof zh[key], 'string', 'zh 文案必须是字符串：' + key);
    assert.equal(typeof en[key], 'string', 'en 文案必须是字符串：' + key);
    assert.ok(zh[key].length > 0 && en[key].length > 0, '文案不能为空：' + key);
    const zhPlaceholders = placeholdersOf(zh[key]);
    const enPlaceholders = placeholdersOf(en[key]);
    if (JSON.stringify(zhPlaceholders) !== JSON.stringify(enPlaceholders)) {
      mismatches.push(key + '：zh[' + zhPlaceholders.join(', ') + '] vs en[' + enPlaceholders.join(', ') + ']');
    }
  });
  assert.deepEqual(mismatches, [], '占位符集合不一致（缺参数的界面会漏填或残留原文）：\n' + mismatches.join('\n'));

  // 每个占位符在 t() 里都能被替换：任取带占位符的键验证。
  const sample = Core.t('en', 'list.emptyFiltered', { name: 'Food' });
  assert.equal(sample, 'No entries for “Food”.');
});

test('语言与皮肤各自只写自己的存储键，互不覆写（N8）', () => {
  const skinRaw = JSON.stringify({ version: 1, skin: 'paper' });
  const langRaw = JSON.stringify({ version: 1, lang: 'en' });

  const storage = makeStorage({ [Core.SKIN_STORAGE_KEY]: skinRaw });
  assert.equal(Core.saveLang(storage, 'en'), true);
  assert.equal(storage.getItem(Core.SKIN_STORAGE_KEY), skinRaw, '切换语言不改写皮肤配置');
  assert.deepEqual(Core.loadSkin(storage), { skin: 'paper', issue: null });

  const storage2 = makeStorage({ [Core.LANG_STORAGE_KEY]: langRaw });
  assert.equal(Core.saveSkin(storage2, 'matcha'), true);
  assert.equal(storage2.getItem(Core.LANG_STORAGE_KEY), langRaw, '切换皮肤不改写语言配置');
  assert.deepEqual(Core.loadLang(storage2), { lang: 'en', issue: null });

  const blank = makeStorage();
  assert.equal(Core.saveLang(blank, 'zh'), true);
  assert.equal(blank.getItem(Core.SKIN_STORAGE_KEY), null, '保存语言不创建皮肤键');
  const blank2 = makeStorage();
  assert.equal(Core.saveSkin(blank2, 'ink'), true);
  assert.equal(blank2.getItem(Core.LANG_STORAGE_KEY), null, '保存皮肤不创建语言键');
});
