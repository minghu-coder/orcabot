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
    'not-positive': '金额必须大于 0。',
    'too-large': '金额过大，单笔不能超过 9,999,999,999.99 元。'
  };

  var UNDO_WINDOW_MS = 8000;

  var elements = {
    form: document.getElementById('entry-form'),
    amount: document.getElementById('amount'),
    amountError: document.getElementById('amount-error'),
    category: document.getElementById('category'),
    date: document.getElementById('date'),
    dateError: document.getElementById('date-error'),
    note: document.getElementById('note'),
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
    toastUndo: document.getElementById('toast-undo')
  };

  var state = {
    storage: null,
    entries: [],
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
    setFieldError(elements.date, elements.dateError, '');
  }

  function renderTotal() {
    var total = Core.totalCents(state.entries);
    elements.total.textContent = Core.formatCents(total);
    elements.totalCount.textContent = state.entries.length + ' 笔';
  }

  function renderList() {
    var fragment = document.createDocumentFragment();
    elements.list.textContent = '';

    state.entries.forEach(function (entry) {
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
    elements.listEmpty.hidden = state.entries.length > 0;
    elements.listCount.textContent = state.entries.length > 0 ? state.entries.length + ' 笔记录' : '';
  }

  function renderStats() {
    var summary = Core.summarizeByCategory(state.entries);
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
    state.entries = Core.insertEntryAt(state.entries, undo.entry, undo.index);
    persist();
    render();
    showToast('已恢复删除的记录', null);
  }

  function handleSubmit(event) {
    event.preventDefault();

    var validation = Core.validateDraft({
      amount: elements.amount.value,
      category: elements.category.value,
      date: elements.date.value,
      note: elements.note.value
    });

    clearFieldErrors();

    if (!validation.ok) {
      if (validation.errors.amount) {
        setFieldError(elements.amount, elements.amountError, AMOUNT_ERRORS[validation.errors.amount] || '金额无效。');
      }
      if (validation.errors.date) {
        setFieldError(elements.date, elements.dateError, '请选择有效日期。');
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

  function refreshStorageWarning(loaded) {
    if (!state.storage || loaded.issue === 'unavailable') {
      showBanner('当前浏览器无法使用本地存储，记录只在本次页面有效，刷新后会丢失。', 'error');
      return;
    }
    if (loaded.issue === 'corrupt') {
      showBanner('本地数据格式异常，已忽略损坏内容，从空账本开始。', 'error');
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

  function init() {
    elements.date.value = Core.todayString();
    state.storage = safeLocalStorage();

    var loaded = Core.loadEntries(state.storage, { today: elements.date.value });
    state.entries = loaded.entries;
    refreshStorageWarning(loaded);

    elements.form.addEventListener('submit', handleSubmit);
    elements.amount.addEventListener('input', function () {
      setFieldError(elements.amount, elements.amountError, '');
    });
    elements.date.addEventListener('change', function () {
      setFieldError(elements.date, elements.dateError, '');
    });
    elements.toastUndo.addEventListener('click', undoDelete);
    elements.bannerClose.addEventListener('click', function () {
      elements.banner.hidden = true;
    });

    render();
  }

  init();
})();
