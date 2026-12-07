/**
 * Journey：语言切换。
 *
 * 覆盖中文/英文两张固定卡片、点击即时生效（<html lang> 与全部界面文案）、
 * 刷新保留、账本数据逐字节不变，以及坏配置/未知值回退中文。
 * 运行：node .claude/skills/verify-ledger/verify.mjs --journey lang-switch
 */
export async function run(ctx) {
  const langs = await ctx.eval('window.LedgerCore.LANG_VALUES');
  ctx.expect(
    '语言注册表有 2 个固定内部值（zh / en）',
    Array.isArray(langs) && langs.join(',') === 'zh,en',
    JSON.stringify(langs)
  );

  await ctx.addEntry({ amount: '12.34', category: '餐饮', note: '午饭', place: '公司' });
  let view = await ctx.snapshot();
  const ledgerBefore = { entries: view.storedEntries, total: view.total, count: view.count, rowIds: view.entries.map((row) => row.id) };
  ctx.expect(
    '默认界面为中文：<html lang> 为 zh-CN 且未写入语言偏好',
    view.lang === 'zh-CN' && view.storedLang === null && view.title === '记账本',
    view.lang + '/' + view.storedLang
  );
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('lang');
  view = await ctx.snapshot();
  ctx.expect(
    '设置里显示两张语言卡片且中文使用中',
    view.langCards.length === 2 &&
      view.langCards.map((card) => card.value).join(',') === 'zh,en' &&
      view.langCards.map((card) => card.code).join(',') === 'ZH,EN' &&
      view.langCards.map((card) => card.label).join(',') === '中文,English' &&
      view.langCards.filter((card) => card.active).map((card) => card.value).join(',') === 'zh',
    JSON.stringify(view.langCards)
  );
  await ctx.frame();
  await ctx.screenshot('settings-lang');

  await ctx.selectLang('en');
  view = await ctx.snapshot();
  const englishSubmit = await ctx.eval(
    "(document.querySelector('#entry-form button[type=\"submit\"]') || {}).textContent || ''"
  );
  ctx.expect(
    '点击 English 立即生效：<html lang>、标题与表单按钮换成英文',
    view.lang === 'en' && view.title === 'Ledger' && englishSubmit === 'Add entry',
    view.lang + '/' + view.title + '/' + englishSubmit
  );
  ctx.expect(
    '切换提示与存储键写入 en',
    view.toast.visible &&
      view.toast.text === 'Language switched to English' &&
      (() => {
        try {
          const config = JSON.parse(view.storedLang);
          return config.version === 1 && config.lang === 'en';
        } catch (error) {
          return false;
        }
      })(),
    view.toast.text + '/' + view.storedLang
  );
  ctx.expect(
    '语言卡片标记当前语言为 en',
    view.langCards.filter((card) => card.active).map((card) => card.value).join(',') === 'en',
    JSON.stringify(view.langCards.map((card) => card.value + ':' + card.active))
  );
  ctx.expect(
    '切换语言不改动账本数据：存储逐字节一致、合计与行 id 不变',
    view.storedEntries === ledgerBefore.entries &&
      view.total === ledgerBefore.total &&
      view.entries.map((row) => row.id).join(',') === ledgerBefore.rowIds.join(','),
    view.total + '/' + view.count
  );
  ctx.expect(
    '用户数据（分类、备注、地点）不翻译',
    view.entries[0] &&
      view.entries[0].category === '餐饮' &&
      view.entries[0].note === '午饭' &&
      view.entries[0].place === '公司',
    JSON.stringify(view.entries[0] && [view.entries[0].category, view.entries[0].note, view.entries[0].place])
  );
  await ctx.frame();
  await ctx.closeSettings();
  await ctx.screenshot('entries-en');

  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后语言保留为 en',
    view.lang === 'en' && view.title === 'Ledger' && JSON.parse(view.storedLang).lang === 'en',
    view.lang + '/' + view.storedLang
  );
  ctx.expect(
    '刷新后账本数据不受语言影响',
    view.storedEntries === ledgerBefore.entries && view.total === ledgerBefore.total,
    view.total
  );
  await ctx.frame();

  await ctx.openSettings();
  await ctx.tab('lang');
  await ctx.selectLang('zh');
  view = await ctx.snapshot();
  ctx.expect(
    '切回中文立即生效',
    view.lang === 'zh-CN' &&
      view.title === '记账本' &&
      view.toast.text === '已切换语言为「中文」' &&
      JSON.parse(view.storedLang).lang === 'zh',
    view.lang + '/' + view.toast.text
  );
  await ctx.frame();
  await ctx.closeSettings();

  await ctx.eval("localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, '{broken'); true");
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '坏语言配置回退中文并提示，不改写原始数据',
    view.lang === 'zh-CN' &&
      view.banner.visible &&
      view.banner.text === '语言设置无法读取，已恢复为默认中文。' &&
      view.storedLang === '{broken' &&
      view.storedEntries === ledgerBefore.entries,
    view.lang + '/' + view.banner.text
  );
  await ctx.frame();

  await ctx.eval(
    `localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'fr' })); true`
  );
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '未知语言值回退中文并提示',
    view.lang === 'zh-CN' &&
      view.banner.visible &&
      view.banner.text === '语言设置无法读取，已恢复为默认中文。',
    view.lang + '/' + view.banner.text
  );
  await ctx.frame();

  await ctx.eval('localStorage.removeItem(window.LedgerCore.LANG_STORAGE_KEY); true');
  await ctx.reload();
  view = await ctx.snapshot();
  ctx.expect(
    '无语言配置时按默认中文加载且无提示',
    view.lang === 'zh-CN' && !view.banner.visible,
    view.lang
  );
  await ctx.frame();

  await ctx.gif('lang-switch', { delay: 90 });
}
