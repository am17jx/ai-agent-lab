// قبل الدمج وبعد التصليح: اختبارات داخل النسخة، وملاحظات ترجع للـ Agent، وإعادة التحقق. git و npm حقيقيين، و SDK وهمي
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-verify-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// مشروع اختباره ينجح إذا ok.txt مكتوب بيه yes، ويحتاج مكتبة محلية حتى يشتغل
const FILES = {
  'package.json': JSON.stringify({ name: 'app', scripts: { test: 'node check.js', dev: 'node x.js' }, dependencies: { dep: 'file:./dep' } }),
  'dep/package.json': JSON.stringify({ name: 'dep', version: '1.0.0', main: 'index.js' }),
  'dep/index.js': 'module.exports = 1;',
  'check.js': "require('dep');\nif (require('fs').readFileSync('ok.txt', 'utf8').trim() !== 'yes') { console.error(new Error('ok is wrong').stack); process.exit(1); }\nconsole.log('env', require('fs').existsSync('.env'));\n",
  'ok.txt': 'no\n',
  '.gitignore': 'node_modules/\n.env\n',
};

async function start({ files = FILES } = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'w-'));
  const folder = path.join(dir, 'app');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  const git = (...args) => execFileSync('git', args, { cwd: folder, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.com');
  git('add', '-A');
  git('commit', '-qm', 'first');
  fs.writeFileSync(path.join(folder, '.env'), 'KEY=1');
  const userHome = path.join(dir, 'user');
  fs.mkdirSync(userHome);
  const sdk = createFakeSdk();
  const studio = createStudio({ home: path.join(dir, 'home'), copiesHome: path.join(dir, 'copies'), loadSdk: async () => sdk, userHome, claudeConfigDir: userHome, idleMs: 0, leadDelay: 5 });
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
  const { id: pid } = (await api('POST', '/projects', { path: folder })).body;
  const p = (method, url, body) => api(method, `/projects/${pid}${url}`, body);
  const issue = async (id) => (await p('GET', '/issues')).body.issues.find((i) => i.id === id);
  return { studio, sdk, p, pid, folder, issue };
}
const toolOf = (q, server, name) => (args) => q.options.mcpServers[server].tools.find((t) => t.name === name).handler(args);
const textOf = (message) => (typeof message.message.content === 'string' ? message.message.content : message.message.content.map((c) => c.text).join(''));
const jobDone = (s, copy) => until(async () => {
  const { job } = (await s.p('GET', `/copies/${copy}/tests`)).body;
  return job && job.status !== 'running' && job;
}, 'نهاية الاختبار', 60_000);

test('الاختبارات بالنسخة: المكتبات تنتصب، و .env ما ينسخ إلا بموافقة، والفشل ما ينزل بالمشاكل ويرجع للـ Agent', async () => {
  const s = await start();
  const seen = [];
  s.sdk.onMessage = (message, q) => {
    seen.push(textOf(message));
    q.reply(message);
  };
  const chat = (await s.p('POST', '/chats', { isolated: true })).body;
  const { copy } = chat;
  const root = s.studio.copies.rootOf(s.pid, copy);
  const at = `/copies/${copy}/tests`;
  const view = (await s.p('GET', at)).body;
  assert.deepEqual([view.commands.map((c) => [c.name, c.install]), view.env, view.job], [[['test', true]], ['.env'], null]);

  assert.equal((await s.p('POST', at, { id: 'nope' })).status, 400);
  assert.equal((await s.p('POST', at, { id: view.commands[0].id })).status, 202);
  assert.equal((await s.p('POST', at, { id: view.commands[0].id })).status, 409, 'واحد واحد');
  const failed = await jobDone(s, copy);
  assert.deepEqual([failed.status, failed.step, failed.failures.map((f) => [f.title, f.file])], ['failed', 'test', [['Error: ok is wrong', 'check.js']]]);
  assert.ok(fs.existsSync(path.join(root, 'node_modules', 'dep')));
  assert.equal(fs.existsSync(path.join(s.folder, 'node_modules')), false, 'مشروع المستخدم ما يتأثر');
  assert.equal(fs.existsSync(path.join(root, '.env')), false);
  assert.deepEqual((await s.p('GET', '/issues')).body.issues, []);
  assert.deepEqual((await s.p('GET', '/run')).body.runs, [], 'تشغيلات النسخة مكانها المراجعة');
  assert.deepEqual((await s.p('GET', `/changes?copy=${copy}`)).body.files, [], 'التجهيز ما يطلع بالتغييرات');

  // الملاحظات والفشل يوصلون لنفس المحادثة
  const note = { path: 'ok.txt', line: 1, code: 'no', text: 'خليها yes' };
  const sent = await s.p('POST', `/copies/${copy}/notes`, { notes: [note], run: failed.run });
  assert.deepEqual([sent.status, sent.body], [202, { type: 'chat', id: chat.id }]);
  await until(() => seen.length, 'الرسالة');
  assert.match(seen[0], /1\. ok\.txt:1\n> no\nخليها yes/);
  assert.match(seen[0], /npm run test[\s\S]*ok is wrong/);
  for (const bad of [{}, { notes: [] }, { notes: [{ text: 'x' }] }, { notes: [{ path: 'a', text: ' ' }] }]) assert.equal((await s.p('POST', `/copies/${copy}/notes`, bad)).status, 400);
  assert.equal((await s.p('POST', `/copies/${copy}/notes`, { notes: [note], to: 'x' })).status, 409);

  fs.writeFileSync(path.join(root, 'ok.txt'), 'yes\n');
  assert.equal((await s.p('POST', at, { id: view.commands[0].id, env: true })).status, 202);
  const done = await jobDone(s, copy);
  assert.equal(done.status, 'done');
  assert.ok(fs.existsSync(path.join(root, '.env')));
  const later = (await s.p('GET', at)).body;
  assert.deepEqual([later.commands[0].install, later.env], [false, []]);
  assert.ok(later.touchedAt > 0 && later.touchedAt <= done.endedAt);
  assert.deepEqual((await s.p('GET', `/changes?copy=${copy}`)).body.files.map((f) => f.path), ['ok.txt']);
});

test('حذف النسخة والاختبار شغال: يوقف أول وتنحذف', async () => {
  const s = await start({ files: { ...FILES, 'package.json': JSON.stringify({ scripts: { test: 'node -e "setInterval(()=>{},1000)"' } }) } });
  const { copy } = (await s.p('POST', '/chats', { isolated: true })).body;
  const root = s.studio.copies.rootOf(s.pid, copy);
  const { commands } = (await s.p('GET', `/copies/${copy}/tests`)).body;
  await s.p('POST', `/copies/${copy}/tests`, { id: commands[0].id });
  await until(async () => (await s.p('GET', `/copies/${copy}/tests`)).body.job.run, 'بدا');
  assert.equal((await s.p('DELETE', `/copies/${copy}?force=1`)).status, 200);
  assert.equal(fs.existsSync(root), false);
});

// يصلّح مشكلة طلعت من اختبار: الـ Agent يقول انحلت، وfix يقرر هل صلّحها فعلًا
async function fixFromRun(s, fix, body) {
  const { id } = (await s.p('POST', '/run', { id: '|npm run test' })).body;
  await until(async () => (await s.p('GET', '/run')).body.runs.find((r) => r.id === id).status === 'failed', 'الاختبار فشل', 60_000);
  const [issue] = (await s.p('GET', '/issues')).body.issues;
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    fix(q.options.cwd);
    const { content } = await toolOf(q, 'issues', 'resolve_issue')({ id: issue.id, note: 'تصلحت' });
    assert.match(content[0].text, /repeats the check/);
    assert.equal((await s.issue(issue.id)).status, 'verifying');
    q.text('تم');
    q.result({ result: 'تم' });
  };
  assert.equal((await s.p('POST', '/issues/fix', { ids: [issue.id], ...body })).status, 201);
  return until(async () => {
    const now = await s.issue(issue.id);
    return now.verified && now;
  }, 'نتيجة التحقق', 60_000);
}
const ready = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }), 'check.js': FILES['check.js'].replace("require('dep');\n", '') };

test('مشكلة من اختبار: ينعاد نفس الأمر، وما تنسد إلا إذا نجح', async () => {
  const s = await start({ files: { ...FILES, ...ready } });
  const still = await fixFromRun(s, () => {});
  assert.deepEqual([still.status, still.verified.ok, still.verified.how], ['open', false, 'run']);
  assert.match(still.verified.text, /نفس الخطأ/);
  assert.equal((await s.p('GET', '/issues')).body.issues.length, 1, 'التحقق ما يسجل مشاكل جديدة');

  const fixed = await fixFromRun(s, (cwd) => fs.writeFileSync(path.join(cwd, 'ok.txt'), 'yes'));
  assert.deepEqual([fixed.status, fixed.verified.ok, fixed.note], ['resolved', true, 'تصلحت']);
});

test('التصليح بنسخة معزولة: التحقق يصير بيها، مو بالمشروع', async () => {
  const s = await start({ files: { ...FILES, ...ready } });
  const fixed = await fixFromRun(s, (cwd) => fs.writeFileSync(path.join(cwd, 'ok.txt'), 'yes'), { isolated: true });
  assert.deepEqual([fixed.status, fixed.verified.ok, Boolean(fixed.verified.copy)], ['resolved', true, true]);
  assert.equal(fs.readFileSync(path.join(s.folder, 'ok.txt'), 'utf8'), 'no\n');
});

test('مشاكل من فحص: جلسة وحدة تقرا بس وتحكم على كل وحدة، واللي ما انحلت ترجع مفتوحة بالسبب', async () => {
  const s = await start();
  const ids = ['أولى', 'ثانية', 'ثالثة'].map((title) => s.studio.issues.report(s.pid, { title }, { type: 'check', id: 'x', by: 'bugs' }).issue.id);
  let verifier;
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    if (q.options.mcpServers.verify) {
      verifier = { q, text: textOf(message) };
      const verdict = toolOf(q, 'verify', 'verdict');
      await verdict({ id: ids[0], fixed: true, reason: 'السبب راح' });
      await verdict({ id: ids[1], fixed: false, reason: 'بعدها تصير' });
      assert.equal((await verdict({ id: 99, fixed: true, reason: '' })).isError, true);
      return q.result({ result: 'خلص' });
    }
    for (const id of ids) await toolOf(q, 'issues', 'resolve_issue')({ id, note: `صلّحت ${id}` });
    return q.result({ result: 'تم' });
  };
  const { body: work } = await s.p('POST', '/issues/fix', { ids, isolated: true });
  await until(async () => (await s.issue(ids[2])).verified, 'الأحكام');
  const all = await Promise.all(ids.map(s.issue));
  assert.deepEqual(all.map((i) => [i.status, i.verified.ok]), [['resolved', true], ['open', false], ['open', false]]);
  assert.equal(all[1].verified.text, 'بعدها تصير');
  assert.equal(s.sdk.queries.length, 2);

  const { options } = verifier.q;
  for (const tool of ['Edit', 'Write', 'Bash']) assert.ok(options.disallowedTools.includes(tool), tool);
  assert.deepEqual(Object.keys(options.mcpServers), ['verify']);
  assert.match(verifier.text, /أولى[\s\S]*صلّحت 1/);
  const [copy] = (await s.p('GET', '/copies')).body.copies;
  assert.equal(options.cwd, s.studio.copies.rootOf(s.pid, copy.id), 'يقرا النسخة اللي بيها التصليح');
  assert.deepEqual(copy.owners.map((o) => o.id), [work.id], 'جلسة التحقق مو صاحبة النسخة');
  assert.equal((await s.p('GET', '/checks')).body.runs[0].check, 'verify');
  assert.equal((await s.p('GET', '/chats')).body.some((c) => c.id === verifier.q.sessionId), false);
  assert.equal((await s.p('POST', '/checks', { checks: ['verify'] })).status, 400);
});

test('بدون تحقق: الإعداد مطفي، أو مشكلة ما وراها فحص. والمستخدم يكدر يطلبه بنفسه', async () => {
  const s = await start();
  const check = s.studio.issues.report(s.pid, { title: 'من فحص' }, { type: 'check', id: 'x', by: 'bugs' }).issue.id;
  const mine = s.studio.issues.report(s.pid, { title: 'كتبها المستخدم' }, { type: 'user' }).issue.id;
  assert.deepEqual((await s.p('PUT', '/issues/options', { verify: false })).body, { verify: false });
  assert.equal((await s.p('PUT', '/issues/options', {})).status, 400);
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    if (q.options.mcpServers.verify) await toolOf(q, 'verify', 'verdict')({ id: mine, fixed: false, reason: 'لا' });
    else for (const id of [check, mine]) await toolOf(q, 'issues', 'resolve_issue')({ id, note: 'x' });
    q.result({ result: 'تم' });
  };
  await s.p('POST', '/issues/fix', { ids: [check, mine] });
  await until(async () => (await s.issue(mine)).status === 'resolved', 'انسدت');
  assert.equal((await s.issue(check)).status, 'resolved');
  assert.equal(s.sdk.queries.length, 1);

  assert.equal((await s.p('POST', `/issues/${mine}/verify`)).body.status, 'verifying');
  await until(async () => (await s.issue(mine)).status === 'open', 'رجعت مفتوحة');
  assert.equal((await s.issue(mine)).verified.text, 'لا');
});

test('التحقق بطلب المستخدم: جلسته معروفة من أول لحظة، وتبدي حتى لو غيرها واقفة تنتظر موافقته', async () => {
  const s = await start();
  const ids = ['أولى', 'ثانية', 'ثالثة'].map((title) => s.studio.issues.report(s.pid, { title }, { type: 'user' }).issue.id);
  const open = [];
  s.sdk.onMessage = (message, q) => { // كلها تبدي وتبقى واقفة
    q.begin(message);
    open.push(q);
    assert.doesNotMatch(textOf(message), /كلام الـ Agent/, 'محد كتب ملاحظة');
    said++;
  };
  let said = 0;
  const asked = [];
  for (const id of ids) asked.push((await s.p('POST', `/issues/${id}/verify`)).body);
  await until(() => said === 3, 'الثلاثة بدن');
  const { runs } = (await s.p('GET', '/checks')).body;
  assert.deepEqual(asked.map((i) => i.checking), [...runs].reverse().map((r) => r.id));
  assert.deepEqual(runs.map((r) => r.status), ['running', 'running', 'running']);
  assert.equal((await s.p('POST', `/issues/${ids[0]}/verify`)).body.checking, asked[0].checking, 'ضغطة ثانية ما تفتح جلسة ثانية');

  // فحص من القائمة يبقى ينتظر دوره
  await s.p('POST', '/checks', { checks: ['bugs'] });
  assert.equal((await s.p('GET', '/checks')).body.runs[0].status, 'queued');

  const q = open.find((one) => one.options.sessionId === asked[2].checking);
  await toolOf(q, 'verify', 'verdict')({ id: ids[2], fixed: true, reason: 'السبب راح' });
  q.result({ result: 'خلص' });
  const done = await until(async () => {
    const now = await s.issue(ids[2]);
    return now.verified && now;
  }, 'الحكم');
  assert.deepEqual([done.status, done.checking, done.verified.run], ['resolved', null, asked[2].checking]);
  assert.equal((await s.p('PATCH', `/issues/${ids[0]}`, { status: 'ignored' })).body.checking, null);
});

test('المستخدم وقّف الشغل: ما تنفتح جلسة تحقق جديدة', async () => {
  const s = await start();
  const { id } = s.studio.issues.report(s.pid, { title: 'من فحص' }, { type: 'check', id: 'x', by: 'bugs' }).issue;
  let claimed;
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    claimed = await toolOf(q, 'issues', 'resolve_issue')({ id, note: 'x' });
  };
  const { body } = await s.p('POST', '/issues/fix', { ids: [id] });
  await until(() => claimed, 'قال انحلت');
  await s.p('POST', `/chats/${body.id}/stop`);
  await until(async () => (await s.issue(id)).status === 'open', 'رجعت مفتوحة');
  assert.equal(s.sdk.queries.length, 1);
});

test('تعديلات الفريق: كل اللي عدّله الأعضاء بترتيبه', async () => {
  const s = await start();
  s.sdk.onMessage = async (message, q) => {
    q.begin(message);
    if (q.options.mcpServers.team.tools.some((t) => t.name === 'add_member')) {
      await toolOf(q, 'team', 'add_member')({ name: 'سارة', role: 'تكتب' });
      await toolOf(q, 'team', 'add_tasks')({ tasks: [{ title: 'اكتب', details: 'x', owner: 'سارة' }] });
    } else {
      const file = path.join(s.folder, 'new.js');
      q.tool('t1', 'Write', { file_path: file, content: 'a\nb\n' });
      q.toolResult('t1', 'ok', { structured: { type: 'create', filePath: file, content: 'a\nb\n', structuredPatch: [] } });
    }
    q.text('تمام');
    q.result({ result: 'تمام' });
  };
  const { body } = await s.p('POST', '/teams', { goal: 'اكتب ملف' });
  const items = await until(async () => {
    const list = (await s.p('GET', `/teams/${body.id}/edits`)).body.items;
    return list.length && list;
  }, 'التعديل');
  assert.deepEqual(items.map((i) => [i.view.path, i.view.change, i.view.added]), [['new.js', 'create', 2]]);
  assert.equal((await s.p('GET', '/teams/nope/edits')).status, 404);
});
