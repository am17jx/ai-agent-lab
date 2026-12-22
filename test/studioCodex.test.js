// Codex كمحرك ثاني. البروتوكول حقيقي (عملية وحدها عن طريق stdin/stdout)، والطرف الثاني وهمي: test/helpers/fakeCodex.js
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createStudio } = require('../lib/studio');
const { withCodex } = require('../lib/studio/codex');
const { unwrapShell, parseHunks, toolsOf } = require('../lib/studio/codexEvents');
const { policyOf } = require('../lib/studio/codexQuery');
const { createInfo } = require('../lib/studio/info');
const { createLedger } = require('../lib/studio/ledger');
const { checkStaff } = require('../lib/studio/roles');
const { overBudget } = require('../lib/studio/usage');
const { createFakeSdk, until } = require('./helpers/fakeSdk');
const { makeWorld, cleanup, tmp } = require('./helpers/studioWorld');

after(cleanup);

const MODEL = 'codex:gpt-main';
const code = (c) => (err) => err.code === c;

// عالم كامل وبيه الاثنين: Claude وهمي، و Codex وهمي بعملية حقيقية
function makeCodex({ home = fs.mkdtempSync(path.join(tmp, 'home-')), state = fs.mkdtempSync(path.join(tmp, 'codex-')), ...options } = {}) {
  const claude = createFakeSdk();
  let sdk;
  const load = withCodex(async () => claude, { home, command: options.command ?? [process.execPath, path.join(__dirname, 'helpers', 'fakeCodex.js'), state], env: process.env });
  const world = makeWorld({ home, sdk: claude, loadSdk: async () => (sdk = await load()), ...options });
  const log = () => (fs.existsSync(path.join(state, 'log.jsonl')) ? fs.readFileSync(path.join(state, 'log.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return { ...world, claude, state, load, log, sent: (method) => log().filter((m) => m.method === method).map((m) => m.params), sdkNow: () => sdk };
}
const items = (chat, type) => [...chat.transcript.items.values()].filter((i) => !type || i.type === type);
const turns = (chat, n) => until(() => items(chat, 'turn').length === n && chat.state.status === 'idle', `${n} جولة`, 5000);
const card = (chat) => until(() => chat.state.requests[0], 'بطاقة موافقة', 5000);
const newChat = (w, settings) => w.chats.create(w.project.id, { model: MODEL, ...settings });

test('محادثة Codex: الرد يوصل، والصرف والحدود تنحسب، والموديل يروح وية كل جولة', async () => {
  const limits = [];
  const w = makeCodex({ onLimits: (raw) => limits.push(raw) });
  const chat = newChat(w, { effort: 'max' });
  await chat.send({ text: 'هلا' });
  await turns(chat, 1);
  assert.deepEqual(items(chat).map((i) => [i.type, i.text]), [['user', 'هلا'], ['text', 'echo هلا'], ['turn', undefined]]);
  assert.equal(w.claude.queries.length, 0, 'Claude ما اشتغل');
  const [turn] = w.sent('turn/start');
  assert.deepEqual([turn.model, turn.effort, turn.approvalPolicy, turn.sandboxPolicy.type], ['gpt-main', 'high', 'on-request', 'readOnly']);
  assert.equal(chat.state.context.percent, 11);
  assert.equal(limits[0].engine, 'codex');
  assert.equal(chat.state.title, 'هلا');
});

test('أمر يحتاج موافقة: البطاقة تبين الأمر الكامل، والرفض يوصل، و«دائمًا» لنفس الأمر بس', async () => {
  const w = makeCodex();
  const chat = newChat(w);
  await chat.send({ text: 'run: npm test' });
  let request = await card(chat);
  assert.equal(request.tool, 'Bash');
  assert.match(JSON.stringify(request), /npm test/);
  chat.decide(request.id, { action: 'deny' });
  await turns(chat, 1);
  assert.equal(items(chat, 'text').at(-1).text, 'command decline');
  assert.equal(items(chat, 'tool')[0].status, 'denied');

  await chat.send({ text: 'run: npm test' });
  request = await card(chat);
  assert.deepEqual(request.always.rules, ['Bash(npm test)']);
  chat.decide(request.id, { action: 'allow', always: true });
  await turns(chat, 2);
  await chat.send({ text: 'run: npm test' });
  await turns(chat, 3);
  assert.equal(items(chat, 'text').at(-1).text, 'command accept', 'ما انسأل مرة ثانية');

  await chat.send({ text: 'run: npm test && rm -rf *' });
  request = await card(chat);
  assert.equal(request.always?.rules.length ?? 0, 0, 'أمر بيه نجمة ما إله «دائمًا»');
  await chat.stop();
  await turns(chat, 4);
  assert.equal(chat.state.requests.length, 0, 'البطاقة تنسد وية التوقيف');

  await chat.send({ text: 'away: npm test' });
  request = await card(chat);
  assert.match(request.reason, /برا المشروع/, 'نفس الأمر الموافق عليه، بس بمجلد ثاني');
  assert.equal(request.always?.rules.length ?? 0, 0);
  chat.decide(request.id, { action: 'deny' });
  await turns(chat, 5);
});

test('تعديل ملف: «اسألني» يعرض الملف، و «يعدّل لوحده» يقبل داخل المشروع ويسأل عن برا وعن الإعدادات والروابط', async () => {
  const w = makeCodex();
  const chat = newChat(w, { mode: 'default' });
  await chat.send({ text: 'edit: a.txt=hello' });
  const request = await card(chat);
  assert.equal(request.tool, 'Write');
  assert.ok(!fs.existsSync(path.join(w.folder, 'a.txt')), 'ما انكتب قبل الموافقة');
  chat.decide(request.id, { action: 'allow' });
  await turns(chat, 1);
  assert.equal(fs.readFileSync(path.join(w.folder, 'a.txt'), 'utf8'), 'hello');

  await chat.configure({ mode: 'acceptEdits' });
  await chat.send({ text: 'edit: b.txt=two' });
  await turns(chat, 2);
  assert.equal(fs.readFileSync(path.join(w.folder, 'b.txt'), 'utf8'), 'two');

  fs.symlinkSync(w.home, path.join(w.folder, 'link'), 'junction');
  let n = 2;
  for (const target of ['../out.txt', '.git/hooks', 'link/x.txt']) {
    await chat.send({ text: `edit: ${target}=bad` });
    chat.decide((await card(chat)).id, { action: 'deny' });
    await turns(chat, ++n);
    assert.ok(!fs.existsSync(path.join(w.folder, target)), target);
  }
});

test('توقيف، ورسالة بنص الشغل، وجولة فشلت', async () => {
  const w = makeCodex();
  const chat = newChat(w);
  await chat.send({ text: 'wait' });
  await until(() => chat.state.status === 'running', 'يشتغل', 5000);
  await until(() => w.sent('turn/start').length === 1, 'بدت');
  await chat.stop();
  await turns(chat, 1);
  await chat.send({ text: 'wait' });
  await until(() => w.sent('turn/start').length === 2, 'الثانية بدت');
  await chat.send({ text: 'وهذي هم' });
  await turns(chat, 2);
  assert.equal(items(chat, 'text').at(-1).text, 'steered وهذي هم');
  assert.equal(w.sent('turn/start').length, 2, 'وصلت لنفس الجولة');
  await chat.send({ text: 'fail: {"error":{"message":"no such model"}}' });
  await turns(chat, 3);
  assert.match(JSON.stringify(items(chat, 'turn').at(-1)), /no such model/);
});

test('بعد إعادة التشغيل: المحادثة بالقائمة، وتاريخها يرجع، وتكمل نفس الجلسة، والاسم والمسح يشتغلون', async () => {
  const w = makeCodex();
  const chat = newChat(w);
  await chat.send({ text: 'run: ls' });
  chat.decide((await card(chat)).id, { action: 'allow' });
  await turns(chat, 1);
  const before = items(chat).map((i) => [i.type, i.text]);
  await chat.close();

  const chats = require('../lib/studio/chats').createChats({ loadSdk: w.load, projects: w.projects, hub: w.hub, idleMs: 0, isTeamSession: () => false });
  const [entry] = await chats.list(w.project.id);
  assert.equal(entry.id, chat.id);
  const again = await chats.get(w.project.id, chat.id);
  assert.deepEqual(items(again).filter((i) => i.type !== 'turn').map((i) => [i.type, i.text]), before.filter(([t]) => t !== 'turn'));
  assert.equal(again.state.settings.model, MODEL, 'الموديل من الجلسة نفسها، مو من الافتراضي');
  await assert.rejects(again.configure({ model: 'opus' }), code('NOT_READY'));
  await again.send({ text: 'كمّل' });
  await until(() => items(again, 'text').at(-1).text === 'echo كمّل', 'كمل', 5000);
  await until(() => again.state.status === 'idle', 'خلص');
  assert.equal(w.sent('thread/start').length, 1);
  assert.equal(w.sent('thread/resume').length, 1);

  await chats.rename(w.project.id, chat.id, 'اسم جديد');
  assert.equal((await chats.list(w.project.id))[0].title, 'اسم جديد');
  await chats.remove(w.project.id, chat.id);
  assert.deepEqual(await chats.list(w.project.id), []);
  assert.equal(w.sent('thread/delete').length, 1);
  assert.deepEqual(fs.readdirSync(path.join(w.home, 'codex')).flatMap((d) => fs.readdirSync(path.join(w.home, 'codex', d))), []);
  await chats.closeAll();
});

test('نسخة من نص المحادثة: Codex يتفرع قبل جولة الرسالة، والتراجع عن الملفات مرفوض', async () => {
  const w = makeCodex();
  const chat = newChat(w);
  await chat.send({ text: 'أول' });
  await turns(chat, 1);
  await chat.send({ text: 'ثاني' });
  await turns(chat, 2);
  const [, second] = items(chat, 'user');
  const id = await w.chats.fork(w.project.id, chat.id, second.id);
  const [fork] = w.sent('thread/fork');
  assert.equal(fork.beforeTurnId, JSON.parse(fs.readFileSync(path.join(w.home, 'codex', w.folder.replace(/[^a-zA-Z0-9]/g, '-'), `${chat.id}.json`))).turns[second.id]);
  const copy = await w.chats.get(w.project.id, id);
  assert.deepEqual(items(copy, 'user').map((i) => i.text), ['أول']);
  await assert.rejects(chat.rewind(second.id), code('NOT_READY'));
});

test('قبل أول رسالة ينتقل بين Claude و Codex براحته', async () => {
  const w = makeCodex();
  w.claude.onMessage = (m, q) => q.reply(m, 'من Claude');
  const chat = newChat(w);
  await chat.start();
  await chat.configure({ model: 'default' });
  await chat.send({ text: 'هلا' });
  await until(() => items(chat, 'text').length === 1, 'رد');
  assert.equal(items(chat, 'text')[0].text, 'من Claude');
  await until(() => chat.state.status === 'idle', 'خلص');
  await assert.rejects(chat.configure({ model: MODEL }), code('NOT_READY'));
});

test('الخطة: Codex يعرضها، والموافقة تبدي جولة ثانية بصلاحيات التعديل', async () => {
  const w = makeCodex();
  const chat = newChat(w, { mode: 'plan' });
  await chat.send({ text: 'tool: ExitPlanMode {"plan":"# خطة"}' });
  const request = await card(chat);
  assert.equal(request.tool, 'ExitPlanMode');
  assert.equal(w.sent('turn/start')[0].approvalPolicy, 'never');
  chat.decide(request.id, { action: 'allow', mode: 'acceptEdits' });
  await turns(chat, 1);
  const [, second] = w.sent('turn/start');
  assert.match(second.input[0].text, /approved the plan/);
  assert.equal(second.approvalPolicy, 'on-request');
  assert.notEqual(chat.state.settings.mode, 'plan');
  assert.equal(items(chat, 'user').length, 1, 'المستخدم ما يشوف رسالة ما كتبها');
});

test('فريق مختلط: القائد Claude، وموظف Codex يشتغل على اللوحة ويوصل شغله', async () => {
  const w = makeCodex({ codexModel: () => MODEL });
  let team;
  w.claude.onMessage = async (message, q) => {
    q.begin(message);
    const tool = (name, args) => q.options.mcpServers.team.tools.find((t) => t.name === name).handler(args);
    if (/t1/.test(message.message.content)) await tool('finish_team', { summary: 'خلصنا' });
    else {
      await tool('add_member', { name: 'كودكس', role: 'السيرفر', engine: 'codex' });
      await tool('add_tasks', { tasks: [{ title: 'شغلة', details: 'tool: nothing', owner: 'كودكس' }] });
    }
    q.text('تم');
    q.result({ result: 'تم' });
  };
  team = await w.teams.create(w.project.id, { goal: 'سوّي الشغل', settings: {} });
  await until(() => w.sent('turn/start').length, 'الموظف بدا', 5000);
  const member = team.member('كودكس');
  assert.equal(member.model, MODEL);
  assert.equal(team.snapshot().members.find((m) => m.name === 'كودكس').model, MODEL);
  const [thread] = w.sent('thread/start');
  assert.ok(thread.dynamicTools.some((t) => t.name === 'team__update_task'), thread.dynamicTools.map((t) => t.name).join());
  assert.ok(!/mcp__/.test(thread.developerInstructions));
  assert.deepEqual(thread.config.mcp_servers, { mail: { enabled: false } }, 'بدون خدمات المستخدم');
  // تغيير موديل الموظفين العام ما ينقل اللي بدا
  await team.configure({ memberModel: 'opus' });
  assert.equal(team.modelOf(team.member('كودكس')), MODEL);
  await until(() => team.member('كودكس').usage, 'الصرف وصل', 5000);
});

test('معلومات Codex: الموديلات بنفس القائمة، والحالات الناقصة ما توقف Claude', async () => {
  const w = makeCodex();
  const info = (load) => createInfo({ loadSdk: load, hub: { publish() {} }, cwd: path.join(tmp, 'info') });
  const ready = info(w.load);
  const value = await ready.get();
  assert.deepEqual(value.models.filter((m) => m.engine === 'codex').map((m) => [m.value, m.efforts]), [['codex:gpt-small', ['low', 'high']], ['codex:gpt-main', ['low', 'high']]]);
  assert.deepEqual([value.codex.state, value.codex.plan, ready.codexModel()], ['ready', 'plus', MODEL]);
  assert.deepEqual(ready.limits('codex').windows.map((x) => [x.id, x.used]), [['five_hour', 0.4], ['seven_day', 0.07]]);
  assert.equal(ready.limits(), null, 'حدود Claude لوحدها');

  fs.writeFileSync(path.join(w.state, 'signed-out'), '');
  const out = await ready.get({ fresh: true });
  assert.deepEqual([out.codex.state, out.models.length, ready.codexModel()], ['login', 1, null]);
  const missing = await info(withCodex(async () => createFakeSdk(), { home: w.home, command: [path.join(tmp, 'no-such-codex')], env: process.env })).get();
  assert.deepEqual([missing.codex.state, missing.models.length], [process.platform === 'win32' ? missing.codex.state : 'missing', 1]);
});

// الـ SDK الحقيقي حزمة ES (Module)، وحسب المعيار ما تقبل كتابة حتى من كائن مبني فوقها.
// بعض نسخ Node تطبّق هذا، فكان يطلع «Cannot assign to read only property 'codexInfo' of object '[object Module]'»
test('الـ SDK حزمة ما تقبل كتابة: اللف ينجح، والدوال توصل لـ Claude', async () => {
  const fake = createFakeSdk();
  const sealed = new Proxy(fake, { set: () => false, defineProperty: () => false });
  const sdk = await withCodex(async () => sealed, { home: fs.mkdtempSync(path.join(tmp, 'home-')), command: ['no-codex'], env: process.env, isOn: () => false })();
  assert.deepEqual(await sdk.codexInfo(), { state: 'off', models: [] });
  sdk.query({ prompt: 'هلا', options: { model: 'opus' } });
  assert.equal(fake.queries.length, 1, 'الموديل مو Codex فيروح لـ Claude');
  assert.equal(sdk.resolveSettings, fake.resolveSettings, 'الدوال اللي ما نلفها تجي من Claude نفسه');
});

test('صرف جلسات Codex يدخل بحساب المشروع', async () => {
  const w = makeCodex();
  const chat = newChat(w);
  await chat.send({ text: 'هلا' });
  await turns(chat, 1);
  const ledger = createLedger({ projects: { get: () => ({ id: 'p', path: w.folder }) }, claudeHome: path.join(tmp, 'none'), codexHome: path.join(w.home, 'codex'), titles: async () => new Map() });
  const r = await ledger.report('p', { days: 7 });
  assert.deepEqual(r.total, { input: 40, output: 10, cacheWrite: 0, cacheRead: 60 });
  assert.deepEqual(r.models.map((m) => m.model), ['gpt-main']);
});

test('الصلاحيات: بدون Bash يصير قراءة بس، و auto بدون Edit ما يكتب', () => {
  const none = new Set();
  assert.equal(policyOf('bypassPermissions', new Set(['Bash'])).sandboxPolicy.type, 'readOnly');
  assert.equal(policyOf('plan', none).approvalPolicy, 'never');
  assert.equal(policyOf('auto', none).sandboxPolicy.type, 'workspaceWrite');
  assert.equal(policyOf('auto', new Set(['Edit'])).sandboxPolicy.type, 'readOnly');
  assert.equal(policyOf('acceptEdits', none).sandboxPolicy.type, 'readOnly');
  assert.equal(policyOf('bypassPermissions', none).sandboxPolicy.type, 'dangerFullAccess');
});

test('ترجمة الأوامر والفروقات', () => {
  assert.equal(unwrapShell("/bin/zsh -lc 'npm test'"), 'npm test');
  assert.equal(unwrapShell(`/bin/bash -lc 'echo '\\''hi'\\'''`), "echo 'hi'");
  assert.equal(unwrapShell('/bin/zsh -lc "echo \\"\\$HOME\\""'), 'echo "$HOME"');
  assert.equal(unwrapShell('/bin/zsh -lc "echo $HOME"'), '/bin/zsh -lc "echo $HOME"', 'الشل الخارجي يغيّره');
  assert.equal(unwrapShell(`/bin/zsh -lc "rg \\"a|b\\" --glob '"'!node_modules'"'"`), `rg "a|b" --glob '!node_modules'`);
  assert.equal(unwrapShell("/bin/zsh -lc 'a' 'b'"), "/bin/zsh -lc 'a' 'b'", 'شكل غريب يبقى كامل');
  assert.equal(unwrapShell('git status'), 'git status');
  assert.deepEqual(parseHunks('--- a\n+++ b\n@@ -1,2 +1,2 @@\n x\n-old\n+new\n'), [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [' x', '-old', '+new'] }]);
  const tools = toolsOf({ type: 'fileChange', id: 'c', changes: [{ path: '/a', kind: { type: 'add' }, diff: 'x' }, { path: '/b', kind: { type: 'update' }, diff: '@@ -1 +1 @@\n-1\n+2' }] });
  assert.deepEqual(tools.map((t) => [t.id, t.name]), [['c', 'Write'], ['c:1', 'Edit']]);
  assert.deepEqual(tools[1].input.edits, [{ old_string: '1', new_string: '2' }]);
});

test('موديل لكل موظف، وسقف الصرف على حد Codex', () => {
  assert.deepEqual(checkStaff([{ id: 'qa', model: MODEL }, { name: 'مترجم', role: 'يترجم', model: MODEL }, 'security']).map((m) => m.model), [MODEL, MODEL, null]);
  assert.throws(() => checkStaff([{ id: 'qa', model: 'bad model;' }]), code('INVALID_INPUT'));
  assert.throws(() => checkStaff([{ id: 'nope' }]), code('INVALID_INPUT'));
  const limits = { engine: 'codex', windows: [{ id: 'day', used: 0.8, resetsAt: null }] };
  assert.equal(overBudget({ limit: 50 }, 0, limits, 1)?.engine, 'codex');
  assert.equal(overBudget({ limit: 50 }, 0, { windows: limits.windows }, 1), null, 'Claude: حد الـ 5 ساعات بس');
});

test('خانة الربط: مطفي من البداية وما تنفتح ولا عملية لـ Codex، والتفعيل ينحفظ، والإطفاء يرجّع كلشي لـ Claude', async () => {
  const home = fs.mkdtempSync(path.join(tmp, 'home-'));
  const state = fs.mkdtempSync(path.join(tmp, 'codex-'));
  const folder = fs.mkdtempSync(path.join(tmp, 'link-'));
  const claude = createFakeSdk();
  claude.onMessage = (m, q) => q.reply(m, 'من Claude');
  const make = () => createStudio({ home, copiesHome: path.join(home, 'copies'), userHome: home, claudeConfigDir: home, loadSdk: async () => claude, codexCommand: [process.execPath, path.join(__dirname, 'helpers', 'fakeCodex.js'), state], env: process.env, idleMs: 0, leadDelay: 5 });
  const started = () => fs.existsSync(path.join(state, 'log.jsonl'));
  let studio = make();
  try {
    // مطفي
    assert.equal((await studio.info.codex()).state, 'off');
    const off = await studio.info.get();
    assert.deepEqual([off.codex.state, off.models.some((m) => m.engine === 'codex')], ['off', false]);
    const { id: pid } = studio.projects.open(folder);
    const early = studio.chats.create(pid, { model: MODEL });
    await assert.rejects(studio.chats.send(pid, early.id, { text: 'هلا' }), /ربط Codex مطفي/);
    assert.equal(started(), false, 'ما انفتح Codex أبدًا');
    await assert.rejects(studio.setCodex('yes'), code('INVALID_INPUT'));

    // شغّله
    assert.deepEqual(await studio.setCodex(true), { state: 'ready', plan: 'plus', main: MODEL, error: '' });
    assert.ok((await studio.info.get()).models.some((m) => m.value === MODEL));
    const chat = studio.chats.create(pid, { model: MODEL });
    await studio.chats.send(pid, chat.id, { text: 'wait' });
    await until(() => chat.state.status === 'running', 'يشتغل', 5000);
    await assert.rejects(studio.setCodex(false), code('NOT_READY'));
    await until(() => fs.readFileSync(path.join(state, 'log.jsonl'), 'utf8').includes('turn/start'), 'بدت');
    await chat.stop();
    await until(() => chat.state.status === 'idle', 'وقف', 5000);
    const waiting = studio.chats.create(pid); // آخر اختيار: Codex
    assert.equal(waiting.state.settings.model, MODEL);

    // ينحفظ بعد إعادة التشغيل
    await studio.closeAll();
    studio = make();
    assert.equal((await studio.info.codex()).state, 'ready');
    const opened = studio.chats.create(pid);
    assert.equal(opened.state.settings.model, MODEL);

    // طفّاه
    assert.equal((await studio.setCodex(false)).state, 'off');
    const size = fs.statSync(path.join(state, 'log.jsonl')).size;
    assert.equal(opened.state.settings.model, 'default', 'محادثة بعدها ما بدت ترجع لـ Claude');
    assert.equal(studio.chats.create(pid).state.settings.model, 'default');
    assert.deepEqual([(await studio.info.get({ fresh: true })).codex.state, studio.info.codexModel(), studio.info.limits('codex')], ['off', null, null]);
    await studio.chats.send(pid, opened.id, { text: 'هلا' });
    await until(() => items(opened, 'text').length === 1, 'رد Claude');
    assert.ok((await studio.chats.list(pid)).some((c) => c.id === chat.id), 'محادثات Codex القديمة تبقى تنقرا');
    await studio.chats.remove(pid, chat.id);
    assert.equal(fs.statSync(path.join(state, 'log.jsonl')).size, size, 'ما انفتح Codex بعد الإطفاء');
  } finally {
    await studio.closeAll();
  }
});
