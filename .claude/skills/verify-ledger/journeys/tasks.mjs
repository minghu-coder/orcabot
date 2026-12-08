export async function run(ctx) {
  const seeded = await ctx.eval(`(() => {
    const Core = window.LedgerCore;
    const categories = ['餐饮', '交通', '购物', '住房', '娱乐', '其他'];
    const entries = [];
    for (let i = 0; i < 10; i += 1) {
      entries.push({
        id: 'journey-task-' + i,
        amount: 100 + i,
        category: categories[i % categories.length],
        date: i === 0 ? '2026-12-05' : i === 1 ? '2026-12-06' : i === 2 ? '2026-12-07' : '2026-12-0' + ((i % 5) + 1),
        note: '任务 ' + i,
        bookkeeper: i % 2 === 0 ? '我' : '小明',
        mood: 'happy',
        weather: 'sunny',
        place: '公司'
      });
    }
    const events = [];
    for (let day = 1; day <= 7; day += 1) {
      events.push({ id: 'checkin:2026-12-0' + day, type: 'checkin', amount: 10, at: '' });
    }
    localStorage.setItem(Core.STORAGE_KEY, JSON.stringify({ version: 1, entries }));
    localStorage.setItem(
      Core.CATEGORY_STORAGE_KEY,
      JSON.stringify({ version: 1, categories, default: '其他' })
    );
    localStorage.setItem(
      Core.BOOKKEEPER_STORAGE_KEY,
      JSON.stringify({ version: 1, bookkeepers: ['我', '小明'], avatars: {}, default: '我' })
    );
    localStorage.setItem(Core.POINTS_STORAGE_KEY, JSON.stringify({ version: 1, events }));
    localStorage.removeItem(Core.SKIN_STORAGE_KEY);
    localStorage.removeItem(Core.LANG_STORAGE_KEY);
    return true;
  })()`);
  ctx.expect('埋入 10 笔记录与 7 天签到事件', seeded === true, String(seeded));
  await ctx.reload();

  const taskOf = (view, id) => view.tasks.find((task) => task.id === id);

  let view = await ctx.snapshot();
  ctx.expect(
    '积分卡旁有任务入口，默认未打开面板',
    view.tasksButtonText === '任务' && view.tasksVisible === false,
    view.tasksButtonText + '/' + view.tasksVisible
  );

  await ctx.eval("(() => { document.getElementById('tasks-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '任务面板列出 33 个任务，id 与注册表一致',
    view.tasksVisible &&
      view.tasksTitle === '任务' &&
      view.tasks.length === 33 &&
      view.tasks.map((task) => task.id).join(',') ===
        'entry-10,entry-50,entry-100,mood-10,weather-10,place-10,checkin-7,category-all,bookkeeper-2,weekend,note-10,big-100,day-3,month-30,days-30,mood-all,weather-all,category-20,checkin-30,shop-1,checkin-100,place-kinds-10,streak-14,weekday-all,year-100,streak-entries-7,bookkeeper-3,day-5,checkin-3,checkin-21,checkin-50,checkin-month-20,checkin-weekend',
    JSON.stringify(view.tasks.map((task) => task.id))
  );
  ctx.expect(
    '进度从现有记录与积分日志派生',
    taskOf(view, 'entry-10').progress === '10/10' &&
      taskOf(view, 'entry-50').progress === '10/50' &&
      taskOf(view, 'mood-10').progress === '10/10' &&
      taskOf(view, 'weather-10').progress === '10/10' &&
      taskOf(view, 'place-10').progress === '10/10' &&
      taskOf(view, 'checkin-7').progress === '7/7' &&
      taskOf(view, 'category-all').progress === '6/6' &&
      taskOf(view, 'bookkeeper-2').progress === '2/2' &&
      taskOf(view, 'weekend').progress === '2/2' &&
      taskOf(view, 'note-10').progress === '10/10' &&
      taskOf(view, 'big-100').progress === '0/1' &&
      taskOf(view, 'day-3').progress === '3/3' &&
      taskOf(view, 'month-30').progress === '10/30' &&
      taskOf(view, 'days-30').progress === '7/30' &&
      taskOf(view, 'mood-all').progress === '1/4' &&
      taskOf(view, 'weather-all').progress === '1/5' &&
      taskOf(view, 'category-20').progress === '2/20' &&
      taskOf(view, 'checkin-30').progress === '7/30' &&
      taskOf(view, 'shop-1').progress === '0/1' &&
      taskOf(view, 'checkin-100').progress === '7/100' &&
      taskOf(view, 'place-kinds-10').progress === '1/10' &&
      taskOf(view, 'streak-14').progress === '7/14' &&
      taskOf(view, 'weekday-all').progress === '5/5' &&
      taskOf(view, 'year-100').progress === '10/100' &&
      taskOf(view, 'streak-entries-7').progress === '7/7' &&
      taskOf(view, 'bookkeeper-3').progress === '2/3' &&
      taskOf(view, 'day-5').progress === '3/5' &&
      taskOf(view, 'checkin-3').progress === '3/3' &&
      taskOf(view, 'checkin-21').progress === '7/21' &&
      taskOf(view, 'checkin-50').progress === '7/50' &&
      taskOf(view, 'checkin-month-20').progress === '7/20' &&
      taskOf(view, 'checkin-weekend').progress === '2/2',
    JSON.stringify(view.tasks.map((task) => task.id + ':' + task.progress))
  );
  ctx.expect(
    '完成任务显示领取按钮，未完成留在进行中',
    taskOf(view, 'entry-10').status === '可领取' &&
      taskOf(view, 'entry-10').claimLabel === '领取 +10' &&
      taskOf(view, 'note-10').status === '可领取' &&
      taskOf(view, 'note-10').claimLabel === '领取 +15' &&
      taskOf(view, 'weekday-all').claimLabel === '领取 +20' &&
      taskOf(view, 'checkin-3').claimLabel === '领取 +10' &&
      taskOf(view, 'checkin-weekend').claimLabel === '领取 +15' &&
      taskOf(view, 'day-3').status === '可领取' &&
      taskOf(view, 'entry-50').status === '进行中' &&
      taskOf(view, 'entry-50').claimable === false,
    JSON.stringify({
      claim: taskOf(view, 'entry-10').claimLabel,
      active: taskOf(view, 'entry-50').status
    })
  );
  await ctx.frame();
  await ctx.screenshot('tasks-panel');

  await ctx.eval(
    "(() => { document.querySelector('#task-list .task-item[data-task-id=\"entry-10\"] button[data-action=\"claim\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  const claimedEvents = JSON.parse(view.storedPoints).events;
  const claimedEvent = claimedEvents[claimedEvents.length - 1];
  ctx.expect(
    '领取 entry-10 即时加 10 分并写入 task 事件',
    view.pointsBalance === '80' &&
      view.toast.visible &&
      view.toast.text === '已领取「记账新秀」+10 积分' &&
      claimedEvents.length === 8 &&
      claimedEvent.id === 'task:entry-10' &&
      claimedEvent.type === 'task' &&
      claimedEvent.task === 'entry-10' &&
      claimedEvent.amount === 10,
    JSON.stringify({ balance: view.pointsBalance, event: claimedEvent })
  );
  ctx.expect(
    '领取后状态变为已领取，按钮消失',
    taskOf(view, 'entry-10').claimed &&
      taskOf(view, 'entry-10').status === '已领取' &&
      taskOf(view, 'entry-10').claimable === false,
    JSON.stringify(taskOf(view, 'entry-10'))
  );
  await ctx.frame();
  await ctx.screenshot('tasks-claimed');

  await ctx.eval(
    "(() => { document.querySelector('#task-list .task-item[data-task-id=\"note-10\"] button[data-action=\"claim\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  const newEvents = JSON.parse(view.storedPoints).events;
  const newEvent = newEvents[newEvents.length - 1];
  ctx.expect(
    '领取新增任务 note-10 即时加 15 分并写入 task 事件',
    view.pointsBalance === '95' &&
      view.toast.visible &&
      view.toast.text === '已领取「备注习惯」+15 积分' &&
      newEvents.length === 9 &&
      newEvent.id === 'task:note-10' &&
      newEvent.type === 'task' &&
      newEvent.task === 'note-10' &&
      newEvent.amount === 15,
    JSON.stringify({ balance: view.pointsBalance, event: newEvent })
  );
  ctx.expect(
    '新增任务领取后状态变为已领取',
    taskOf(view, 'note-10').claimed &&
      taskOf(view, 'note-10').status === '已领取' &&
      taskOf(view, 'note-10').claimable === false,
    JSON.stringify(taskOf(view, 'note-10'))
  );
  await ctx.frame();

  await ctx.eval(
    "(() => { document.querySelector('#task-list .task-item[data-task-id=\"weekday-all\"] button[data-action=\"claim\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  const weekdayEvents = JSON.parse(view.storedPoints).events;
  const weekdayEvent = weekdayEvents[weekdayEvents.length - 1];
  ctx.expect(
    '领取工作日全勤任务 weekday-all 即时加 20 分并写入 task 事件',
    view.pointsBalance === '115' &&
      view.toast.visible &&
      view.toast.text === '已领取「工作日全勤」+20 积分' &&
      weekdayEvents.length === 10 &&
      weekdayEvent.id === 'task:weekday-all' &&
      weekdayEvent.type === 'task' &&
      weekdayEvent.task === 'weekday-all' &&
      weekdayEvent.amount === 20,
    JSON.stringify({ balance: view.pointsBalance, event: weekdayEvent })
  );
  await ctx.frame();

  await ctx.eval(
    "(() => { document.querySelector('#task-list .task-item[data-task-id=\"checkin-3\"] button[data-action=\"claim\"]').click(); return true; })()"
  );
  view = await ctx.snapshot();
  const checkinEvents = JSON.parse(view.storedPoints).events;
  const checkinEvent = checkinEvents[checkinEvents.length - 1];
  ctx.expect(
    '领取签到起步任务 checkin-3 即时加 10 分并写入 task 事件',
    view.pointsBalance === '125' &&
      view.toast.visible &&
      view.toast.text === '已领取「签到起步」+10 积分' &&
      checkinEvents.length === 11 &&
      checkinEvent.id === 'task:checkin-3' &&
      checkinEvent.type === 'task' &&
      checkinEvent.task === 'checkin-3' &&
      checkinEvent.amount === 10,
    JSON.stringify({ balance: view.pointsBalance, event: checkinEvent })
  );
  await ctx.frame();

  const repeat = await ctx.eval(`(() => {
    const Core = window.LedgerCore;
    const entries = JSON.parse(localStorage.getItem(Core.STORAGE_KEY)).entries;
    const categories = JSON.parse(localStorage.getItem(Core.CATEGORY_STORAGE_KEY)).categories;
    const events = JSON.parse(localStorage.getItem(Core.POINTS_STORAGE_KEY)).events;
    const result = Core.claimTask(entries, categories, events, 'entry-10', '');
    return { status: result.status, count: result.events.length };
  })()`);
  ctx.expect(
    '重复领取无效：状态为 claimed，事件数不变',
    repeat.status === 'claimed' && repeat.count === 11,
    JSON.stringify(repeat)
  );

  await ctx.reload();
  await ctx.eval("(() => { document.getElementById('tasks-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '刷新后领取结果与余额保留',
    view.pointsBalance === '125' &&
      taskOf(view, 'entry-10').status === '已领取' &&
      taskOf(view, 'entry-10').claimed === true &&
      taskOf(view, 'entry-10').claimable === false &&
      taskOf(view, 'note-10').status === '已领取' &&
      taskOf(view, 'note-10').claimed === true &&
      taskOf(view, 'weekday-all').status === '已领取' &&
      taskOf(view, 'weekday-all').claimed === true &&
      taskOf(view, 'checkin-3').status === '已领取' &&
      taskOf(view, 'checkin-3').claimed === true,
    JSON.stringify({ balance: view.pointsBalance, status: taskOf(view, 'entry-10').status })
  );
  await ctx.frame();

  await ctx.eval(`(() => {
    localStorage.setItem(window.LedgerCore.LANG_STORAGE_KEY, JSON.stringify({ version: 1, lang: 'en' }));
    return true;
  })()`);
  await ctx.reload();
  await ctx.eval("(() => { document.getElementById('tasks-open').click(); return true; })()");
  view = await ctx.snapshot();
  ctx.expect(
    '英文界面任务面板文案同步翻译',
    view.tasksTitle === 'Tasks' &&
      taskOf(view, 'entry-10').name === 'Entry rookie' &&
      taskOf(view, 'entry-10').status === 'Claimed' &&
      taskOf(view, 'note-10').name === 'Note habit' &&
      taskOf(view, 'note-10').status === 'Claimed' &&
      taskOf(view, 'checkin-100').name === 'Hundred check-ins' &&
      taskOf(view, 'checkin-100').progress === '7/100' &&
      taskOf(view, 'checkin-100').status === 'In progress' &&
      taskOf(view, 'day-5').name === 'Five-a-day' &&
      taskOf(view, 'day-5').progress === '3/5' &&
      taskOf(view, 'day-5').status === 'In progress' &&
      taskOf(view, 'weekday-all').status === 'Claimed' &&
      taskOf(view, 'year-100').name === 'Year sprint' &&
      taskOf(view, 'year-100').status === 'In progress' &&
      taskOf(view, 'streak-entries-7').name === 'Entry streak' &&
      taskOf(view, 'streak-entries-7').progress === '7/7' &&
      taskOf(view, 'bookkeeper-3').name === 'Three keepers' &&
      taskOf(view, 'checkin-3').name === 'Check-in start' &&
      taskOf(view, 'checkin-3').status === 'Claimed' &&
      taskOf(view, 'checkin-21').name === 'Three-week habit' &&
      taskOf(view, 'checkin-21').progress === '7/21' &&
      taskOf(view, 'checkin-month-20').name === 'Monthly check-in' &&
      taskOf(view, 'checkin-weekend').status === 'Ready to claim' &&
      taskOf(view, 'day-5').name === 'Five-a-day' &&
      taskOf(view, 'place-kinds-10').name === 'Ten places' &&
      taskOf(view, 'place-kinds-10').status === 'In progress' &&
      taskOf(view, 'streak-14').name === 'Two-week streak' &&
      taskOf(view, 'streak-14').status === 'In progress' &&
      taskOf(view, 'day-3').status === 'Ready to claim' &&
      taskOf(view, 'day-3').claimLabel === 'Claim +10' &&
      taskOf(view, 'mood-10').status === 'Ready to claim' &&
      taskOf(view, 'mood-10').claimLabel === 'Claim +15',
    JSON.stringify({
      title: view.tasksTitle,
      claimed: taskOf(view, 'entry-10').status,
      claimable: taskOf(view, 'mood-10').claimLabel
    })
  );
  await ctx.frame();
  await ctx.screenshot('tasks-en');

  await ctx.gif('tasks', { delay: 80 });
}
