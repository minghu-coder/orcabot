/**
 * 记账本界面逻辑。依赖 core.js 暴露的 window.LedgerCore。
 */
(function () {
  'use strict';

  var Core = window.LedgerCore;
  if (!Core) {
    return;
  }

  var CATEGORY_SLUGS = {
    '餐饮': 'food',
    '交通': 'transport',
    '购物': 'shopping',
    '住房': 'housing',
    '娱乐': 'fun',
    '其他': 'other'
  };

  var AMOUNT_ERRORS = {
    'empty': '请输入金额。',
    'invalid': '金额必须是数字，例如 12.50。',
    'too-many-decimals': '金额最多两位小数。',
    'not-positive': '金额必须大于 0。',
    'too-large': '金额过大，单笔不能超过 9,999,999,999.99 元。'
  };

  var CATEGORY_ERRORS = {
    'empty': '分类名称不能为空。',
    'invalid': '分类名称不能包含换行或控制字符。',
    'too-long': '分类名称不能超过 ' + Core.MAX_CATEGORY_NAME_LENGTH + ' 个字符。',
    'too-many': '分类数量已达上限（最多 ' + Core.MAX_CATEGORY_COUNT + ' 个）。',
    'duplicate': '已存在同名分类。',
    'missing': '分类不存在，可能已被删除。',
    'in-use': '该分类还有记录，无法删除。',
    'last': '至少要保留一个分类。'
  };

  var BOOKKEEPER_ERRORS = {
    'empty': '记账人名称不能为空。',
    'invalid': '记账人名称不能包含换行或控制字符。',
    'too-long': '记账人名称不能超过 ' + Core.MAX_BOOKKEEPER_NAME_LENGTH + ' 个字符。',
    'too-many': '记账人数量已达上限（最多 ' + Core.MAX_BOOKKEEPER_COUNT + ' 个）。',
    'duplicate': '已存在同名记账人。',
    'reserved': '「未指定」是保留名称，请换一个名称。',
    'missing': '记账人不存在，可能已被删除。',
    'in-use': '该记账人还有记录，无法删除。',
    'last': '至少要保留一个记账人。'
  };

  var UNASSIGNED_LABEL = Core.UNASSIGNED_BOOKKEEPER_LABEL;

  var PLACE_ERRORS = {
    'empty': '地点不能只有空格，请填写内容或留空。',
    'too-long': '地点不能超过 ' + Core.MAX_PLACE_LENGTH + ' 个字符。',
    'reserved': '「' + Core.UNRECORDED_PLACE_LABEL + '」是保留名称，请换一个地点。',
    'invalid': '请输入有效的地点。'
  };

  var UNDO_WINDOW_MS = 8000;

  var elements = {
    form: document.getElementById('entry-form'),
    amount: document.getElementById('amount'),
    amountError: document.getElementById('amount-error'),
    category: document.getElementById('category'),
    categoryFieldError: document.getElementById('category-field-error'),
    bookkeeper: document.getElementById('bookkeeper'),
    bookkeeperFieldError: document.getElementById('bookkeeper-field-error'),
    mood: document.getElementById('mood'),
    weather: document.getElementById('weather'),
    place: document.getElementById('place'),
    placeError: document.getElementById('place-error'),
    date: document.getElementById('date'),
    dateError: document.getElementById('date-error'),
    note: document.getElementById('note'),
    noteError: document.getElementById('note-error'),
    total: document.getElementById('total-amount'),
    totalCount: document.getElementById('total-count'),
    list: document.getElementById('entry-list'),
    listCount: document.getElementById('list-count'),
    listEmpty: document.getElementById('empty-state'),
    stats: document.getElementById('stats'),
    statsEmpty: document.getElementById('stats-empty'),
    banner: document.getElementById('banner'),
    bannerText: document.getElementById('banner-text'),
    bannerClose: document.getElementById('banner-close'),
    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toast-message'),
    toastUndo: document.getElementById('toast-undo'),
    filterCategory: document.getElementById('filter-category'),
    filterBookkeeper: document.getElementById('filter-bookkeeper'),
    filterMood: document.getElementById('filter-mood'),
    filterWeather: document.getElementById('filter-weather'),
    filterPlace: document.getElementById('filter-place'),
    settingsOpen: document.getElementById('settings-open'),
    settingsBackdrop: document.getElementById('settings-backdrop'),
    settingsClose: document.getElementById('settings-close'),
    settingsTitle: document.getElementById('settings-title'),
    settingsHint: document.getElementById('settings-hint'),
    tabCategories: document.getElementById('tab-categories'),
    tabBookkeepers: document.getElementById('tab-bookkeepers'),
    tabSkins: document.getElementById('tab-skins'),
    categoryPanel: document.getElementById('category-panel'),
    bookkeeperPanel: document.getElementById('bookkeeper-panel'),
    skinPanel: document.getElementById('skin-panel'),
    skinList: document.getElementById('skin-list'),
    categoryAddForm: document.getElementById('category-add-form'),
    newCategory: document.getElementById('new-category'),
    categoryError: document.getElementById('category-error'),
    categoryList: document.getElementById('category-list'),
    bookkeeperAddForm: document.getElementById('bookkeeper-add-form'),
    newBookkeeper: document.getElementById('new-bookkeeper'),
    bookkeeperError: document.getElementById('bookkeeper-error'),
    bookkeeperList: document.getElementById('bookkeeper-list')
  };

  var state = {
    storage: null,
    entries: [],
    categories: Core.DEFAULT_CATEGORIES.slice(),
    defaultCategory: Core.DEFAULT_CATEGORY,
    bookkeepers: Core.DEFAULT_BOOKKEEPERS.slice(),
    defaultBookkeeper: Core.DEFAULT_BOOKKEEPER,
    avatars: {},
    skin: Core.DEFAULT_SKIN,
    filter: '',
    filterBookkeeper: '',
    filterMood: '',
    filterWeather: '',
    filterPlace: '',
    editingCategory: null,
    editingBookkeeper: null,
    settingsTab: 'categories',
    pendingUndo: null,
    toastTimer: null
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  function categorySlug(category) {
    return CATEGORY_SLUGS[category] || 'other';
  }

  function safeLocalStorage() {
    try {
      var storage = window.localStorage;
      if (!storage) {
        return null;
      }
      var probe = '__ledger_probe__';
      storage.setItem(probe, '1');
      storage.removeItem(probe);
      return storage;
    } catch (error) {
      return null;
    }
  }

  function showBanner(message, kind) {
    elements.bannerText.textContent = message;
    elements.banner.classList.toggle('is-error', kind === 'error');
    elements.banner.hidden = false;
  }

  function persist() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveEntries(state.storage, state.entries);
    if (!ok) {
      showBanner('无法写入本地存储（可能空间已满或被浏览器限制），新记录可能在刷新后丢失。', 'error');
    }
    return ok;
  }

  function persistCategories() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveCategories(state.storage, state.categories, state.defaultCategory);
    if (!ok) {
      showBanner('无法保存分类设置（可能空间已满或被浏览器限制），分类改动可能在刷新后丢失。', 'error');
    }
    return ok;
  }

  function persistBookkeepers() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveBookkeepers(state.storage, state.bookkeepers, state.defaultBookkeeper, state.avatars);
    if (!ok) {
      showBanner('无法保存记账人设置（可能空间已满或被浏览器限制），记账人改动可能在刷新后丢失。', 'error');
    }
    return ok;
  }

  function persistSkin() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveSkin(state.storage, state.skin);
    if (!ok) {
      showBanner('无法保存皮肤设置（可能空间已满或被浏览器限制），皮肤改动可能在刷新后丢失。', 'error');
    }
    return ok;
  }

  /**
   * 应用皮肤：切换根节点的 data-skin，并同步浏览器配色方案与主题色。
   * 未知或非法值一律回退默认皮肤。
   * @param {*} raw
   * @returns {string} 实际生效的皮肤内部值
   */
  function applySkin(raw) {
    var info = Core.skinInfo(raw);
    state.skin = info.value;
    document.documentElement.dataset.skin = info.value;

    var schemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (schemeMeta) {
      schemeMeta.content = info.scheme;
    }
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.content = info.themeColor;
    }
    renderSkinList();
    return state.skin;
  }

  function renderSkinList() {
    elements.skinList.textContent = '';
    Core.SKINS.forEach(function (skin) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'skin-option';
      button.dataset.skinChoice = skin.value;
      var active = skin.value === state.skin;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');

      var swatch = el('span', 'skin-swatch');
      [skin.preview.bg, skin.preview.panel, skin.preview.accent].forEach(function (color) {
        var dot = el('span');
        dot.style.background = color;
        swatch.appendChild(dot);
      });
      button.appendChild(swatch);

      var name = el('span', 'skin-option-name', skin.label);
      name.appendChild(el('span', 'skin-option-state', '使用中'));
      button.appendChild(name);
      button.appendChild(el('span', 'skin-option-desc', skin.description));

      button.addEventListener('click', function () {
        selectSkin(skin.value);
      });
      elements.skinList.appendChild(button);
    });
  }

  function selectSkin(value) {
    var normalized = Core.normalizeSkin(value);
    if (normalized === '' || normalized === state.skin) {
      return;
    }
    applySkin(normalized);
    persistSkin();
    showToast('已切换皮肤为「' + Core.skinInfo(normalized).label + '」', null);
  }

  function categoryButton(action, text, className) {
    var button = el('button', className, text);
    button.type = 'button';
    button.dataset.action = action;
    return button;
  }

  function categoryUsageCounts() {
    var counts = Object.create(null);
    state.entries.forEach(function (entry) {
      counts[entry.category] = (counts[entry.category] || 0) + 1;
    });
    return counts;
  }

  function findCategoryRow(name) {
    var rows = elements.categoryList.querySelectorAll('.category-row');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.category === name) {
        return rows[i];
      }
    }
    return null;
  }

  function showCategoryRowError(name, message) {
    var row = findCategoryRow(name);
    if (!row) {
      return;
    }
    var error = row.querySelector('.category-row-error');
    error.textContent = message;
    error.hidden = false;
  }

  function setCategoryAddError(message) {
    if (message) {
      elements.newCategory.setAttribute('aria-invalid', 'true');
      elements.categoryError.textContent = message;
      elements.categoryError.hidden = false;
    } else {
      elements.newCategory.removeAttribute('aria-invalid');
      elements.categoryError.textContent = '';
      elements.categoryError.hidden = true;
    }
  }

  function renderCategoryList() {
    var counts = categoryUsageCounts();
    elements.categoryList.textContent = '';

    state.categories.forEach(function (name) {
      var row = el('li', 'category-row');
      row.dataset.category = name;

      var main = el('div', 'category-row-main');
      main.appendChild(el('span', 'cat-dot cat-' + categorySlug(name)));

      if (state.editingCategory === name) {
        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'rename-input';
        input.value = name;
        input.setAttribute('aria-label', '分类「' + name + '」的新名称');
        main.appendChild(input);
      } else {
        main.appendChild(el('span', 'category-name', name));
      }

      if (name === state.defaultCategory) {
        main.appendChild(el('span', 'category-badge', '默认'));
      }
      main.appendChild(el('span', 'category-usage', (counts[name] || 0) + ' 笔记录'));

      var actions = el('div', 'category-row-actions');
      if (state.editingCategory === name) {
        actions.appendChild(categoryButton('save', '保存', 'category-save'));
        actions.appendChild(categoryButton('cancel', '取消', 'category-cancel'));
      } else {
        actions.appendChild(categoryButton('rename', '改名', 'category-rename'));
        actions.appendChild(categoryButton('delete', '删除', 'category-delete'));
      }

      var error = el('p', 'field-error category-row-error');
      error.hidden = true;

      row.appendChild(main);
      row.appendChild(actions);
      row.appendChild(error);
      elements.categoryList.appendChild(row);
    });
  }

  function openSettings() {
    state.editingCategory = null;
    state.editingBookkeeper = null;
    setCategoryAddError('');
    setBookkeeperAddError('');
    renderCategoryList();
    renderBookkeeperList();
    renderSkinList();
    elements.settingsBackdrop.hidden = false;
    switchSettingsTab('categories');
  }

  function closeSettings() {
    if (elements.settingsBackdrop.hidden) {
      return;
    }
    elements.settingsBackdrop.hidden = true;
    state.editingCategory = null;
    state.editingBookkeeper = null;
    elements.settingsOpen.focus();
  }

  function handleAddCategory(event) {
    event.preventDefault();

    var result = Core.addCategory(state.categories, elements.newCategory.value);
    if (!result.ok) {
      setCategoryAddError(CATEGORY_ERRORS[result.error] || '分类名称无效。');
      elements.newCategory.focus();
      return;
    }

    state.categories = result.categories;
    persistCategories();
    elements.newCategory.value = '';
    setCategoryAddError('');
    renderCategorySelect();
    renderFilterOptions();
    renderCategoryList();
    elements.newCategory.focus();
    showToast('已添加分类「' + result.name + '」', null);
  }

  function startRename(name) {
    state.editingCategory = name;
    renderCategoryList();
    var row = findCategoryRow(name);
    var input = row ? row.querySelector('.rename-input') : null;
    if (input) {
      input.focus();
      input.select();
    }
  }

  function cancelRename() {
    state.editingCategory = null;
    renderCategoryList();
  }

  function saveRename(name) {
    var row = findCategoryRow(name);
    var input = row ? row.querySelector('.rename-input') : null;
    if (!input) {
      return;
    }

    var result = Core.renameCategory(state.categories, name, input.value);
    if (!result.ok) {
      showCategoryRowError(name, CATEGORY_ERRORS[result.error] || '分类名称无效。');
      input.focus();
      return;
    }
    // 待撤销的记录可能带着旧分类名，改名后不再允许撤销，避免恢复出过期分类。
    hideToast();
    if (!result.renamed) {
      state.editingCategory = null;
      renderCategoryList();
      return;
    }

    var previous = result.previous;
    var nextName = result.name;
    var wasDefault = state.defaultCategory === previous;
    var formSelection = elements.category.value === previous ? nextName : elements.category.value;
    var filterSelection = state.filter === previous ? nextName : state.filter;

    state.categories = result.categories;
    if (wasDefault) {
      state.defaultCategory = nextName;
    }
    state.entries = Core.renameCategoryInEntries(state.entries, previous, nextName);
    state.editingCategory = null;

    persist();
    persistCategories();
    renderCategorySelect(formSelection);
    renderFilterOptions(filterSelection);
    renderCategoryList();
    render();
    showToast('已将「' + previous + '」改名为「' + nextName + '」', null);
  }

  function deleteCategory(name) {
    var result = Core.removeCategory(state.categories, name, state.entries);
    if (!result.ok) {
      var message =
        result.error === 'in-use'
          ? '「' + name + '」还有 ' + result.usage + ' 笔记录，无法删除。'
          : CATEGORY_ERRORS[result.error] || '无法删除该分类。';
      showCategoryRowError(name, message);
      return;
    }

    // 待撤销的记录可能带着已删除的分类名，删除分类后不再允许撤销。
    hideToast();

    var wasDefault = state.defaultCategory === name;
    var formSelection = elements.category.value === name ? null : elements.category.value;
    var filterSelection = state.filter === name ? '' : state.filter;

    state.categories = result.categories;
    if (wasDefault) {
      state.defaultCategory = Core.resolveDefaultCategory(state.categories, null);
    }
    state.editingCategory = null;

    persistCategories();
    renderCategorySelect(formSelection);
    renderFilterOptions(filterSelection);
    renderCategoryList();
    render();
    showToast('已删除分类「' + name + '」', null);
  }

  function bookkeeperUsageCounts() {
    var counts = Object.create(null);
    state.entries.forEach(function (entry) {
      if (!entry || !entry.bookkeeper) {
        return;
      }
      counts[entry.bookkeeper] = (counts[entry.bookkeeper] || 0) + 1;
    });
    return counts;
  }

  function findBookkeeperRow(name) {
    var rows = elements.bookkeeperList.querySelectorAll('.bookkeeper-row');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].dataset.bookkeeper === name) {
        return rows[i];
      }
    }
    return null;
  }

  function showBookkeeperRowError(name, message) {
    var row = findBookkeeperRow(name);
    if (!row) {
      return;
    }
    var error = row.querySelector('.category-row-error');
    error.textContent = message;
    error.hidden = false;
  }

  function setBookkeeperAddError(message) {
    if (message) {
      elements.newBookkeeper.setAttribute('aria-invalid', 'true');
      elements.bookkeeperError.textContent = message;
      elements.bookkeeperError.hidden = false;
    } else {
      elements.newBookkeeper.removeAttribute('aria-invalid');
      elements.bookkeeperError.textContent = '';
      elements.bookkeeperError.hidden = true;
    }
  }

  function avatarEmoji(value) {
    for (var i = 0; i < Core.AVATARS.length; i++) {
      if (Core.AVATARS[i].value === value) {
        return Core.AVATARS[i].emoji;
      }
    }
    return '👤';
  }

  function renderBookkeeperAvatarSelect(name) {
    var selected = Core.avatarFor(name, state.avatars);
    var select = document.createElement('select');
    select.className = 'avatar-select';
    select.setAttribute('aria-label', '记账人「' + name + '」的头像');
    Core.AVATARS.forEach(function (avatar) {
      var option = document.createElement('option');
      option.value = avatar.value;
      option.textContent = avatar.emoji + ' ' + avatar.label;
      select.appendChild(option);
    });
    select.value = selected;
    select.addEventListener('change', function () {
      state.avatars = Core.setBookkeeperAvatar(state.avatars, name, select.value);
      persistBookkeepers();
      renderBookkeeperList();
      renderList();
    });
    return select;
  }

  function renderBookkeeperList() {
    var counts = bookkeeperUsageCounts();
    elements.bookkeeperList.textContent = '';

    state.bookkeepers.forEach(function (name) {
      var row = el('li', 'category-row bookkeeper-row');
      row.dataset.bookkeeper = name;

      var main = el('div', 'category-row-main');
      var avatarValue = Core.avatarFor(name, state.avatars);
      var avatarBadge = el('span', 'avatar-badge', avatarEmoji(avatarValue));
      avatarBadge.setAttribute('aria-hidden', 'true');
      main.appendChild(avatarBadge);

      if (state.editingBookkeeper === name) {
        var input = document.createElement('input');
        input.type = 'text';
        input.className = 'rename-input';
        input.value = name;
        input.setAttribute('aria-label', '记账人「' + name + '」的新名称');
        main.appendChild(input);
      } else {
        main.appendChild(el('span', 'category-name', name));
      }

      if (name === state.defaultBookkeeper) {
        main.appendChild(el('span', 'category-badge', '默认'));
      }
      main.appendChild(el('span', 'category-usage', (counts[name] || 0) + ' 笔记录'));
      main.appendChild(renderBookkeeperAvatarSelect(name));

      var actions = el('div', 'category-row-actions');
      if (state.editingBookkeeper === name) {
        actions.appendChild(categoryButton('save', '保存', 'category-save'));
        actions.appendChild(categoryButton('cancel', '取消', 'category-cancel'));
      } else {
        actions.appendChild(categoryButton('rename', '改名', 'category-rename'));
        actions.appendChild(categoryButton('delete', '删除', 'category-delete'));
      }

      var error = el('p', 'field-error category-row-error');
      error.hidden = true;

      row.appendChild(main);
      row.appendChild(actions);
      row.appendChild(error);
      elements.bookkeeperList.appendChild(row);
    });
  }

  function switchSettingsTab(tab) {
    state.settingsTab = tab === 'bookkeepers' || tab === 'skins' ? tab : 'categories';
    var showCategories = state.settingsTab === 'categories';
    var showBookkeepers = state.settingsTab === 'bookkeepers';
    var showSkins = state.settingsTab === 'skins';

    elements.tabCategories.classList.toggle('is-active', showCategories);
    elements.tabBookkeepers.classList.toggle('is-active', showBookkeepers);
    elements.tabSkins.classList.toggle('is-active', showSkins);
    elements.tabCategories.setAttribute('aria-selected', showCategories ? 'true' : 'false');
    elements.tabBookkeepers.setAttribute('aria-selected', showBookkeepers ? 'true' : 'false');
    elements.tabSkins.setAttribute('aria-selected', showSkins ? 'true' : 'false');
    elements.categoryPanel.hidden = !showCategories;
    elements.bookkeeperPanel.hidden = !showBookkeepers;
    elements.skinPanel.hidden = !showSkins;

    if (showBookkeepers) {
      elements.settingsTitle.textContent = '记账人管理';
      elements.settingsHint.textContent =
        '名称 1–12 个字符，最多 50 个记账人，不能重名；有记录使用的记账人不能删除，至少保留 1 个。';
      elements.newBookkeeper.focus();
    } else if (showSkins) {
      elements.settingsTitle.textContent = '皮肤设置';
      elements.settingsHint.textContent = '选择一套界面皮肤，点击立即生效；偏好保存在本机浏览器。';
      renderSkinList();
    } else {
      elements.settingsTitle.textContent = '分类管理';
      elements.settingsHint.textContent =
        '名称 1–12 个字符，最多 50 个分类，不能重名；有记录使用的分类不能删除。';
      elements.newCategory.focus();
    }
  }

  function handleAddBookkeeper(event) {
    event.preventDefault();

    var result = Core.addBookkeeper(state.bookkeepers, elements.newBookkeeper.value);
    if (!result.ok) {
      setBookkeeperAddError(BOOKKEEPER_ERRORS[result.error] || '记账人名称无效。');
      elements.newBookkeeper.focus();
      return;
    }

    state.bookkeepers = result.bookkeepers;
    persistBookkeepers();
    elements.newBookkeeper.value = '';
    setBookkeeperAddError('');
    renderBookkeeperSelect(elements.bookkeeper.value);
    renderBookkeeperFilterOptions();
    renderBookkeeperList();
    elements.newBookkeeper.focus();
    showToast('已添加记账人「' + result.name + '」', null);
  }

  function startBookkeeperRename(name) {
    state.editingBookkeeper = name;
    renderBookkeeperList();
    var row = findBookkeeperRow(name);
    var input = row ? row.querySelector('.rename-input') : null;
    if (input) {
      input.focus();
      input.select();
    }
  }

  function cancelBookkeeperRename() {
    state.editingBookkeeper = null;
    renderBookkeeperList();
  }

  function saveBookkeeperRename(name) {
    var row = findBookkeeperRow(name);
    var input = row ? row.querySelector('.rename-input') : null;
    if (!input) {
      return;
    }

    var result = Core.renameBookkeeper(state.bookkeepers, name, input.value);
    if (!result.ok) {
      showBookkeeperRowError(name, BOOKKEEPER_ERRORS[result.error] || '记账人名称无效。');
      input.focus();
      return;
    }

    // 待撤销的记录可能带着旧记账人名，改名后不再允许撤销，避免恢复出过期名字。
    hideToast();
    if (!result.renamed) {
      state.editingBookkeeper = null;
      renderBookkeeperList();
      return;
    }

    var previous = result.previous;
    var nextName = result.name;
    var wasDefault = state.defaultBookkeeper === previous;
    var formSelection = elements.bookkeeper.value === previous ? nextName : elements.bookkeeper.value;
    var filterSelection = state.filterBookkeeper === previous ? nextName : state.filterBookkeeper;

    state.bookkeepers = result.bookkeepers;
    state.avatars = Core.renameBookkeeperAvatar(state.avatars, previous, nextName);
    if (wasDefault) {
      state.defaultBookkeeper = nextName;
    }
    state.entries = Core.renameBookkeeperInEntries(state.entries, previous, nextName);
    state.editingBookkeeper = null;

    persist();
    persistBookkeepers();
    renderBookkeeperSelect(formSelection);
    renderBookkeeperFilterOptions(filterSelection);
    renderBookkeeperList();
    render();
    showToast('已将「' + previous + '」改名为「' + nextName + '」', null);
  }

  function deleteBookkeeper(name) {
    var result = Core.removeBookkeeper(state.bookkeepers, name, state.entries);
    if (!result.ok) {
      var message =
        result.error === 'in-use'
          ? '「' + name + '」还有 ' + result.usage + ' 笔记录，无法删除。'
          : result.error === 'last'
            ? '至少要保留一个记账人。'
            : BOOKKEEPER_ERRORS[result.error] || '无法删除该记账人。';
      showBookkeeperRowError(name, message);
      return;
    }

    // 待撤销的记录可能带着已删除的记账人名，删除记账人后不再允许撤销。
    hideToast();

    var wasDefault = state.defaultBookkeeper === name;
    var formSelection = elements.bookkeeper.value === name ? null : elements.bookkeeper.value;
    var filterSelection = state.filterBookkeeper === name ? '' : state.filterBookkeeper;

    state.bookkeepers = result.bookkeepers;
    state.avatars = Core.removeBookkeeperAvatar(state.avatars, name);
    if (wasDefault) {
      state.defaultBookkeeper = Core.resolveDefaultBookkeeper(state.bookkeepers, null);
    }
    state.editingBookkeeper = null;

    persistBookkeepers();
    renderBookkeeperSelect(formSelection);
    renderBookkeeperFilterOptions(filterSelection);
    renderBookkeeperList();
    render();
    showToast('已删除记账人「' + name + '」', null);
  }

  function setFieldError(input, errorNode, message) {
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      errorNode.textContent = message;
      errorNode.hidden = false;
    } else {
      input.removeAttribute('aria-invalid');
      errorNode.textContent = '';
      errorNode.hidden = true;
    }
  }

  function clearFieldErrors() {
    setFieldError(elements.amount, elements.amountError, '');
    setFieldError(elements.category, elements.categoryFieldError, '');
    setFieldError(elements.bookkeeper, elements.bookkeeperFieldError, '');
    setFieldError(elements.place, elements.placeError, '');
    setFieldError(elements.date, elements.dateError, '');
    setFieldError(elements.note, elements.noteError, '');
  }

  function renderTotal() {
    var total = Core.totalCents(state.entries);
    elements.total.textContent = Core.formatCents(total);
    elements.totalCount.textContent = state.entries.length + ' 笔';
  }

  /**
   * 重建表单分类下拉。当前选中的分类不存在时回退到默认分类。
   * @param {string} [preferred] 期望选中的分类名
   * @returns {string} 实际选中的分类名
   */
  function renderCategorySelect(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : elements.category.value;
    var selected = state.categories.indexOf(wanted) >= 0 ? wanted : state.defaultCategory;
    var fragment = document.createDocumentFragment();
    state.categories.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      fragment.appendChild(option);
    });
    elements.category.textContent = '';
    elements.category.appendChild(fragment);
    elements.category.value = selected;
    return selected;
  }

  /**
   * 重建明细筛选下拉；被删除的分类从筛选中消失并回到「全部类别」。
   * @param {string} [preferred]
   * @returns {string} 当前筛选值，空字符串表示全部
   */
  function renderFilterOptions(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : state.filter;
    state.filter = state.categories.indexOf(wanted) >= 0 ? wanted : '';
    var fragment = document.createDocumentFragment();
    var all = document.createElement('option');
    all.value = '';
    all.textContent = '全部类别';
    fragment.appendChild(all);
    state.categories.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      fragment.appendChild(option);
    });
    elements.filterCategory.textContent = '';
    elements.filterCategory.appendChild(fragment);
    elements.filterCategory.value = state.filter;
  }

  /**
   * 重建表单记账人下拉。当前选中的记账人不存在时回退默认记账人。
   * @param {string} [preferred] 期望选中的记账人名
   * @returns {string} 实际选中的记账人名
   */
  function renderBookkeeperSelect(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : elements.bookkeeper.value;
    var selected = state.bookkeepers.indexOf(wanted) >= 0 ? wanted : state.defaultBookkeeper;
    if (state.bookkeepers.indexOf(selected) < 0) {
      selected = state.bookkeepers[0];
    }
    var fragment = document.createDocumentFragment();
    state.bookkeepers.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      fragment.appendChild(option);
    });
    elements.bookkeeper.textContent = '';
    elements.bookkeeper.appendChild(fragment);
    elements.bookkeeper.value = selected;
    return selected;
  }

  /**
   * 重建明细的记账人筛选下拉；有旧记录没有记账人时提供「未指定」。
   * @param {string} [preferred]
   * @returns {string} 当前筛选值，空字符串表示全部
   */
  function renderBookkeeperFilterOptions(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : state.filterBookkeeper;
    var hasUnassigned = state.entries.some(function (entry) {
      return !entry || !entry.bookkeeper;
    });
    var valid =
      wanted === '' ||
      state.bookkeepers.indexOf(wanted) >= 0 ||
      (wanted === Core.BOOKKEEPER_FILTER_UNASSIGNED && hasUnassigned);
    state.filterBookkeeper = valid ? wanted : '';

    var fragment = document.createDocumentFragment();
    var all = document.createElement('option');
    all.value = '';
    all.textContent = '全部记账人';
    fragment.appendChild(all);
    if (hasUnassigned) {
      var unassigned = document.createElement('option');
      unassigned.value = Core.BOOKKEEPER_FILTER_UNASSIGNED;
      unassigned.textContent = UNASSIGNED_LABEL;
      fragment.appendChild(unassigned);
    }
    state.bookkeepers.forEach(function (name) {
      var option = document.createElement('option');
      option.value = name;
      option.textContent = name;
      fragment.appendChild(option);
    });
    elements.filterBookkeeper.textContent = '';
    elements.filterBookkeeper.appendChild(fragment);
    elements.filterBookkeeper.value = state.filterBookkeeper;
  }

  /**
   * 重建表单心情下拉。选项固定，「未记录」用空值表示。
   * @param {string} [preferred] 期望选中的内部值
   * @returns {string} 实际选中的内部值，空字符串表示未记录
   */
  function renderMoodSelect(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : elements.mood.value;
    var selected = Core.normalizeMood(wanted);
    var fragment = document.createDocumentFragment();
    var none = document.createElement('option');
    none.value = '';
    none.textContent = Core.UNRECORDED_MOOD_LABEL;
    fragment.appendChild(none);
    Core.MOODS.forEach(function (mood) {
      var option = document.createElement('option');
      option.value = mood.value;
      option.textContent = mood.emoji + ' ' + mood.label;
      fragment.appendChild(option);
    });
    elements.mood.textContent = '';
    elements.mood.appendChild(fragment);
    elements.mood.value = selected;
    return selected;
  }

  /**
   * 重建明细的心情筛选下拉：全部 / 未记录 / 四种心情。
   * @param {string} [preferred]
   * @returns {string} 当前筛选值，空字符串表示全部
   */
  function renderMoodFilterOptions(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : state.filterMood;
    var valid =
      wanted === '' ||
      wanted === Core.MOOD_FILTER_UNRECORDED ||
      Core.normalizeMood(wanted) !== '';
    state.filterMood = valid ? wanted : '';

    var fragment = document.createDocumentFragment();
    var all = document.createElement('option');
    all.value = '';
    all.textContent = '全部心情';
    fragment.appendChild(all);
    var unrecorded = document.createElement('option');
    unrecorded.value = Core.MOOD_FILTER_UNRECORDED;
    unrecorded.textContent = Core.UNRECORDED_MOOD_LABEL;
    fragment.appendChild(unrecorded);
    Core.MOODS.forEach(function (mood) {
      var option = document.createElement('option');
      option.value = mood.value;
      option.textContent = mood.emoji + ' ' + mood.label;
      fragment.appendChild(option);
    });
    elements.filterMood.textContent = '';
    elements.filterMood.appendChild(fragment);
    elements.filterMood.value = state.filterMood;
  }

  /**
   * 重建表单天气下拉。选项固定，「未记录」用空值表示。
   * @param {string} [preferred] 期望选中的内部值
   * @returns {string} 实际选中的内部值，空字符串表示未记录
   */
  function renderWeatherSelect(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : elements.weather.value;
    var selected = Core.normalizeWeather(wanted);
    var fragment = document.createDocumentFragment();
    var none = document.createElement('option');
    none.value = '';
    none.textContent = Core.UNRECORDED_WEATHER_LABEL;
    fragment.appendChild(none);
    Core.WEATHERS.forEach(function (weather) {
      var option = document.createElement('option');
      option.value = weather.value;
      option.textContent = weather.emoji + ' ' + weather.label;
      fragment.appendChild(option);
    });
    elements.weather.textContent = '';
    elements.weather.appendChild(fragment);
    elements.weather.value = selected;
    return selected;
  }

  /**
   * 重建明细的天气筛选下拉：全部 / 未记录 / 五种天气。
   * @param {string} [preferred]
   * @returns {string} 当前筛选值，空字符串表示全部
   */
  function renderWeatherFilterOptions(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : state.filterWeather;
    var valid =
      wanted === '' ||
      wanted === Core.WEATHER_FILTER_UNRECORDED ||
      Core.normalizeWeather(wanted) !== '';
    state.filterWeather = valid ? wanted : '';

    var fragment = document.createDocumentFragment();
    var all = document.createElement('option');
    all.value = '';
    all.textContent = '全部天气';
    fragment.appendChild(all);
    var unrecorded = document.createElement('option');
    unrecorded.value = Core.WEATHER_FILTER_UNRECORDED;
    unrecorded.textContent = Core.UNRECORDED_WEATHER_LABEL;
    fragment.appendChild(unrecorded);
    Core.WEATHERS.forEach(function (weather) {
      var option = document.createElement('option');
      option.value = weather.value;
      option.textContent = weather.emoji + ' ' + weather.label;
      fragment.appendChild(option);
    });
    elements.filterWeather.textContent = '';
    elements.filterWeather.appendChild(fragment);
    elements.filterWeather.value = state.filterWeather;
  }

  /**
   * 重建明细的地点筛选下拉：全部 / 未记录 / 已有记录中出现过的地点。
   * 地点列表从当前记录动态生成（去空、去重、按中文排序），不写死在代码里；
   * 选中的地点因记录删除而消失时自动回退到「全部」。
   * @param {string} [preferred]
   * @returns {string} 当前筛选值，空字符串表示全部
   */
  function renderPlaceFilterOptions(preferred) {
    var wanted = typeof preferred === 'string' ? preferred : state.filterPlace;
    var places = Core.collectPlaces(state.entries);
    var valid =
      wanted === '' ||
      wanted === Core.PLACE_FILTER_UNRECORDED ||
      places.indexOf(wanted) >= 0;
    state.filterPlace = valid ? wanted : '';

    var fragment = document.createDocumentFragment();
    var all = document.createElement('option');
    all.value = '';
    all.textContent = '全部地点';
    fragment.appendChild(all);
    var unrecorded = document.createElement('option');
    unrecorded.value = Core.PLACE_FILTER_UNRECORDED;
    unrecorded.textContent = Core.UNRECORDED_PLACE_LABEL;
    fragment.appendChild(unrecorded);
    places.forEach(function (place) {
      var option = document.createElement('option');
      option.value = place;
      option.textContent = place;
      fragment.appendChild(option);
    });
    elements.filterPlace.textContent = '';
    elements.filterPlace.appendChild(fragment);
    elements.filterPlace.value = state.filterPlace;
  }

  function renderList() {
    var fragment = document.createDocumentFragment();
    elements.list.textContent = '';
    var visible = Core.filterEntries(state.entries, {
      category: state.filter,
      bookkeeper: state.filterBookkeeper,
      mood: state.filterMood,
      weather: state.filterWeather,
      place: state.filterPlace
    });

    visible.forEach(function (entry) {
      var item = el('li', 'entry');
      item.dataset.id = entry.id;
      item.dataset.category = entry.category;
      item.dataset.amount = String(entry.amount);
      item.dataset.bookkeeper = entry.bookkeeper || '';
      var avatarValue = Core.avatarFor(entry.bookkeeper, state.avatars);
      item.dataset.bookkeeperAvatar = avatarValue;
      item.dataset.mood = entry.mood || '';
      item.dataset.weather = entry.weather || '';
      item.dataset.place = entry.place || '';

      var dot = el('span', 'cat-dot cat-' + categorySlug(entry.category));

      var body = el('div', 'entry-body');
      var line = el('div', 'entry-line');
      line.appendChild(el('span', 'entry-category', entry.category));
      line.appendChild(el('span', 'entry-amount', '¥' + Core.formatCents(entry.amount)));

      var meta = el('div', 'entry-meta');
      meta.appendChild(el('span', 'entry-date', entry.date));
      var avatar = el('span', 'avatar-badge entry-avatar', avatarEmoji(avatarValue));
      avatar.setAttribute('aria-hidden', 'true');
      meta.appendChild(avatar);
      meta.appendChild(el('span', 'entry-bookkeeper', entry.bookkeeper ? '记账人 ' + entry.bookkeeper : UNASSIGNED_LABEL));
      meta.appendChild(el('span', 'entry-mood', Core.moodLabel(entry.mood)));
      meta.appendChild(el('span', 'entry-weather', Core.weatherLabel(entry.weather)));
      meta.appendChild(el('span', 'entry-place', Core.placeLabel(entry.place)));
      meta.appendChild(el('span', 'entry-note', entry.note || '无备注'));

      body.appendChild(line);
      body.appendChild(meta);

      var remove = el('button', 'entry-delete', '删除');
      remove.type = 'button';
      remove.dataset.action = 'delete';
      remove.setAttribute(
        'aria-label',
        '删除 ' + entry.category + ' ' + entry.date + ' ¥' + Core.formatCents(entry.amount) + ' 这条记录'
      );
      remove.addEventListener('click', function () {
        deleteEntry(entry.id);
      });

      item.appendChild(dot);
      item.appendChild(body);
      item.appendChild(remove);
      fragment.appendChild(item);
    });

    elements.list.appendChild(fragment);
    var activeFilters = [
      state.filter,
      state.filterBookkeeper,
      state.filterMood,
      state.filterWeather,
      state.filterPlace
    ].filter(Boolean);
    var filterActive = activeFilters.length > 0;
    if (activeFilters.length > 1) {
      elements.listEmpty.textContent = '当前筛选下还没有记录。';
    } else if (state.filter) {
      elements.listEmpty.textContent = '「' + state.filter + '」下还没有记录。';
    } else if (state.filterBookkeeper) {
      var bookkeeperFilterLabel =
        state.filterBookkeeper === Core.BOOKKEEPER_FILTER_UNASSIGNED
          ? UNASSIGNED_LABEL
          : state.filterBookkeeper;
      elements.listEmpty.textContent = '「' + bookkeeperFilterLabel + '」下还没有记录。';
    } else if (state.filterMood) {
      elements.listEmpty.textContent = '「' + Core.moodLabel(state.filterMood) + '」下还没有记录。';
    } else if (state.filterWeather) {
      elements.listEmpty.textContent = '「' + Core.weatherLabel(state.filterWeather) + '」下还没有记录。';
    } else if (state.filterPlace) {
      var placeFilterLabel =
        state.filterPlace === Core.PLACE_FILTER_UNRECORDED
          ? Core.UNRECORDED_PLACE_LABEL
          : state.filterPlace;
      elements.listEmpty.textContent = '「' + placeFilterLabel + '」下还没有记录。';
    } else {
      elements.listEmpty.textContent = '还没有记录，先记一笔吧。';
    }
    elements.listEmpty.hidden = visible.length > 0;
    elements.listCount.textContent =
      state.entries.length === 0
        ? ''
        : filterActive
          ? visible.length + ' / ' + state.entries.length + ' 笔记录'
          : state.entries.length + ' 笔记录';
  }

  function renderStats() {
    var summary = Core.summarizeByCategory(state.entries, state.categories);
    elements.stats.textContent = '';
    elements.statsEmpty.hidden = summary.rows.length > 0;

    summary.rows.forEach(function (row) {
      var item = el('div', 'stat cat-' + categorySlug(row.category));
      item.dataset.category = row.category;
      item.dataset.amount = String(row.amount);

      var head = el('div', 'stat-head');
      var name = el('span', 'stat-name');
      name.appendChild(el('span', 'cat-dot'));
      name.appendChild(document.createTextNode(row.category));
      head.appendChild(name);
      head.appendChild(el('span', 'stat-amount', '¥' + Core.formatCents(row.amount)));

      var bar = el('div', 'stat-bar');
      var fill = el('div', 'stat-fill');
      fill.style.width = Math.max(2, Math.round(row.share * 100)) + '%';
      bar.appendChild(fill);

      var meta = el('div', 'stat-meta');
      meta.appendChild(el('span', '', row.count + ' 笔'));
      meta.appendChild(el('span', '', (row.share * 100).toFixed(1).replace(/\.0$/, '') + '%'));

      item.appendChild(head);
      item.appendChild(bar);
      item.appendChild(meta);
      elements.stats.appendChild(item);
    });
  }

  function render() {
    renderTotal();
    // 明细里是否还有「未指定」会随记录增删变化，每次渲染都同步筛选选项。
    renderBookkeeperFilterOptions();
    // 地点选项完全由当前记录生成，记录增删后同步；选中的地点消失时回退「全部」。
    renderPlaceFilterOptions();
    renderList();
    renderStats();
  }

  function hideToast() {
    if (state.toastTimer) {
      window.clearTimeout(state.toastTimer);
      state.toastTimer = null;
    }
    state.pendingUndo = null;
    elements.toast.hidden = true;
  }

  function showToast(message, undo) {
    state.pendingUndo = undo || null;
    elements.toastMessage.textContent = message;
    elements.toastUndo.hidden = !undo;
    elements.toast.hidden = false;

    if (state.toastTimer) {
      window.clearTimeout(state.toastTimer);
    }
    state.toastTimer = window.setTimeout(hideToast, undo ? UNDO_WINDOW_MS : 3000);
  }

  function deleteEntry(id) {
    var result = Core.removeEntryById(state.entries, id);
    if (!result.removed) {
      return;
    }
    state.entries = result.entries;
    persist();
    render();
    showToast(
      '已删除 ' + result.removed.category + ' ¥' + Core.formatCents(result.removed.amount),
      { entry: result.removed, index: result.index }
    );
  }

  function undoDelete() {
    if (!state.pendingUndo) {
      hideToast();
      return;
    }
    var undo = state.pendingUndo;
    // 分类/记账人可能在撤销窗口内被改名或删除，恢复前按当前配置归一化。
    var restored = Core.normalizeEntryCategory(undo.entry, {
      categories: state.categories,
      defaultCategory: state.defaultCategory
    });
    restored = Core.normalizeEntryBookkeeper(restored, {
      bookkeepers: state.bookkeepers,
      defaultBookkeeper: state.defaultBookkeeper
    });
    state.entries = Core.insertEntryAt(state.entries, restored, undo.index);
    persist();
    render();
    showToast('已恢复删除的记录', null);
  }

  function handleSubmit(event) {
    event.preventDefault();

    var validation = Core.validateDraft(
      {
        amount: elements.amount.value,
        category: elements.category.value,
        bookkeeper: elements.bookkeeper.value,
        mood: elements.mood.value,
        weather: elements.weather.value,
        place: elements.place.value,
        date: elements.date.value,
        note: elements.note.value
      },
      {
        categories: state.categories,
        defaultCategory: state.defaultCategory,
        bookkeepers: state.bookkeepers,
        defaultBookkeeper: state.defaultBookkeeper
      }
    );

    clearFieldErrors();

    if (!validation.ok) {
      if (validation.errors.amount) {
        setFieldError(elements.amount, elements.amountError, AMOUNT_ERRORS[validation.errors.amount] || '金额无效。');
      }
      if (validation.errors.category) {
        setFieldError(elements.category, elements.categoryFieldError, '请选择有效的分类。');
      }
      if (validation.errors.bookkeeper) {
        setFieldError(elements.bookkeeper, elements.bookkeeperFieldError, '请选择有效的记账人。');
      }
      if (validation.errors.place) {
        var placeErrorMessage = PLACE_ERRORS[validation.errors.place] || '请输入有效的地点。';
        // 内部筛选值与展示标签都是保留名，分别给出更准确的提示。
        if (
          validation.errors.place === 'reserved' &&
          Core.placeKey(elements.place.value) === Core.placeKey(Core.PLACE_FILTER_UNRECORDED)
        ) {
          placeErrorMessage =
            '「' + Core.PLACE_FILTER_UNRECORDED + '」是系统保留值，请换一个地点。';
        }
        setFieldError(elements.place, elements.placeError, placeErrorMessage);
      }
      if (validation.errors.date) {
        setFieldError(elements.date, elements.dateError, '请选择有效日期。');
      }
      if (validation.errors.note) {
        setFieldError(
          elements.note,
          elements.noteError,
          '备注不能超过 ' + Core.MAX_NOTE_LENGTH + ' 个字符。'
        );
      }
      var firstInvalid = elements.form.querySelector('[aria-invalid="true"]');
      if (firstInvalid) {
        firstInvalid.focus();
      }
      return;
    }

    var entry = {
      id: Core.createId(),
      amount: validation.value.amount,
      category: validation.value.category,
      date: validation.value.date,
      note: validation.value.note
    };
    if (validation.value.bookkeeper) {
      entry.bookkeeper = validation.value.bookkeeper;
    }
    if (validation.value.mood) {
      entry.mood = validation.value.mood;
    }
    if (validation.value.weather) {
      entry.weather = validation.value.weather;
    }
    if (validation.value.place) {
      entry.place = validation.value.place;
    }

    state.entries.unshift(entry);
    persist();
    render();

    elements.amount.value = '';
    elements.note.value = '';
    elements.mood.value = '';
    elements.weather.value = '';
    elements.place.value = '';
    clearFieldErrors();
    elements.amount.focus();
    showToast('已记一笔 ' + entry.category + ' ¥' + Core.formatCents(entry.amount), null);
  }

  function refreshStorageWarning(loaded, loadedCategories, loadedBookkeepers, loadedSkin) {
    if (
      !state.storage ||
      loaded.issue === 'unavailable' ||
      loadedCategories.issue === 'unavailable' ||
      loadedBookkeepers.issue === 'unavailable' ||
      loadedSkin.issue === 'unavailable'
    ) {
      showBanner('当前浏览器无法使用本地存储，记录只在本次页面有效，刷新后会丢失。', 'error');
      return;
    }
    if (loaded.issue === 'corrupt') {
      showBanner('本地数据格式异常，已忽略损坏内容，从空账本开始。', 'error');
      return;
    }
    if (loadedCategories.issue === 'corrupt' || loadedCategories.issue === 'invalid') {
      showBanner('分类设置无法读取，已恢复为默认分类。', 'error');
      return;
    }
    if (loadedBookkeepers.issue === 'corrupt' || loadedBookkeepers.issue === 'invalid') {
      showBanner('记账人设置无法读取，已恢复为默认记账人。', 'error');
      return;
    }
    if (loadedSkin.issue === 'corrupt' || loadedSkin.issue === 'invalid') {
      showBanner('皮肤设置无法读取，已恢复为默认皮肤。', 'error');
      return;
    }
    if (loaded.issue === 'repaired') {
      var parts = [];
      if (loaded.repaired > 0) {
        parts.push(loaded.repaired + ' 条记录字段缺失，已自动补齐');
      }
      if (loaded.dropped > 0) {
        parts.push(loaded.dropped + ' 条无效记录已忽略');
      }
      showBanner('本地数据已自动修复：' + parts.join('；') + '。');
    }
  }

  function handleCategoryListClick(event) {
    var button = event.target.closest ? event.target.closest('button[data-action]') : null;
    if (!button) {
      return;
    }
    var row = button.closest('.category-row');
    if (!row) {
      return;
    }
    var name = row.dataset.category;
    switch (button.dataset.action) {
      case 'rename':
        startRename(name);
        break;
      case 'save':
        saveRename(name);
        break;
      case 'cancel':
        cancelRename();
        break;
      case 'delete':
        deleteCategory(name);
        break;
      default:
        break;
    }
  }

  function handleCategoryListKeydown(event) {
    var target = event.target;
    if (!target || !target.classList || !target.classList.contains('rename-input')) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      saveRename(state.editingCategory);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelRename();
    }
  }

  function handleBookkeeperListClick(event) {
    var button = event.target.closest ? event.target.closest('button[data-action]') : null;
    if (!button) {
      return;
    }
    var row = button.closest('.bookkeeper-row');
    if (!row) {
      return;
    }
    var name = row.dataset.bookkeeper;
    switch (button.dataset.action) {
      case 'rename':
        startBookkeeperRename(name);
        break;
      case 'save':
        saveBookkeeperRename(name);
        break;
      case 'cancel':
        cancelBookkeeperRename();
        break;
      case 'delete':
        deleteBookkeeper(name);
        break;
      default:
        break;
    }
  }

  function handleBookkeeperListKeydown(event) {
    var target = event.target;
    if (!target || !target.classList || !target.classList.contains('rename-input')) {
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      saveBookkeeperRename(state.editingBookkeeper);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelBookkeeperRename();
    }
  }

  function init() {
    elements.date.value = Core.todayString();
    state.storage = safeLocalStorage();

    var loadedCategories = Core.loadCategories(state.storage);
    state.categories = loadedCategories.categories;
    state.defaultCategory = loadedCategories.defaultCategory;

    var loadedBookkeepers = Core.loadBookkeepers(state.storage);
    state.bookkeepers = loadedBookkeepers.bookkeepers;
    state.defaultBookkeeper = loadedBookkeepers.defaultBookkeeper;
    state.avatars = loadedBookkeepers.avatars;

    var loadedSkin = Core.loadSkin(state.storage);
    applySkin(loadedSkin.skin);

    var loaded = Core.loadEntries(state.storage, {
      today: elements.date.value,
      categories: state.categories,
      defaultCategory: state.defaultCategory,
      bookkeepers: state.bookkeepers,
      defaultBookkeeper: state.defaultBookkeeper
    });
    state.entries = loaded.entries;
    refreshStorageWarning(loaded, loadedCategories, loadedBookkeepers, loadedSkin);

    renderCategorySelect();
    renderFilterOptions('');
    renderBookkeeperSelect();
    renderBookkeeperFilterOptions('');
    renderMoodSelect('');
    renderMoodFilterOptions('');
    renderWeatherSelect('');
    renderWeatherFilterOptions('');
    renderPlaceFilterOptions('');

    elements.form.addEventListener('submit', handleSubmit);
    elements.amount.addEventListener('input', function () {
      setFieldError(elements.amount, elements.amountError, '');
    });
    elements.category.addEventListener('change', function () {
      setFieldError(elements.category, elements.categoryFieldError, '');
    });
    elements.date.addEventListener('change', function () {
      setFieldError(elements.date, elements.dateError, '');
    });
    elements.note.addEventListener('input', function () {
      setFieldError(elements.note, elements.noteError, '');
    });
    elements.place.addEventListener('input', function () {
      setFieldError(elements.place, elements.placeError, '');
    });
    elements.toastUndo.addEventListener('click', undoDelete);
    elements.bannerClose.addEventListener('click', function () {
      elements.banner.hidden = true;
    });

    elements.settingsOpen.addEventListener('click', openSettings);
    elements.settingsClose.addEventListener('click', closeSettings);
    elements.tabCategories.addEventListener('click', function () {
      switchSettingsTab('categories');
    });
    elements.tabBookkeepers.addEventListener('click', function () {
      switchSettingsTab('bookkeepers');
    });
    elements.tabSkins.addEventListener('click', function () {
      switchSettingsTab('skins');
    });
    elements.categoryAddForm.addEventListener('submit', handleAddCategory);
    elements.newCategory.addEventListener('input', function () {
      setCategoryAddError('');
    });
    elements.categoryList.addEventListener('click', handleCategoryListClick);
    elements.categoryList.addEventListener('keydown', handleCategoryListKeydown);
    elements.bookkeeperAddForm.addEventListener('submit', handleAddBookkeeper);
    elements.newBookkeeper.addEventListener('input', function () {
      setBookkeeperAddError('');
    });
    elements.bookkeeperList.addEventListener('click', handleBookkeeperListClick);
    elements.bookkeeperList.addEventListener('keydown', handleBookkeeperListKeydown);
    elements.settingsBackdrop.addEventListener('click', function (event) {
      if (event.target === elements.settingsBackdrop) {
        closeSettings();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !elements.settingsBackdrop.hidden) {
        closeSettings();
      }
    });

    elements.filterCategory.addEventListener('change', function () {
      state.filter = state.categories.indexOf(elements.filterCategory.value) >= 0 ? elements.filterCategory.value : '';
      elements.filterCategory.value = state.filter;
      renderList();
    });
    elements.filterBookkeeper.addEventListener('change', function () {
      var value = elements.filterBookkeeper.value;
      var valid =
        value === '' ||
        state.bookkeepers.indexOf(value) >= 0 ||
        (value === Core.BOOKKEEPER_FILTER_UNASSIGNED &&
          state.entries.some(function (entry) {
            return !entry || !entry.bookkeeper;
          }));
      state.filterBookkeeper = valid ? value : '';
      elements.filterBookkeeper.value = state.filterBookkeeper;
      renderList();
    });
    elements.filterMood.addEventListener('change', function () {
      var value = elements.filterMood.value;
      var valid =
        value === '' ||
        value === Core.MOOD_FILTER_UNRECORDED ||
        Core.normalizeMood(value) !== '';
      state.filterMood = valid ? value : '';
      elements.filterMood.value = state.filterMood;
      renderList();
    });
    elements.filterWeather.addEventListener('change', function () {
      var value = elements.filterWeather.value;
      var valid =
        value === '' ||
        value === Core.WEATHER_FILTER_UNRECORDED ||
        Core.normalizeWeather(value) !== '';
      state.filterWeather = valid ? value : '';
      elements.filterWeather.value = state.filterWeather;
      renderList();
    });
    elements.filterPlace.addEventListener('change', function () {
      var value = elements.filterPlace.value;
      var valid =
        value === '' ||
        value === Core.PLACE_FILTER_UNRECORDED ||
        Core.collectPlaces(state.entries).indexOf(value) >= 0;
      state.filterPlace = valid ? value : '';
      elements.filterPlace.value = state.filterPlace;
      renderList();
    });

    render();
  }

  init();
})();
