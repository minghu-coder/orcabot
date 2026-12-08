/**
 * Journey：签到积分与皮肤商店。
 *
 * 覆盖真实签到加分、连续签到统计、余额不足拦截、积分兑换皮肤、
 * 兑换扣分与刷新持久化，以及坏皮肤配置回退默认「墨夜」。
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
    '默认皮肤为墨夜（深色），未签到时积分为 0',
    view.skin === 'ink' &&
      view.skinBg === '#0a0d12' &&
      view.skinScheme === 'dark' &&
      view.pointsBalance === '0' &&
      view.checkinStreak === '' &&
      !view.checkin.disabled &&
      view.checkin.label === '签到 +10',
    JSON.stringify([view.skin, view.pointsBalance, view.checkin])
  );
  await ctx.frame();

  await ctx.eval("(() => { document.getElementById('checkin-button').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '真实签到一次获得 10 积分并提示',
    view.pointsBalance === '10' &&
      view.checkinStreak === '连续签到 1 天' &&
      view.checkin.disabled &&
      view.checkin.label === '今日已签到' &&
      view.toast.visible &&
      view.toast.text === '签到成功，获得 10 积分',
    JSON.stringify([view.pointsBalance, view.checkinStreak, view.toast.text])
  );
  ctx.expect(
    '签到事件以确定性 id 写入独立存储键',
    (() => {
      try {
        const config = JSON.parse(view.storedPoints);
        const event = config.events && config.events[0];
        return (
          config.version === 1 &&
          config.events.length === 1 &&
          event.type === 'checkin' &&
          event.amount === 10 &&
          /^checkin:\d{4}-\d{2}-\d{2}$/.test(event.id) &&
          typeof event.at === 'string' &&
          event.at.length > 0
        );
      } catch (error) {
        return false;
      }
    })(),
    view.storedPoints
  );
  await ctx.frame();
  await ctx.screenshot('entries-checkin');

  await ctx.eval("(() => { document.getElementById('checkin-button').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '重复点击不会重复加分',
    view.pointsBalance === '10' && JSON.parse(view.storedPoints).events.length === 1,
    view.pointsBalance
  );

  await ctx.eval(`(() => {
    const key = window.LedgerCore.POINTS_STORAGE_KEY;
    const config = JSON.parse(localStorage.getItem(key));
    const pad2 = (n) => String(n).padStart(2, '0');
    for (let i = 1; i <= 9; i++) {
      const date = new Date();
      date.setDate(date.getDate() - i);
      const day = date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
      config.events.push({ id: 'checkin:' + day, type: 'checkin', amount: 10, at: day + 'T00:00:00.000Z' });
    }
    localStorage.setItem(key, JSON.stringify(config));
    return config.events.length;
  })()`);
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '连续十天签到后余额 100、连续签到 10 天',
    view.pointsBalance === '100' && view.checkinStreak === '连续签到 10 天',
    JSON.stringify([view.pointsBalance, view.checkinStreak])
  );
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('skins');
  view = await ctx.snapshot();
  ctx.expect(
    '设置里显示四张皮肤卡片且墨夜使用中',
    view.skinCards.length === 4 &&
      view.skinCards.map((card) => card.value).join(',') === 'ink,paper,matcha,sakura' &&
      view.skinCards.find((card) => card.value === 'ink').active &&
      view.skinCards.find((card) => card.value === 'ink').state === '使用中',
    JSON.stringify(view.skinCards)
  );
  ctx.expect(
    '未兑换的付费皮肤显示锁定与所需积分',
    view.skinCards.find((card) => card.value === 'paper').locked &&
      view.skinCards.find((card) => card.value === 'paper').price === '需要 100 积分兑换' &&
      view.skinCards.find((card) => card.value === 'matcha').locked &&
      view.skinCards.find((card) => card.value === 'matcha').price === '需要 200 积分兑换' &&
      view.skinCards.find((card) => card.value === 'sakura').locked &&
      view.skinCards.find((card) => card.value === 'sakura').price === '需要 400 积分兑换',
    JSON.stringify(view.skinCards)
  );
  await ctx.frame();
  await ctx.screenshot('settings-shop');

  await ctx.selectSkin('matcha');
  view = await ctx.snapshot();
  ctx.expect(
    '积分不足时只提示所需积分，不切换也不扣分',
    view.skin === 'ink' &&
      view.pointsBalance === '100' &&
      view.toast.visible &&
      view.toast.text === '积分不足，需要 200 积分',
    JSON.stringify([view.skin, view.pointsBalance, view.toast.text])
  );
  await ctx.frame();

  await ctx.selectSkin('paper');
  view = await ctx.snapshot();
  ctx.expect(
    '兑换纸白立即生效并提示解锁',
    view.skin === 'paper' &&
      view.skinBg === '#f6f3ed' &&
      view.skinScheme === 'light' &&
      view.toast.visible &&
      view.toast.text === '已解锁皮肤「纸白」',
    JSON.stringify([view.skin, view.skinBg, view.toast.text])
  );
  ctx.expect(
    '兑换扣掉 100 积分并追加一条支出事件',
    (() => {
      try {
        const config = JSON.parse(view.storedPoints);
        const events = config.events;
        const spend = events[events.length - 1];
        const skinConfig = JSON.parse(view.storedSkin);
        return (
          view.pointsBalance === '0' &&
          spend.id === 'unlock:paper' &&
          spend.type === 'spend' &&
          spend.skin === 'paper' &&
          spend.amount === -100 &&
          events.length === 11 &&
          skinConfig.version === 1 &&
          skinConfig.skin === 'paper'
        );
      } catch (error) {
        return false;
      }
    })(),
    view.storedPoints
  );
  ctx.expect(
    '兑换皮肤不影响账本数据与合计',
    view.storedEntries === ledgerBefore.entries && view.total === ledgerBefore.total && view.count === ledgerBefore.count,
    view.total + '/' + view.count
  );
  await ctx.frame();
  await ctx.closeSettings();

  await ctx.screenshot('entries-paper');
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后皮肤保留为纸白、积分与连续签到保留',
    view.skin === 'paper' &&
      view.skinBg === '#f6f3ed' &&
      view.skinScheme === 'light' &&
      view.pointsBalance === '0' &&
      view.checkinStreak === '连续签到 10 天',
    JSON.stringify([view.skin, view.pointsBalance])
  );
  ctx.expect(
    '刷新后账本数据不受影响',
    view.storedEntries === ledgerBefore.entries && view.total === ledgerBefore.total,
    view.total
  );
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('skins');
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后纸白使用中、墨夜已拥有、其余仍锁定',
    view.skinCards.find((card) => card.value === 'paper').active &&
      view.skinCards.find((card) => card.value === 'paper').state === '使用中' &&
      !view.skinCards.find((card) => card.value === 'ink').locked &&
      view.skinCards.find((card) => card.value === 'ink').state === '已拥有' &&
      view.skinCards.find((card) => card.value === 'matcha').locked &&
      view.skinCards.find((card) => card.value === 'sakura').locked &&
      view.skinCards.find((card) => card.value === 'sakura').price === '需要 400 积分兑换',
    JSON.stringify(view.skinCards)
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
    '坏配置不改写原始数据也不影响账本与积分',
    view.storedSkin === '{broken' &&
      view.storedEntries === ledgerBefore.entries &&
      view.total === ledgerBefore.total &&
      view.pointsBalance === '0',
    view.storedSkin
  );
  await ctx.frame();

  await ctx.gif('settings-skins', { delay: 90 });
}
