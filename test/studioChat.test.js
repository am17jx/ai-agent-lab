// الاستوديو: جلسة المحادثة. كلها بـ SDK وهمي، فما تشغّل Claude ولا تصرف شي
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Chat } = require('../lib/studio/chat');
const { childEnv } = require('../lib/studio/sdk');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-chat-')));
const chats = [];
after(async () => {
  for (const c of chats) await c.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const code = (c) => (err) => err.code === c;
const SAFE = { needsTrust: false, loadSettings: true, safeGit: true, rules: [] };

function makeChat(options = {}) {
  const sdk = options.sdk ?? createFakeSdk();
  const ops = [];
  const chat = new Chat({
    id: options.id ?? crypto.randomUUID(),
    project: { id: 'p1', path: tmp },
    loadSdk: async () => sdk,
    trust: () => SAFE,
    emit: (op) => ops.push(op),
    idleMs: 0,
    ...options,
  });
  chats.push(chat);
  return { chat, sdk, ops };
}
const items = (chat, type) => [...chat.transcript.items.values()].filter((i) => !type || i.type === type);
const idle = (chat) => until(() => chat.state.status === 'idle', 'المحادثة تصير فاضية');

test('العنوان من أول رسالة مباشرة، وبعد الجولة ياخذ عنوان Claude', async () => {
  const { chat, sdk, ops } = makeChat();
  sdk.onMessage = null; // الجولة ما تخلص لحد ما نريد
  await chat.send({ text: 'صلّح\n  الاختبارات' });
  assert.equal(chat.state.title, 'صلّح الاختبارات');
  assert.ok(ops.some((op) => op.op === 'state' && op.state.title === 'صلّح الاختبارات'), 'يوصل للواجهة وهو شغال');
  await chat.send({ text: 'وبعدها شي ثاني' });
  assert.equal(chat.state.title, 'صلّح الاختبارات', 'الرسالة الثانية ما تغيّره');
});

test('أول رسالة تشغّل الجلسة بنفس رقم المحادثة، والثانية تستخدم نفس العملية', async () => {
  const { chat, sdk } = makeChat({ settings: { mode: 'acceptEdits', model: 'opus', effort: 'high', connectors: true } });
  sdk.onMessage = (m, q) => q.reply(m, 'هلا بيك');
  await chat.send({ text: ' شلونك ' });
  await until(() => items(chat, 'turn').length === 1, 'الجولة الأولى');
  await idle(chat);
  const [q] = sdk.queries;
  assert.equal(q.options.sessionId, chat.id);
  assert.equal(q.options.resume, undefined);
  assert.equal(q.options.cwd, tmp);
  assert.deepEqual([q.options.permissionMode, q.options.model, q.options.effort], ['acceptEdits', 'opus', 'high']);
  assert.deepEqual(q.options.settingSources, ['user', 'project', 'local']);
  assert.equal(q.options.allowDangerouslySkipPermissions, undefined);
  assert.deepEqual(items(chat).map((i) => [i.type, i.text]), [['user', 'شلونك'], ['text', 'هلا بيك'], ['turn', undefined]]);
  assert.equal(chat.state.title, 'عنوان تلقائي');
  await until(() => chat.state.context?.percent === 15, 'حجم السياق');

  await chat.send({ text: 'ثانية' });
  await until(() => items(chat, 'turn').length === 2, 'الجولة الثانية');
  assert.equal(sdk.queries.length, 1);
  assert.ok(Math.abs(chat.state.cost - 0.02) < 1e-9, 'الكلفة فرق بين الجولات، مو جمع الأرقام التراكمية');
});

test('الأدوات الخارجية: القائمة تبين من البداية، وحالتها تتحدث لما تتصل', async () => {
  const { chat, sdk } = makeChat();
  sdk.servers = [{ name: 'claude.ai Notion', status: 'pending' }, { name: 'team', status: 'connected' }, { name: 'github', status: 'needs-auth' }];
  sdk.onMessage = (m, q) => q.begin(m);
  await chat.start();
  await until(() => chat.state.servers?.length === 2, 'القائمة قبل أول رسالة');
  assert.deepEqual(chat.state.servers, [{ name: 'Notion', status: 'pending' }, { name: 'github', status: 'needs-auth' }]);
  await chat.send({ text: 'هلا' });
  await until(() => chat.state.status === 'running', 'الجولة');
  sdk.servers = [{ name: 'claude.ai Notion', status: 'connected', tools: [{ name: 'search' }] }, { name: 'github', status: 'needs-auth' }];
  sdk.queries[0].result();
  await until(() => chat.state.servers[0].status === 'connected', 'الحالة الجديدة');
  assert.deepEqual(chat.state.servers, [{ name: 'Notion', status: 'connected' }, { name: 'github', status: 'needs-auth' }]);
});

test('رسالة والـ Agent مشغول: تنتظر، ومكانها يصير وين وصلت', async () => {
  const { chat, sdk } = makeChat();
  sdk.onMessage = (m, q) => q.received.length === 1 && q.replay(m);
  await chat.send({ text: 'أولى' });
  const q = sdk.queries[0];
  const second = await chat.send({ text: 'ثانية' });
  assert.equal(chat.transcript.items.get(second).queued, true);
  assert.equal(q.received[1]?.priority ?? (await until(() => q.received[1])).priority, 'next');
  q.text('خطوة');
  q.replay(q.received[1]);
  q.text('فهمت');
  q.result();
  await idle(chat);
  assert.deepEqual(items(chat).map((i) => i.text ?? i.type), ['أولى', 'خطوة', 'ثانية', 'فهمت', 'turn']);
  assert.equal(chat.transcript.items.get(second).queued, false);
  assert.equal(chat.transcript.items.get(second).mid, true, 'نفس الجولة مكملة، مو جولة جديدة');
});

test('الموافقة: سماح، ورفض وية سبب', async () => {
  const { chat, sdk } = makeChat();
  await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  fs.writeFileSync(path.join(tmp, 'a.js'), 'one\ntwo\n');
  const input = { file_path: path.join(tmp, 'a.js'), old_string: 'two', new_string: '2' };
  q.tool('t1', 'Edit', input);
  const first = q.ask('Edit', input, { toolUseID: 't1' });
  const card = chat.state.requests[0];
  assert.equal(chat.state.status, 'waiting');
  assert.deepEqual([card.type, card.kind, card.view.path, card.view.hunks[0].lines], ['permission', 'edit', 'a.js', [' one', '-two', '+2']]);
  assert.equal(card.always, null);
  chat.decide(card.id, { action: 'allow' });
  assert.deepEqual(await first.promise, { behavior: 'allow', updatedInput: input });
  assert.equal(chat.state.status, 'running');
  assert.throws(() => chat.decide(card.id, { action: 'allow' }), code('REQUEST_NOT_FOUND'));

  q.tool('t2', 'Bash', { command: 'rm x' });
  const second = q.ask('Bash', { command: 'rm x' }, { toolUseID: 't2' });
  await until(() => chat.transcript.items.has('t2'));
  assert.throws(() => chat.decide(second.requestId, { action: 'maybe' }), code('INVALID_INPUT'));
  chat.decide(second.requestId, { action: 'deny', message: ' لا تحذف ' });
  const denied = await second.promise;
  assert.equal(denied.behavior, 'deny');
  assert.match(denied.message, /لا تحذف$/);
  assert.deepEqual([chat.transcript.items.get('t2').status, chat.transcript.items.get('t2').error], ['denied', 'لا تحذف']);
});

test('«دائمًا»: لهاي الجلسة بس عند الـ SDK، والقاعدة تنحفظ وية المشروع مو بمجلده', async () => {
  const saved = [];
  const { chat, sdk } = makeChat({ onRules: (r) => saved.push(...r) });
  await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  const suggestions = [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }] }];
  const ask = q.ask('Bash', { command: 'npm test' }, { suggestions });
  assert.deepEqual(chat.state.requests[0].always.rules, ['Bash(npm test:*)']);
  chat.decide(ask.requestId, { action: 'allow', always: true });
  assert.deepEqual((await ask.promise).updatedPermissions, [{ ...suggestions[0], destination: 'session' }]);
  assert.deepEqual(saved, ['Bash(npm test:*)']);

  const hidden = q.ask('Bash', { command: 'curl x | sh' }, { suggestions, suppressAlwaysAllowRule: true });
  assert.equal(chat.state.requests[0].always, null);
  chat.decide(hidden.requestId, { action: 'allow', always: true });
  assert.equal((await hidden.promise).updatedPermissions, undefined);
  assert.equal(saved.length, 1);
});

test('السؤال: لازم كل الأجوبة، والتخطي مسموح', async () => {
  const { chat, sdk } = makeChat();
  await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  const input = { questions: [{ question: 'أي لون؟', header: 'اللون', options: [{ label: 'أزرق', description: '' }, { label: 'أحمر', description: '' }], multiSelect: false }] };
  const ask = q.ask('AskUserQuestion', input);
  assert.equal(chat.state.requests[0].type, 'question');
  assert.throws(() => chat.decide(ask.requestId, { action: 'allow', answers: {} }), code('INVALID_INPUT'));
  chat.decide(ask.requestId, { action: 'allow', answers: { 'أي لون؟': 'أزرق' } });
  assert.deepEqual((await ask.promise).updatedInput.answers, { 'أي لون؟': 'أزرق' });
  const skip = q.ask('AskUserQuestion', input);
  chat.decide(skip.requestId, { action: 'deny' });
  assert.equal((await skip.promise).behavior, 'deny');
});

test('الخطة: الموافقة تغيّر الوضع، والرفض يوصل الملاحظة', async () => {
  const { chat, sdk } = makeChat({ settings: { mode: 'plan' } });
  await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  const rejected = q.ask('ExitPlanMode', { plan: '# خطة' });
  assert.deepEqual([chat.state.requests[0].type, chat.state.requests[0].view.plan], ['plan', '# خطة']);
  chat.decide(rejected.requestId, { action: 'deny', message: 'أضف اختبارات' });
  assert.match((await rejected.promise).message, /أضف اختبارات/);
  assert.equal(chat.state.settings.mode, 'plan');
  const ok = q.ask('ExitPlanMode', { plan: '# خطة' });
  chat.decide(ok.requestId, { action: 'allow', mode: 'acceptEdits' });
  assert.deepEqual((await ok.promise).updatedPermissions, [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]);
  assert.equal(chat.state.settings.mode, 'acceptEdits');
});

test('الإيقاف: الطلبات المعلقة تنرفض، والخروج بعده مو خطأ، والرسالة الجاية تكمل نفس الجلسة', async () => {
  const turns = [];
  const { chat, sdk } = makeChat({ onTurn: (t) => turns.push(t) });
  sdk.onMessage = (m, q) => { q.replay(m); q.tool('b1', 'Bash', { command: 'sleep 100' }); };
  await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  const ask = q.ask('Bash', { command: 'x' });
  await chat.stop();
  assert.deepEqual([(await ask.promise).behavior, (await ask.promise).interrupt], ['deny', true]);
  await idle(chat);
  q.crash();
  await until(() => chat.run === null, 'العملية انتهت');
  assert.equal(chat.state.error, null);
  assert.equal(chat.transcript.items.get('b1').status, 'stopped');
  assert.deepEqual(items(chat, 'turn').map((t) => t.stopped), [true]);
  assert.equal(items(chat, 'notice').length, 0); // علامة الإيقاف مرة وحدة
  assert.deepEqual(turns.map((t) => t.stopped), [true]);

  sdk.onMessage = (m, next) => next.reply(m);
  await chat.send({ text: 'كمّل' });
  await until(() => items(chat, 'turn').length === 2);
  assert.equal(sdk.queries[1].options.resume, chat.id);
  assert.equal(sdk.queries[1].options.sessionId, undefined);
});

test('بين جولتين يجي «فاضي» لحظة: إذا في رسالة بالطريق المحادثة تبقى مشغولة', async () => {
  const seen = [];
  const { chat, sdk } = makeChat({ onTurn: () => seen.push(chat.busy) });
  const state = (value) => ({ type: 'system', subtype: 'session_state_changed', state: value });
  sdk.onMessage = (m, q) => q.received.length === 1 && q.replay(m);
  await chat.send({ text: 'أولى' });
  const q = sdk.queries[0];
  q.emit(state('running'));
  await chat.send({ text: 'ثانية' });
  q.result();
  q.emit(state('idle'));
  await until(() => seen.length === 1, 'نهاية الجولة الأولى');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([seen, chat.state.status], [[true], 'running']);
  q.emit(state('running'));
  q.reply(q.received[1]);
  q.emit(state('idle'));
  await idle(chat);
  assert.deepEqual(seen, [true, false]);
});

test('رسالة ما انقرت أبدًا: تتعلّم بعد وقت، والمحادثة ما تبقى مشغولة', async () => {
  const turns = [];
  const { chat, sdk } = makeChat({ pickupMs: 30, onTurn: (t) => turns.push(t.ok) });
  const uuid = await chat.send({ text: 'x' });
  sdk.queries[0].emit({ type: 'system', subtype: 'session_state_changed', state: 'idle' });
  await idle(chat);
  assert.equal(chat.transcript.items.get(uuid).failed, true);
  assert.deepEqual(turns, [false], 'واللي يتابع (الفريق مثلًا) يعرف');
  // وصلت متأخرة: العلامة تروح
  sdk.queries[0].reply(sdk.queries[0].received[0]);
  await until(() => items(chat, 'turn').length === 1);
  assert.equal(chat.transcript.items.get(uuid).failed, undefined);
});

test('الإيقاف يلغي حتى الرسائل اللي تنتظر، وتبقى معلّمة بالمحادثة', async () => {
  const { chat, sdk } = makeChat();
  sdk.onMessage = (m, q) => q.received.length === 1 && q.replay(m);
  await chat.send({ text: 'أولى' });
  const waiting = await chat.send({ text: 'ثانية' });
  await until(() => sdk.queries[0].received.length === 2);
  await chat.stop();
  await idle(chat);
  assert.deepEqual(sdk.queries[0].calls.at(0), ['interrupt', { cancelQueued: true }]);
  const item = chat.transcript.items.get(waiting);
  assert.deepEqual([item.queued, item.failed], [false, true]);
});

test('رسالة فريق تبدي جولة ما يرجع عليها replay: بداية الجولة تكفي، حتى لو الإصدار ما يرسل command_lifecycle', async () => {
  for (const lifecycle of [true, false]) {
    const { chat, sdk } = makeChat({ pickupMs: 30, member: { append: 'x', mcpServers: async () => ({ team: {} }) } });
    const turns = [];
    chat.onTurn = (t) => turns.push([t.ok, chat.busy]);
    sdk.onMessage = (m, q) => {
      if (lifecycle) q.begin(m);
      else q.emit({ type: 'system', subtype: 'init', model: 'x', permissionMode: 'default', mcp_servers: [] });
      q.text('تم');
      q.result();
      q.emit({ type: 'system', subtype: 'session_state_changed', state: 'idle' });
    };
    await chat.sendTeam([{ from: 'board', text: 'مهمة' }]);
    await until(() => turns.length === 1);
    assert.deepEqual([turns, chat.state.status], [[[true, false]], 'idle'], `lifecycle: ${lifecycle}`);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual([turns.length, items(chat).map((i) => i.type)], [1, ['team', 'text', 'turn']]);
  }
});

test('رسائل الفريق: توصل سوا ومعلّمة إنها مو من المستخدم، وتنعرض كل وحدة لوحدها', async () => {
  const { chat, sdk } = makeChat({ member: { append: 'x', mcpServers: async () => ({ team: {} }) } });
  sdk.onMessage = (m, q) => q.reply(m);
  await chat.sendTeam([{ from: 'board', text: 'مهمة' }, { from: 'lead', text: 'انتبه <b>' }]);
  await idle(chat);
  const [message] = sdk.queries[0].received;
  assert.deepEqual([message.isSynthetic, message.client_composed, message.origin], [true, true, undefined]);
  assert.equal(message.message.content, '<team-message from="board">\nمهمة\n</team-message>\n\n<team-message from="lead">\nانتبه <b>\n</team-message>');
  assert.deepEqual(items(chat, 'team')[0].messages.map((m) => m.from), ['board', 'lead']);
  assert.deepEqual(sdk.queries[0].options.mcpServers, { team: {} });
});

test('«دائمًا» من محادثة ثانية بنفس المشروع: ما ينسأل المستخدم مرتين عن نفس القاعدة', async () => {
  const rules = ['Bash(npm test:*)'];
  const { chat, sdk } = makeChat({ trust: () => ({ ...SAFE, rules: [...rules] }) });
  await chat.send({ text: 'x' });
  const q = sdk.queries[0];
  const suggest = (ruleContent) => [{ type: 'addRules', behavior: 'allow', destination: 'localSettings', rules: [{ toolName: 'Bash', ruleContent }] }];
  // القاعدة كانت معروفة من البداية والـ SDK سأل رغمها: ينعرض الطلب
  const known = q.ask('Bash', { command: 'npm test' }, { suggestions: suggest('npm test:*') });
  assert.equal(chat.state.requests.length, 1);
  chat.decide(known.requestId, { action: 'deny' });
  rules.push('Bash(npm run build:*)');
  const added = await q.ask('Bash', { command: 'npm run build' }, { suggestions: suggest('npm run build:*') }).promise;
  assert.deepEqual([added.behavior, added.updatedPermissions[0].destination], ['allow', 'session']);
  q.ask('Bash', { command: 'npm publish' }, { suggestions: suggest('npm publish:*') });
  assert.equal(chat.state.requests.length, 1);
});

test('العملية وقعت بنص الشغل: ينعرض الخطأ، والرسالة اللي ما وصلت تتعلّم', async () => {
  const turns = [];
  const { chat, sdk } = makeChat({ onTurn: (t) => turns.push(t) });
  const uuid = await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  q.options.stderr('\u001b[31mboom\u001b[0m\n');
  q.crash();
  await until(() => chat.state.error, 'الخطأ');
  assert.deepEqual(chat.state.error, { code: 'session_ended', text: 'boom' });
  assert.equal(chat.transcript.items.get(uuid).failed, true);
  assert.equal(chat.state.status, 'idle');
  assert.equal(turns[0].ok, false);
});

test('العملية طلعت وشغل بعده بالخلفية: ما يبقى «شغال» للأبد', async () => {
  const { chat, sdk } = makeChat();
  await chat.send({ text: 'x' });
  const q = await until(() => sdk.queries[0]);
  q.emit({ type: 'assistant', uuid: 'a', message: { id: 'm', content: [{ type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'npm run dev', run_in_background: true } }] }, parent_tool_use_id: null });
  q.emit({ type: 'system', subtype: 'task_started', task_id: 'b1', tool_use_id: 'c', is_backgrounded: true });
  await until(() => chat.transcript.items.get('c')?.inBackground);
  q.crash();
  await until(() => !chat.state.live, 'انتهت');
  assert.deepEqual([chat.transcript.items.get('c').inBackground, chat.transcript.items.get('c').status], [undefined, 'stopped']);
});

test('تشغيل Claude فشل: خطأ واضح والمحادثة ترجع فاضية', async () => {
  const { chat, sdk } = makeChat();
  sdk.queryError = new Error('binary not found');
  await assert.rejects(chat.send({ text: 'x' }), (err) => err.code === 'AGENT_FAILED' && /binary not found/.test(err.message));
  assert.equal(chat.state.status, 'idle');
  assert.equal(items(chat, 'user')[0].failed, true);
});

test('مشروع يحتاج ثقة: ما يشتغل Claude قبل القرار، وبدون ثقة ما تنحمّل إعدادات المشروع', async () => {
  let trust = { needsTrust: true, loadSettings: false, safeGit: true, rules: [] };
  const { chat, sdk } = makeChat({ trust: () => trust });
  await assert.rejects(chat.send({ text: 'x' }), code('NEEDS_TRUST'));
  assert.equal(sdk.queries.length, 0);
  // قاعدة بيها أقواس وفواصل توصل مثل ما هي، وما تمر بـ allowedTools (تنلصق هناك بفواصل وتنقص)
  const rules = ['Bash(ls:*)', "Bash(sed -E 's/(^ +[A-Z]+: ).*/x, y/' a.yaml)"];
  trust = { needsTrust: false, loadSettings: false, safeGit: true, rules };
  await chat.send({ text: 'x' });
  assert.deepEqual(sdk.queries[0].options.settingSources, ['user']);
  assert.deepEqual(sdk.queries[0].options.settings, { permissions: { allow: rules } });
  assert.deepEqual(sdk.queries[0].options.allowedTools, []);
  const risky = makeChat({ trust: () => ({ needsTrust: false, loadSettings: false, safeGit: false, rules: [] }) });
  await assert.rejects(risky.chat.send({ text: 'x' }), code('NEEDS_TRUST'));
});

test('النوم بعد الفراغ: العملية تنسد، والشغل بالخلفية يمنعها', async () => {
  const { chat, sdk } = makeChat({ idleMs: 30 });
  sdk.onMessage = (m, q) => {
    q.emit({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'bg1', task_type: 'local_bash', description: 'npm run dev' }, { task_id: 'w', task_type: 'watch', description: '', ambient: true }] });
    q.reply(m);
  };
  await chat.send({ text: 'x' });
  await idle(chat);
  assert.deepEqual(chat.state.background, [{ id: 'bg1', type: 'local_bash', title: 'npm run dev' }]);
  await new Promise((r) => setTimeout(r, 90));
  assert.notEqual(chat.run, null);
  await chat.stopBackground('bg1');
  assert.deepEqual(sdk.queries[0].calls.at(-1), ['stopTask', 'bg1']);
  await assert.rejects(chat.stopBackground('zz'), code('REQUEST_NOT_FOUND'));
  sdk.queries[0].emit({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
  await until(() => chat.run === null, 'العملية نامت');
  assert.equal(sdk.queries[0].closed, true);
  assert.equal(chat.state.error, null);
});

test('تغيير الإعدادات: الموديل مباشرة، و«بدون أسئلة» بعملية جديدة', async () => {
  const { chat, sdk } = makeChat();
  await chat.configure({ model: 'sonnet' });
  sdk.onMessage = (m, q) => q.reply(m);
  await chat.send({ text: 'x' });
  await until(() => items(chat, 'turn').length === 1);
  await idle(chat);
  assert.equal(sdk.queries[0].options.model, 'sonnet');
  await chat.configure({ model: 'default', effort: 'low', mode: 'plan' });
  assert.deepEqual(sdk.queries[0].calls, [['setModel', undefined], ['applyFlagSettings', { effortLevel: 'low' }], ['setPermissionMode', 'plan']]);
  await chat.configure({ mode: 'bypassPermissions' });
  assert.equal(chat.run, null);
  await chat.send({ text: 'y' });
  await until(() => items(chat, 'turn').length === 2);
  assert.deepEqual([sdk.queries[1].options.allowDangerouslySkipPermissions, sdk.queries[1].options.permissionMode, sdk.queries[1].options.resume], [true, 'bypassPermissions', chat.id]);
  for (const bad of [{ mode: 'x' }, { effort: 'huge' }, { model: 'a b;c' }, { connectors: 1 }]) await assert.rejects(chat.configure(bad), code('INVALID_INPUT'));
});

test('تغيير يحتاج عملية جديدة والـ Agent مشغول: ينرفض بدل ما يقطع الشغل', async () => {
  const { chat } = makeChat();
  await chat.send({ text: 'x' });
  await assert.rejects(chat.configure({ mode: 'bypassPermissions' }), code('NOT_READY'));
  assert.equal(chat.state.settings.mode, 'default');
});

test('التراجع: معاينة ثم تنفيذ، وبس لرسالة موجودة', async () => {
  const { chat, sdk } = makeChat();
  sdk.onMessage = (m, q) => q.reply(m);
  const uuid = await chat.send({ text: 'x' });
  await until(() => items(chat, 'turn').length === 1);
  await idle(chat);
  // ملف الخطة اللي يكتبه Claude لنفسه مو من ملفات المشروع
  sdk.rewind = { canRewind: true, filesChanged: [path.join(os.homedir(), '.claude', 'plans', 'sunny-scone.md'), path.join(tmp, 'a.js')] };
  assert.deepEqual(await chat.rewind(uuid), { files: ['a.js'] });
  assert.deepEqual(sdk.queries[0].calls.at(-1), ['rewindFiles', uuid, { dryRun: true }]);
  await chat.rewind(uuid, { dryRun: false });
  assert.deepEqual(sdk.queries[0].calls.at(-1), ['rewindFiles', uuid, { dryRun: false }]);
  const { code: kind, files } = items(chat, 'notice').at(-1);
  assert.deepEqual([kind, files], ['rewound', ['a.js']]);
  // ما في شي يرجع: ما نسوي شي ولا نعلن شي
  sdk.rewind = { canRewind: true, filesChanged: [] };
  const before = sdk.queries[0].calls.length;
  assert.deepEqual((await chat.rewind(uuid, { dryRun: false })).files, []);
  assert.deepEqual([sdk.queries[0].calls.length - before, items(chat, 'notice').length], [1, 1]);
  await assert.rejects(chat.rewind(crypto.randomUUID()), code('INVALID_INPUT'));
  sdk.rewind = { canRewind: false };
  await assert.rejects(chat.rewind(uuid), code('NOT_READY'));
});

test('الرسالة: الفاضية والصور الغلط وأوامر الترمينال تنرفض، والصورة توصل كبلوك', async () => {
  const { chat, sdk } = makeChat();
  for (const bad of [{ text: ' ' }, { text: 5 }, { text: 'x', images: [{ type: 'image/svg+xml', data: 'AA' }] }, { text: 'x', images: [{ type: 'image/png', data: '<b>' }] }, { text: '/clear' }, { text: '/login' }]) {
    await assert.rejects(chat.send(bad), code('INVALID_INPUT'), JSON.stringify(bad));
  }
  assert.equal(sdk.queries.length, 0);
  await chat.send({ text: 'شوف', images: [{ type: 'image/png', data: 'iVBORw0=' }] });
  const message = await until(() => sdk.queries[0].received[0]);
  assert.deepEqual(message.message.content.map((b) => b.type), ['image', 'text']);
  assert.equal(items(chat, 'user')[0].images, 1);
});

test('التاريخ المحفوظ ينعرض قبل أي عملية، والرسالة الجاية تستأنف', async () => {
  const sdk = createFakeSdk();
  const id = crypto.randomUUID();
  sdk.sessions.set(id, {
    sessionId: id, cwd: tmp, summary: 'شغل قديم', lastModified: 1,
    messages: [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'سؤال قديم' }, timestamp: '2026-01-01T00:00:00Z' },
      { type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'text', text: 'جواب قديم' }] }, timestamp: '2026-01-01T00:00:05Z' },
    ],
  });
  const { chat } = makeChat({ sdk, id });
  await chat.load();
  assert.deepEqual(chat.snapshot().items.map((i) => i.text), ['سؤال قديم', 'جواب قديم']);
  assert.equal(chat.snapshot().title, 'شغل قديم');
  assert.equal(sdk.queries.length, 0);
  await chat.send({ text: 'كمّل' });
  assert.equal(sdk.queries[0].options.resume, id);
});

test('جلسة محفوظة بدون ملخص (عضو فريق): كلامها ينعرض، والرسالة الجاية تستأنفها', async () => {
  const sdk = createFakeSdk();
  const id = crypto.randomUUID();
  sdk.sessions.set(id, {
    sessionId: id, cwd: tmp, lastModified: 1, noInfo: true,
    messages: [{ type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'text', text: 'كتبت الملف' }] }, timestamp: '2026-01-01T00:00:05Z' }],
  });
  const { chat } = makeChat({ sdk, id });
  await chat.load();
  assert.deepEqual(chat.snapshot().items.map((i) => i.text), ['كتبت الملف']);
  await chat.send({ text: 'كمّل' });
  assert.equal(sdk.queries[0].options.resume, id);
});

test('الحالة: إعادة المحاولة والتلخيص والشغل من الجولة التلقائية', async () => {
  const { chat, sdk } = makeChat();
  sdk.onMessage = (m, q) => q.reply(m);
  await chat.send({ text: 'x' });
  await until(() => items(chat, 'turn').length === 1);
  await idle(chat);
  const q = sdk.queries[0];
  q.emit({ type: 'system', subtype: 'session_state_changed', state: 'running' });
  await until(() => chat.state.status === 'running');
  q.emit({ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, retry_delay_ms: 500, error: 'overloaded' });
  await until(() => chat.state.retry);
  assert.deepEqual([chat.state.retry.attempt, chat.state.retry.code], [2, 'overloaded']);
  q.emit({ type: 'system', subtype: 'status', status: 'compacting' });
  await until(() => chat.state.compacting);
  q.text('رجعت');
  q.emit({ type: 'system', subtype: 'status', status: null });
  await until(() => !chat.state.retry && !chat.state.compacting);
  q.emit({ type: 'system', subtype: 'session_state_changed', state: 'idle' });
  await idle(chat);
});

test('البيئة: متغيرات جلسة Claude Code الأم تنشال، وإعدادات المستخدم تبقى', () => {
  const env = childEnv({ CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', CLAUDE_CONFIG_DIR: 'C:/c', PATH: 'p' });
  assert.deepEqual([env.CLAUDECODE, env.CLAUDE_CODE_SESSION_ID, env.CLAUDE_CONFIG_DIR, env.PATH], [undefined, undefined, 'C:/c', 'p']);
  assert.match(env.CLAUDE_AGENT_SDK_CLIENT_APP, /^ai-agent-lab\//);
  assert.equal(childEnv({ CLAUDE_CODE_ENTRYPOINT: 'mine' }).CLAUDE_CODE_ENTRYPOINT, 'mine');
});

// ---- سقف الصرف ----
const spend = (q, id, tokens) => q.emit({ type: 'assistant', message: { id, role: 'assistant', content: [{ type: 'text', text: '…' }], usage: { input_tokens: tokens, output_tokens: 0, cache_read_input_tokens: 999_999 } } });

test('سقف التوكن: يوقف بنص الشغل ويقول ليش، والرسالة الجاية تبدي دفعة جديدة', async () => {
  const turns = [];
  const { chat, sdk } = makeChat({ settings: { budget: { tokens: 20_000, limit: null } }, onTurn: (t) => turns.push(t) });
  sdk.onMessage = (m, q) => q.begin(m);
  await chat.send({ text: 'x' });
  const [q] = sdk.queries;
  spend(q, 'm1', 15_000);
  await until(() => chat.state.usage?.input === 15_000);
  assert.equal(chat.state.status, 'running');
  spend(q, 'm2', 6_000);
  spend(q, 'm3', 1_000);
  await idle(chat);
  assert.equal(q.calls.filter(([c]) => c === 'interrupt').length, 1);
  assert.deepEqual(items(chat, 'notice').find((i) => i.code === 'budget').budget, { by: 'tokens', cap: 20_000, used: 21_000 });
  await until(() => turns.length);
  assert.deepEqual([turns[0].stopped, turns[0].budget], [true, true]);

  await chat.send({ text: 'كمّل' });
  spend(q, 'm4', 15_000);
  await until(() => chat.state.usage.input >= 36_000);
  assert.equal(chat.state.status, 'running');
});

test('سقف حد الـ 5 ساعات: يوقف لما يوصل، وما يبدي إذا هو واصل، وحد تجدد ما ينحسب', async () => {
  let used = 0.5;
  let resetsAt = Date.now() + 60_000;
  const limits = () => ({ at: Date.now(), windows: [{ id: 'five_hour', used, resetsAt }] });
  const { chat, sdk } = makeChat({ settings: { budget: { tokens: null, limit: 80 } }, limits });
  sdk.onMessage = (m, q) => q.begin(m);
  await chat.send({ text: 'x' });
  used = 0.81;
  sdk.queries[0].emit({ type: 'rate_limit_event', rate_limit_info: {} });
  await idle(chat);
  await assert.rejects(chat.send({ text: 'y' }), code('NOT_READY'));
  assert.equal(items(chat, 'user').length, 1);
  resetsAt = Date.now() - 1;
  await chat.send({ text: 'z' });
  await assert.rejects(chat.configure({ budget: { tokens: 5 } }), code('INVALID_INPUT'));
  await assert.rejects(chat.configure({ budget: { limit: 101 } }), code('INVALID_INPUT'));
  assert.equal((await chat.configure({ budget: { tokens: null, limit: null } })).budget, null);
});
