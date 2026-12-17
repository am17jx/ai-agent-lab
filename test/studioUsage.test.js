// الاستوديو: عدّاد التوكن، وشكد زاد حد الاشتراك والفريق يشتغل
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { UsageMeter, trackLimits, holdLimits } = require('../lib/studio/usage');
const { until } = require('./helpers/fakeSdk');
const { makeWorld, cleanup } = require('./helpers/studioWorld');

after(cleanup);

const usage = (input, output, write = 0, read = 0) => ({ input_tokens: input, output_tokens: output, cache_creation_input_tokens: write, cache_read_input_tokens: read });
const total = (inputTokens, outputTokens, cacheCreationInputTokens = 0, cacheReadInputTokens = 0) => ({ inputTokens, outputTokens, cacheCreationInputTokens, cacheReadInputTokens });
const assistant = (id, u, parent = null) => ({ type: 'assistant', parent_tool_use_id: parent, message: { id, content: [], usage: u } });
const stream = (event, parent = null) => ({ type: 'stream_event', parent_tool_use_id: parent, event });
const list = (m) => [m.total.input, m.total.output, m.total.cacheWrite, m.total.cacheRead];

test('نفس الرد يوصل أكثر من مرة: ينحسب مرة وحدة، وبآخر رقم', () => {
  const m = new UsageMeter();
  assert.equal(m.total, null);
  m.message(stream({ type: 'message_start', message: { id: 'a', usage: usage(3, 1, 100, 50) } }));
  m.message(assistant('a', usage(3, 1, 100, 50)));
  m.message(assistant('a', usage(3, 1, 100, 50))); // بلوك ثاني من نفس الرد
  m.message(stream({ type: 'message_delta', usage: { output_tokens: 40 } }));
  assert.deepEqual(list(m), [3, 40, 100, 50]);
  m.message(assistant('b', usage(2, 7), 'sub')); // agent فرعي ينحسب وياه
  assert.deepEqual(list(m), [5, 47, 100, 50]);
});

test('نهاية الجولة تنطي الرقم الرسمي التراكمي، ويحل محل حسابنا', () => {
  const m = new UsageMeter();
  m.message(assistant('a', usage(1, 10)));
  m.result({ opus: total(1, 12), haiku: total(4, 3) });
  assert.deepEqual(list(m), [5, 15, 0, 0]);
  m.message(assistant('b', usage(1, 20)));
  assert.deepEqual(list(m), [6, 35, 0, 0]);
  m.result({ opus: total(2, 33), haiku: total(4, 3) });
  assert.deepEqual(list(m), [6, 36, 0, 0]);
  m.result({ opus: total(1, 5) }); // المجموع بدا من جديد
  assert.deepEqual(list(m), [7, 41, 0, 0]);
});

test('الجلسة انفتحت من جديد: سواء كمل المجموع القديم أو بدا من الصفر، الرقم صحيح', () => {
  const saved = { input: 100, output: 1000, cacheWrite: 0, cacheRead: 0 };
  for (const reported of [total(110, 1050), total(10, 50)]) {
    const m = new UsageMeter(saved);
    assert.deepEqual(list(m), [100, 1000, 0, 0]);
    m.message(assistant('a', usage(10, 48)));
    m.result({ opus: reported });
    assert.deepEqual(list(m), [110, 1050, 0, 0]);
  }
});

test('العملية وقعت أو ما انطت رقم: اللي انصرف ما يضيع', () => {
  const m = new UsageMeter();
  m.message(assistant('a', usage(1, 10)));
  m.result({ opus: total(0, 0) });
  assert.deepEqual(list(m), [1, 10, 0, 0]);
  m.message(assistant('b', usage(1, 5)));
  m.restart();
  m.message(assistant('c', usage(1, 5)));
  assert.deepEqual(list(m), [3, 20, 0, 0]);
});

const limits = (used, resetsAt = 9_000_000, id = 'five_hour') => ({ windows: [{ id, used, resetsAt }] });

test('حد الاشتراك: نجمع الزيادة بس، حتى لو رجع الحد للصفر بالنص', () => {
  let t = trackLimits(undefined, limits(0.02));
  assert.equal(t[0].rise, 0);
  t = trackLimits(t, limits(0.1));
  t = trackLimits(t, limits(0.23));
  assert.equal(t[0].rise, 0.21);
  t = trackLimits(t, limits(0.05, 27_000_000));
  assert.equal(t[0].rise, 0.26);
  t = trackLimits(t, limits(0.3, 99, 'seven_day')); // خبر عن حد ثاني ما يمسح الأول
  assert.deepEqual(t.map((w) => [w.id, w.rise]), [['five_hour', 0.26], ['seven_day', 0]]);
});

test('والفريق متوقف: استخدامك الثاني ما ينحسب عليه', () => {
  let t = trackLimits(undefined, limits(0.1));
  t = trackLimits(t, limits(0.2));
  t = trackLimits(holdLimits(t), limits(0.6));
  assert.equal(t[0].rise, 0.1);
  t = trackLimits(t, limits(0.65));
  assert.equal(t[0].rise, 0.15);
});

test('الفريق يعرض صرف كل عضو وهو بنص جولته، وينحفظ', async () => {
  let known = 0.1;
  const world = makeWorld({ limits: () => ({ windows: [{ id: 'five_hour', used: known, resetsAt: null }], at: Date.now() }) });
  world.sdk.onMessage = (message, q) => {
    q.begin(message);
    q.emit({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.16 } } } });
    q.emit({ type: 'assistant', message: { id: 'x', role: 'assistant', content: [{ type: 'text', text: 'يقرا' }], usage: usage(5, 60, 900, 4000) } });
  };
  const team = await world.teams.create(world.project.id, { goal: 'شغل' });
  await until(() => team.member('lead').usage);
  const state = team.snapshot();
  assert.deepEqual(state.members[0].usage, { input: 5, output: 60, cacheWrite: 900, cacheRead: 4000 });
  assert.equal(team.isBusy('lead'), true);
  assert.deepEqual(state.limits.map((w) => [w.id, w.rise]), [['five_hour', 0.06]]);
  assert.ok(world.published.some((p) => p.topic.startsWith('team:') && p.op.state.members?.[0].usage?.output === 60));
  await team.stop();

  // صعد الحد لـ 50% والفريق متوقف، وبعد التكميل وصل 52%: عليه 2% بس، وما تضيع أول زيادة
  known = 0.5;
  world.sdk.onMessage = (message, q) => {
    q.begin(message);
    q.emit({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.52 } } } });
  };
  team.resume();
  await until(() => team.snapshot().limits[0].used === 0.52);
  assert.equal(team.snapshot().limits[0].rise, 0.08);
  await team.stop();
});
