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

  var AMOUNT_ERROR_KEYS = {
    'empty': 'error.amount.empty',
    'invalid': 'error.amount.invalid',
    'too-many-decimals': 'error.amount.too-many-decimals',
    'not-positive': 'error.amount.not-positive',
    'too-large': 'error.amount.too-large'
  };

  var CATEGORY_ERROR_KEYS = {
    'empty': 'error.category.empty',
    'invalid': 'error.category.invalid',
    'too-long': 'error.category.too-long',
    'too-many': 'error.category.too-many',
    'duplicate': 'error.category.duplicate',
    'missing': 'error.category.missing',
    'in-use': 'error.category.in-use',
    'last': 'error.category.last'
  };

  var BOOKKEEPER_ERROR_KEYS = {
    'empty': 'error.bookkeeper.empty',
    'invalid': 'error.bookkeeper.invalid',
    'too-long': 'error.bookkeeper.too-long',
    'too-many': 'error.bookkeeper.too-many',
    'duplicate': 'error.bookkeeper.duplicate',
    'reserved': 'error.bookkeeper.reserved',
    'missing': 'error.bookkeeper.missing',
    'in-use': 'error.bookkeeper.in-use',
    'last': 'error.bookkeeper.last'
  };

  var PLACE_ERROR_KEYS = {
    'empty': 'error.place.empty',
    'too-long': 'error.place.too-long',
    'reserved': 'error.place.reserved',
    'invalid': 'error.place.invalid'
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
    pointsBalance: document.getElementById('points-balance'),
    checkinStreak: document.getElementById('checkin-streak'),
    checkinButton: document.getElementById('checkin-button'),
    tasksOpen: document.getElementById('tasks-open'),
    tasksBackdrop: document.getElementById('tasks-backdrop'),
    tasksDialog: document.getElementById('tasks-dialog'),
    tasksClose: document.getElementById('tasks-close'),
    taskList: document.getElementById('task-list'),
    gardenOpen: document.getElementById('garden-open'),
    gardenBackdrop: document.getElementById('garden-backdrop'),
    gardenDialog: document.getElementById('garden-dialog'),
    gardenClose: document.getElementById('garden-close'),
    gardenSeeds: document.getElementById('garden-seeds'),
    gardenPlots: document.getElementById('garden-plots'),
    dungeonOpen: document.getElementById('dungeon-open'),
    dungeonBackdrop: document.getElementById('dungeon-backdrop'),
    dungeonDialog: document.getElementById('dungeon-dialog'),
    dungeonClose: document.getElementById('dungeon-close'),
    dungeonWheel: document.getElementById('dungeon-wheel'),
    dungeonSpin: document.getElementById('dungeon-spin'),
    dungeonResult: document.getElementById('dungeon-result'),
    dungeonCoins: document.getElementById('dungeon-coins'),
    settingsBackdrop: document.getElementById('settings-backdrop'),
    settingsClose: document.getElementById('settings-close'),
    settingsTitle: document.getElementById('settings-title'),
    settingsHint: document.getElementById('settings-hint'),
    tabCategories: document.getElementById('tab-categories'),
    tabBookkeepers: document.getElementById('tab-bookkeepers'),
    tabSkins: document.getElementById('tab-skins'),
    tabLang: document.getElementById('tab-lang'),
    categoryPanel: document.getElementById('category-panel'),
    bookkeeperPanel: document.getElementById('bookkeeper-panel'),
    skinPanel: document.getElementById('skin-panel'),
    langPanel: document.getElementById('lang-panel'),
    skinList: document.getElementById('skin-list'),
    langList: document.getElementById('lang-list'),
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
    pointsEvents: [],
    skin: Core.DEFAULT_SKIN,
    lang: Core.DEFAULT_LANG,
    filter: '',
    filterBookkeeper: '',
    filterMood: '',
    filterWeather: '',
    filterPlace: '',
    editingCategory: null,
    editingBookkeeper: null,
    settingsTab: 'categories',
    pendingUndo: null,
    toastTimer: null,
    gardenTimer: null,
    dungeonSpinning: false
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

  function msg(key, params) {
    return Core.t(state.lang, key, params);
  }

  function categoryErrorText(code) {
    return msg(CATEGORY_ERROR_KEYS[code] || 'error.category.generic', {
      max: code === 'too-many' ? Core.MAX_CATEGORY_COUNT : Core.MAX_CATEGORY_NAME_LENGTH
    });
  }

  function bookkeeperErrorText(code) {
    return msg(BOOKKEEPER_ERROR_KEYS[code] || 'error.bookkeeper.generic', {
      max: code === 'too-many' ? Core.MAX_BOOKKEEPER_COUNT : Core.MAX_BOOKKEEPER_NAME_LENGTH
    });
  }

  function placeErrorText(code) {
    return msg(PLACE_ERROR_KEYS[code] || 'error.place.invalid', { max: Core.MAX_PLACE_LENGTH });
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
      showBanner(msg('banner.entriesSaveFailed'), 'error');
    }
    return ok;
  }

  function persistCategories() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveCategories(state.storage, state.categories, state.defaultCategory);
    if (!ok) {
      showBanner(msg('banner.categoriesSaveFailed'), 'error');
    }
    return ok;
  }

  function persistBookkeepers() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveBookkeepers(state.storage, state.bookkeepers, state.defaultBookkeeper, state.avatars);
    if (!ok) {
      showBanner(msg('banner.bookkeepersSaveFailed'), 'error');
    }
    return ok;
  }

  function persistSkin() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveSkin(state.storage, state.skin);
    if (!ok) {
      showBanner(msg('banner.skinSaveFailed'), 'error');
    }
    return ok;
  }

  function persistPoints(events) {
    if (!state.storage) {
      return false;
    }
    var ok = Core.savePoints(state.storage, events);
    if (!ok) {
      showBanner(msg('banner.pointsSaveFailed'), 'error');
    }
    return ok;
  }

  function persistLang() {
    if (!state.storage) {
      return false;
    }
    var ok = Core.saveLang(state.storage, state.lang);
    if (!ok) {
      showBanner(msg('banner.langSaveFailed'), 'error');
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

  /**
   * 渲染皮肤卡片。拥有关系每次都从积分事件日志推导，不另存缓存；
   * 当前正在使用的皮肤一律视为已拥有，避免把已选好的皮肤当场锁回去。
   */
  function renderSkinList() {
    var owned = Core.ownedSkins(state.pointsEvents);
    elements.skinList.textContent = '';
    Core.SKINS.forEach(function (skin) {
      var active = skin.value === state.skin;
      var hasOwned = active || owned.indexOf(skin.value) !== -1;
      var locked = !hasOwned;

      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'skin-option';
      button.dataset.skinChoice = skin.value;
      button.classList.toggle('is-active', active);
      button.classList.toggle('is-owned', hasOwned && !active);
      button.classList.toggle('is-locked', locked);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');

      var swatch = el('span', 'skin-swatch');
      [skin.preview.bg, skin.preview.panel, skin.preview.accent].forEach(function (color) {
        var dot = el('span');
        dot.style.background = color;
        swatch.appendChild(dot);
      });
      button.appendChild(swatch);

      var name = el('span', 'skin-option-name', msg('skin.' + skin.value + '.label'));
      if (hasOwned) {
        name.appendChild(
          el('span', 'skin-option-state', msg(active ? 'common.inUse' : 'shop.owned'))
        );
      }
      button.appendChild(name);
      button.appendChild(el('span', 'skin-option-desc', msg('skin.' + skin.value + '.description')));
      if (locked) {
        button.appendChild(el('span', 'skin-option-price', msg('shop.locked', { price: skin.price })));
      }

      button.addEventListener('click', function () {
        chooseSkin(skin.value);
      });
      elements.skinList.appendChild(button);
    });
  }

  /**
   * 皮肤卡片点击：已拥有或免费的皮肤直接切换，未拥有的先扣积分兑换再切换。
   * 兑换写入失败时不改内存状态，横幅提示由 persistPoints 负责。
   */
  function chooseSkin(value) {
    var normalized = Core.normalizeSkin(value);
    if (normalized === '' || normalized === state.skin) {
      return;
    }
    var info = Core.skinInfo(normalized);
    if (info.price <= 0 || Core.ownedSkins(state.pointsEvents).indexOf(normalized) !== -1) {
      selectSkin(normalized);
      return;
    }
    var result = Core.redeemSkin(state.pointsEvents, normalized, new Date().toISOString());
    if (result.status === 'insufficient') {
      showToast(msg('toast.pointsInsufficient', { price: info.price }), null);
      return;
    }
    if (result.status === 'owned') {
      selectSkin(normalized);
      return;
    }
    if (result.status !== 'ok' || !persistPoints(result.events)) {
      return;
    }
    state.pointsEvents = result.events;
    applySkin(normalized);
    persistSkin();
    renderPoints();
    showToast(msg('toast.skinUnlocked', { name: msg('skin.' + normalized + '.label') }), null);
  }

  function selectSkin(value) {
    var normalized = Core.normalizeSkin(value);
    if (normalized === '' || normalized === state.skin) {
      return;
    }
    applySkin(normalized);
    persistSkin();
    showToast(msg('toast.skinChanged', { name: msg('skin.' + normalized + '.label') }), null);
  }

  function renderPoints() {
    var today = Core.todayString();
    var checked = Core.isCheckedIn(state.pointsEvents, today);
    var streak = Core.checkInStreak(state.pointsEvents, today);
    elements.pointsBalance.textContent = String(Core.pointsBalance(state.pointsEvents));
    elements.checkinButton.disabled = checked;
    elements.checkinButton.textContent = checked
      ? msg('checkin.done')
      : msg('checkin.button', { points: Core.CHECKIN_POINTS });
    elements.checkinStreak.textContent = streak > 0 ? msg('points.streak', { days: streak }) : '';
    renderTaskList();
    if (!elements.gardenBackdrop.hidden) {
      renderGarden();
    }
    if (!elements.dungeonBackdrop.hidden) {
      renderDungeon();
    }
  }

  function handleCheckIn() {
    var result = Core.checkIn(state.pointsEvents, Core.todayString(), new Date().toISOString());
    if (result.status === 'done') {
      renderPoints();
      showToast(msg('toast.checkInDone'), null);
      return;
    }
    if (result.status !== 'ok') {
      return;
    }
    if (!persistPoints(result.events)) {
      return;
    }
    state.pointsEvents = result.events;
    renderPoints();
    showToast(msg('toast.checkIn', { points: Core.CHECKIN_POINTS }), null);
  }

  function renderTaskList() {
    var tasks = Core.taskStatus(state.entries, state.categories, state.pointsEvents);
    elements.taskList.textContent = '';
    tasks.forEach(function (task) {
      var item = el('li', 'task-item');
      item.dataset.taskId = task.id;
      item.classList.toggle('is-complete', task.complete);
      item.classList.toggle('is-claimed', task.claimed);

      var header = el('div', 'task-item-header');
      header.appendChild(el('span', 'task-name', msg('task.' + task.id + '.name')));
      header.appendChild(el('span', 'task-reward', msg('tasks.reward', { points: task.reward })));
      item.appendChild(header);
      item.appendChild(el('p', 'task-desc', msg('task.' + task.id + '.description')));

      var progress = el('div', 'task-progress-row');
      var track = el('div', 'task-progress-track');
      var fill = el('div', 'task-progress-fill');
      var ratio =
        task.target > 0 ? Math.min(100, Math.round((task.current / task.target) * 100)) : 0;
      fill.style.width = ratio + '%';
      track.appendChild(fill);
      progress.appendChild(track);
      progress.appendChild(
        el(
          'span',
          'task-progress',
          msg('tasks.progress', {
            current: Math.min(task.current, task.target),
            target: task.target
          })
        )
      );
      item.appendChild(progress);

      var foot = el('div', 'task-foot');
      var statusKey = task.claimed
        ? 'tasks.status.claimed'
        : task.complete
          ? 'tasks.status.claimable'
          : 'tasks.status.active';
      var status = el('span', 'task-status', msg(statusKey));
      status.classList.toggle('is-claimable', task.complete && !task.claimed);
      foot.appendChild(status);
      if (task.complete && !task.claimed) {
        var button = el('button', 'btn-claim', msg('tasks.claim', { points: task.reward }));
        button.type = 'button';
        button.dataset.action = 'claim';
        button.dataset.taskId = task.id;
        foot.appendChild(button);
      }
      item.appendChild(foot);
      elements.taskList.appendChild(item);
    });
  }

  function claimTask(taskId) {
    var result = Core.claimTask(
      state.entries,
      state.categories,
      state.pointsEvents,
      taskId,
      new Date().toISOString()
    );
    if (result.status !== 'ok') {
      renderTaskList();
      return;
    }
    if (!persistPoints(result.events)) {
      return;
    }
    state.pointsEvents = result.events;
    renderPoints();
    var task = Core.taskInfo(taskId);
    showToast(
      msg('tasks.claimedToast', {
        name: msg('task.' + taskId + '.name'),
        points: task.reward
      }),
      null
    );
  }

  function handleTaskListClick(event) {
    var button = event.target.closest ? event.target.closest('button[data-action="claim"]') : null;
    if (!button) {
      return;
    }
    claimTask(button.dataset.taskId);
  }

  function openTasks() {
    renderTaskList();
    elements.tasksBackdrop.hidden = false;
    elements.tasksDialog.focus();
  }

  function closeTasks() {
    if (elements.tasksBackdrop.hidden) {
      return;
    }
    elements.tasksBackdrop.hidden = true;
    elements.tasksOpen.focus();
  }

  function gardenTime(ms) {
    var total = Math.max(0, Math.ceil(ms / 1000));
    var minutes = Math.floor(total / 60);
    var seconds = total % 60;
    return minutes > 0
      ? msg('garden.time', { minutes: minutes, seconds: seconds })
      : msg('garden.timeSeconds', { seconds: seconds });
  }

  function renderGarden() {
    elements.gardenSeeds.textContent = '';
    Core.SEEDS.forEach(function (seed) {
      var card = el('div', 'seed-card');
      card.dataset.seed = seed.id;
      var head = el('div', 'seed-head');
      head.appendChild(el('span', 'seed-name', msg('seed.' + seed.id + '.name')));
      head.appendChild(el('span', 'seed-price', msg('garden.price', { price: seed.price })));
      card.appendChild(head);
      card.appendChild(el('span', 'seed-meta', gardenTime(seed.growMs)));
      card.appendChild(el('span', 'seed-reward', msg('garden.reward', { points: seed.reward })));
      var button = el('button', 'btn-plant', msg('garden.plant'));
      button.type = 'button';
      button.dataset.action = 'plant';
      button.dataset.seed = seed.id;
      card.appendChild(button);
      elements.gardenSeeds.appendChild(card);
    });

    var view = Core.gardenState(state.pointsEvents, new Date());
    elements.gardenPlots.textContent = '';
    view.plots.forEach(function (plot) {
      var cell = el('div', 'garden-plot');
      cell.dataset.plot = String(plot.index);
      if (!plot.plant) {
        cell.classList.add('is-empty');
        cell.appendChild(el('span', 'plot-label', msg('garden.emptyPlot')));
      } else {
        var seed = Core.seedInfo(plot.plant.seed);
        cell.dataset.seed = plot.plant.seed;
        cell.appendChild(el('span', 'plot-seed', msg('seed.' + seed.id + '.name')));
        if (plot.plant.mature) {
          cell.classList.add('is-ready');
          cell.appendChild(el('span', 'plot-status', msg('garden.ready')));
          var harvest = el('button', 'btn-harvest', msg('garden.harvest'));
          harvest.type = 'button';
          harvest.dataset.action = 'harvest';
          harvest.dataset.plot = String(plot.index);
          cell.appendChild(harvest);
        } else {
          cell.classList.add('is-growing');
          cell.appendChild(
            el(
              'span',
              'plot-status',
              msg('garden.remaining', { time: gardenTime(plot.plant.remainingMs) })
            )
          );
          var track = el('div', 'plot-progress-track');
          var fill = el('div', 'plot-progress-fill');
          fill.style.width = Math.round(plot.plant.progress * 100) + '%';
          track.appendChild(fill);
          cell.appendChild(track);
        }
      }
      elements.gardenPlots.appendChild(cell);
    });
  }

  function plantSeed(seedId) {
    var seed = Core.seedInfo(seedId);
    var empty = Core.gardenState(state.pointsEvents, new Date()).plots.filter(function (plot) {
      return !plot.plant;
    })[0];
    if (!empty) {
      showToast(msg('garden.occupied'), null);
      return;
    }
    var result = Core.plantSeed(state.pointsEvents, seedId, empty.index, new Date());
    if (result.status === 'insufficient') {
      showToast(
        msg('garden.insufficient', {
          name: msg('seed.' + seedId + '.name'),
          price: seed.price
        }),
        null
      );
      return;
    }
    if (result.status === 'occupied') {
      showToast(msg('garden.occupied'), null);
      return;
    }
    if (result.status !== 'ok' || !persistPoints(result.events)) {
      return;
    }
    state.pointsEvents = result.events;
    renderPoints();
    showToast(msg('garden.planted', { name: msg('seed.' + seedId + '.name') }), null);
  }

  function harvestPlot(plot) {
    var result = Core.harvestSeed(state.pointsEvents, plot, new Date());
    if (result.status === 'growing') {
      showToast(msg('garden.growing'), null);
      return;
    }
    if (result.status === 'empty') {
      showToast(msg('garden.empty'), null);
      return;
    }
    if (result.status !== 'ok' || !persistPoints(result.events)) {
      return;
    }
    var seed = Core.seedInfo(result.event.seed);
    state.pointsEvents = result.events;
    renderPoints();
    showToast(
      msg('garden.harvested', { name: msg('seed.' + seed.id + '.name'), points: seed.reward }),
      null
    );
  }

  function handleGardenClick(event) {
    var button = event.target.closest ? event.target.closest('button[data-action]') : null;
    if (!button) {
      return;
    }
    if (button.dataset.action === 'plant') {
      plantSeed(button.dataset.seed);
    } else if (button.dataset.action === 'harvest') {
      harvestPlot(Number(button.dataset.plot));
    }
  }

  function openGarden() {
    renderGarden();
    elements.gardenBackdrop.hidden = false;
    elements.gardenDialog.focus();
    if (state.gardenTimer) {
      clearInterval(state.gardenTimer);
    }
    state.gardenTimer = setInterval(renderGarden, 1000);
  }

  function closeGarden() {
    if (elements.gardenBackdrop.hidden) {
      return;
    }
    elements.gardenBackdrop.hidden = true;
    if (state.gardenTimer) {
      clearInterval(state.gardenTimer);
      state.gardenTimer = null;
    }
    elements.gardenOpen.focus();
  }

  function dungeonPrizeText(segment) {
    if (segment.points > 0) {
      return msg('segment.points', { points: segment.points });
    }
    return msg(segment.coins === 1 ? 'segment.coin' : 'segment.coins', { coins: segment.coins });
  }

  /**
   * 轮盘扇区只建一次；标签文字与中奖标记由 renderDungeon 按当前语言与当天结果更新。
   * 扇区从顶部起顺时针排列，第 i 个扇区中点角度为 i * 60 + 30 度。
   */
  function buildDungeonWheel() {
    elements.dungeonWheel.textContent = '';
    Core.DUNGEON_WHEEL.forEach(function (segment, index) {
      var angle = ((index * 60 + 30) * Math.PI) / 180;
      var node = el('div', 'wheel-segment');
      node.dataset.segment = segment.id;
      node.dataset.points = String(segment.points);
      node.dataset.coins = String(segment.coins);
      node.dataset.winning = 'false';
      node.style.left = (50 + Math.sin(angle) * 33).toFixed(2) + '%';
      node.style.top = (50 - Math.cos(angle) * 33).toFixed(2) + '%';
      node.appendChild(el('span', 'wheel-segment-label', dungeonPrizeText(segment)));
      elements.dungeonWheel.appendChild(node);
    });
  }

  function renderDungeon() {
    var event = Core.dungeonEventFor(state.pointsEvents, Core.todayString());
    var segment = event ? Core.dungeonSegment(event.segment) : null;
    var segmentIndex = segment ? Core.DUNGEON_WHEEL.indexOf(segment) : -1;

    elements.dungeonCoins.textContent = String(Core.coinBalance(state.pointsEvents));

    var nodes = elements.dungeonWheel.querySelectorAll('.wheel-segment');
    for (var i = 0; i < nodes.length; i++) {
      var nodeSegment = Core.dungeonSegment(nodes[i].dataset.segment);
      var label = nodes[i].querySelector('.wheel-segment-label');
      if (nodeSegment && label) {
        label.textContent = dungeonPrizeText(nodeSegment);
      }
      nodes[i].dataset.winning =
        nodeSegment && segment && nodeSegment.id === segment.id ? 'true' : 'false';
    }

    elements.dungeonSpin.disabled = !!segment;
    elements.dungeonSpin.textContent = segment ? msg('dungeon.spun') : msg('dungeon.spin');
    elements.dungeonResult.textContent = segment
      ? msg('dungeon.result', { prize: dungeonPrizeText(segment) })
      : '';

    var rotation = segmentIndex >= 0 ? 360 * 5 - (segmentIndex * 60 + 30) : 0;
    if (state.dungeonSpinning) {
      elements.dungeonWheel.style.transition = '';
      elements.dungeonWheel.style.transform = 'rotate(' + rotation + 'deg)';
    } else {
      elements.dungeonWheel.style.transition = 'none';
      elements.dungeonWheel.style.transform = 'rotate(' + rotation + 'deg)';
      void elements.dungeonWheel.offsetWidth;
      elements.dungeonWheel.style.transition = '';
    }
    state.dungeonSpinning = false;
  }

  function handleDungeonSpin() {
    var result = Core.spinDungeonWheel(
      state.pointsEvents,
      Core.todayString(),
      new Date().toISOString()
    );
    if (result.status === 'done') {
      renderPoints();
      showToast(msg('dungeon.done'), null);
      return;
    }
    if (result.status !== 'ok' || !persistPoints(result.events)) {
      return;
    }
    state.dungeonSpinning = true;
    state.pointsEvents = result.events;
    renderPoints();
    showToast(msg('dungeon.won', { prize: dungeonPrizeText(Core.dungeonSegment(result.event.segment)) }), null);
  }

  function openDungeon() {
    renderDungeon();
    elements.dungeonBackdrop.hidden = false;
    elements.dungeonDialog.focus();
  }

  function closeDungeon() {
    if (elements.dungeonBackdrop.hidden) {
      return;
    }
    elements.dungeonBackdrop.hidden = true;
    elements.dungeonOpen.focus();
  }

  function renderLangList() {
    elements.langList.textContent = '';
    Core.LANGS.forEach(function (lang) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'skin-option lang-option';
      button.dataset.langChoice = lang.value;
      var active = lang.value === state.lang;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');

      button.appendChild(el('span', 'lang-code', lang.value.toUpperCase()));

      var name = el('span', 'skin-option-name', lang.label);
      name.appendChild(el('span', 'skin-option-state', msg('common.inUse')));
      button.appendChild(name);
      button.appendChild(el('span', 'skin-option-desc', msg('lang.' + lang.value + '.description')));

      button.addEventListener('click', function () {
        selectLang(lang.value);
      });
      elements.langList.appendChild(button);
    });
  }

  function selectLang(value) {
    var normalized = Core.normalizeLang(value);
    if (normalized === '' || normalized === state.lang) {
      return;
    }
    applyLang(normalized);
    renderAll();
    persistLang();
    showToast(msg('toast.langChanged', { name: Core.langInfo(normalized).label }), null);
  }

  function applyLang(raw) {
    var info = Core.langInfo(raw);
    state.lang = info.value;
    document.documentElement.lang = info.bcp47;
    applyI18n(info.value);
    return state.lang;
  }

  function renderAll() {
    renderCategoryList();
    renderBookkeeperList();
    renderSkinList();
    renderLangList();
    renderPoints();
    renderCategorySelect();
    renderFilterOptions();
    renderBookkeeperSelect();
    renderBookkeeperFilterOptions();
    renderMoodSelect();
    renderMoodFilterOptions();
    renderWeatherSelect();
    renderWeatherFilterOptions();
    renderPlaceFilterOptions();
    render();
    if (!elements.settingsBackdrop.hidden) {
      switchSettingsTab(state.settingsTab, { moveFocus: false });
    }
  }

  function applyI18n(lang) {
    var texts = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < texts.length; i++) {
      texts[i].textContent = Core.t(lang, texts[i].getAttribute('data-i18n'));
    }
    var placeholders = document.querySelectorAll('[data-i18n-placeholder]');
    for (var j = 0; j < placeholders.length; j++) {
      placeholders[j].setAttribute(
        'placeholder',
        Core.t(lang, placeholders[j].getAttribute('data-i18n-placeholder'))
      );
    }
    var labels = document.querySelectorAll('[data-i18n-aria-label]');
    for (var k = 0; k < labels.length; k++) {
      labels[k].setAttribute('aria-label', Core.t(lang, labels[k].getAttribute('data-i18n-aria-label')));
    }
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
        input.setAttribute('aria-label', msg('category.renameLabel', { name: name }));
        main.appendChild(input);
      } else {
        main.appendChild(el('span', 'category-name', name));
      }

      if (name === state.defaultCategory) {
        main.appendChild(el('span', 'category-badge', msg('category.default')));
      }
      main.appendChild(el('span', 'category-usage', msg('category.usage', { count: counts[name] || 0 })));

      var actions = el('div', 'category-row-actions');
      if (state.editingCategory === name) {
        actions.appendChild(categoryButton('save', msg('action.save'), 'category-save'));
        actions.appendChild(categoryButton('cancel', msg('action.cancel'), 'category-cancel'));
      } else {
        actions.appendChild(categoryButton('rename', msg('action.rename'), 'category-rename'));
        actions.appendChild(categoryButton('delete', msg('action.delete'), 'category-delete'));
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
    renderLangList();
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
      setCategoryAddError(categoryErrorText(result.error));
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
    showToast(msg('toast.categoryAdded', { name: result.name }), null);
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
      showCategoryRowError(name, categoryErrorText(result.error));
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
    showToast(msg('toast.renamed', { from: previous, to: nextName }), null);
  }

  function deleteCategory(name) {
    var result = Core.removeCategory(state.categories, name, state.entries);
    if (!result.ok) {
      var message =
        result.error === 'in-use'
          ? msg('error.category.in-use-count', { name: name, count: result.usage })
          : categoryErrorText(result.error);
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
    showToast(msg('toast.categoryDeleted', { name: name }), null);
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
    select.setAttribute('aria-label', msg('bookkeeper.avatarLabel', { name: name }));
    Core.AVATARS.forEach(function (avatar) {
      var option = document.createElement('option');
      option.value = avatar.value;
      option.textContent = avatar.emoji + ' ' + msg('avatar.' + avatar.value);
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
        input.setAttribute('aria-label', msg('bookkeeper.renameLabel', { name: name }));
        main.appendChild(input);
      } else {
        main.appendChild(el('span', 'category-name', name));
      }

      if (name === state.defaultBookkeeper) {
        main.appendChild(el('span', 'category-badge', msg('category.default')));
      }
      main.appendChild(el('span', 'category-usage', msg('category.usage', { count: counts[name] || 0 })));
      main.appendChild(renderBookkeeperAvatarSelect(name));

      var actions = el('div', 'category-row-actions');
      if (state.editingBookkeeper === name) {
        actions.appendChild(categoryButton('save', msg('action.save'), 'category-save'));
        actions.appendChild(categoryButton('cancel', msg('action.cancel'), 'category-cancel'));
      } else {
        actions.appendChild(categoryButton('rename', msg('action.rename'), 'category-rename'));
        actions.appendChild(categoryButton('delete', msg('action.delete'), 'category-delete'));
      }

      var error = el('p', 'field-error category-row-error');
      error.hidden = true;

      row.appendChild(main);
      row.appendChild(actions);
      row.appendChild(error);
      elements.bookkeeperList.appendChild(row);
    });
  }

  function switchSettingsTab(tab, options) {
    state.settingsTab =
      tab === 'bookkeepers' || tab === 'skins' || tab === 'lang' ? tab : 'categories';
    var showCategories = state.settingsTab === 'categories';
    var showBookkeepers = state.settingsTab === 'bookkeepers';
    var showSkins = state.settingsTab === 'skins';
    var showLang = state.settingsTab === 'lang';

    elements.tabCategories.classList.toggle('is-active', showCategories);
    elements.tabBookkeepers.classList.toggle('is-active', showBookkeepers);
    elements.tabSkins.classList.toggle('is-active', showSkins);
    elements.tabLang.classList.toggle('is-active', showLang);
    elements.tabCategories.setAttribute('aria-selected', showCategories ? 'true' : 'false');
    elements.tabBookkeepers.setAttribute('aria-selected', showBookkeepers ? 'true' : 'false');
    elements.tabSkins.setAttribute('aria-selected', showSkins ? 'true' : 'false');
    elements.tabLang.setAttribute('aria-selected', showLang ? 'true' : 'false');
    elements.categoryPanel.hidden = !showCategories;
    elements.bookkeeperPanel.hidden = !showBookkeepers;
    elements.skinPanel.hidden = !showSkins;
    elements.langPanel.hidden = !showLang;

    if (showBookkeepers) {
      elements.settingsTitle.textContent = msg('settings.bookkeepersTitle');
      elements.settingsHint.textContent = msg('settings.bookkeepersHint');
      if (!options || options.moveFocus !== false) {
        elements.newBookkeeper.focus();
      }
    } else if (showSkins) {
      elements.settingsTitle.textContent = msg('settings.skinsTitle');
      elements.settingsHint.textContent = msg('settings.skinsHint');
      renderSkinList();
    } else if (showLang) {
      elements.settingsTitle.textContent = msg('settings.langTitle');
      elements.settingsHint.textContent = msg('settings.langHint');
      renderLangList();
    } else {
      elements.settingsTitle.textContent = msg('settings.categoriesTitle');
      elements.settingsHint.textContent = msg('settings.categoriesHint');
      if (!options || options.moveFocus !== false) {
        elements.newCategory.focus();
      }
    }
  }

  function handleAddBookkeeper(event) {
    event.preventDefault();

    var result = Core.addBookkeeper(state.bookkeepers, elements.newBookkeeper.value);
    if (!result.ok) {
      setBookkeeperAddError(bookkeeperErrorText(result.error));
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
    showToast(msg('toast.bookkeeperAdded', { name: result.name }), null);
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
      showBookkeeperRowError(name, bookkeeperErrorText(result.error));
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
    showToast(msg('toast.renamed', { from: previous, to: nextName }), null);
  }

  function deleteBookkeeper(name) {
    var result = Core.removeBookkeeper(state.bookkeepers, name, state.entries);
    if (!result.ok) {
      var message =
        result.error === 'in-use'
          ? msg('error.bookkeeper.in-use-count', { name: name, count: result.usage })
          : bookkeeperErrorText(result.error);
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
    showToast(msg('toast.bookkeeperDeleted', { name: name }), null);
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
    elements.totalCount.textContent = msg('total.count', { count: state.entries.length });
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
    all.textContent = msg('filter.allCategories');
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
    all.textContent = msg('filter.allBookkeepers');
    fragment.appendChild(all);
    if (hasUnassigned) {
      var unassigned = document.createElement('option');
      unassigned.value = Core.BOOKKEEPER_FILTER_UNASSIGNED;
      unassigned.textContent = msg('bookkeeper.unassigned');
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
    none.textContent = msg('common.unrecorded');
    fragment.appendChild(none);
    Core.MOODS.forEach(function (mood) {
      var option = document.createElement('option');
      option.value = mood.value;
      option.textContent = Core.moodLabel(mood.value, state.lang);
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
    all.textContent = msg('filter.allMoods');
    fragment.appendChild(all);
    var unrecorded = document.createElement('option');
    unrecorded.value = Core.MOOD_FILTER_UNRECORDED;
    unrecorded.textContent = msg('common.unrecorded');
    fragment.appendChild(unrecorded);
    Core.MOODS.forEach(function (mood) {
      var option = document.createElement('option');
      option.value = mood.value;
      option.textContent = Core.moodLabel(mood.value, state.lang);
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
    none.textContent = msg('common.unrecorded');
    fragment.appendChild(none);
    Core.WEATHERS.forEach(function (weather) {
      var option = document.createElement('option');
      option.value = weather.value;
      option.textContent = Core.weatherLabel(weather.value, state.lang);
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
    all.textContent = msg('filter.allWeathers');
    fragment.appendChild(all);
    var unrecorded = document.createElement('option');
    unrecorded.value = Core.WEATHER_FILTER_UNRECORDED;
    unrecorded.textContent = msg('common.unrecorded');
    fragment.appendChild(unrecorded);
    Core.WEATHERS.forEach(function (weather) {
      var option = document.createElement('option');
      option.value = weather.value;
      option.textContent = Core.weatherLabel(weather.value, state.lang);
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
    all.textContent = msg('filter.allPlaces');
    fragment.appendChild(all);
    var unrecorded = document.createElement('option');
    unrecorded.value = Core.PLACE_FILTER_UNRECORDED;
    unrecorded.textContent = msg('common.unrecorded');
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
      meta.appendChild(
        el(
          'span',
          'entry-bookkeeper',
          entry.bookkeeper ? msg('bookkeeper.prefix', { name: entry.bookkeeper }) : msg('bookkeeper.unassigned')
        )
      );
      meta.appendChild(el('span', 'entry-mood', Core.moodLabel(entry.mood, state.lang)));
      meta.appendChild(el('span', 'entry-weather', Core.weatherLabel(entry.weather, state.lang)));
      meta.appendChild(el('span', 'entry-place', Core.placeLabel(entry.place, state.lang)));
      meta.appendChild(el('span', 'entry-note', entry.note || msg('entry.noNote')));

      body.appendChild(line);
      body.appendChild(meta);

      var remove = el('button', 'entry-delete', msg('action.delete'));
      remove.type = 'button';
      remove.dataset.action = 'delete';
      remove.setAttribute(
        'aria-label',
        msg('entry.deleteLabel', {
          category: entry.category,
          date: entry.date,
          amount: '¥' + Core.formatCents(entry.amount)
        })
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
      elements.listEmpty.textContent = msg('list.emptyMultiFilter');
    } else if (state.filter) {
      elements.listEmpty.textContent = msg('list.emptyFiltered', { name: state.filter });
    } else if (state.filterBookkeeper) {
      var bookkeeperFilterLabel =
        state.filterBookkeeper === Core.BOOKKEEPER_FILTER_UNASSIGNED
          ? msg('bookkeeper.unassigned')
          : state.filterBookkeeper;
      elements.listEmpty.textContent = msg('list.emptyFiltered', { name: bookkeeperFilterLabel });
    } else if (state.filterMood) {
      elements.listEmpty.textContent = msg('list.emptyFiltered', {
        name: Core.moodLabel(state.filterMood, state.lang)
      });
    } else if (state.filterWeather) {
      elements.listEmpty.textContent = msg('list.emptyFiltered', {
        name: Core.weatherLabel(state.filterWeather, state.lang)
      });
    } else if (state.filterPlace) {
      var placeFilterLabel =
        state.filterPlace === Core.PLACE_FILTER_UNRECORDED
          ? msg('common.unrecorded')
          : state.filterPlace;
      elements.listEmpty.textContent = msg('list.emptyFiltered', { name: placeFilterLabel });
    } else {
      elements.listEmpty.textContent = msg('list.empty');
    }
    elements.listEmpty.hidden = visible.length > 0;
    elements.listCount.textContent =
      state.entries.length === 0
        ? ''
        : filterActive
          ? msg('list.countFiltered', { shown: visible.length, total: state.entries.length })
          : msg('list.count', { count: state.entries.length });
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
      meta.appendChild(el('span', '', msg('total.count', { count: row.count })));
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
    renderTaskList();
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
      msg('entry.deleted', {
        category: result.removed.category,
        amount: '¥' + Core.formatCents(result.removed.amount)
      }),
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
    showToast(msg('entry.restored'), null);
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
        setFieldError(
          elements.amount,
          elements.amountError,
          msg(AMOUNT_ERROR_KEYS[validation.errors.amount] || 'error.amount.generic')
        );
      }
      if (validation.errors.category) {
        setFieldError(elements.category, elements.categoryFieldError, msg('error.category.choose'));
      }
      if (validation.errors.bookkeeper) {
        setFieldError(elements.bookkeeper, elements.bookkeeperFieldError, msg('error.bookkeeper.choose'));
      }
      if (validation.errors.place) {
        var placeErrorMessage =
          validation.errors.place === 'reserved'
            ? msg('error.place.reserved', { label: Core.UNRECORDED_PLACE_LABEL })
            : placeErrorText(validation.errors.place);
        // 内部筛选值与展示标签都是保留名，分别给出更准确的提示。
        if (
          validation.errors.place === 'reserved' &&
          Core.placeKey(elements.place.value) === Core.placeKey(Core.PLACE_FILTER_UNRECORDED)
        ) {
          placeErrorMessage = msg('error.place.reservedInternal', { value: Core.PLACE_FILTER_UNRECORDED });
        }
        setFieldError(elements.place, elements.placeError, placeErrorMessage);
      }
      if (validation.errors.date) {
        setFieldError(elements.date, elements.dateError, msg('error.date.invalid'));
      }
      if (validation.errors.note) {
        setFieldError(
          elements.note,
          elements.noteError,
          msg('error.note.too-long', { max: Core.MAX_NOTE_LENGTH })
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
    showToast(
      msg('entry.added', { category: entry.category, amount: '¥' + Core.formatCents(entry.amount) }),
      null
    );
  }

  function refreshStorageWarning(loaded, loadedCategories, loadedBookkeepers, loadedSkin, loadedLang, loadedPoints) {
    if (
      !state.storage ||
      loaded.issue === 'unavailable' ||
      loadedCategories.issue === 'unavailable' ||
      loadedBookkeepers.issue === 'unavailable' ||
      loadedSkin.issue === 'unavailable' ||
      loadedLang.issue === 'unavailable' ||
      loadedPoints.issue === 'unavailable'
    ) {
      showBanner(msg('banner.storageUnavailable'), 'error');
      return;
    }
    if (loaded.issue === 'corrupt') {
      showBanner(msg('banner.entriesCorrupt'), 'error');
      return;
    }
    if (loadedCategories.issue === 'corrupt' || loadedCategories.issue === 'invalid') {
      showBanner(msg('banner.categoriesUnreadable'), 'error');
      return;
    }
    if (loadedBookkeepers.issue === 'corrupt' || loadedBookkeepers.issue === 'invalid') {
      showBanner(msg('banner.bookkeepersUnreadable'), 'error');
      return;
    }
    if (loadedSkin.issue === 'corrupt' || loadedSkin.issue === 'invalid') {
      showBanner(msg('banner.skinUnreadable'), 'error');
      return;
    }
    if (loadedLang.issue === 'corrupt' || loadedLang.issue === 'invalid') {
      showBanner(msg('banner.langUnreadable'), 'error');
      return;
    }
    if (loadedPoints.issue === 'corrupt' || loadedPoints.issue === 'invalid') {
      showBanner(msg('banner.pointsUnreadable'), 'error');
      return;
    }
    if (loaded.issue === 'repaired') {
      var parts = [];
      if (loaded.repaired > 0) {
        parts.push(msg('banner.repairedFields', { count: loaded.repaired }));
      }
      if (loaded.dropped > 0) {
        parts.push(msg('banner.repairedDropped', { count: loaded.dropped }));
      }
      showBanner(msg('banner.repaired', { details: parts.join(msg('common.listSeparator')) }));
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

    var loadedLang = Core.loadLang(state.storage);
    applyLang(loadedLang.lang);

    var loadedPoints = Core.loadPoints(state.storage);
    state.pointsEvents = loadedPoints.events;

    buildDungeonWheel();
    renderAll();
    refreshStorageWarning(loaded, loadedCategories, loadedBookkeepers, loadedSkin, loadedLang, loadedPoints);

    elements.checkinButton.addEventListener('click', handleCheckIn);
    elements.tasksOpen.addEventListener('click', openTasks);
    elements.tasksClose.addEventListener('click', closeTasks);
    elements.taskList.addEventListener('click', handleTaskListClick);
    elements.tasksBackdrop.addEventListener('click', function (event) {
      if (event.target === elements.tasksBackdrop) {
        closeTasks();
      }
    });
    elements.gardenOpen.addEventListener('click', openGarden);
    elements.gardenClose.addEventListener('click', closeGarden);
    elements.gardenSeeds.addEventListener('click', handleGardenClick);
    elements.gardenPlots.addEventListener('click', handleGardenClick);
    elements.gardenBackdrop.addEventListener('click', function (event) {
      if (event.target === elements.gardenBackdrop) {
        closeGarden();
      }
    });
    elements.dungeonOpen.addEventListener('click', openDungeon);
    elements.dungeonClose.addEventListener('click', closeDungeon);
    elements.dungeonSpin.addEventListener('click', handleDungeonSpin);
    elements.dungeonBackdrop.addEventListener('click', function (event) {
      if (event.target === elements.dungeonBackdrop) {
        closeDungeon();
      }
    });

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
    elements.tabLang.addEventListener('click', function () {
      switchSettingsTab('lang');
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
      if (event.key !== 'Escape') {
        return;
      }
      if (!elements.dungeonBackdrop.hidden) {
        closeDungeon();
      } else if (!elements.gardenBackdrop.hidden) {
        closeGarden();
      } else if (!elements.tasksBackdrop.hidden) {
        closeTasks();
      } else if (!elements.settingsBackdrop.hidden) {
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
