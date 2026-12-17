// الاستوديو كامل وية الأقسام الجديدة: الفحوصات، وتصليح المشاكل، والموظفين المختارين، والمسارات. SDK وهمي
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-checks-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

async function start({ home = fs.mkdtempSync(path.join(tmp, 'home-')), sdk = createFakeSdk(), folder = fs.mkdtempSync(path.join(tmp, 'app-')) } = {}) {
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  const studio = createStudio({ home, loadSdk: async () => sdk, userHome, claudeConfigDir: userHome, idleMs: 0, leadDelay: 5 });
  const server = createApp({ studio }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    await studio.closeAll();
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}/api/studio`;
  const api = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-agent-lab': '1', 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    return { status: res.status, body: await res.json() };
  };
  const project = (await api('POST', '/projects', { path: folder })).body;
  const p = (method, url, body) => api(method, `/projects/${project.id}${url}`, body);
  return { studio, sdk, api, p, project, home, folder };
}
const toolOf = (q, server, name) => (args) => q.options.mcpServers[server].tools.find((t) => t.name === name).handler(args);
const runsOf = async (s) => (await s.p('GET', '/checks')).body.runs;
const statusIs = (s, id, want) => until(async () => (await runsOf(s)).find((r) => r.id === id)?.status === want, `الفحص ${want}`);

test('فحص الأمان: جلسة تقرا بس، ونتايجها بقائمة المشاكل، وما تنخلط وية المحادثات', async () => {
  const s = await start();
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    await toolOf(q, 'issues', 'report_issue')({ kind: 'security', severity: 'high', title: 'سر مكشوف', details: 'x', file: 'a.js', line: 1 });
    q.text('خلصت الفحص');
    q.result({ result: 'خلصت الفحص' });
  };
  const made = await s.p('POST', '/checks', { checks: ['security'], model: 'haiku' });
  assert.equal(made.status, 201);
  const [{ id }] = made.body.runs;
  await statusIs(s, id, 'done');
  const [run] = await runsOf(s);
  assert.deepEqual([run.found, run.summary, run.check, run.scope], [1, 'خلصت الفحص', 'security', 'all']);

  const { options } = s.sdk.queries[0];
  assert.equal(options.model, 'haiku');
  for (const tool of ['Edit', 'Write', 'NotebookEdit']) assert.ok(options.disallowedTools.includes(tool), tool);
  assert.ok(options.allowedTools.includes('mcp__issues__*'), 'أدوات المشاكل ما تسأل المستخدم');
  assert.match(options.systemPrompt.append, /security engineer/);

  const { issues, counts } = (await s.p('GET', '/issues')).body;
  assert.deepEqual([issues[0].title, issues[0].source, counts], ['سر مكشوف', { type: 'check', id, by: 'security' }, { open: 1, urgent: 1 }]);
  assert.deepEqual((await s.p('GET', '/chats')).body, [], 'الفحص ما يبين كمحادثة');
  assert.deepEqual((await s.api('GET', '/projects')).body.projects[0].issues, { open: 1, urgent: 1 });
  assert.equal(s.studio.projects.get(s.project.id).settings, undefined, 'إعدادات الفحص ما تصير بداية المحادثات');
});

test('أكثر من فحص: اثنين سوا والباقي ينتظر، ونفس الفحص ما ينعاد وهو شغال، والإيقاف يمشّي اللي بعده', async () => {
  const s = await start();
  s.sdk.onMessage = (message, q) => q.begin(message);
  const { body } = await s.p('POST', '/checks', { checks: ['security', 'bugs', 'tests', 'deps'] });
  const ids = Object.fromEntries(body.runs.map((r) => [r.check, r.id]));
  await until(() => s.sdk.queries.length === 2, 'فحصين شغالين');
  const status = async () => Object.fromEntries((await runsOf(s)).map((r) => [r.check, r.status]));
  assert.deepEqual(await status(), { security: 'running', bugs: 'running', tests: 'queued', deps: 'queued' });
  assert.equal((await s.p('POST', '/checks', { checks: ['security', 'tests'] })).status, 409);

  await s.p('POST', `/checks/${ids.deps}/stop`);
  await s.p('POST', `/checks/${ids.security}/stop`);
  await statusIs(s, ids.tests, 'running');
  assert.deepEqual(await status(), { security: 'stopped', bugs: 'running', tests: 'running', deps: 'stopped' });
  for (const bad of [{}, { checks: [] }, { checks: ['nope'] }, { checks: ['bugs'], scope: 'x' }]) assert.equal((await s.p('POST', '/checks', bad)).status, 400);

  // البرنامج انطفى بنص الفحص: يرجع «متوقف»، وجلسته تبقى فحص
  await s.studio.closeAll();
  const again = await start(s);
  assert.deepEqual(new Set((await runsOf(again)).map((r) => r.status)), new Set(['stopped']));
  assert.ok(again.studio.checks.setup(s.project.id, ids.bugs).append.includes('QA engineer'));
});

test('فحص فشل: السبب يبين', async () => {
  const s = await start();
  s.sdk.onMessage = (message, q) => {
    q.begin(message);
    q.result({ subtype: 'error_during_execution', is_error: true, errors: ['انتهى الحد'] });
  };
  const [{ id }] = (await s.p('POST', '/checks', { checks: ['bugs'] })).body.runs;
  await statusIs(s, id, 'error');
  assert.equal((await runsOf(s))[0].error, 'انتهى الحد');
});

test('تصليح مشاكل بمحادثة: الطلب بيه المشاكل، وحالتها تمشي وية الشغل', async () => {
  const s = await start();
  for (const title of ['أولى', 'ثانية', 'ثالثة']) assert.equal((await s.p('POST', '/issues', { title })).status, 201);
  let seen;
  let finish;
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    seen = message.message.content;
    await toolOf(q, 'issues', 'resolve_issue')({ id: 1, note: 'تصلحت' });
    finish = () => q.result({ result: 'تم' });
  };
  const fix = await s.p('POST', '/issues/fix', { ids: [1, 2, 2], settings: { mode: 'acceptEdits' } });
  assert.deepEqual([fix.status, fix.body.type], [201, 'chat']);
  await until(() => finish, 'الرسالة وصلت');
  assert.match(String(seen), /<issue id="1">[\s\S]*<issue id="2">/);
  assert.doesNotMatch(String(seen), /ثالثة/);
  const status = async () => Object.fromEntries((await s.p('GET', '/issues')).body.issues.map((i) => [i.id, i.status]));
  assert.deepEqual(await status(), { 1: 'resolved', 2: 'fixing', 3: 'open' });
  finish();
  await until(async () => (await status())[2] === 'open', 'اللي ما انحلت ترجع مفتوحة');
  assert.equal((await status())[1], 'resolved');
  assert.equal(s.studio.projects.get(s.project.id).settings, undefined);

  assert.equal((await s.p('POST', '/issues/fix', { ids: [99] })).status, 404);
  assert.equal((await s.p('POST', '/issues/fix', { ids: [] })).status, 400);
  assert.equal((await s.p('PATCH', '/issues/2', { status: 'ignored' })).body.status, 'ignored');
  assert.equal((await s.p('DELETE', '/issues/2')).status, 200);
  assert.equal((await s.api('GET', '/projects/0000000000000000/issues')).status, 404);
});

test('فريق بموظفين اختارهم المستخدم: موجودين من البداية، وتعليمات نوعهم وياهم، والقائد ما يزيد عليهم', async () => {
  const s = await start();
  let add;
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    if (q.options.mcpServers.team.tools.some((t) => t.name === 'add_member')) {
      add = (await toolOf(q, 'team', 'add_member')({ name: 'x', role: 'y' })).content[0].text;
      await toolOf(q, 'team', 'add_tasks')({ tasks: [{ title: 'افحص', details: 'x', owner: 'الأمان' }] });
    }
    q.text('تمام');
    q.result({ result: 'تمام' });
  };
  const made = await s.p('POST', '/teams', { goal: 'راجع المشروع', staff: ['security', { name: 'خبير الدفع', role: 'البوابة' }] });
  assert.equal(made.status, 201);
  const { data } = s.studio.teams.get(s.project.id, made.body.id);
  assert.deepEqual(data.members.map((m) => [m.name, m.kind]), [['lead', ''], ['الأمان', 'security'], ['خبير الدفع', 'custom']]);
  assert.deepEqual([data.settings.size, data.staffed], [2, true]);
  const member = await until(() => s.sdk.queries.find((q) => q.sessionId === data.members[1].id), 'عضو الأمان اشتغل');
  assert.match(add, /user picked the members/);
  assert.match(s.sdk.queries[0].options.systemPrompt.append, /already on the board:\n {2}- الأمان: [^\n]+\n {2}- خبير الدفع: البوابة/);
  assert.match(member.options.systemPrompt.append, /security engineer/);
  assert.ok(member.options.mcpServers.issues && member.options.mcpServers.team);
  assert.deepEqual(member.options.settings.permissions.allow.sort(), ['mcp__issues__*', 'mcp__team__*']);
  assert.equal(s.studio.teams.get(s.project.id, made.body.id).snapshot().members[1].kind, 'security');
  assert.equal((await s.p('POST', '/teams', { goal: 'x', staff: ['nope'] })).status, 400);
});

test('القائد يختار: نوع جاهز يوصل للعضو بتعليماته، والمحادثة العادية عدها قائمة المشاكل', async () => {
  const s = await start();
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    if (q.options.mcpServers.team?.tools.some((t) => t.name === 'add_member')) {
      await toolOf(q, 'team', 'add_member')({ name: 'سارة', role: 'تفحص', kind: 'qa' });
      await toolOf(q, 'team', 'add_tasks')({ tasks: [{ title: 'افحص', details: 'x', owner: 'سارة' }] });
    }
    q.text('تمام');
    q.result({ result: 'تمام' });
  };
  const { body } = await s.p('POST', '/teams', { goal: 'راجع', staff: 'auto' });
  const member = await until(() => s.sdk.queries.find((q) => /QA engineer/.test(q.options.systemPrompt.append) && /سارة/.test(q.options.systemPrompt.append)), 'سارة اشتغلت');
  assert.ok(member);
  await s.p('POST', `/teams/${body.id}/stop`);

  const chat = (await s.p('POST', '/chats', {})).body;
  await s.p('POST', `/chats/${chat.id}/messages`, { text: 'هلا' });
  const q = await until(() => s.sdk.queries.find((x) => x.sessionId === chat.id), 'المحادثة');
  assert.match(q.options.systemPrompt.append, /issue list that the user sees/);
  assert.ok(q.options.allowedTools.includes('mcp__issues__*'));
  assert.equal(q.options.disallowedTools.includes('Edit'), false);
});

test('التشغيل والصرف والقوائم الجاهزة عن طريق المسارات', async () => {
  const s = await start();
  const { body: catalog } = await s.api('GET', '/catalog');
  assert.ok(catalog.roles.some((r) => r.id === 'security') && catalog.checks.some((c) => c.id === 'design'));
  assert.equal(JSON.stringify(catalog).includes('engineer'), false, 'تعليمات النموذج ما تنرسل للواجهة');

  fs.writeFileSync(path.join(s.folder, 'package.json'), JSON.stringify({ scripts: { dev: 'node -e "console.log(1)"' } }));
  const { body } = await s.p('GET', '/run');
  assert.deepEqual([body.commands[0].command, body.runs, body.previews], ['npm run dev', [], []]);
  const run = await s.p('POST', '/run', { command: 'node -e "console.log(123)"' });
  assert.equal(run.status, 201);
  await until(async () => (await s.p('GET', '/run')).body.runs[0].status === 'done', 'خلص الأمر', 8000);
  assert.equal((await s.p('POST', '/run/nope/stop')).status, 404);

  const usage = await s.p('GET', '/usage?days=7');
  assert.deepEqual([usage.status, usage.body.days.length, usage.body.total.output], [200, 7, 0]);
  assert.equal((await s.api('DELETE', `/projects/${s.project.id}`)).status, 200);
});
