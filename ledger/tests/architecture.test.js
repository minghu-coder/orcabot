/**
 * 架构守卫：浏览器驱动只允许有一份实现。
 *
 * 背景：Chrome 查找、启动、CDP 连接和进程树清理曾经同时存在于
 * ledger/tests/browser-e2e.mjs 与 .claude/skills/verify-ledger/verify.mjs。
 * 两份副本已经漂移（e2e 收尾不等待 Chrome 退出，TEMP 里留下 profile 目录），
 * 而且每个 agent 都要读两遍。唯一实现放在 ledger/tests/browser-driver.mjs。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
    } else if (/\.(mjs|js|cjs)$/.test(name)) {
      files.push(full);
    }
  }
  return files;
}

test('浏览器驱动只有一份实现：其它代码文件不得复制 Chrome 启动/CDP/清理', () => {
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

test('e2e 与 verify-ledger 都导入共享浏览器驱动', () => {
  for (const consumer of CONSUMERS) {
    const text = readFileSync(resolve(repoRoot, consumer), 'utf8');
    assert.ok(
      text.includes('browser-driver.mjs'),
      consumer + ' 必须从 ' + driverPath + ' 导入浏览器驱动，不能自己实现。'
    );
  }
});
