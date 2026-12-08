#!/usr/bin/env node
/**
 * 无头 Chrome 端到端测试。
 *
 * 用法：node ledger/tests/browser-e2e.mjs
 *
 * 直接通过 Chrome DevTools Protocol 驱动真实的 ledger/index.html（file:// 双击场景），
 * 覆盖 issue #1–#5 的验收点，无需安装任何 npm 依赖。可用 CHROME_PATH 指定浏览器路径。
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { delay, findChrome, startBrowser, stopBrowser } from './browser-driver.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pageUrl = pathToFileURL(resolve(here, '..', 'index.html')).href;
const CATEGORIES = ['餐饮', '交通', '购物', '住房', '娱乐', '其他'];

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log('PASS  ' + name);
  } else {
    failed += 1;
    console.log('FAIL  ' + name + (detail === undefined ? '' : '  <' + String(detail) + '>'));
  }
}

async function waitForApp(cdp) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await cdp.evaluate(
      "!!(window.LedgerCore && document.getElementById('entry-form') && document.getElementById('total-amount'))"
    );
    if (ready) {
      return;
    }
    await delay(50);
  }
  throw new Error('页面加载后应用未就绪');
}

async function navigateAndWait(cdp, url) {
  await cdp.send('Page.enable');
  const loaded = cdp.waitFor('Page.loadEventFired');
  await cdp.send('Page.navigate', { url });
  await loaded;
  await waitForApp(cdp);
}

async function reloadPage(cdp) {
  const loaded = cdp.waitFor('Page.loadEventFired');
  await cdp.send('Page.reload', { ignoreCache: true });
  await loaded;
  await waitForApp(cdp);
}

const SNAPSHOT_EXPRESSION = `(() => {
  const errorNode = document.querySelector('.field-error:not([hidden])');
  return {
    heading: (document.querySelector('h1') || {}).textContent || null,
    total: document.getElementById('total-amount').textContent,
    count: document.getElementById('total-count').textContent,
    rows: Array.from(document.querySelectorAll('#entry-list .entry')).map((node) => ({
      id: node.dataset.id,
      category: node.dataset.category,
      amountCents: Number(node.dataset.amount),
      amountText: node.querySelector('.entry-amount').textContent,
      date: node.querySelector('.entry-date').textContent,
      note: node.querySelector('.entry-note').textContent,
      bookkeeper: node.dataset.bookkeeper || '',
      bookkeeperText: node.querySelector('.entry-bookkeeper') ? node.querySelector('.entry-bookkeeper').textContent : '',
      bookkeeperAvatar: node.dataset.bookkeeperAvatar || '',
      bookkeeperAvatarText: node.querySelector('.entry-avatar') ? node.querySelector('.entry-avatar').textContent : '',
      mood: node.dataset.mood || '',
      moodText: node.querySelector('.entry-mood') ? node.querySelector('.entry-mood').textContent : '',
      weather: node.dataset.weather || '',
      weatherText: node.querySelector('.entry-weather') ? node.querySelector('.entry-weather').textContent : '',
      place: node.dataset.place || '',
      placeText: node.querySelector('.entry-place') ? node.querySelector('.entry-place').textContent : ''
    })),
    stats: Array.from(document.querySelectorAll('#stats .stat')).map((node) => ({
      category: node.dataset.category,
      amountCents: Number(node.dataset.amount),
      amountText: node.querySelector('.stat-amount').textContent
    })),
    stored: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
    emptyVisible: !document.getElementById('empty-state').hidden,
    emptyText: document.getElementById('empty-state').textContent,
    statsEmptyVisible: !document.getElementById('stats-empty').hidden,
    bannerVisible: !document.getElementById('banner').hidden,
    bannerText: document.getElementById('banner-text').textContent,
    toastVisible: !document.getElementById('toast').hidden,
    undoVisible: !document.getElementById('toast-undo').hidden,
    toastText: document.getElementById('toast-message').textContent,
    amountError: {
      hidden: document.getElementById('amount-error').hidden,
      text: document.getElementById('amount-error').textContent,
      ariaInvalid: document.getElementById('amount').getAttribute('aria-invalid')
    },
    categoryFieldError: {
      hidden: document.getElementById('category-field-error').hidden,
      text: document.getElementById('category-field-error').textContent,
      ariaInvalid: document.getElementById('category').getAttribute('aria-invalid')
    },
    bookkeeperFieldError: {
      hidden: document.getElementById('bookkeeper-field-error').hidden,
      text: document.getElementById('bookkeeper-field-error').textContent,
      ariaInvalid: document.getElementById('bookkeeper').getAttribute('aria-invalid')
    },
    noteError: {
      hidden: document.getElementById('note-error').hidden,
      text: document.getElementById('note-error').textContent,
      ariaInvalid: document.getElementById('note').getAttribute('aria-invalid')
    },
    focusedId: document.activeElement ? document.activeElement.id : null,
    currentAmount: document.getElementById('amount').value,
    dateValue: document.getElementById('date').value,
    formPresent: !!document.getElementById('entry-form'),
    categorySelectValue: document.getElementById('category').value,
    categoryOptions: Array.from(document.getElementById('category').options).map((option) => option.value),
    bookkeeperSelectValue: document.getElementById('bookkeeper').value,
    bookkeeperOptions: Array.from(document.getElementById('bookkeeper').options).map((option) => option.value),
    moodSelectValue: document.getElementById('mood').value,
    moodOptions: Array.from(document.getElementById('mood').options).map((option) => option.value),
    moodOptionTexts: Array.from(document.getElementById('mood').options).map((option) => option.textContent),
    weatherSelectValue: document.getElementById('weather').value,
    weatherOptions: Array.from(document.getElementById('weather').options).map((option) => option.value),
    weatherOptionTexts: Array.from(document.getElementById('weather').options).map((option) => option.textContent),
    placeValue: document.getElementById('place').value,
    placeError: {
      hidden: document.getElementById('place-error').hidden,
      text: document.getElementById('place-error').textContent,
      ariaInvalid: document.getElementById('place').getAttribute('aria-invalid')
    },
    filterValue: document.getElementById('filter-category').value,
    filterOptions: Array.from(document.getElementById('filter-category').options).map((option) => option.value),
    filterBookkeeperValue: document.getElementById('filter-bookkeeper').value,
    filterBookkeeperOptions: Array.from(document.getElementById('filter-bookkeeper').options).map(
      (option) => option.value
    ),
    filterBookkeeperTexts: Array.from(document.getElementById('filter-bookkeeper').options).map(
      (option) => option.textContent
    ),
    filterMoodValue: document.getElementById('filter-mood').value,
    filterMoodOptions: Array.from(document.getElementById('filter-mood').options).map((option) => option.value),
    filterMoodTexts: Array.from(document.getElementById('filter-mood').options).map((option) => option.textContent),
    filterWeatherValue: document.getElementById('filter-weather').value,
    filterWeatherOptions: Array.from(document.getElementById('filter-weather').options).map(
      (option) => option.value
    ),
    filterWeatherTexts: Array.from(document.getElementById('filter-weather').options).map(
      (option) => option.textContent
    ),
    filterPlaceValue: document.getElementById('filter-place').value,
    filterPlaceOptions: Array.from(document.getElementById('filter-place').options).map(
      (option) => option.value
    ),
    filterPlaceTexts: Array.from(document.getElementById('filter-place').options).map(
      (option) => option.textContent
    ),
    listCount: document.getElementById('list-count').textContent,
    settingsVisible: !document.getElementById('settings-backdrop').hidden,
    settingsEntry: !!document.getElementById('settings-open'),
    settingsCategories: Array.from(document.querySelectorAll('#category-list .category-row')).map((row) => {
      const errorNode = row.querySelector('.category-row-error');
      return {
        name: row.dataset.category,
        usage: row.querySelector('.category-usage') ? row.querySelector('.category-usage').textContent : '',
        isDefault: !!row.querySelector('.category-badge'),
        editing: !!row.querySelector('.rename-input'),
        error: errorNode && !errorNode.hidden ? errorNode.textContent : ''
      };
    }),
    categoryError: {
      hidden: document.getElementById('category-error').hidden,
      text: document.getElementById('category-error').textContent
    },
    categoryStored: localStorage.getItem(window.LedgerCore.CATEGORY_STORAGE_KEY),
    settingsTab: document.querySelector('.settings-tab.is-active')
      ? document.querySelector('.settings-tab.is-active').id
      : null,
    bookkeeperPanelVisible: !document.getElementById('bookkeeper-panel').hidden,
    settingsBookkeepers: Array.from(document.querySelectorAll('#bookkeeper-list .bookkeeper-row')).map((row) => {
      const errorNode = row.querySelector('.category-row-error');
      return {
        name: row.dataset.bookkeeper,
        usage: row.querySelector('.category-usage') ? row.querySelector('.category-usage').textContent : '',
        isDefault: !!row.querySelector('.category-badge'),
        editing: !!row.querySelector('.rename-input'),
        error: errorNode && !errorNode.hidden ? errorNode.textContent : '',
        avatar: row.querySelector('.avatar-select') ? row.querySelector('.avatar-select').value : '',
        avatarEmoji: row.querySelector('.avatar-badge') ? row.querySelector('.avatar-badge').textContent : '',
        avatarLabel: row.querySelector('.avatar-select')
          ? row.querySelector('.avatar-select').getAttribute('aria-label')
          : null,
        avatarOptions: row.querySelector('.avatar-select')
          ? Array.from(row.querySelector('.avatar-select').options).map((option) => option.value)
          : [],
        avatarOptionTexts: row.querySelector('.avatar-select')
          ? Array.from(row.querySelector('.avatar-select').options).map((option) => option.textContent)
          : []
      };
    }),
    bookkeeperError: {
      hidden: document.getElementById('bookkeeper-error').hidden,
      text: document.getElementById('bookkeeper-error').textContent
    },
    bookkeeperStored: localStorage.getItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY),
    avatarValues: window.LedgerCore.AVATAR_VALUES.slice(),
    avatarEmojis: window.LedgerCore.AVATARS.map((avatar) => avatar.emoji),
    pointsLabel: document.querySelector('.points-label').textContent,
    pointsBalance: document.getElementById('points-balance').textContent,
    checkinStreak: document.getElementById('checkin-streak').textContent,
    checkinButtonText: document.getElementById('checkin-button').textContent,
    checkinDisabled: document.getElementById('checkin-button').disabled,
    pointsStored: localStorage.getItem(window.LedgerCore.POINTS_STORAGE_KEY),
    tasksButtonText: document.getElementById('tasks-open').textContent,
    tasksVisible: !document.getElementById('tasks-backdrop').hidden,
    tasksTitle: document.getElementById('tasks-title').textContent,
    tasksHint: document.getElementById('tasks-hint').textContent,
    tasks: Array.from(document.querySelectorAll('#task-list .task-item')).map((item) => {
      const claim = item.querySelector('button[data-action="claim"]');
      return {
        id: item.dataset.taskId,
        name: item.querySelector('.task-name').textContent,
        description: item.querySelector('.task-desc').textContent,
        progress: item.querySelector('.task-progress').textContent,
        reward: item.querySelector('.task-reward').textContent,
        status: item.querySelector('.task-status').textContent,
        claimable: !!claim,
        claimLabel: claim ? claim.textContent : '',
        claimed: item.classList.contains('is-claimed')
      };
    }),
    gardenButtonText: document.getElementById('garden-open').textContent,
    gardenVisible: !document.getElementById('garden-backdrop').hidden,
    gardenTitle: document.getElementById('garden-title').textContent,
    gardenHint: document.getElementById('garden-hint').textContent,
    gardenSeeds: Array.from(document.querySelectorAll('#garden-seeds .seed-card')).map((card) => ({
      id: card.dataset.seed,
      name: card.querySelector('.seed-name').textContent,
      price: card.querySelector('.seed-price').textContent,
      meta: card.querySelector('.seed-meta').textContent,
      reward: card.querySelector('.seed-reward').textContent,
      plantable: !!card.querySelector('button[data-action="plant"]')
    })),
    gardenPlots: Array.from(document.querySelectorAll('#garden-plots .garden-plot')).map((plot) => ({
      index: Number(plot.dataset.plot),
      seed: plot.dataset.seed || '',
      empty: plot.classList.contains('is-empty'),
      ready: plot.classList.contains('is-ready'),
      status: plot.querySelector('.plot-status') ? plot.querySelector('.plot-status').textContent : '',
      harvestable: !!plot.querySelector('button[data-action="harvest"]')
    })),
    dungeonButtonText: document.getElementById('dungeon-open').textContent,
    dungeonVisible: !document.getElementById('dungeon-backdrop').hidden,
    dungeonTitle: document.getElementById('dungeon-title').textContent,
    dungeonHint: document.getElementById('dungeon-hint').textContent,
    dungeonCoins: document.getElementById('dungeon-coins').textContent,
    dungeonSegments: Array.from(document.querySelectorAll('#dungeon-wheel .wheel-segment')).map((seg) => ({
      id: seg.dataset.segment,
      points: Number(seg.dataset.points),
      coins: Number(seg.dataset.coins),
      winning: seg.dataset.winning === 'true',
      label: seg.querySelector('.wheel-segment-label').textContent
    })),
    dungeonSpin: {
      disabled: document.getElementById('dungeon-spin').disabled,
      label: document.getElementById('dungeon-spin').textContent
    },
    dungeonResult: document.getElementById('dungeon-result').textContent
  };
})()`;

async function snapshot(cdp) {
  return cdp.evaluate(SNAPSHOT_EXPRESSION);
}

async function addEntry(cdp, amount, category, note = '', bookkeeper = null, mood = null, weather = null, place = null) {
  const bookkeeperAssignment =
    bookkeeper === null
      ? ''
      : 'document.getElementById(\'bookkeeper\').value = ' + JSON.stringify(bookkeeper) + ';';
  const moodAssignment =
    mood === null ? '' : 'document.getElementById(\'mood\').value = ' + JSON.stringify(mood) + ';';
  const weatherAssignment =
    weather === null
      ? ''
      : 'document.getElementById(\'weather\').value = ' + JSON.stringify(weather) + ';';
  const placeAssignment =
    place === null
      ? ''
      : 'document.getElementById(\'place\').value = ' + JSON.stringify(place) + ';';
  await cdp.evaluate(`(() => {
    document.getElementById('amount').value = ${JSON.stringify(amount)};
    document.getElementById('category').value = ${JSON.stringify(category)};
    ${bookkeeperAssignment}
    ${moodAssignment}
    ${weatherAssignment}
    ${placeAssignment}
    document.getElementById('note').value = ${JSON.stringify(note)};
    document.getElementById('entry-form').requestSubmit();
    return true;
  })()`);
}

async function openBookkeeperTab(cdp) {
  await cdp.evaluate(`(() => {
    document.getElementById('tab-bookkeepers').click();
    return true;
  })()`);
}

async function addBookkeeper(cdp, name) {
  await cdp.evaluate(`(() => {
    const input = document.getElementById('new-bookkeeper');
    input.value = ${JSON.stringify(name)};
    document.getElementById('bookkeeper-add-form').requestSubmit();
    return true;
  })()`);
}

async function clickBookkeeperAction(cdp, name, action) {
  await cdp.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('#bookkeeper-list .bookkeeper-row')).find(
      (node) => node.dataset.bookkeeper === ${JSON.stringify(name)}
    );
    if (!row) throw new Error('未找到记账人行：' + ${JSON.stringify(name)});
    const button = row.querySelector('button[data-action=${action}]');
    if (!button) throw new Error('未找到记账人操作按钮：${action}');
    button.click();
    return true;
  })()`);
}

async function renameBookkeeper(cdp, from, to) {
  await clickBookkeeperAction(cdp, from, 'rename');
  await cdp.evaluate(`(() => {
    const input = document.querySelector('#bookkeeper-list .rename-input');
    if (!input) throw new Error('未进入记账人改名状态');
    input.value = ${JSON.stringify(to)};
    const row = input.closest('.bookkeeper-row');
    row.querySelector('button[data-action="save"]').click();
    return true;
  })()`);
}

async function selectBookkeeperAvatar(cdp, name, value) {
  await cdp.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('#bookkeeper-list .bookkeeper-row')).find(
      (node) => node.dataset.bookkeeper === ${JSON.stringify(name)}
    );
    if (!row) throw new Error('未找到记账人行：' + ${JSON.stringify(name)});
    const select = row.querySelector('.avatar-select');
    if (!select) throw new Error('未找到头像选择框：' + ${JSON.stringify(name)});
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

async function selectBookkeeperFilter(cdp, value) {
  await cdp.evaluate(`(() => {
    const select = document.getElementById('filter-bookkeeper');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

async function selectMoodFilter(cdp, value) {
  await cdp.evaluate(`(() => {
    const select = document.getElementById('filter-mood');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

async function selectWeatherFilter(cdp, value) {
  await cdp.evaluate(`(() => {
    const select = document.getElementById('filter-weather');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

async function selectPlaceFilter(cdp, value) {
  await cdp.evaluate(`(() => {
    const select = document.getElementById('filter-place');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

async function submitAmount(cdp, amount) {
  await cdp.evaluate(`(() => {
    document.getElementById('amount').value = ${JSON.stringify(amount)};
    document.getElementById('entry-form').requestSubmit();
    return true;
  })()`);
}

async function openSettings(cdp) {
  await cdp.evaluate(`(() => {
    document.getElementById('settings-open').click();
    return true;
  })()`);
}

async function closeSettings(cdp) {
  await cdp.evaluate(`(() => {
    document.getElementById('settings-close').click();
    return true;
  })()`);
}

async function addCategory(cdp, name) {
  await cdp.evaluate(`(() => {
    const input = document.getElementById('new-category');
    input.value = ${JSON.stringify(name)};
    document.getElementById('category-add-form').requestSubmit();
    return true;
  })()`);
}

async function clickCategoryAction(cdp, name, action) {
  await cdp.evaluate(`(() => {
    const row = Array.from(document.querySelectorAll('#category-list .category-row')).find(
      (node) => node.dataset.category === ${JSON.stringify(name)}
    );
    if (!row) throw new Error('未找到分类行：' + ${JSON.stringify(name)});
    const button = row.querySelector('button[data-action=${action}]');
    if (!button) throw new Error('未找到分类操作按钮：${action}');
    button.click();
    return true;
  })()`);
}

async function renameCategory(cdp, from, to) {
  await clickCategoryAction(cdp, from, 'rename');
  await cdp.evaluate(`(() => {
    const input = document.querySelector('#category-list .rename-input');
    if (!input) throw new Error('未进入分类改名状态');
    input.value = ${JSON.stringify(to)};
    const row = input.closest('.category-row');
    row.querySelector('button[data-action="save"]').click();
    return true;
  })()`);
}

async function selectFilter(cdp, value) {
  await cdp.evaluate(`(() => {
    const select = document.getElementById('filter-category');
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

function categoryNames(view) {
  return view.settingsCategories.map((row) => row.name);
}

function statsMap(stats) {
  const map = {};
  stats.forEach((row) => {
    map[row.category] = row.amountCents;
  });
  return map;
}

function sameStats(stats, expected) {
  const actual = statsMap(stats);
  const expectedKeys = Object.keys(expected);
  if (Object.keys(actual).length !== expectedKeys.length) {
    return false;
  }
  return expectedKeys.every((key) => actual[key] === expected[key]);
}

async function main() {
  const chromePath = findChrome();
  const profileDir = mkdtempSync(join(tmpdir(), 'ledger-e2e-'));
  console.log('Chrome: ' + chromePath);
  console.log('Page:   ' + pageUrl);

  let child = null;
  let cdp = null;

  try {
    const browser = await startBrowser(chromePath, profileDir);
    child = browser.child;
    cdp = browser.cdp;

    const pageErrors = [];
    cdp.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails || {};
      pageErrors.push(
        details.exception && details.exception.description ? details.exception.description : details.text || '未知异常'
      );
    });

    await navigateAndWait(cdp, pageUrl);
    await cdp.evaluate('localStorage.clear(); true');
    await reloadPage(cdp);

    // ---------- 初始状态 ----------
    let view = await snapshot(cdp);
    check('#0 页面正常渲染', view.heading === '记账本' && view.formPresent, view.heading);
    check('#0 初始合计为 0.00', view.total === '0.00', view.total);
    check('#0 初始显示空状态', view.rows.length === 0 && view.emptyVisible && view.statsEmptyVisible);

    // ---------- #1：0.1 + 0.2 ----------
    await addEntry(cdp, '0.1', '餐饮', '早餐');
    view = await snapshot(cdp);
    check('#1 录入 0.1 后合计为 0.10', view.total === '0.10', view.total);

    await addEntry(cdp, '0.2', '餐饮', '加餐');
    view = await snapshot(cdp);
    check('#1 0.1 + 0.2 合计显示 0.30', view.total === '0.30', view.total);
    check('#1 合计没有浮点长串', /^\d+\.\d{2}$/.test(view.total), view.total);
    check('#1 合计文本不含 30000000000000004', !view.total.includes('30000000000000004'), view.total);

    let stored = JSON.parse(view.stored);
    check('#1 金额以整数分写入存储', stored.entries.every((item) => Number.isSafeInteger(item.amount)));
    check(
      '#1 0.1 与 0.2 分别存为 10 分和 20 分',
      stored.entries.map((item) => item.amount).sort((a, b) => a - b).join(',') === '10,20',
      stored.entries.map((item) => item.amount).join(',')
    );

    // ---------- #2：空 / 负数 / 非数字 ----------
    await submitAmount(cdp, '');
    view = await snapshot(cdp);
    check('#2 空金额被拒绝并提示', !view.amountError.hidden && view.amountError.text === '请输入金额。', view.amountError.text);
    check('#2 空金额不新增记录', view.rows.length === 2 && view.total === '0.30', view.rows.length + '/' + view.total);
    check('#2 空金额输入框标记 aria-invalid', view.amountError.ariaInvalid === 'true', view.amountError.ariaInvalid);

    await submitAmount(cdp, '-5');
    view = await snapshot(cdp);
    check('#2 负金额被拒绝并提示', !view.amountError.hidden && view.amountError.text === '金额必须大于 0。', view.amountError.text);
    check('#2 负金额不新增记录', view.rows.length === 2 && view.total === '0.30');

    await submitAmount(cdp, 'abc');
    view = await snapshot(cdp);
    check(
      '#2 非数字被拒绝并提示',
      !view.amountError.hidden && view.amountError.text === '金额必须是数字，例如 12.50。',
      view.amountError.text
    );
    check('#2 非数字不新增记录', view.rows.length === 2 && view.total === '0.30');

    // ---------- 录入更多数据 ----------
    await addEntry(cdp, '30.00', '餐饮', '聚餐');
    await addEntry(cdp, '12.50', '交通', '地铁');
    await addEntry(cdp, '5.00', '餐饮', '午饭');
    await addEntry(cdp, '1.00', '购物', '纸巾');

    view = await snapshot(cdp);
    check('#1 多笔记录合计仍为两位小数', view.total === '48.80', view.total);
    check('记录数为 6 笔', view.rows.length === 6 && view.count === '6 笔', view.count);
    check(
      '#4 分类统计金额正确',
      sameStats(view.stats, { 餐饮: 3530, 交通: 1250, 购物: 100 }),
      JSON.stringify(statsMap(view.stats))
    );
    check(
      '#4 分类统计按金额降序展示',
      view.stats.map((row) => row.category).join(',') === '餐饮,交通,购物',
      view.stats.map((row) => row.category).join(',')
    );
    check(
      '#4 分类统计展示为两位小数',
      view.stats.map((row) => row.amountText).join(',') === '¥35.30,¥12.50,¥1.00',
      view.stats.map((row) => row.amountText).join(',')
    );

    stored = JSON.parse(view.stored);
    check('存储带版本号', stored.version === 1, stored.version);
    check(
      '存储金额总和为 4880 分',
      stored.entries.reduce((sum, item) => sum + item.amount, 0) === 4880,
      stored.entries.reduce((sum, item) => sum + item.amount, 0)
    );
    check(
      '每条记录字段齐全',
      stored.entries.every(
        (item) =>
          typeof item.id === 'string' &&
          item.id.length > 0 &&
          Number.isSafeInteger(item.amount) &&
          CATEGORIES.includes(item.category) &&
          /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
          typeof item.note === 'string'
      )
    );

    // ---------- #3：刷新后数据仍在 ----------
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check('#3 刷新后记录仍在', view.rows.length === 6, view.rows.length);
    check('#3 刷新后合计不变', view.total === '48.80', view.total);
    check(
      '#3 刷新后分类统计不变',
      sameStats(view.stats, { 餐饮: 3530, 交通: 1250, 购物: 100 }),
      JSON.stringify(statsMap(view.stats))
    );

    const screenshotPath = process.env.E2E_SCREENSHOT;
    if (screenshotPath) {
      const shotWidth = Number(process.env.E2E_VIEWPORT_WIDTH) || 1280;
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: shotWidth,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: shotWidth < 700
      });
      await delay(100);
      const metrics = await cdp.send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize;
      const screenshot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 }
      });
      writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));
      console.log('Screenshot: ' + screenshotPath);
    }

    // ---------- #5：删除单条 + 撤销 ----------
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-category="餐饮"][data-amount="3000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到要删除的记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#5 删除一笔后合计同步减少', view.total === '18.80', view.total);
    check('#5 删除一笔后记录数减少', view.rows.length === 5 && view.count === '5 笔', view.count);
    check(
      '#5 删除一笔后分类统计同步更新',
      sameStats(view.stats, { 餐饮: 530, 交通: 1250, 购物: 100 }),
      JSON.stringify(statsMap(view.stats))
    );
    check('#5 删除后提供撤销', view.toastVisible && view.undoVisible, view.toastText + '/' + view.undoVisible);
    check('#5 删除提示包含金额', view.toastText.includes('已删除 餐饮 ¥30.00'), view.toastText);

    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check('#5 撤销后合计恢复', view.total === '48.80', view.total);
    check('#5 撤销后记录数恢复', view.rows.length === 6, view.rows.length);
    check('#5 撤销后记录回到原位置', view.rows[3] && view.rows[3].amountCents === 3000, view.rows.map((row) => row.amountCents).join(','));
    check(
      '#5 撤销后分类统计恢复',
      sameStats(view.stats, { 餐饮: 3530, 交通: 1250, 购物: 100 }),
      JSON.stringify(statsMap(view.stats))
    );
    check('#5 撤销后提示没有撤销按钮', view.undoVisible === false && view.toastText.includes('已恢复'), view.toastText);

    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-category="餐饮"][data-amount="3000"] button[data-action="delete"]');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#5 再次删除生效', view.total === '18.80' && view.rows.length === 5, view.total);

    await reloadPage(cdp);
    view = await snapshot(cdp);
    check('#5 删除结果刷新后仍生效', view.total === '18.80' && view.rows.length === 5, view.total + '/' + view.rows.length);

    // ---------- #3：旧数据缺字段 ----------
    await cdp.evaluate(
      "localStorage.setItem(window.LedgerCore.STORAGE_KEY, JSON.stringify([{ amount: 1234, category: '餐饮' }])); true"
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check('#3 旧数据缺字段时补齐并展示', view.total === '12.34' && view.rows.length === 1, view.total);
    check('#3 缺字段记录补默认类别/日期', view.rows[0].category === '餐饮' && /^\d{4}-\d{2}-\d{2}$/.test(view.rows[0].date), view.rows[0].date);
    check('#3 修复提示可见', view.bannerVisible && view.bannerText.includes('自动修复'), view.bannerText);

    // ---------- #3：损坏 JSON 不白屏 ----------
    await cdp.evaluate("localStorage.setItem(window.LedgerCore.STORAGE_KEY, '{not valid json'); true");
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check('#3 损坏数据不白屏', view.heading === '记账本' && view.formPresent && view.total === '0.00', view.total);
    check('#3 损坏数据提示可见', view.bannerVisible && view.bannerText.includes('格式异常'), view.bannerText);

    // ---------- #8：设置与自定义分类 ----------
    await cdp.evaluate('localStorage.clear(); true');
    await reloadPage(cdp);
    view = await snapshot(cdp);

    check('#8 设置入口存在且默认关闭', view.settingsEntry && !view.settingsVisible);

    await openSettings(cdp);
    view = await snapshot(cdp);
    check('#8 打开设置后分类管理可见', view.settingsVisible);
    check(
      '#8 默认分类全部列出',
      categoryNames(view).join(',') === '餐饮,交通,购物,住房,娱乐,其他',
      categoryNames(view).join(',')
    );
    check(
      '#8 表单下拉与默认分类一致',
      view.categoryOptions.join(',') === '餐饮,交通,购物,住房,娱乐,其他',
      view.categoryOptions.join(',')
    );
    check(
      '#8 其他被标记为默认分类',
      !!view.settingsCategories.find((row) => row.name === '其他' && row.isDefault)
    );

    await addCategory(cdp, '宠物');
    view = await snapshot(cdp);
    check('#8 新增分类出现在设置列表', categoryNames(view).includes('宠物'), categoryNames(view).join(','));
    check('#8 新增分类出现在表单下拉', view.categoryOptions.includes('宠物'), view.categoryOptions.join(','));
    check('#8 新增分类出现在筛选下拉', view.filterOptions.includes('宠物'), view.filterOptions.join(','));
    check('#8 新增分类后弹出提示', view.toastVisible && view.toastText.includes('已添加分类'), view.toastText);

    let categoryStored = JSON.parse(view.categoryStored);
    check('#8 分类配置带版本号并写入存储', categoryStored.version === 1 && categoryStored.default === '其他', view.categoryStored);
    check('#8 分类配置保存全部名称', categoryStored.categories.includes('宠物') && categoryStored.categories.length === 7);

    await addCategory(cdp, '   ');
    view = await snapshot(cdp);
    check(
      '#8 空分类名被拒并提示中文',
      !view.categoryError.hidden && view.categoryError.text === '分类名称不能为空。',
      view.categoryError.text
    );
    check('#8 空分类名不写入', categoryNames(view).length === 7, categoryNames(view).length);

    await addCategory(cdp, ' 餐饮 ');
    view = await snapshot(cdp);
    check(
      '#8 重复分类名被拒并提示中文',
      !view.categoryError.hidden && view.categoryError.text === '已存在同名分类。',
      view.categoryError.text
    );
    check('#8 重复分类不写入', categoryNames(view).length === 7, categoryNames(view).length);

    await addCategory(cdp, '一'.repeat(13));
    view = await snapshot(cdp);
    check(
      '#8 超长分类名被拒并提示中文',
      !view.categoryError.hidden && view.categoryError.text === '分类名称不能超过 12 个字符。',
      view.categoryError.text
    );
    check('#8 超长分类不写入', categoryNames(view).length === 7, categoryNames(view).length);

    await closeSettings(cdp);
    view = await snapshot(cdp);
    check('#8 关闭设置后分类管理隐藏', !view.settingsVisible);

    await addEntry(cdp, '25.00', '宠物', '猫粮');
    view = await snapshot(cdp);
    check('#8 记账表单可选择新增分类并落库', view.rows.length === 1 && view.rows[0].category === '宠物', view.rows[0] && view.rows[0].category);
    check('#8 统计出现新增分类', sameStats(view.stats, { 宠物: 2500 }), JSON.stringify(statsMap(view.stats)));
    check('#8 新增分类记录合计正确', view.total === '25.00', view.total);

    await selectFilter(cdp, '宠物');
    view = await snapshot(cdp);
    check('#8 明细筛选支持最新分类', view.filterValue === '宠物' && view.rows.length === 1, view.filterValue + '/' + view.rows.length);
    await selectFilter(cdp, '');
    view = await snapshot(cdp);
    check('#8 筛选恢复全部类别', view.filterValue === '' && view.rows.length === 1);

    await openSettings(cdp);
    await renameCategory(cdp, '宠物', '萌宠');
    view = await snapshot(cdp);
    check('#8 改名后设置列表显示新名', categoryNames(view).includes('萌宠') && !categoryNames(view).includes('宠物'), categoryNames(view).join(','));
    check('#8 改名后表单下拉同步', view.categoryOptions.includes('萌宠') && !view.categoryOptions.includes('宠物'), view.categoryOptions.join(','));
    check('#8 改名后表单选中新名', view.categorySelectValue === '萌宠', view.categorySelectValue);
    check('#8 改名后筛选下拉同步', view.filterOptions.includes('萌宠'), view.filterOptions.join(','));
    check('#8 改名后历史记录显示新名', view.rows[0].category === '萌宠', view.rows[0].category);
    check('#8 改名后统计显示新名', sameStats(view.stats, { 萌宠: 2500 }), JSON.stringify(statsMap(view.stats)));
    check('#8 改名后记录持久化新名', JSON.parse(view.stored).entries[0].category === '萌宠');
    check('#8 改名后分类配置持久化新名', JSON.parse(view.categoryStored).categories.includes('萌宠'));

    await renameCategory(cdp, '萌宠', ' 交通 ');
    view = await snapshot(cdp);
    let targetRow = view.settingsCategories.find((row) => row.name === '萌宠');
    check(
      '#8 改名成已有分类被拒',
      !!targetRow && targetRow.error === '已存在同名分类。',
      targetRow && targetRow.error
    );
    check('#8 重名改名不影响记录', view.rows[0].category === '萌宠', view.rows[0].category);
    await clickCategoryAction(cdp, '萌宠', 'cancel');

    await renameCategory(cdp, '萌宠', '   ');
    view = await snapshot(cdp);
    targetRow = view.settingsCategories.find((row) => row.name === '萌宠');
    check(
      '#8 改名成空名被拒',
      !!targetRow && targetRow.error === '分类名称不能为空。',
      targetRow && targetRow.error
    );
    await clickCategoryAction(cdp, '萌宠', 'cancel');

    await addCategory(cdp, '临时');
    await cdp.evaluate("document.getElementById('category').value = '临时'; true");
    await clickCategoryAction(cdp, '临时', 'delete');
    view = await snapshot(cdp);
    check('#8 删除未使用分类成功', !categoryNames(view).includes('临时'), categoryNames(view).join(','));
    check(
      '#8 删除后表单下拉与筛选同步消失',
      !view.categoryOptions.includes('临时') && !view.filterOptions.includes('临时')
    );
    check('#8 删除当前选中的分类后表单回退默认分类', view.categorySelectValue === '其他', view.categorySelectValue);

    await clickCategoryAction(cdp, '萌宠', 'delete');
    view = await snapshot(cdp);
    targetRow = view.settingsCategories.find((row) => row.name === '萌宠');
    check(
      '#8 删除使用中分类被拦下并提示笔数',
      !!targetRow && targetRow.error.includes('还有 1 笔记录') && targetRow.error.includes('无法删除'),
      targetRow && targetRow.error
    );
    check('#8 使用中分类及其记录保留', categoryNames(view).includes('萌宠') && view.rows[0].category === '萌宠');

    await clickCategoryAction(cdp, '住房', 'delete');
    view = await snapshot(cdp);
    check('#8 默认分类未被使用时可以删除', !categoryNames(view).includes('住房'), categoryNames(view).join(','));
    check('#8 删除默认分类后表单下拉同步', !view.categoryOptions.includes('住房'), view.categoryOptions.join(','));

    await renameCategory(cdp, '其他', '杂项');
    view = await snapshot(cdp);
    check(
      '#8 默认分类可改名且保留默认标记',
      categoryNames(view).includes('杂项') && !!view.settingsCategories.find((row) => row.name === '杂项' && row.isDefault),
      categoryNames(view).join(',')
    );
    categoryStored = JSON.parse(view.categoryStored);
    check('#8 默认分类改名后持久化', categoryStored.default === '杂项', categoryStored.default);

    await closeSettings(cdp);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#8 刷新后自定义分类仍在',
      view.categoryOptions.includes('萌宠') &&
        view.categoryOptions.includes('杂项') &&
        !view.categoryOptions.includes('住房'),
      view.categoryOptions.join(',')
    );
    check(
      '#8 刷新后记录与统计仍在',
      view.rows.length === 1 && view.rows[0].category === '萌宠' && sameStats(view.stats, { 萌宠: 2500 }),
      view.rows[0] && view.rows[0].category
    );

    await selectFilter(cdp, '萌宠');
    view = await snapshot(cdp);
    check('#8 刷新后筛选按分类过滤', view.filterValue === '萌宠' && view.rows.length === 1, view.filterValue + '/' + view.rows.length);
    await selectFilter(cdp, '交通');
    view = await snapshot(cdp);
    check('#8 筛选无结果时显示空状态', view.filterValue === '交通' && view.rows.length === 0 && view.emptyVisible);
    await selectFilter(cdp, '');
    view = await snapshot(cdp);
    check('#8 清除筛选后明细恢复', view.filterValue === '' && view.rows.length === 1);

    // 撤销窗口内改名/删除分类：撤销条应消失，避免恢复出过期分类
    await cdp.evaluate(`(() => {
      const button = document.querySelector('#entry-list .entry button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#8 删除最后一笔后出现撤销', view.toastVisible && view.undoVisible, view.toastText);
    check('#8 删除最后一笔后合计归零', view.total === '0.00' && view.rows.length === 0, view.total);

    await openSettings(cdp);
    await renameCategory(cdp, '萌宠', '萌宠旧');
    view = await snapshot(cdp);
    check('#8 改名后撤销条消失', !view.undoVisible && view.toastText.includes('改名为'), view.undoVisible + '/' + view.toastText);
    check('#8 改名后分类同步且无残留记录', categoryNames(view).includes('萌宠旧') && view.rows.length === 0);
    await closeSettings(cdp);
    view = await snapshot(cdp);
    check('#8 改名后合计与统计一致', view.total === '0.00' && view.stats.length === 0, view.total);

    await addEntry(cdp, '6.66', '交通', '公交');
    view = await snapshot(cdp);
    check('#8 为删除分类测试准备一笔记录', view.rows.length === 1 && view.rows[0].category === '交通', view.total);
    await cdp.evaluate(`(() => {
      const button = document.querySelector('#entry-list .entry[data-category="交通"] button[data-action="delete"]');
      if (!button) throw new Error('未找到交通记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#8 删除交通记录后出现撤销', view.toastVisible && view.undoVisible, view.toastText);

    await openSettings(cdp);
    await clickCategoryAction(cdp, '交通', 'delete');
    view = await snapshot(cdp);
    check('#8 删除分类后撤销条消失', !view.undoVisible && view.toastText.includes('已删除分类'), view.undoVisible + '/' + view.toastText);
    check('#8 删除分类后不再出现在下拉', !view.categoryOptions.includes('交通'), view.categoryOptions.join(','));
    await closeSettings(cdp);
    view = await snapshot(cdp);
    check('#8 删除分类后合计与统计一致', view.total === '0.00' && view.stats.length === 0, view.total);

    // 旧数据里的未知分类按当前默认分类（已改名为「杂项」）解析
    await cdp.evaluate(
      "localStorage.setItem(window.LedgerCore.STORAGE_KEY, JSON.stringify([{ amount: 1234, category: '未知类别' }])); true"
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check('#8 旧数据加载不白屏', view.heading === '记账本' && view.formPresent && view.total === '12.34', view.total);
    check(
      '#8 未知分类归到改名后的默认分类',
      view.rows.length === 1 && view.rows[0].category === '杂项',
      view.rows[0] && view.rows[0].category
    );
    check('#8 旧数据修复提示可见', view.bannerVisible && view.bannerText.includes('自动修复'), view.bannerText);

    // 坏分类配置回退默认分类
    await cdp.evaluate(
      "localStorage.setItem(window.LedgerCore.CATEGORY_STORAGE_KEY, '{\"version\":1,\"categories\":[]}'); true"
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#8 空分类列表回退默认分类',
      view.formPresent && view.categoryOptions.join(',') === '餐饮,交通,购物,住房,娱乐,其他',
      view.categoryOptions.join(',')
    );
    check('#8 坏分类配置提示可见', view.bannerVisible && view.bannerText.includes('分类设置无法读取'), view.bannerText);
    check('#8 坏分类配置下记录仍展示', view.rows.length === 1 && view.rows[0].category === '其他', view.rows[0] && view.rows[0].category);

    await cdp.evaluate("localStorage.setItem(window.LedgerCore.CATEGORY_STORAGE_KEY, '{not valid json'); true");
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#8 损坏的分类 JSON 不白屏',
      view.heading === '记账本' && view.formPresent && view.categoryOptions.length === 6,
      view.categoryOptions.join(',')
    );

    // 分类数量上限：50 个可用，第 51 个被拒且有提示
    const manyCategories = [];
    for (let i = 1; i <= 50; i += 1) {
      manyCategories.push('类' + String(i).padStart(2, '0'));
    }
    await cdp.evaluate(
      `(() => {
        localStorage.setItem(
          window.LedgerCore.CATEGORY_STORAGE_KEY,
          ${JSON.stringify(JSON.stringify({ version: 1, categories: manyCategories, default: '类50' }))}
        );
        localStorage.removeItem(window.LedgerCore.STORAGE_KEY);
        return true;
      })()`
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#8 50 个分类全部进入表单下拉',
      view.categoryOptions.length === 50 && view.categoryOptions[49] === '类50',
      view.categoryOptions.length + '/' + view.categoryOptions[49]
    );

    await openSettings(cdp);
    view = await snapshot(cdp);
    check('#8 分类列表显示 50 项', view.settingsCategories.length === 50, view.settingsCategories.length);

    await addCategory(cdp, '第51个');
    view = await snapshot(cdp);
    check(
      '#8 第 51 个分类被拒并提示',
      !view.categoryError.hidden && view.categoryError.text === '分类数量已达上限（最多 50 个）。',
      view.categoryError.text
    );
    check('#8 超限分类未写入', view.settingsCategories.length === 50 && !categoryNames(view).includes('第51个'));

    await closeSettings(cdp);
    await addEntry(cdp, '9.99', '类50', '边界');
    view = await snapshot(cdp);
    check(
      '#8 第 50 个分类可正常记账',
      view.rows.length === 1 && view.rows[0].category === '类50' && sameStats(view.stats, { 类50: 999 }),
      JSON.stringify(statsMap(view.stats))
    );

    // category / note 校验错误要渲染并聚焦，不能静默拒绝
    await cdp.evaluate(
      `(() => {
        const select = document.getElementById('category');
        const option = document.createElement('option');
        option.value = '幽灵分类';
        option.textContent = '幽灵分类';
        select.appendChild(option);
        select.value = '幽灵分类';
        document.getElementById('amount').value = '1';
        document.getElementById('note').value = 'x'.repeat(81);
        document.getElementById('entry-form').requestSubmit();
        return true;
      })()`
    );
    view = await snapshot(cdp);
    check(
      '#8 无效分类显示中文错误提示',
      !view.categoryFieldError.hidden && view.categoryFieldError.text === '请选择有效的分类。',
      view.categoryFieldError.text
    );
    check('#8 无效分类聚焦到分类选择', view.focusedId === 'category' && view.categoryFieldError.ariaInvalid === 'true', view.focusedId);
    check(
      '#8 超长备注显示中文错误提示',
      !view.noteError.hidden && view.noteError.text === '备注不能超过 80 个字符。',
      view.noteError.text
    );
    check('#8 校验失败不新增记录', view.rows.length === 1 && view.total === '9.99', view.total);

    await cdp.evaluate(`(() => {
      const note = document.getElementById('note');
      note.value = '正常备注';
      note.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#8 备注错误在输入后清除', view.noteError.hidden && view.noteError.text === '');

    await reloadPage(cdp);

    // 420px 移动端可用
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await cdp.evaluate('localStorage.clear(); true');
    await reloadPage(cdp);
    await openSettings(cdp);
    await delay(100);
    const mobileView = await cdp.evaluate(`(() => {
      const dialog = document.getElementById('settings-dialog');
      const rect = dialog.getBoundingClientRect();
      const input = document.getElementById('new-category');
      return {
        open: !document.getElementById('settings-backdrop').hidden,
        width: rect.width,
        inputWidth: input.getBoundingClientRect().width,
        scrollWidth: document.documentElement.scrollWidth,
        rows: document.querySelectorAll('#category-list .category-row').length
      };
    })()`);
    check(
      '#8 420px 移动端分类设置可用',
      mobileView.open && mobileView.width <= 420 && mobileView.inputWidth > 0 && mobileView.rows === 6,
      JSON.stringify(mobileView)
    );
    check('#8 420px 移动端无横向溢出', mobileView.scrollWidth <= 421, mobileView.scrollWidth);
    await closeSettings(cdp);
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // ---------- 金额最多两位小数 ----------
    await submitAmount(cdp, '12.999');
    view = await snapshot(cdp);
    check(
      '#2 12.999 被拒绝并提示最多两位小数',
      !view.amountError.hidden && view.amountError.text === '金额最多两位小数。',
      view.amountError.text
    );
    check('#2 12.999 不新增记录', view.rows.length === 0 && view.total === '0.00', view.rows.length + '/' + view.total);

    await submitAmount(cdp, '1.005');
    view = await snapshot(cdp);
    check(
      '#2 1.005 被拒绝并提示最多两位小数',
      !view.amountError.hidden && view.amountError.text === '金额最多两位小数。',
      view.amountError.text
    );

    await submitAmount(cdp, '0.001');
    view = await snapshot(cdp);
    check(
      '#2 0.001 提示小数位而不是必须大于 0',
      view.amountError.text === '金额最多两位小数。' && !view.amountError.text.includes('必须大于 0'),
      view.amountError.text
    );
    check('#2 0.001 不新增记录', view.rows.length === 0 && view.total === '0.00', view.rows.length + '/' + view.total);

    await addEntry(cdp, '12.3', '交通', '打车');
    view = await snapshot(cdp);
    check('#2 12.3 正常记账并按 1230 分存储', view.total === '12.30' && view.rows.length === 1, view.total + '/' + view.rows.length);
    check('#2 12.3 存储为 1230 分', JSON.parse(view.stored).entries[0].amount === 1230, view.stored);
    check('#2 12.3 展示为两位小数', view.rows[0].amountText === '¥12.30', view.rows[0].amountText);

    await addEntry(cdp, '1.10', '购物', '纸巾');
    view = await snapshot(cdp);
    check(
      '#2 1.10 正常记账并按 110 分存储',
      view.total === '13.40' && JSON.parse(view.stored).entries[0].amount === 110,
      view.total
    );

    await cdp.evaluate('localStorage.clear(); true');
    await reloadPage(cdp);
    await addEntry(cdp, '0.1', '餐饮', '早餐');
    await addEntry(cdp, '0.2', '餐饮', '加餐');
    view = await snapshot(cdp);
    check('#2 0.1 + 0.2 合计仍为 0.30', view.total === '0.30', view.total);

    // ---------- #11：记账人 ----------
    await cdp.evaluate('localStorage.clear(); true');
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#11 默认记账人「我」进入表单并选中',
      view.bookkeeperOptions.join(',') === '我' && view.bookkeeperSelectValue === '我',
      view.bookkeeperOptions.join(',') + '/' + view.bookkeeperSelectValue
    );
    check(
      '#11 明细筛选默认全部记账人',
      view.filterBookkeeperValue === '' && view.filterBookkeeperTexts[0] === '全部记账人',
      view.filterBookkeeperTexts.join(',')
    );

    await openSettings(cdp);
    view = await snapshot(cdp);
    check(
      '#11 设置弹层默认显示分类标签',
      view.settingsTab === 'tab-categories' && view.bookkeeperPanelVisible === false,
      view.settingsTab
    );

    await openBookkeeperTab(cdp);
    view = await snapshot(cdp);
    check(
      '#11 记账人标签页展示默认记账人',
      view.bookkeeperPanelVisible &&
        view.settingsTab === 'tab-bookkeepers' &&
        view.settingsBookkeepers.length === 1 &&
        view.settingsBookkeepers[0].name === '我',
      view.settingsTab + '/' + view.settingsBookkeepers.map((row) => row.name).join(',')
    );
    check(
      '#11 默认记账人带默认标记',
      !!view.settingsBookkeepers.find((row) => row.name === '我' && row.isDefault)
    );

    await addBookkeeper(cdp, '   ');
    view = await snapshot(cdp);
    check(
      '#11 空记账人名被拒并提示中文',
      !view.bookkeeperError.hidden && view.bookkeeperError.text === '记账人名称不能为空。',
      view.bookkeeperError.text
    );
    check('#11 空记账名不写入', view.settingsBookkeepers.length === 1, view.settingsBookkeepers.length);

    await addBookkeeper(cdp, '　我　');
    view = await snapshot(cdp);
    check(
      '#11 全角空格重复记账人名被拒',
      !view.bookkeeperError.hidden && view.bookkeeperError.text === '已存在同名记账人。',
      view.bookkeeperError.text
    );
    check('#11 重复记账名不写入', view.settingsBookkeepers.length === 1, view.settingsBookkeepers.length);

    await addBookkeeper(cdp, '一'.repeat(13));
    view = await snapshot(cdp);
    check(
      '#11 超长记账人名被拒并提示中文',
      !view.bookkeeperError.hidden && view.bookkeeperError.text === '记账人名称不能超过 12 个字符。',
      view.bookkeeperError.text
    );
    check('#11 超长记账名不写入', view.settingsBookkeepers.length === 1, view.settingsBookkeepers.length);

    await addBookkeeper(cdp, '　未　指定　');
    view = await snapshot(cdp);
    check(
      '#11 保留名「未指定」被拒并提示中文',
      !view.bookkeeperError.hidden &&
        view.bookkeeperError.text === '「未指定」是保留名称，请换一个名称。',
      view.bookkeeperError.text
    );
    check('#11 带空格的保留名不写入', view.settingsBookkeepers.length === 1, view.settingsBookkeepers.length);

    await addBookkeeper(cdp, '小明');
    view = await snapshot(cdp);
    check(
      '#11 新增记账人出现在设置列表',
      view.settingsBookkeepers.map((row) => row.name).includes('小明'),
      view.settingsBookkeepers.map((row) => row.name).join(',')
    );
    check('#11 新增记账人出现在表单下拉', view.bookkeeperOptions.includes('小明'), view.bookkeeperOptions.join(','));
    check(
      '#11 新增记账人出现在筛选下拉',
      view.filterBookkeeperOptions.includes('小明'),
      view.filterBookkeeperOptions.join(',')
    );
    check('#11 新增记账人后弹出提示', view.toastVisible && view.toastText.includes('已添加记账人'), view.toastText);
    check(
      '#11 记账人配置带版本号并写入存储',
      JSON.parse(view.bookkeeperStored).version === 1 &&
        JSON.parse(view.bookkeeperStored).bookkeepers.includes('小明') &&
        JSON.parse(view.bookkeeperStored).default === '我',
      view.bookkeeperStored
    );

    await addBookkeeper(cdp, '小红');
    await addBookkeeper(cdp, '临时');
    view = await snapshot(cdp);
    check('#11 记账人列表累计 4 项', view.settingsBookkeepers.length === 4, view.settingsBookkeepers.length);
    await closeSettings(cdp);

    await addEntry(cdp, '10.00', '餐饮', '早餐', '小明');
    await addEntry(cdp, '20.00', '交通', '地铁', '我');
    view = await snapshot(cdp);
    check(
      '#11 记账时按所选记账人写入',
      view.rows.length === 2 &&
        view.rows.some((row) => row.amountCents === 1000 && row.bookkeeper === '小明') &&
        view.rows.some((row) => row.amountCents === 2000 && row.bookkeeper === '我'),
      view.rows.map((row) => row.amountCents + ':' + row.bookkeeper).join(',')
    );
    check(
      '#11 明细显示每条记录的记账人',
      view.rows.some((row) => row.bookkeeperText === '记账人 小明') &&
        view.rows.some((row) => row.bookkeeperText === '记账人 我'),
      view.rows.map((row) => row.bookkeeperText).join(',')
    );
    check(
      '#11 记账人字段随记录持久化',
      JSON.parse(view.stored).entries.filter((item) => item.bookkeeper === '小明').length === 1 &&
        JSON.parse(view.stored).entries.filter((item) => item.bookkeeper === '我').length === 1,
      view.stored
    );

    // 普通撤销恢复仍保留记账人
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="2000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#11 删除记录后出现撤销', view.toastVisible && view.undoVisible && view.rows.length === 1, view.toastText);
    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check(
      '#11 撤销后记录与记账人一起恢复',
      view.rows.length === 2 &&
        view.rows.some((row) => row.amountCents === 2000 && row.bookkeeper === '我') &&
        view.total === '30.00',
      view.total + '/' + view.rows.map((row) => row.bookkeeper).join(',')
    );

    // 记账人选择失效时给出中文提示并聚焦该选择框
    await cdp.evaluate(`(() => {
      const select = document.getElementById('bookkeeper');
      const option = document.createElement('option');
      option.value = '幽灵记账人';
      option.textContent = '幽灵记账人';
      select.appendChild(option);
      select.value = '幽灵记账人';
      document.getElementById('amount').value = '1';
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#11 无效记账人显示中文错误提示',
      !view.bookkeeperFieldError.hidden &&
        view.bookkeeperFieldError.text === '请选择有效的记账人。',
      view.bookkeeperFieldError.text
    );
    check(
      '#11 无效记账人聚焦到记账人选择框',
      view.focusedId === 'bookkeeper' && view.bookkeeperFieldError.ariaInvalid === 'true',
      view.focusedId
    );
    check('#11 无效记账人不新增记录', view.rows.length === 2 && view.total === '30.00', view.total);
    await cdp.evaluate("document.getElementById('bookkeeper').value = '我'; true");

    await selectBookkeeperFilter(cdp, '小明');
    view = await snapshot(cdp);
    check(
      '#11 按记账人筛选只显示该记账人的记录',
      view.filterBookkeeperValue === '小明' && view.rows.length === 1 && view.rows[0].bookkeeper === '小明',
      view.filterBookkeeperValue + '/' + view.rows.length
    );
    check('#11 按记账人筛选后计数正确', view.listCount === '1 / 2 笔记录', view.listCount);
    await selectBookkeeperFilter(cdp, '');
    view = await snapshot(cdp);
    check('#11 清除记账人筛选后恢复全部记录', view.filterBookkeeperValue === '' && view.rows.length === 2);

    // 分类筛选与记账人筛选同时生效
    await selectFilter(cdp, '餐饮');
    view = await snapshot(cdp);
    check(
      '#11 先按分类筛选命中一笔',
      view.filterValue === '餐饮' && view.rows.length === 1 && view.rows[0].amountCents === 1000,
      view.filterValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    await selectBookkeeperFilter(cdp, '小明');
    view = await snapshot(cdp);
    check(
      '#11 分类与记账人筛选同时生效',
      view.filterValue === '餐饮' &&
        view.filterBookkeeperValue === '小明' &&
        view.rows.length === 1 &&
        view.rows[0].amountCents === 1000 &&
        view.rows[0].bookkeeper === '小明',
      view.filterValue + '/' + view.filterBookkeeperValue + '/' + view.rows.length
    );
    await selectFilter(cdp, '交通');
    view = await snapshot(cdp);
    check(
      '#11 两个筛选无交集时显示空状态',
      view.rows.length === 0 && view.emptyVisible && view.listCount === '0 / 2 笔记录',
      view.rows.length + '/' + view.listCount
    );
    await selectBookkeeperFilter(cdp, '');
    view = await snapshot(cdp);
    check(
      '#11 清除记账人筛选后分类筛选仍生效',
      view.filterValue === '交通' && view.rows.length === 1 && view.rows[0].amountCents === 2000,
      view.filterValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    await selectFilter(cdp, '');
    view = await snapshot(cdp);
    check(
      '#11 清除全部筛选后恢复两条记录',
      view.filterValue === '' && view.filterBookkeeperValue === '' && view.rows.length === 2,
      view.rows.length
    );

    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await renameBookkeeper(cdp, '小明', '小李');
    view = await snapshot(cdp);
    check(
      '#11 改名后设置列表显示新名',
      view.settingsBookkeepers.map((row) => row.name).includes('小李') &&
        !view.settingsBookkeepers.map((row) => row.name).includes('小明'),
      view.settingsBookkeepers.map((row) => row.name).join(',')
    );
    check(
      '#11 改名后表单与筛选下拉同步',
      view.bookkeeperOptions.includes('小李') &&
        !view.bookkeeperOptions.includes('小明') &&
        view.filterBookkeeperOptions.includes('小李'),
      view.bookkeeperOptions.join(',')
    );
    check(
      '#11 改名后历史记录显示新名',
      view.rows.some((row) => row.amountCents === 1000 && row.bookkeeper === '小李' && row.bookkeeperText === '记账人 小李'),
      view.rows.map((row) => row.amountCents + ':' + row.bookkeeper).join(',')
    );
    check(
      '#11 改名后记录与配置持久化新名',
      JSON.parse(view.stored).entries.some((item) => item.amount === 1000 && item.bookkeeper === '小李') &&
        JSON.parse(view.bookkeeperStored).bookkeepers.includes('小李'),
      view.bookkeeperStored
    );
    check('#11 改名后提示', view.toastText.includes('已将「小明」改名为「小李」'), view.toastText);

    await renameBookkeeper(cdp, '小李', ' 我 ');
    view = await snapshot(cdp);
    let bookkeeperRow = view.settingsBookkeepers.find((row) => row.name === '小李');
    check(
      '#11 改成已有记账人被拒',
      !!bookkeeperRow && bookkeeperRow.error === '已存在同名记账人。',
      bookkeeperRow && bookkeeperRow.error
    );
    check('#11 重名改名不影响历史记录', view.rows.some((row) => row.amountCents === 1000 && row.bookkeeper === '小李'));
    await clickBookkeeperAction(cdp, '小李', 'cancel');

    await renameBookkeeper(cdp, '小李', '   ');
    view = await snapshot(cdp);
    bookkeeperRow = view.settingsBookkeepers.find((row) => row.name === '小李');
    check(
      '#11 改成空记账名被拒',
      !!bookkeeperRow && bookkeeperRow.error === '记账人名称不能为空。',
      bookkeeperRow && bookkeeperRow.error
    );
    await clickBookkeeperAction(cdp, '小李', 'cancel');

    await renameBookkeeper(cdp, '小李', ' 未　指定 ');
    view = await snapshot(cdp);
    bookkeeperRow = view.settingsBookkeepers.find((row) => row.name === '小李');
    check(
      '#11 改名成保留名被拒并提示',
      !!bookkeeperRow && bookkeeperRow.error === '「未指定」是保留名称，请换一个名称。',
      bookkeeperRow && bookkeeperRow.error
    );
    check('#11 保留名改名不影响历史记录', view.rows.some((row) => row.amountCents === 1000 && row.bookkeeper === '小李'));
    await clickBookkeeperAction(cdp, '小李', 'cancel');
    await closeSettings(cdp);

    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#11 刷新后记账人配置仍在',
      view.bookkeeperOptions.join(',') === '我,小李,小红,临时' && view.bookkeeperSelectValue === '我',
      view.bookkeeperOptions.join(',')
    );
    check(
      '#11 刷新后记录与记账人仍在',
      view.rows.length === 2 &&
        view.rows.some((row) => row.amountCents === 1000 && row.bookkeeper === '小李') &&
        view.rows.some((row) => row.amountCents === 2000 && row.bookkeeper === '我'),
      view.rows.map((row) => row.amountCents + ':' + row.bookkeeper).join(',')
    );

    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await clickBookkeeperAction(cdp, '小红', 'delete');
    view = await snapshot(cdp);
    check(
      '#11 删除未使用的记账人成功',
      !view.settingsBookkeepers.map((row) => row.name).includes('小红'),
      view.settingsBookkeepers.map((row) => row.name).join(',')
    );
    check(
      '#11 删除后表单与筛选下拉同步消失',
      !view.bookkeeperOptions.includes('小红') && !view.filterBookkeeperOptions.includes('小红')
    );
    check('#11 删除记账人提示', view.toastText.includes('已删除记账人「小红」'), view.toastText);

    await clickBookkeeperAction(cdp, '小李', 'delete');
    view = await snapshot(cdp);
    bookkeeperRow = view.settingsBookkeepers.find((row) => row.name === '小李');
    check(
      '#11 删除使用中的记账人被拦下并提示笔数',
      !!bookkeeperRow &&
        bookkeeperRow.error.includes('还有 1 笔记录') &&
        bookkeeperRow.error.includes('无法删除'),
      bookkeeperRow && bookkeeperRow.error
    );
    check(
      '#11 使用中的记账人及其记录保留',
      view.settingsBookkeepers.map((row) => row.name).includes('小李') &&
        view.rows.some((row) => row.bookkeeper === '小李')
    );

    // 撤销窗口内改名/删除记账人：撤销条应消失，避免恢复出过期记账人
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="2000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#11 删除记录后提供撤销', view.toastVisible && view.undoVisible && view.total === '10.00', view.total);
    await renameBookkeeper(cdp, '小李', '小李子');
    view = await snapshot(cdp);
    check(
      '#11 改名记账人后撤销条消失',
      !view.undoVisible && view.toastText.includes('改名为'),
      view.undoVisible + '/' + view.toastText
    );
    check(
      '#11 改名后历史记录显示最新名字',
      view.rows.some((row) => row.amountCents === 1000 && row.bookkeeper === '小李子'),
      view.rows.map((row) => row.bookkeeper).join(',')
    );
    await closeSettings(cdp);

    await cdp.evaluate(`(() => {
      const button = document.querySelector('#entry-list .entry button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check('#11 删除最后一笔后出现撤销', view.toastVisible && view.undoVisible && view.total === '0.00', view.total);
    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await clickBookkeeperAction(cdp, '临时', 'delete');
    view = await snapshot(cdp);
    check(
      '#11 删除记账人后撤销条消失',
      !view.undoVisible && view.toastText.includes('已删除记账人'),
      view.undoVisible + '/' + view.toastText
    );
    check('#11 临时记账人已删除', !view.settingsBookkeepers.map((row) => row.name).includes('临时'));

    await clickBookkeeperAction(cdp, '小李子', 'delete');
    view = await snapshot(cdp);
    check(
      '#11 无记录使用的记账人可继续删除',
      view.settingsBookkeepers.map((row) => row.name).join(',') === '我',
      view.settingsBookkeepers.map((row) => row.name).join(',')
    );
    await clickBookkeeperAction(cdp, '我', 'delete');
    view = await snapshot(cdp);
    bookkeeperRow = view.settingsBookkeepers.find((row) => row.name === '我');
    check(
      '#11 删除最后一个记账人被拒并提示',
      !!bookkeeperRow && bookkeeperRow.error === '至少要保留一个记账人。',
      bookkeeperRow && bookkeeperRow.error
    );
    check(
      '#11 最后一个记账人仍保留且表单有选项',
      view.settingsBookkeepers.length === 1 &&
        view.bookkeeperOptions.join(',') === '我' &&
        view.bookkeeperSelectValue === '我',
      view.bookkeeperOptions.join(',')
    );
    await closeSettings(cdp);

    // 旧数据没有记账人：显示未指定，不参与改名/删除统计，合计与分类统计不变
    const unassignedEntries = [
      { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
      { id: 'new-1', amount: 1000, category: '交通', date: '2026-12-01', note: '新记录', bookkeeper: '我' }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.BOOKKEEPER_STORAGE_KEY,
        ${JSON.stringify(JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], default: '我' }))}
      );
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(unassignedEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    const oldRow = view.rows.find((row) => row.id === 'old-1');
    check(
      '#11 旧记录没有记账人时显示未指定',
      !!oldRow && oldRow.bookkeeper === '' && oldRow.bookkeeperText === '未指定',
      oldRow && oldRow.bookkeeperText
    );
    check('#11 旧记录不影响合计', view.total === '22.34', view.total);
    check(
      '#11 旧记录不影响分类统计',
      sameStats(view.stats, { 餐饮: 1234, 交通: 1000 }),
      JSON.stringify(statsMap(view.stats))
    );
    check(
      '#11 存在未指定记录时筛选提供未指定',
      view.filterBookkeeperOptions.includes('__unassigned__') &&
        view.filterBookkeeperTexts.includes('未指定'),
      view.filterBookkeeperTexts.join(',')
    );
    await selectBookkeeperFilter(cdp, '__unassigned__');
    view = await snapshot(cdp);
    check(
      '#11 筛选未指定只显示旧记录',
      view.filterBookkeeperValue === '__unassigned__' && view.rows.length === 1 && view.rows[0].id === 'old-1',
      view.filterBookkeeperValue + '/' + view.rows.length
    );
    await selectBookkeeperFilter(cdp, '');

    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await clickBookkeeperAction(cdp, '小明', 'delete');
    view = await snapshot(cdp);
    check(
      '#11 未指定记录不参与删除统计',
      !view.settingsBookkeepers.map((row) => row.name).includes('小明') && view.rows.length === 2,
      view.settingsBookkeepers.map((row) => row.name).join(',')
    );
    await renameBookkeeper(cdp, '我', '本人');
    view = await snapshot(cdp);
    check(
      '#11 改名不影响未指定的旧记录',
      view.rows.some((row) => row.id === 'new-1' && row.bookkeeper === '本人') &&
        view.rows.some((row) => row.id === 'old-1' && row.bookkeeper === '' && row.bookkeeperText === '未指定'),
      view.rows.map((row) => row.id + ':' + row.bookkeeper).join(',')
    );
    await closeSettings(cdp);

    // 坏记账人配置回退默认记账人
    await cdp.evaluate(
      "localStorage.setItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY, JSON.stringify({version:1,bookkeepers:[]})); true"
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#11 空记账人列表回退默认记账人',
      view.heading === '记账本' && view.bookkeeperOptions.join(',') === '我' && view.bookkeeperSelectValue === '我',
      view.bookkeeperOptions.join(',')
    );
    check(
      '#11 坏记账人配置提示可见',
      view.bannerVisible && view.bannerText.includes('记账人设置无法读取'),
      view.bannerText
    );
    check(
      '#11 坏配置下记录仍展示且旧记录仍未指定',
      view.rows.length === 2 && view.rows.some((row) => row.id === 'old-1' && row.bookkeeperText === '未指定'),
      view.rows.map((row) => row.id + ':' + row.bookkeeper).join(',')
    );

    await cdp.evaluate(
      "localStorage.setItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY, '{not valid json'); true"
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#11 损坏的记账人 JSON 不白屏',
      view.heading === '记账本' &&
        view.formPresent &&
        view.bookkeeperOptions.join(',') === '我' &&
        view.bannerText.includes('记账人设置无法读取'),
      view.bannerText
    );

    // 记账人数量上限：50 个可用，第 51 个被拒并有提示
    const manyBookkeepers = ['我'];
    for (let i = 1; i <= 48; i += 1) {
      manyBookkeepers.push('人' + String(i).padStart(2, '0'));
    }
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.BOOKKEEPER_STORAGE_KEY,
        ${JSON.stringify(JSON.stringify({ version: 1, bookkeepers: manyBookkeepers, default: '我' }))}
      );
      localStorage.removeItem(window.LedgerCore.STORAGE_KEY);
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#11 49 个记账人全部进入表单下拉',
      view.bookkeeperOptions.length === 49,
      view.bookkeeperOptions.length
    );

    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    view = await snapshot(cdp);
    check('#11 记账人列表显示 49 项', view.settingsBookkeepers.length === 49, view.settingsBookkeepers.length);

    await addBookkeeper(cdp, '第五十');
    view = await snapshot(cdp);
    check(
      '#11 第 50 个记账人可添加',
      view.settingsBookkeepers.length === 50 && view.bookkeeperOptions.includes('第五十'),
      view.settingsBookkeepers.length + '/' + view.bookkeeperOptions.join(',')
    );

    await addBookkeeper(cdp, '第五十一');
    view = await snapshot(cdp);
    check(
      '#11 第 51 个记账人被拒并提示',
      !view.bookkeeperError.hidden && view.bookkeeperError.text === '记账人数量已达上限（最多 50 个）。',
      view.bookkeeperError.text
    );
    check(
      '#11 超限记账人未写入',
      view.settingsBookkeepers.length === 50 && !view.bookkeeperOptions.includes('第五十一'),
      view.settingsBookkeepers.length
    );
    await closeSettings(cdp);

    // 420px 移动端可用
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await cdp.evaluate('localStorage.clear(); true');
    await reloadPage(cdp);
    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await delay(100);
    const mobileBookkeeperView = await cdp.evaluate(`(() => {
      const dialog = document.getElementById('settings-dialog');
      const rect = dialog.getBoundingClientRect();
      const input = document.getElementById('new-bookkeeper');
      return {
        open: !document.getElementById('settings-backdrop').hidden,
        panelVisible: !document.getElementById('bookkeeper-panel').hidden,
        width: rect.width,
        inputWidth: input.getBoundingClientRect().width,
        formSelectWidth: document.getElementById('bookkeeper').getBoundingClientRect().width,
        scrollWidth: document.documentElement.scrollWidth,
        rows: document.querySelectorAll('#bookkeeper-list .bookkeeper-row').length
      };
    })()`);
    check(
      '#11 420px 移动端记账人设置可用',
      mobileBookkeeperView.open &&
        mobileBookkeeperView.panelVisible &&
        mobileBookkeeperView.width <= 420 &&
        mobileBookkeeperView.inputWidth > 0 &&
        mobileBookkeeperView.formSelectWidth > 0 &&
        mobileBookkeeperView.rows === 1,
      JSON.stringify(mobileBookkeeperView)
    );
    check(
      '#11 420px 移动端记账人设置无横向溢出',
      mobileBookkeeperView.scrollWidth <= 421,
      mobileBookkeeperView.scrollWidth
    );
    await closeSettings(cdp);
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // ---------- #14：记账心情 ----------
    await cdp.evaluate(`(() => {
      localStorage.clear();
      localStorage.setItem(
        window.LedgerCore.BOOKKEEPER_STORAGE_KEY,
        JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], default: '我' })
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#14 表单心情默认未记录',
      view.moodSelectValue === '' && view.moodOptionTexts[0] === '未记录',
      view.moodSelectValue + '/' + view.moodOptionTexts[0]
    );
    check(
      '#14 表单心情提供四种固定选项',
      view.moodOptions.join(',') === ',happy,calm,heartache,impulsive' &&
        view.moodOptionTexts.join(',') === '未记录,😄 开心,🙂 平静,😣 心疼,😡 冲动',
      view.moodOptions.join(',') + '/' + view.moodOptionTexts.join(',')
    );
    check(
      '#14 心情筛选提供全部、未记录与四种心情',
      view.filterMoodValue === '' &&
        view.filterMoodOptions.join(',') === ',__unrecorded__,happy,calm,heartache,impulsive' &&
        view.filterMoodTexts[0] === '全部心情' &&
        view.filterMoodTexts[1] === '未记录' &&
        view.filterMoodTexts.slice(2).join(',') === '😄 开心,🙂 平静,😣 心疼,😡 冲动',
      view.filterMoodOptions.join(',') + '/' + view.filterMoodTexts.join(',')
    );

    await addEntry(cdp, '10.00', '餐饮', '开心的一笔', '我', 'happy');
    await addEntry(cdp, '20.00', '交通', '心疼的一笔', '我', 'heartache');
    await addEntry(cdp, '5.00', '餐饮', '没有心情', '我', '');
    await addEntry(cdp, '7.00', '餐饮', '平静的一笔', '小明', 'calm');
    view = await snapshot(cdp);
    check(
      '#14 选心情记账不阻断提交',
      view.rows.length === 4 && view.total === '42.00',
      view.rows.length + '/' + view.total
    );
    check(
      '#14 明细显示每条记录的心情',
      view.rows.find((row) => row.amountCents === 1000).moodText === '😄 开心' &&
        view.rows.find((row) => row.amountCents === 2000).moodText === '😣 心疼' &&
        view.rows.find((row) => row.amountCents === 700).moodText === '🙂 平静',
      view.rows.map((row) => row.amountCents + ':' + row.moodText).join(',')
    );
    check(
      '#14 不选心情显示未记录',
      view.rows.find((row) => row.amountCents === 500).moodText === '未记录' &&
        view.rows.find((row) => row.amountCents === 500).mood === '',
      view.rows.find((row) => row.amountCents === 500).moodText
    );

    const moodStored = JSON.parse(view.stored);
    check(
      '#14 心情以内部值持久化，未选保持缺字段',
      moodStored.entries.filter((item) => item.mood === 'happy').length === 1 &&
        moodStored.entries.filter((item) => item.mood === 'heartache').length === 1 &&
        moodStored.entries.filter((item) => item.mood === 'calm').length === 1 &&
        moodStored.entries.filter((item) => item.amount === 500 && !('mood' in item)).length === 1,
      JSON.stringify(moodStored.entries.map((item) => item.amount + ':' + item.mood))
    );
    check(
      '#14 心情不影响合计与分类统计',
      view.total === '42.00' && sameStats(view.stats, { 餐饮: 2200, 交通: 2000 }),
      view.total + '/' + JSON.stringify(statsMap(view.stats))
    );
    check('#14 表单提交后心情回到未记录', view.moodSelectValue === '', view.moodSelectValue);

    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#14 刷新后心情仍在',
      view.rows.length === 4 &&
        view.rows.find((row) => row.amountCents === 1000).moodText === '😄 开心' &&
        view.rows.find((row) => row.amountCents === 500).moodText === '未记录',
      view.rows.map((row) => row.amountCents + ':' + row.moodText).join(',')
    );
    check(
      '#14 刷新后合计与分类统计不变',
      view.total === '42.00' && sameStats(view.stats, { 餐饮: 2200, 交通: 2000 }),
      view.total + '/' + JSON.stringify(statsMap(view.stats))
    );

    await selectMoodFilter(cdp, 'happy');
    view = await snapshot(cdp);
    check(
      '#14 按心情筛选只显示对应记录',
      view.filterMoodValue === 'happy' && view.rows.length === 1 && view.rows[0].amountCents === 1000,
      view.filterMoodValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    check('#14 心情筛选计数正确', view.listCount === '1 / 4 笔记录', view.listCount);
    await selectMoodFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check(
      '#14 筛选未记录只显示没有心情的记录',
      view.filterMoodValue === '__unrecorded__' && view.rows.length === 1 && view.rows[0].amountCents === 500,
      view.filterMoodValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    await selectMoodFilter(cdp, 'calm');
    view = await snapshot(cdp);
    check(
      '#14 筛选平静只显示对应记录',
      view.rows.length === 1 && view.rows[0].amountCents === 700 && view.rows[0].moodText === '🙂 平静',
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectMoodFilter(cdp, 'impulsive');
    view = await snapshot(cdp);
    check(
      '#14 心情筛选无结果时显示空状态',
      view.rows.length === 0 && view.emptyVisible && view.listCount === '0 / 4 笔记录',
      view.rows.length + '/' + view.listCount
    );
    await selectMoodFilter(cdp, '');
    view = await snapshot(cdp);
    check('#14 清除心情筛选恢复全部', view.filterMoodValue === '' && view.rows.length === 4);

    // 三滤镜叠加：分类 × 记账人 × 心情
    await selectFilter(cdp, '餐饮');
    await selectBookkeeperFilter(cdp, '我');
    await selectMoodFilter(cdp, 'happy');
    view = await snapshot(cdp);
    check(
      '#14 分类×记账人×心情同时生效',
      view.filterValue === '餐饮' &&
        view.filterBookkeeperValue === '我' &&
        view.filterMoodValue === 'happy' &&
        view.rows.length === 1 &&
        view.rows[0].amountCents === 1000,
      view.filterValue + '/' + view.filterBookkeeperValue + '/' + view.filterMoodValue + '/' + view.rows.length
    );
    await selectMoodFilter(cdp, 'calm');
    view = await snapshot(cdp);
    check(
      '#14 三滤镜无交集时显示空状态',
      view.rows.length === 0 && view.emptyVisible && view.listCount === '0 / 4 笔记录',
      view.rows.length + '/' + view.listCount
    );
    // 换一种选择顺序得到相同结果
    await selectMoodFilter(cdp, '');
    await selectFilter(cdp, '');
    await selectMoodFilter(cdp, 'happy');
    await selectFilter(cdp, '餐饮');
    await selectBookkeeperFilter(cdp, '我');
    view = await snapshot(cdp);
    check(
      '#14 筛选顺序不影响结果',
      view.rows.length === 1 && view.rows[0].amountCents === 1000,
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectBookkeeperFilter(cdp, '小明');
    view = await snapshot(cdp);
    check(
      '#14 分类×小明×开心无结果',
      view.rows.length === 0 && view.emptyVisible,
      view.rows.length
    );
    await selectBookkeeperFilter(cdp, '');
    await selectMoodFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check(
      '#14 分类筛选可与未记录心情叠加',
      view.filterValue === '餐饮' &&
        view.filterMoodValue === '__unrecorded__' &&
        view.rows.length === 1 &&
        view.rows[0].amountCents === 500,
      view.filterValue + '/' + view.filterMoodValue + '/' + view.rows.length
    );
    await selectFilter(cdp, '');
    await selectMoodFilter(cdp, '');
    view = await snapshot(cdp);
    check('#14 清除全部筛选恢复四条记录', view.rows.length === 4, view.rows.length);

    // 撤销删除恢复心情
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="1000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#14 删除带心情的记录后可撤销',
      view.toastVisible && view.undoVisible && view.rows.length === 3 && view.total === '32.00',
      view.total
    );
    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check(
      '#14 撤销后心情一起恢复',
      view.rows.length === 4 &&
        view.rows.find((row) => row.amountCents === 1000).moodText === '😄 开心' &&
        view.total === '42.00',
      view.total + '/' + view.rows.map((row) => row.moodText).join(',')
    );
    check(
      '#14 撤销恢复后心情仍持久化',
      JSON.parse(view.stored).entries.some((item) => item.amount === 1000 && item.mood === 'happy'),
      view.stored
    );

    // 旧数据没有心情：显示未记录，不提示自动修复，合计与统计不变
    const legacyMoodEntries = [
      { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
      { id: 'old-2', amount: 1000, category: '交通', date: '2026-12-01', note: '旧记录', bookkeeper: '我' }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(legacyMoodEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#14 旧记录没有心情时显示未记录',
      view.rows.length === 2 && view.rows.every((row) => row.moodText === '未记录' && row.mood === ''),
      view.rows.map((row) => row.moodText).join(',')
    );
    check('#14 旧记录合计不受影响', view.total === '22.34', view.total);
    check(
      '#14 旧记录分类统计不受影响',
      sameStats(view.stats, { 餐饮: 1234, 交通: 1000 }),
      JSON.stringify(statsMap(view.stats))
    );
    check(
      '#14 旧记录缺心情不提示自动修复',
      !view.bannerVisible && !view.bannerText.includes('自动修复'),
      view.bannerVisible + '/' + view.bannerText
    );
    await selectMoodFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check('#14 旧记录全部归入未记录筛选', view.rows.length === 2, view.rows.length);
    await selectMoodFilter(cdp, '');

    // 非法心情按未记录处理：不白屏、不提示修复、不改写存储
    const invalidMoodEntries = [
      { id: 'bad-1', amount: 500, category: '餐饮', date: '2026-12-01', note: '', mood: 'ecstatic' },
      { id: 'bad-2', amount: 600, category: '餐饮', date: '2026-12-01', note: '', mood: 42 }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(invalidMoodEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#14 非法心情按未记录处理且不白屏',
      view.heading === '记账本' &&
        view.rows.length === 2 &&
        view.rows.every((row) => row.moodText === '未记录'),
      view.rows.map((row) => row.moodText).join(',')
    );
    check(
      '#14 非法心情不提示自动修复',
      !view.bannerVisible && !view.bannerText.includes('自动修复'),
      view.bannerText
    );
    const storedRaw = JSON.parse(view.stored);
    const storedMoods = (Array.isArray(storedRaw) ? storedRaw : storedRaw.entries).map(
      (item) => item.mood
    );
    check(
      '#14 非法心情不被改写',
      storedMoods[0] === 'ecstatic' && storedMoods[1] === 42,
      JSON.stringify(storedMoods)
    );
    check('#14 非法心情不影响合计', view.total === '11.00', view.total);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#14 非法心情重复加载结果一致',
      view.rows.length === 2 && view.rows.every((row) => row.moodText === '未记录') && view.total === '11.00',
      view.rows.length + '/' + view.total
    );

    // 420px 移动端心情可用
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await reloadPage(cdp);
    await delay(100);
    const mobileMoodView = await cdp.evaluate(`(() => {
      const formRect = document.getElementById('mood').getBoundingClientRect();
      const filterRect = document.getElementById('filter-mood').getBoundingClientRect();
      return {
        formWidth: formRect.width,
        formHeight: formRect.height,
        filterWidth: filterRect.width,
        filterHeight: filterRect.height,
        moodTexts: Array.from(document.querySelectorAll('#entry-list .entry-mood')).map(
          (node) => node.textContent
        ),
        scrollWidth: document.documentElement.scrollWidth
      };
    })()`);
    check(
      '#14 420px 移动端心情表单与筛选可用',
      mobileMoodView.formWidth > 0 &&
        mobileMoodView.formHeight > 0 &&
        mobileMoodView.filterWidth > 0 &&
        mobileMoodView.filterHeight > 0 &&
        mobileMoodView.moodTexts.length === 2,
      JSON.stringify(mobileMoodView)
    );
    check(
      '#14 420px 移动端无横向溢出',
      mobileMoodView.scrollWidth <= 421,
      mobileMoodView.scrollWidth
    );
    await addEntry(cdp, '3.00', '餐饮', '移动端', '我', 'happy');
    view = await snapshot(cdp);
    check(
      '#14 420px 移动端可选心情记账',
      view.rows.length === 3 && view.rows.find((row) => row.amountCents === 300).moodText === '😄 开心',
      view.rows.map((row) => row.amountCents + ':' + row.moodText).join(',')
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#14 移动端记录刷新后心情仍在',
      view.rows.find((row) => row.amountCents === 300).moodText === '😄 开心',
      view.rows.map((row) => row.moodText).join(',')
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // ---------- #15：记账天气 ----------
    await cdp.evaluate(`(() => {
      localStorage.clear();
      localStorage.setItem(
        window.LedgerCore.BOOKKEEPER_STORAGE_KEY,
        JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], default: '我' })
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#15 表单天气默认未记录',
      view.weatherSelectValue === '' && view.weatherOptionTexts[0] === '未记录',
      view.weatherSelectValue + '/' + view.weatherOptionTexts[0]
    );
    check(
      '#15 表单天气提供五种固定选项',
      view.weatherOptions.join(',') === ',sunny,cloudy,overcast,rain,snow' &&
        view.weatherOptionTexts.join(',') === '未记录,☀️ 晴,⛅ 多云,☁️ 阴,🌧️ 雨,❄️ 雪',
      view.weatherOptions.join(',') + '/' + view.weatherOptionTexts.join(',')
    );
    check(
      '#15 天气筛选提供全部、未记录与五种天气',
      view.filterWeatherValue === '' &&
        view.filterWeatherOptions.join(',') === ',__unrecorded__,sunny,cloudy,overcast,rain,snow' &&
        view.filterWeatherTexts[0] === '全部天气' &&
        view.filterWeatherTexts[1] === '未记录' &&
        view.filterWeatherTexts.slice(2).join(',') === '☀️ 晴,⛅ 多云,☁️ 阴,🌧️ 雨,❄️ 雪',
      view.filterWeatherOptions.join(',') + '/' + view.filterWeatherTexts.join(',')
    );

    await addEntry(cdp, '10.00', '餐饮', '晴天的一笔', '我', 'happy', 'sunny');
    await addEntry(cdp, '20.00', '交通', '雨天的一笔', '我', 'heartache', 'rain');
    await addEntry(cdp, '5.00', '餐饮', '没有天气', '我', '', '');
    await addEntry(cdp, '7.00', '餐饮', '多云的一笔', '小明', 'calm', 'cloudy');
    view = await snapshot(cdp);
    check(
      '#15 选天气记账不阻断提交',
      view.rows.length === 4 && view.total === '42.00',
      view.rows.length + '/' + view.total
    );
    check(
      '#15 明细显示每条记录的天气',
      view.rows.find((row) => row.amountCents === 1000).weatherText === '☀️ 晴' &&
        view.rows.find((row) => row.amountCents === 2000).weatherText === '🌧️ 雨' &&
        view.rows.find((row) => row.amountCents === 700).weatherText === '⛅ 多云',
      view.rows.map((row) => row.amountCents + ':' + row.weatherText).join(',')
    );
    check(
      '#15 不选天气显示未记录',
      view.rows.find((row) => row.amountCents === 500).weatherText === '未记录' &&
        view.rows.find((row) => row.amountCents === 500).weather === '',
      view.rows.find((row) => row.amountCents === 500).weatherText
    );

    const weatherStored = JSON.parse(view.stored);
    check(
      '#15 天气以内部值持久化，未选保持缺字段',
      weatherStored.entries.filter((item) => item.weather === 'sunny').length === 1 &&
        weatherStored.entries.filter((item) => item.weather === 'rain').length === 1 &&
        weatherStored.entries.filter((item) => item.weather === 'cloudy').length === 1 &&
        weatherStored.entries.filter((item) => item.amount === 500 && !('weather' in item)).length === 1,
      JSON.stringify(weatherStored.entries.map((item) => item.amount + ':' + item.weather))
    );
    check(
      '#15 天气不影响合计与分类统计',
      view.total === '42.00' && sameStats(view.stats, { 餐饮: 2200, 交通: 2000 }),
      view.total + '/' + JSON.stringify(statsMap(view.stats))
    );
    check('#15 表单提交后天气回到未记录', view.weatherSelectValue === '', view.weatherSelectValue);

    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#15 刷新后天气仍在',
      view.rows.length === 4 &&
        view.rows.find((row) => row.amountCents === 1000).weatherText === '☀️ 晴' &&
        view.rows.find((row) => row.amountCents === 500).weatherText === '未记录',
      view.rows.map((row) => row.amountCents + ':' + row.weatherText).join(',')
    );
    check(
      '#15 刷新后合计与分类统计不变',
      view.total === '42.00' && sameStats(view.stats, { 餐饮: 2200, 交通: 2000 }),
      view.total + '/' + JSON.stringify(statsMap(view.stats))
    );

    await selectWeatherFilter(cdp, 'sunny');
    view = await snapshot(cdp);
    check(
      '#15 按天气筛选只显示对应记录',
      view.filterWeatherValue === 'sunny' && view.rows.length === 1 && view.rows[0].amountCents === 1000,
      view.filterWeatherValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    check('#15 天气筛选计数正确', view.listCount === '1 / 4 笔记录', view.listCount);
    await selectWeatherFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check(
      '#15 筛选未记录只显示没有天气的记录',
      view.filterWeatherValue === '__unrecorded__' && view.rows.length === 1 && view.rows[0].amountCents === 500,
      view.filterWeatherValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    await selectWeatherFilter(cdp, 'cloudy');
    view = await snapshot(cdp);
    check(
      '#15 筛选多云只显示对应记录',
      view.rows.length === 1 && view.rows[0].amountCents === 700 && view.rows[0].weatherText === '⛅ 多云',
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectWeatherFilter(cdp, 'snow');
    view = await snapshot(cdp);
    check(
      '#15 天气筛选无结果时显示空状态与对应文案',
      view.rows.length === 0 &&
        view.emptyVisible &&
        view.emptyText === '「❄️ 雪」下还没有记录。' &&
        view.listCount === '0 / 4 笔记录',
      view.rows.length + '/' + view.emptyText + '/' + view.listCount
    );
    await selectWeatherFilter(cdp, '');
    view = await snapshot(cdp);
    check('#15 清除天气筛选恢复全部', view.filterWeatherValue === '' && view.rows.length === 4);

    // 四滤镜叠加：分类 × 记账人 × 心情 × 天气
    await selectFilter(cdp, '餐饮');
    await selectBookkeeperFilter(cdp, '我');
    await selectMoodFilter(cdp, 'happy');
    await selectWeatherFilter(cdp, 'sunny');
    view = await snapshot(cdp);
    check(
      '#15 分类×记账人×心情×天气同时生效',
      view.filterValue === '餐饮' &&
        view.filterBookkeeperValue === '我' &&
        view.filterMoodValue === 'happy' &&
        view.filterWeatherValue === 'sunny' &&
        view.rows.length === 1 &&
        view.rows[0].amountCents === 1000,
      [view.filterValue, view.filterBookkeeperValue, view.filterMoodValue, view.filterWeatherValue, view.rows.length].join('/')
    );
    await selectWeatherFilter(cdp, 'rain');
    view = await snapshot(cdp);
    check(
      '#15 四滤镜无交集时显示空状态',
      view.rows.length === 0 && view.emptyVisible && view.listCount === '0 / 4 笔记录',
      view.rows.length + '/' + view.listCount
    );
    // 换一种选择顺序得到相同结果
    await selectWeatherFilter(cdp, '');
    await selectFilter(cdp, '');
    await selectWeatherFilter(cdp, 'sunny');
    await selectFilter(cdp, '餐饮');
    await selectBookkeeperFilter(cdp, '我');
    await selectMoodFilter(cdp, 'happy');
    view = await snapshot(cdp);
    check(
      '#15 四滤镜筛选顺序不影响结果',
      view.rows.length === 1 && view.rows[0].amountCents === 1000,
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectBookkeeperFilter(cdp, '小明');
    await selectMoodFilter(cdp, 'calm');
    await selectWeatherFilter(cdp, 'cloudy');
    view = await snapshot(cdp);
    check(
      '#15 换一组四滤镜命中另一条记录',
      view.rows.length === 1 && view.rows[0].amountCents === 700,
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectBookkeeperFilter(cdp, '我');
    await selectMoodFilter(cdp, '__unrecorded__');
    await selectWeatherFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check(
      '#15 分类筛选可与未记录心情、未记录天气叠加',
      view.filterValue === '餐饮' &&
        view.filterMoodValue === '__unrecorded__' &&
        view.filterWeatherValue === '__unrecorded__' &&
        view.rows.length === 1 &&
        view.rows[0].amountCents === 500,
      [view.filterValue, view.filterMoodValue, view.filterWeatherValue, view.rows.length].join('/')
    );
    await selectFilter(cdp, '');
    await selectBookkeeperFilter(cdp, '');
    await selectMoodFilter(cdp, '');
    await selectWeatherFilter(cdp, '');
    view = await snapshot(cdp);
    check('#15 清除全部筛选恢复四条记录', view.rows.length === 4, view.rows.length);

    // 撤销删除恢复天气
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="1000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#15 删除带天气的记录后可撤销',
      view.toastVisible && view.undoVisible && view.rows.length === 3 && view.total === '32.00',
      view.total
    );
    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check(
      '#15 撤销后天气一起恢复',
      view.rows.length === 4 &&
        view.rows.find((row) => row.amountCents === 1000).weatherText === '☀️ 晴' &&
        view.total === '42.00',
      view.total + '/' + view.rows.map((row) => row.weatherText).join(',')
    );
    check(
      '#15 撤销恢复后天气仍持久化',
      JSON.parse(view.stored).entries.some((item) => item.amount === 1000 && item.weather === 'sunny'),
      view.stored
    );

    // 旧数据没有天气：显示未记录，不提示自动修复，合计与统计不变
    const legacyWeatherEntries = [
      { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
      { id: 'old-2', amount: 1000, category: '交通', date: '2026-12-01', note: '旧记录', bookkeeper: '我' }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(legacyWeatherEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#15 旧记录没有天气时显示未记录',
      view.rows.length === 2 && view.rows.every((row) => row.weatherText === '未记录' && row.weather === ''),
      view.rows.map((row) => row.weatherText).join(',')
    );
    check('#15 旧记录合计不受影响', view.total === '22.34', view.total);
    check(
      '#15 旧记录分类统计不受影响',
      sameStats(view.stats, { 餐饮: 1234, 交通: 1000 }),
      JSON.stringify(statsMap(view.stats))
    );
    check(
      '#15 旧记录缺天气不提示自动修复',
      !view.bannerVisible && !view.bannerText.includes('自动修复'),
      view.bannerVisible + '/' + view.bannerText
    );
    await selectWeatherFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check('#15 旧记录全部归入未记录筛选', view.rows.length === 2, view.rows.length);
    await selectWeatherFilter(cdp, '');

    // 非法天气（含大小写错误）按未记录处理：不白屏、不提示修复、不改写存储
    const invalidWeatherEntries = [
      { id: 'bad-1', amount: 500, category: '餐饮', date: '2026-12-01', note: '', weather: 'Sunny' },
      { id: 'bad-2', amount: 600, category: '餐饮', date: '2026-12-01', note: '', weather: 42 }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(invalidWeatherEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#15 非法天气按未记录处理且不白屏',
      view.heading === '记账本' &&
        view.rows.length === 2 &&
        view.rows.every((row) => row.weatherText === '未记录'),
      view.rows.map((row) => row.weatherText).join(',')
    );
    check(
      '#15 非法天气不提示自动修复',
      !view.bannerVisible && !view.bannerText.includes('自动修复'),
      view.bannerText
    );
    const storedWeatherRaw = JSON.parse(view.stored);
    const storedWeathers = (Array.isArray(storedWeatherRaw) ? storedWeatherRaw : storedWeatherRaw.entries).map(
      (item) => item.weather
    );
    check(
      '#15 非法天气不被改写',
      storedWeathers[0] === 'Sunny' && storedWeathers[1] === 42,
      JSON.stringify(storedWeathers)
    );
    check('#15 非法天气不影响合计', view.total === '11.00', view.total);
    await selectWeatherFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check('#15 非法天气归入未记录筛选', view.rows.length === 2, view.rows.length);
    await selectWeatherFilter(cdp, '');
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#15 非法天气重复加载结果一致',
      view.rows.length === 2 && view.rows.every((row) => row.weatherText === '未记录') && view.total === '11.00',
      view.rows.length + '/' + view.total
    );

    // 420px 移动端天气可用
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await reloadPage(cdp);
    await delay(100);
    const mobileWeatherView = await cdp.evaluate(`(() => {
      const formRect = document.getElementById('weather').getBoundingClientRect();
      const filterRect = document.getElementById('filter-weather').getBoundingClientRect();
      return {
        formWidth: formRect.width,
        formHeight: formRect.height,
        filterWidth: filterRect.width,
        filterHeight: filterRect.height,
        weatherTexts: Array.from(document.querySelectorAll('#entry-list .entry-weather')).map(
          (node) => node.textContent
        ),
        scrollWidth: document.documentElement.scrollWidth
      };
    })()`);
    check(
      '#15 420px 移动端天气表单与筛选可用',
      mobileWeatherView.formWidth > 0 &&
        mobileWeatherView.formHeight > 0 &&
        mobileWeatherView.filterWidth > 0 &&
        mobileWeatherView.filterHeight > 0 &&
        mobileWeatherView.weatherTexts.length === 2,
      JSON.stringify(mobileWeatherView)
    );
    check(
      '#15 420px 移动端无横向溢出',
      mobileWeatherView.scrollWidth <= 421,
      mobileWeatherView.scrollWidth
    );
    await addEntry(cdp, '3.00', '餐饮', '移动端天气', '我', '', 'snow');
    view = await snapshot(cdp);
    check(
      '#15 420px 移动端可选天气记账',
      view.rows.length === 3 && view.rows.find((row) => row.amountCents === 300).weatherText === '❄️ 雪',
      view.rows.map((row) => row.amountCents + ':' + row.weatherText).join(',')
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#15 移动端记录刷新后天气仍在',
      view.rows.find((row) => row.amountCents === 300).weatherText === '❄️ 雪',
      view.rows.map((row) => row.weatherText).join(',')
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // ---------- #16：记账地点 ----------
    await cdp.evaluate(`(() => {
      localStorage.clear();
      localStorage.setItem(
        window.LedgerCore.BOOKKEEPER_STORAGE_KEY,
        JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], default: '我' })
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check('#16 表单地点默认为空', view.placeValue === '', view.placeValue);
    check(
      '#16 地点筛选默认全部并包含未记录',
      view.filterPlaceValue === '' &&
        view.filterPlaceOptions.join(',') === ',__unrecorded__' &&
        view.filterPlaceTexts.join(',') === '全部地点,未记录',
      view.filterPlaceOptions.join(',') + '/' + view.filterPlaceTexts.join(',')
    );

    // 只有空白：中文提示、不写入、聚焦地点输入
    await cdp.evaluate(`(() => {
      document.getElementById('amount').value = '10';
      document.getElementById('place').value = '   ';
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 只有空白的地点被拒绝并提示中文',
      !view.placeError.hidden && view.placeError.text === '地点不能只有空格，请填写内容或留空。',
      view.placeError.text
    );
    check('#16 空白地点不新增记录', view.rows.length === 0 && view.total === '0.00', view.total);
    check(
      '#16 空白地点聚焦地点输入并标记 aria-invalid',
      view.focusedId === 'place' && view.placeError.ariaInvalid === 'true',
      view.focusedId + '/' + view.placeError.ariaInvalid
    );

    await cdp.evaluate(`(() => {
      const input = document.getElementById('place');
      input.value = '一'.repeat(21);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 超过 20 个字符的地点被拒绝并提示中文',
      !view.placeError.hidden && view.placeError.text === '地点不能超过 20 个字符。',
      view.placeError.text
    );
    check('#16 超长地点不新增记录', view.rows.length === 0 && view.total === '0.00', view.total);

    await cdp.evaluate(`(() => {
      const input = document.getElementById('place');
      input.value = '未记录';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 「未记录」作为地点被拒并提示中文',
      !view.placeError.hidden && view.placeError.text === '「未记录」是保留名称，请换一个地点。',
      view.placeError.text
    );
    check(
      '#16 保留名「未记录」不新增记录',
      view.rows.length === 0 && view.total === '0.00',
      view.rows.length + '/' + view.total
    );

    await cdp.evaluate(`(() => {
      const input = document.getElementById('place');
      input.value = '__unrecorded__';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 内部筛选值作为地点被拒并提示中文',
      !view.placeError.hidden &&
        view.placeError.text === '「__unrecorded__」是系统保留值，请换一个地点。',
      view.placeError.text
    );
    check(
      '#16 保留名 __unrecorded__ 不新增记录',
      view.rows.length === 0 && view.total === '0.00',
      view.rows.length + '/' + view.total
    );

    await addEntry(cdp, '10.00', '餐饮', '公司午饭', '我', 'happy', 'sunny', '公司');
    await addEntry(cdp, '20.00', '交通', '地铁回家', '我', 'calm', 'rain', '地铁站');
    await addEntry(cdp, '5.00', '餐饮', '没填地点', '我', '', '', '');
    await addEntry(cdp, '7.00', '餐饮', '小明公司', '小明', 'happy', 'cloudy', ' 公司 ');
    view = await snapshot(cdp);
    check(
      '#16 选地点记账不阻断提交',
      view.rows.length === 4 && view.total === '42.00',
      view.rows.length + '/' + view.total
    );
    check(
      '#16 明细显示每条记录的地点，未填显示未记录',
      view.rows.find((row) => row.amountCents === 1000).placeText === '公司' &&
        view.rows.find((row) => row.amountCents === 2000).placeText === '地铁站' &&
        view.rows.find((row) => row.amountCents === 500).placeText === '未记录' &&
        view.rows.find((row) => row.amountCents === 500).place === '',
      view.rows.map((row) => row.amountCents + ':' + row.placeText).join(',')
    );
    const placeStored = JSON.parse(view.stored);
    check(
      '#16 地点随记录持久化并去掉首尾空格',
      placeStored.entries.filter((item) => item.amount === 1000 && item.place === '公司').length === 1 &&
        placeStored.entries.filter((item) => item.amount === 700 && item.place === '公司').length === 1 &&
        placeStored.entries.filter((item) => item.amount === 500 && !('place' in item)).length === 1,
      JSON.stringify(placeStored.entries.map((item) => item.amount + ':' + item.place))
    );
    check(
      '#16 地点筛选选项由记录动态生成并按中文排序',
      view.filterPlaceOptions.join(',') === ',__unrecorded__,地铁站,公司' &&
        view.filterPlaceTexts.join(',') === '全部地点,未记录,地铁站,公司',
      view.filterPlaceOptions.join(',') + '/' + view.filterPlaceTexts.join(',')
    );
    check('#16 表单提交后地点输入清空', view.placeValue === '', view.placeValue);
    check(
      '#16 地点不影响合计与分类统计',
      view.total === '42.00' && sameStats(view.stats, { 餐饮: 2200, 交通: 2000 }),
      view.total + '/' + JSON.stringify(statsMap(view.stats))
    );

    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#16 刷新后地点仍在',
      view.rows.length === 4 &&
        view.rows.find((row) => row.amountCents === 1000).placeText === '公司' &&
        view.rows.find((row) => row.amountCents === 2000).placeText === '地铁站' &&
        view.rows.find((row) => row.amountCents === 500).placeText === '未记录',
      view.rows.map((row) => row.amountCents + ':' + row.placeText).join(',')
    );
    check(
      '#16 刷新后合计与分类统计不变',
      view.total === '42.00' && sameStats(view.stats, { 餐饮: 2200, 交通: 2000 }),
      view.total + '/' + JSON.stringify(statsMap(view.stats))
    );

    await selectPlaceFilter(cdp, '公司');
    view = await snapshot(cdp);
    check(
      '#16 按地点筛选只显示对应记录',
      view.filterPlaceValue === '公司' &&
        view.rows.length === 2 &&
        view.rows.every((row) => row.place === '公司') &&
        view.rows.map((row) => row.amountCents).sort((a, b) => a - b).join(',') === '700,1000',
      view.filterPlaceValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    check('#16 地点筛选计数正确', view.listCount === '2 / 4 笔记录', view.listCount);
    await selectPlaceFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check(
      '#16 筛选未记录只显示没有地点的记录',
      view.filterPlaceValue === '__unrecorded__' && view.rows.length === 1 && view.rows[0].amountCents === 500,
      view.filterPlaceValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    await selectPlaceFilter(cdp, '地铁站');
    view = await snapshot(cdp);
    check(
      '#16 筛选地铁站只显示对应记录',
      view.rows.length === 1 && view.rows[0].amountCents === 2000 && view.rows[0].placeText === '地铁站',
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectPlaceFilter(cdp, '');

    // 五滤镜叠加：分类 × 记账人 × 心情 × 天气 × 地点
    await selectFilter(cdp, '餐饮');
    await selectBookkeeperFilter(cdp, '我');
    await selectMoodFilter(cdp, 'happy');
    await selectWeatherFilter(cdp, 'sunny');
    await selectPlaceFilter(cdp, '公司');
    view = await snapshot(cdp);
    check(
      '#16 五滤镜同时生效',
      view.filterValue === '餐饮' &&
        view.filterBookkeeperValue === '我' &&
        view.filterMoodValue === 'happy' &&
        view.filterWeatherValue === 'sunny' &&
        view.filterPlaceValue === '公司' &&
        view.rows.length === 1 &&
        view.rows[0].amountCents === 1000,
      [
        view.filterValue,
        view.filterBookkeeperValue,
        view.filterMoodValue,
        view.filterWeatherValue,
        view.filterPlaceValue,
        view.rows.length
      ].join('/')
    );
    await selectWeatherFilter(cdp, 'rain');
    view = await snapshot(cdp);
    check(
      '#16 五滤镜无交集时显示空状态',
      view.rows.length === 0 &&
        view.emptyVisible &&
        view.emptyText === '当前筛选下还没有记录。' &&
        view.listCount === '0 / 4 笔记录',
      view.rows.length + '/' + view.emptyText + '/' + view.listCount
    );
    // 换一种选择顺序得到相同结果
    await selectWeatherFilter(cdp, '');
    await selectPlaceFilter(cdp, '');
    await selectFilter(cdp, '');
    await selectMoodFilter(cdp, '');
    await selectBookkeeperFilter(cdp, '');
    await selectPlaceFilter(cdp, '公司');
    await selectWeatherFilter(cdp, 'sunny');
    await selectMoodFilter(cdp, 'happy');
    await selectBookkeeperFilter(cdp, '我');
    await selectFilter(cdp, '餐饮');
    view = await snapshot(cdp);
    check(
      '#16 五滤镜筛选顺序不影响结果',
      view.rows.length === 1 && view.rows[0].amountCents === 1000,
      view.rows.map((row) => row.amountCents).join(',')
    );
    await selectFilter(cdp, '');
    await selectBookkeeperFilter(cdp, '');
    await selectMoodFilter(cdp, '');
    await selectWeatherFilter(cdp, '');
    await selectPlaceFilter(cdp, '');
    view = await snapshot(cdp);
    check('#16 清除全部筛选恢复四条记录', view.rows.length === 4, view.rows.length);

    // 选中地点后删除该地点的最后一条记录：筛选回退「全部」
    await selectPlaceFilter(cdp, '地铁站');
    view = await snapshot(cdp);
    check('#16 删除前按地点筛选命中一条', view.rows.length === 1 && view.rows[0].amountCents === 2000);
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="2000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 选中地点消失后筛选回退全部',
      view.filterPlaceValue === '' &&
        view.rows.length === 3 &&
        !view.filterPlaceOptions.includes('地铁站') &&
        view.listCount === '3 笔记录',
      view.filterPlaceValue + '/' + view.rows.length + '/' + view.filterPlaceOptions.join(',')
    );
    check('#16 删除带地点的记录后提供撤销', view.toastVisible && view.undoVisible, view.toastText);
    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check(
      '#16 撤销后地点一起恢复',
      view.rows.length === 4 &&
        view.rows.find((row) => row.amountCents === 2000).placeText === '地铁站' &&
        view.filterPlaceOptions.includes('地铁站') &&
        view.total === '42.00',
      view.total + '/' + view.rows.map((row) => row.placeText).join(',')
    );
    check(
      '#16 撤销恢复后地点仍持久化',
      JSON.parse(view.stored).entries.some((item) => item.amount === 2000 && item.place === '地铁站'),
      view.stored
    );

    // 单滤镜无结果时的空状态文案与所选地点一致
    await selectPlaceFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check('#16 未记录筛选先命中一条', view.rows.length === 1 && view.rows[0].amountCents === 500);
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="500"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 未记录筛选无结果时文案与筛选一致',
      view.filterPlaceValue === '__unrecorded__' &&
        view.rows.length === 0 &&
        view.emptyVisible &&
        view.emptyText === '「未记录」下还没有记录。' &&
        view.listCount === '0 / 3 笔记录',
      view.filterPlaceValue + '/' + view.emptyText + '/' + view.listCount
    );
    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check(
      '#16 撤销后未记录筛选恢复命中',
      view.filterPlaceValue === '__unrecorded__' && view.rows.length === 1 && view.rows[0].amountCents === 500,
      view.rows.length + '/' + view.filterPlaceValue
    );
    await selectPlaceFilter(cdp, '');

    // 地点仍有记录时筛选保持；最后一条被删后回退
    await selectPlaceFilter(cdp, '公司');
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="1000"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 地点仍有记录时筛选保持',
      view.filterPlaceValue === '公司' && view.rows.length === 1 && view.rows[0].amountCents === 700,
      view.filterPlaceValue + '/' + view.rows.map((row) => row.amountCents).join(',')
    );
    await cdp.evaluate(`(() => {
      const button = document.querySelector('.entry[data-amount="700"] button[data-action="delete"]');
      if (!button) throw new Error('未找到待删除记录');
      button.click();
      return true;
    })()`);
    view = await snapshot(cdp);
    check(
      '#16 地点最后一条记录删除后筛选回退全部',
      view.filterPlaceValue === '' &&
        !view.filterPlaceOptions.includes('公司') &&
        view.rows.length === 2 &&
        view.listCount === '2 笔记录',
      view.filterPlaceValue + '/' + view.rows.length + '/' + view.filterPlaceOptions.join(',')
    );
    await cdp.evaluate("document.getElementById('toast-undo').click(); true");
    view = await snapshot(cdp);
    check(
      '#16 撤销后记录与地点恢复且筛选保持全部',
      view.rows.length === 3 &&
        view.rows.find((row) => row.amountCents === 700).placeText === '公司' &&
        view.filterPlaceValue === '' &&
        view.total === '32.00',
      view.total + '/' + view.rows.map((row) => row.placeText).join(',')
    );

    // 旧数据没有地点：显示未记录，不提示自动修复，合计与统计不变
    const legacyPlaceEntries = [
      { id: 'old-1', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
      { id: 'old-2', amount: 1000, category: '交通', date: '2026-12-01', note: '旧记录', bookkeeper: '我' }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(legacyPlaceEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#16 旧记录没有地点时显示未记录',
      view.rows.length === 2 && view.rows.every((row) => row.placeText === '未记录' && row.place === ''),
      view.rows.map((row) => row.placeText).join(',')
    );
    check('#16 旧记录合计不受影响', view.total === '22.34', view.total);
    check(
      '#16 旧记录分类统计不受影响',
      sameStats(view.stats, { 餐饮: 1234, 交通: 1000 }),
      JSON.stringify(statsMap(view.stats))
    );
    check(
      '#16 旧记录缺地点不提示自动修复',
      !view.bannerVisible && !view.bannerText.includes('自动修复'),
      view.bannerVisible + '/' + view.bannerText
    );
    check(
      '#16 旧记录不改写存储',
      view.stored === JSON.stringify(legacyPlaceEntries),
      view.stored
    );
    check(
      '#16 旧记录下地点筛选只有全部与未记录',
      view.filterPlaceOptions.join(',') === ',__unrecorded__',
      view.filterPlaceOptions.join(',')
    );
    await selectPlaceFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check('#16 旧记录全部归入未记录筛选', view.rows.length === 2, view.rows.length);
    await selectPlaceFilter(cdp, '');

    // 非法地点（非字符串、超过 20 个码点、只有空白）按未记录处理：不白屏、不提示修复、不改写存储
    const invalidPlaceEntries = [
      { id: 'bad-1', amount: 500, category: '餐饮', date: '2026-12-01', note: '', place: 42 },
      { id: 'bad-2', amount: 600, category: '餐饮', date: '2026-12-01', note: '', place: '一'.repeat(21) },
      { id: 'bad-3', amount: 700, category: '餐饮', date: '2026-12-01', note: '', place: '   ' }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(invalidPlaceEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#16 非法地点按未记录处理且不白屏',
      view.heading === '记账本' &&
        view.rows.length === 3 &&
        view.rows.every((row) => row.placeText === '未记录'),
      view.rows.map((row) => row.placeText).join(',')
    );
    check(
      '#16 非法地点不提示自动修复',
      !view.bannerVisible && !view.bannerText.includes('自动修复'),
      view.bannerText
    );
    check(
      '#16 非法地点不被改写',
      view.stored === JSON.stringify(invalidPlaceEntries),
      view.stored
    );
    check('#16 非法地点不影响合计', view.total === '18.00', view.total);
    await selectPlaceFilter(cdp, '__unrecorded__');
    view = await snapshot(cdp);
    check('#16 非法地点归入未记录筛选', view.rows.length === 3, view.rows.length);
    await selectPlaceFilter(cdp, '');
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#16 非法地点重复加载结果一致',
      view.rows.length === 3 && view.rows.every((row) => row.placeText === '未记录') && view.total === '18.00',
      view.rows.length + '/' + view.total
    );

    // 420px 移动端地点可用
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await reloadPage(cdp);
    await delay(100);
    const mobilePlaceView = await cdp.evaluate(`(() => {
      const formRect = document.getElementById('place').getBoundingClientRect();
      const filterRect = document.getElementById('filter-place').getBoundingClientRect();
      return {
        formWidth: formRect.width,
        formHeight: formRect.height,
        filterWidth: filterRect.width,
        filterHeight: filterRect.height,
        placeTexts: Array.from(document.querySelectorAll('#entry-list .entry-place')).map(
          (node) => node.textContent
        ),
        scrollWidth: document.documentElement.scrollWidth
      };
    })()`);
    check(
      '#16 420px 移动端地点表单与筛选可用',
      mobilePlaceView.formWidth > 0 &&
        mobilePlaceView.formHeight > 0 &&
        mobilePlaceView.filterWidth > 0 &&
        mobilePlaceView.filterHeight > 0 &&
        mobilePlaceView.placeTexts.length === 3,
      JSON.stringify(mobilePlaceView)
    );
    check(
      '#16 420px 移动端无横向溢出',
      mobilePlaceView.scrollWidth <= 421,
      mobilePlaceView.scrollWidth
    );
    await addEntry(cdp, '3.00', '餐饮', '移动端地点', '我', '', '', '移动端');
    view = await snapshot(cdp);
    check(
      '#16 420px 移动端可填地点记账',
      view.rows.length === 4 && view.rows.find((row) => row.amountCents === 300).placeText === '移动端',
      view.rows.map((row) => row.amountCents + ':' + row.placeText).join(',')
    );
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '#16 移动端记录刷新后地点仍在',
      view.rows.find((row) => row.amountCents === 300).placeText === '移动端',
      view.rows.map((row) => row.placeText).join(',')
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    await cdp.evaluate(`(() => {
      localStorage.clear();
      localStorage.setItem(
        window.LedgerCore.BOOKKEEPER_STORAGE_KEY,
        JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], default: '我' })
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '头像注册表固定 8 项且内部值唯一',
      view.avatarValues.length === 8 &&
        new Set(view.avatarValues).size === 8 &&
        view.avatarValues.join(',') === 'fox,cat,dog,panda,rabbit,bear,koala,tiger',
      view.avatarValues.join(',')
    );
    const defaultMe = await cdp.evaluate("window.LedgerCore.defaultAvatarFor('我')");
    const defaultMeEmoji = view.avatarEmojis[view.avatarValues.indexOf(defaultMe)];

    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    view = await snapshot(cdp);
    let meRow = view.settingsBookkeepers.find((row) => row.name === '我');
    check(
      '设置里每行显示按名字分配的默认头像并提供选择框',
      !!meRow &&
        meRow.avatar === defaultMe &&
        meRow.avatarEmoji === defaultMeEmoji &&
        meRow.avatarEmoji !== '',
      meRow && meRow.avatar + '/' + meRow.avatarEmoji
    );
    check(
      '头像选择框带记账人名字的无障碍标签',
      !!meRow && meRow.avatarLabel === '记账人「我」的头像',
      meRow && meRow.avatarLabel
    );
    check(
      '头像选择框提供全部固定选项',
      !!meRow &&
        meRow.avatarOptions.join(',') === 'fox,cat,dog,panda,rabbit,bear,koala,tiger' &&
        meRow.avatarOptionTexts[0] === '🦊 狐狸',
      meRow && meRow.avatarOptionTexts.join(',')
    );

    await selectBookkeeperAvatar(cdp, '我', 'fox');
    await selectBookkeeperAvatar(cdp, '小明', 'cat');
    view = await snapshot(cdp);
    meRow = view.settingsBookkeepers.find((row) => row.name === '我');
    const mingRow = view.settingsBookkeepers.find((row) => row.name === '小明');
    check(
      '改头像后设置行立即显示对应 emoji',
      !!meRow &&
        meRow.avatar === 'fox' &&
        meRow.avatarEmoji === '🦊' &&
        !!mingRow &&
        mingRow.avatar === 'cat' &&
        mingRow.avatarEmoji === '🐱',
      (meRow && meRow.avatarEmoji) + '/' + (mingRow && mingRow.avatarEmoji)
    );
    check(
      '头像以内部值写入记账人配置',
      JSON.stringify(JSON.parse(view.bookkeeperStored).avatars) ===
        JSON.stringify({ 我: 'fox', 小明: 'cat' }),
      view.bookkeeperStored
    );
    await closeSettings(cdp);

    await addEntry(cdp, '10.00', '餐饮', '我的早饭', '我');
    await addEntry(cdp, '20.00', '交通', '小明的地铁', '小明');
    view = await snapshot(cdp);
    const myDetailRow = view.rows.find((row) => row.amountCents === 1000);
    const mingDetailRow = view.rows.find((row) => row.amountCents === 2000);
    check(
      '明细行在记账人前显示头像并带 data-bookkeeper-avatar',
      !!myDetailRow &&
        myDetailRow.bookkeeper === '我' &&
        myDetailRow.bookkeeperAvatar === 'fox' &&
        myDetailRow.bookkeeperAvatarText === '🦊' &&
        !!mingDetailRow &&
        mingDetailRow.bookkeeperAvatar === 'cat' &&
        mingDetailRow.bookkeeperAvatarText === '🐱',
      (myDetailRow && myDetailRow.bookkeeperAvatarText) + '/' + (mingDetailRow && mingDetailRow.bookkeeperAvatarText)
    );

    await reloadPage(cdp);
    view = await snapshot(cdp);
    check(
      '刷新后明细头像仍在',
      view.rows.find((row) => row.amountCents === 1000).bookkeeperAvatar === 'fox' &&
        view.rows.find((row) => row.amountCents === 2000).bookkeeperAvatar === 'cat',
      view.rows.map((row) => row.amountCents + ':' + row.bookkeeperAvatar).join(',')
    );
    check(
      '刷新后配置头像仍在',
      JSON.parse(view.bookkeeperStored).avatars.我 === 'fox' &&
        JSON.parse(view.bookkeeperStored).avatars.小明 === 'cat',
      view.bookkeeperStored
    );

    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await renameBookkeeper(cdp, '小明', '小刚');
    view = await snapshot(cdp);
    const renamedAvatarRow = view.settingsBookkeepers.find((row) => row.name === '小刚');
    check(
      '改名后头像跟着搬到新名字',
      !!renamedAvatarRow && renamedAvatarRow.avatar === 'cat' && renamedAvatarRow.avatarEmoji === '🐱',
      renamedAvatarRow && renamedAvatarRow.avatar
    );
    check(
      '改名后配置里头像键也随之更新',
      JSON.parse(view.bookkeeperStored).avatars.小刚 === 'cat' &&
        !('小明' in JSON.parse(view.bookkeeperStored).avatars),
      view.bookkeeperStored
    );
    check(
      '改名后明细行头像跟着走',
      view.rows.some(
        (row) => row.amountCents === 2000 && row.bookkeeper === '小刚' && row.bookkeeperAvatar === 'cat'
      ),
      view.rows.map((row) => row.amountCents + ':' + row.bookkeeper + ':' + row.bookkeeperAvatar).join(',')
    );

    await addBookkeeper(cdp, '临时');
    await selectBookkeeperAvatar(cdp, '临时', 'panda');
    view = await snapshot(cdp);
    check(
      '新增记账人可选择头像并写入配置',
      JSON.parse(view.bookkeeperStored).avatars.临时 === 'panda',
      view.bookkeeperStored
    );
    await clickBookkeeperAction(cdp, '临时', 'delete');
    view = await snapshot(cdp);
    check(
      '删除记账人后配置里不再有该头像',
      !('临时' in JSON.parse(view.bookkeeperStored).avatars) &&
        !view.settingsBookkeepers.some((row) => row.name === '临时'),
      view.bookkeeperStored
    );
    await closeSettings(cdp);

    const legacyAvatarEntries = [
      { id: 'old-avatar', amount: 1234, category: '餐饮', date: '2026-12-01', note: '旧记录' },
      { id: 'new-avatar', amount: 1000, category: '交通', date: '2026-12-01', note: '新记录', bookkeeper: '我' }
    ];
    await cdp.evaluate(`(() => {
      localStorage.setItem(
        window.LedgerCore.STORAGE_KEY,
        ${JSON.stringify(JSON.stringify(legacyAvatarEntries))}
      );
      return true;
    })()`);
    await reloadPage(cdp);
    view = await snapshot(cdp);
    const oldAvatarRow = view.rows.find((row) => row.id === 'old-avatar');
    check(
      '旧记录没有记账人时显示中性头像',
      !!oldAvatarRow &&
        oldAvatarRow.bookkeeperAvatarText === '👤' &&
        oldAvatarRow.bookkeeperAvatar === '' &&
        oldAvatarRow.bookkeeperText === '未指定',
      oldAvatarRow && oldAvatarRow.bookkeeperAvatarText + '/' + oldAvatarRow.bookkeeperText
    );
    check('中性头像不写进存储', view.stored === JSON.stringify(legacyAvatarEntries), view.stored);
    check('旧记录加载不提示数据修复', !view.bannerVisible, view.bannerText);
    check(
      '有记账人的记录仍显示配置头像',
      view.rows.find((row) => row.id === 'new-avatar').bookkeeperAvatar === 'fox',
      view.rows.map((row) => row.id + ':' + row.bookkeeperAvatar).join(',')
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await openSettings(cdp);
    await openBookkeeperTab(cdp);
    await delay(100);
    const mobileAvatarView = await cdp.evaluate(`(() => {
      const dialog = document.getElementById('settings-dialog');
      const rect = dialog.getBoundingClientRect();
      const select = document.querySelector('#bookkeeper-list .bookkeeper-row .avatar-select');
      const selectRect = select ? select.getBoundingClientRect() : null;
      return {
        open: !document.getElementById('settings-backdrop').hidden,
        width: rect.width,
        selectWidth: selectRect ? selectRect.width : 0,
        selectHeight: selectRect ? selectRect.height : 0,
        avatarTexts: Array.from(document.querySelectorAll('#entry-list .entry-avatar')).map(
          (node) => node.textContent
        ),
        scrollWidth: document.documentElement.scrollWidth
      };
    })()`);
    check(
      '420px 移动端头像设置可用',
      mobileAvatarView.open &&
        mobileAvatarView.width <= 420 &&
        mobileAvatarView.selectWidth > 0 &&
        mobileAvatarView.selectHeight > 0 &&
        mobileAvatarView.avatarTexts.length === 2,
      JSON.stringify(mobileAvatarView)
    );
    check(
      '420px 移动端头像不造成横向溢出',
      mobileAvatarView.scrollWidth <= 421,
      mobileAvatarView.scrollWidth
    );
    await closeSettings(cdp);
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // ---------- 皮肤 ----------
    const skinLedger = await cdp.evaluate(`(() => ({
      entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
      categories: localStorage.getItem(window.LedgerCore.CATEGORY_STORAGE_KEY),
      bookkeepers: localStorage.getItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY),
      total: document.getElementById('total-amount').textContent,
      count: document.getElementById('total-count').textContent
    }))()`);

    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-skins').click();
      return true;
    })()`);
    await delay(100);
    let skinView = await cdp.evaluate(`(() => {
      const panel = document.getElementById('skin-panel');
      const cards = Array.from(document.querySelectorAll('#skin-list .skin-option'));
      return {
        panelVisible: !panel.hidden,
        categoriesPanelHidden: document.getElementById('category-panel').hidden,
        bookkeeperPanelHidden: document.getElementById('bookkeeper-panel').hidden,
        tabActive: document.getElementById('tab-skins').classList.contains('is-active'),
        tabAria: document.getElementById('tab-skins').getAttribute('aria-selected'),
        cards: cards.map((card) => ({
          value: card.dataset.skinChoice,
          label: (card.querySelector('.skin-option-name').firstChild || {}).nodeValue || '',
          desc: card.querySelector('.skin-option-desc').textContent,
          active: card.classList.contains('is-active'),
          pressed: card.getAttribute('aria-pressed'),
          swatches: card.querySelectorAll('.skin-swatch span').length,
          state: (card.querySelector('.skin-option-state') || {}).textContent || '',
          price: (card.querySelector('.skin-option-price') || {}).textContent || '',
          locked: card.classList.contains('is-locked')
        })),
        skin: document.documentElement.dataset.skin || '',
        schemeMeta: document.querySelector('meta[name="color-scheme"]').content,
        themeMeta: document.querySelector('meta[name="theme-color"]').content,
        bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
        skinStored: localStorage.getItem(window.LedgerCore.SKIN_STORAGE_KEY)
      };
    })()`);
    check(
      '设置里有「皮肤」页签，显示四张固定皮肤卡片',
      skinView.panelVisible &&
        skinView.categoriesPanelHidden &&
        skinView.bookkeeperPanelHidden &&
        skinView.tabActive &&
        skinView.tabAria === 'true' &&
        skinView.cards.map((card) => card.value).join(',') === 'ink,paper,matcha,sakura' &&
        skinView.cards.map((card) => card.label).join(',') === '墨夜,纸白,抹茶,樱花' &&
        skinView.cards.every((card) => card.desc.length > 0 && card.swatches === 3),
      skinView.cards.map((card) => card.value).join(',')
    );
    check(
      '默认皮肤为墨夜且标记使用中',
      skinView.skin === 'ink' &&
        skinView.cards.filter((card) => card.active).length === 1 &&
        skinView.cards.find((card) => card.value === 'ink').active &&
        skinView.cards.find((card) => card.value === 'ink').pressed === 'true' &&
        skinView.cards.filter((card) => card.value !== 'ink').every((card) => card.pressed === 'false') &&
        skinView.bgVar === '#0a0d12' &&
        skinView.schemeMeta === 'dark' &&
        skinView.skinStored === null,
      skinView.skin + '/' + skinView.bgVar + '/' + skinView.schemeMeta
    );
    check(
      '零积分时三款付费皮肤显示锁定与所需积分，墨夜免费可用',
      skinView.cards.filter((card) => card.locked).map((card) => card.value).join(',') ===
        'paper,matcha,sakura' &&
        skinView.cards.find((card) => card.value === 'ink').locked === false &&
        skinView.cards.find((card) => card.value === 'ink').state === '使用中' &&
        skinView.cards.find((card) => card.value === 'paper').price === '需要 100 积分兑换' &&
        skinView.cards.find((card) => card.value === 'matcha').price === '需要 200 积分兑换' &&
        skinView.cards.find((card) => card.value === 'sakura').price === '需要 400 积分兑换' &&
        skinView.cards.every((card) => card.active || card.state === ''),
      skinView.cards.map((card) => card.value + ':' + card.price).join('|')
    );

    // 零积分点未解锁的皮肤：只提示所需积分，不切换、不记账。
    await cdp.evaluate(`(() => {
      document.querySelector('#skin-list .skin-option[data-skin-choice="paper"]').click();
      return true;
    })()`);
    await delay(50);
    const shopMiss = await cdp.evaluate(`(() => ({
      skin: document.documentElement.dataset.skin || '',
      toastVisible: !document.getElementById('toast').hidden,
      toastText: document.getElementById('toast-message').textContent,
      pointsStored: localStorage.getItem(window.LedgerCore.POINTS_STORAGE_KEY),
      skinStored: localStorage.getItem(window.LedgerCore.SKIN_STORAGE_KEY)
    }))()`);
    check(
      '积分不足时点击锁定皮肤只提示所需积分，不切换也不记账',
      shopMiss.skin === 'ink' &&
        shopMiss.toastVisible &&
        shopMiss.toastText === '积分不足，需要 100 积分' &&
        shopMiss.pointsStored === null &&
        shopMiss.skinStored === null,
      shopMiss.skin + '/' + shopMiss.toastText
    );

    // 用连续十天的签到事件攒够 100 分，再兑换「纸白」。
    const seededCount = await cdp.evaluate(`(() => {
      const events = [];
      const push = (date) => {
        events.push({ id: 'checkin:' + date, type: 'checkin', amount: 10, at: '' });
      };
      for (let day = 28; day <= 30; day += 1) push('2026-11-' + String(day).padStart(2, '0'));
      for (let day = 1; day <= 7; day += 1) push('2026-12-' + String(day).padStart(2, '0'));
      localStorage.setItem(window.LedgerCore.POINTS_STORAGE_KEY, JSON.stringify({ version: 1, events: events }));
      return events.length;
    })()`);
    await reloadPage(cdp);
    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-skins').click();
      return true;
    })()`);
    await delay(100);
    await cdp.evaluate(`(() => {
      document.querySelector('#skin-list .skin-option[data-skin-choice="paper"]').click();
      return true;
    })()`);
    await delay(50);
    skinView = await cdp.evaluate(`(() => {
      const active = Array.from(document.querySelectorAll('#skin-list .skin-option.is-active'));
      return {
        skin: document.documentElement.dataset.skin || '',
        schemeMeta: document.querySelector('meta[name="color-scheme"]').content,
        themeMeta: document.querySelector('meta[name="theme-color"]').content,
        colorScheme: getComputedStyle(document.documentElement).colorScheme,
        bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
        activeValues: active.map((card) => card.dataset.skinChoice),
        activePressed: active.length === 1 ? active[0].getAttribute('aria-pressed') : '',
        skinStored: localStorage.getItem(window.LedgerCore.SKIN_STORAGE_KEY),
        points: document.getElementById('points-balance').textContent,
        pointsStored: localStorage.getItem(window.LedgerCore.POINTS_STORAGE_KEY),
        cards: Array.from(document.querySelectorAll('#skin-list .skin-option')).map((card) => ({
          value: card.dataset.skinChoice,
          active: card.classList.contains('is-active'),
          locked: card.classList.contains('is-locked'),
          state: (card.querySelector('.skin-option-state') || {}).textContent || '',
          price: (card.querySelector('.skin-option-price') || {}).textContent || ''
        })),
        toastVisible: !document.getElementById('toast').hidden,
        toastText: document.getElementById('toast-message').textContent,
        entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
        categories: localStorage.getItem(window.LedgerCore.CATEGORY_STORAGE_KEY),
        bookkeepers: localStorage.getItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY),
        total: document.getElementById('total-amount').textContent,
        count: document.getElementById('total-count').textContent
      };
    })()`);
    check(
      '设置里点击「纸白」立即生效：data-skin、CSS 变量与 color-scheme 同步',
      skinView.skin === 'paper' &&
        skinView.bgVar === '#f6f3ed' &&
        skinView.colorScheme === 'light' &&
        skinView.schemeMeta === 'light' &&
        skinView.themeMeta === '#f6f3ed' &&
        skinView.activeValues.join(',') === 'paper' &&
        skinView.activePressed === 'true',
      JSON.stringify([skinView.skin, skinView.bgVar, skinView.colorScheme, skinView.schemeMeta])
    );
    const storedSkin = JSON.parse(skinView.skinStored || 'null');
    check(
      '切换皮肤写入独立存储键',
      !!storedSkin && storedSkin.version === 1 && storedSkin.skin === 'paper',
      skinView.skinStored
    );
    check(
      '兑换皮肤给出解锁提示',
      skinView.toastVisible && skinView.toastText === '已解锁皮肤「纸白」',
      skinView.toastText
    );
    const pointsAfterRedeem = JSON.parse(skinView.pointsStored || 'null');
    const lastPointsEvent =
      pointsAfterRedeem && Array.isArray(pointsAfterRedeem.events)
        ? pointsAfterRedeem.events[pointsAfterRedeem.events.length - 1]
        : null;
    check(
      '兑换扣掉 100 积分且只追加一条支出事件',
      skinView.points === '0' &&
        !!pointsAfterRedeem &&
        pointsAfterRedeem.version === 1 &&
        pointsAfterRedeem.events.length === seededCount + 1 &&
        !!lastPointsEvent &&
        lastPointsEvent.id === 'unlock:paper' &&
        lastPointsEvent.type === 'spend' &&
        lastPointsEvent.skin === 'paper' &&
        lastPointsEvent.amount === -100 &&
        typeof lastPointsEvent.at === 'string' &&
        lastPointsEvent.at.length > 0,
      skinView.points + '/' + JSON.stringify(lastPointsEvent)
    );
    check(
      '兑换后纸白变为使用中，墨夜变为已拥有，其余付费皮肤仍锁定',
      skinView.cards.find((card) => card.value === 'paper').active &&
        skinView.cards.find((card) => card.value === 'paper').state === '使用中' &&
        skinView.cards.find((card) => card.value === 'paper').price === '' &&
        skinView.cards.find((card) => card.value === 'ink').state === '已拥有' &&
        skinView.cards.find((card) => card.value === 'ink').locked === false &&
        skinView.cards.find((card) => card.value === 'matcha').locked &&
        skinView.cards.find((card) => card.value === 'matcha').price === '需要 200 积分兑换' &&
        skinView.cards.find((card) => card.value === 'sakura').locked &&
        skinView.cards.find((card) => card.value === 'sakura').state === '',
      skinView.cards.map((card) => card.value + ':' + card.state + ':' + card.price).join('|')
    );
    check(
      '切换皮肤不影响账本数据与合计',
      skinView.entries === skinLedger.entries &&
        skinView.categories === skinLedger.categories &&
        skinView.bookkeepers === skinLedger.bookkeepers &&
        skinView.total === skinLedger.total &&
        skinView.count === skinLedger.count,
      skinView.total + '/' + skinView.count
    );

    await reloadPage(cdp);
    skinView = await cdp.evaluate(`(() => ({
      skin: document.documentElement.dataset.skin || '',
      schemeMeta: document.querySelector('meta[name="color-scheme"]').content,
      themeMeta: document.querySelector('meta[name="theme-color"]').content,
      bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      skinStored: localStorage.getItem(window.LedgerCore.SKIN_STORAGE_KEY),
      pointsStored: localStorage.getItem(window.LedgerCore.POINTS_STORAGE_KEY),
      entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
      total: document.getElementById('total-amount').textContent
    }))()`);
    check(
      '刷新后皮肤保留为纸白',
      skinView.skin === 'paper' &&
        skinView.bgVar === '#f6f3ed' &&
        skinView.schemeMeta === 'light' &&
        skinView.themeMeta === '#f6f3ed' &&
        JSON.parse(skinView.skinStored).skin === 'paper',
      skinView.skin + '/' + skinView.bgVar
    );
    check(
      '刷新后账本数据不受皮肤影响',
      skinView.entries === skinLedger.entries && skinView.total === skinLedger.total,
      skinView.total
    );
    check(
      '刷新后积分与已兑换皮肤保持不变',
      skinView.pointsStored === JSON.stringify(pointsAfterRedeem),
      skinView.pointsStored
    );

    // 英文界面下的商店文案：已拥有的纸白显示 Owned，未解锁的抹茶显示价签。
    await cdp.evaluate(
      `localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' })); true`
    );
    await reloadPage(cdp);
    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-skins').click();
      return true;
    })()`);
    await delay(100);
    await cdp.evaluate(`(() => {
      document.querySelector('#skin-list .skin-option[data-skin-choice="ink"]').click();
      return true;
    })()`);
    await delay(50);
    const enShop = await cdp.evaluate(`(() => ({
      skin: document.documentElement.dataset.skin || '',
      cards: Array.from(document.querySelectorAll('#skin-list .skin-option')).map((card) => ({
        value: card.dataset.skinChoice,
        active: card.classList.contains('is-active'),
        state: (card.querySelector('.skin-option-state') || {}).textContent || '',
        price: (card.querySelector('.skin-option-price') || {}).textContent || ''
      }))
    }))()`);
    check(
      '英文界面显示 Owned 与解锁价签',
      enShop.skin === 'ink' &&
        enShop.cards.find((card) => card.value === 'ink').active &&
        enShop.cards.find((card) => card.value === 'ink').state === 'In use' &&
        enShop.cards.find((card) => card.value === 'paper').state === 'Owned' &&
        enShop.cards.find((card) => card.value === 'paper').price === '' &&
        enShop.cards.find((card) => card.value === 'matcha').price === 'Unlock for 200 points',
      enShop.cards.map((card) => card.value + ':' + card.state + ':' + card.price).join('|')
    );

    // 换回已拥有的纸白（免费切换），并清掉语言设置，供后续首屏检查使用。
    await cdp.evaluate(`(() => {
      document.querySelector('#skin-list .skin-option[data-skin-choice="paper"]').click();
      return true;
    })()`);
    await closeSettings(cdp);
    await cdp.evaluate('localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY); true');
    await reloadPage(cdp);

    // 首屏无闪烁：在 document_start 截获 LedgerCore 的导出赋值，记录 core.js
    // 执行瞬间的 data-skin——该值只可能来自 <head> 内联脚本，且此刻 readyState 仍是 loading。
    const skinTrap = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        let core;
        Object.defineProperty(window, 'LedgerCore', {
          configurable: true,
          get() { return core; },
          set(value) {
            window.__skinAtCoreLoad = document.documentElement.dataset.skin || '';
            window.__readyStateAtCoreLoad = document.readyState;
            core = value;
          }
        });
      })();`
    });
    await reloadPage(cdp);
    const firstPaint = await cdp.evaluate(`(() => ({
      skinAtCoreLoad: window.__skinAtCoreLoad,
      readyStateAtCoreLoad: window.__readyStateAtCoreLoad,
      skinNow: document.documentElement.dataset.skin || ''
    }))()`);
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: skinTrap.identifier });
    check(
      '首屏无闪烁：core.js 执行前 data-skin 已按已存皮肤设为纸白',
      firstPaint.skinAtCoreLoad === 'paper' &&
        firstPaint.readyStateAtCoreLoad === 'loading' &&
        firstPaint.skinNow === 'paper',
      JSON.stringify(firstPaint)
    );

    // 坏配置与未知值回退默认「墨夜」并提示；读取时不改写原始数据
    await cdp.evaluate("localStorage.setItem(window.LedgerCore.SKIN_STORAGE_KEY, '{oops'); true");
    await reloadPage(cdp);
    skinView = await cdp.evaluate(`(() => ({
      skin: document.documentElement.dataset.skin || '',
      bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      schemeMeta: document.querySelector('meta[name="color-scheme"]').content,
      skinStored: localStorage.getItem(window.LedgerCore.SKIN_STORAGE_KEY),
      bannerVisible: !document.getElementById('banner').hidden,
      bannerText: document.getElementById('banner-text').textContent,
      entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
      total: document.getElementById('total-amount').textContent
    }))()`);
    check(
      '坏皮肤配置回退墨夜并提示，不改写原始数据',
      skinView.skin === 'ink' &&
        skinView.bgVar === '#0a0d12' &&
        skinView.schemeMeta === 'dark' &&
        skinView.bannerVisible &&
        skinView.bannerText === '皮肤设置无法读取，已恢复为默认皮肤。' &&
        skinView.skinStored === '{oops' &&
        skinView.entries === skinLedger.entries &&
        skinView.total === skinLedger.total,
      skinView.bannerText
    );

    await cdp.evaluate(
      `localStorage.setItem(window.LedgerCore.SKIN_STORAGE_KEY, JSON.stringify({ version: 1, skin: 'neon' })); true`
    );
    await reloadPage(cdp);
    skinView = await cdp.evaluate(`(() => ({
      skin: document.documentElement.dataset.skin || '',
      bgVar: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      bannerVisible: !document.getElementById('banner').hidden,
      bannerText: document.getElementById('banner-text').textContent
    }))()`);
    check(
      '未知皮肤值回退墨夜并提示',
      skinView.skin === 'ink' &&
        skinView.bgVar === '#0a0d12' &&
        skinView.bannerVisible &&
        skinView.bannerText === '皮肤设置无法读取，已恢复为默认皮肤。',
      skinView.skin + '/' + skinView.bannerText
    );

    await cdp.evaluate('localStorage.removeItem(window.LedgerCore.SKIN_STORAGE_KEY); true');
    await reloadPage(cdp);
    skinView = await cdp.evaluate(`(() => ({
      skin: document.documentElement.dataset.skin || '',
      bannerVisible: !document.getElementById('banner').hidden
    }))()`);
    check(
      '无皮肤配置时按默认墨夜加载且无提示',
      skinView.skin === 'ink' && !skinView.bannerVisible,
      skinView.skin
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-skins').click();
      return true;
    })()`);
    await delay(100);
    const mobileSkinView = await cdp.evaluate(`(() => {
      const dialog = document.getElementById('settings-dialog');
      const rect = dialog.getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('#skin-list .skin-option'));
      const rects = cards.map((card) => card.getBoundingClientRect());
      return {
        open: !document.getElementById('settings-backdrop').hidden,
        width: rect.width,
        cardCount: cards.length,
        cardWidth: rects.length ? rects[0].width : 0,
        cardHeight: rects.length ? rects[0].height : 0,
        scrollWidth: document.documentElement.scrollWidth
      };
    })()`);
    check(
      '420px 移动端皮肤设置可用',
      mobileSkinView.open &&
        mobileSkinView.width <= 420 &&
        mobileSkinView.cardCount === 4 &&
        mobileSkinView.cardWidth > 0 &&
        mobileSkinView.cardHeight > 0,
      JSON.stringify(mobileSkinView)
    );
    check(
      '420px 移动端皮肤不造成横向溢出',
      mobileSkinView.scrollWidth <= 421,
      mobileSkinView.scrollWidth
    );
    await closeSettings(cdp);
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    await reloadPage(cdp);
    const langLedger = await cdp.evaluate(`(() => ({
      htmlLang: document.documentElement.lang,
      langStored: localStorage.getItem(window.LedgerCore.LANG_STORAGE_KEY),
      entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
      categories: localStorage.getItem(window.LedgerCore.CATEGORY_STORAGE_KEY),
      bookkeepers: localStorage.getItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY),
      total: document.getElementById('total-amount').textContent,
      rowIds: Array.from(document.querySelectorAll('#entry-list .entry')).map((node) => node.dataset.id),
      heading: (document.querySelector('h1') || {}).textContent,
      countText: document.getElementById('total-count').textContent
    }))()`);
    check(
      '默认界面语言为中文：<html lang> 为 zh-CN 且未写入语言偏好',
      langLedger.htmlLang === 'zh-CN' &&
        langLedger.langStored === null &&
        langLedger.heading === '记账本' &&
        langLedger.countText === langLedger.rowIds.length + ' 笔',
      JSON.stringify(langLedger)
    );

    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-lang').click();
      return true;
    })()`);
    await delay(100);
    let langView = await cdp.evaluate(`(() => {
      const cards = Array.from(document.querySelectorAll('#lang-list .lang-option'));
      return {
        panelVisible: !document.getElementById('lang-panel').hidden,
        categoryPanelHidden: document.getElementById('category-panel').hidden,
        skinPanelHidden: document.getElementById('skin-panel').hidden,
        tabActive: document.getElementById('tab-lang').classList.contains('is-active'),
        tabAria: document.getElementById('tab-lang').getAttribute('aria-selected'),
        tabCount: document.querySelectorAll('.settings-tab').length,
        tabTexts: Array.from(document.querySelectorAll('.settings-tab')).map((tab) => tab.textContent),
        title: document.getElementById('settings-title').textContent,
        hint: document.getElementById('settings-hint').textContent,
        cards: cards.map((card) => ({
          value: card.dataset.langChoice,
          code: card.querySelector('.lang-code').textContent,
          label: (card.querySelector('.skin-option-name').firstChild || {}).nodeValue || '',
          desc: card.querySelector('.skin-option-desc').textContent,
          active: card.classList.contains('is-active'),
          pressed: card.getAttribute('aria-pressed')
        }))
      };
    })()`);
    check(
      '设置里有四个页签，「语言」显示两张语言卡片且默认中文',
      langView.panelVisible &&
        langView.categoryPanelHidden &&
        langView.skinPanelHidden &&
        langView.tabActive &&
        langView.tabAria === 'true' &&
        langView.tabCount === 4 &&
        langView.tabTexts.join(',') === '分类,记账人,皮肤,语言' &&
        langView.cards.map((card) => card.value).join(',') === 'zh,en' &&
        langView.cards.map((card) => card.label).join(',') === '中文,English' &&
        langView.cards.every((card) => card.desc.length > 0) &&
        langView.cards.filter((card) => card.active).length === 1 &&
        langView.cards.find((card) => card.value === 'zh').active &&
        langView.cards.every((card) => card.pressed === (card.active ? 'true' : 'false')),
      JSON.stringify(langView)
    );
    check('语言页签标题与说明随页签切换', langView.title === '语言设置' && langView.hint.length > 0, langView.title);

    await cdp.evaluate(`(() => {
      document.querySelector('#lang-list .lang-option[data-lang-choice="en"]').click();
      return true;
    })()`);
    await delay(100);
    langView = await cdp.evaluate(`(() => {
      const selectors = [
        'h1',
        '.subtitle',
        '#settings-open',
        '.total-label',
        '#form-title',
        'label[for="amount"]',
        'label[for="category"]',
        'label[for="date"]',
        'label[for="bookkeeper"]',
        'label[for="mood"]',
        'label[for="weather"]',
        'label[for="place"]',
        'label[for="note"]',
        '#entry-form button[type="submit"]',
        '#stats-title',
        '#stats-empty',
        '#list-title',
        '#empty-state',
        '.app-footer span',
        '#toast-undo',
        '#settings-title',
        '#settings-hint',
        '.settings-tab',
        '#category-add-form button',
        '#bookkeeper-add-form button',
        '.list-tools label',
        '.filter-select option[value=""]',
        '#skin-list .skin-option-name',
        '#skin-list .skin-option-desc',
        '#new-category',
        '#new-bookkeeper'
      ];
      const texts = [];
      selectors.forEach((selector) => {
        document.querySelectorAll(selector).forEach((node) => {
          texts.push(node.textContent);
          if (node.getAttribute) {
            if (node.getAttribute('placeholder')) texts.push(node.getAttribute('placeholder'));
            if (node.getAttribute('aria-label')) texts.push(node.getAttribute('aria-label'));
          }
        });
      });
      const cards = Array.from(document.querySelectorAll('#lang-list .lang-option'));
      return {
        htmlLang: document.documentElement.lang,
        title: document.title,
        heading: (document.querySelector('h1') || {}).textContent,
        amountLabel: document.querySelector('label[for="amount"]').textContent,
        submitText: document.querySelector('#entry-form button[type="submit"]').textContent,
        allCategories: document.querySelector('#filter-category option[value=""]').textContent,
        allMoods: document.querySelector('#filter-mood option[value=""]').textContent,
        settingsTitle: document.getElementById('settings-title').textContent,
        toastVisible: !document.getElementById('toast').hidden,
        toastText: document.getElementById('toast-message').textContent,
        langStored: localStorage.getItem(window.LedgerCore.LANG_STORAGE_KEY),
        entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
        categories: localStorage.getItem(window.LedgerCore.CATEGORY_STORAGE_KEY),
        bookkeepers: localStorage.getItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY),
        total: document.getElementById('total-amount').textContent,
        rowIds: Array.from(document.querySelectorAll('#entry-list .entry')).map((node) => node.dataset.id),
        cards: cards.map((card) => ({
          value: card.dataset.langChoice,
          active: card.classList.contains('is-active'),
          desc: card.querySelector('.skin-option-desc').textContent
        })),
        cjk: texts.filter((text) => /[一-鿿]/.test(text))
      };
    })()`);
    check(
      '点击 English 立即生效：<html lang>、标题、表单标签与按钮都换成英文',
      langView.htmlLang === 'en' &&
        langView.title === 'Ledger' &&
        langView.heading === 'Ledger' &&
        langView.amountLabel.indexOf('Amount (CNY)') === 0 &&
        langView.submitText === 'Add entry' &&
        langView.allCategories === 'All categories' &&
        langView.allMoods === 'All moods' &&
        langView.settingsTitle === 'Language',
      JSON.stringify([langView.htmlLang, langView.heading, langView.amountLabel, langView.submitText])
    );
    check(
      '英文界面除用户数据外不残留中文界面文案',
      langView.cjk.length === 0,
      langView.cjk.join(' | ')
    );
    check(
      '切换语言给出即时提示并写入独立存储键',
      langView.toastVisible &&
        langView.toastText === 'Language switched to English' &&
        JSON.parse(langView.langStored || 'null') !== null &&
        JSON.parse(langView.langStored).version === 1 &&
        JSON.parse(langView.langStored).lang === 'en',
      langView.toastText + '/' + langView.langStored
    );
    check(
      '切换语言不改动账本、分类与记账人数据',
      langView.entries === langLedger.entries &&
        langView.categories === langLedger.categories &&
        langView.bookkeepers === langLedger.bookkeepers &&
        langView.total === langLedger.total &&
        langView.rowIds.join(',') === langLedger.rowIds.join(','),
      langView.total + '/' + langView.rowIds.length
    );
    check(
      '语言卡片标记当前语言',
      langView.cards.length === 2 &&
        langView.cards.find((card) => card.value === 'en').active &&
        !langView.cards.find((card) => card.value === 'zh').active &&
        langView.cards.every((card) => card.desc.length > 0),
      JSON.stringify(langView.cards)
    );

    await closeSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('amount').value = '';
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
    const langErrorView = await cdp.evaluate(`(() => ({
      errorHidden: document.getElementById('amount-error').hidden,
      errorText: document.getElementById('amount-error').textContent,
      ariaInvalid: document.getElementById('amount').getAttribute('aria-invalid'),
      placeholder: document.getElementById('place').placeholder
    }))()`);
    check(
      '英文界面下校验错误与输入占位符也是英文',
      !langErrorView.errorHidden &&
        langErrorView.errorText === 'Enter an amount.' &&
        langErrorView.ariaInvalid === 'true' &&
        langErrorView.placeholder === 'e.g. Office, subway station',
      langErrorView.errorText + '/' + langErrorView.placeholder
    );

    await addEntry(cdp, '1.00', '餐饮', '午饭');
    const langEntryView = await cdp.evaluate(`(() => ({
      toastVisible: !document.getElementById('toast').hidden,
      toastText: document.getElementById('toast-message').textContent,
      countText: document.getElementById('total-count').textContent,
      listCount: document.getElementById('list-count').textContent,
      firstCategory: (document.querySelector('#entry-list .entry .entry-category') || {}).textContent,
      firstNote: (document.querySelector('#entry-list .entry .entry-note') || {}).textContent,
      firstBookkeeper: (document.querySelector('#entry-list .entry .entry-bookkeeper') || {}).textContent,
      deleteLabel: (document.querySelector('#entry-list .entry .entry-delete') || {}).getAttribute
        ? document.querySelector('#entry-list .entry .entry-delete').getAttribute('aria-label')
        : ''
    }))()`);
    check(
      '英文界面新增记录：提示、计数为英文，分类与备注等用户数据保持原文',
      langEntryView.toastVisible &&
        langEntryView.toastText === 'Added 餐饮 ¥1.00' &&
        / entries$/.test(langEntryView.countText) &&
        / entries$/.test(langEntryView.listCount) &&
        langEntryView.firstCategory === '餐饮' &&
        langEntryView.firstNote === '午饭' &&
        langEntryView.firstBookkeeper.indexOf('by ') === 0 &&
        langEntryView.deleteLabel.indexOf('Delete the 餐饮 ') === 0,
      JSON.stringify(langEntryView)
    );

    const langTrap = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        let core;
        Object.defineProperty(window, 'LedgerCore', {
          configurable: true,
          get() { return core; },
          set(value) {
            window.__langAtCoreLoad = document.documentElement.lang || '';
            window.__readyStateAtLangCore = document.readyState;
            core = value;
          }
        });
      })();`
    });
    await reloadPage(cdp);
    const langFirstPaint = await cdp.evaluate(`(() => ({
      langAtCoreLoad: window.__langAtCoreLoad,
      readyState: window.__readyStateAtLangCore,
      langNow: document.documentElement.lang,
      heading: (document.querySelector('h1') || {}).textContent,
      countText: document.getElementById('total-count').textContent,
      langStored: localStorage.getItem(window.LedgerCore.LANG_STORAGE_KEY)
    }))()`);
    await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: langTrap.identifier });
    check(
      '刷新后语言保留：core.js 执行前 <html lang> 已按已存语言设为 en',
      langFirstPaint.langAtCoreLoad === 'en' &&
        langFirstPaint.readyState === 'loading' &&
        langFirstPaint.langNow === 'en' &&
        langFirstPaint.heading === 'Ledger' &&
        / entries$/.test(langFirstPaint.countText) &&
        JSON.parse(langFirstPaint.langStored).lang === 'en',
      JSON.stringify(langFirstPaint)
    );

    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-lang').click();
      document.querySelector('#lang-list .lang-option[data-lang-choice="zh"]').click();
      return true;
    })()`);
    await delay(100);
    const backToZh = await cdp.evaluate(`(() => ({
      htmlLang: document.documentElement.lang,
      heading: (document.querySelector('h1') || {}).textContent,
      submitText: document.querySelector('#entry-form button[type="submit"]').textContent,
      toastText: document.getElementById('toast-message').textContent,
      langStored: localStorage.getItem(window.LedgerCore.LANG_STORAGE_KEY),
      title: document.getElementById('settings-title').textContent
    }))()`);
    check(
      '切回中文立即生效并保留页签上下文',
      backToZh.htmlLang === 'zh-CN' &&
        backToZh.heading === '记账本' &&
        backToZh.submitText === '添加记录' &&
        backToZh.toastText === '已切换语言为「中文」' &&
        backToZh.title === '语言设置' &&
        JSON.parse(backToZh.langStored).lang === 'zh',
      JSON.stringify(backToZh)
    );
    await closeSettings(cdp);

    await cdp.evaluate("localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, '{oops'); true");
    await reloadPage(cdp);
    langView = await cdp.evaluate(`(() => ({
      htmlLang: document.documentElement.lang,
      heading: (document.querySelector('h1') || {}).textContent,
      bannerVisible: !document.getElementById('banner').hidden,
      bannerText: document.getElementById('banner-text').textContent,
      langStored: localStorage.getItem(window.LedgerCore.LANG_STORAGE_KEY),
      entries: localStorage.getItem(window.LedgerCore.STORAGE_KEY)
    }))()`);
    check(
      '坏语言配置回退中文并提示，不改写原始数据',
      langView.htmlLang === 'zh-CN' &&
        langView.heading === '记账本' &&
        langView.bannerVisible &&
        langView.bannerText === '语言设置无法读取，已恢复为默认中文。' &&
        langView.langStored === '{oops' &&
        JSON.parse(langView.entries).entries.length === langLedger.rowIds.length + 1,
      langView.bannerText
    );

    await cdp.evaluate(
      `localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'fr' })); true`
    );
    await reloadPage(cdp);
    langView = await cdp.evaluate(`(() => ({
      htmlLang: document.documentElement.lang,
      bannerVisible: !document.getElementById('banner').hidden,
      bannerText: document.getElementById('banner-text').textContent
    }))()`);
    check(
      '未知语言值回退中文并提示',
      langView.htmlLang === 'zh-CN' &&
        langView.bannerVisible &&
        langView.bannerText === '语言设置无法读取，已恢复为默认中文。',
      langView.htmlLang + '/' + langView.bannerText
    );

    await cdp.evaluate('localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY); true');
    await reloadPage(cdp);
    langView = await cdp.evaluate(`(() => ({
      htmlLang: document.documentElement.lang,
      heading: (document.querySelector('h1') || {}).textContent,
      bannerVisible: !document.getElementById('banner').hidden
    }))()`);
    check(
      '无语言配置时按默认中文加载且无提示',
      langView.htmlLang === 'zh-CN' && langView.heading === '记账本' && !langView.bannerVisible,
      JSON.stringify(langView)
    );

    await cdp.evaluate(
      `localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' })); true`
    );
    await reloadPage(cdp);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    await openSettings(cdp);
    await cdp.evaluate(`(() => {
      document.getElementById('tab-lang').click();
      return true;
    })()`);
    await delay(100);
    const mobileLangView = await cdp.evaluate(`(() => {
      const dialog = document.getElementById('settings-dialog');
      const rect = dialog.getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('#lang-list .lang-option'));
      const rects = cards.map((card) => card.getBoundingClientRect());
      return {
        open: !document.getElementById('settings-backdrop').hidden,
        width: rect.width,
        cardCount: cards.length,
        cardWidth: rects.length ? Math.min.apply(null, rects.map((item) => item.width)) : 0,
        cardHeight: rects.length ? Math.min.apply(null, rects.map((item) => item.height)) : 0,
        scrollWidth: document.documentElement.scrollWidth
      };
    })()`);
    check(
      '420px 移动端英文语言设置可用',
      mobileLangView.open &&
        mobileLangView.width <= 420 &&
        mobileLangView.cardCount === 2 &&
        mobileLangView.cardWidth > 0 &&
        mobileLangView.cardHeight > 0,
      JSON.stringify(mobileLangView)
    );
    await closeSettings(cdp);
    const mobileEnglishPage = await cdp.evaluate(`(() => ({
      htmlLang: document.documentElement.lang,
      scrollWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.getBoundingClientRect().width
    }))()`);
    check(
      '420px 英文界面不造成横向溢出',
      mobileEnglishPage.htmlLang === 'en' &&
        mobileEnglishPage.scrollWidth <= 421 &&
        mobileEnglishPage.bodyWidth <= 420,
      JSON.stringify(mobileEnglishPage)
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // ---------- 签到与积分 ----------
    await cdp.evaluate(`(() => {
      localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.POINTS_STORAGE_KEY);
      return true;
    })()`);
    await reloadPage(cdp);
    const checkinBefore = await snapshot(cdp);
    check(
      '签到入口初始显示 0 积分与可用按钮',
      !checkinBefore.bannerVisible &&
        checkinBefore.pointsLabel === '积分' &&
        checkinBefore.pointsBalance === '0' &&
        checkinBefore.checkinButtonText === '签到 +10' &&
        !checkinBefore.checkinDisabled &&
        checkinBefore.checkinStreak === '' &&
        checkinBefore.pointsStored === null,
      JSON.stringify({
        banner: checkinBefore.bannerText,
        label: checkinBefore.pointsLabel,
        balance: checkinBefore.pointsBalance,
        text: checkinBefore.checkinButtonText,
        disabled: checkinBefore.checkinDisabled,
        streak: checkinBefore.checkinStreak,
        stored: checkinBefore.pointsStored
      })
    );

    await cdp.evaluate("document.getElementById('checkin-button').click(); true");
    await delay(100);
    const checkinAfter = await snapshot(cdp);
    const checkinToday = await cdp.evaluate('window.LedgerCore.todayString()');
    check(
      '点击签到得 10 积分：按钮禁用、连续 1 天、提示正确',
      checkinAfter.toastVisible &&
        checkinAfter.toastText === '签到成功，获得 10 积分' &&
        checkinAfter.pointsBalance === '10' &&
        checkinAfter.checkinDisabled &&
        checkinAfter.checkinButtonText === '今日已签到' &&
        checkinAfter.checkinStreak === '连续签到 1 天',
      JSON.stringify({
        toast: checkinAfter.toastText,
        balance: checkinAfter.pointsBalance,
        disabled: checkinAfter.checkinDisabled,
        text: checkinAfter.checkinButtonText,
        streak: checkinAfter.checkinStreak
      })
    );

    const checkinLog = JSON.parse(checkinAfter.pointsStored);
    check(
      '签到写入事件日志，事件 id 为当天日期',
      checkinLog.version === 1 &&
        checkinLog.events.length === 1 &&
        checkinLog.events[0].id === 'checkin:' + checkinToday &&
        checkinLog.events[0].type === 'checkin' &&
        checkinLog.events[0].amount === 10 &&
        /^\d{4}-\d{2}-\d{2}T/.test(checkinLog.events[0].at),
      checkinAfter.pointsStored
    );
    check('签到不触碰账本记录', checkinAfter.stored === checkinBefore.stored);

    await reloadPage(cdp);
    const checkinReloaded = await snapshot(cdp);
    check(
      '刷新后保持已签到与 10 积分',
      checkinReloaded.pointsBalance === '10' &&
        checkinReloaded.checkinDisabled &&
        checkinReloaded.checkinButtonText === '今日已签到' &&
        checkinReloaded.checkinStreak === '连续签到 1 天' &&
        !checkinReloaded.bannerVisible,
      JSON.stringify({
        balance: checkinReloaded.pointsBalance,
        disabled: checkinReloaded.checkinDisabled,
        streak: checkinReloaded.checkinStreak,
        banner: checkinReloaded.bannerText
      })
    );

    await cdp.evaluate("document.getElementById('checkin-button').click(); true");
    await delay(50);
    const checkinSecond = await snapshot(cdp);
    check(
      '同日再次点击不会重复计分',
      JSON.parse(checkinSecond.pointsStored).events.length === 1 && checkinSecond.pointsBalance === '10',
      checkinSecond.pointsStored
    );

    await cdp.evaluate("localStorage.setItem(window.LedgerCore.POINTS_STORAGE_KEY, '{oops'); true");
    await reloadPage(cdp);
    const checkinCorrupt = await snapshot(cdp);
    check(
      '积分数据损坏时提示并回到 0 分，保留原始数据',
      checkinCorrupt.bannerVisible &&
        checkinCorrupt.bannerText === '积分数据无法读取，已从零开始。' &&
        checkinCorrupt.pointsBalance === '0' &&
        !checkinCorrupt.checkinDisabled &&
        checkinCorrupt.pointsStored === '{oops',
      JSON.stringify({
        banner: checkinCorrupt.bannerText,
        balance: checkinCorrupt.pointsBalance,
        stored: checkinCorrupt.pointsStored
      })
    );

    await cdp.evaluate(`(() => {
      localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' }));
      localStorage.setItem(
        window.LedgerCore.POINTS_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          events: [{ id: 'checkin:' + window.LedgerCore.todayString(), type: 'checkin', amount: 10, at: '' }]
        })
      );
      return true;
    })()`);
    await reloadPage(cdp);
    const checkinEnglish = await snapshot(cdp);
    check(
      '英文界面签到状态同步翻译',
      checkinEnglish.pointsLabel === 'Points' &&
        checkinEnglish.pointsBalance === '10' &&
        checkinEnglish.checkinDisabled &&
        checkinEnglish.checkinButtonText === 'Checked in today' &&
        checkinEnglish.checkinStreak === '1-day check-in streak',
      JSON.stringify({
        label: checkinEnglish.pointsLabel,
        text: checkinEnglish.checkinButtonText,
        streak: checkinEnglish.checkinStreak
      })
    );

    await cdp.evaluate(`(() => {
      localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.POINTS_STORAGE_KEY);
      return true;
    })()`);
    await reloadPage(cdp);

    await cdp.evaluate(`(() => {
      const Core = window.LedgerCore;
      const categories = ['餐饮', '交通', '购物', '住房', '娱乐', '其他'];
      const entries = [];
      for (let i = 0; i < 10; i += 1) {
        entries.push({
          id: 'task-e2e-' + i,
          amount: 100 + i,
          category: categories[i % categories.length],
          date: i === 0 ? '2026-12-05' : i === 1 ? '2026-12-06' : i === 2 ? '2026-12-07' : '2026-12-0' + ((i % 5) + 1),
          note: '任务 ' + i,
          bookkeeper: i % 2 === 0 ? '我' : '小明',
          mood: 'happy',
          weather: 'sunny',
          place: '公司'
        });
      }
      const events = [];
      for (let day = 1; day <= 7; day += 1) {
        events.push({ id: 'checkin:2026-12-0' + day, type: 'checkin', amount: 10, at: '' });
      }
      localStorage.setItem(Core.STORAGE_KEY, JSON.stringify({ version: 1, entries }));
      localStorage.setItem(
        Core.CATEGORY_STORAGE_KEY,
        JSON.stringify({ version: 1, categories, default: '其他' })
      );
      localStorage.setItem(
        Core.BOOKKEEPER_STORAGE_KEY,
        JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], avatars: {}, default: '我' })
      );
      localStorage.setItem(Core.POINTS_STORAGE_KEY, JSON.stringify({ version: 1, events }));
      localStorage.removeItem(Core.SKIN_STORAGE_KEY);
      localStorage.removeItem(Core.LANG_STORAGE_KEY);
      return true;
    })()`);
    await reloadPage(cdp);

    await cdp.evaluate("(() => { document.getElementById('tasks-open').click(); return true; })()");
    const tasksView = await snapshot(cdp);
    const taskOf = (view, id) => view.tasks.find((task) => task.id === id);
    check(
      '任务入口打开面板，固定展示 33 个任务',
      tasksView.tasksVisible &&
        tasksView.tasksButtonText === '任务' &&
        tasksView.tasksTitle === '任务' &&
        tasksView.tasks.length === 33 &&
        tasksView.tasks.map((task) => task.id).join(',') ===
          'entry-10,entry-50,entry-100,mood-10,weather-10,place-10,checkin-7,category-all,bookkeeper-2,weekend,note-10,big-100,day-3,month-30,days-30,mood-all,weather-all,category-20,checkin-30,shop-1,checkin-100,place-kinds-10,streak-14,weekday-all,year-100,streak-entries-7,bookkeeper-3,day-5,checkin-3,checkin-21,checkin-50,checkin-month-20,checkin-weekend',
      JSON.stringify({ visible: tasksView.tasksVisible, count: tasksView.tasks.length })
    );
    check(
      '任务进度从现有记录与积分日志派生',
      taskOf(tasksView, 'entry-10').progress === '10/10' &&
        taskOf(tasksView, 'entry-10').status === '可领取' &&
        taskOf(tasksView, 'entry-50').progress === '10/50' &&
        taskOf(tasksView, 'entry-50').status === '进行中' &&
        taskOf(tasksView, 'mood-10').progress === '10/10' &&
        taskOf(tasksView, 'weather-10').progress === '10/10' &&
        taskOf(tasksView, 'place-10').progress === '10/10' &&
        taskOf(tasksView, 'checkin-7').progress === '7/7' &&
        taskOf(tasksView, 'category-all').progress === '6/6' &&
        taskOf(tasksView, 'bookkeeper-2').progress === '2/2' &&
        taskOf(tasksView, 'weekend').progress === '2/2' &&
        taskOf(tasksView, 'note-10').progress === '10/10' &&
        taskOf(tasksView, 'big-100').progress === '0/1' &&
        taskOf(tasksView, 'day-3').progress === '3/3' &&
        taskOf(tasksView, 'month-30').progress === '10/30' &&
        taskOf(tasksView, 'days-30').progress === '7/30' &&
        taskOf(tasksView, 'mood-all').progress === '1/4' &&
        taskOf(tasksView, 'weather-all').progress === '1/5' &&
        taskOf(tasksView, 'category-20').progress === '2/20' &&
        taskOf(tasksView, 'checkin-30').progress === '7/30' &&
        taskOf(tasksView, 'shop-1').progress === '0/1' &&
        taskOf(tasksView, 'checkin-100').progress === '7/100' &&
        taskOf(tasksView, 'place-kinds-10').progress === '1/10' &&
        taskOf(tasksView, 'streak-14').progress === '7/14' &&
        taskOf(tasksView, 'weekday-all').progress === '5/5' &&
        taskOf(tasksView, 'year-100').progress === '10/100' &&
        taskOf(tasksView, 'streak-entries-7').progress === '7/7' &&
        taskOf(tasksView, 'bookkeeper-3').progress === '2/3' &&
        taskOf(tasksView, 'day-5').progress === '3/5' &&
        taskOf(tasksView, 'checkin-3').progress === '3/3' &&
        taskOf(tasksView, 'checkin-21').progress === '7/21' &&
        taskOf(tasksView, 'checkin-50').progress === '7/50' &&
        taskOf(tasksView, 'checkin-month-20').progress === '7/20' &&
        taskOf(tasksView, 'checkin-weekend').progress === '2/2',
      JSON.stringify(tasksView.tasks.map((task) => task.id + ':' + task.progress + ':' + task.status))
    );
    check(
      '完成任务显示领取按钮与奖励，未完成不显示',
      taskOf(tasksView, 'entry-10').claimable &&
        taskOf(tasksView, 'entry-10').claimLabel === '领取 +10' &&
        taskOf(tasksView, 'note-10').claimable &&
        taskOf(tasksView, 'note-10').claimLabel === '领取 +15' &&
        taskOf(tasksView, 'day-3').claimable &&
        taskOf(tasksView, 'day-3').claimLabel === '领取 +10' &&
        taskOf(tasksView, 'weekday-all').claimable &&
        taskOf(tasksView, 'weekday-all').claimLabel === '领取 +20' &&
        taskOf(tasksView, 'checkin-3').claimable &&
        taskOf(tasksView, 'checkin-3').claimLabel === '领取 +10' &&
        taskOf(tasksView, 'checkin-weekend').claimable &&
        taskOf(tasksView, 'checkin-weekend').claimLabel === '领取 +15' &&
        !taskOf(tasksView, 'entry-50').claimable &&
        !taskOf(tasksView, 'big-100').claimable &&
        !taskOf(tasksView, 'streak-14').claimable &&
        !taskOf(tasksView, 'checkin-100').claimable &&
        !taskOf(tasksView, 'day-5').claimable &&
        tasksView.pointsBalance === '70',
      JSON.stringify({
        claim: taskOf(tasksView, 'entry-10').claimLabel,
        balance: tasksView.pointsBalance
      })
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#task-list .task-item[data-task-id=\"entry-10\"] button[data-action=\"claim\"]').click(); return true; })()"
    );
    const claimedView = await snapshot(cdp);
    const claimedEvents = JSON.parse(claimedView.pointsStored).events;
    const claimedEvent = claimedEvents[claimedEvents.length - 1];
    check(
      '领取任务即时加分并写入确定性 task 事件',
      claimedView.pointsBalance === '80' &&
        claimedView.toastVisible &&
        claimedView.toastText === '已领取「记账新秀」+10 积分' &&
        claimedEvents.length === 8 &&
        claimedEvent.id === 'task:entry-10' &&
        claimedEvent.type === 'task' &&
        claimedEvent.task === 'entry-10' &&
        claimedEvent.amount === 10,
      JSON.stringify({ balance: claimedView.pointsBalance, event: claimedEvent })
    );
    check(
      '领取后状态变为已领取且按钮消失',
      taskOf(claimedView, 'entry-10').claimed &&
        taskOf(claimedView, 'entry-10').status === '已领取' &&
        !taskOf(claimedView, 'entry-10').claimable &&
        taskOf(claimedView, 'entry-10').progress === '10/10',
      JSON.stringify(taskOf(claimedView, 'entry-10'))
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#task-list .task-item[data-task-id=\"note-10\"] button[data-action=\"claim\"]').click(); return true; })()"
    );
    const newClaimView = await snapshot(cdp);
    const newClaimEvents = JSON.parse(newClaimView.pointsStored).events;
    const newClaimEvent = newClaimEvents[newClaimEvents.length - 1];
    check(
      '新增任务领取加分并写入确定性 task 事件',
      newClaimView.pointsBalance === '95' &&
        newClaimView.toastVisible &&
        newClaimView.toastText === '已领取「备注习惯」+15 积分' &&
        newClaimEvents.length === 9 &&
        newClaimEvent.id === 'task:note-10' &&
        newClaimEvent.type === 'task' &&
        newClaimEvent.task === 'note-10' &&
        newClaimEvent.amount === 15,
      JSON.stringify({ balance: newClaimView.pointsBalance, event: newClaimEvent })
    );
    check(
      '新增任务领取后状态变为已领取',
      taskOf(newClaimView, 'note-10').claimed &&
        taskOf(newClaimView, 'note-10').status === '已领取' &&
        !taskOf(newClaimView, 'note-10').claimable,
      JSON.stringify(taskOf(newClaimView, 'note-10'))
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#task-list .task-item[data-task-id=\"weekday-all\"] button[data-action=\"claim\"]').click(); return true; })()"
    );
    const weekdayClaimView = await snapshot(cdp);
    const weekdayClaimEvents = JSON.parse(weekdayClaimView.pointsStored).events;
    const weekdayClaimEvent = weekdayClaimEvents[weekdayClaimEvents.length - 1];
    check(
      '工作日全勤任务领取 +20 并写入 task 事件',
      weekdayClaimView.pointsBalance === '115' &&
        weekdayClaimView.toastVisible &&
        weekdayClaimView.toastText === '已领取「工作日全勤」+20 积分' &&
        weekdayClaimEvents.length === 10 &&
        weekdayClaimEvent.id === 'task:weekday-all' &&
        weekdayClaimEvent.type === 'task' &&
        weekdayClaimEvent.task === 'weekday-all' &&
        weekdayClaimEvent.amount === 20,
      JSON.stringify({ balance: weekdayClaimView.pointsBalance, event: weekdayClaimEvent })
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#task-list .task-item[data-task-id=\"checkin-3\"] button[data-action=\"claim\"]').click(); return true; })()"
    );
    const checkinClaimView = await snapshot(cdp);
    const checkinClaimEvents = JSON.parse(checkinClaimView.pointsStored).events;
    const checkinClaimEvent = checkinClaimEvents[checkinClaimEvents.length - 1];
    check(
      '签到起步任务领取 +10 并写入 task 事件',
      checkinClaimView.pointsBalance === '125' &&
        checkinClaimView.toastVisible &&
        checkinClaimView.toastText === '已领取「签到起步」+10 积分' &&
        checkinClaimEvents.length === 11 &&
        checkinClaimEvent.id === 'task:checkin-3' &&
        checkinClaimEvent.type === 'task' &&
        checkinClaimEvent.task === 'checkin-3' &&
        checkinClaimEvent.amount === 10,
      JSON.stringify({ balance: checkinClaimView.pointsBalance, event: checkinClaimEvent })
    );

    const repeatClaim = await cdp.evaluate(`(() => {
      const Core = window.LedgerCore;
      const entries = JSON.parse(localStorage.getItem(Core.STORAGE_KEY)).entries;
      const categories = JSON.parse(localStorage.getItem(Core.CATEGORY_STORAGE_KEY)).categories;
      const events = JSON.parse(localStorage.getItem(Core.POINTS_STORAGE_KEY)).events;
      const result = Core.claimTask(entries, categories, events, 'entry-10', '');
      return { status: result.status, count: result.events.length };
    })()`);
    check(
      '重复领取无效：状态为已领取且事件数不变',
      repeatClaim.status === 'claimed' && repeatClaim.count === 11,
      JSON.stringify(repeatClaim)
    );

    await reloadPage(cdp);
    await cdp.evaluate("(() => { document.getElementById('tasks-open').click(); return true; })()");
    const tasksReloaded = await snapshot(cdp);
    check(
      '刷新后领取结果与积分余额保留',
      tasksReloaded.pointsBalance === '125' &&
        taskOf(tasksReloaded, 'entry-10').claimed &&
        taskOf(tasksReloaded, 'entry-10').status === '已领取' &&
        !taskOf(tasksReloaded, 'entry-10').claimable &&
        taskOf(tasksReloaded, 'note-10').claimed &&
        taskOf(tasksReloaded, 'note-10').status === '已领取' &&
        !taskOf(tasksReloaded, 'note-10').claimable &&
        taskOf(tasksReloaded, 'weekday-all').claimed &&
        taskOf(tasksReloaded, 'weekday-all').status === '已领取' &&
        !taskOf(tasksReloaded, 'weekday-all').claimable &&
        taskOf(tasksReloaded, 'checkin-3').claimed &&
        taskOf(tasksReloaded, 'checkin-3').status === '已领取' &&
        !taskOf(tasksReloaded, 'checkin-3').claimable,
      JSON.stringify({
        balance: tasksReloaded.pointsBalance,
        status: taskOf(tasksReloaded, 'entry-10').status
      })
    );

    await cdp.evaluate(`(() => {
      localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' }));
      return true;
    })()`);
    await reloadPage(cdp);
    const tasksEnglishClosed = await snapshot(cdp);
    await cdp.evaluate("(() => { document.getElementById('tasks-open').click(); return true; })()");
    const tasksEnglish = await snapshot(cdp);
    check(
      '英文界面任务面板文案同步翻译',
      tasksEnglishClosed.tasksButtonText === 'Tasks' &&
        tasksEnglish.tasksTitle === 'Tasks' &&
        taskOf(tasksEnglish, 'entry-10').name === 'Entry rookie' &&
        taskOf(tasksEnglish, 'entry-10').status === 'Claimed' &&
        taskOf(tasksEnglish, 'note-10').name === 'Note habit' &&
        taskOf(tasksEnglish, 'note-10').status === 'Claimed' &&
        taskOf(tasksEnglish, 'day-3').status === 'Ready to claim' &&
        taskOf(tasksEnglish, 'day-3').claimLabel === 'Claim +10' &&
        taskOf(tasksEnglish, 'checkin-100').name === 'Hundred check-ins' &&
        taskOf(tasksEnglish, 'checkin-100').progress === '7/100' &&
        taskOf(tasksEnglish, 'checkin-100').status === 'In progress' &&
        taskOf(tasksEnglish, 'day-5').name === 'Five-a-day' &&
        taskOf(tasksEnglish, 'day-5').progress === '3/5' &&
        taskOf(tasksEnglish, 'day-5').status === 'In progress' &&
        taskOf(tasksEnglish, 'weekday-all').name === 'Weekday sweep' &&
        taskOf(tasksEnglish, 'weekday-all').status === 'Claimed' &&
        taskOf(tasksEnglish, 'year-100').name === 'Year sprint' &&
        taskOf(tasksEnglish, 'year-100').status === 'In progress' &&
        taskOf(tasksEnglish, 'streak-entries-7').name === 'Entry streak' &&
        taskOf(tasksEnglish, 'streak-entries-7').progress === '7/7' &&
        taskOf(tasksEnglish, 'streak-entries-7').status === 'Ready to claim' &&
        taskOf(tasksEnglish, 'bookkeeper-3').name === 'Three keepers' &&
        taskOf(tasksEnglish, 'checkin-3').name === 'Check-in start' &&
        taskOf(tasksEnglish, 'checkin-3').status === 'Claimed' &&
        taskOf(tasksEnglish, 'checkin-21').name === 'Three-week habit' &&
        taskOf(tasksEnglish, 'checkin-21').progress === '7/21' &&
        taskOf(tasksEnglish, 'checkin-21').status === 'In progress' &&
        taskOf(tasksEnglish, 'checkin-50').name === '50 check-in days' &&
        taskOf(tasksEnglish, 'checkin-month-20').name === 'Monthly check-in' &&
        taskOf(tasksEnglish, 'checkin-weekend').status === 'Ready to claim' &&
        taskOf(tasksEnglish, 'place-kinds-10').name === 'Ten places' &&
        taskOf(tasksEnglish, 'place-kinds-10').progress === '1/10' &&
        taskOf(tasksEnglish, 'place-kinds-10').status === 'In progress' &&
        taskOf(tasksEnglish, 'streak-14').name === 'Two-week streak' &&
        taskOf(tasksEnglish, 'streak-14').status === 'In progress' &&
        taskOf(tasksEnglish, 'mood-10').status === 'Ready to claim' &&
        taskOf(tasksEnglish, 'mood-10').claimLabel === 'Claim +15',
      JSON.stringify({
        button: tasksEnglishClosed.tasksButtonText,
        title: tasksEnglish.tasksTitle,
        claimed: taskOf(tasksEnglish, 'entry-10').status
      })
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    const tasksMobile = await cdp.evaluate(`(() => {
      const item = document.querySelector('#task-list .task-item');
      const dialog = document.getElementById('tasks-dialog');
      return {
        visible: !document.getElementById('tasks-backdrop').hidden,
        viewport: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        itemWidth: item ? Math.round(item.getBoundingClientRect().width) : 0,
        dialogScrolls: dialog.scrollHeight > dialog.clientHeight,
        dialogHeight: dialog.clientHeight
      };
    })()`);
    check(
      '#tasks 420px 移动端任务面板可用、面板内滚动且无横向溢出',
      tasksMobile.visible &&
        tasksMobile.viewport <= 420 &&
        tasksMobile.itemWidth > 0 &&
        tasksMobile.dialogScrolls &&
        tasksMobile.scrollWidth <= 421,
      JSON.stringify(tasksMobile)
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    await cdp.evaluate(`(() => {
      localStorage.removeItem(window.LedgerCore.STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.CATEGORY_STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.POINTS_STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY);
      return true;
    })()`);
    await reloadPage(cdp);

    await cdp.evaluate(`(() => {
      const Core = window.LedgerCore;
      localStorage.removeItem(Core.STORAGE_KEY);
      localStorage.removeItem(Core.CATEGORY_STORAGE_KEY);
      localStorage.removeItem(Core.BOOKKEEPER_STORAGE_KEY);
      localStorage.removeItem(Core.SKIN_STORAGE_KEY);
      localStorage.removeItem(Core.LANG_STORAGE_KEY);
      localStorage.setItem(
        Core.POINTS_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          events: [{ id: 'checkin:2026-12-08', type: 'checkin', amount: 100, at: '' }]
        })
      );
      return true;
    })()`);
    await reloadPage(cdp);

    await cdp.evaluate("(() => { document.getElementById('garden-open').click(); return true; })()");
    const gardenView = await snapshot(cdp);
    check(
      '家园入口打开面板，种子商店 6 种、地块 6 块',
      gardenView.gardenVisible &&
        gardenView.gardenButtonText === '家园' &&
        gardenView.gardenTitle === '家园' &&
        gardenView.gardenSeeds.length === 6 &&
        gardenView.gardenSeeds.map((seed) => seed.id).join(',') ===
          'grass,wildflower,sunflower,tree,cactus,clover' &&
        gardenView.gardenSeeds[0].price === '20 积分' &&
        gardenView.gardenSeeds[0].reward === '收获 +15' &&
        gardenView.gardenPlots.length === 6 &&
        gardenView.gardenPlots.every((plot) => plot.empty),
      JSON.stringify({
        seeds: gardenView.gardenSeeds.map((seed) => seed.id),
        plots: gardenView.gardenPlots.length
      })
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#garden-seeds .seed-card[data-seed=\"grass\"] button[data-action=\"plant\"]').click(); return true; })()"
    );
    const plantedView = await snapshot(cdp);
    check(
      '种下小草扣 20 积分并占用第一块地',
      plantedView.pointsBalance === '80' &&
        plantedView.toastVisible &&
        plantedView.toastText === '已种下「小草」' &&
        plantedView.gardenPlots[0].seed === 'grass' &&
        plantedView.gardenPlots[0].empty === false &&
        plantedView.gardenPlots[0].ready === false &&
        plantedView.gardenPlots[0].status.indexOf('还剩') === 0 &&
        gardenView.pointsBalance === '100',
      JSON.stringify({
        balance: plantedView.pointsBalance,
        plot0: plantedView.gardenPlots[0]
      })
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#garden-seeds .seed-card[data-seed=\"clover\"] button[data-action=\"plant\"]').click(); return true; })()"
    );
    const poorView = await snapshot(cdp);
    check(
      '积分不足时提示且不扣分、不写事件',
      poorView.pointsBalance === '80' &&
        poorView.toastVisible &&
        poorView.toastText === '积分不足，种下「四叶草」需要 400 积分' &&
        JSON.parse(poorView.pointsStored).events.length === 2,
      JSON.stringify({ balance: poorView.pointsBalance, toast: poorView.toastText })
    );

    const toastLayer = await cdp.evaluate(`(() => {
      const toast = document.querySelector('.toast');
      const backdrop = document.querySelector('.modal-backdrop:not([hidden])');
      const rect = toast.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        toastZ: Number(getComputedStyle(toast).zIndex),
        modalZ: backdrop ? Number(getComputedStyle(backdrop).zIndex) : 0,
        topmost: !!top && toast.contains(top)
      };
    })()`);
    check(
      '家园面板打开时提示 toast 呈现在模态层之上可见',
      toastLayer.topmost && toastLayer.toastZ > toastLayer.modalZ,
      JSON.stringify(toastLayer)
    );

    await cdp.evaluate(`(() => {
      const Core = window.LedgerCore;
      const stored = JSON.parse(localStorage.getItem(Core.POINTS_STORAGE_KEY));
      stored.events.forEach((event) => {
        if (event.type === 'plant') {
          event.at = new Date(Date.now() - 120000).toISOString();
        }
      });
      localStorage.setItem(Core.POINTS_STORAGE_KEY, JSON.stringify(stored));
      return true;
    })()`);
    await reloadPage(cdp);
    await cdp.evaluate("(() => { document.getElementById('garden-open').click(); return true; })()");
    const ripeView = await snapshot(cdp);
    check(
      '回填时间后小草成熟可收获',
      ripeView.gardenPlots[0].ready &&
        ripeView.gardenPlots[0].harvestable &&
        ripeView.gardenPlots[0].status === '可收获' &&
        ripeView.pointsBalance === '80',
      JSON.stringify(ripeView.gardenPlots[0])
    );

    await cdp.evaluate(
      "(() => { document.querySelector('#garden-plots .garden-plot[data-plot=\"0\"] button[data-action=\"harvest\"]').click(); return true; })()"
    );
    const harvestedView = await snapshot(cdp);
    const gardenEvents = JSON.parse(harvestedView.pointsStored).events;
    const harvestEvent = gardenEvents[gardenEvents.length - 1];
    check(
      '收获小草加 15 积分、清空地块并写入 harvest 事件',
      harvestedView.pointsBalance === '95' &&
        harvestedView.toastVisible &&
        harvestedView.toastText === '已收获「小草」，获得 15 积分' &&
        harvestedView.gardenPlots[0].empty &&
        gardenEvents.length === 3 &&
        harvestEvent.id === 'harvest:1' &&
        harvestEvent.type === 'harvest' &&
        harvestEvent.seed === 'grass' &&
        harvestEvent.plot === 0 &&
        harvestEvent.amount === 15,
      JSON.stringify({ balance: harvestedView.pointsBalance, event: harvestEvent })
    );

    await reloadPage(cdp);
    await cdp.evaluate("(() => { document.getElementById('garden-open').click(); return true; })()");
    const gardenReloaded = await snapshot(cdp);
    check(
      '刷新后家园积分与地块状态保留',
      gardenReloaded.pointsBalance === '95' &&
        gardenReloaded.gardenPlots[0].empty &&
        JSON.parse(gardenReloaded.pointsStored).events.length === 3,
      JSON.stringify({
        balance: gardenReloaded.pointsBalance,
        plot0: gardenReloaded.gardenPlots[0]
      })
    );

    await cdp.evaluate(`(() => {
      localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' }));
      return true;
    })()`);
    await reloadPage(cdp);
    const gardenEnglishClosed = await snapshot(cdp);
    await cdp.evaluate("(() => { document.getElementById('garden-open').click(); return true; })()");
    const gardenEnglish = await snapshot(cdp);
    check(
      '英文界面家园与种子文案同步翻译',
      gardenEnglishClosed.gardenButtonText === 'Garden' &&
        gardenEnglish.gardenTitle === 'Garden' &&
        gardenEnglish.gardenSeeds[0].name === 'Grass' &&
        gardenEnglish.gardenSeeds[0].price === '20 points' &&
        gardenEnglish.gardenSeeds[0].reward === 'Harvest +15',
      JSON.stringify({
        button: gardenEnglishClosed.gardenButtonText,
        title: gardenEnglish.gardenTitle,
        seed: gardenEnglish.gardenSeeds[0]
      })
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    const gardenMobile = await cdp.evaluate(`(() => {
      const seed = document.querySelector('#garden-seeds .seed-card');
      const plot = document.querySelector('#garden-plots .garden-plot');
      const dialog = document.getElementById('garden-dialog');
      return {
        visible: !document.getElementById('garden-backdrop').hidden,
        viewport: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        seedWidth: seed ? Math.round(seed.getBoundingClientRect().width) : 0,
        plotWidth: plot ? Math.round(plot.getBoundingClientRect().width) : 0,
        dialogScrolls: dialog.scrollHeight > dialog.clientHeight
      };
    })()`);
    check(
      '#garden 420px 移动端家园可用且无横向溢出',
      gardenMobile.visible &&
        gardenMobile.viewport <= 420 &&
        gardenMobile.seedWidth > 0 &&
        gardenMobile.plotWidth > 0 &&
        gardenMobile.scrollWidth <= 421,
      JSON.stringify(gardenMobile)
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    await cdp.evaluate('localStorage.clear()');
    await reloadPage(cdp);

    await cdp.evaluate("(() => { document.getElementById('dungeon-open').click(); return true; })()");
    const dungeonInitial = await snapshot(cdp);
    check(
      '副本入口打开面板：6 个扇区、金币 0、按钮可用',
      dungeonInitial.dungeonVisible &&
        dungeonInitial.dungeonButtonText === '副本' &&
        dungeonInitial.dungeonTitle === '副本轮盘' &&
        dungeonInitial.dungeonSegments.length === 6 &&
        dungeonInitial.dungeonSegments.map((seg) => seg.id).join(',') ===
          'points-5,coins-1,points-10,coins-2,points-20,coins-5' &&
        dungeonInitial.dungeonSegments.every((seg) => seg.winning === false) &&
        dungeonInitial.dungeonSegments[0].label === '积分 +5' &&
        dungeonInitial.dungeonCoins === '0' &&
        dungeonInitial.dungeonSpin.disabled === false &&
        dungeonInitial.dungeonSpin.label === '摇奖' &&
        dungeonInitial.dungeonResult === '',
      JSON.stringify({
        segments: dungeonInitial.dungeonSegments.map((seg) => seg.id),
        coins: dungeonInitial.dungeonCoins,
        spin: dungeonInitial.dungeonSpin
      })
    );

    await cdp.evaluate(`(() => {
      window.__dungeonOriginalRandom = Math.random;
      Math.random = () => 0.01;
      document.getElementById('dungeon-spin').click();
      Math.random = window.__dungeonOriginalRandom;
      return true;
    })()`);
    const dungeonPoints = await snapshot(cdp);
    const dungeonPointEvents = JSON.parse(dungeonPoints.pointsStored).events;
    const dungeonPointEvent = dungeonPointEvents[0];
    check(
      '摇中积分扇区：+5 积分、事件形状正确、按钮禁用并高亮 points-5',
      dungeonPoints.pointsBalance === '5' &&
        dungeonPoints.dungeonCoins === '0' &&
        dungeonPoints.toastVisible &&
        dungeonPoints.toastText === '获得 积分 +5' &&
        dungeonPoints.dungeonSpin.disabled &&
        dungeonPoints.dungeonSpin.label === '今天已经摇过了' &&
        dungeonPoints.dungeonResult === '今日掉落：积分 +5' &&
        dungeonPoints.dungeonSegments.filter((seg) => seg.winning).length === 1 &&
        dungeonPoints.dungeonSegments.find((seg) => seg.winning).id === 'points-5' &&
        dungeonPointEvents.length === 1 &&
        dungeonPointEvent.id === 'dungeon:' + dungeonPoints.dateValue &&
        dungeonPointEvent.type === 'dungeon' &&
        dungeonPointEvent.segment === 'points-5' &&
        dungeonPointEvent.amount === 5 &&
        dungeonPointEvent.coins === 0 &&
        typeof dungeonPointEvent.at === 'string' &&
        dungeonPointEvent.at.length > 0,
      JSON.stringify({ balance: dungeonPoints.pointsBalance, event: dungeonPointEvent })
    );

    await reloadPage(cdp);
    await cdp.evaluate("(() => { document.getElementById('dungeon-open').click(); return true; })()");
    const dungeonPointReloaded = await snapshot(cdp);
    check(
      '刷新后保留已摇状态、当天结果与中奖高亮',
      dungeonPointReloaded.pointsBalance === '5' &&
        dungeonPointReloaded.dungeonCoins === '0' &&
        dungeonPointReloaded.dungeonSpin.disabled &&
        dungeonPointReloaded.dungeonSpin.label === '今天已经摇过了' &&
        dungeonPointReloaded.dungeonResult === '今日掉落：积分 +5' &&
        dungeonPointReloaded.dungeonSegments.filter((seg) => seg.winning).length === 1 &&
        dungeonPointReloaded.dungeonSegments.find((seg) => seg.winning).id === 'points-5' &&
        JSON.parse(dungeonPointReloaded.pointsStored).events.length === 1,
      JSON.stringify({
        balance: dungeonPointReloaded.pointsBalance,
        winning: dungeonPointReloaded.dungeonSegments.filter((seg) => seg.winning)
      })
    );

    await cdp.evaluate(`(() => {
      const button = document.getElementById('dungeon-spin');
      button.disabled = false;
      button.click();
      return true;
    })()`);
    const dungeonRepeat = await snapshot(cdp);
    check(
      '同日重复触发不追加事件，提示今天已经摇过',
      JSON.parse(dungeonRepeat.pointsStored).events.length === 1 &&
        dungeonRepeat.pointsBalance === '5' &&
        dungeonRepeat.dungeonSpin.disabled &&
        dungeonRepeat.toastVisible &&
        dungeonRepeat.toastText === '今天已经摇过了，明天再来吧',
      JSON.stringify({ events: JSON.parse(dungeonRepeat.pointsStored).events.length, toast: dungeonRepeat.toastText })
    );

    await cdp.evaluate('localStorage.clear()');
    await reloadPage(cdp);
    await cdp.evaluate("(() => { document.getElementById('dungeon-open').click(); return true; })()");
    const dungeonCoinsFresh = await snapshot(cdp);
    await cdp.evaluate(`(() => {
      window.__dungeonOriginalRandom = Math.random;
      Math.random = () => 0.6;
      document.getElementById('dungeon-spin').click();
      Math.random = window.__dungeonOriginalRandom;
      return true;
    })()`);
    const dungeonCoinsView = await snapshot(cdp);
    const dungeonCoinEvents = JSON.parse(dungeonCoinsView.pointsStored).events;
    const dungeonCoinEvent = dungeonCoinEvents[0];
    check(
      '摇中金币扇区：+2 金币、积分不变、事件形状正确',
      dungeonCoinsFresh.dungeonCoins === '0' &&
        dungeonCoinsFresh.dungeonSpin.disabled === false &&
        dungeonCoinsView.pointsBalance === '0' &&
        dungeonCoinsView.dungeonCoins === '2' &&
        dungeonCoinsView.toastVisible &&
        dungeonCoinsView.toastText === '获得 金币 +2' &&
        dungeonCoinsView.dungeonSpin.disabled &&
        dungeonCoinsView.dungeonSpin.label === '今天已经摇过了' &&
        dungeonCoinsView.dungeonResult === '今日掉落：金币 +2' &&
        dungeonCoinsView.dungeonSegments.filter((seg) => seg.winning).length === 1 &&
        dungeonCoinsView.dungeonSegments.find((seg) => seg.winning).id === 'coins-2' &&
        dungeonCoinEvents.length === 1 &&
        dungeonCoinEvent.id === 'dungeon:' + dungeonCoinsView.dateValue &&
        dungeonCoinEvent.type === 'dungeon' &&
        dungeonCoinEvent.segment === 'coins-2' &&
        dungeonCoinEvent.amount === 0 &&
        dungeonCoinEvent.coins === 2,
      JSON.stringify({ balance: dungeonCoinsView.pointsBalance, coins: dungeonCoinsView.dungeonCoins, event: dungeonCoinEvent })
    );

    await reloadPage(cdp);
    await cdp.evaluate("(() => { document.getElementById('dungeon-open').click(); return true; })()");
    const dungeonCoinsReloaded = await snapshot(cdp);
    check(
      '刷新后金币余额与金币掉落保留',
      dungeonCoinsReloaded.pointsBalance === '0' &&
        dungeonCoinsReloaded.dungeonCoins === '2' &&
        dungeonCoinsReloaded.dungeonSegments.find((seg) => seg.winning).id === 'coins-2' &&
        JSON.parse(dungeonCoinsReloaded.pointsStored).events.length === 1,
      JSON.stringify({ points: dungeonCoinsReloaded.pointsBalance, coins: dungeonCoinsReloaded.dungeonCoins })
    );

    await cdp.evaluate(`(() => {
      localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' }));
      return true;
    })()`);
    await reloadPage(cdp);
    const dungeonEnglishClosed = await snapshot(cdp);
    await cdp.evaluate("(() => { document.getElementById('dungeon-open').click(); return true; })()");
    const dungeonEnglish = await snapshot(cdp);
    check(
      '英文界面副本文案同步翻译',
      dungeonEnglishClosed.dungeonButtonText === 'Dungeon' &&
        dungeonEnglish.dungeonTitle === 'Dungeon wheel' &&
        dungeonEnglish.dungeonHint === 'Spin the wheel once a day for a random points or coin drop.' &&
        dungeonEnglish.dungeonSegments[3].label === '2 coins' &&
        dungeonEnglish.dungeonSpin.label === 'Already spun today' &&
        dungeonEnglish.dungeonResult === "Today's drop: 2 coins",
      JSON.stringify({
        button: dungeonEnglishClosed.dungeonButtonText,
        title: dungeonEnglish.dungeonTitle,
        spin: dungeonEnglish.dungeonSpin.label,
        result: dungeonEnglish.dungeonResult
      })
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 420,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true
    });
    const dungeonMobile = await cdp.evaluate(`(() => {
      const segment = document.querySelector('#dungeon-wheel .wheel-segment');
      const wheel = document.getElementById('dungeon-wheel');
      const dialog = document.getElementById('dungeon-dialog');
      return {
        visible: !document.getElementById('dungeon-backdrop').hidden,
        viewport: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        wheelWidth: Math.round(wheel.getBoundingClientRect().width),
        segmentWidth: segment ? Math.round(segment.getBoundingClientRect().width) : 0,
        dialogWidth: Math.round(dialog.getBoundingClientRect().width)
      };
    })()`);
    check(
      '#dungeon 420px 移动端可用且无横向溢出',
      dungeonMobile.visible &&
        dungeonMobile.viewport <= 420 &&
        dungeonMobile.wheelWidth > 0 &&
        dungeonMobile.segmentWidth > 0 &&
        dungeonMobile.dialogWidth <= dungeonMobile.viewport &&
        dungeonMobile.scrollWidth <= 421,
      JSON.stringify(dungeonMobile)
    );
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    await cdp.evaluate(`(() => {
      localStorage.removeItem(window.LedgerCore.POINTS_STORAGE_KEY);
      localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY);
      return true;
    })()`);
    await reloadPage(cdp);

    check('页面无未捕获异常', pageErrors.length === 0, pageErrors.join(' | '));

    console.log('\n' + passed + ' passed, ' + failed + ' failed');
  } finally {
    if (cdp) {
      cdp.close();
    }
    await stopBrowser(child, profileDir);
  }

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('E2E 测试失败：' + error.stack);
  process.exitCode = 1;
});
