#!/usr/bin/env node
/**
 * verify-ledger 的驱动脚本。
 *
 * 用无头 Chrome（CDP）打开真实的 ledger/index.html（file:// 场景），
 * 在临时 user-data-dir 里跑一条 journey，并把证据写进 .verify/ledger/<runId>/。
 * 不依赖任何 npm 包，只用 Node 18+ 自带能力。
 *
 * 用法：
 *   node .claude/skills/verify-ledger/verify.mjs --doctor
 *   node .claude/skills/verify-ledger/verify.mjs --journey add-entry
 *   node .claude/skills/verify-ledger/verify.mjs --journey ./my-journey.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { pngFramesToGif } from './gif.mjs';

const skillDir = dirname(fileURLToPath(import.meta.url));
// .claude/skills/verify-ledger -> 项目根
const projectRoot = resolve(skillDir, '..', '..', '..');
const ledgerDir = join(projectRoot, 'ledger');
const pageUrl = pathToFileURL(join(ledgerDir, 'index.html')).href;

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

const REQUIRED_FILES = [
  'index.html',
  'core.js',
  'app.js',
  'styles.css'
];

const delay = (ms) => new Promise((done) => setTimeout(done, ms));

function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('未找到 Chrome/Edge。安装 Chrome 或设置环境变量 CHROME_PATH 后重试。');
}

class CDP {
  constructor(webSocketUrl) {
    this.webSocketUrl = webSocketUrl;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.webSocketUrl);
    await new Promise((resolveOpen, rejectOpen) => {
      const timer = setTimeout(() => rejectOpen(new Error('WebSocket 连接超时')), 10000);
      this.ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolveOpen();
      });
      this.ws.addEventListener('error', () => {
        clearTimeout(timer);
        rejectOpen(new Error('WebSocket 连接失败'));
      });
    });
    this.ws.addEventListener('message', (event) => this.handleMessage(event.data));
    this.ws.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        pending.reject(new Error('CDP 连接已关闭，未完成：' + pending.method));
      }
      this.pending.clear();
    });
  }

  handleMessage(raw) {
    let message;
    try {
      message = JSON.parse(raw);
    } catch (error) {
      return;
    }
    if (message.id && this.pending.has(message.id)) {
      const pending = this.pending.get(message.id);
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error) {
        pending.reject(new Error(pending.method + ' 失败：' + message.error.message));
      } else {
        pending.resolve(message.result);
      }
      return;
    }
    if (!message.method) {
      return;
    }
    const listeners = this.listeners.get(message.method);
    if (listeners) {
      listeners.slice().forEach((listener) => listener(message.params));
    }
  }

  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.nextId;
    return new Promise((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        rejectSend(new Error('CDP 调用超时：' + method));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend, method, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, handler) {
    const listeners = this.listeners.get(method) || [];
    listeners.push(handler);
    this.listeners.set(method, listeners);
  }

  waitFor(method, timeoutMs = 15000) {
    return new Promise((resolveWait, rejectWait) => {
      const listeners = this.listeners.get(method) || [];
      const handler = (params) => {
        clearTimeout(timer);
        const current = this.listeners.get(method) || [];
        const index = current.indexOf(handler);
        if (index >= 0) {
          current.splice(index, 1);
        }
        resolveWait(params);
      };
      listeners.push(handler);
      this.listeners.set(method, listeners);
      const timer = setTimeout(() => {
        const current = this.listeners.get(method) || [];
        const index = current.indexOf(handler);
        if (index >= 0) {
          current.splice(index, 1);
        }
        rejectWait(new Error('等待事件超时：' + method));
      }, timeoutMs);
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (result.exceptionDetails) {
      const description =
        (result.exceptionDetails.exception && result.exceptionDetails.exception.description) ||
        result.exceptionDetails.text ||
        '未知异常';
      throw new Error('页面脚本异常：' + description);
    }
    return result.result ? result.result.value : undefined;
  }

  close() {
    try {
      this.ws.close();
    } catch (error) {
      // 忽略关闭异常
    }
  }
}

function launchChrome(chromePath, profileDir) {
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-component-update',
    '--allow-file-access-from-files',
    '--remote-debugging-port=0',
    '--user-data-dir=' + profileDir,
    '--window-size=1280,900',
    'about:blank'
  ];
  const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });

  const devtoolsUrl = new Promise((resolveUrl, rejectUrl) => {
    let buffer = '';
    const timer = setTimeout(() => rejectUrl(new Error('等待 Chrome DevTools 启动超时')), 20000);
    child.stderr.on('data', (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolveUrl(match[1]);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      rejectUrl(new Error('Chrome 进程提前退出，退出码 ' + code));
    });
  });

  return { child, devtoolsUrl };
}

async function getPageTarget(devtoolsUrl) {
  const port = new URL(devtoolsUrl).port;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/json/list');
      const targets = await response.json();
      const page = targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
      if (page) {
        return page;
      }
    } catch (error) {
      // DevTools 端点尚未就绪，继续轮询
    }
    await delay(100);
  }
  throw new Error('未能获取 Chrome 页面调试目标');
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
  throw new Error('页面加载后应用未就绪（window.LedgerCore / #entry-form 缺失）');
}

async function navigateAndWait(cdp, url) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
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
  const q = (id) => document.getElementById(id);
  const text = (node) => (node ? node.textContent : '');
  const errorOf = (errorId, controlId) => ({
    hidden: q(errorId).hidden,
    text: q(errorId).textContent,
    ariaInvalid: q(controlId).getAttribute('aria-invalid')
  });
  return {
    title: document.title,
    total: q('total-amount').textContent,
    count: q('total-count').textContent,
    listCount: q('list-count').textContent,
    entries: Array.from(document.querySelectorAll('#entry-list .entry')).map((node) => ({
      id: node.dataset.id,
      category: node.dataset.category,
      amountCents: Number(node.dataset.amount),
      amountText: text(node.querySelector('.entry-amount')),
      dateText: text(node.querySelector('.entry-date')),
      note: text(node.querySelector('.entry-note')),
      bookkeeper: node.dataset.bookkeeper || '',
      mood: node.dataset.mood || '',
      weather: node.dataset.weather || '',
      place: node.dataset.place || '',
      avatar: node.dataset.bookkeeperAvatar || ''
    })),
    stats: Array.from(document.querySelectorAll('#stats .stat')).map((node) => ({
      category: node.dataset.category,
      amountCents: Number(node.dataset.amount),
      amountText: text(node.querySelector('.stat-amount'))
    })),
    storedEntries: localStorage.getItem(window.LedgerCore.STORAGE_KEY),
    storedCategories: localStorage.getItem(window.LedgerCore.CATEGORY_STORAGE_KEY),
    storedBookkeepers: localStorage.getItem(window.LedgerCore.BOOKKEEPER_STORAGE_KEY),
    storedSkin: localStorage.getItem(window.LedgerCore.SKIN_STORAGE_KEY),
    skin: document.documentElement.dataset.skin || '',
    skinScheme: getComputedStyle(document.documentElement).colorScheme,
    skinBg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
    skinCards: Array.from(document.querySelectorAll('#skin-list .skin-option')).map((card) => ({
      value: card.dataset.skinChoice,
      label: (card.querySelector('.skin-option-name').firstChild || {}).nodeValue || '',
      active: card.classList.contains('is-active')
    })),
    emptyVisible: !q('empty-state').hidden,
    statsEmptyVisible: !q('stats-empty').hidden,
    banner: { visible: !q('banner').hidden, text: q('banner-text').textContent },
    toast: {
      visible: !q('toast').hidden,
      text: q('toast-message').textContent,
      undoVisible: !q('toast-undo').hidden
    },
    amountError: errorOf('amount-error', 'amount'),
    placeError: errorOf('place-error', 'place'),
    categoryError: { hidden: q('category-error').hidden, text: q('category-error').textContent },
    bookkeeperError: { hidden: q('bookkeeper-error').hidden, text: q('bookkeeper-error').textContent },
    settingsVisible: !q('settings-backdrop').hidden,
    settingsCategories: Array.from(document.querySelectorAll('#category-list .category-row')).map((row) => ({
      name: row.dataset.category,
      usage: text(row.querySelector('.category-usage')),
      isDefault: !!row.querySelector('.category-badge'),
      editing: !!row.querySelector('.rename-input'),
      error: row.querySelector('.category-row-error') && !row.querySelector('.category-row-error').hidden
        ? row.querySelector('.category-row-error').textContent
        : ''
    })),
    settingsBookkeepers: Array.from(document.querySelectorAll('#bookkeeper-list .bookkeeper-row')).map((row) => ({
      name: row.dataset.bookkeeper,
      usage: text(row.querySelector('.category-usage')),
      avatar: row.querySelector('.avatar-select') ? row.querySelector('.avatar-select').value : '',
      editing: !!row.querySelector('.rename-input'),
      error: row.querySelector('.category-row-error') && !row.querySelector('.category-row-error').hidden
        ? row.querySelector('.category-row-error').textContent
        : ''
    })),
    filterValues: {
      category: q('filter-category').value,
      bookkeeper: q('filter-bookkeeper').value,
      mood: q('filter-mood').value,
      weather: q('filter-weather').value,
      place: q('filter-place').value
    },
    filterOptions: {
      category: Array.from(q('filter-category').options).map((option) => option.value),
      bookkeeper: Array.from(q('filter-bookkeeper').options).map((option) => option.value),
      mood: Array.from(q('filter-mood').options).map((option) => option.value),
      weather: Array.from(q('filter-weather').options).map((option) => option.value),
      place: Array.from(q('filter-place').options).map((option) => option.value)
    },
    formOptions: {
      category: Array.from(q('category').options).map((option) => option.value),
      bookkeeper: Array.from(q('bookkeeper').options).map((option) => option.value),
      weather: Array.from(q('weather').options).map((option) => option.value)
    },
    todayValue: q('date').value
  };
})()`;

function json(value) {
  return JSON.stringify(value);
}

class Context {
  constructor(cdp, evidenceDir) {
    this.cdp = cdp;
    this.evidenceDir = evidenceDir;
    this.checks = [];
    this.consoleErrors = [];
    this.screenshots = [];
    this.frames = [];
    this.gifs = [];
    this.startedAt = new Date().toISOString();
  }

  async eval(expression) {
    return this.cdp.evaluate(expression);
  }

  expect(name, condition, detail) {
    const ok = !!condition;
    this.checks.push({ name, ok, detail: detail === undefined ? null : String(detail) });
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (!ok && detail !== undefined ? '  <' + String(detail) + '>' : ''));
    return ok;
  }

  async snapshot() {
    return this.cdp.evaluate(SNAPSHOT_EXPRESSION);
  }

  async waitFor(expression, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await this.cdp.evaluate(expression)) {
        return true;
      }
      await delay(50);
    }
    throw new Error('等待页面条件超时：' + expression);
  }

  async reload() {
    await reloadPage(this.cdp);
  }

  async sleep(ms) {
    await delay(ms);
  }

  async addEntry(options = {}) {
    const assignments = [];
    const set = (id, value) => {
      if (value !== undefined && value !== null) {
        assignments.push('document.getElementById(' + json(id) + ').value = ' + json(String(value)) + ';');
      }
    };
    set('amount', options.amount);
    set('category', options.category);
    set('bookkeeper', options.bookkeeper);
    set('mood', options.mood);
    set('weather', options.weather);
    set('place', options.place);
    set('note', options.note);
    set('date', options.date);
    await this.cdp.evaluate(`(() => {
      ${assignments.join('\n      ')}
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
  }

  async submitAmount(amount) {
    await this.cdp.evaluate(`(() => {
      document.getElementById('amount').value = ${json(String(amount))};
      document.getElementById('entry-form').requestSubmit();
      return true;
    })()`);
  }

  async selectFilter(dimension, value) {
    const ids = {
      category: 'filter-category',
      bookkeeper: 'filter-bookkeeper',
      mood: 'filter-mood',
      weather: 'filter-weather',
      place: 'filter-place'
    };
    const id = ids[dimension];
    if (!id) {
      throw new Error('未知筛选维度：' + dimension);
    }
    await this.cdp.evaluate(`(() => {
      const select = document.getElementById(${json(id)});
      select.value = ${json(String(value))};
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return select.value;
    })()`);
  }

  async selectAvatar(name, value) {
    await this.cdp.evaluate(`(() => {
      const row = Array.from(document.querySelectorAll('#bookkeeper-list .bookkeeper-row'))
        .find((node) => node.dataset.bookkeeper === ${json(name)});
      if (!row) throw new Error('未找到记账人行：' + ${json(name)});
      const select = row.querySelector('.avatar-select');
      if (!select) throw new Error('未找到头像选择框：' + ${json(name)});
      select.value = ${json(String(value))};
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return select.value;
    })()`);
  }

  async selectSkin(value) {
    await this.cdp.evaluate(`(() => {
      const card = document.querySelector(${json('#skin-list .skin-option[data-skin-choice="' + value + '"]')});
      if (!card) throw new Error('未找到皮肤卡片：' + ${json(String(value))});
      card.click();
      return true;
    })()`);
  }

  async openSettings() {
    await this.cdp.evaluate("(() => { document.getElementById('settings-open').click(); return true; })()");
  }

  async closeSettings() {
    await this.cdp.evaluate("(() => { document.getElementById('settings-close').click(); return true; })()");
  }

  async tab(name) {
    const ids = { categories: 'tab-categories', bookkeepers: 'tab-bookkeepers', skins: 'tab-skins' };
    const id = ids[name];
    if (!id) {
      throw new Error('未知设置页签：' + name);
    }
    await this.cdp.evaluate(`(() => { document.getElementById(${json(id)}).click(); return true; })()`);
  }

  async addCategory(name) {
    await this.cdp.evaluate(`(() => {
      document.getElementById('new-category').value = ${json(name)};
      document.getElementById('category-add-form').requestSubmit();
      return true;
    })()`);
  }

  async addBookkeeper(name) {
    await this.cdp.evaluate(`(() => {
      document.getElementById('new-bookkeeper').value = ${json(name)};
      document.getElementById('bookkeeper-add-form').requestSubmit();
      return true;
    })()`);
  }

  async rowAction(list, name, action) {
    const listId = list === 'bookkeepers' ? 'bookkeeper-list' : 'category-list';
    const rowClass = list === 'bookkeepers' ? '.bookkeeper-row' : '.category-row';
    const datasetKey = list === 'bookkeepers' ? 'bookkeeper' : 'category';
    await this.cdp.evaluate(`(() => {
      const row = Array.from(document.querySelectorAll(${json('#' + listId + ' ' + rowClass)}))
        .find((node) => node.dataset[${json(datasetKey)}] === ${json(name)});
      if (!row) throw new Error('未找到行：' + ${json(name)});
      const button = row.querySelector(${json('button[data-action="' + action + '"]')});
      if (!button) throw new Error('未找到操作按钮：' + ${json(action)});
      button.click();
      return true;
    })()`);
  }

  async renameRow(list, from, to) {
    await this.rowAction(list, from, 'rename');
    const listId = list === 'bookkeepers' ? 'bookkeeper-list' : 'category-list';
    const rowClass = list === 'bookkeepers' ? '.bookkeeper-row' : '.category-row';
    await this.cdp.evaluate(`(() => {
      const input = document.querySelector(${json('#' + listId + ' .rename-input')});
      if (!input) throw new Error('未进入改名状态');
      input.value = ${json(to)};
      input.closest(${json(rowClass)}).querySelector('button[data-action="save"]').click();
      return true;
    })()`);
  }

  async removeCategory(name) {
    await this.rowAction('categories', name, 'delete');
  }

  async removeBookkeeper(name) {
    await this.rowAction('bookkeepers', name, 'delete');
  }

  async deleteEntry(id) {
    await this.cdp.evaluate(`(() => {
      const row = document.querySelector(${json('#entry-list .entry[data-id="' + id + '"]')});
      if (!row) throw new Error('未找到记录行：' + ${json(id)});
      const button = row.querySelector('button[data-action="delete"]');
      if (!button) throw new Error('未找到删除按钮');
      button.click();
      return true;
    })()`);
  }

  async undoDelete() {
    await this.cdp.evaluate("(() => { document.getElementById('toast-undo').click(); return true; })()");
  }

  async screenshot(name = 'page') {
    const result = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
    const file = join(this.evidenceDir, name + '.png');
    writeFileSync(file, Buffer.from(result.data, 'base64'));
    this.screenshots.push(name + '.png');
    return file;
  }

  async frame() {
    const result = await this.cdp.send('Page.captureScreenshot', { format: 'png' });
    const framesDir = join(this.evidenceDir, 'frames');
    mkdirSync(framesDir, { recursive: true });
    const file = join(framesDir, 'frame-' + String(this.frames.length).padStart(3, '0') + '.png');
    const buffer = Buffer.from(result.data, 'base64');
    writeFileSync(file, buffer);
    this.frames.push(buffer);
    return file;
  }

  async gif(name = 'demo', options = {}) {
    if (this.frames.length < 2) {
      throw new Error('生成 GIF 至少需要两帧，当前只有 ' + this.frames.length + ' 帧');
    }
    const file = join(this.evidenceDir, name + '.gif');
    pngFramesToGif(this.frames, file, options);
    this.gifs.push(name + '.gif');
    console.log('GIF     ' + file + '  (' + this.frames.length + ' 帧)');
    return file;
  }

  result(status, error) {
    const failed = this.checks.filter((check) => !check.ok);
    return {
      journey: this.journeyName || null,
      status,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      error: error ? String(error.stack || error) : null,
      checks: this.checks,
      passed: this.checks.length - failed.length,
      failed: failed.length,
      screenshots: this.screenshots,
      gifs: this.gifs,
      consoleErrors: this.consoleErrors
    };
  }
}

async function startBrowser(chromePath, profileDir) {
  const { child, devtoolsUrl } = launchChrome(chromePath, profileDir);
  const wsUrl = await devtoolsUrl;
  const page = await getPageTarget(wsUrl);
  const cdp = new CDP(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  const consoleErrors = [];
  const capture = (text) => {
    if (text) {
      consoleErrors.push(String(text));
      console.log('CONSOLE  ' + String(text));
    }
  };
  cdp.on('Runtime.exceptionThrown', (params) => {
    const details = params.exceptionDetails || {};
    capture((details.exception && details.exception.description) || details.text);
  });
  cdp.on('Log.entryAdded', (params) => {
    if (params.entry && params.entry.level === 'error') {
      capture(params.entry.text);
    }
  });
  cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type === 'error') {
      capture((params.args || []).map((arg) => arg.value || arg.description || '').join(' '));
    }
  });
  return { child, cdp, consoleErrors };
}

async function stopBrowser(child, profileDir) {
  if (child && !child.killed) {
    if (process.platform === 'win32') {
      await new Promise((done) => {
        const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
        killer.on('exit', done);
        killer.on('error', done);
      });
    } else {
      try {
        child.kill('SIGTERM');
      } catch (error) {
        // 已退出
      }
    }
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      rmSync(profileDir, { recursive: true, force: true });
      return;
    } catch (error) {
      await delay(100);
    }
  }
}

function resolveJourney(name) {
  if (name.endsWith('.mjs') || name.endsWith('.js')) {
    return isAbsolute(name) ? name : resolve(process.cwd(), name);
  }
  return join(skillDir, 'journeys', name + '.mjs');
}

async function runJourney(name) {
  const chromePath = findChrome();
  const profileDir = mkdtempSync(join(tmpdir(), 'ledger-verify-'));
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const evidenceDir = join(projectRoot, '.verify', 'ledger', runId);
  mkdirSync(evidenceDir, { recursive: true });

  let browser = null;
  let cdp = null;
  let ctx = null;
  let status = 'passed';
  let failure = null;

  try {
    browser = await startBrowser(chromePath, profileDir);
    cdp = browser.cdp;
    await navigateAndWait(cdp, pageUrl);

    ctx = new Context(cdp, evidenceDir);
    ctx.journeyName = name;
    ctx.consoleErrors = browser.consoleErrors;

    const journeyPath = resolveJourney(name);
    if (!existsSync(journeyPath)) {
      throw new Error('找不到 journey：' + journeyPath);
    }
    const module = await import(pathToFileURL(journeyPath).href);
    if (typeof module.run !== 'function') {
      throw new Error('journey 必须导出 run(ctx)：' + journeyPath);
    }
    await module.run(ctx);

    // 功能操作 GIF 是硬证据：没有 GIF 的 journey 一律算失败。
    ctx.expect('产出一份功能操作 GIF（ctx.gif）', ctx.gifs.length > 0, ctx.gifs.join(', ') || '没有 GIF');

    if (ctx.checks.some((check) => !check.ok)) {
      status = 'failed';
    }
  } catch (error) {
    status = 'error';
    failure = error;
    console.error('ERROR  ' + (error && error.stack ? error.stack : error));
  } finally {
    // 无论 journey 通过、失败还是抛错，都留下最后一帧截图。
    if (ctx && cdp) {
      try {
        await ctx.screenshot('final');
      } catch (error) {
        console.error('ERROR  最终截图失败：' + (error && error.message ? error.message : error));
      }
    }
    const result = ctx
      ? ctx.result(status, failure)
      : {
          journey: name,
          status,
          error: failure ? String(failure.stack || failure) : null,
          checks: [],
          passed: 0,
          failed: 0,
          screenshots: [],
          gifs: [],
          consoleErrors: browser ? browser.consoleErrors : []
        };
    writeFileSync(join(evidenceDir, 'result.json'), JSON.stringify(result, null, 2));
    if (cdp) {
      cdp.close();
    }
    await stopBrowser(browser ? browser.child : null, profileDir);
    console.log('EVIDENCE  ' + join(evidenceDir, 'result.json'));
  }

  if (status !== 'passed') {
    process.exitCode = 1;
  }
}

async function runDoctor() {
  const failures = [];
  const checks = [];
  const check = (name, ok, detail) => {
    checks.push({ name, ok });
    console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (detail ? '  <' + detail + '>' : ''));
    if (!ok) {
      failures.push(name);
    }
  };

  console.log('PROJECT  ' + projectRoot);
  console.log('PAGE     ' + pageUrl);

  const major = Number(process.versions.node.split('.')[0]);
  check('Node.js >= 18（当前 ' + process.version + '）', major >= 18);
  for (const file of REQUIRED_FILES) {
    check('存在 ledger/' + file, existsSync(join(ledgerDir, file)));
  }

  let chromePath = null;
  try {
    chromePath = findChrome();
    check('找到 Chrome/Edge', true, chromePath);
  } catch (error) {
    check('找到 Chrome/Edge', false, error.message);
  }

  if (failures.length > 0) {
    console.error('DOCTOR FAILED');
    process.exitCode = 1;
    return;
  }
  console.log('CHROME   ' + chromePath);

  const profileDir = mkdtempSync(join(tmpdir(), 'ledger-doctor-'));
  let browser = null;
  let cdp = null;
  try {
    browser = await startBrowser(chromePath, profileDir);
    cdp = browser.cdp;
    await navigateAndWait(cdp, pageUrl);

    const state = await cdp.evaluate(`(() => ({
      title: document.title,
      core: typeof window.LedgerCore === 'object',
      parse: typeof window.LedgerCore.parseAmountToCents === 'function',
      total: document.getElementById('total-amount').textContent,
      form: !!document.getElementById('entry-form'),
      storage: (() => {
        try {
          localStorage.setItem('__doctor_probe__', '1');
          const value = localStorage.getItem('__doctor_probe__');
          localStorage.removeItem('__doctor_probe__');
          return value === '1';
        } catch (error) {
          return false;
        }
      })()
    }))()`);

    check('页面标题为「记账本」', state.title === '记账本', state.title);
    check('window.LedgerCore 已加载', state.core);
    check('LedgerCore.parseAmountToCents 可用', state.parse);
    check('#entry-form 存在', state.form);
    check('合计初始为 0.00', state.total === '0.00', state.total);
    check('localStorage 可写', state.storage);
    check('页面无控制台错误', browser.consoleErrors.length === 0, browser.consoleErrors.join(' | '));
  } catch (error) {
    check('驱动页面', false, error.message);
  } finally {
    if (cdp) {
      cdp.close();
    }
    await stopBrowser(browser ? browser.child : null, profileDir);
  }

  if (failures.length > 0) {
    console.error('DOCTOR FAILED');
    process.exitCode = 1;
  } else {
    console.log('DOCTOR OK');
  }
}

function usage() {
  console.log(`用法：
  node .claude/skills/verify-ledger/verify.mjs --doctor
  node .claude/skills/verify-ledger/verify.mjs --journey <name|path>

journey 名会解析到 .claude/skills/verify-ledger/journeys/<name>.mjs；
也可以传一个 .mjs 路径。journey 必须导出 async function run(ctx)。`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    usage();
    return;
  }
  if (args.includes('--doctor')) {
    await runDoctor();
    return;
  }
  const journeyIndex = args.indexOf('--journey');
  if (journeyIndex >= 0 && args[journeyIndex + 1]) {
    await runJourney(args[journeyIndex + 1]);
    return;
  }
  usage();
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
