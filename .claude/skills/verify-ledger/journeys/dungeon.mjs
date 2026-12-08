export async function run(ctx) {
  await ctx.eval('localStorage.clear()');
  await ctx.reload();

  let view = await ctx.snapshot();
  ctx.expect(
    '积分卡旁有副本入口，面板默认关闭',
    view.dungeonButtonText === '副本' && view.dungeonVisible === false,
    view.dungeonButtonText + '/' + view.dungeonVisible
  );

  await ctx.eval("(() => { document.getElementById('dungeon-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '副本面板展示 6 个扇区与金币 0',
    view.dungeonVisible &&
      view.dungeonTitle === '副本轮盘' &&
      view.dungeonSegments.length === 6 &&
      view.dungeonSegments.map((seg) => seg.id).join(',') ===
        'points-5,coins-1,points-10,coins-2,points-20,coins-5' &&
      view.dungeonSegments.every((seg) => seg.winning === false) &&
      view.dungeonSegments[0].label === '积分 +5' &&
      view.dungeonCoins === '0' &&
      view.dungeonSpin.disabled === false &&
      view.dungeonSpin.label === '摇奖' &&
      view.dungeonResult === '',
    JSON.stringify({
      segments: view.dungeonSegments.map((seg) => seg.id),
      coins: view.dungeonCoins,
      spin: view.dungeonSpin
    })
  );
  await ctx.frame();
  await ctx.screenshot('dungeon-panel');

  await ctx.eval(`(() => {
    window.__dungeonOriginalRandom = Math.random;
    Math.random = () => 0.01;
    document.getElementById('dungeon-spin').click();
    Math.random = window.__dungeonOriginalRandom;
    return true;
  })()`);
  await ctx.sleep(1300);
  view = await ctx.snapshot();
  const events = JSON.parse(view.storedPoints).events;
  const event = events[0];
  ctx.expect(
    '摇中 points-5：积分 +5、事件正确、按钮禁用且扇区高亮',
    view.pointsBalance === '5' &&
      view.dungeonCoins === '0' &&
      view.toast.visible &&
      view.toast.text === '获得 积分 +5' &&
      view.dungeonSpin.disabled &&
      view.dungeonSpin.label === '今天已经摇过了' &&
      view.dungeonResult === '今日掉落：积分 +5' &&
      view.dungeonSegments.filter((seg) => seg.winning).length === 1 &&
      view.dungeonSegments.find((seg) => seg.winning).id === 'points-5' &&
      events.length === 1 &&
      event.id === 'dungeon:' + view.todayValue &&
      event.type === 'dungeon' &&
      event.segment === 'points-5' &&
      event.amount === 5 &&
      event.coins === 0,
    JSON.stringify({ balance: view.pointsBalance, event })
  );
  await ctx.frame();
  await ctx.screenshot('dungeon-won');

  await ctx.reload();
  await ctx.eval("(() => { document.getElementById('dungeon-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后仍显示今天已摇、当天结果与高亮',
    view.pointsBalance === '5' &&
      view.dungeonSpin.disabled &&
      view.dungeonSpin.label === '今天已经摇过了' &&
      view.dungeonResult === '今日掉落：积分 +5' &&
      view.dungeonSegments.filter((seg) => seg.winning).length === 1 &&
      view.dungeonSegments.find((seg) => seg.winning).id === 'points-5' &&
      JSON.parse(view.storedPoints).events.length === 1,
    JSON.stringify({
      balance: view.pointsBalance,
      winning: view.dungeonSegments.filter((seg) => seg.winning)
    })
  );
  await ctx.frame();

  await ctx.eval(`(() => {
    const button = document.getElementById('dungeon-spin');
    button.disabled = false;
    button.click();
    return true;
  })()`);
  view = await ctx.snapshot();
  ctx.expect(
    '同日重复触发不追加事件',
    JSON.parse(view.storedPoints).events.length === 1 &&
      view.pointsBalance === '5' &&
      view.dungeonSpin.disabled &&
      view.toast.visible,
    JSON.stringify({ events: JSON.parse(view.storedPoints).events.length, toast: view.toast.text })
  );
  await ctx.frame();

  await ctx.gif('dungeon', { delay: 80 });
}
