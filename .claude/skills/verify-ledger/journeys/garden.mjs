export async function run(ctx) {
  await ctx.eval(`(() => {
    const Core = window.LedgerCore;
    localStorage.setItem(
      Core.POINTS_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        events: [{ id: 'checkin:2026-12-08', type: 'checkin', amount: 100, at: '' }]
      })
    );
    return true;
  })()`);
  await ctx.reload();

  let view = await ctx.snapshot();
  ctx.expect(
    '积分卡旁有家园入口，默认未打开面板',
    view.gardenButtonText === '家园' && view.gardenVisible === false,
    view.gardenButtonText + '/' + view.gardenVisible
  );

  await ctx.eval("(() => { document.getElementById('garden-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '家园面板展示 6 种种子与 6 块空地',
    view.gardenVisible &&
      view.gardenTitle === '家园' &&
      view.gardenSeeds.length === 6 &&
      view.gardenSeeds.map((seed) => seed.id).join(',') ===
        'grass,wildflower,sunflower,tree,cactus,clover' &&
      view.gardenPlots.length === 6 &&
      view.gardenPlots.every((plot) => plot.empty),
    JSON.stringify({
      seeds: view.gardenSeeds.map((seed) => seed.id),
      plots: view.gardenPlots.length
    })
  );
  ctx.expect(
    '种子价格与收获积分符合注册表',
    view.gardenSeeds[0].price === '20 积分' &&
      view.gardenSeeds[0].reward === '收获 +15' &&
      view.gardenSeeds[5].price === '400 积分' &&
      view.gardenSeeds[5].reward === '收获 +320',
    JSON.stringify(view.gardenSeeds.map((seed) => seed.price + '/' + seed.reward))
  );
  await ctx.frame();
  await ctx.screenshot('garden-panel');

  await ctx.eval(
    "(() => { document.querySelector('#garden-seeds .seed-card[data-seed=\"grass\"] button[data-action=\"plant\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  ctx.expect(
    '种下小草扣 20 积分并占用第一块地',
    view.pointsBalance === '80' &&
      view.toast.visible &&
      view.toast.text === '已种下「小草」' &&
      view.gardenPlots[0].seed === 'grass' &&
      view.gardenPlots[0].empty === false &&
      view.gardenPlots[0].ready === false &&
      view.gardenPlots[0].status.indexOf('还剩') === 0,
    JSON.stringify({ balance: view.pointsBalance, plot0: view.gardenPlots[0] })
  );
  await ctx.frame();

  await ctx.eval(
    "(() => { document.querySelector('#garden-seeds .seed-card[data-seed=\"clover\"] button[data-action=\"plant\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  ctx.expect(
    '积分不足时提示且不扣分',
    view.pointsBalance === '80' &&
      view.toast.visible &&
      view.toast.text === '积分不足，种下「四叶草」需要 400 积分' &&
      JSON.parse(view.storedPoints).events.length === 2,
    JSON.stringify({ balance: view.pointsBalance, toast: view.toast.text })
  );
  await ctx.frame();

  await ctx.eval(`(() => {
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
  await ctx.reload();
  await ctx.eval("(() => { document.getElementById('garden-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '回填时间后小草成熟可收获',
    view.gardenPlots[0].ready &&
      view.gardenPlots[0].harvestable &&
      view.gardenPlots[0].status === '可收获' &&
      view.pointsBalance === '80',
    JSON.stringify(view.gardenPlots[0])
  );
  await ctx.frame();

  await ctx.eval(
    "(() => { document.querySelector('#garden-plots .garden-plot[data-plot=\"0\"] button[data-action=\"harvest\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  const events = JSON.parse(view.storedPoints).events;
  const last = events[events.length - 1];
  ctx.expect(
    '收获小草加 15 积分、清空地块并写入 harvest 事件',
    view.pointsBalance === '95' &&
      view.toast.visible &&
      view.toast.text === '已收获「小草」，获得 15 积分' &&
      view.gardenPlots[0].empty &&
      events.length === 3 &&
      last.id === 'harvest:1' &&
      last.type === 'harvest' &&
      last.seed === 'grass' &&
      last.plot === 0 &&
      last.amount === 15,
    JSON.stringify({ balance: view.pointsBalance, event: last })
  );
  await ctx.frame();
  await ctx.screenshot('garden-harvested');

  await ctx.reload();
  await ctx.eval("(() => { document.getElementById('garden-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后家园积分与地块状态保留',
    view.pointsBalance === '95' &&
      view.gardenPlots[0].empty &&
      JSON.parse(view.storedPoints).events.length === 3,
    JSON.stringify({ balance: view.pointsBalance, plot0: view.gardenPlots[0] })
  );
  await ctx.frame();

  await ctx.eval(`(() => {
    localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' }));
    return true;
  })()`);
  await ctx.reload();
  const englishClosed = await ctx.snapshot();
  await ctx.eval("(() => { document.getElementById('garden-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '英文界面家园与种子文案同步翻译',
    englishClosed.gardenButtonText === 'Garden' &&
      view.gardenTitle === 'Garden' &&
      view.gardenSeeds[0].name === 'Grass' &&
      view.gardenSeeds[0].price === '20 points' &&
      view.gardenSeeds[0].reward === 'Harvest +15',
    JSON.stringify({
      button: englishClosed.gardenButtonText,
      title: view.gardenTitle,
      seed: view.gardenSeeds[0]
    })
  );
  await ctx.frame();
  await ctx.screenshot('garden-en');

  await ctx.gif('garden', { delay: 80 });
}
