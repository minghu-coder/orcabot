/**
 * 记账本核心逻辑（无 DOM 依赖，可同时在浏览器和 Node 中运行）。
 *
 * 金额一律以“分”为单位的整数存储与累加，只有在展示时才转成两位小数，
 * 避免浮点累加产生 12.340000000000002 之类的长串。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LedgerCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var STORAGE_KEY = 'orcabot.ledger.entries.v1';
  var STORAGE_VERSION = 1;

  var CATEGORIES = Object.freeze(['餐饮', '交通', '购物', '住房', '娱乐', '其他']);
  var DEFAULT_CATEGORY = '其他';

  // 单笔金额上限：9,999,999,999.99 元。防止异常输入撑爆安全整数。
  var MAX_AMOUNT_CENTS = 999999999999;
  var MAX_NOTE_LENGTH = 80;

  var amountFormatter = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  /**
   * 把整数“分”格式化成两位小数的金额文本（不含货币符号）。
   * @param {number} cents
   * @returns {string} 例如 30 -> "0.30"
   */
  function formatCents(cents) {
    var value = Number(cents);
    if (!Number.isFinite(value)) {
      value = 0;
    }
    return amountFormatter.format(value / 100);
  }

  /**
   * 解析用户输入的金额文本为整数“分”。
   * 空值、非数字、0 与负数都会被拒绝。
   * @param {*} raw
   * @returns {{ok: true, cents: number} | {ok: false, code: string}}
   *          code: empty | invalid | not-positive | too-large
   */
  function parseAmountToCents(raw) {
    if (raw === null || raw === undefined) {
      return { ok: false, code: 'empty' };
    }
    var text = String(raw).trim();
    if (text === '') {
      return { ok: false, code: 'empty' };
    }
    // 只接受十进制数字：可带正负号与小数的常规写法，拒绝 1e3 / Infinity / 0x10 等。
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
      return { ok: false, code: 'invalid' };
    }
    var value = Number(text);
    if (!Number.isFinite(value)) {
      return { ok: false, code: 'invalid' };
    }
    var cents = Math.round(value * 100);
    if (!Number.isSafeInteger(cents)) {
      return { ok: false, code: 'invalid' };
    }
    if (cents <= 0) {
      return { ok: false, code: 'not-positive' };
    }
    if (cents > MAX_AMOUNT_CENTS) {
      return { ok: false, code: 'too-large' };
    }
    return { ok: true, cents: cents };
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  /**
   * 本地日期 "YYYY-MM-DD"。
   * @param {Date} [now]
   * @returns {string}
   */
  function todayString(now) {
    var date = now instanceof Date && !isNaN(now.getTime()) ? now : new Date();
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function isValidDateString(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }
    var parts = value.split('-');
    var year = Number(parts[0]);
    var month = Number(parts[1]);
    var day = Number(parts[2]);
    var date = new Date(year, month - 1, day);
    return (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    );
  }

  function createId() {
    if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'entry-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  /**
   * 清洗任意来源的本地数据：缺字段补默认值，坏记录丢弃，绝不抛错。
   * @param {*} raw 数组，或 {version, entries:[...]} 对象
   * @param {{today?: string, makeId?: function}} [options]
   * @returns {{entries: Array, dropped: number, repaired: number, recognized: boolean}}
   */
  function sanitizeEntries(raw, options) {
    var opts = options || {};
    var today = isValidDateString(opts.today) ? opts.today : todayString();
    var makeId = typeof opts.makeId === 'function' ? opts.makeId : createId;

    var list = null;
    if (Array.isArray(raw)) {
      list = raw;
    } else if (isPlainObject(raw) && Array.isArray(raw.entries)) {
      list = raw.entries;
    }

    var result = { entries: [], dropped: 0, repaired: 0, recognized: list !== null };
    if (list === null) {
      return result;
    }

    var seenIds = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (!isPlainObject(item)) {
        result.dropped += 1;
        continue;
      }

      // 金额单位是“分”。兼容旧字段名 amountCents；非正整数一律视为坏记录。
      var amount = null;
      if (Number.isSafeInteger(item.amount)) {
        amount = item.amount;
      } else if (Number.isSafeInteger(item.amountCents)) {
        amount = item.amountCents;
      }
      if (amount === null || amount <= 0 || amount > MAX_AMOUNT_CENTS) {
        result.dropped += 1;
        continue;
      }

      var repaired = false;

      var id = typeof item.id === 'string' ? item.id.trim() : '';
      if (id === '') {
        id = makeId();
        repaired = true;
      }
      while (seenIds[id]) {
        id = makeId();
        repaired = true;
      }
      seenIds[id] = true;

      var category = item.category;
      if (CATEGORIES.indexOf(category) < 0) {
        category = DEFAULT_CATEGORY;
        repaired = true;
      }

      var date = item.date;
      if (!isValidDateString(date)) {
        date = today;
        repaired = true;
      }

      var note = '';
      if (typeof item.note === 'string') {
        note = item.note.trim();
        if (note.length > MAX_NOTE_LENGTH) {
          note = note.slice(0, MAX_NOTE_LENGTH);
          repaired = true;
        }
      } else if (item.note !== undefined && item.note !== null) {
        repaired = true;
      }

      if (repaired) {
        result.repaired += 1;
      }
      result.entries.push({
        id: id,
        amount: amount,
        category: category,
        date: date,
        note: note
      });
    }

    return result;
  }

  /**
   * 从 localStorage 兼容对象读取记录，任何异常都降级为空账本。
   * @param {{getItem: function}} storage
   * @param {{today?: string}} [options]
   * @returns {{entries: Array, issue: null|'corrupt'|'repaired'|'unavailable',
   *            dropped: number, repaired: number}}
   */
  function loadEntries(storage, options) {
    var failure = { entries: [], issue: null, dropped: 0, repaired: 0 };
    if (!storage || typeof storage.getItem !== 'function') {
      failure.issue = 'unavailable';
      return failure;
    }

    var text;
    try {
      text = storage.getItem(STORAGE_KEY);
    } catch (error) {
      failure.issue = 'unavailable';
      return failure;
    }

    if (text === null || text === undefined || text === '') {
      return failure;
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      failure.issue = 'corrupt';
      return failure;
    }

    var sanitized = sanitizeEntries(parsed, options);
    failure.entries = sanitized.entries;
    failure.dropped = sanitized.dropped;
    failure.repaired = sanitized.repaired;
    if (!sanitized.recognized) {
      failure.issue = 'corrupt';
      failure.entries = [];
      failure.dropped = 0;
      failure.repaired = 0;
    } else if (sanitized.dropped > 0 || sanitized.repaired > 0) {
      failure.issue = 'repaired';
    }
    return failure;
  }

  /**
   * 写入记录；存储不可用或配额不足时返回 false，不抛错。
   * @param {{setItem: function}} storage
   * @param {Array} entries
   * @returns {boolean}
   */
  function saveEntries(storage, entries) {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    var payload = {
      version: STORAGE_VERSION,
      entries: Array.isArray(entries) ? entries : []
    };
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * 校验表单草稿。
   * @param {{amount?: *, category?: string, date?: string, note?: string}} draft
   * @returns {{ok: boolean, errors: Object, value: null|{amount:number,
   *            category:string, date:string, note:string}}}
   */
  function validateDraft(draft) {
    var data = draft || {};
    var errors = {};

    var parsed = parseAmountToCents(data.amount);
    if (!parsed.ok) {
      errors.amount = parsed.code;
    }

    var category = data.category;
    if (category === undefined || category === null || category === '') {
      category = DEFAULT_CATEGORY;
    } else if (CATEGORIES.indexOf(category) < 0) {
      errors.category = 'invalid';
    }

    var date = '';
    if (typeof data.date === 'string' && data.date.trim() !== '') {
      date = data.date.trim();
    }
    if (!isValidDateString(date)) {
      errors.date = 'invalid';
    }

    var note = typeof data.note === 'string' ? data.note.trim() : '';
    if (note.length > MAX_NOTE_LENGTH) {
      errors.note = 'too-long';
    }

    var ok = Object.keys(errors).length === 0;
    return {
      ok: ok,
      errors: errors,
      value: ok
        ? { amount: parsed.cents, category: category, date: date, note: note }
        : null
    };
  }

  /**
   * 整数分累加。忽略结构不合法的条目。
   * @param {Array} entries
   * @returns {number}
   */
  function totalCents(entries) {
    var total = 0;
    if (!Array.isArray(entries)) {
      return total;
    }
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (entry && Number.isSafeInteger(entry.amount) && entry.amount > 0) {
        total += entry.amount;
      }
    }
    return total;
  }

  /**
   * 按类别汇总支出。
   * @param {Array} entries
   * @returns {{total: number, rows: Array<{category:string, amount:number,
   *            count:number, share:number}>}} rows 只含金额大于 0 的类别
   */
  function summarizeByCategory(entries) {
    var sums = Object.create(null);
    for (var i = 0; i < CATEGORIES.length; i++) {
      sums[CATEGORIES[i]] = { category: CATEGORIES[i], amount: 0, count: 0 };
    }

    var total = 0;
    if (Array.isArray(entries)) {
      for (var j = 0; j < entries.length; j++) {
        var entry = entries[j];
        if (
          !entry ||
          CATEGORIES.indexOf(entry.category) < 0 ||
          !Number.isSafeInteger(entry.amount) ||
          entry.amount <= 0
        ) {
          continue;
        }
        var row = sums[entry.category];
        row.amount += entry.amount;
        row.count += 1;
        total += entry.amount;
      }
    }

    var rows = [];
    for (var k = 0; k < CATEGORIES.length; k++) {
      var current = sums[CATEGORIES[k]];
      if (current.amount > 0) {
        current.share = total > 0 ? current.amount / total : 0;
        rows.push(current);
      }
    }
    rows.sort(function (a, b) {
      return b.amount - a.amount || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category);
    });

    return { total: total, rows: rows };
  }

  /**
   * 删除指定 id 的记录，返回新数组（不修改入参）。
   * @param {Array} entries
   * @param {string} id
   * @returns {{entries: Array, removed: Object|null, index: number}}
   */
  function removeEntryById(entries, id) {
    var list = Array.isArray(entries) ? entries.slice() : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) {
        var removed = list.splice(i, 1)[0];
        return { entries: list, removed: removed, index: i };
      }
    }
    return { entries: list, removed: null, index: -1 };
  }

  /**
   * 撤销删除：把记录插回原位置。
   * @param {Array} entries
   * @param {Object} entry
   * @param {number} index
   * @returns {Array}
   */
  function insertEntryAt(entries, entry, index) {
    var list = Array.isArray(entries) ? entries.slice() : [];
    if (!entry) {
      return list;
    }
    var at = Number.isInteger(index) ? Math.min(Math.max(index, 0), list.length) : list.length;
    list.splice(at, 0, entry);
    return list;
  }

  return Object.freeze({
    STORAGE_KEY: STORAGE_KEY,
    STORAGE_VERSION: STORAGE_VERSION,
    CATEGORIES: CATEGORIES,
    DEFAULT_CATEGORY: DEFAULT_CATEGORY,
    MAX_AMOUNT_CENTS: MAX_AMOUNT_CENTS,
    MAX_NOTE_LENGTH: MAX_NOTE_LENGTH,
    formatCents: formatCents,
    parseAmountToCents: parseAmountToCents,
    todayString: todayString,
    isValidDateString: isValidDateString,
    createId: createId,
    sanitizeEntries: sanitizeEntries,
    loadEntries: loadEntries,
    saveEntries: saveEntries,
    validateDraft: validateDraft,
    totalCents: totalCents,
    summarizeByCategory: summarizeByCategory,
    removeEntryById: removeEntryById,
    insertEntryAt: insertEntryAt
  });
});
