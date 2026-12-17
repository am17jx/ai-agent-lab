// المهارات: قراءتها من كل المصادر، وإطفاء وحدة لمشروع، وإنشاء جديدة، ووصول التغيير للجلسات
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { Chat } = require('../lib/studio/chat');
const { createProjects } = require('../lib/studio/projects');
const { createSkills, parseSkill } = require('../lib/studio/skills');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-skills-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true });
  // Node 24 on Windows: --test-force-exit right after a fetch() can crash the process (UV_HANDLE_CLOSING, async.c)
  await new Promise((resolve) => setTimeout(resolve, 300));
});
const code = (c) => (err) => err.code === c;

function write(dir, text, name = 'SKILL.md') {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
}
const skillText = (name, extra = '') => `---\nname: ${name}\ndescription: وصف ${name}\n${extra}---\n\nتعليمات ${name}\n`;

function setup() {
  const base = fs.mkdtempSync(path.join(tmp, 'case-'));
  const userHome = path.join(base, 'user');
  const claudeHome = path.join(userHome, '.claude');
  const root = path.join(base, 'app');
  fs.mkdirSync(claudeHome, { recursive: true });
  fs.mkdirSync(root);
  const projects = createProjects({ home: path.join(base, 'home'), userHome, claudeConfigDir: userHome });
  const skills = createSkills({ projects, userHome, claudeHome });
  const { id: pid } = projects.open(root);
  const ids = () => skills.list(pid).skills.map((s) => s.id);
  const one = (id) => skills.list(pid).skills.find((s) => s.id === id);
  return { base, userHome, claudeHome, root, projects, skills, pid, ids, one };
}

test('SKILL.md: النص بكل أشكاله ينقرا، وبدون بداية الوصف أول فقرة', () => {
  assert.deepEqual(parseSkill('---\r\nname: a\r\ndescription: "قال \\"هلا\\": نعم"\r\n---\r\n\r\nنص\r\n'), { data: { name: 'a', description: 'قال "هلا": نعم' }, body: 'نص' });
  assert.equal(parseSkill('---\ndescription: >-\n  سطر أول\n  سطر ثاني\nname: b\n---\nx').data.description, 'سطر أول سطر ثاني');
  assert.equal(parseSkill('---\ndescription: |\n  أول\n  ثاني\n---\n').data.description, 'أول\nثاني');
  assert.equal(parseSkill("---\ndescription: 'it''s ok'\n---\n").data.description, "it's ok");
  assert.equal(parseSkill('---\ndescription: كلام\n  يكمل هنا\n---\n').data.description, 'كلام يكمل هنا');
  assert.deepEqual(parseSkill('# عنوان\n\nنص'), { data: {}, body: '# عنوان\n\nنص' });
});

test('القائمة: من المشروع والمستخدم و claude.ai والإضافات الشغالة، بالأسماء اللي يقبلها Claude', () => {
  const s = setup();
  write(path.join(s.root, '.claude', 'skills', 'deploy'), skillText('ship', 'argument-hint: "[env]"\ndisable-model-invocation: true\n'));
  write(path.join(s.claudeHome, 'skills', 'notes'), '# ملاحظات\n\nبدون بداية');
  write(path.join(s.claudeHome, 'skills', 'auto-only'), skillText('auto-only', 'user-invocable: false\n'));
  write(path.join(s.claudeHome, 'skills', '.trash', 'old'), skillText('old'));
  write(path.join(s.claudeHome, 'skills', 'synced', 'u1', 'pdf'), skillText('pdf'));
  write(path.join(s.claudeHome, 'skills', 'synced', 'u1', '.replaced-1'), skillText('pdf'));
  const plugin = path.join(s.base, 'plug');
  write(path.join(plugin, 'skills', 'plan'), skillText('plan'));
  write(path.join(s.claudeHome, 'plugins'), JSON.stringify({ plugins: { 'power@x': [{ scope: 'user', installPath: plugin }], 'off@x': [{ scope: 'user', installPath: plugin }], 'other@x': [{ scope: 'project', projectPath: s.base, installPath: plugin }] } }), 'installed_plugins.json');
  write(s.claudeHome, JSON.stringify({ enabledPlugins: { 'power@x': true, 'off@x': false, 'other@x': true } }), 'settings.json');

  assert.deepEqual(s.ids(), ['project:deploy', 'user:auto-only', 'user:notes', 'claude:anthropic-skills:pdf', 'plugin:power:plan']);
  const deploy = s.one('project:deploy');
  assert.deepEqual([deploy.name, deploy.command, deploy.hint, deploy.auto, deploy.path], ['ship', 'ship', '[env]', false, '.claude/skills/deploy/SKILL.md']);
  assert.equal(s.one('user:auto-only').command, null);
  assert.equal(s.one('user:notes').description, 'ملاحظات');
  assert.equal(s.one('claude:anthropic-skills:pdf').command, 'anthropic-skills:pdf');
  assert.deepEqual([s.one('plugin:power:plan').command, s.one('plugin:power:plan').switchable], ['power:plan', false]);
  // بيه .claude/skills والمستخدم بعده ما وافق: موجودة بس ما تنحمّل
  assert.equal(s.skills.list(s.pid).loaded, false);
  s.projects.update(s.pid, { trusted: true });
  assert.equal(s.skills.list(s.pid).loaded, true);
});

test('المحتوى: النص والملفات، ورقم مو بالقائمة أو رابط لبرا المشروع ما ينقرا', (t) => {
  const s = setup();
  const dir = path.join(s.root, '.claude', 'skills', 'deploy');
  write(dir, skillText('deploy'));
  write(path.join(dir, 'scripts'), 'x', 'run.js');
  const full = s.skills.get(s.pid, 'project:deploy');
  assert.deepEqual([full.body, full.files], ['تعليمات deploy', ['scripts/run.js']]);
  for (const id of ['project:../../secret', 'project:nope', '']) assert.throws(() => s.skills.get(s.pid, id), code('SKILL_NOT_FOUND'));

  write(path.join(s.base, 'outside'), skillText('outside'));
  try {
    fs.symlinkSync(path.join(s.base, 'outside'), path.join(s.root, '.claude', 'skills', 'link'), 'junction');
  } catch {
    return t.skip('الجهاز ما يسمح بالروابط');
  }
  assert.deepEqual(s.ids(), ['project:deploy']);
});

test('الإطفاء لمشروع واحد، ومهارة بنفس الاسم من claude.ai تبقى مثل ما هي', () => {
  const s = setup();
  write(path.join(s.claudeHome, 'skills', 'maker'), skillText('maker'));
  write(path.join(s.claudeHome, 'skills', 'synced', 'u1', 'maker'), skillText('maker'));
  const twin = 'claude:anthropic-skills:maker';
  const off = () => s.skills.forSession(s.projects.get(s.pid)).skillOverrides;
  const before = s.skills.forSession(s.projects.get(s.pid)).skillsVersion;

  assert.equal(s.skills.setOn(s.pid, 'user:maker', false).on, false);
  assert.deepEqual([s.one('user:maker').on, s.one(twin).on], [false, true]);
  assert.deepEqual(off(), { maker: 'off', 'anthropic-skills:maker': 'on' });
  assert.notEqual(s.skills.forSession(s.projects.get(s.pid)).skillsVersion, before);

  s.skills.setOn(s.pid, twin, false);
  s.skills.setOn(s.pid, 'user:maker', true);
  assert.deepEqual([s.one('user:maker').on, s.one(twin).on], [true, false]);
  assert.deepEqual(off(), { 'anthropic-skills:maker': 'off' });
  s.skills.setOn(s.pid, twin, true);
  assert.deepEqual(off(), {});

  const other = path.join(s.base, 'other');
  fs.mkdirSync(other);
  s.skills.setOn(s.pid, 'user:maker', false);
  assert.equal(s.skills.list(s.projects.open(other).id).skills.find((x) => x.id === 'user:maker').on, true);
  assert.throws(() => s.skills.setOn(s.pid, 'user:maker', 'no'), code('INVALID_INPUT'));
});

test('مهارة جديدة: تنحفظ بملف ينقرا مثل ما انكتب، والغلط ما يكتب شي', () => {
  const s = setup();
  const input = { name: 'api-style', description: 'لما تضيف: "مسار"\nجديد', body: ' # القواعد\n\n- واحد ', scope: 'project' };
  const made = s.skills.create(s.pid, input);
  assert.deepEqual([made.id, made.command, made.description, made.on], ['project:api-style', 'api-style', 'لما تضيف: "مسار" جديد', true]);
  assert.equal(s.skills.get(s.pid, made.id).body, '# القواعد\n\n- واحد');
  assert.throws(() => s.skills.create(s.pid, input), code('FOLDER_EXISTS'));
  for (const bad of [{ name: '../x' }, { name: 'اسم' }, { name: 'A' }, { name: 'a--b' }, { description: ' ' }, { body: '' }, { scope: 'all' }]) {
    assert.throws(() => s.skills.create(s.pid, { ...input, name: 'fresh', ...bad }), code('INVALID_INPUT'), JSON.stringify(bad));
  }
  assert.deepEqual(fs.readdirSync(path.join(s.root, '.claude', 'skills')), ['api-style']);
  s.skills.create(s.pid, { ...input, scope: 'user' });
  assert.ok(fs.existsSync(path.join(s.claudeHome, 'skills', 'api-style', 'SKILL.md')));
});

test('الجلسة: المطفي يوصل لـ Claude، وتغيير المهارات يفتح عملية جديدة تكمل نفس الجلسة', async () => {
  const sdk = createFakeSdk();
  sdk.onMessage = (m, q) => q.reply(m, 'تمام');
  let state = { skillOverrides: {}, skillsVersion: '0:0' };
  const chat = new Chat({ id: crypto.randomUUID(), project: { id: 'p1', path: tmp }, loadSdk: async () => sdk, idleMs: 0, trust: () => ({ needsTrust: false, loadSettings: true, safeGit: true, rules: [], ...state }) });
  cleanups.push(() => chat.close());
  const say = async (text) => {
    await chat.send({ text });
    await until(() => chat.state.status === 'idle', 'خلصت');
  };
  await say('أول');
  await say('ثاني');
  assert.equal(sdk.queries.length, 1);
  assert.equal(sdk.queries[0].options.settings, undefined);
  state = { skillOverrides: { pdf: 'off' }, skillsVersion: '0:1' };
  await say('ثالث');
  assert.equal(sdk.queries.length, 2);
  assert.equal(sdk.queries[0].closed, true);
  assert.deepEqual(sdk.queries[1].options.settings, { skillOverrides: { pdf: 'off' } });
  assert.equal(sdk.queries[1].options.resume, chat.id);
});

test('المسارات: قائمة، وإنشاء، ومحتوى، وإطفاء', async () => {
  const userHome = fs.mkdtempSync(path.join(tmp, 'user-'));
  const studio = createStudio({ home: fs.mkdtempSync(path.join(tmp, 'home-')), copiesHome: fs.mkdtempSync(path.join(tmp, 'copies-')), loadSdk: async () => createFakeSdk(), userHome, claudeConfigDir: userHome, idleMs: 0 });
  const server = createApp({ studio, log() {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    await studio.closeAll();
    server.closeAllConnections();
    server.close();
  });
  const call = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/studio${url}`, { method, headers: { 'x-agent-lab': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const { id } = (await call('POST', '/projects', { path: fs.mkdtempSync(path.join(tmp, 'app-')) })).body;
  const at = `/projects/${id}/skills`;
  assert.deepEqual((await call('GET', at)).body, { skills: [], loaded: true });
  assert.equal((await call('POST', at, { name: 'one', description: 'وصف', body: 'نص', scope: 'project' })).status, 201);
  assert.equal((await call('GET', at)).body.skills[0].id, 'project:one');
  assert.equal((await call('GET', `/projects/${id}`)).body.needsTrust, true, 'إعدادات جديدة بالمشروع: القرار للمستخدم');
  const one = `${at}/${encodeURIComponent('project:one')}`;
  assert.equal((await call('GET', one)).body.body, 'نص');
  assert.equal((await call('PATCH', one, { on: false })).body.on, false);
  assert.equal((await call('GET', `${at}/nope`)).status, 404);
  assert.equal((await call('GET', '/projects/0000000000000000/skills')).status, 404);
});
