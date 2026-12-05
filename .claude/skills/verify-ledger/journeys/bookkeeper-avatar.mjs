/**
 * Journey：记账人头像。
 *
 * 覆盖默认分配、设置里改头像、明细即时更新、刷新持久化、改名搬移、删除清理。
 * 运行：node .claude/skills/verify-ledger/verify.mjs --journey bookkeeper-avatar
 */
export async function run(ctx) {
  const avatars = await ctx.eval('window.LedgerCore.AVATAR_VALUES');
  ctx.expect('头像注册表有 8 个固定内部值', Array.isArray(avatars) && avatars.length === 8, JSON.stringify(avatars));

  await ctx.openSettings();
  await ctx.tab('bookkeepers');
  await ctx.addBookkeeper('小明');

  const expectedDefault = await ctx.eval("window.LedgerCore.defaultAvatarFor('小明')");
  let view = await ctx.snapshot();
  let row = view.settingsBookkeepers.find((item) => item.name === '小明');
  ctx.expect('新增记账人按名字获得默认头像', !!row && row.avatar === expectedDefault, row ? row.avatar : 'missing');
  await ctx.frame();
  await ctx.closeSettings();

  await ctx.addEntry({ amount: '12.34', category: '餐饮', bookkeeper: '小明', note: '午饭' });
  view = await ctx.snapshot();
  let entry = view.entries.find((item) => item.note === '午饭');
  ctx.expect('明细显示默认头像', !!entry && entry.avatar === expectedDefault, entry ? entry.avatar : 'missing');

  await ctx.openSettings();
  await ctx.tab('bookkeepers');
  await ctx.selectAvatar('小明', 'panda');
  view = await ctx.snapshot();
  row = view.settingsBookkeepers.find((item) => item.name === '小明');
  ctx.expect('设置里可把头像切到熊猫', !!row && row.avatar === 'panda', row ? row.avatar : 'missing');
  await ctx.frame();
  await ctx.screenshot('settings-avatar');
  await ctx.closeSettings();

  view = await ctx.snapshot();
  entry = view.entries.find((item) => item.note === '午饭');
  ctx.expect('明细头像立即变为熊猫', !!entry && entry.avatar === 'panda', entry ? entry.avatar : 'missing');
  await ctx.frame();
  ctx.expect(
    '显式头像写入记账人配置',
    (() => {
      try {
        const config = JSON.parse(view.storedBookkeepers);
        return config.avatars && config.avatars['小明'] === 'panda';
      } catch (error) {
        return false;
      }
    })(),
    view.storedBookkeepers
  );
  await ctx.screenshot('entries-avatar');

  await ctx.reload();
  view = await ctx.snapshot();
  entry = view.entries.find((item) => item.note === '午饭');
  ctx.expect('刷新后头像仍是熊猫', !!entry && entry.avatar === 'panda', entry ? entry.avatar : 'missing');
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('bookkeepers');
  await ctx.renameRow('bookkeepers', '小明', '小红');
  await ctx.closeSettings();
  view = await ctx.snapshot();
  entry = view.entries.find((item) => item.note === '午饭');
  ctx.expect(
    '改名后头像跟着走',
    !!entry && entry.bookkeeper === '小红' && entry.avatar === 'panda',
    entry ? JSON.stringify(entry) : 'missing'
  );

  await ctx.deleteEntry(entry.id);
  await ctx.openSettings();
  await ctx.tab('bookkeepers');
  await ctx.removeBookkeeper('小红');
  view = await ctx.snapshot();
  ctx.expect('删除记账人后设置里没有该行', !view.settingsBookkeepers.some((item) => item.name === '小红'));
  ctx.expect(
    '删除记账人后配置里不再保留该头像',
    (() => {
      try {
        const config = JSON.parse(view.storedBookkeepers);
        return !config.avatars || config.avatars['小红'] === undefined;
      } catch (error) {
        return false;
      }
    })(),
    view.storedBookkeepers
  );

  await ctx.gif('bookkeeper-avatar', { delay: 80 });
}
