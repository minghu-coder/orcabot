/**
 * Journey：皮肤设置。
 *
 * 覆盖四套固定皮肤、设置里点击即时切换（CSS 变量与 color-scheme 同步）、
 * 刷新持久化、账本数据不受影响，以及坏配置回退默认「墨夜」。
 * 运行：node .claude/skills/verify-ledger/verify.mjs --journey settings-skins
 */
export async function run(ctx) {
  const skins = await ctx.eval('window.LedgerCore.SKIN_VALUES');
  ctx.expect(
    '皮肤注册表有 4 个固定内部值',
    Array.isArray(skins) && skins.join(',') === 'ink,paper,matcha,sakura',
    JSON.stringify(skins)
  );

  await ctx.addEntry({ amount: '12.34', category: '餐饮', note: '午饭' });
  let view = await ctx.snapshot();
  const ledgerBefore = { entries: view.storedEntries, total: view.total, count: view.count };
  ctx.expect(
    '默认皮肤为墨夜（深色）',
    view.skin === 'ink' && view.skinBg === '#0a0d12' && view.skinScheme === 'dark',
    view.skin + '/' + view.skinBg + '/' + view.skinScheme
  );
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('skins');
  view = await ctx.snapshot();
  ctx.expect(
    '设置里显示四张皮肤卡片且墨夜使用中',
    view.skinCards.length === 4 &&
      view.skinCards.map((card) => card.value).join(',') === 'ink,paper,matcha,sakura' &&
      view.skinCards.filter((card) => card.active).map((card) => card.value).join(',') === 'ink',
    JSON.stringify(view.skinCards)
  );
  await ctx.frame();
  await ctx.screenshot('settings-skins');

  await ctx.selectSkin('paper');
  view = await ctx.snapshot();
  ctx.expect(
    '点击纸白立即生效：背景与配色方案同步',
    view.skin === 'paper' && view.skinBg === '#f6f3ed' && view.skinScheme === 'light',
    JSON.stringify([view.skin, view.skinBg, view.skinScheme])
  );
  ctx.expect(
    '切换提示可见',
    view.toast.visible && view.toast.text === '已切换皮肤为「纸白」',
    view.toast.text
  );
  ctx.expect(
    '纸白写入独立存储键',
    (() => {
      try {
        const config = JSON.parse(view.storedSkin);
        return config.version === 1 && config.skin === 'paper';
      } catch (error) {
        return false;
      }
    })(),
    view.storedSkin
  );
  ctx.expect(
    '切换皮肤不影响账本数据与合计',
    view.storedEntries === ledgerBefore.entries && view.total === ledgerBefore.total && view.count === ledgerBefore.count,
    view.total + '/' + view.count
  );
  await ctx.frame();
  await ctx.closeSettings();

  await ctx.screenshot('entries-paper');
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后皮肤保留为纸白',
    view.skin === 'paper' && view.skinBg === '#f6f3ed' && view.skinScheme === 'light',
    view.skin + '/' + view.skinBg
  );
  ctx.expect(
    '刷新后账本数据不受影响',
    view.storedEntries === ledgerBefore.entries && view.total === ledgerBefore.total,
    view.total
  );
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('skins');
  await ctx.selectSkin('matcha');
  view = await ctx.snapshot();
  ctx.expect(
    '切换抹茶生效',
    view.skin === 'matcha' && view.skinBg === '#eef3ea' && view.skinScheme === 'light',
    view.skin + '/' + view.skinBg
  );
  await ctx.frame();
  await ctx.selectSkin('sakura');
  view = await ctx.snapshot();
  ctx.expect(
    '切换樱花生效',
    view.skin === 'sakura' && view.skinBg === '#fbf0f2' && view.skinScheme === 'light',
    view.skin + '/' + view.skinBg
  );
  await ctx.frame();
  await ctx.selectSkin('ink');
  view = await ctx.snapshot();
  ctx.expect(
    '切回墨夜恢复深色',
    view.skin === 'ink' && view.skinBg === '#0a0d12' && view.skinScheme === 'dark',
    view.skin + '/' + view.skinBg
  );
  await ctx.frame();
  await ctx.closeSettings();

  await ctx.eval("localStorage.setItem(window.LedgerCore.SKIN_STORAGE_KEY, '{broken'); true");
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '坏皮肤配置回退墨夜并提示',
    view.skin === 'ink' &&
      view.skinBg === '#0a0d12' &&
      view.banner.visible &&
      view.banner.text === '皮肤设置无法读取，已恢复为默认皮肤。',
    view.skin + '/' + view.banner.text
  );
  ctx.expect(
    '坏配置不改写原始数据也不影响账本',
    view.storedSkin === '{broken' && view.storedEntries === ledgerBefore.entries && view.total === ledgerBefore.total,
    view.storedSkin
  );
  await ctx.frame();

  await ctx.gif('settings-skins', { delay: 90 });
}
