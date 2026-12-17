// الاستوديو: المسارات وحمايتها، على سيرفر حقيقي بمنفذ عشوائي و SDK وهمي
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { cleanLimits } = require('../lib/studio/info');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-routes-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function start() {
  const sdk = createFakeSdk();
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  const studio = createStudio({ home: fs.mkdtempSync(path.join(tmp, 'home-')), copiesHome: fs.mkdtempSync(path.join(tmp, 'copies-')), loadSdk: async () => sdk, userHome, claudeConfigDir: userHome, idleMs: 0, leadDelay: 5 });
  const server = createApp({ studio, log() {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    await studio.closeAll();
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address();
  const folder = fs.mkdtempSync(path.join(tmp, 'app-'));
  // http مباشرة: fetch ما يسمح نغيّر Host و Origin
  const call = (method, url, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { ...(method !== 'GET' && { 'x-agent-lab': '1' }), ...(data !== undefined && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        const json = res.headers['content-type']?.includes('json');
        resolve({ status: res.statusCode, headers: res.headers, body: json ? JSON.parse(text) : text });
      });
    });
    req.on('error', reject);
    req.end(data);
  });
  const api = (method, url, options) => call(method, `/api/studio${url}`, options);
  const stream = (topics) => new Promise((resolve, reject) => {
    const events = [];
    const req = http.get({ host: '127.0.0.1', port, path: `/api/studio/stream?${topics.map((t) => `topic=${encodeURIComponent(t)}`).join('&')}` }, (res) => {
      let buffer = '';
      res.setEncoding('utf8').on('data', (c) => {
        buffer += c;
        const parts = buffer.split('\n\n');
        buffer = parts.pop();
        for (const p of parts) if (p.startsWith('data: ')) events.push(JSON.parse(p.slice(6)));
      });
      resolve({ events, close: () => req.destroy() });
    });
    req.on('error', reject);
  });
  return { sdk, studio, folder, call, api, stream, port };
}

const openProject = async (s) => (await s.api('POST', '/projects', { body: { path: s.folder } })).body;

test('الحماية: موقع ثاني ما يوصل، والطلب اللي يغيّر شي يحتاج الهيدر', async () => {
  const s = await start();
  const body = { path: s.folder };
  const blocked = [
    ['GET', '/projects', { headers: { 'sec-fetch-site': 'cross-site' } }],
    ['GET', '/projects', { headers: { 'sec-fetch-site': 'same-site' } }], // localhost بمنفذ ثاني
    ['GET', '/stream?topic=app', { headers: { 'sec-fetch-site': 'cross-site' } }],
    ['POST', '/projects', { body, headers: { origin: 'https://evil.test' } }],
    ['POST', '/projects', { body, headers: { origin: 'null' } }],
    ['POST', '/projects', { body, headers: { 'x-agent-lab': '' } }],
    ['GET', '/projects', { headers: { host: 'evil.test' } }],
  ];
  for (const [method, url, options] of blocked) assert.equal((await s.api(method, url, options)).status, 403, JSON.stringify([method, url, options.headers]));
  assert.deepEqual(s.studio.projects.list(), []);
  // نفس الواجهة: مباشرة، أو من proxy مال Vite (Origin بمنفذ ثاني)
  for (const headers of [{}, { 'sec-fetch-site': 'same-origin', origin: 'http://localhost:5173' }]) assert.equal((await s.api('POST', '/projects', { body, headers })).status, 201);
  const ok = await s.api('GET', '/projects');
  assert.deepEqual([ok.headers['access-control-allow-origin'], ok.headers['x-content-type-options'], ok.headers['cross-origin-resource-policy']], [undefined, 'nosniff', 'same-origin']);
});

test('اختيار مجلد: الأماكن، وتصفح مجلد مجلد، ومجلد جديد، والمسار الغلط واضح', async () => {
  const s = await start();
  fs.mkdirSync(path.join(s.folder, 'web'));
  fs.writeFileSync(path.join(s.folder, 'web', 'package.json'), '{}');
  const places = (await s.api('GET', '/places')).body;
  assert.ok(places.drives.length > 0);
  assert.ok(places.places.some((p) => p.kind === 'home'));
  const at = `/folders?path=${encodeURIComponent(s.folder)}`;
  assert.deepEqual((await s.api('GET', at)).body.folders.map((f) => [f.name, f.project]), [['web', true]]);
  const made = await s.api('POST', '/folders', { body: { parent: s.folder, name: 'جديد' } });
  assert.deepEqual([made.status, made.body.name, fs.existsSync(made.body.path)], [201, 'جديد', true]);
  assert.equal((await s.api('POST', '/folders', { body: { parent: s.folder, name: '../x' } })).body.code, 'INVALID_FOLDER');
  assert.deepEqual((await s.api('GET', `/folders?path=${encodeURIComponent(path.join(s.folder, 'nope'))}`)).body.code, 'FOLDER_NOT_FOUND');
  assert.equal((await s.api('GET', '/folders')).status, 400);
});

test('مشروع وملفاته: فتح، وقائمة، وقراءة، وصورة بسياسة تمنع السكربت، وخارج المجلد مرفوض', async () => {
  const s = await start();
  fs.mkdirSync(path.join(s.folder, 'src'));
  fs.writeFileSync(path.join(s.folder, 'src', 'a.js'), 'const a = 1;\n');
  fs.writeFileSync(path.join(s.folder, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const project = await openProject(s);
  const at = `/projects/${project.id}`;
  assert.deepEqual((await s.api('GET', `${at}/dir?path=`)).body.entries.map((e) => e.name), ['src', 'x.svg']);
  assert.equal((await s.api('GET', `${at}/file?path=src/a.js`)).body.text, 'const a = 1;\n');
  const image = await s.api('GET', `${at}/image?path=x.svg`);
  assert.deepEqual([image.status, image.headers['content-type']], [200, 'image/svg+xml']);
  assert.match(image.headers['content-security-policy'], /default-src 'none'.*sandbox/);
  for (const bad of ['../x', 'C:/Windows/win.ini', '..%2F..%2Fx']) {
    const res = await s.api('GET', `${at}/file?path=${bad}`);
    assert.ok([403, 404].includes(res.status), `${bad}: ${res.status}`);
    assert.ok(res.body.code);
  }
  assert.deepEqual((await s.api('GET', `${at}/search?q=a.js`)).body.files?.length ?? (await s.api('GET', `${at}/search?q=a.js`)).body.length, 1);
  assert.equal((await s.api('GET', `${at}/changes`)).body.repo, false);
  assert.equal((await s.api('GET', '/projects/ffffffffffffffff')).body.code, 'PROJECT_NOT_FOUND');
  assert.deepEqual([(await s.api('GET', '/nope')).status, (await s.api('POST', '/projects', { body: '{bad' })).status], [404, 400]);

  assert.equal((await s.api('PATCH', at, { body: { name: 'مشروعي' } })).body.name, 'مشروعي');
  assert.deepEqual((await s.api('PUT', `${at}/rules`, { body: { rules: ['Bash(ls:*)'] } })).body.rules, ['Bash(ls:*)']);

  // المجلد انتقل من مكانه: المشروع يبقى ينقرا حتى الواجهة تعرف شنو صار، بس ما ينشتغل بيه
  fs.renameSync(s.folder, `${s.folder}-away`);
  const gone = await s.api('GET', at);
  assert.deepEqual([gone.status, gone.body.exists, gone.body.name], [200, false, 'مشروعي']);
  assert.equal((await s.api('GET', `${at}/dir?path=`)).body.code, 'FOLDER_NOT_FOUND');
  fs.renameSync(`${s.folder}-away`, s.folder);

  assert.equal((await s.api('DELETE', at)).status, 200);
  assert.ok(fs.existsSync(path.join(s.folder, 'src', 'a.js')), 'الملفات تبقى');
  assert.deepEqual((await s.api('GET', '/projects')).body.projects, []);
});

test('محادثة من البداية للنهاية عن طريق المسارات وقناة التحديث', async () => {
  const s = await start();
  s.sdk.onMessage = async (m, q) => {
    q.replay(m);
    q.tool('t1', 'Bash', { command: 'npm i' });
    const { behavior } = await q.ask('Bash', { command: 'npm i' }, { toolUseID: 't1' }).promise;
    q.toolResult('t1', behavior);
    q.text('خلصت');
    q.result({ result: 'خلصت' });
  };
  const project = await openProject(s);
  const { id } = (await s.api('POST', `/projects/${project.id}/chats`, { body: { settings: { mode: 'default' } } })).body;
  const at = `/projects/${project.id}/chats/${id}`;
  const topic = `chat:${project.id}:${id}`;
  const live = await s.stream(['app', topic, `chat:${project.id}:nope`]);
  await until(() => live.events.length === 3);
  assert.deepEqual(live.events.map((e) => e.topic), ['app', topic, `chat:${project.id}:nope`]);
  assert.equal(live.events[2].error.code, 'CHAT_NOT_FOUND');

  const sent = await s.api('POST', `${at}/messages`, { body: { text: 'ثبّت', images: [{ type: 'image/png', data: 'A'.repeat(2 * 1024 * 1024) }] } });
  assert.equal(sent.status, 202, 'رسالة أكبر من 1 ميغا');
  const chat = await s.studio.chats.get(project.id, id);
  const request = await until(() => chat.state.requests[0]);
  assert.equal((await s.api('POST', `${at}/requests/${request.id}`, { body: { action: 'maybe' } })).status, 400);
  assert.equal((await s.api('POST', `${at}/requests/${request.id}`, { body: { action: 'allow' } })).status, 200);
  await until(() => chat.state.status === 'idle');
  const ops = () => live.events.filter((e) => e.topic === topic).flatMap((e) => e.ops ?? []);
  await until(() => ops().some((o) => o.op === 'put' && o.item.type === 'turn'));
  assert.ok(ops().some((o) => o.op === 'state' && o.state.requests?.length === 1));
  assert.ok(live.events.some((e) => e.topic === 'app' && e.ops?.some((o) => o.op === 'files' && o.projectId === project.id)));

  assert.equal((await s.api('PATCH', at, { body: { title: 'تثبيت', settings: { model: 'sonnet' } } })).body.settings.model, 'sonnet');
  assert.equal((await s.api('GET', `/projects/${project.id}/chats`)).body[0].title, 'تثبيت');
  assert.equal((await s.api('POST', `${at}/rewind`, { body: { uuid: sent.body.uuid } })).body.files.length, 1);
  assert.equal((await s.api('DELETE', at)).status, 200);
  live.close();
});

test('صور الرسالة: تنعرض وهي بالطريق، وبعد ما تنحفظ، وبسياسة تمنع السكربت', async () => {
  const s = await start();
  s.sdk.onMessage = (m, q) => q.begin(m);
  const project = await openProject(s);
  const { id } = (await s.api('POST', `/projects/${project.id}/chats`)).body;
  const at = `/projects/${project.id}/chats/${id}`;
  const png = Buffer.from('صورة').toString('base64');
  const { uuid } = (await s.api('POST', `${at}/messages`, { body: { text: 'شوف', images: [{ type: 'image/png', data: png }] } })).body;
  const live = await s.api('GET', `${at}/images/${uuid}/0`);
  assert.deepEqual([live.status, live.headers['content-type'], live.body], [200, 'image/png', 'صورة']);
  assert.match(live.headers['content-security-policy'], /default-src 'none'/);

  // خلصت الجولة: الذاكرة تفضى، والصورة تنقرا من الجلسة المحفوظة
  const chat = await s.studio.chats.get(project.id, id);
  s.sdk.queries[0].result();
  await until(() => chat.state.status === 'idle');
  assert.equal(chat.images.size, 0);
  s.sdk.sessions.get(id).messages = [{ uuid, type: 'user', message: { role: 'user', content: [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
    { type: 'image', source: { type: 'base64', media_type: 'text/html', data: png } },
    { type: 'text', text: 'شوف' },
  ] } }];
  assert.equal((await s.api('GET', `${at}/images/${uuid}/0`)).body, 'صورة');
  for (const wrong of [`${uuid}/1`, `${uuid}/9`, `${uuid}/x`, 'nope/0']) {
    const res = await s.api('GET', `${at}/images/${wrong}`);
    assert.deepEqual([res.status, res.body.code], [404, 'FILE_NOT_FOUND'], wrong);
  }
});

test('فريق عن طريق المسارات: إنشاء، ومتابعة، ورسالة لعضو، وإيقاف، وحذف', async () => {
  const s = await start();
  s.sdk.onMessage = async (m, q) => {
    q.replay(m);
    const tool = (name) => q.options.mcpServers.team.tools.find((t) => t.name === name);
    if (tool('add_member') && q.received.length === 1) {
      await tool('add_member').handler({ name: 'علي', role: 'r' });
      await tool('add_tasks').handler({ tasks: [{ title: 'x', details: 'd', owner: 'علي' }] });
      q.result();
    }
  };
  const project = await openProject(s);
  const at = `/projects/${project.id}/teams`;
  assert.equal((await s.api('POST', at, { body: { goal: '' } })).status, 400);
  const { id } = (await s.api('POST', at, { body: { goal: 'هدف', settings: { size: 1 } } })).body;
  const live = await s.stream([`team:${project.id}:${id}`]);
  const team = s.studio.teams.get(project.id, id);
  const member = await until(() => team.data.members[1]);
  await until(() => team.isBusy('علي') && !team.isBusy('lead'));
  await until(() => live.events.some((e) => e.snapshot || e.ops));
  const memberChat = await s.stream([`chat:${project.id}:${member.id}`]);
  await until(() => memberChat.events[0]?.snapshot.items.some((i) => i.type === 'team'));
  // جلسة العضو مو محادثة عادية: لو انفتحت وحدها تشتغل عمليتين على نفس الجلسة
  assert.equal((await s.api('POST', `/projects/${project.id}/chats/${member.id}/messages`, { body: { text: 'x' } })).body.code, 'CHAT_NOT_FOUND');
  assert.equal((await s.api('POST', `${at}/${id}/members/${member.id}/messages`, { body: { text: 'أسرع' } })).status, 202);
  assert.equal((await s.api('DELETE', `${at}/${id}`)).status, 409);
  assert.equal((await s.api('POST', `${at}/${id}/stop`)).status, 200);
  assert.deepEqual((await s.api('GET', at)).body.teams.map((t) => [t.status, t.members]), [['stopped', 1]]);
  assert.equal((await s.api('DELETE', `${at}/${id}`)).status, 200);
  assert.deepEqual((await s.api('GET', at)).body.teams, []);
  live.close();
  memberChat.close();
});

test('معلومات Claude: موديلات واشتراك بدون أي رسالة، ومحفوظة وقتيًا، والفشل واضح', async () => {
  const s = await start();
  const { status, body } = await s.api('GET', '/info');
  assert.deepEqual([status, body.plan, body.models[0].value, body.limits], [200, 'Claude Max', 'default', null]);
  assert.equal(JSON.stringify(body).includes('x@y.test'), false, 'الإيميل ما يطلع للواجهة');
  assert.deepEqual(body.commands.map((c) => c.name), ['compact'], 'أوامر الترمينال ما تنعرض');
  await s.api('GET', '/info');
  assert.equal(s.sdk.queries.length, 1);
  assert.deepEqual([s.sdk.queries[0].received.length, s.sdk.queries[0].options.persistSession, s.sdk.queries[0].closed], [0, false, true]);
  s.sdk.initError = new Error('not logged in');
  const failed = await s.api('GET', '/info?fresh=1');
  assert.deepEqual([failed.status, failed.body.code], [502, 'AGENT_FAILED']);
});

test('حدود الاشتراك: النافذتين إذا موجودة، وإلا الحقل الموثّق', () => {
  assert.deepEqual(cleanLimits({ status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.17, resetsAt: 100 }, seven_day: { utilization: 0.2 } } }, 5), {
    status: 'allowed', resetsAt: null, at: 5, windows: [{ id: 'five_hour', used: 0.17, resetsAt: 100000 }, { id: 'seven_day', used: 0.2, resetsAt: null }],
  });
  assert.deepEqual(cleanLimits({ status: 'rejected', rateLimitType: 'seven_day', utilization: 1, resetsAt: 7 }, 5).windows, [{ id: 'seven_day', used: 1, resetsAt: 7000 }]);
  assert.equal(cleanLimits(undefined, 5), null);
});

test('مهمة معزولة: الـ Agent يشتغل بنسخة، والمراجعة تدمج المختار، والـ commit من الواجهة', async () => {
  const { execFileSync } = require('child_process');
  const s = await start();
  const git = (...args) => execFileSync('git', args, { cwd: s.folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', 'false');
  fs.writeFileSync(path.join(s.folder, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  const p = await openProject(s);
  const at = `/projects/${p.id}`;
  s.sdk.onMessage = (m, q) => {
    fs.writeFileSync(path.join(q.options.cwd, 'a.txt'), 'agent\n');
    fs.writeFileSync(path.join(q.options.cwd, 'b.txt'), 'new\n');
    q.reply(m);
  };
  const { body: chat } = await s.api('POST', `${at}/chats`, { body: { isolated: true } });
  assert.match(chat.copy, /^[0-9a-f]{8}$/);
  await s.api('POST', `${at}/chats/${chat.id}/messages`, { body: { text: 'عدّل' } });
  await until(() => s.sdk.queries.length && s.studio.chats.active().every((c) => c.status === 'idle'));
  const [q] = s.sdk.queries;
  assert.notEqual(q.options.cwd, p.path);
  assert.match(q.options.systemPrompt.append, /isolated copy/);
  assert.equal(fs.readFileSync(path.join(s.folder, 'a.txt'), 'utf8'), 'one\n');

  const row = (await s.api('GET', `${at}/chats`)).body.find((c) => c.id === chat.id);
  assert.deepEqual([row.copy, row.branch], [chat.copy, null]);
  const { body: { copies: [copy] } } = await s.api('GET', `${at}/copies`);
  assert.deepEqual([copy.id, copy.files, copy.busy, copy.owners.map((o) => [o.type, o.id])], [chat.copy, 2, false, [['chat', chat.id]]]);
  assert.equal((await s.api('GET', `${at}/file?path=a.txt&copy=${copy.id}`)).body.text, 'agent\n');
  assert.equal((await s.api('GET', `${at}/file?path=a.txt`)).body.text, 'one\n');
  assert.equal((await s.api('GET', `${at}/changes?copy=${copy.id}`)).body.files.length, 2);
  assert.ok((await s.api('GET', `${at}/diff?path=a.txt&copy=${copy.id}`)).body.hunks.length);
  assert.equal((await s.api('GET', `${at}/dir?copy=../..`)).status, 404);

  assert.deepEqual((await s.api('POST', `${at}/copies/${copy.id}/merge`, { body: { paths: ['a.txt'] } })).body.merged, ['a.txt']);
  assert.equal(fs.readFileSync(path.join(s.folder, 'a.txt'), 'utf8'), 'agent\n');
  const commit = await s.api('POST', `${at}/commit`, { body: { paths: ['a.txt'], message: 'من الواجهة' } });
  assert.deepEqual([commit.status, git('log', '-1', '--format=%s').trim()], [201, 'من الواجهة']);

  const refused = await s.api('DELETE', `${at}/copies/${copy.id}`);
  assert.deepEqual([refused.status, refused.body.code], [409, 'UNMERGED']);
  assert.equal((await s.api('DELETE', `${at}/copies/${copy.id}?force=1`)).status, 200);
  assert.deepEqual((await s.api('GET', `${at}/copies`)).body.copies, []);
  const late = await s.api('POST', `${at}/chats/${chat.id}/messages`, { body: { text: 'بعد' } });
  assert.deepEqual([late.status, late.body.code], [409, 'NOT_READY']);
  assert.equal((await s.api('DELETE', `${at}/chats/${chat.id}`)).status, 200);
});

test('فريقين سوا: كل واحد بنسخته، وحذف فريق ما غيّر شي ياخذ نسخته وياه', async () => {
  const { execFileSync } = require('child_process');
  const s = await start();
  execFileSync('git', ['init', '-q'], { cwd: s.folder });
  fs.writeFileSync(path.join(s.folder, 'a.txt'), 'one\n');
  const p = await openProject(s);
  const at = `/projects/${p.id}`;
  s.sdk.onMessage = (m, q) => q.begin(m);
  const main = await s.api('POST', `${at}/teams`, { body: { goal: 'أول' } });
  assert.equal((await s.api('POST', `${at}/teams`, { body: { goal: 'ثاني' } })).status, 409);
  const apart = await s.api('POST', `${at}/teams`, { body: { goal: 'ثاني', isolated: true } });
  assert.deepEqual([main.status, apart.status], [201, 201]);
  await until(() => s.sdk.queries.length === 2);
  assert.equal(new Set(s.sdk.queries.map((q) => q.options.cwd)).size, 2);
  const teams = (await s.api('GET', `${at}/teams`)).body.teams;
  assert.deepEqual(teams.map((t) => Boolean(t.copy)), [true, false]);
  await s.api('POST', `${at}/teams/${apart.body.id}/stop`);
  assert.equal((await s.api('DELETE', `${at}/teams/${apart.body.id}`)).status, 200);
  assert.deepEqual((await s.api('GET', `${at}/copies`)).body.copies, []);
});
