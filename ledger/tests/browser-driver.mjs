/**
 * 无头 Chrome 的唯一实现：查找、启动、连接 CDP、清理自己的进程树与临时 profile。
 *
 * 仓库里任何其它代码不得再复制这些逻辑；ledger/tests/architecture.test.js 会扫描
 * `--remote-debugging-port=0`、`DevTools listening on`、`taskkill`、`CHROME_CANDIDATES`、
 * `class CDP` 这些指纹，发现第二份就失败，并在报错里给出修复方式。
 *
 * 零依赖，只用 Node 18+ 自带能力。调用方：
 * - ledger/tests/browser-e2e.mjs
 * - .claude/skills/verify-ledger/verify.mjs
 */
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);

export const delay = (ms) => new Promise((done) => setTimeout(done, ms));

export function findChrome() {
  for (const candidate of CHROME_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('未找到 Chrome/Edge。安装 Chrome 或设置环境变量 CHROME_PATH 后重试。');
}

export function launchChrome(chromePath, profileDir, options = {}) {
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
    '--user-data-dir=' + profileDir
  ];
  if (options.windowSize) {
    args.push('--window-size=' + options.windowSize);
  }
  args.push('about:blank');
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

/**
 * 启动 Chrome，连上页面目标，开启 Page/Runtime/Log 三个域，并收集控制台错误。
 * 失败时会先清理自己启动的进程与临时 profile，再把异常抛给调用方。
 * @param {string} chromePath
 * @param {string} profileDir
 * @param {{windowSize?: string}} [options]
 * @returns {Promise<{child: import('node:child_process').ChildProcess,
 *                    cdp: CDP, consoleErrors: string[]}>}
 */
export async function startBrowser(chromePath, profileDir, options = {}) {
  const { child, devtoolsUrl } = launchChrome(chromePath, profileDir, options);
  try {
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
  } catch (error) {
    await stopBrowser(child, profileDir);
    throw error;
  }
}

/**
 * 只杀自己启动的 Chrome 进程树，再删除本次的临时 profile。
 * Windows 上等 taskkill 退出后重试删除，避免 Chrome 仍占用目录而留下垃圾。
 * @param {import('node:child_process').ChildProcess|null} child
 * @param {string} profileDir
 * @param {{rmSync?: Function, delay?: Function}} [hooks] 仅测试用：替换删目录与等待实现
 */
export async function stopBrowser(child, profileDir, hooks = {}) {
  const removeDir = hooks.rmSync || rmSync;
  const wait = hooks.delay || delay;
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
      removeDir(profileDir, { recursive: true, force: true });
      return;
    } catch (error) {
      await wait(100);
    }
  }
}
