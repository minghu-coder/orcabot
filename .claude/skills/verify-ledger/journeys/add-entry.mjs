/**
 * Journey：记一笔 + 金额校验 + 分类统计 + 刷新持久化。
 *
 * 这是 verify-ledger 自带的自证 journey：跑通它说明驱动链路本身可用。
 * 运行：node .claude/skills/verify-ledger/verify.mjs --journey add-entry
 */
export async function run(ctx) {
  let view = await ctx.snapshot();
  ctx.expect('空账本：合计 0.00', view.total === '0.00', view.total);
  ctx.expect('空账本：显示空状态', view.emptyVisible && view.entries.length === 0);

  await ctx.addEntry({ amount: '0.1', category: '餐饮', note: '包子' });
  await ctx.frame();
  await ctx.addEntry({
    amount: '0.2',
    category: '交通',
    note: '地铁',
    mood: 'happy',
    weather: 'sunny',
    place: '公司'
  });
  await ctx.frame();

  view = await ctx.snapshot();
  ctx.expect('两笔合计 0.30（无浮点长串）', view.total === '0.30', view.total);
  ctx.expect('合计笔数 2 笔', view.count === '2 笔', view.count);
  ctx.expect('明细两行', view.entries.length === 2, view.entries.length);

  const subway = view.entries.find((entry) => entry.note === '地铁');
  ctx.expect(
    '可选字段心情/天气/地点随记录保存',
    !!subway && subway.mood === 'happy' && subway.weather === 'sunny' && subway.place === '公司',
    subway ? JSON.stringify(subway) : 'missing'
  );
  ctx.expect(
    '金额按「分」渲染为两位小数',
    !!subway && subway.amountCents === 20 && subway.amountText === '¥0.20',
    subway ? subway.amountText : 'missing'
  );

  const stats = Object.fromEntries(view.stats.map((row) => [row.category, row.amountCents]));
  ctx.expect('分类统计：餐饮 10 分、交通 20 分', stats['餐饮'] === 10 && stats['交通'] === 20, JSON.stringify(stats));
  ctx.expect('分类统计隐藏空状态', !view.statsEmptyVisible);

  await ctx.submitAmount('abc');
  view = await ctx.snapshot();
  ctx.expect('非数字金额被拒并显示提示', !view.amountError.hidden && view.amountError.text.length > 0, JSON.stringify(view.amountError));
  ctx.expect('非数字金额未写入', view.entries.length === 2 && view.total === '0.30');
  await ctx.frame();

  await ctx.submitAmount('0');
  view = await ctx.snapshot();
  ctx.expect('金额 0 被拒', !view.amountError.hidden && view.entries.length === 2, JSON.stringify(view.amountError));

  await ctx.addEntry({ amount: '1.005', category: '餐饮' });
  view = await ctx.snapshot();
  ctx.expect('超过两位小数被拒（1.005 不写入）', !view.amountError.hidden && view.entries.length === 2);

  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect('刷新后合计仍在 0.30', view.total === '0.30' && view.entries.length === 2, view.total);
  ctx.expect('刷新后地点筛选出现「公司」', view.filterOptions.place.includes('公司'), JSON.stringify(view.filterOptions.place));
  ctx.expect(
    '刷新后 localStorage 仍是版本化结构',
    (() => {
      try {
        const parsed = JSON.parse(view.storedEntries);
        return parsed.version === 1 && parsed.entries.length === 2;
      } catch (error) {
        return false;
      }
    })(),
    view.storedEntries
  );

  await ctx.frame();
  await ctx.gif('add-entry', { delay: 80 });
  await ctx.screenshot('add-entry');
}
