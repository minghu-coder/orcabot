/**
 * browser-driver 的行为测试：只覆盖不依赖真实 Chrome 的清理重试逻辑。
 *
 * 背景：stopBrowser 在 Windows 上要等 Chrome 释放临时 profile 目录，
 * 失败后最多重试 20 次。这段重试此前没有测试——把 20 改成 1 也不会有测试失败。
 *
 * 运行：node --test ledger/tests/browser-driver.test.js
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { stopBrowser } from './browser-driver.mjs';

test('stopBrowser 删目录失败会重试，目录释放后成功', async () => {
  let removeCalls = 0;
  let waits = 0;
  await stopBrowser(null, '不存在的目录不会被真正访问', {
    rmSync: () => {
      removeCalls += 1;
      if (removeCalls < 3) {
        throw new Error('EBUSY: 目录仍被占用');
      }
    },
    delay: async () => {
      waits += 1;
    }
  });
  assert.equal(removeCalls, 3, '前两次失败后第三次成功；如果重试被去掉，这里会是 1');
  assert.equal(waits, 2, '每次失败后都要等待再重试');
});

test('stopBrowser 持续失败时最多尝试 20 次后放弃，不抛错也不死循环', async () => {
  let removeCalls = 0;
  await stopBrowser(null, '不存在的目录不会被真正访问', {
    rmSync: () => {
      removeCalls += 1;
      throw new Error('EPERM: 仍然占用');
    },
    delay: async () => {}
  });
  assert.equal(removeCalls, 20, '重试上限是 20 次；改成更小值或无限循环都会让本测试失败');
});

test('stopBrowser 默认配置下真实删除临时 profile 目录', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-driver-test-'));
  writeFileSync(join(dir, 'marker.txt'), 'x');
  await stopBrowser(null, dir);
  assert.equal(existsSync(dir), false, '临时目录应被删除');
  // 清理兜底：万一断言失败留下目录，再尝试删一次。
  rmSync(dir, { recursive: true, force: true });
});
