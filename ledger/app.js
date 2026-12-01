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

  var UNDO_WINDOW_MS = 8000;

  var elements = {
    form: document.getElementById('entry-form'),
    amount: document.getElementById('amount'),
    amountError: document.getElementById('amount-error'),
    category: document.getElementById('category'),
    categoryFieldError: document.getElementById('category-field-error'),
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
    settingsOpen: document.getElementById('settings-open'),
    settingsBackdrop: document.getElementById('settings-backdrop'),
    settingsClose: document.getElementById('settings-close'),
    categoryAddForm: document.getElementById('category-add-form'),
    newCategory: document.getElementById('new-category'),
    categoryError: document.getElementById('category-error'),
    categoryList: document.getElementById('category-list')
  };

  var state = {
    storage: null,
    entries: [],
    categories: Core.DEFAULT_CATEGORIES.slice(),
    defaultCategory: Core.DEFAULT_CATEGORY,
    filter: '',
    editingCategory: null,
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
    setCategoryAddError('');
    renderCategoryList();
    elements.settingsBackdrop.hidden = false;
    elements.newCategory.focus();
  }

  function closeSettings() {
    if (elements.settingsBackdrop.hidden) {
      return;
    }
    elements.settingsBackdrop.hidden = true;
    state.editingCategory = null;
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

  function renderList() {
    var fragment = document.createDocumentFragment();
    elements.list.textContent = '';
    var visible = state.filter
      ? state.entries.filter(function (entry) {
          return entry.category === state.filter;
        })
      : state.entries;

    visible.forEach(function (entry) {
      var item = el('li', 'entry');
      item.dataset.id = entry.id;
      item.dataset.category = entry.category;
      item.dataset.amount = String(entry.amount);

      var dot = el('span', 'cat-dot cat-' + categorySlug(entry.category));

      var body = el('div', 'entry-body');
      var line = el('div', 'entry-line');
      line.appendChild(el('span', 'entry-category', entry.category));
      line.appendChild(el('span', 'entry-amount', '¥' + Core.formatCents(entry.amount)));

      var meta = el('div', 'entry-meta');
      meta.appendChild(el('span', 'entry-date', entry.date));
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
    elements.listEmpty.textContent = state.filter
      ? '「' + state.filter + '」下还没有记录。'
      : '还没有记录，先记一笔吧。';
    elements.listEmpty.hidden = visible.length > 0;
    elements.listCount.textContent =
      state.entries.length === 0
        ? ''
        : state.filter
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
    // 分类可能在撤销窗口内被改名或删除，恢复前按当前分类列表归一化。
    var restored = Core.normalizeEntryCategory(undo.entry, {
      categories: state.categories,
      defaultCategory: state.defaultCategory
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
        date: elements.date.value,
        note: elements.note.value
      },
      { categories: state.categories, defaultCategory: state.defaultCategory }
    );

    clearFieldErrors();

    if (!validation.ok) {
      if (validation.errors.amount) {
        setFieldError(elements.amount, elements.amountError, AMOUNT_ERRORS[validation.errors.amount] || '金额无效。');
      }
      if (validation.errors.category) {
        setFieldError(elements.category, elements.categoryFieldError, '请选择有效的分类。');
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

    state.entries.unshift(entry);
    persist();
    render();

    elements.amount.value = '';
    elements.note.value = '';
    clearFieldErrors();
    elements.amount.focus();
    showToast('已记一笔 ' + entry.category + ' ¥' + Core.formatCents(entry.amount), null);
  }

  function refreshStorageWarning(loaded, loadedCategories) {
    if (
      !state.storage ||
      loaded.issue === 'unavailable' ||
      loadedCategories.issue === 'unavailable'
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

  function init() {
    elements.date.value = Core.todayString();
    state.storage = safeLocalStorage();

    var loadedCategories = Core.loadCategories(state.storage);
    state.categories = loadedCategories.categories;
    state.defaultCategory = loadedCategories.defaultCategory;

    var loaded = Core.loadEntries(state.storage, {
      today: elements.date.value,
      categories: state.categories,
      defaultCategory: state.defaultCategory
    });
    state.entries = loaded.entries;
    refreshStorageWarning(loaded, loadedCategories);

    renderCategorySelect();
    renderFilterOptions('');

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
    elements.toastUndo.addEventListener('click', undoDelete);
    elements.bannerClose.addEventListener('click', function () {
      elements.banner.hidden = true;
    });

    elements.settingsOpen.addEventListener('click', openSettings);
    elements.settingsClose.addEventListener('click', closeSettings);
    elements.categoryAddForm.addEventListener('submit', handleAddCategory);
    elements.newCategory.addEventListener('input', function () {
      setCategoryAddError('');
    });
    elements.categoryList.addEventListener('click', handleCategoryListClick);
    elements.categoryList.addEventListener('keydown', handleCategoryListKeydown);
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

    render();
  }

  init();
})();
