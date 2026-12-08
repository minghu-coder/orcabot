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

  var CATEGORY_STORAGE_KEY = 'orcabot.ledger.categories.v1';
  var CATEGORY_STORAGE_VERSION = 1;

  var DEFAULT_CATEGORIES = Object.freeze(['餐饮', '交通', '购物', '住房', '娱乐', '其他']);
  // 保留旧导出名，默认分类列表作为参数化函数的缺省值。
  var CATEGORIES = DEFAULT_CATEGORIES;
  var DEFAULT_CATEGORY = '其他';

  // 分类名长度按 Unicode 码点计算（1–12 个字符）。
  var MAX_CATEGORY_NAME_LENGTH = 12;
  var MAX_CATEGORY_COUNT = 50;

  // 记账人配置与分类配置分开存储，读写规则保持一致。
  var BOOKKEEPER_STORAGE_KEY = 'orcabot.ledger.bookkeepers.v1';
  var BOOKKEEPER_STORAGE_VERSION = 1;

  var DEFAULT_BOOKKEEPERS = Object.freeze(['我']);
  var DEFAULT_BOOKKEEPER = '我';
  // 旧记录没有记账人字段，展示为「未指定」；存储里保持为空。
  var UNASSIGNED_BOOKKEEPER_LABEL = '未指定';
  // 明细筛选里「未指定」的选项值；正常记账人名称不会用到这个值。
  var BOOKKEEPER_FILTER_UNASSIGNED = '__unassigned__';

  // 记账人名称长度按 Unicode 码点计算（1–12 个字符）。
  var MAX_BOOKKEEPER_NAME_LENGTH = 12;
  var MAX_BOOKKEEPER_COUNT = 50;

  var AVATARS = Object.freeze([
    Object.freeze({ value: 'fox', emoji: '🦊', label: '狐狸' }),
    Object.freeze({ value: 'cat', emoji: '🐱', label: '小猫' }),
    Object.freeze({ value: 'dog', emoji: '🐶', label: '小狗' }),
    Object.freeze({ value: 'panda', emoji: '🐼', label: '熊猫' }),
    Object.freeze({ value: 'rabbit', emoji: '🐰', label: '兔子' }),
    Object.freeze({ value: 'bear', emoji: '🐻', label: '小熊' }),
    Object.freeze({ value: 'koala', emoji: '🐨', label: '考拉' }),
    Object.freeze({ value: 'tiger', emoji: '🐯', label: '老虎' })
  ]);
  var AVATAR_VALUES = Object.freeze(
    AVATARS.map(function (avatar) {
      return avatar.value;
    })
  );

  // 心情是每笔记录的可选标签：固定四项，不支持自定义。
  // 存内部值（happy/calm/...），展示层再映射成「😄 开心」这类文案，
  // 以后改文案或换 emoji 不会影响已经存下来的记录。
  var MOODS = Object.freeze([
    Object.freeze({ value: 'happy', emoji: '😄', label: '开心' }),
    Object.freeze({ value: 'calm', emoji: '🙂', label: '平静' }),
    Object.freeze({ value: 'heartache', emoji: '😣', label: '心疼' }),
    Object.freeze({ value: 'impulsive', emoji: '😡', label: '冲动' })
  ]);
  var MOOD_VALUES = Object.freeze(['happy', 'calm', 'heartache', 'impulsive']);
  // 没有心情的旧记录（以及没有选择心情的新记录）统一展示为「未记录」。
  var UNRECORDED_MOOD_LABEL = '未记录';
  // 明细筛选里「未记录」的选项值；与心情内部值（happy 等）不会冲突。
  var MOOD_FILTER_UNRECORDED = '__unrecorded__';

  // 天气与心情同构：每笔记录的可选标签，固定五项，存内部稳定值。
  // 允许值只从 WEATHERS 派生，避免两份并列清单日后改一处漏一处。
  var WEATHERS = Object.freeze([
    Object.freeze({ value: 'sunny', emoji: '☀️', label: '晴' }),
    Object.freeze({ value: 'cloudy', emoji: '⛅', label: '多云' }),
    Object.freeze({ value: 'overcast', emoji: '☁️', label: '阴' }),
    Object.freeze({ value: 'rain', emoji: '🌧️', label: '雨' }),
    Object.freeze({ value: 'snow', emoji: '❄️', label: '雪' })
  ]);
  var WEATHER_VALUES = Object.freeze(
    WEATHERS.map(function (weather) {
      return weather.value;
    })
  );
  // 没有天气的旧记录（以及没有选择天气的新记录）统一展示为「未记录」。
  var UNRECORDED_WEATHER_LABEL = '未记录';
  // 明细筛选里「未记录」的选项值；与天气内部值（sunny 等）不会冲突。
  var WEATHER_FILTER_UNRECORDED = '__unrecorded__';

  // 地点是每笔记录的可选自由文本（1–20 个 Unicode 码点），不做定位、不存坐标。
  // 保存时只去掉首尾空白，长度上限按码点计算，与分类/记账人的计数方式一致。
  var MAX_PLACE_LENGTH = 20;
  // 没有地点的旧记录（以及没有填写地点的新记录）统一展示为「未记录」。
  var UNRECORDED_PLACE_LABEL = '未记录';
  // 明细筛选里「未记录」的选项值；与正常的手填地点不会冲突。
  var PLACE_FILTER_UNRECORDED = '__unrecorded__';
  // 「未记录」是展示文案、PLACE_FILTER_UNRECORDED 是筛选内部值，二者都是地点的保留名。
  // 允许它们作为地点会出现同名筛选项，或让记录永远无法通过地点筛选命中，因此保存时拒绝。
  var RESERVED_PLACE_KEYS = Object.freeze([
    placeKey(UNRECORDED_PLACE_LABEL),
    placeKey(PLACE_FILTER_UNRECORDED)
  ]);

  // 币种是每笔记录的属性：固定清单，不支持自定义，存稳定的三位字母 code。
  // 符号只用于展示；「分」仍是唯一的内部金额单位，所有币种统一两位小数
  // （JPY 也不做零小数特例），因此切换币种不改变金额的存储与解析方式。
  var CURRENCIES = Object.freeze([
    Object.freeze({ code: 'CNY', symbol: '¥', label: '人民币' }),
    Object.freeze({ code: 'USD', symbol: '$', label: '美元' }),
    Object.freeze({ code: 'EUR', symbol: '€', label: '欧元' }),
    Object.freeze({ code: 'HKD', symbol: 'HK$', label: '港币' }),
    Object.freeze({ code: 'JPY', symbol: 'JP¥', label: '日元' }),
    Object.freeze({ code: 'GBP', symbol: '£', label: '英镑' })
  ]);
  var CURRENCY_CODES = Object.freeze(
    CURRENCIES.map(function (currency) {
      return currency.code;
    })
  );
  // 默认币种：旧记录没有 currency 字段、以及非法/未知 code 都按 CNY 处理。
  var DEFAULT_CURRENCY = 'CNY';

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
   * 规范化币种：只认常量表里的 code，其余（缺省、非字符串、未知值）一律回退 CNY。
   * 不做大小写归一：'usd' 不是常量表里的 code，同样降级为 CNY。
   * @param {*} raw
   * @returns {string} 常量表里的币种 code
   */
  function normalizeCurrency(raw) {
    if (typeof raw === 'string' && CURRENCY_CODES.indexOf(raw) >= 0) {
      return raw;
    }
    return DEFAULT_CURRENCY;
  }

  /**
   * 取币种符号；未知 code 按 CNY 的符号展示。
   * @param {*} code
   * @returns {string}
   */
  function currencySymbol(code) {
    var normalized = normalizeCurrency(code);
    for (var i = 0; i < CURRENCIES.length; i++) {
      if (CURRENCIES[i].code === normalized) {
        return CURRENCIES[i].symbol;
      }
    }
    return '¥';
  }

  /**
   * 把整数“分”格式化成带币种符号的金额文本，所有币种统一两位小数。
   * @param {number} cents
   * @param {*} [code] 币种 code；缺省或未知时按 CNY
   * @returns {string} 例如 (123456, 'CNY') -> "¥1,234.56"
   */
  function formatCurrency(cents, code) {
    return currencySymbol(code) + formatCents(cents);
  }

  // 金额文本：可选正负号 + 整数位 + 至多两位小数（".5" 这种省略整数位的写法也接受）。
  var AMOUNT_PATTERN = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))$/;

  /**
   * 解析用户输入的金额文本为整数“分”。
   * 空值、非数字、超过两位小数、0 与负数都会被拒绝。
   *
   * “分”直接由字符串拼出（整数位 + 小数位右补 0 到两位），
   * 不经过 value * 100 的浮点乘除，避免 1.005 被浮点误差存成 1.00。
   * 小数位数先于正负判断，0.001 会得到 too-many-decimals 而不是 not-positive。
   * @param {*} raw
   * @returns {{ok: true, cents: number} | {ok: false, code: string}}
   *          code: empty | invalid | too-many-decimals | not-positive | too-large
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
    var match = AMOUNT_PATTERN.exec(text);
    if (!match) {
      return { ok: false, code: 'invalid' };
    }
    var negative = match[1] === '-';
    // ".5" 没有整数位，按 0 处理；"1." 的小数位为空，按 00 补足。
    var whole = match[2] !== undefined ? match[2] : '0';
    var fraction = match[2] !== undefined ? match[3] || '' : match[4];
    if (fraction.length > 2) {
      return { ok: false, code: 'too-many-decimals' };
    }

    // 去掉前导 0 后再转数字："00.10" -> "0010" -> "10"，"12.3" -> "1230"。
    var centsText = whole + (fraction + '00').slice(0, 2);
    var cents = Number(centsText.replace(/^0+(?=\d)/, ''));
    if (!Number.isSafeInteger(cents)) {
      return { ok: false, code: 'invalid' };
    }
    if (negative || cents <= 0) {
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

  /**
   * 规范化分类名：全角空格转半角，连续空白折叠为一个空格，并去掉首尾空格。
   * @param {*} raw
   * @returns {string}
   */
  function normalizeCategoryName(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    return raw.replace(/　/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * 去重用的键：忽略所有空白差异（含全角/半角空格）。
   * @param {*} raw
   * @returns {string}
   */
  function categoryKey(raw) {
    return normalizeCategoryName(raw).replace(/\s+/g, '');
  }

  /**
   * 在分类列表中查找名称，忽略首尾与全角/半角空格差异。
   * @param {Array} categories
   * @param {*} name
   * @returns {number} 索引，未找到返回 -1
   */
  function findCategory(categories, name) {
    if (!Array.isArray(categories)) {
      return -1;
    }
    var key = categoryKey(name);
    if (key === '') {
      return -1;
    }
    for (var i = 0; i < categories.length; i++) {
      if (categoryKey(categories[i]) === key) {
        return i;
      }
    }
    return -1;
  }

  /**
   * 选出用于兜底的默认分类：优先使用指定名称，其次是「其他」，最后取第一个。
   * @param {Array} categories
   * @param {*} preferred
   * @returns {string}
   */
  function resolveDefaultCategory(categories, preferred) {
    var list = Array.isArray(categories) ? categories : [];
    var index = findCategory(list, preferred);
    if (index >= 0) {
      return list[index];
    }
    index = findCategory(list, DEFAULT_CATEGORY);
    if (index >= 0) {
      return list[index];
    }
    return list.length > 0 ? list[0] : DEFAULT_CATEGORY;
  }

  /**
   * 把「分类列表」参数统一解析为 {categories, defaultCategory}。
   * 兼容传入数组（旧写法）或 {categories, defaultCategory} 对象；为空时回退默认分类。
   * @param {Array|{categories?: Array, defaultCategory?: string}} [options]
   * @returns {{categories: Array<string>, defaultCategory: string}}
   */
  function resolveCategoryOptions(options) {
    var opts = options && !Array.isArray(options) ? options : {};
    var rawList = Array.isArray(options) ? options : opts.categories;
    var categories = [];
    if (Array.isArray(rawList)) {
      for (var i = 0; i < rawList.length; i++) {
        var name = normalizeCategoryName(rawList[i]);
        if (name !== '' && findCategory(categories, name) < 0) {
          categories.push(name);
        }
      }
    }
    if (categories.length === 0) {
      categories = DEFAULT_CATEGORIES.slice();
    }
    return {
      categories: categories,
      defaultCategory: resolveDefaultCategory(categories, opts.defaultCategory)
    };
  }

  /**
   * 校验分类名：必填、1–12 个字符、无控制字符、忽略空白差异不重名。
   * @param {*} raw
   * @param {{existing?: Array, ignore?: string}} [options]
   *        existing 为已存在的分类；ignore 为改名时要排除的旧名称。
   * @returns {{ok: boolean, error: null|'empty'|'too-long'|'invalid'|'duplicate',
   *            name: string, key: string}}
   */
  function validateCategoryName(raw, options) {
    var opts = options || {};
    var name = normalizeCategoryName(raw);
    var result = { ok: false, error: null, name: name, key: categoryKey(name) };

    if (name === '') {
      result.error = 'empty';
      return result;
    }
    if (/[\u0000-\u001f\u007f]/.test(name)) {
      result.error = 'invalid';
      return result;
    }
    if (Array.from(name).length > MAX_CATEGORY_NAME_LENGTH) {
      result.error = 'too-long';
      return result;
    }

    var existing = Array.isArray(opts.existing) ? opts.existing : [];
    var ignoreKey = typeof opts.ignore === 'string' ? categoryKey(opts.ignore) : '';
    for (var i = 0; i < existing.length; i++) {
      var otherKey = categoryKey(existing[i]);
      if (otherKey === '' || (ignoreKey !== '' && otherKey === ignoreKey)) {
        continue;
      }
      if (otherKey === result.key) {
        result.error = 'duplicate';
        return result;
      }
    }

    result.ok = true;
    return result;
  }

  /**
   * 新增一个分类（纯函数，不修改入参）。总数达到上限时拒绝。
   * @param {Array} categories
   * @param {*} rawName
   * @returns {{ok: boolean, error: string|null, name: string, categories: Array}}
   */
  function addCategory(categories, rawName) {
    var list = Array.isArray(categories) ? categories.slice() : [];
    var check = validateCategoryName(rawName, { existing: list });
    if (!check.ok) {
      return { ok: false, error: check.error, name: check.name, categories: list };
    }
    if (list.length >= MAX_CATEGORY_COUNT) {
      return { ok: false, error: 'too-many', name: check.name, categories: list };
    }
    list.push(check.name);
    return { ok: true, error: null, name: check.name, categories: list };
  }

  /**
   * 重命名分类（纯函数，不修改入参）。
   * @param {Array} categories
   * @param {string} oldName
   * @param {*} rawName
   * @returns {{ok: boolean, error: string|null, name: string, previous: string,
   *            renamed: boolean, categories: Array}}
   */
  function renameCategory(categories, oldName, rawName) {
    var list = Array.isArray(categories) ? categories.slice() : [];
    var index = findCategory(list, oldName);
    if (index < 0) {
      return { ok: false, error: 'missing', name: '', previous: '', renamed: false, categories: list };
    }
    var previous = list[index];
    var check = validateCategoryName(rawName, { existing: list, ignore: previous });
    if (!check.ok) {
      return {
        ok: false,
        error: check.error,
        name: check.name,
        previous: previous,
        renamed: false,
        categories: list
      };
    }
    var renamed = check.name !== previous;
    if (renamed) {
      list[index] = check.name;
    }
    return {
      ok: true,
      error: null,
      name: check.name,
      previous: previous,
      renamed: renamed,
      categories: list
    };
  }

  /**
   * 统计使用某分类的记录数（忽略空白差异）。
   * @param {Array} entries
   * @param {*} category
   * @returns {number}
   */
  function countEntriesUsingCategory(entries, category) {
    var key = categoryKey(category);
    if (key === '' || !Array.isArray(entries)) {
      return 0;
    }
    var count = 0;
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (entry && categoryKey(entry.category) === key) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * 删除分类（纯函数，不修改入参）。有记录使用或只剩一个分类时拒绝。
   * @param {Array} categories
   * @param {string} name
   * @param {Array} entries
   * @returns {{ok: boolean, error: string|null, name: string, usage: number, categories: Array}}
   */
  function removeCategory(categories, name, entries) {
    var list = Array.isArray(categories) ? categories.slice() : [];
    var index = findCategory(list, name);
    if (index < 0) {
      return { ok: false, error: 'missing', name: '', usage: 0, categories: list };
    }
    var current = list[index];
    var usage = countEntriesUsingCategory(entries, current);
    if (usage > 0) {
      return { ok: false, error: 'in-use', name: current, usage: usage, categories: list };
    }
    if (list.length <= 1) {
      return { ok: false, error: 'last', name: current, usage: 0, categories: list };
    }
    list.splice(index, 1);
    return { ok: true, error: null, name: current, usage: 0, categories: list };
  }

  /**
   * 把记录中的旧分类名改成新分类名，返回新数组（不修改入参）。
   * @param {Array} entries
   * @param {string} from
   * @param {string} to
   * @returns {Array}
   */
  function renameCategoryInEntries(entries, from, to) {
    var list = Array.isArray(entries) ? entries.slice() : [];
    var fromKey = categoryKey(from);
    var toName = normalizeCategoryName(to);
    if (fromKey === '' || toName === '') {
      return list;
    }
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry || categoryKey(entry.category) !== fromKey) {
        continue;
      }
      var copy = {};
      var keys = Object.keys(entry);
      for (var j = 0; j < keys.length; j++) {
        copy[keys[j]] = entry[keys[j]];
      }
      copy.category = toName;
      list[i] = copy;
    }
    return list;
  }

  /**
   * 按当前分类列表归一化记录的分类：名称不在列表里时落到默认分类。
   * 返回新对象（不修改入参），用于撤销删除等可能写入过期分类名的场景。
   * @param {Object} entry
   * @param {Array|{categories?: Array, defaultCategory?: string}} [options]
   * @returns {Object}
   */
  function normalizeEntryCategory(entry, options) {
    if (!isPlainObject(entry)) {
      return entry;
    }
    var opts = resolveCategoryOptions(options);
    var index = findCategory(opts.categories, entry.category);
    var category = index >= 0 ? opts.categories[index] : opts.defaultCategory;
    if (category === entry.category) {
      return entry;
    }
    var copy = {};
    var keys = Object.keys(entry);
    for (var i = 0; i < keys.length; i++) {
      copy[keys[i]] = entry[keys[i]];
    }
    copy.category = category;
    return copy;
  }

  /**
   * 清洗任意来源的分类配置。任何结构问题都回退默认分类，绝不抛错。
   * @param {*} raw
   * @returns {{categories: Array<string>, defaultCategory: string, issue: null|'invalid'}}
   */
  function sanitizeCategories(raw) {
    function fallback() {
      return {
        categories: DEFAULT_CATEGORIES.slice(),
        defaultCategory: DEFAULT_CATEGORY,
        issue: 'invalid'
      };
    }

    if (!isPlainObject(raw) || raw.version !== CATEGORY_STORAGE_VERSION) {
      return fallback();
    }
    if (!Array.isArray(raw.categories)) {
      return fallback();
    }
    if (raw.categories.length === 0 || raw.categories.length > MAX_CATEGORY_COUNT) {
      return fallback();
    }

    var categories = [];
    for (var i = 0; i < raw.categories.length; i++) {
      if (typeof raw.categories[i] !== 'string') {
        return fallback();
      }
      var check = validateCategoryName(raw.categories[i], { existing: categories });
      if (!check.ok) {
        return fallback();
      }
      categories.push(check.name);
    }

    var index = findCategory(categories, raw.default);
    if (index < 0) {
      return fallback();
    }
    return { categories: categories, defaultCategory: categories[index], issue: null };
  }

  /**
   * 从 localStorage 读取分类配置，任何异常都降级为默认分类。
   * @param {{getItem: function}} storage
   * @returns {{categories: Array<string>, defaultCategory: string,
   *            issue: null|'corrupt'|'invalid'|'unavailable'}}
   */
  function loadCategories(storage) {
    var unavailable = {
      categories: DEFAULT_CATEGORIES.slice(),
      defaultCategory: DEFAULT_CATEGORY,
      issue: 'unavailable'
    };
    if (!storage || typeof storage.getItem !== 'function') {
      return unavailable;
    }

    var text;
    try {
      text = storage.getItem(CATEGORY_STORAGE_KEY);
    } catch (error) {
      return unavailable;
    }

    if (text === null || text === undefined || text === '') {
      return {
        categories: DEFAULT_CATEGORIES.slice(),
        defaultCategory: DEFAULT_CATEGORY,
        issue: null
      };
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return {
        categories: DEFAULT_CATEGORIES.slice(),
        defaultCategory: DEFAULT_CATEGORY,
        issue: 'corrupt'
      };
    }

    return sanitizeCategories(parsed);
  }

  /**
   * 写入分类配置；存储不可用、配额不足或数据非法时返回 false，不抛错。
   * @param {{setItem: function}} storage
   * @param {Array} categories
   * @param {string} defaultCategory
   * @returns {boolean}
   */
  function saveCategories(storage, categories, defaultCategory) {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    if (!Array.isArray(categories) || categories.length === 0 || categories.length > MAX_CATEGORY_COUNT) {
      return false;
    }

    var cleaned = [];
    for (var i = 0; i < categories.length; i++) {
      var check = validateCategoryName(categories[i], { existing: cleaned });
      if (!check.ok) {
        return false;
      }
      cleaned.push(check.name);
    }

    var index = findCategory(cleaned, defaultCategory);
    var fallbackDefault = index >= 0 ? cleaned[index] : resolveDefaultCategory(cleaned, DEFAULT_CATEGORY);
    try {
      storage.setItem(
        CATEGORY_STORAGE_KEY,
        JSON.stringify({
          version: CATEGORY_STORAGE_VERSION,
          categories: cleaned,
          default: fallbackDefault
        })
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * 规范化记账人名：全角空格转半角，连续空白折叠为一个空格，并去掉首尾空格。
   * @param {*} raw
   * @returns {string}
   */
  function normalizeBookkeeperName(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    return raw.replace(/　/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * 记账人去重键：忽略所有空白差异（含全角/半角空格）。
   * @param {*} raw
   * @returns {string}
   */
  function bookkeeperKey(raw) {
    return normalizeBookkeeperName(raw).replace(/\s+/g, '');
  }

  /**
   * 在记账人列表中查找名称，忽略首尾与全角/半角空格差异。
   * @param {Array} bookkeepers
   * @param {*} name
   * @returns {number} 索引，未找到返回 -1
   */
  function findBookkeeper(bookkeepers, name) {
    if (!Array.isArray(bookkeepers)) {
      return -1;
    }
    var key = bookkeeperKey(name);
    if (key === '') {
      return -1;
    }
    for (var i = 0; i < bookkeepers.length; i++) {
      if (bookkeeperKey(bookkeepers[i]) === key) {
        return i;
      }
    }
    return -1;
  }

  /**
   * 选出兜底的默认记账人：优先指定名称，否则取第一个。
   * 列表为空时回退默认记账人「我」（正常流程不会出现空列表）。
   * @param {Array} bookkeepers
   * @param {*} preferred
   * @returns {string}
   */
  function resolveDefaultBookkeeper(bookkeepers, preferred) {
    var list = Array.isArray(bookkeepers) ? bookkeepers : [];
    var index = findBookkeeper(list, preferred);
    if (index >= 0) {
      return list[index];
    }
    return list.length > 0 ? list[0] : DEFAULT_BOOKKEEPER;
  }

  /**
   * 把「记账人列表」参数统一解析为 {bookkeepers, defaultBookkeeper}。
   * 兼容传入数组或 {bookkeepers, defaultBookkeeper} 对象；为空时回退默认记账人。
   * @param {Array|{bookkeepers?: Array, defaultBookkeeper?: string}} [options]
   * @returns {{bookkeepers: Array<string>, defaultBookkeeper: string}}
   */
  function resolveBookkeeperOptions(options) {
    var opts = options && !Array.isArray(options) ? options : {};
    var rawList = Array.isArray(options) ? options : opts.bookkeepers;
    var bookkeepers = [];
    if (Array.isArray(rawList)) {
      for (var i = 0; i < rawList.length; i++) {
        var name = normalizeBookkeeperName(rawList[i]);
        if (name !== '' && findBookkeeper(bookkeepers, name) < 0) {
          bookkeepers.push(name);
        }
      }
    }
    if (bookkeepers.length === 0) {
      bookkeepers = DEFAULT_BOOKKEEPERS.slice();
    }
    return {
      bookkeepers: bookkeepers,
      defaultBookkeeper: resolveDefaultBookkeeper(bookkeepers, opts.defaultBookkeeper)
    };
  }

  /**
   * 校验记账人名：必填、1–12 个字符、无控制字符、忽略空白差异不重名。
   * @param {*} raw
   * @param {{existing?: Array, ignore?: string}} [options]
   *        existing 为已存在的记账人；ignore 为改名时要排除的旧名称。
   * @returns {{ok: boolean, error: null|'empty'|'too-long'|'invalid'|'duplicate'|'reserved',
   *            name: string, key: string}}
   */
  function validateBookkeeperName(raw, options) {
    var opts = options || {};
    var name = normalizeBookkeeperName(raw);
    var result = { ok: false, error: null, name: name, key: bookkeeperKey(name) };

    if (name === '') {
      result.error = 'empty';
      return result;
    }
    if (/[\u0000-\u001f\u007f]/.test(name)) {
      result.error = 'invalid';
      return result;
    }
    if (Array.from(name).length > MAX_BOOKKEEPER_NAME_LENGTH) {
      result.error = 'too-long';
      return result;
    }
    // 「未指定」是筛选里代表旧记录的内部选项，不能作为记账人名。
    if (result.key === bookkeeperKey(UNASSIGNED_BOOKKEEPER_LABEL)) {
      result.error = 'reserved';
      return result;
    }

    var existing = Array.isArray(opts.existing) ? opts.existing : [];
    var ignoreKey = typeof opts.ignore === 'string' ? bookkeeperKey(opts.ignore) : '';
    for (var i = 0; i < existing.length; i++) {
      var otherKey = bookkeeperKey(existing[i]);
      if (otherKey === '' || (ignoreKey !== '' && otherKey === ignoreKey)) {
        continue;
      }
      if (otherKey === result.key) {
        result.error = 'duplicate';
        return result;
      }
    }

    result.ok = true;
    return result;
  }

  /**
   * 新增一个记账人（纯函数，不修改入参）。总数达到上限时拒绝。
   * @param {Array} bookkeepers
   * @param {*} rawName
   * @returns {{ok: boolean, error: string|null, name: string, bookkeepers: Array}}
   */
  function addBookkeeper(bookkeepers, rawName) {
    var list = Array.isArray(bookkeepers) ? bookkeepers.slice() : [];
    var check = validateBookkeeperName(rawName, { existing: list });
    if (!check.ok) {
      return { ok: false, error: check.error, name: check.name, bookkeepers: list };
    }
    if (list.length >= MAX_BOOKKEEPER_COUNT) {
      return { ok: false, error: 'too-many', name: check.name, bookkeepers: list };
    }
    list.push(check.name);
    return { ok: true, error: null, name: check.name, bookkeepers: list };
  }

  /**
   * 重命名记账人（纯函数，不修改入参）。
   * @param {Array} bookkeepers
   * @param {string} oldName
   * @param {*} rawName
   * @returns {{ok: boolean, error: string|null, name: string, previous: string,
   *            renamed: boolean, bookkeepers: Array}}
   */
  function renameBookkeeper(bookkeepers, oldName, rawName) {
    var list = Array.isArray(bookkeepers) ? bookkeepers.slice() : [];
    var index = findBookkeeper(list, oldName);
    if (index < 0) {
      return { ok: false, error: 'missing', name: '', previous: '', renamed: false, bookkeepers: list };
    }
    var previous = list[index];
    var check = validateBookkeeperName(rawName, { existing: list, ignore: previous });
    if (!check.ok) {
      return {
        ok: false,
        error: check.error,
        name: check.name,
        previous: previous,
        renamed: false,
        bookkeepers: list
      };
    }
    var renamed = check.name !== previous;
    if (renamed) {
      list[index] = check.name;
    }
    return {
      ok: true,
      error: null,
      name: check.name,
      previous: previous,
      renamed: renamed,
      bookkeepers: list
    };
  }

  /**
   * 统计使用某记账人的记录数（忽略空白差异）。没有记账人的旧记录不计数。
   * @param {Array} entries
   * @param {*} bookkeeper
   * @returns {number}
   */
  function countEntriesUsingBookkeeper(entries, bookkeeper) {
    var key = bookkeeperKey(bookkeeper);
    if (key === '' || !Array.isArray(entries)) {
      return 0;
    }
    var count = 0;
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (entry && bookkeeperKey(entry.bookkeeper) === key) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * 删除记账人（纯函数，不修改入参）。有记录使用或只剩一个记账人时拒绝。
   * @param {Array} bookkeepers
   * @param {string} name
   * @param {Array} entries
   * @returns {{ok: boolean, error: string|null, name: string, usage: number,
   *            bookkeepers: Array}}
   */
  function removeBookkeeper(bookkeepers, name, entries) {
    var list = Array.isArray(bookkeepers) ? bookkeepers.slice() : [];
    var index = findBookkeeper(list, name);
    if (index < 0) {
      return { ok: false, error: 'missing', name: '', usage: 0, bookkeepers: list };
    }
    var current = list[index];
    var usage = countEntriesUsingBookkeeper(entries, current);
    if (usage > 0) {
      return { ok: false, error: 'in-use', name: current, usage: usage, bookkeepers: list };
    }
    if (list.length <= 1) {
      return { ok: false, error: 'last', name: current, usage: 0, bookkeepers: list };
    }
    list.splice(index, 1);
    return { ok: true, error: null, name: current, usage: 0, bookkeepers: list };
  }

  /**
   * 把记录中的旧记账人名改成新名，返回新数组（不修改入参）。
   * @param {Array} entries
   * @param {string} from
   * @param {string} to
   * @returns {Array}
   */
  function renameBookkeeperInEntries(entries, from, to) {
    var list = Array.isArray(entries) ? entries.slice() : [];
    var fromKey = bookkeeperKey(from);
    var toName = normalizeBookkeeperName(to);
    if (fromKey === '' || toName === '') {
      return list;
    }
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry || bookkeeperKey(entry.bookkeeper) !== fromKey) {
        continue;
      }
      var copy = {};
      var keys = Object.keys(entry);
      for (var j = 0; j < keys.length; j++) {
        copy[keys[j]] = entry[keys[j]];
      }
      copy.bookkeeper = toName;
      list[i] = copy;
    }
    return list;
  }

  /**
   * 按当前记账人列表归一化记录的记账人：名称不在列表里时落到默认记账人；
   * 原本没有记账人的旧记录保持「未指定」。返回新对象（不修改入参）。
   * @param {Object} entry
   * @param {Array|{bookkeepers?: Array, defaultBookkeeper?: string}} [options]
   * @returns {Object}
   */
  function normalizeEntryBookkeeper(entry, options) {
    if (!isPlainObject(entry)) {
      return entry;
    }
    var opts = resolveBookkeeperOptions(options);
    var raw = entry.bookkeeper;
    var currentKey = bookkeeperKey(raw);
    var bookkeeper = '';
    if (currentKey !== '') {
      var index = findBookkeeper(opts.bookkeepers, raw);
      bookkeeper = index >= 0 ? opts.bookkeepers[index] : opts.defaultBookkeeper;
    }
    if (currentKey === '' && (raw === undefined || raw === null || raw === '' || raw === ' ')) {
      return entry;
    }
    if (typeof raw === 'string' && raw === bookkeeper) {
      return entry;
    }
    var copy = {};
    var keys = Object.keys(entry);
    for (var i = 0; i < keys.length; i++) {
      copy[keys[i]] = entry[keys[i]];
    }
    if (bookkeeper === '') {
      delete copy.bookkeeper;
    } else {
      copy.bookkeeper = bookkeeper;
    }
    return copy;
  }

  /**
   * 收集头像映射：只保留 names 里的记账人，非法值丢弃。
   * @param {*} raw
   * @param {Array<string>} names
   * @returns {Object}
   */
  function collectBookkeeperAvatars(raw, names) {
    var result = {};
    if (!isPlainObject(raw)) {
      return result;
    }
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      var value = normalizeAvatar(raw[keys[i]]);
      if (value === '') {
        continue;
      }
      var index = findBookkeeper(names, keys[i]);
      if (index < 0) {
        continue;
      }
      result[names[index]] = value;
    }
    return result;
  }

  /**
   * 清洗任意来源的记账人配置。任何结构问题都回退默认记账人，绝不抛错。
   * @param {*} raw
   * @returns {{bookkeepers: Array<string>, defaultBookkeeper: string,
   *            avatars: Object, issue: null|'invalid'}}
   */
  function sanitizeBookkeepers(raw) {
    function fallback() {
      return {
        bookkeepers: DEFAULT_BOOKKEEPERS.slice(),
        defaultBookkeeper: DEFAULT_BOOKKEEPER,
        avatars: {},
        issue: 'invalid'
      };
    }

    if (!isPlainObject(raw) || raw.version !== BOOKKEEPER_STORAGE_VERSION) {
      return fallback();
    }
    if (!Array.isArray(raw.bookkeepers)) {
      return fallback();
    }
    if (raw.bookkeepers.length === 0 || raw.bookkeepers.length > MAX_BOOKKEEPER_COUNT) {
      return fallback();
    }

    var bookkeepers = [];
    for (var i = 0; i < raw.bookkeepers.length; i++) {
      if (typeof raw.bookkeepers[i] !== 'string') {
        return fallback();
      }
      var check = validateBookkeeperName(raw.bookkeepers[i], { existing: bookkeepers });
      if (!check.ok) {
        return fallback();
      }
      bookkeepers.push(check.name);
    }

    var index = findBookkeeper(bookkeepers, raw.default);
    if (index < 0) {
      return fallback();
    }

    var avatars = collectBookkeeperAvatars(raw.avatars, bookkeepers);

    return {
      bookkeepers: bookkeepers,
      defaultBookkeeper: bookkeepers[index],
      avatars: avatars,
      issue: null
    };
  }

  /**
   * 从 localStorage 读取记账人配置，任何异常都降级为默认记账人。
   * @param {{getItem: function}} storage
   * @returns {{bookkeepers: Array<string>, defaultBookkeeper: string,
   *            avatars: Object, issue: null|'corrupt'|'invalid'|'unavailable'}}
   */
  function loadBookkeepers(storage) {
    var unavailable = {
      bookkeepers: DEFAULT_BOOKKEEPERS.slice(),
      defaultBookkeeper: DEFAULT_BOOKKEEPER,
      avatars: {},
      issue: 'unavailable'
    };
    if (!storage || typeof storage.getItem !== 'function') {
      return unavailable;
    }

    var text;
    try {
      text = storage.getItem(BOOKKEEPER_STORAGE_KEY);
    } catch (error) {
      return unavailable;
    }

    if (text === null || text === undefined || text === '') {
      return {
        bookkeepers: DEFAULT_BOOKKEEPERS.slice(),
        defaultBookkeeper: DEFAULT_BOOKKEEPER,
        avatars: {},
        issue: null
      };
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return {
        bookkeepers: DEFAULT_BOOKKEEPERS.slice(),
        defaultBookkeeper: DEFAULT_BOOKKEEPER,
        avatars: {},
        issue: 'corrupt'
      };
    }

    return sanitizeBookkeepers(parsed);
  }

  /**
   * 写入记账人配置；存储不可用、配额不足或数据非法时返回 false，不抛错。
   * @param {{setItem: function}} storage
   * @param {Array} bookkeepers
   * @param {string} defaultBookkeeper
   * @param {Object} [avatars]
   * @returns {boolean}
   */
  function saveBookkeepers(storage, bookkeepers, defaultBookkeeper, avatars) {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    if (!Array.isArray(bookkeepers) || bookkeepers.length === 0 || bookkeepers.length > MAX_BOOKKEEPER_COUNT) {
      return false;
    }

    var cleaned = [];
    for (var i = 0; i < bookkeepers.length; i++) {
      var check = validateBookkeeperName(bookkeepers[i], { existing: cleaned });
      if (!check.ok) {
        return false;
      }
      cleaned.push(check.name);
    }

    var cleanedAvatars = collectBookkeeperAvatars(avatars, cleaned);

    var index = findBookkeeper(cleaned, defaultBookkeeper);
    var fallbackDefault = index >= 0 ? cleaned[index] : resolveDefaultBookkeeper(cleaned, DEFAULT_BOOKKEEPER);
    try {
      storage.setItem(
        BOOKKEEPER_STORAGE_KEY,
        JSON.stringify({
          version: BOOKKEEPER_STORAGE_VERSION,
          bookkeepers: cleaned,
          default: fallbackDefault,
          avatars: cleanedAvatars
        })
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * 按记账人筛选记录（纯函数，不修改入参）。
   * @param {Array} entries
   * @param {string} filter 空字符串表示全部；BOOKKEEPER_FILTER_UNASSIGNED 表示未指定。
   * @returns {Array}
   */
  function filterEntriesByBookkeeper(entries, filter) {
    var list = Array.isArray(entries) ? entries : [];
    if (filter === undefined || filter === null || filter === '') {
      return list.slice();
    }
    if (filter === BOOKKEEPER_FILTER_UNASSIGNED) {
      return list.filter(function (entry) {
        return !entry || bookkeeperKey(entry.bookkeeper) === '';
      });
    }
    var key = bookkeeperKey(filter);
    if (key === '') {
      return list.slice();
    }
    return list.filter(function (entry) {
      return !!entry && bookkeeperKey(entry.bookkeeper) === key;
    });
  }

  /**
   * 把任意来源的头像值规范化为内部值。
   * @param {*} raw
   * @returns {string} fox | cat | dog | panda | rabbit | bear | koala | tiger | ''
   */
  function normalizeAvatar(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    var value = raw.trim();
    return AVATAR_VALUES.indexOf(value) >= 0 ? value : '';
  }

  function avatarHash(name) {
    var points = Array.from(name);
    var hash = 0;
    for (var i = 0; i < points.length; i++) {
      hash = (hash * 31 + points[i].codePointAt(0)) % 2147483647;
    }
    return hash;
  }

  /**
   * 按名字分配默认头像（确定性）。空名字没有头像，返回空字符串。
   * @param {*} name
   * @returns {string}
   */
  function defaultAvatarFor(name) {
    var text = normalizeBookkeeperName(name);
    if (text === '') {
      return '';
    }
    return AVATAR_VALUES[avatarHash(text) % AVATAR_VALUES.length];
  }

  /**
   * 取记账人的头像：显式选择优先，否则按名字分配默认头像。
   * @param {*} name
   * @param {Object} [avatars] 稀疏映射，键为记账人名、值为内部头像值
   * @returns {string}
   */
  function avatarFor(name, avatars) {
    var text = normalizeBookkeeperName(name);
    if (text === '') {
      return '';
    }
    if (isPlainObject(avatars)) {
      var direct = normalizeAvatar(avatars[text]);
      if (direct !== '') {
        return direct;
      }
    }
    return defaultAvatarFor(text);
  }

  function cleanAvatarMap(avatars) {
    var copy = {};
    if (!isPlainObject(avatars)) {
      return copy;
    }
    var keys = Object.keys(avatars);
    for (var i = 0; i < keys.length; i++) {
      var name = normalizeBookkeeperName(keys[i]);
      var value = normalizeAvatar(avatars[keys[i]]);
      if (name !== '' && value !== '') {
        copy[name] = value;
      }
    }
    return copy;
  }

  /**
   * 设置记账人的头像（纯函数，不修改入参）。非法头像值直接忽略。
   * @param {Object} avatars
   * @param {*} name
   * @param {*} value
   * @returns {Object} 新的头像映射
   */
  function setBookkeeperAvatar(avatars, name, value) {
    var next = cleanAvatarMap(avatars);
    var text = normalizeBookkeeperName(name);
    var avatar = normalizeAvatar(value);
    if (text === '' || avatar === '') {
      return next;
    }
    next[text] = avatar;
    return next;
  }

  /**
   * 记账人改名时搬移头像（纯函数，不修改入参）。
   * @param {Object} avatars
   * @param {*} from 旧名字
   * @param {*} to 新名字
   * @returns {Object}
   */
  function renameBookkeeperAvatar(avatars, from, to) {
    var next = {};
    var fromKey = bookkeeperKey(from);
    var toName = normalizeBookkeeperName(to);
    var moved = '';
    if (isPlainObject(avatars)) {
      var keys = Object.keys(avatars);
      for (var i = 0; i < keys.length; i++) {
        var name = normalizeBookkeeperName(keys[i]);
        var value = normalizeAvatar(avatars[keys[i]]);
        if (name === '' || value === '') {
          continue;
        }
        if (fromKey !== '' && bookkeeperKey(name) === fromKey) {
          moved = value;
          continue;
        }
        next[name] = value;
      }
    }
    if (toName !== '' && moved !== '') {
      next[toName] = moved;
    }
    return next;
  }

  /**
   * 删除记账人时移除其头像（纯函数，不修改入参）。
   * @param {Object} avatars
   * @param {*} name
   * @returns {Object}
   */
  function removeBookkeeperAvatar(avatars, name) {
    var next = {};
    var wantedKey = bookkeeperKey(name);
    if (!isPlainObject(avatars)) {
      return next;
    }
    var keys = Object.keys(avatars);
    for (var i = 0; i < keys.length; i++) {
      var key = normalizeBookkeeperName(keys[i]);
      var value = normalizeAvatar(avatars[keys[i]]);
      if (key === '' || value === '') {
        continue;
      }
      if (wantedKey !== '' && bookkeeperKey(key) === wantedKey) {
        continue;
      }
      next[key] = value;
    }
    return next;
  }

  // 皮肤是纯外观设置：固定清单，存稳定的内部值，切换后整页立即生效。
  // 皮肤只决定颜色与配色方案（color-scheme），不影响任何账本数据。
  var SKIN_STORAGE_KEY = 'orcabot.ledger.skin.v1';
  var SKIN_STORAGE_VERSION = 1;

  var SKINS = Object.freeze([
    Object.freeze({
      value: 'ink',
      price: 0,
      label: '墨夜',
      description: '深色，默认皮肤',
      scheme: 'dark',
      themeColor: '#0a0d12',
      preview: Object.freeze({ bg: '#0a0d12', panel: '#161d26', accent: '#4c9aff' })
    }),
    Object.freeze({
      value: 'paper',
      price: 100,
      label: '纸白',
      description: '明亮纸面，清晰配色',
      scheme: 'light',
      themeColor: '#f6f3ed',
      preview: Object.freeze({ bg: '#f6f3ed', panel: '#ffffff', accent: '#2f7df6' })
    }),
    Object.freeze({
      value: 'matcha',
      price: 200,
      label: '抹茶',
      description: '柔和绿色纸面',
      scheme: 'light',
      themeColor: '#eef3ea',
      preview: Object.freeze({ bg: '#eef3ea', panel: '#fbfdf9', accent: '#3f9d63' })
    }),
    Object.freeze({
      value: 'sakura',
      price: 400,
      label: '樱花',
      description: '淡粉纸面',
      scheme: 'light',
      themeColor: '#fbf0f2',
      preview: Object.freeze({ bg: '#fbf0f2', panel: '#fffdfd', accent: '#d95c8a' })
    })
  ]);
  var SKIN_VALUES = Object.freeze(
    SKINS.map(function (skin) {
      return skin.value;
    })
  );
  // 旧数据没有皮肤配置、以及非法/未知值都按默认皮肤「墨夜」处理。
  var DEFAULT_SKIN = 'ink';

  /**
   * 把任意来源的皮肤值规范化为内部值。
   * @param {*} raw
   * @returns {string} ink | paper | matcha | sakura | ''
   */
  function normalizeSkin(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    var value = raw.trim();
    return SKIN_VALUES.indexOf(value) >= 0 ? value : '';
  }

  /**
   * 取皮肤的完整描述（标签、配色方案、预览色）；未知值按默认皮肤。
   * @param {*} raw
   * @returns {{value: string, label: string, description: string, scheme: string,
   *            themeColor: string, preview: Object}}
   */
  function skinInfo(raw) {
    var value = normalizeSkin(raw);
    for (var i = 0; i < SKINS.length; i++) {
      if (SKINS[i].value === value) {
        return SKINS[i];
      }
    }
    return SKINS[0];
  }

  /**
   * 清洗任意来源的皮肤配置。任何结构问题都回退默认皮肤，绝不抛错。
   * @param {*} raw
   * @returns {{skin: string, issue: null|'invalid'}}
   */
  function sanitizeSkin(raw) {
    if (isPlainObject(raw) && raw.version === SKIN_STORAGE_VERSION) {
      var value = normalizeSkin(raw.skin);
      if (value !== '') {
        return { skin: value, issue: null };
      }
    }
    return { skin: DEFAULT_SKIN, issue: 'invalid' };
  }

  /**
   * 从 localStorage 读取皮肤配置，任何异常都降级为默认皮肤。
   * @param {{getItem: function}} storage
   * @returns {{skin: string, issue: null|'corrupt'|'invalid'|'unavailable'}}
   */
  function loadSkin(storage) {
    if (!storage || typeof storage.getItem !== 'function') {
      return { skin: DEFAULT_SKIN, issue: 'unavailable' };
    }

    var text;
    try {
      text = storage.getItem(SKIN_STORAGE_KEY);
    } catch (error) {
      return { skin: DEFAULT_SKIN, issue: 'unavailable' };
    }

    if (text === null || text === undefined || text === '') {
      return { skin: DEFAULT_SKIN, issue: null };
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return { skin: DEFAULT_SKIN, issue: 'corrupt' };
    }

    return sanitizeSkin(parsed);
  }

  /**
   * 写入皮肤配置；存储不可用、配额不足或皮肤值非法时返回 false，不抛错。
   * @param {{setItem: function}} storage
   * @param {*} skin
   * @returns {boolean}
   */
  function saveSkin(storage, skin) {
    var value = normalizeSkin(skin);
    if (!value || !storage || typeof storage.setItem !== 'function') {
      return false;
    }
    try {
      storage.setItem(SKIN_STORAGE_KEY, JSON.stringify({ version: SKIN_STORAGE_VERSION, skin: value }));
      return true;
    } catch (error) {
      return false;
    }
  }

  var LANG_STORAGE_KEY = 'orcabot.ledger.lang.v1';
  var LANG_STORAGE_VERSION = 1;

  var LANGS = Object.freeze([
    Object.freeze({ value: 'zh', label: '中文', bcp47: 'zh-CN' }),
    Object.freeze({ value: 'en', label: 'English', bcp47: 'en' })
  ]);
  var LANG_VALUES = Object.freeze(
    LANGS.map(function (lang) {
      return lang.value;
    })
  );
  var DEFAULT_LANG = 'zh';

  var MESSAGES = Object.freeze({
    zh: Object.freeze({
      'app.title': '记账本',
      'app.subtitle': '记录保存在本机浏览器 · 金额按“分”精确计算',
      'app.settings': '设置',
      'app.noscript': '记账本需要启用 JavaScript 才能使用。',
      'total.label': '合计支出',
      'total.count': '{count} 笔',
      'banner.close': '关闭提示',
      'form.title': '记一笔',
      'form.amount': '金额（元）',
      'form.category': '类别',
      'form.date': '日期',
      'form.bookkeeper': '记账人',
      'form.mood': '心情（可选）',
      'form.weather': '天气（可选）',
      'form.place': '地点（可选）',
      'form.placePlaceholder': '例如：公司、地铁站',
      'form.note': '备注',
      'form.notePlaceholder': '可选，例如：午饭',
      'form.submit': '添加记录',
      'stats.title': '按类别统计支出',
      'stats.empty': '还没有支出，分类统计会显示在这里。',
      'list.title': '明细',
      'list.empty': '还没有记录，先记一笔吧。',
      'list.emptyFiltered': '「{name}」下还没有记录。',
      'list.emptyMultiFilter': '当前筛选下还没有记录。',
      'list.count': '{count} 笔记录',
      'list.countFiltered': '{shown} / {total} 笔记录',
      'filter.categoryLabel': '按分类筛选',
      'filter.allCategories': '全部类别',
      'filter.bookkeeperLabel': '按记账人筛选',
      'filter.allBookkeepers': '全部记账人',
      'filter.moodLabel': '按心情筛选',
      'filter.allMoods': '全部心情',
      'filter.weatherLabel': '按天气筛选',
      'filter.allWeathers': '全部天气',
      'filter.placeLabel': '按地点筛选',
      'filter.allPlaces': '全部地点',
      'common.unrecorded': '未记录',
      'common.inUse': '使用中',
      'common.listSeparator': '；',
      'bookkeeper.unassigned': '未指定',
      'bookkeeper.prefix': '记账人 {name}',
      'entry.noNote': '无备注',
      'entry.deleteLabel': '删除 {category} {date} {amount} 这条记录',
      'entry.deleted': '已删除 {category} {amount}',
      'entry.added': '已记一笔 {category} {amount}',
      'entry.restored': '已恢复删除的记录',
      'toast.undo': '撤销',
      'toast.langChanged': '已切换语言为「{name}」',
      'toast.skinChanged': '已切换皮肤为「{name}」',
      'toast.checkIn': '签到成功，获得 {points} 积分',
      'toast.checkInDone': '今天已经签到过了',
      'toast.skinUnlocked': '已解锁皮肤「{name}」',
      'toast.pointsInsufficient': '积分不足，需要 {price} 积分',
      'toast.categoryAdded': '已添加分类「{name}」',
      'toast.categoryDeleted': '已删除分类「{name}」',
      'toast.bookkeeperAdded': '已添加记账人「{name}」',
      'toast.bookkeeperDeleted': '已删除记账人「{name}」',
      'toast.renamed': '已将「{from}」改名为「{to}」',
      'category.default': '默认',
      'category.usage': '{count} 笔记录',
      'category.newPlaceholder': '新分类名称（1–12 个字符）',
      'category.newLabel': '新分类名称',
      'category.add': '添加分类',
      'category.renameLabel': '分类「{name}」的新名称',
      'bookkeeper.newPlaceholder': '新记账人名称（1–12 个字符）',
      'bookkeeper.newLabel': '新记账人名称',
      'bookkeeper.add': '添加记账人',
      'bookkeeper.renameLabel': '记账人「{name}」的新名称',
      'bookkeeper.avatarLabel': '记账人「{name}」的头像',
      'action.save': '保存',
      'action.cancel': '取消',
      'action.rename': '改名',
      'action.delete': '删除',
      'avatar.fox': '狐狸',
      'avatar.cat': '小猫',
      'avatar.dog': '小狗',
      'avatar.panda': '熊猫',
      'avatar.rabbit': '兔子',
      'avatar.bear': '小熊',
      'avatar.koala': '考拉',
      'avatar.tiger': '老虎',
      'mood.happy': '开心',
      'mood.calm': '平静',
      'mood.heartache': '心疼',
      'mood.impulsive': '冲动',
      'weather.sunny': '晴',
      'weather.cloudy': '多云',
      'weather.overcast': '阴',
      'weather.rain': '雨',
      'weather.snow': '雪',
      'skin.listLabel': '皮肤列表',
      'skin.ink.label': '墨夜',
      'skin.ink.description': '深色，默认皮肤',
      'skin.paper.label': '纸白',
      'skin.paper.description': '明亮纸面，清晰配色',
      'skin.matcha.label': '抹茶',
      'skin.matcha.description': '柔和绿色纸面',
      'skin.sakura.label': '樱花',
      'skin.sakura.description': '淡粉纸面',
      'points.label': '积分',
      'points.streak': '连续签到 {days} 天',
      'checkin.button': '签到 +{points}',
      'checkin.done': '今日已签到',
      'points.tasks': '任务',
      'tasks.title': '任务',
      'tasks.hint': '完成任务后领取积分；领取记录写入积分日志，刷新后保留。',
      'tasks.close': '关闭任务',
      'tasks.progress': '{current}/{target}',
      'tasks.claim': '领取 +{points}',
      'tasks.status.active': '进行中',
      'tasks.status.claimable': '可领取',
      'tasks.status.claimed': '已领取',
      'tasks.claimedToast': '已领取「{name}」+{points} 积分',
      'tasks.reward': '+{points}',
      'task.entry-10.name': '记账新秀',
      'task.entry-10.description': '累计记录满 10 笔',
      'task.entry-50.name': '记账达人',
      'task.entry-50.description': '累计记录满 50 笔',
      'task.entry-100.name': '百笔成就',
      'task.entry-100.description': '累计记录满 100 笔',
      'task.mood-10.name': '心情记录者',
      'task.mood-10.description': '带心情的记录满 10 笔',
      'task.weather-10.name': '天气观察员',
      'task.weather-10.description': '带天气的记录满 10 笔',
      'task.place-10.name': '地点打卡',
      'task.place-10.description': '带地点的记录满 10 笔',
      'task.checkin-7.name': '坚持签到',
      'task.checkin-7.description': '最长连续签到满 7 天',
      'task.category-all.name': '分类全勤',
      'task.category-all.description': '每个分类至少记过 1 笔',
      'task.bookkeeper-2.name': '双人账本',
      'task.bookkeeper-2.description': '至少 2 个记账人各有记录',
      'task.weekend.name': '周末记账',
      'task.weekend.description': '周六、周日各记过 1 笔',
      'task.note-10.name': '备注习惯',
      'task.note-10.description': '带备注的记录满 10 笔',
      'task.big-100.name': '一掷百金',
      'task.big-100.description': '有一笔金额 ≥ ¥100 的记录',
      'task.day-3.name': '忙碌一天',
      'task.day-3.description': '同一天记录满 3 笔',
      'task.month-30.name': '月度达人',
      'task.month-30.description': '同一自然月记录满 30 笔',
      'task.days-30.name': '记账 30 天',
      'task.days-30.description': '在 30 个不同日期记过账',
      'task.mood-all.name': '心情全收集',
      'task.mood-all.description': '四种心情各记过至少 1 笔',
      'task.weather-all.name': '天气全收集',
      'task.weather-all.description': '五类天气各记过至少 1 笔',
      'task.category-20.name': '分类专精',
      'task.category-20.description': '任一分类累计满 20 笔',
      'task.checkin-30.name': '累计签到',
      'task.checkin-30.description': '累计签到满 30 天',
      'task.shop-1.name': '皮肤收藏家',
      'task.shop-1.description': '兑换过至少 1 个付费皮肤',
      'task.checkin-100.name': '百日签到',
      'task.checkin-100.description': '不同日期累计签到满 100 天',
      'task.checkin-3.name': '签到起步',
      'task.checkin-3.description': '最长连续签到满 3 天',
      'task.checkin-21.name': '三周坚持',
      'task.checkin-21.description': '最长连续签到满 21 天',
      'task.checkin-50.name': '累计签到 50 天',
      'task.checkin-50.description': '不同日期累计签到满 50 天',
      'task.checkin-month-20.name': '月度全勤',
      'task.checkin-month-20.description': '同一自然月签到满 20 天',
      'task.checkin-weekend.name': '周末签到',
      'task.checkin-weekend.description': '周六、周日都签到过',
      'task.place-kinds-10.name': '走遍十地',
      'task.place-kinds-10.description': '记录过 10 个不同地点',
      'task.streak-14.name': '签到半月',
      'task.streak-14.description': '最长连续签到满 14 天',
      'task.weekday-all.name': '工作日全勤',
      'task.weekday-all.description': '周一至周五各记过至少 1 笔',
      'task.year-100.name': '年度冲刺',
      'task.year-100.description': '同一自然年记录满 100 笔',
      'task.streak-entries-7.name': '记账连击',
      'task.streak-entries-7.description': '最长连续记账满 7 天',
      'task.bookkeeper-3.name': '三人账本',
      'task.bookkeeper-3.description': '至少 3 个记账人各有记录',
      'task.day-5.name': '单日五笔',
      'task.day-5.description': '同一天记录满 5 笔',
      'garden.open': '家园',
      'garden.title': '家园',
      'garden.hint': '用积分买种子，种下后等它成熟再收获。',
      'garden.close': '关闭家园',
      'garden.shopTitle': '种子商店',
      'garden.plotsTitle': '我的花园',
      'garden.plant': '种下',
      'garden.planted': '已种下「{name}」',
      'garden.insufficient': '积分不足，种下「{name}」需要 {price} 积分',
      'garden.occupied': '没有空地块了，先收获成熟的植物吧',
      'garden.harvest': '收获',
      'garden.harvested': '已收获「{name}」，获得 {points} 积分',
      'garden.growing': '还没成熟，再等一会儿',
      'garden.empty': '这块地还没有植物',
      'garden.emptyPlot': '空地',
      'garden.ready': '可收获',
      'garden.remaining': '还剩 {time}',
      'garden.time': '{minutes} 分 {seconds} 秒',
      'garden.timeSeconds': '{seconds} 秒',
      'garden.price': '{price} 积分',
      'garden.reward': '收获 +{points}',
      'dungeon.open': '副本',
      'dungeon.title': '副本轮盘',
      'dungeon.hint': '每天可以摇一次轮盘，随机掉落积分或金币。',
      'dungeon.close': '关闭副本轮盘',
      'dungeon.wheelLabel': '轮盘扇区',
      'dungeon.spin': '摇奖',
      'dungeon.spun': '今天已经摇过了',
      'dungeon.done': '今天已经摇过了，明天再来吧',
      'dungeon.result': '今日掉落：{prize}',
      'dungeon.coins': '金币',
      'dungeon.won': '获得 {prize}',
      'segment.points': '积分 +{points}',
      'segment.coins': '金币 +{coins}',
      'segment.coin': '金币 +{coins}',
      'seed.grass.name': '小草',
      'seed.wildflower.name': '野花',
      'seed.sunflower.name': '向日葵',
      'seed.tree.name': '小树',
      'seed.cactus.name': '仙人掌',
      'seed.clover.name': '四叶草',
      'shop.locked': '需要 {price} 积分兑换',
      'shop.owned': '已拥有',
      'lang.listLabel': '语言列表',
      'lang.zh.description': '界面文字使用简体中文',
      'lang.en.description': '界面文字使用英文',
      'settings.tabsLabel': '设置分类',
      'settings.close': '关闭设置',
      'settings.categoriesTitle': '分类管理',
      'settings.categoriesHint': '名称 1–12 个字符，最多 50 个分类，不能重名；有记录使用的分类不能删除。',
      'settings.bookkeepersTitle': '记账人管理',
      'settings.bookkeepersHint':
        '名称 1–12 个字符，最多 50 个记账人，不能重名；有记录使用的记账人不能删除，至少保留 1 个。',
      'settings.skinsTitle': '皮肤设置',
      'settings.skinsHint': '选择一套界面皮肤，点击立即生效；用签到积分兑换新皮肤；偏好保存在本机浏览器。',
      'settings.langTitle': '语言设置',
      'settings.langHint': '选择界面语言，点击立即生效；只影响界面文字，不改动账本数据。',
      'tabs.categories': '分类',
      'tabs.bookkeepers': '记账人',
      'tabs.skins': '皮肤',
      'tabs.lang': '语言',
      'footer.note': '数据仅保存在本机浏览器（localStorage），不会上传。',
      'banner.entriesSaveFailed': '无法写入本地存储（可能空间已满或被浏览器限制），新记录可能在刷新后丢失。',
      'banner.categoriesSaveFailed': '无法保存分类设置（可能空间已满或被浏览器限制），分类改动可能在刷新后丢失。',
      'banner.bookkeepersSaveFailed': '无法保存记账人设置（可能空间已满或被浏览器限制），记账人改动可能在刷新后丢失。',
      'banner.skinSaveFailed': '无法保存皮肤设置（可能空间已满或被浏览器限制），皮肤改动可能在刷新后丢失。',
      'banner.langSaveFailed': '无法保存语言设置（可能空间已满或被浏览器限制），语言偏好可能在刷新后丢失。',
      'banner.storageUnavailable': '当前浏览器无法使用本地存储，记录只在本次页面有效，刷新后会丢失。',
      'banner.entriesCorrupt': '本地数据格式异常，已忽略损坏内容，从空账本开始。',
      'banner.categoriesUnreadable': '分类设置无法读取，已恢复为默认分类。',
      'banner.bookkeepersUnreadable': '记账人设置无法读取，已恢复为默认记账人。',
      'banner.skinUnreadable': '皮肤设置无法读取，已恢复为默认皮肤。',
      'banner.pointsUnreadable': '积分数据无法读取，已从零开始。',
      'banner.pointsSaveFailed': '无法保存积分数据（可能空间已满或被浏览器限制），签到和兑换可能在刷新后丢失。',
      'banner.langUnreadable': '语言设置无法读取，已恢复为默认中文。',
      'banner.repaired': '本地数据已自动修复：{details}。',
      'banner.repairedFields': '{count} 条记录字段缺失，已自动补齐',
      'banner.repairedDropped': '{count} 条无效记录已忽略',
      'error.amount.empty': '请输入金额。',
      'error.amount.invalid': '金额必须是数字，例如 12.50。',
      'error.amount.too-many-decimals': '金额最多两位小数。',
      'error.amount.not-positive': '金额必须大于 0。',
      'error.amount.too-large': '金额过大，单笔不能超过 9,999,999,999.99 元。',
      'error.amount.generic': '金额无效。',
      'error.category.empty': '分类名称不能为空。',
      'error.category.invalid': '分类名称不能包含换行或控制字符。',
      'error.category.too-long': '分类名称不能超过 {max} 个字符。',
      'error.category.too-many': '分类数量已达上限（最多 {max} 个）。',
      'error.category.duplicate': '已存在同名分类。',
      'error.category.missing': '分类不存在，可能已被删除。',
      'error.category.in-use': '该分类还有记录，无法删除。',
      'error.category.in-use-count': '「{name}」还有 {count} 笔记录，无法删除。',
      'error.category.last': '至少要保留一个分类。',
      'error.category.generic': '分类名称无效。',
      'error.category.deleteFailed': '无法删除该分类。',
      'error.category.choose': '请选择有效的分类。',
      'error.bookkeeper.empty': '记账人名称不能为空。',
      'error.bookkeeper.invalid': '记账人名称不能包含换行或控制字符。',
      'error.bookkeeper.too-long': '记账人名称不能超过 {max} 个字符。',
      'error.bookkeeper.too-many': '记账人数量已达上限（最多 {max} 个）。',
      'error.bookkeeper.duplicate': '已存在同名记账人。',
      'error.bookkeeper.reserved': '「未指定」是保留名称，请换一个名称。',
      'error.bookkeeper.missing': '记账人不存在，可能已被删除。',
      'error.bookkeeper.in-use': '该记账人还有记录，无法删除。',
      'error.bookkeeper.in-use-count': '「{name}」还有 {count} 笔记录，无法删除。',
      'error.bookkeeper.last': '至少要保留一个记账人。',
      'error.bookkeeper.generic': '记账人名称无效。',
      'error.bookkeeper.deleteFailed': '无法删除该记账人。',
      'error.bookkeeper.choose': '请选择有效的记账人。',
      'error.place.empty': '地点不能只有空格，请填写内容或留空。',
      'error.place.too-long': '地点不能超过 {max} 个字符。',
      'error.place.reserved': '「{label}」是保留名称，请换一个地点。',
      'error.place.reservedInternal': '「{value}」是系统保留值，请换一个地点。',
      'error.place.invalid': '请输入有效的地点。',
      'error.date.invalid': '请选择有效日期。',
      'error.note.too-long': '备注不能超过 {max} 个字符。'
    }),
    en: Object.freeze({
      'app.title': 'Ledger',
      'app.subtitle': 'Entries stay in this browser · amounts counted in exact cents',
      'app.settings': 'Settings',
      'app.noscript': 'This ledger needs JavaScript enabled.',
      'total.label': 'Total spent',
      'total.count': '{count} entries',
      'banner.close': 'Close notice',
      'form.title': 'New entry',
      'form.amount': 'Amount (CNY)',
      'form.category': 'Category',
      'form.date': 'Date',
      'form.bookkeeper': 'Bookkeeper',
      'form.mood': 'Mood (optional)',
      'form.weather': 'Weather (optional)',
      'form.place': 'Place (optional)',
      'form.placePlaceholder': 'e.g. Office, subway station',
      'form.note': 'Note',
      'form.notePlaceholder': 'Optional, e.g. Lunch',
      'form.submit': 'Add entry',
      'stats.title': 'Spending by category',
      'stats.empty': 'No spending yet. Category totals will appear here.',
      'list.title': 'Entries',
      'list.empty': 'No entries yet. Add your first one.',
      'list.emptyFiltered': 'No entries for “{name}”.',
      'list.emptyMultiFilter': 'No entries match the current filters.',
      'list.count': '{count} entries',
      'list.countFiltered': '{shown} / {total} entries',
      'filter.categoryLabel': 'Filter by category',
      'filter.allCategories': 'All categories',
      'filter.bookkeeperLabel': 'Filter by bookkeeper',
      'filter.allBookkeepers': 'All bookkeepers',
      'filter.moodLabel': 'Filter by mood',
      'filter.allMoods': 'All moods',
      'filter.weatherLabel': 'Filter by weather',
      'filter.allWeathers': 'All weather',
      'filter.placeLabel': 'Filter by place',
      'filter.allPlaces': 'All places',
      'common.unrecorded': 'Not recorded',
      'common.inUse': 'In use',
      'common.listSeparator': '; ',
      'bookkeeper.unassigned': 'Unassigned',
      'bookkeeper.prefix': 'by {name}',
      'entry.noNote': 'No note',
      'entry.deleteLabel': 'Delete the {category} {date} {amount} entry',
      'entry.deleted': 'Deleted {category} {amount}',
      'entry.added': 'Added {category} {amount}',
      'entry.restored': 'Entry restored',
      'toast.undo': 'Undo',
      'toast.langChanged': 'Language switched to {name}',
      'toast.skinChanged': 'Skin switched to {name}',
      'toast.checkIn': 'Checked in and earned {points} points',
      'toast.checkInDone': 'Already checked in today',
      'toast.skinUnlocked': 'Unlocked the “{name}” skin',
      'toast.pointsInsufficient': 'Not enough points; this needs {price}',
      'toast.categoryAdded': 'Added category “{name}”',
      'toast.categoryDeleted': 'Deleted category “{name}”',
      'toast.bookkeeperAdded': 'Added bookkeeper “{name}”',
      'toast.bookkeeperDeleted': 'Deleted bookkeeper “{name}”',
      'toast.renamed': 'Renamed “{from}” to “{to}”',
      'category.default': 'Default',
      'category.usage': '{count} entries',
      'category.newPlaceholder': 'New category name (1–12 characters)',
      'category.newLabel': 'New category name',
      'category.add': 'Add category',
      'category.renameLabel': 'New name for category “{name}”',
      'bookkeeper.newPlaceholder': 'New bookkeeper name (1–12 characters)',
      'bookkeeper.newLabel': 'New bookkeeper name',
      'bookkeeper.add': 'Add bookkeeper',
      'bookkeeper.renameLabel': 'New name for bookkeeper “{name}”',
      'bookkeeper.avatarLabel': 'Avatar for bookkeeper “{name}”',
      'action.save': 'Save',
      'action.cancel': 'Cancel',
      'action.rename': 'Rename',
      'action.delete': 'Delete',
      'avatar.fox': 'Fox',
      'avatar.cat': 'Cat',
      'avatar.dog': 'Dog',
      'avatar.panda': 'Panda',
      'avatar.rabbit': 'Rabbit',
      'avatar.bear': 'Bear',
      'avatar.koala': 'Koala',
      'avatar.tiger': 'Tiger',
      'mood.happy': 'Happy',
      'mood.calm': 'Calm',
      'mood.heartache': 'Heartache',
      'mood.impulsive': 'Impulsive',
      'weather.sunny': 'Sunny',
      'weather.cloudy': 'Cloudy',
      'weather.overcast': 'Overcast',
      'weather.rain': 'Rain',
      'weather.snow': 'Snow',
      'skin.listLabel': 'Skin list',
      'skin.ink.label': 'Ink night',
      'skin.ink.description': 'Dark, the default skin',
      'skin.paper.label': 'Paper white',
      'skin.paper.description': 'Bright paper, crisp colors',
      'skin.matcha.label': 'Matcha',
      'skin.matcha.description': 'Soft green paper',
      'skin.sakura.label': 'Sakura',
      'skin.sakura.description': 'Pale pink paper',
      'points.label': 'Points',
      'points.streak': '{days}-day check-in streak',
      'checkin.button': 'Check in +{points}',
      'checkin.done': 'Checked in today',
      'points.tasks': 'Tasks',
      'tasks.title': 'Tasks',
      'tasks.hint':
        'Claim points when a task is complete. Claims go into the points log and survive a refresh.',
      'tasks.close': 'Close tasks',
      'tasks.progress': '{current}/{target}',
      'tasks.claim': 'Claim +{points}',
      'tasks.status.active': 'In progress',
      'tasks.status.claimable': 'Ready to claim',
      'tasks.status.claimed': 'Claimed',
      'tasks.claimedToast': 'Claimed "{name}" +{points} points',
      'tasks.reward': '+{points}',
      'task.entry-10.name': 'Entry rookie',
      'task.entry-10.description': 'Record 10 entries in total',
      'task.entry-50.name': 'Entry expert',
      'task.entry-50.description': 'Record 50 entries in total',
      'task.entry-100.name': 'Century club',
      'task.entry-100.description': 'Record 100 entries in total',
      'task.mood-10.name': 'Mood tracker',
      'task.mood-10.description': 'Record 10 entries with a mood',
      'task.weather-10.name': 'Weather watcher',
      'task.weather-10.description': 'Record 10 entries with weather',
      'task.place-10.name': 'Place check-in',
      'task.place-10.description': 'Record 10 entries with a place',
      'task.checkin-7.name': 'Streak keeper',
      'task.checkin-7.description': 'Reach a 7-day check-in streak',
      'task.category-all.name': 'Category sweep',
      'task.category-all.description': 'Record at least one entry in every category',
      'task.bookkeeper-2.name': 'Two keepers',
      'task.bookkeeper-2.description': 'Have entries from at least 2 bookkeepers',
      'task.weekend.name': 'Weekend ledger',
      'task.weekend.description': 'Record an entry on both Saturday and Sunday',
      'task.note-10.name': 'Note habit',
      'task.note-10.description': 'Record 10 entries with a note',
      'task.big-100.name': 'Big spender',
      'task.big-100.description': 'Record a single entry of ¥100 or more',
      'task.day-3.name': 'Busy day',
      'task.day-3.description': 'Record 3 entries on the same day',
      'task.month-30.name': 'Monthly pro',
      'task.month-30.description': 'Record 30 entries in one calendar month',
      'task.days-30.name': '30-day habit',
      'task.days-30.description': 'Record entries on 30 different days',
      'task.mood-all.name': 'Mood collector',
      'task.mood-all.description': 'Use all four moods at least once',
      'task.weather-all.name': 'Weather collector',
      'task.weather-all.description': 'Use all five weather types at least once',
      'task.category-20.name': 'Category specialist',
      'task.category-20.description': 'Reach 20 entries in any one category',
      'task.checkin-30.name': '30 check-ins',
      'task.checkin-30.description': 'Check in on 30 different days',
      'task.shop-1.name': 'Skin collector',
      'task.shop-1.description': 'Unlock at least one paid skin',
      'task.checkin-100.name': 'Hundred check-ins',
      'task.checkin-100.description': 'Check in on 100 different days',
      'task.checkin-3.name': 'Check-in start',
      'task.checkin-3.description': 'Reach a 3-day check-in streak',
      'task.checkin-21.name': 'Three-week habit',
      'task.checkin-21.description': 'Reach a 21-day check-in streak',
      'task.checkin-50.name': '50 check-in days',
      'task.checkin-50.description': 'Check in on 50 different days',
      'task.checkin-month-20.name': 'Monthly check-in',
      'task.checkin-month-20.description': 'Check in on 20 different days in one month',
      'task.checkin-weekend.name': 'Weekend check-in',
      'task.checkin-weekend.description': 'Check in on both a Saturday and a Sunday',
      'task.place-kinds-10.name': 'Ten places',
      'task.place-kinds-10.description': 'Record 10 different places',
      'task.streak-14.name': 'Two-week streak',
      'task.streak-14.description': 'Reach a 14-day check-in streak',
      'task.weekday-all.name': 'Weekday sweep',
      'task.weekday-all.description': 'Record an entry on every weekday',
      'task.year-100.name': 'Year sprint',
      'task.year-100.description': 'Record 100 entries in one calendar year',
      'task.streak-entries-7.name': 'Entry streak',
      'task.streak-entries-7.description': 'Record entries on 7 consecutive days',
      'task.bookkeeper-3.name': 'Three keepers',
      'task.bookkeeper-3.description': 'Have entries from at least 3 bookkeepers',
      'task.day-5.name': 'Five-a-day',
      'task.day-5.description': 'Record 5 entries on the same day',
      'garden.open': 'Garden',
      'garden.title': 'Garden',
      'garden.hint': 'Buy seeds with points, plant them, and harvest when ripe.',
      'garden.close': 'Close garden',
      'garden.shopTitle': 'Seed shop',
      'garden.plotsTitle': 'My garden',
      'garden.plant': 'Plant',
      'garden.planted': 'Planted "{name}"',
      'garden.insufficient': 'Not enough points: planting "{name}" costs {price}',
      'garden.occupied': 'No empty plot left; harvest a ripe plant first',
      'garden.harvest': 'Harvest',
      'garden.harvested': 'Harvested "{name}" for {points} points',
      'garden.growing': 'Not ripe yet, wait a little longer',
      'garden.empty': 'This plot is empty',
      'garden.emptyPlot': 'Empty',
      'garden.ready': 'Ready',
      'garden.remaining': '{time} left',
      'garden.time': '{minutes}m {seconds}s',
      'garden.timeSeconds': '{seconds}s',
      'garden.price': '{price} points',
      'garden.reward': 'Harvest +{points}',
      'dungeon.open': 'Dungeon',
      'dungeon.title': 'Dungeon wheel',
      'dungeon.hint': 'Spin the wheel once a day for a random points or coin drop.',
      'dungeon.close': 'Close dungeon wheel',
      'dungeon.wheelLabel': 'Wheel sectors',
      'dungeon.spin': 'Spin',
      'dungeon.spun': 'Already spun today',
      'dungeon.done': 'Already spun today; come back tomorrow',
      'dungeon.result': "Today's drop: {prize}",
      'dungeon.coins': 'Coins',
      'dungeon.won': 'Won {prize}',
      'segment.points': '{points} points',
      'segment.coins': '{coins} coins',
      'segment.coin': '{coins} coin',
      'seed.grass.name': 'Grass',
      'seed.wildflower.name': 'Wildflower',
      'seed.sunflower.name': 'Sunflower',
      'seed.tree.name': 'Sapling',
      'seed.cactus.name': 'Cactus',
      'seed.clover.name': 'Clover',
      'shop.locked': 'Unlock for {price} points',
      'shop.owned': 'Owned',
      'lang.listLabel': 'Language list',
      'lang.zh.description': 'Interface in Simplified Chinese',
      'lang.en.description': 'Interface in English',
      'settings.tabsLabel': 'Settings sections',
      'settings.close': 'Close settings',
      'settings.categoriesTitle': 'Categories',
      'settings.categoriesHint':
        'Names are 1–12 characters, up to 50 categories, no duplicates; a category still used by an entry cannot be deleted.',
      'settings.bookkeepersTitle': 'Bookkeepers',
      'settings.bookkeepersHint':
        'Names are 1–12 characters, up to 50 bookkeepers, no duplicates; a bookkeeper still used by an entry cannot be deleted, and at least one must remain.',
      'settings.skinsTitle': 'Skins',
      'settings.skinsHint':
        'Pick a skin. It applies immediately; unlock new skins with check-in points; the choice is saved in this browser.',
      'settings.langTitle': 'Language',
      'settings.langHint':
        'Pick the interface language. It applies immediately and never changes ledger data.',
      'tabs.categories': 'Categories',
      'tabs.bookkeepers': 'Bookkeepers',
      'tabs.skins': 'Skins',
      'tabs.lang': 'Language',
      'footer.note': 'Data stays in this browser (localStorage) and is never uploaded.',
      'banner.entriesSaveFailed':
        'Cannot write to local storage (it may be full or blocked); new entries may be lost after a refresh.',
      'banner.categoriesSaveFailed':
        'Cannot save category settings (storage may be full or blocked); changes may be lost after a refresh.',
      'banner.bookkeepersSaveFailed':
        'Cannot save bookkeeper settings (storage may be full or blocked); changes may be lost after a refresh.',
      'banner.skinSaveFailed':
        'Cannot save the skin setting (storage may be full or blocked); the choice may be lost after a refresh.',
      'banner.langSaveFailed':
        'Cannot save the language setting (storage may be full or blocked); the choice may be lost after a refresh.',
      'banner.storageUnavailable':
        'Local storage is unavailable; entries last only for this page load and will be lost after a refresh.',
      'banner.entriesCorrupt':
        'Local data is malformed; the damaged content was ignored and the ledger starts empty.',
      'banner.categoriesUnreadable': 'Category settings could not be read; defaults restored.',
      'banner.bookkeepersUnreadable': 'Bookkeeper settings could not be read; defaults restored.',
      'banner.skinUnreadable': 'Skin settings could not be read; the default skin was restored.',
      'banner.pointsUnreadable': 'Points data could not be read; starting from zero.',
      'banner.pointsSaveFailed':
        'Cannot save points data (storage may be full or blocked); check-ins and unlocks may be lost after a refresh.',
      'banner.langUnreadable': 'Language settings could not be read; Chinese was restored.',
      'banner.repaired': 'Local data was repaired automatically: {details}.',
      'banner.repairedFields': '{count} entries had missing fields, now filled in',
      'banner.repairedDropped': '{count} invalid entries ignored',
      'error.amount.empty': 'Enter an amount.',
      'error.amount.invalid': 'Amount must be a number, such as 12.50.',
      'error.amount.too-many-decimals': 'Amount allows at most two decimals.',
      'error.amount.not-positive': 'Amount must be greater than 0.',
      'error.amount.too-large': 'Amount is too large; a single entry cannot exceed 9,999,999,999.99.',
      'error.amount.generic': 'Invalid amount.',
      'error.category.empty': 'Category name cannot be empty.',
      'error.category.invalid': 'Category name cannot contain line breaks or control characters.',
      'error.category.too-long': 'Category name cannot exceed {max} characters.',
      'error.category.too-many': 'Category limit reached (at most {max}).',
      'error.category.duplicate': 'A category with that name already exists.',
      'error.category.missing': 'Category not found; it may have been deleted.',
      'error.category.in-use': 'This category still has entries, so it cannot be deleted.',
      'error.category.in-use-count': '“{name}” still has {count} entries, so it cannot be deleted.',
      'error.category.last': 'At least one category must remain.',
      'error.category.generic': 'Invalid category name.',
      'error.category.deleteFailed': 'This category cannot be deleted.',
      'error.category.choose': 'Choose a valid category.',
      'error.bookkeeper.empty': 'Bookkeeper name cannot be empty.',
      'error.bookkeeper.invalid': 'Bookkeeper name cannot contain line breaks or control characters.',
      'error.bookkeeper.too-long': 'Bookkeeper name cannot exceed {max} characters.',
      'error.bookkeeper.too-many': 'Bookkeeper limit reached (at most {max}).',
      'error.bookkeeper.duplicate': 'A bookkeeper with that name already exists.',
      'error.bookkeeper.reserved': '“未指定” is a reserved name; choose another.',
      'error.bookkeeper.missing': 'Bookkeeper not found; it may have been deleted.',
      'error.bookkeeper.in-use': 'This bookkeeper still has entries, so cannot be deleted.',
      'error.bookkeeper.in-use-count': '“{name}” still has {count} entries, so cannot be deleted.',
      'error.bookkeeper.last': 'At least one bookkeeper must remain.',
      'error.bookkeeper.generic': 'Invalid bookkeeper name.',
      'error.bookkeeper.deleteFailed': 'This bookkeeper cannot be deleted.',
      'error.bookkeeper.choose': 'Choose a valid bookkeeper.',
      'error.place.empty': 'Place cannot be only spaces; enter a value or leave it blank.',
      'error.place.too-long': 'Place cannot exceed {max} characters.',
      'error.place.reserved': '“{label}” is reserved; choose another place.',
      'error.place.reservedInternal': '“{value}” is a system value; choose another place.',
      'error.place.invalid': 'Enter a valid place.',
      'error.date.invalid': 'Choose a valid date.',
      'error.note.too-long': 'Note cannot exceed {max} characters.'
    })
  });

  /**
   * 把任意来源的语言值规范化为内部值。
   * @param {*} raw
   * @returns {string} zh | en | ''
   */
  function normalizeLang(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    var value = raw.trim();
    return LANG_VALUES.indexOf(value) >= 0 ? value : '';
  }

  /**
   * 取语言的完整描述（标签、BCP 47 代码）；未知值按默认语言。
   * @param {*} raw
   * @returns {{value: string, label: string, bcp47: string}}
   */
  function langInfo(raw) {
    var value = normalizeLang(raw);
    for (var i = 0; i < LANGS.length; i++) {
      if (LANGS[i].value === value) {
        return LANGS[i];
      }
    }
    return LANGS[0];
  }

  /**
   * 清洗任意来源的语言配置。任何结构问题都回退默认语言，绝不抛错。
   * @param {*} raw
   * @returns {{lang: string, issue: null|'invalid'}}
   */
  function sanitizeLang(raw) {
    if (isPlainObject(raw) && raw.version === LANG_STORAGE_VERSION) {
      var value = normalizeLang(raw.lang);
      if (value !== '') {
        return { lang: value, issue: null };
      }
    }
    return { lang: DEFAULT_LANG, issue: 'invalid' };
  }

  /**
   * 从 localStorage 读取语言配置，任何异常都降级为默认语言。
   * @param {{getItem: function}} storage
   * @returns {{lang: string, issue: null|'corrupt'|'invalid'|'unavailable'}}
   */
  function loadLang(storage) {
    if (!storage || typeof storage.getItem !== 'function') {
      return { lang: DEFAULT_LANG, issue: 'unavailable' };
    }

    var text;
    try {
      text = storage.getItem(LANG_STORAGE_KEY);
    } catch (error) {
      return { lang: DEFAULT_LANG, issue: 'unavailable' };
    }

    if (text === null || text === undefined || text === '') {
      return { lang: DEFAULT_LANG, issue: null };
    }

    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return { lang: DEFAULT_LANG, issue: 'corrupt' };
    }

    return sanitizeLang(parsed);
  }

  /**
   * 写入语言配置；存储不可用、配额不足或语言值非法时返回 false，不抛错。
   * @param {{setItem: function}} storage
   * @param {*} lang
   * @returns {boolean}
   */
  function saveLang(storage, lang) {
    var value = normalizeLang(lang);
    if (!value || !storage || typeof storage.setItem !== 'function') {
      return false;
    }
    try {
      storage.setItem(LANG_STORAGE_KEY, JSON.stringify({ version: LANG_STORAGE_VERSION, lang: value }));
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * 取界面文案并替换 {name} 形式的占位符。
   * 未知 lang 回退中文；缺 key 时返回 key 本身。
   * @param {string} lang zh | en
   * @param {string} key MESSAGES 里的稳定键
   * @param {Object} [params] 占位符取值，例如 {count: 3}
   * @returns {string}
   */
  function t(lang, key, params) {
    var table = Object.prototype.hasOwnProperty.call(MESSAGES, lang) ? MESSAGES[lang] : MESSAGES[DEFAULT_LANG];
    var text = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : key;
    if (!params || typeof text !== 'string') {
      return text;
    }
    return text.replace(/\{(\w+)\}/g, function (match, name) {
      return Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match;
    });
  }

  /**
   * 把任意来源的心情值规范化为内部值；缺失、非法值一律返回空字符串（未记录）。
   * @param {*} raw
   * @returns {string} happy | calm | heartache | impulsive | ''
   */
  function normalizeMood(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    var value = raw.trim();
    return MOOD_VALUES.indexOf(value) >= 0 ? value : '';
  }

  /**
   * 心情的展示文案：合法内部值返回「😄 开心」等，否则返回「未记录」。
   * @param {*} raw
   * @param {string} [lang] 界面语言，缺省为中文
   * @returns {string}
   */
  function moodLabel(raw, lang) {
    var value = normalizeMood(raw);
    for (var i = 0; i < MOODS.length; i++) {
      if (MOODS[i].value === value) {
        return MOODS[i].emoji + ' ' + t(lang, 'mood.' + value);
      }
    }
    return t(lang, 'common.unrecorded');
  }

  /**
   * 按心情筛选记录（纯函数，不修改入参）。
   * @param {Array} entries
   * @param {string} filter 空字符串表示全部；MOOD_FILTER_UNRECORDED 表示未记录。
   * @returns {Array}
   */
  function filterEntriesByMood(entries, filter) {
    var list = Array.isArray(entries) ? entries : [];
    if (filter === undefined || filter === null || filter === '') {
      return list.slice();
    }
    if (filter === MOOD_FILTER_UNRECORDED) {
      return list.filter(function (entry) {
        return !entry || normalizeMood(entry.mood) === '';
      });
    }
    var value = normalizeMood(filter);
    if (value === '') {
      // 未知的筛选值不匹配任何记录，避免把非法值当成「全部」。
      return [];
    }
    return list.filter(function (entry) {
      return !!entry && normalizeMood(entry.mood) === value;
    });
  }

  /**
   * 把任意来源的天气值规范化为内部值；缺失、非法值一律返回空字符串（未记录）。
   * 大小写不匹配（如 "Sunny"）同样视为非法。
   * @param {*} raw
   * @returns {string} sunny | cloudy | overcast | rain | snow | ''
   */
  function normalizeWeather(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    var value = raw.trim();
    return WEATHER_VALUES.indexOf(value) >= 0 ? value : '';
  }

  /**
   * 天气的展示文案：合法内部值返回「☀️ 晴」等，否则返回「未记录」。
   * @param {*} raw
   * @param {string} [lang] 界面语言，缺省为中文
   * @returns {string}
   */
  function weatherLabel(raw, lang) {
    var value = normalizeWeather(raw);
    for (var i = 0; i < WEATHERS.length; i++) {
      if (WEATHERS[i].value === value) {
        return WEATHERS[i].emoji + ' ' + t(lang, 'weather.' + value);
      }
    }
    return t(lang, 'common.unrecorded');
  }

  /**
   * 按天气筛选记录（纯函数，不修改入参）。
   * @param {Array} entries
   * @param {string} filter 空字符串表示全部；WEATHER_FILTER_UNRECORDED 表示未记录。
   * @returns {Array}
   */
  function filterEntriesByWeather(entries, filter) {
    var list = Array.isArray(entries) ? entries : [];
    if (filter === undefined || filter === null || filter === '') {
      return list.slice();
    }
    if (filter === WEATHER_FILTER_UNRECORDED) {
      return list.filter(function (entry) {
        return !entry || normalizeWeather(entry.weather) === '';
      });
    }
    var value = normalizeWeather(filter);
    if (value === '') {
      // 未知的筛选值不匹配任何记录，避免把非法值当成「全部」。
      return [];
    }
    return list.filter(function (entry) {
      return !!entry && normalizeWeather(entry.weather) === value;
    });
  }

  /**
   * 地点保留名比较键：全角空格转半角后去掉所有空白，
   * 与分类/记账人判重时的空白归一规则一致；普通地点仍按 normalizePlace 保存。
   * @param {*} raw
   * @returns {string}
   */
  function placeKey(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    return raw.replace(/　/g, ' ').replace(/\s+/g, '');
  }

  /**
   * 规范化地点：只接受字符串，去掉首尾空白后按 Unicode 码点限制 1–20 个字符。
   * 缺失、只有空白、超长与非字符串一律返回空字符串（视为未记录）。
   * @param {*} raw
   * @returns {string}
   */
  function normalizePlace(raw) {
    if (typeof raw !== 'string') {
      return '';
    }
    var place = raw.trim();
    if (place === '' || Array.from(place).length > MAX_PLACE_LENGTH) {
      return '';
    }
    return place;
  }

  /**
   * 地点的展示文案：合法值原样返回，缺失或非法值返回「未记录」。
   * @param {*} raw
   * @param {string} [lang] 界面语言，缺省为中文
   * @returns {string}
   */
  function placeLabel(raw, lang) {
    var place = normalizePlace(raw);
    return place === '' ? t(lang, 'common.unrecorded') : place;
  }

  /**
   * 从记录中收集出现过的地点：忽略空值与非法值，去重后按中文排序。
   * 纯函数，不修改入参，也不会补写记录。
   * @param {Array} entries
   * @returns {Array<string>}
   */
  function collectPlaces(entries) {
    var list = Array.isArray(entries) ? entries : [];
    var seen = Object.create(null);
    var places = [];
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (!entry) {
        continue;
      }
      var place = normalizePlace(entry.place);
      if (place === '' || seen[place]) {
        continue;
      }
      seen[place] = true;
      places.push(place);
    }
    places.sort(function (a, b) {
      var order = a.localeCompare(b, 'zh');
      if (order !== 0) {
        return order;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    });
    return places;
  }

  /**
   * 按地点筛选记录（纯函数，不修改入参）。
   * @param {Array} entries
   * @param {string} filter 空字符串表示全部；PLACE_FILTER_UNRECORDED 表示未记录。
   * @returns {Array}
   */
  function filterEntriesByPlace(entries, filter) {
    var list = Array.isArray(entries) ? entries : [];
    if (filter === undefined || filter === null || filter === '') {
      return list.slice();
    }
    if (filter === PLACE_FILTER_UNRECORDED) {
      return list.filter(function (entry) {
        return !entry || normalizePlace(entry.place) === '';
      });
    }
    var place = normalizePlace(filter);
    if (place === '') {
      // 未知的筛选值不匹配任何记录，避免把非法值当成「全部」。
      return [];
    }
    return list.filter(function (entry) {
      return !!entry && normalizePlace(entry.place) === place;
    });
  }

  /**
   * 明细筛选：分类 × 记账人 × 心情 × 天气 × 地点同时生效（AND 关系，判断顺序不影响结果）。
   * 每个筛选值为空字符串时表示不限制。
   * @param {Array} entries
   * @param {{category?: string, bookkeeper?: string, mood?: string, weather?: string,
   *          place?: string}} [filters]
   *        分类为名称；记账人为名称或 BOOKKEEPER_FILTER_UNASSIGNED；
   *        心情为内部值或 MOOD_FILTER_UNRECORDED；
   *        天气为内部值或 WEATHER_FILTER_UNRECORDED；
   *        地点为手填文本或 PLACE_FILTER_UNRECORDED。
   * @returns {Array}
   */
  function filterEntries(entries, filters) {
    var list = Array.isArray(entries) ? entries : [];
    var opts = isPlainObject(filters) ? filters : {};
    var category = typeof opts.category === 'string' ? categoryKey(opts.category) : '';
    var bookkeeper = typeof opts.bookkeeper === 'string' ? opts.bookkeeper : '';
    var bookkeeperKeyValue = bookkeeperKey(bookkeeper);
    var mood = typeof opts.mood === 'string' ? opts.mood : '';
    var moodValue = normalizeMood(mood);
    var wantUnrecordedMood = mood === MOOD_FILTER_UNRECORDED;
    var weather = typeof opts.weather === 'string' ? opts.weather : '';
    var weatherValue = normalizeWeather(weather);
    var wantUnrecordedWeather = weather === WEATHER_FILTER_UNRECORDED;
    var place = typeof opts.place === 'string' ? opts.place : '';
    var placeValue = normalizePlace(place);
    var wantUnrecordedPlace = place === PLACE_FILTER_UNRECORDED;

    return list.filter(function (entry) {
      if (!entry) {
        return false;
      }
      if (category !== '' && categoryKey(entry.category) !== category) {
        return false;
      }
      if (bookkeeper !== '') {
        if (bookkeeper === BOOKKEEPER_FILTER_UNASSIGNED) {
          if (bookkeeperKey(entry.bookkeeper) !== '') {
            return false;
          }
        } else if (bookkeeperKeyValue !== '' && bookkeeperKey(entry.bookkeeper) !== bookkeeperKeyValue) {
          return false;
        }
      }
      if (mood !== '') {
        var entryMood = normalizeMood(entry.mood);
        if (wantUnrecordedMood) {
          if (entryMood !== '') {
            return false;
          }
        } else if (moodValue === '' || entryMood !== moodValue) {
          return false;
        }
      }
      if (weather !== '') {
        var entryWeather = normalizeWeather(entry.weather);
        if (wantUnrecordedWeather) {
          if (entryWeather !== '') {
            return false;
          }
        } else if (weatherValue === '' || entryWeather !== weatherValue) {
          return false;
        }
      }
      if (place !== '') {
        var entryPlace = normalizePlace(entry.place);
        if (wantUnrecordedPlace) {
          if (entryPlace !== '') {
            return false;
          }
        } else if (placeValue === '' || entryPlace !== placeValue) {
          return false;
        }
      }
      return true;
    });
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

  // 积分：一份 append-only 事件日志，余额和已解锁皮肤都从日志推导，不另存。
  // 事件 id 由日期或皮肤名决定，所以重复点击、刷新、多标签页都不会重复记账。
  var POINTS_STORAGE_KEY = 'orcabot.ledger.points.v1';
  var POINTS_STORAGE_VERSION = 1;
  var CHECKIN_POINTS = 10;

  function checkinEventId(date) {
    return 'checkin:' + date;
  }

  function unlockEventId(skin) {
    return 'unlock:' + skin;
  }

  /**
   * 清洗单条积分事件；形状不对的一律返回 null 丢弃。
   * spend 的金额必须正好等于皮肤价格的相反数，防止日志里出现凭空折扣。
   */
  function sanitizePointsEvent(raw) {
    if (!isPlainObject(raw)) {
      return null;
    }
    var id = typeof raw.id === 'string' ? raw.id : '';
    if (id === '') {
      return null;
    }
    var at = typeof raw.at === 'string' ? raw.at : '';
    if (raw.type === 'checkin') {
      if (!Number.isInteger(raw.amount) || raw.amount <= 0) {
        return null;
      }
      return { id: id, type: 'checkin', amount: raw.amount, at: at };
    }
    if (raw.type === 'spend') {
      var skin = normalizeSkin(raw.skin);
      if (skin === '') {
        return null;
      }
      var price = skinInfo(skin).price;
      if (price <= 0 || raw.amount !== -price) {
        return null;
      }
      return { id: id, type: 'spend', skin: skin, amount: -price, at: at };
    }
    if (raw.type === 'task') {
      var task = taskInfo(raw.task);
      if (!task || raw.amount !== task.reward) {
        return null;
      }
      return { id: id, type: 'task', task: task.id, amount: task.reward, at: at };
    }
    if (raw.type === 'plant') {
      var seed = seedInfo(raw.seed);
      if (
        !seed ||
        !Number.isInteger(raw.plot) ||
        raw.plot < 0 ||
        raw.plot >= PLOT_COUNT ||
        raw.amount !== -seed.price
      ) {
        return null;
      }
      return { id: id, type: 'plant', seed: seed.id, plot: raw.plot, amount: -seed.price, at: at };
    }
    if (raw.type === 'harvest') {
      var grown = seedInfo(raw.seed);
      if (
        !grown ||
        !Number.isInteger(raw.plot) ||
        raw.plot < 0 ||
        raw.plot >= PLOT_COUNT ||
        raw.amount !== grown.reward
      ) {
        return null;
      }
      return { id: id, type: 'harvest', seed: grown.id, plot: raw.plot, amount: grown.reward, at: at };
    }
    if (raw.type === 'dungeon') {
      var segment = dungeonSegment(raw.segment);
      if (!segment || raw.amount !== segment.points || raw.coins !== segment.coins) {
        return null;
      }
      return {
        id: id,
        type: 'dungeon',
        segment: segment.id,
        amount: segment.points,
        coins: segment.coins,
        at: at
      };
    }
    return null;
  }

  function sanitizePoints(raw) {
    if (
      !isPlainObject(raw) ||
      raw.version !== POINTS_STORAGE_VERSION ||
      !Array.isArray(raw.events)
    ) {
      return { events: [], issue: 'invalid' };
    }
    var events = [];
    var seen = Object.create(null);
    for (var i = 0; i < raw.events.length; i++) {
      var event = sanitizePointsEvent(raw.events[i]);
      if (!event || seen[event.id]) {
        continue;
      }
      seen[event.id] = true;
      events.push(event);
    }
    return { events: events, issue: null };
  }

  function loadPoints(storage) {
    if (!storage || typeof storage.getItem !== 'function') {
      return { events: [], issue: 'unavailable' };
    }
    var text;
    try {
      text = storage.getItem(POINTS_STORAGE_KEY);
    } catch (error) {
      return { events: [], issue: 'unavailable' };
    }
    if (text === null || text === undefined || text === '') {
      return { events: [], issue: null };
    }
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return { events: [], issue: 'corrupt' };
    }
    return sanitizePoints(parsed);
  }

  function savePoints(storage, events) {
    if (!storage || typeof storage.setItem !== 'function') {
      return false;
    }
    var clean = sanitizePoints({ version: POINTS_STORAGE_VERSION, events: events });
    try {
      storage.setItem(
        POINTS_STORAGE_KEY,
        JSON.stringify({ version: POINTS_STORAGE_VERSION, events: clean.events })
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  function pointsBalance(events) {
    var total = 0;
    if (!Array.isArray(events)) {
      return 0;
    }
    for (var i = 0; i < events.length; i++) {
      var event = events[i];
      if (event && Number.isInteger(event.amount)) {
        total += event.amount;
      }
    }
    return total;
  }

  // 墨夜是默认皮肤，永远拥有；其余皮肤拥有即日志里有它的 spend 事件。
  function ownedSkins(events) {
    var owned = Object.create(null);
    owned[DEFAULT_SKIN] = true;
    if (Array.isArray(events)) {
      for (var i = 0; i < events.length; i++) {
        var event = events[i];
        if (event && event.type === 'spend') {
          var skin = normalizeSkin(event.skin);
          if (skin !== '') {
            owned[skin] = true;
          }
        }
      }
    }
    return SKIN_VALUES.filter(function (value) {
      return owned[value] === true;
    });
  }

  function isCheckedIn(events, today) {
    if (!isValidDateString(today) || !Array.isArray(events)) {
      return false;
    }
    var id = checkinEventId(today);
    for (var i = 0; i < events.length; i++) {
      var event = events[i];
      if (event && event.type === 'checkin' && event.id === id) {
        return true;
      }
    }
    return false;
  }

  /**
   * 连续签到天数：从今天（今天没签就从昨天）往回数，断一天就停。
   * 只用本地日期运算，避免时区把“今天”算错。
   */
  function checkInStreak(events, today) {
    if (!isValidDateString(today)) {
      return 0;
    }
    var days = Object.create(null);
    if (Array.isArray(events)) {
      for (var i = 0; i < events.length; i++) {
        var event = events[i];
        if (!event || event.type !== 'checkin') {
          continue;
        }
        var date =
          typeof event.id === 'string' && event.id.indexOf('checkin:') === 0
            ? event.id.slice('checkin:'.length)
            : '';
        if (isValidDateString(date)) {
          days[date] = true;
        }
      }
    }
    var parts = today.split('-');
    var cursor = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (days[today] !== true) {
      cursor.setDate(cursor.getDate() - 1);
    }
    var streak = 0;
    while (days[todayString(cursor)] === true) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  /**
   * 签到：同一日期只记一次。
   * @returns {{status: 'ok'|'done'|'invalid', events: Array, event?: Object}}
   */
  function checkIn(events, today, at) {
    var list = Array.isArray(events) ? events : [];
    if (!isValidDateString(today)) {
      return { status: 'invalid', events: list };
    }
    if (isCheckedIn(list, today)) {
      return { status: 'done', events: list };
    }
    var event = {
      id: checkinEventId(today),
      type: 'checkin',
      amount: CHECKIN_POINTS,
      at: typeof at === 'string' ? at : ''
    };
    return { status: 'ok', events: list.concat([event]), event: event };
  }

  /**
   * 兑换皮肤：足额才记账，同一皮肤只记一次。
   * @returns {{status: 'ok'|'owned'|'insufficient'|'invalid', events: Array, event?: Object}}
   */
  function redeemSkin(events, skin, at) {
    var list = Array.isArray(events) ? events : [];
    var value = normalizeSkin(skin);
    if (value === '') {
      return { status: 'invalid', events: list };
    }
    if (ownedSkins(list).indexOf(value) >= 0) {
      return { status: 'owned', events: list };
    }
    var price = skinInfo(value).price;
    if (pointsBalance(list) < price) {
      return { status: 'insufficient', events: list };
    }
    var event = {
      id: unlockEventId(value),
      type: 'spend',
      skin: value,
      amount: -price,
      at: typeof at === 'string' ? at : ''
    };
    return { status: 'ok', events: list.concat([event]), event: event };
  }

  var PLOT_COUNT = 6;

  var SEEDS = Object.freeze([
    Object.freeze({ id: 'grass', price: 20, growMs: 60 * 1000, reward: 15 }),
    Object.freeze({ id: 'wildflower', price: 40, growMs: 5 * 60 * 1000, reward: 30 }),
    Object.freeze({ id: 'sunflower', price: 80, growMs: 10 * 60 * 1000, reward: 60 }),
    Object.freeze({ id: 'tree', price: 150, growMs: 20 * 60 * 1000, reward: 110 }),
    Object.freeze({ id: 'cactus', price: 240, growMs: 35 * 60 * 1000, reward: 180 }),
    Object.freeze({ id: 'clover', price: 400, growMs: 60 * 60 * 1000, reward: 320 })
  ]);
  var SEED_VALUES = Object.freeze(
    SEEDS.map(function (seed) {
      return seed.id;
    })
  );

  function seedInfo(id) {
    if (typeof id !== 'string' || id === '') {
      return null;
    }
    for (var i = 0; i < SEEDS.length; i++) {
      if (SEEDS[i].id === id) {
        return SEEDS[i];
      }
    }
    return null;
  }

  function toMillis(now) {
    if (now instanceof Date) {
      return isNaN(now.getTime()) ? null : now.getTime();
    }
    if (typeof now === 'string' || typeof now === 'number') {
      var parsed = new Date(now).getTime();
      return isNaN(parsed) ? null : parsed;
    }
    return null;
  }

  function gardenPlants(events) {
    var plots = [];
    for (var p = 0; p < PLOT_COUNT; p++) {
      plots.push(null);
    }
    var list = Array.isArray(events) ? events : [];
    for (var i = 0; i < list.length; i++) {
      var event = list[i];
      if (!event) {
        continue;
      }
      var seed = seedInfo(event.seed);
      if (!seed || !Number.isInteger(event.plot) || event.plot < 0 || event.plot >= PLOT_COUNT) {
        continue;
      }
      if (event.type === 'plant') {
        plots[event.plot] = {
          id: event.id,
          seed: event.seed,
          plot: event.plot,
          plantedAt: event.at
        };
      } else if (event.type === 'harvest' && plots[event.plot]) {
        if (plots[event.plot].seed === event.seed) {
          plots[event.plot] = null;
        }
      }
    }
    return plots;
  }

  function gardenState(events, now) {
    var planted = gardenPlants(events);
    var nowMs = toMillis(now);
    var plots = [];
    for (var p = 0; p < PLOT_COUNT; p++) {
      var plant = planted[p];
      if (!plant) {
        plots.push({ index: p, plant: null });
        continue;
      }
      var seed = seedInfo(plant.seed);
      var plantedMs = toMillis(plant.plantedAt);
      var elapsed = plantedMs === null || nowMs === null ? 0 : nowMs - plantedMs;
      var mature = nowMs !== null && plantedMs !== null && elapsed >= seed.growMs;
      var remaining = Math.max(0, seed.growMs - elapsed);
      plots.push({
        index: p,
        plant: {
          id: plant.id,
          seed: plant.seed,
          plot: p,
          plantedAt: plant.plantedAt,
          mature: mature,
          remainingMs: mature ? 0 : remaining,
          progress: mature ? 1 : Math.min(1, Math.max(0, elapsed / seed.growMs))
        }
      });
    }
    return { plots: plots };
  }

  function plantSeed(events, seedId, plot, now) {
    var list = Array.isArray(events) ? events : [];
    var seed = seedInfo(seedId);
    var nowMs = toMillis(now);
    if (!seed || !Number.isInteger(plot) || plot < 0 || plot >= PLOT_COUNT || nowMs === null) {
      return { status: 'invalid', events: list };
    }
    if (gardenPlants(list)[plot]) {
      return { status: 'occupied', events: list };
    }
    if (pointsBalance(list) < seed.price) {
      return { status: 'insufficient', events: list };
    }
    var count = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].type === 'plant') {
        count += 1;
      }
    }
    var event = {
      id: 'plant:' + (count + 1),
      type: 'plant',
      seed: seed.id,
      plot: plot,
      amount: -seed.price,
      at: new Date(nowMs).toISOString()
    };
    return { status: 'ok', events: list.concat([event]), event: event };
  }

  function harvestSeed(events, plot, now) {
    var list = Array.isArray(events) ? events : [];
    var nowMs = toMillis(now);
    if (!Number.isInteger(plot) || plot < 0 || plot >= PLOT_COUNT || nowMs === null) {
      return { status: 'invalid', events: list };
    }
    var plant = gardenPlants(list)[plot];
    if (!plant) {
      return { status: 'empty', events: list };
    }
    var seed = seedInfo(plant.seed);
    var plantedMs = toMillis(plant.plantedAt);
    if (plantedMs === null || nowMs - plantedMs < seed.growMs) {
      return { status: 'growing', events: list };
    }
    var count = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].type === 'harvest') {
        count += 1;
      }
    }
    var event = {
      id: 'harvest:' + (count + 1),
      type: 'harvest',
      seed: seed.id,
      plot: plot,
      amount: seed.reward,
      at: new Date(nowMs).toISOString()
    };
    return { status: 'ok', events: list.concat([event]), event: event };
  }

  // 副本轮盘：6 个等概率扇区，顺序即从顶部顺时针。每个扇区只掉一种货币，
  // 另一种恒为 0；事件里 amount / coins 都写整数，清洗时按注册表精确核对。
  var DUNGEON_WHEEL = Object.freeze([
    Object.freeze({ id: 'points-5', points: 5, coins: 0 }),
    Object.freeze({ id: 'coins-1', points: 0, coins: 1 }),
    Object.freeze({ id: 'points-10', points: 10, coins: 0 }),
    Object.freeze({ id: 'coins-2', points: 0, coins: 2 }),
    Object.freeze({ id: 'points-20', points: 20, coins: 0 }),
    Object.freeze({ id: 'coins-5', points: 0, coins: 5 })
  ]);

  function dungeonSegment(id) {
    if (typeof id !== 'string' || id === '') {
      return null;
    }
    for (var i = 0; i < DUNGEON_WHEEL.length; i++) {
      if (DUNGEON_WHEEL[i].id === id) {
        return DUNGEON_WHEEL[i];
      }
    }
    return null;
  }

  function dungeonEventId(date) {
    return 'dungeon:' + date;
  }

  function dungeonEventFor(events, today) {
    if (!isValidDateString(today) || !Array.isArray(events)) {
      return null;
    }
    var id = dungeonEventId(today);
    for (var i = 0; i < events.length; i++) {
      var event = events[i];
      if (event && event.type === 'dungeon' && event.id === id) {
        return event;
      }
    }
    return null;
  }

  /**
   * 摇副本轮盘：同一本地日期只记一次，事件 id 固定为 dungeon:<日期>。
   * random 可注入用于测试；非函数回退 Math.random，非有限返回值按 0 处理，任何取值都不抛错。
   * @param {Array} events
   * @param {string} today YYYY-MM-DD（本地日期）
   * @param {string} [at]
   * @param {Function} [random]
   * @returns {{status: 'ok'|'done'|'invalid', events: Array, event?: Object}}
   */
  function spinDungeonWheel(events, today, at, random) {
    var list = Array.isArray(events) ? events : [];
    if (!isValidDateString(today)) {
      return { status: 'invalid', events: list };
    }
    if (dungeonEventFor(list, today)) {
      return { status: 'done', events: list };
    }
    var draw = typeof random === 'function' ? random : Math.random;
    var value;
    try {
      value = draw();
    } catch (error) {
      value = 0;
    }
    var roll = Number.isFinite(value) ? value : 0;
    var index = Math.floor(roll * DUNGEON_WHEEL.length);
    if (index < 0) {
      index = 0;
    } else if (index >= DUNGEON_WHEEL.length) {
      index = DUNGEON_WHEEL.length - 1;
    }
    var segment = DUNGEON_WHEEL[index];
    var event = {
      id: dungeonEventId(today),
      type: 'dungeon',
      segment: segment.id,
      amount: segment.points,
      coins: segment.coins,
      at: typeof at === 'string' ? at : ''
    };
    return { status: 'ok', events: list.concat([event]), event: event };
  }

  function coinBalance(events) {
    var total = 0;
    if (!Array.isArray(events)) {
      return 0;
    }
    for (var i = 0; i < events.length; i++) {
      var event = events[i];
      if (event && event.type === 'dungeon' && Number.isInteger(event.coins)) {
        total += event.coins;
      }
    }
    return total;
  }

  var TASKS = Object.freeze([
    Object.freeze({ id: 'entry-10', metric: 'entries', target: 10, reward: 10 }),
    Object.freeze({ id: 'entry-50', metric: 'entries', target: 50, reward: 30 }),
    Object.freeze({ id: 'entry-100', metric: 'entries', target: 100, reward: 60 }),
    Object.freeze({ id: 'mood-10', metric: 'mood', target: 10, reward: 15 }),
    Object.freeze({ id: 'weather-10', metric: 'weather', target: 10, reward: 15 }),
    Object.freeze({ id: 'place-10', metric: 'place', target: 10, reward: 15 }),
    Object.freeze({ id: 'checkin-7', metric: 'checkin-streak', target: 7, reward: 30 }),
    Object.freeze({ id: 'category-all', metric: 'categories', target: 0, reward: 20 }),
    Object.freeze({ id: 'bookkeeper-2', metric: 'bookkeepers', target: 2, reward: 10 }),
    Object.freeze({ id: 'weekend', metric: 'weekend', target: 2, reward: 10 }),
    Object.freeze({ id: 'note-10', metric: 'note', target: 10, reward: 15 }),
    Object.freeze({ id: 'big-100', metric: 'big-entry', target: 1, reward: 10 }),
    Object.freeze({ id: 'day-3', metric: 'same-day', target: 3, reward: 10 }),
    Object.freeze({ id: 'month-30', metric: 'same-month', target: 30, reward: 30 }),
    Object.freeze({ id: 'days-30', metric: 'distinct-days', target: 30, reward: 30 }),
    Object.freeze({ id: 'mood-all', metric: 'mood-kinds', target: 4, reward: 20 }),
    Object.freeze({ id: 'weather-all', metric: 'weather-kinds', target: 5, reward: 20 }),
    Object.freeze({ id: 'category-20', metric: 'top-category', target: 20, reward: 20 }),
    Object.freeze({ id: 'checkin-30', metric: 'checkin-days', target: 30, reward: 30 }),
    Object.freeze({ id: 'shop-1', metric: 'owned-skins', target: 1, reward: 15 }),
    Object.freeze({ id: 'checkin-100', metric: 'checkin-days', target: 100, reward: 60 }),
    Object.freeze({ id: 'place-kinds-10', metric: 'place-kinds', target: 10, reward: 25 }),
    Object.freeze({ id: 'streak-14', metric: 'checkin-streak', target: 14, reward: 60 }),
    Object.freeze({ id: 'weekday-all', metric: 'weekdays', target: 5, reward: 20 }),
    Object.freeze({ id: 'year-100', metric: 'same-year', target: 100, reward: 60 }),
    Object.freeze({ id: 'streak-entries-7', metric: 'entry-streak', target: 7, reward: 30 }),
    Object.freeze({ id: 'bookkeeper-3', metric: 'bookkeepers', target: 3, reward: 20 }),
    Object.freeze({ id: 'day-5', metric: 'same-day', target: 5, reward: 20 }),
    Object.freeze({ id: 'checkin-3', metric: 'checkin-streak', target: 3, reward: 10 }),
    Object.freeze({ id: 'checkin-21', metric: 'checkin-streak', target: 21, reward: 80 }),
    Object.freeze({ id: 'checkin-50', metric: 'checkin-days', target: 50, reward: 40 }),
    Object.freeze({ id: 'checkin-month-20', metric: 'checkin-month', target: 20, reward: 30 }),
    Object.freeze({ id: 'checkin-weekend', metric: 'checkin-weekend', target: 2, reward: 15 })
  ]);
  var TASK_VALUES = Object.freeze(
    TASKS.map(function (task) {
      return task.id;
    })
  );

  function taskInfo(id) {
    if (typeof id !== 'string' || id === '') {
      return null;
    }
    for (var i = 0; i < TASKS.length; i++) {
      if (TASKS[i].id === id) {
        return TASKS[i];
      }
    }
    return null;
  }

  function taskEventId(taskId) {
    return 'task:' + taskId;
  }

  function dayNumber(date) {
    var parts = date.split('-');
    return Math.floor(
      Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) / 86400000
    );
  }

  function checkInDays(events) {
    var days = Object.create(null);
    if (Array.isArray(events)) {
      for (var i = 0; i < events.length; i++) {
        var event = events[i];
        if (!event || event.type !== 'checkin') {
          continue;
        }
        var date =
          typeof event.id === 'string' && event.id.indexOf('checkin:') === 0
            ? event.id.slice('checkin:'.length)
            : '';
        if (isValidDateString(date)) {
          days[date] = true;
        }
      }
    }
    return Object.keys(days).sort();
  }

  /**
   * 最长连续签到天数：只看事件 id 里带合法日期的 checkin 事件，与“今天”无关。
   */
  function longestCheckInStreak(events) {
    return longestConsecutiveDays(checkInDays(events));
  }

  function longestConsecutiveDays(dates) {
    var best = 0;
    var run = 0;
    var previous = null;
    for (var j = 0; j < dates.length; j++) {
      var current = dayNumber(dates[j]);
      run = previous !== null && current === previous + 1 ? run + 1 : 1;
      if (run > best) {
        best = run;
      }
      previous = current;
    }
    return best;
  }

  function entryDays(entries) {
    var days = Object.create(null);
    for (var i = 0; i < entries.length; i++) {
      var record = entries[i];
      if (!record || !isValidDateString(record.date)) {
        continue;
      }
      days[record.date] = true;
    }
    return Object.keys(days).sort();
  }

  function measureTask(task, entries, categories, events) {
    var i;
    if (task.metric === 'categories') {
      var used = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (entry && typeof entry.category === 'string' && entry.category !== '') {
          used[categoryKey(entry.category)] = true;
        }
      }
      var covered = 0;
      for (i = 0; i < categories.length; i++) {
        if (used[categoryKey(categories[i])] === true) {
          covered += 1;
        }
      }
      return { current: covered, target: categories.length };
    }
    if (task.metric === 'bookkeepers') {
      var names = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var name = bookkeeperKey(entries[i] && entries[i].bookkeeper);
        if (name !== '') {
          names[name] = true;
        }
      }
      return { current: Object.keys(names).length, target: task.target };
    }
    if (task.metric === 'weekend') {
      var saturday = false;
      var sunday = false;
      for (i = 0; i < entries.length; i++) {
        var record = entries[i];
        if (!record || !isValidDateString(record.date)) {
          continue;
        }
        var parts = record.date.split('-');
        var weekDay = new Date(
          Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
        ).getUTCDay();
        if (weekDay === 6) {
          saturday = true;
        } else if (weekDay === 0) {
          sunday = true;
        }
      }
      return { current: (saturday ? 1 : 0) + (sunday ? 1 : 0), target: 2 };
    }
    if (task.metric === 'note') {
      var notes = 0;
      for (i = 0; i < entries.length; i++) {
        var noted = entries[i];
        if (noted && typeof noted.note === 'string' && noted.note.trim() !== '') {
          notes += 1;
        }
      }
      return { current: notes, target: task.target };
    }
    if (task.metric === 'big-entry') {
      for (i = 0; i < entries.length; i++) {
        var big = entries[i];
        if (big && Number.isInteger(big.amount) && big.amount >= 10000) {
          return { current: 1, target: 1 };
        }
      }
      return { current: 0, target: 1 };
    }
    if (
      task.metric === 'same-day' ||
      task.metric === 'same-month' ||
      task.metric === 'distinct-days'
    ) {
      var dateCounts = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var dated = entries[i];
        if (!dated || !isValidDateString(dated.date)) {
          continue;
        }
        if (task.metric === 'same-day') {
          dateCounts[dated.date] = (dateCounts[dated.date] || 0) + 1;
        } else if (task.metric === 'same-month') {
          var month = dated.date.slice(0, 7);
          dateCounts[month] = (dateCounts[month] || 0) + 1;
        } else {
          dateCounts[dated.date] = 1;
        }
      }
      var keys = Object.keys(dateCounts);
      var most = 0;
      if (task.metric === 'distinct-days') {
        most = keys.length;
      } else {
        for (i = 0; i < keys.length; i++) {
          if (dateCounts[keys[i]] > most) {
            most = dateCounts[keys[i]];
          }
        }
      }
      return { current: most, target: task.target };
    }
    if (task.metric === 'mood-kinds' || task.metric === 'weather-kinds') {
      var kinds = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var item = entries[i];
        if (!item) {
          continue;
        }
        var kind =
          task.metric === 'mood-kinds'
            ? normalizeMood(item.mood)
            : normalizeWeather(item.weather);
        if (kind !== '') {
          kinds[kind] = true;
        }
      }
      return { current: Object.keys(kinds).length, target: task.target };
    }
    if (task.metric === 'top-category') {
      var mostInCategory = 0;
      for (i = 0; i < categories.length; i++) {
        var category = categoryKey(categories[i]);
        var categoryCount = 0;
        for (var j = 0; j < entries.length; j++) {
          var entry = entries[j];
          if (entry && categoryKey(entry.category) === category) {
            categoryCount += 1;
          }
        }
        if (categoryCount > mostInCategory) {
          mostInCategory = categoryCount;
        }
      }
      return { current: mostInCategory, target: task.target };
    }
    if (task.metric === 'checkin-days') {
      return { current: checkInDays(events).length, target: task.target };
    }
    if (task.metric === 'checkin-month') {
      var checkinDates = checkInDays(events);
      var months = Object.create(null);
      for (i = 0; i < checkinDates.length; i++) {
        var monthKey = checkinDates[i].slice(0, 7);
        months[monthKey] = (months[monthKey] || 0) + 1;
      }
      var mostInMonth = 0;
      var monthKeys = Object.keys(months);
      for (i = 0; i < monthKeys.length; i++) {
        if (months[monthKeys[i]] > mostInMonth) {
          mostInMonth = months[monthKeys[i]];
        }
      }
      return { current: mostInMonth, target: task.target };
    }
    if (task.metric === 'checkin-weekend') {
      var weekendDays = checkInDays(events);
      var checkedSaturday = false;
      var checkedSunday = false;
      for (i = 0; i < weekendDays.length; i++) {
        var weekday = (dayNumber(weekendDays[i]) + 4) % 7;
        if (weekday === 6) {
          checkedSaturday = true;
        } else if (weekday === 0) {
          checkedSunday = true;
        }
      }
      return {
        current: (checkedSaturday ? 1 : 0) + (checkedSunday ? 1 : 0),
        target: 2
      };
    }
    if (task.metric === 'owned-skins') {
      return { current: ownedSkins(events).length - 1, target: task.target };
    }
    if (task.metric === 'place-kinds') {
      var places = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var placed = entries[i];
        if (!placed) {
          continue;
        }
        var place = normalizePlace(placed.place);
        if (place === '' || RESERVED_PLACE_KEYS.indexOf(placeKey(place)) >= 0) {
          continue;
        }
        places[place] = true;
      }
      return { current: Object.keys(places).length, target: task.target };
    }
    if (task.metric === 'weekdays') {
      var weekdays = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var workday = entries[i];
        if (!workday || !isValidDateString(workday.date)) {
          continue;
        }
        var workParts = workday.date.split('-');
        var weekday = new Date(
          Date.UTC(Number(workParts[0]), Number(workParts[1]) - 1, Number(workParts[2]))
        ).getUTCDay();
        if (weekday >= 1 && weekday <= 5) {
          weekdays[weekday] = true;
        }
      }
      return { current: Object.keys(weekdays).length, target: task.target };
    }
    if (task.metric === 'same-year') {
      var years = Object.create(null);
      for (i = 0; i < entries.length; i++) {
        var yearly = entries[i];
        if (!yearly || !isValidDateString(yearly.date)) {
          continue;
        }
        var year = yearly.date.slice(0, 4);
        years[year] = (years[year] || 0) + 1;
      }
      var mostInYear = 0;
      var yearKeys = Object.keys(years);
      for (i = 0; i < yearKeys.length; i++) {
        if (years[yearKeys[i]] > mostInYear) {
          mostInYear = years[yearKeys[i]];
        }
      }
      return { current: mostInYear, target: task.target };
    }
    if (task.metric === 'entry-streak') {
      return { current: longestConsecutiveDays(entryDays(entries)), target: task.target };
    }
    if (task.metric === 'checkin-streak') {
      return { current: longestCheckInStreak(events), target: task.target };
    }
    var count = 0;
    for (i = 0; i < entries.length; i++) {
      var item = entries[i];
      if (!item) {
        continue;
      }
      if (task.metric === 'entries') {
        count += 1;
      } else if (task.metric === 'mood' && normalizeMood(item.mood) !== '') {
        count += 1;
      } else if (task.metric === 'weather' && normalizeWeather(item.weather) !== '') {
        count += 1;
      } else if (task.metric === 'place' && normalizePlace(item.place) !== '') {
        count += 1;
      }
    }
    return { current: count, target: task.target };
  }

  /**
   * 28 个任务的当前状态：进度、是否完成、是否已领取。
   * @param {Array} entries
   * @param {Array} categories 当前分类配置
   * @param {Array} events 积分事件日志
   * @returns {Array<{id: string, reward: number, current: number, target: number,
   *                  complete: boolean, claimed: boolean}>}
   */
  function taskStatus(entries, categories, events) {
    var entryList = Array.isArray(entries) ? entries : [];
    var categoryList = Array.isArray(categories) ? categories : [];
    var eventList = Array.isArray(events) ? events : [];
    var claimed = Object.create(null);
    for (var i = 0; i < eventList.length; i++) {
      var event = eventList[i];
      if (event && event.type === 'task' && taskInfo(event.task)) {
        claimed[event.task] = true;
      }
    }
    return TASKS.map(function (task) {
      var measure = measureTask(task, entryList, categoryList, eventList);
      return {
        id: task.id,
        reward: task.reward,
        current: measure.current,
        target: measure.target,
        complete: measure.target > 0 && measure.current >= measure.target,
        claimed: claimed[task.id] === true
      };
    });
  }

  /**
   * 领取任务奖励：只有已完成且未领取的任务才追加 task 事件。
   * @returns {{status: 'ok'|'locked'|'claimed'|'invalid', events: Array, event?: Object}}
   */
  function claimTask(entries, categories, events, taskId, at) {
    var list = Array.isArray(events) ? events : [];
    var task = taskInfo(taskId);
    if (!task) {
      return { status: 'invalid', events: list };
    }
    var status = null;
    var all = taskStatus(entries, categories, list);
    for (var i = 0; i < all.length; i++) {
      if (all[i].id === task.id) {
        status = all[i];
        break;
      }
    }
    if (!status || !status.complete) {
      return { status: 'locked', events: list };
    }
    if (status.claimed) {
      return { status: 'claimed', events: list };
    }
    var event = {
      id: taskEventId(task.id),
      type: 'task',
      task: task.id,
      amount: task.reward,
      at: typeof at === 'string' ? at : ''
    };
    return { status: 'ok', events: list.concat([event]), event: event };
  }

  /**
   * 清洗任意来源的本地数据：缺字段补默认值，坏记录丢弃，绝不抛错。
   * @param {*} raw 数组，或 {version, entries:[...]} 对象
   * @param {{today?: string, makeId?: function, categories?: Array,
   *          defaultCategory?: string, bookkeepers?: Array,
   *          defaultBookkeeper?: string}} [options]
   * @returns {{entries: Array, dropped: number, repaired: number, recognized: boolean}}
   */
  function sanitizeEntries(raw, options) {
    var opts = options || {};
    var today = isValidDateString(opts.today) ? opts.today : todayString();
    var makeId = typeof opts.makeId === 'function' ? opts.makeId : createId;
    var categoryOptions = resolveCategoryOptions(opts);
    var categories = categoryOptions.categories;
    var defaultCategory = categoryOptions.defaultCategory;
    var bookkeeperOptions = resolveBookkeeperOptions(opts);
    var bookkeepers = bookkeeperOptions.bookkeepers;
    var defaultBookkeeper = bookkeeperOptions.defaultBookkeeper;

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
      var categoryIndex = findCategory(categories, category);
      if (categoryIndex < 0) {
        category = defaultCategory;
        repaired = true;
      } else {
        category = categories[categoryIndex];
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

      // 旧记录没有记账人字段时保持「未指定」，不补默认值、也不标记为修复。
      var bookkeeper = '';
      var rawBookkeeper = item.bookkeeper;
      if (rawBookkeeper !== undefined && rawBookkeeper !== null) {
        if (typeof rawBookkeeper !== 'string') {
          repaired = true;
        } else if (bookkeeperKey(rawBookkeeper) !== '') {
          var bookkeeperIndex = findBookkeeper(bookkeepers, rawBookkeeper);
          if (bookkeeperIndex < 0) {
            bookkeeper = defaultBookkeeper;
            repaired = true;
          } else {
            bookkeeper = bookkeepers[bookkeeperIndex];
            if (rawBookkeeper !== bookkeeper) {
              repaired = true;
            }
          }
        } else if (rawBookkeeper !== '') {
          repaired = true;
        }
      }

      // 心情是可选字段：缺失、非法值都按「未记录」处理。
      // 旧记录没有心情是正常的，既不算「自动修复」也不改写，避免刷新时反复动数据。
      var mood = normalizeMood(item.mood);

      // 天气同理：缺失、非法值按「未记录」，不补字段、不计修复。
      var weather = normalizeWeather(item.weather);

      // 地点是可选自由文本：缺失、非法值（非字符串、超过 20 个码点）都按「未记录」处理，
      // 不补字段、不计修复，避免旧数据在每次刷新时被反复改写。
      var place = normalizePlace(item.place);

      // 币种是可选字段：缺失（旧记录）按 CNY 语义处理，不补字段、不计修复，
      // 避免旧数据在每次刷新时被反复改写；显式写过的非法/未知值降级为 CNY
      // 并落成字段，读取方拿到的永远是常量表里的 code。
      var hasCurrency = item.currency !== undefined && item.currency !== null;
      var currency = normalizeCurrency(item.currency);

      if (repaired) {
        result.repaired += 1;
      }
      var entry = {
        id: id,
        amount: amount,
        category: category,
        date: date,
        note: note
      };
      if (bookkeeper !== '') {
        entry.bookkeeper = bookkeeper;
      }
      if (mood !== '') {
        entry.mood = mood;
      }
      if (weather !== '') {
        entry.weather = weather;
      }
      if (place !== '') {
        entry.place = place;
      }
      if (hasCurrency) {
        entry.currency = currency;
      }
      result.entries.push(entry);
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
   * @param {{amount?: *, category?: string, date?: string, note?: string,
   *          bookkeeper?: string, mood?: string, weather?: string, place?: string,
   *          currency?: string}} draft
   * @param {Array|{categories?: Array, defaultCategory?: string,
   *          bookkeepers?: Array, defaultBookkeeper?: string}} [options]
   *        分类与记账人列表；缺省时使用默认值。
   * @returns {{ok: boolean, errors: Object, value: null|{amount:number,
   *            category:string, date:string, note:string, bookkeeper?:string,
   *            mood?:string, weather?:string, place?:string, currency?:string}}}
   */
  function validateDraft(draft, options) {
    var data = draft || {};
    var errors = {};
    var categoryOptions = resolveCategoryOptions(options);
    var categories = categoryOptions.categories;
    var bookkeeperOptions = resolveBookkeeperOptions(options);
    var bookkeepers = bookkeeperOptions.bookkeepers;

    var parsed = parseAmountToCents(data.amount);
    if (!parsed.ok) {
      errors.amount = parsed.code;
    }

    var category = data.category;
    if (category === undefined || category === null || category === '') {
      category = categoryOptions.defaultCategory;
    } else {
      var categoryIndex = findCategory(categories, category);
      if (categoryIndex < 0) {
        errors.category = 'invalid';
      } else {
        category = categories[categoryIndex];
      }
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

    var bookkeeper = data.bookkeeper;
    if (bookkeeper === undefined || bookkeeper === null || bookkeeper === '') {
      bookkeeper = bookkeeperOptions.defaultBookkeeper;
    } else {
      var bookkeeperIndex = findBookkeeper(bookkeepers, bookkeeper);
      if (bookkeeperIndex < 0) {
        errors.bookkeeper = 'invalid';
      } else {
        bookkeeper = bookkeepers[bookkeeperIndex];
      }
    }

    // 心情完全可选：缺失或非法值都按「未记录」处理，不阻断提交。
    var mood = normalizeMood(data.mood);

    // 天气同样可选，缺失或非法值按「未记录」处理，不阻断提交。
    var weather = normalizeWeather(data.weather);

    // 地点可选：不填（空字符串）表示未记录，不阻断提交；
    // 只有空白，或去空白后超过 20 个码点时给出错误码，由界面提示且不写入。
    var place = '';
    if (data.place !== undefined && data.place !== null && data.place !== '') {
      if (typeof data.place !== 'string') {
        errors.place = 'invalid';
      } else {
        place = data.place.trim();
        if (place === '') {
          errors.place = 'empty';
        } else if (RESERVED_PLACE_KEYS.indexOf(placeKey(place)) >= 0) {
          // 「未记录」与筛选内部值是保留名，带空白或全角空格的写法同样拒绝。
          errors.place = 'reserved';
        } else if (Array.from(place).length > MAX_PLACE_LENGTH) {
          errors.place = 'too-long';
        }
      }
    }

    // 币种可选：不传时保持「默认 CNY」语义且不写字段（兼容旧调用），
    // 传了非法/未知 code 也不阻断提交，降级为 CNY 后写入 value。
    var hasCurrency = data.currency !== undefined && data.currency !== null;
    var currency = normalizeCurrency(data.currency);

    var ok = Object.keys(errors).length === 0;
    var value = null;
    if (ok) {
      value = { amount: parsed.cents, category: category, date: date, note: note };
      // 保持旧调用的返回结构不变：只有调用方传入记账人时才带这个字段。
      if (data.bookkeeper !== undefined) {
        value.bookkeeper = bookkeeper;
      }
      if (mood !== '') {
        value.mood = mood;
      }
      if (weather !== '') {
        value.weather = weather;
      }
      if (place !== '') {
        value.place = place;
      }
      if (hasCurrency) {
        value.currency = currency;
      }
    }
    return {
      ok: ok,
      errors: errors,
      value: value
    };
  }

  /**
   * 整数分累加。忽略结构不合法的条目。
   * 注意：本函数不区分币种，只有账本里全是同一种币种时相加才有意义；
   * 混合币种请改用 sumByCurrency 分组汇总。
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
   * @param {Array|{categories?: Array, defaultCategory?: string}} [options]
   *        分类列表；缺省时使用默认分类。
   * @returns {{total: number, rows: Array<{category:string, amount:number,
   *            count:number, share:number}>}} rows 只含金额大于 0 的类别
   */
  function summarizeByCategory(entries, options) {
    var categories = resolveCategoryOptions(options).categories;
    var sums = Object.create(null);
    for (var i = 0; i < categories.length; i++) {
      sums[categories[i]] = { category: categories[i], amount: 0, count: 0 };
    }

    var total = 0;
    if (Array.isArray(entries)) {
      for (var j = 0; j < entries.length; j++) {
        var entry = entries[j];
        if (!entry || !Number.isSafeInteger(entry.amount) || entry.amount <= 0) {
          continue;
        }
        var categoryIndex = findCategory(categories, entry.category);
        if (categoryIndex < 0) {
          continue;
        }
        var row = sums[categories[categoryIndex]];
        row.amount += entry.amount;
        row.count += 1;
        total += entry.amount;
      }
    }

    var rows = [];
    for (var k = 0; k < categories.length; k++) {
      var current = sums[categories[k]];
      if (current.amount > 0) {
        current.share = total > 0 ? current.amount / total : 0;
        rows.push(current);
      }
    }
    rows.sort(function (a, b) {
      return b.amount - a.amount || categories.indexOf(a.category) - categories.indexOf(b.category);
    });

    return { total: total, rows: rows };
  }

  /**
   * 按币种分组汇总：每个币种一行，金额仍是整数“分”，不做汇率换算。
   * 行的顺序固定为 CURRENCIES 常量表顺序（CNY、USD、EUR、HKD、JPY、GBP），
   * 与记录输入顺序无关；没有记录的币种不出现。缺失或非法币种按 CNY 计入。
   * @param {Array} entries
   * @returns {{rows: Array<{currency:string, symbol:string, label:string,
   *            amount:number, count:number}>, mixed: boolean}}
   *          mixed 表示是否出现了两种及以上币种（混合时不能直接相加）。
   */
  function sumByCurrency(entries) {
    var sums = Object.create(null);
    var rows = [];

    if (Array.isArray(entries)) {
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (!entry || !Number.isSafeInteger(entry.amount) || entry.amount <= 0) {
          continue;
        }
        var currency = normalizeCurrency(entry.currency);
        if (!sums[currency]) {
          sums[currency] = { currency: currency, amount: 0, count: 0 };
        }
        sums[currency].amount += entry.amount;
        sums[currency].count += 1;
      }
    }

    for (var j = 0; j < CURRENCIES.length; j++) {
      var info = CURRENCIES[j];
      var sum = sums[info.code];
      if (!sum) {
        continue;
      }
      rows.push({
        currency: info.code,
        symbol: info.symbol,
        label: info.label,
        amount: sum.amount,
        count: sum.count
      });
    }

    return { rows: rows, mixed: rows.length > 1 };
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
    CATEGORY_STORAGE_KEY: CATEGORY_STORAGE_KEY,
    CATEGORY_STORAGE_VERSION: CATEGORY_STORAGE_VERSION,
    BOOKKEEPER_STORAGE_KEY: BOOKKEEPER_STORAGE_KEY,
    BOOKKEEPER_STORAGE_VERSION: BOOKKEEPER_STORAGE_VERSION,
    CATEGORIES: CATEGORIES,
    DEFAULT_CATEGORIES: DEFAULT_CATEGORIES,
    DEFAULT_CATEGORY: DEFAULT_CATEGORY,
    DEFAULT_BOOKKEEPERS: DEFAULT_BOOKKEEPERS,
    DEFAULT_BOOKKEEPER: DEFAULT_BOOKKEEPER,
    UNASSIGNED_BOOKKEEPER_LABEL: UNASSIGNED_BOOKKEEPER_LABEL,
    BOOKKEEPER_FILTER_UNASSIGNED: BOOKKEEPER_FILTER_UNASSIGNED,
    MAX_CATEGORY_NAME_LENGTH: MAX_CATEGORY_NAME_LENGTH,
    MAX_CATEGORY_COUNT: MAX_CATEGORY_COUNT,
    MAX_BOOKKEEPER_NAME_LENGTH: MAX_BOOKKEEPER_NAME_LENGTH,
    MAX_BOOKKEEPER_COUNT: MAX_BOOKKEEPER_COUNT,
    AVATARS: AVATARS,
    AVATAR_VALUES: AVATAR_VALUES,
    MOODS: MOODS,
    MOOD_VALUES: MOOD_VALUES,
    UNRECORDED_MOOD_LABEL: UNRECORDED_MOOD_LABEL,
    MOOD_FILTER_UNRECORDED: MOOD_FILTER_UNRECORDED,
    WEATHERS: WEATHERS,
    WEATHER_VALUES: WEATHER_VALUES,
    UNRECORDED_WEATHER_LABEL: UNRECORDED_WEATHER_LABEL,
    WEATHER_FILTER_UNRECORDED: WEATHER_FILTER_UNRECORDED,
    MAX_PLACE_LENGTH: MAX_PLACE_LENGTH,
    UNRECORDED_PLACE_LABEL: UNRECORDED_PLACE_LABEL,
    PLACE_FILTER_UNRECORDED: PLACE_FILTER_UNRECORDED,
    CURRENCIES: CURRENCIES,
    CURRENCY_CODES: CURRENCY_CODES,
    DEFAULT_CURRENCY: DEFAULT_CURRENCY,
    normalizeCurrency: normalizeCurrency,
    currencySymbol: currencySymbol,
    formatCurrency: formatCurrency,
    MAX_AMOUNT_CENTS: MAX_AMOUNT_CENTS,
    MAX_NOTE_LENGTH: MAX_NOTE_LENGTH,
    normalizeCategoryName: normalizeCategoryName,
    categoryKey: categoryKey,
    findCategory: findCategory,
    resolveDefaultCategory: resolveDefaultCategory,
    resolveCategoryOptions: resolveCategoryOptions,
    validateCategoryName: validateCategoryName,
    addCategory: addCategory,
    renameCategory: renameCategory,
    removeCategory: removeCategory,
    countEntriesUsingCategory: countEntriesUsingCategory,
    renameCategoryInEntries: renameCategoryInEntries,
    normalizeEntryCategory: normalizeEntryCategory,
    sanitizeCategories: sanitizeCategories,
    loadCategories: loadCategories,
    saveCategories: saveCategories,
    normalizeBookkeeperName: normalizeBookkeeperName,
    bookkeeperKey: bookkeeperKey,
    findBookkeeper: findBookkeeper,
    resolveDefaultBookkeeper: resolveDefaultBookkeeper,
    resolveBookkeeperOptions: resolveBookkeeperOptions,
    validateBookkeeperName: validateBookkeeperName,
    addBookkeeper: addBookkeeper,
    renameBookkeeper: renameBookkeeper,
    removeBookkeeper: removeBookkeeper,
    countEntriesUsingBookkeeper: countEntriesUsingBookkeeper,
    renameBookkeeperInEntries: renameBookkeeperInEntries,
    normalizeEntryBookkeeper: normalizeEntryBookkeeper,
    sanitizeBookkeepers: sanitizeBookkeepers,
    loadBookkeepers: loadBookkeepers,
    saveBookkeepers: saveBookkeepers,
    filterEntriesByBookkeeper: filterEntriesByBookkeeper,
    normalizeAvatar: normalizeAvatar,
    defaultAvatarFor: defaultAvatarFor,
    avatarFor: avatarFor,
    setBookkeeperAvatar: setBookkeeperAvatar,
    renameBookkeeperAvatar: renameBookkeeperAvatar,
    removeBookkeeperAvatar: removeBookkeeperAvatar,
    SKIN_STORAGE_KEY: SKIN_STORAGE_KEY,
    SKIN_STORAGE_VERSION: SKIN_STORAGE_VERSION,
    SKINS: SKINS,
    SKIN_VALUES: SKIN_VALUES,
    DEFAULT_SKIN: DEFAULT_SKIN,
    normalizeSkin: normalizeSkin,
    skinInfo: skinInfo,
    sanitizeSkin: sanitizeSkin,
    loadSkin: loadSkin,
    saveSkin: saveSkin,
    POINTS_STORAGE_KEY: POINTS_STORAGE_KEY,
    POINTS_STORAGE_VERSION: POINTS_STORAGE_VERSION,
    CHECKIN_POINTS: CHECKIN_POINTS,
    checkinEventId: checkinEventId,
    unlockEventId: unlockEventId,
    sanitizePointsEvent: sanitizePointsEvent,
    sanitizePoints: sanitizePoints,
    loadPoints: loadPoints,
    savePoints: savePoints,
    pointsBalance: pointsBalance,
    ownedSkins: ownedSkins,
    isCheckedIn: isCheckedIn,
    checkInStreak: checkInStreak,
    checkIn: checkIn,
    redeemSkin: redeemSkin,
    PLOT_COUNT: PLOT_COUNT,
    SEEDS: SEEDS,
    SEED_VALUES: SEED_VALUES,
    seedInfo: seedInfo,
    gardenState: gardenState,
    plantSeed: plantSeed,
    harvestSeed: harvestSeed,
    DUNGEON_WHEEL: DUNGEON_WHEEL,
    dungeonSegment: dungeonSegment,
    dungeonEventId: dungeonEventId,
    dungeonEventFor: dungeonEventFor,
    spinDungeonWheel: spinDungeonWheel,
    coinBalance: coinBalance,
    TASKS: TASKS,
    TASK_VALUES: TASK_VALUES,
    taskInfo: taskInfo,
    taskEventId: taskEventId,
    taskStatus: taskStatus,
    claimTask: claimTask,
    longestCheckInStreak: longestCheckInStreak,
    LANG_STORAGE_KEY: LANG_STORAGE_KEY,
    LANG_STORAGE_VERSION: LANG_STORAGE_VERSION,
    MESSAGES: MESSAGES,
    LANGS: LANGS,
    LANG_VALUES: LANG_VALUES,
    DEFAULT_LANG: DEFAULT_LANG,
    normalizeLang: normalizeLang,
    langInfo: langInfo,
    sanitizeLang: sanitizeLang,
    loadLang: loadLang,
    saveLang: saveLang,
    t: t,
    normalizeMood: normalizeMood,
    moodLabel: moodLabel,
    filterEntriesByMood: filterEntriesByMood,
    normalizeWeather: normalizeWeather,
    weatherLabel: weatherLabel,
    filterEntriesByWeather: filterEntriesByWeather,
    normalizePlace: normalizePlace,
    placeKey: placeKey,
    placeLabel: placeLabel,
    collectPlaces: collectPlaces,
    filterEntriesByPlace: filterEntriesByPlace,
    filterEntries: filterEntries,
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
    sumByCurrency: sumByCurrency,
    removeEntryById: removeEntryById,
    insertEntryAt: insertEntryAt
  });
});
