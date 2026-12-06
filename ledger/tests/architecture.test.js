/**
 * 架构守卫：浏览器驱动只允许有一份实现。
 *
 * 背景：Chrome 查找、启动、CDP 连接和进程树清理曾经同时存在于
 * ledger/tests/browser-e2e.mjs 与 .claude/skills/verify-ledger/verify.mjs。
 * 两份副本已经漂移（e2e 收尾不等待 Chrome 退出，TEMP 里留下 profile 目录），
 * 而且每个 agent 都要读两遍。唯一实现放在 ledger/tests/browser-driver.mjs。
 *
 * 守卫覆盖三件事：
 * 1. 唯一实现文件存在（改名/移走而不是删除指纹也能被抓住）；
 * 2. 除它之外任何代码文件（含网页内联脚本）都不得出现驱动指纹；
 * 3. 两个消费方必须用真实的 import 语句导入它——注释里提到路径不算。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const testsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(testsDir, '..', '..');
const driverPath = join('ledger', 'tests', 'browser-driver.mjs');
const driverAbs = resolve(repoRoot, driverPath);
const guardAbs = fileURLToPath(import.meta.url);

// 这些指纹只该出现在唯一实现里；在别的代码文件里出现就是又抄了一份。
const FORBIDDEN = [
  '--remote-debugging-port=0',
  'DevTools listening on',
  'taskkill',
  'CHROME_CANDIDATES',
  'class CDP'
];

const CONSUMERS = [
  'ledger/tests/browser-e2e.mjs',
  '.claude/skills/verify-ledger/verify.mjs'
];

const IGNORED_DIRS = new Set(['.git', '.verify', 'node_modules']);

// 网页内联脚本也算代码（ledger/index.html 的首屏脚本就在 <script> 里）。
const CODE_FILE_RE = /\.(mjs|js|cjs|html?)$/;

function listCodeFiles(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    if (IGNORED_DIRS.has(name)) {
      continue;
    }
    const full = join(dir, name);
    const info = statSync(full);
    if (info.isDirectory()) {
      files.push(...listCodeFiles(full));
    } else if (CODE_FILE_RE.test(name)) {
      files.push(full);
    }
  }
  return files;
}

/**
 * 去掉 JS 注释、保留其余源码（含字符串字面量）。
 *
 * 消费方检查必须基于“真实代码”：只删掉 import、把导入留在注释里
 * （或反过来，注释里写着路径）都不能骗过守卫。字符串里的内容不在本函数
 * 处理范围内——没人会把 import 语句写进字符串。
 * @param {string} text
 * @returns {string}
 */
function stripComments(text) {
  let out = '';
  let i = 0;
  let state = 'code';

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (state === 'code') {
      if (ch === '/' && next === '/') {
        state = 'line-comment';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block-comment';
        i += 2;
        continue;
      }
      if (ch === "'") {
        state = 'single-quote';
      } else if (ch === '"') {
        state = 'double-quote';
      } else if (ch === '`') {
        state = 'template';
      }
      out += ch;
      i += 1;
      continue;
    }

    if (state === 'line-comment') {
      if (ch === '\n') {
        state = 'code';
        out += ch;
      }
      i += 1;
      continue;
    }

    if (state === 'block-comment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    // 字符串 / 模板字面量：原样保留，只处理反斜杠转义。
    if (ch === '\\') {
      out += ch + (next === undefined ? '' : next);
      i += 2;
      continue;
    }
    out += ch;
    if (
      (state === 'single-quote' && ch === "'") ||
      (state === 'double-quote' && ch === '"') ||
      (state === 'template' && ch === '`')
    ) {
      state = 'code';
    }
    i += 1;
  }

  return out;
}

/**
 * 提取源码里所有真实 import 的模块说明符（静态 import 与静态可读的 import()）。
 * @param {string} text
 * @returns {string[]}
 */
function importSources(text) {
  const code = stripComments(text);
  const sources = [];
  const patterns = [
    // import x from 'm' / import { a, b } from "m" / import 'm'（可跨行）
    /\bimport\s+(?:[^'"]*?\bfrom\s*)?(['"])([^'"\n]+)\1/g,
    // await import('m')
    /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(code)) !== null) {
      sources.push(match[2]);
    }
  }
  return sources;
}

test('唯一实现 ledger/tests/browser-driver.mjs 存在', () => {
  assert.ok(
    existsSync(driverAbs),
    '缺少浏览器驱动唯一实现 ' + driverPath + '。\n' +
      '修复：恢复该文件；如果是改名或移动了它，请同步更新 architecture.test.js 的 driverPath、' +
      'CONSUMERS 检查以及所有消费方的 import。'
  );
});

test('浏览器驱动只有一份实现：其它代码文件（含网页内联脚本）不得复制 Chrome 启动/CDP/清理', () => {
  const violations = [];
  for (const file of listCodeFiles(repoRoot)) {
    if (file === driverAbs || file === guardAbs) {
      continue;
    }
    const text = readFileSync(file, 'utf8');
    for (const token of FORBIDDEN) {
      if (text.includes(token)) {
        violations.push(relative(repoRoot, file) + ' 含有 `' + token + '`');
      }
    }
  }
  assert.equal(
    violations.length,
    0,
    '浏览器驱动只能有一份实现。\n发现副本：\n- ' +
      violations.join('\n- ') +
      '\n修复：把 Chrome 查找/启动/CDP/进程清理改为从 ' +
      driverPath +
      ' 导入，并删除本地副本。'
  );
});

test('e2e 与 verify-ledger 通过真实 import 语句导入共享浏览器驱动', () => {
  for (const consumer of CONSUMERS) {
    const consumerAbs = resolve(repoRoot, consumer);
    const sources = importSources(readFileSync(consumerAbs, 'utf8'));
    const resolved = sources
      .filter((specifier) => specifier.startsWith('.'))
      .map((specifier) => resolve(dirname(consumerAbs), specifier));
    assert.ok(
      resolved.includes(driverAbs),
      consumer + ' 必须用真实的 import 语句从 ' + driverPath + ' 导入浏览器驱动。\n' +
        '修复：恢复形如 import { startBrowser, stopBrowser } from \'…/ledger/tests/browser-driver.mjs\'; 的导入；' +
        '注释里提到路径不算数。\n' +
        '实际解析到的导入：' +
        (resolved.length > 0 ? resolved.map((file) => relative(repoRoot, file)).join(', ') : '（无）')
    );
  }
});

test('导入检查的解析器本身可信：注释里的 import 不算，真实 import 都算', () => {
  // 只留注释：必须解析不到任何导入——这是“删 import 留注释”的回归夹具。
  assert.deepEqual(importSources("// import { startBrowser } from './browser-driver.mjs';\n"), []);
  assert.deepEqual(importSources('/* import { startBrowser } from "./browser-driver.mjs"; */\n'), []);
  // 真实导入：各种形态都要解析到。
  assert.deepEqual(importSources("import { a } from '../x/browser-driver.mjs';"), ['../x/browser-driver.mjs']);
  assert.deepEqual(importSources('import {\n  a,\n  b\n} from "./browser-driver.mjs";'), ['./browser-driver.mjs']);
  assert.deepEqual(importSources("import './browser-driver.mjs';"), ['./browser-driver.mjs']);
  assert.deepEqual(importSources("const m = await import('./browser-driver.mjs');"), ['./browser-driver.mjs']);
  assert.deepEqual(importSources("import a from 'a.mjs';\nimport b from 'b.mjs';"), ['a.mjs', 'b.mjs']);
});
