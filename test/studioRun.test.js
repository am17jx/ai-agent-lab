// الاستوديو: تشغيل المشروع (عملية حقيقية صغيرة)، والمعاينة اللي تلتقط أخطاء المتصفح، والصرف من ملفات الجلسات
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { once } = require('events');
const { createIssues } = require('../lib/studio/issues');
const { createRunner } = require('../lib/studio/runner');
const { createPreviews } = require('../lib/studio/preview');
const { createLedger } = require('../lib/studio/ledger');
const { until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-run-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
// http مو fetch: الإنهاء الإجباري بعد fetch يطيّح Node على Windows
const send = (method, url, headers = {}, body = '') => new Promise((resolve, reject) => {
  http.request(url, { method, headers, agent: false }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString() }));
  }).on('error', reject).end(body);
});
const get = (url, headers) => send('GET', url, headers);
const code = (c) => (err) => err.code === c;

function make() {
  const folder = fs.mkdtempSync(path.join(tmp, 'app-'));
  const ops = [];
  const hub = { publish: (topic, op) => ops.push({ topic, op }) };
  const issues = createIssues({ home: path.join(folder, '.home'), hub });
  const trust = { needsTrust: false };
  const projects = { get: () => ({ id: 'p', path: folder }), trustState: () => trust };
  const runner = createRunner({ projects, issues, hub });
  const previews = createPreviews({ issues, hub });
  cleanups.push(() => {
    runner.kill();
    return previews.closeAll();
  });
  const script = (name, text) => fs.writeFileSync(path.join(folder, name), text);
  const ended = (id) => until(() => runner.snapshot('p', id).status !== 'running' && runner.snapshot('p', id), 'نهاية الأمر', 8000);
  return { folder, ops, issues, trust, runner, previews, script, ended };
}

test('أمر يشتغل: مخرجاته حية، والعنوان ينلكى، والخطأ ينزل بالمشاكل بمكانه، والإيقاف يقتل كل اللي فتحه', async () => {
  const w = make();
  w.script('server.js', `
    const http = require('http');
    const s = http.createServer((q, r) => r.end('hi')).listen(0, '127.0.0.1', () => {
      console.log('Local: http://localhost:' + s.address().port + '/');
      console.log('PORT=' + process.env.PORT);
      setTimeout(() => console.error(new TypeError('boom').stack), 20);
    });`);
  process.env.PORT = '9999';
  const run = w.runner.start('p', { command: 'node server.js' });
  delete process.env.PORT;
  assert.throws(() => w.runner.start('p', { command: 'node server.js' }), code('NOT_READY'));
  const snap = await until(() => {
    const s = w.runner.snapshot('p', run.id);
    return s.urls.length && s.issues.length && s;
  }, 'العنوان والخطأ', 8000);
  assert.ok(snap.lines.some((l) => l.t === 'PORT=undefined'), 'منفذ البرنامج نفسه ما ينتقل للمشروع');
  const issue = w.issues.get('p', snap.issues[0]);
  assert.deepEqual([issue.title, issue.kind, issue.file, issue.line, issue.source.type], ['TypeError: boom', 'runtime', 'server.js', 6, 'run']);
  assert.ok(w.ops.some((o) => o.op.op === 'lines'));

  const url = snap.urls[0];
  assert.equal((await get(url)).text, 'hi');
  w.runner.stop('p', run.id);
  assert.equal((await w.ended(run.id)).status, 'stopped');
  await assert.rejects(get(url), 'السيرفر نفسه لازم يوقف، مو بس النافذة اللي فتحته');
  assert.equal(w.issues.list('p').length, 1, 'الإيقاف مو مشكلة');
});

test('اختبار نجح: الأخطاء المطبوعة بيه ما تنحسب. وإذا فشل تنحسب. وأمر وقف بصمت: آخر مخرجاته هي الدليل', async () => {
  const w = make();
  w.script('package.json', JSON.stringify({ scripts: { test: 'node t.js' } }));
  w.script('t.js', "console.error(new Error('متوقع').stack); process.exitCode = Number(require('fs').existsSync('fail'))");
  const [cmd] = w.runner.commands('p');
  const good = w.runner.start('p', { id: cmd.id });
  assert.equal((await w.ended(good.id)).status, 'done');
  assert.equal(w.issues.list('p').length, 0);
  w.script('fail', '');
  const failed = await w.ended(w.runner.start('p', { id: cmd.id }).id);
  assert.deepEqual([failed.status, failed.code], ['failed', 1]);
  assert.deepEqual(w.issues.list('p').map((i) => [i.kind, i.title]), [['tests', 'Error: متوقع']]);

  w.script('quiet.js', "console.log('آخر كلمة'); process.exit(3)");
  await w.ended(w.runner.start('p', { command: 'node quiet.js' }).id);
  const [last] = w.issues.list('p');
  assert.match(last.title, /node quiet\.js وقف برمز 3/);
  assert.match(last.details, /آخر كلمة/);
});

test('التشغيل: الغلط ينرفض، وخارج المشروع ممنوع، والمشروع اللي ما انوافق عليه ما يشتغل', () => {
  const w = make();
  for (const bad of [{}, { command: 'a\nb' }, { id: 'nope' }]) assert.throws(() => w.runner.start('p', bad), code('INVALID_INPUT'));
  assert.throws(() => w.runner.start('p', { command: 'node -v', cwd: '../..' }));
  assert.throws(() => w.runner.snapshot('p', 'x'), code('RUN_NOT_FOUND'));
  w.trust.needsTrust = true;
  assert.throws(() => w.runner.start('p', { command: 'node -v' }), code('NEEDS_TRUST'));
});

test('المعاينة: الصفحة ينضاف إلها الملتقط حتى لو مضغوطة، والباقي يمر مثل ما هو، وأخطاء المتصفح والسيرفر تنزل بالمشاكل', async () => {
  const w = make();
  const page = '<!doctype html><html><head lang="ar"><title>متجر</title></head><body></body></html>';
  const app = http.createServer((req, res) => {
    if (req.url === '/zip') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' }).end(zlib.gzipSync(page));
    if (req.url.startsWith('/api/fail?')) return res.writeHead(500, { 'content-type': 'application/json' }).end('{}');
    if (req.url === '/go') return res.writeHead(302, { location: `http://localhost:${app.address().port}/zip` }).end();
    if (req.url === '/data') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ host: req.headers.host, html: '<head>' }));
    return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page);
  }).listen(0, '127.0.0.1');
  await once(app, 'listening');
  cleanups.push(() => app.close());
  const target = `http://localhost:${app.address().port}/`;
  const { url } = await w.previews.start('p', target);
  assert.equal((await w.previews.start('p', target)).url, url, 'نفس العنوان: نفس المعاينة');
  const html = { accept: 'text/html' };

  for (const p of ['', 'zip']) {
    const r = await get(url + p, html);
    assert.match(r.text, /<head lang="ar"><script src="\/__agent-lab\/capture\.js"><\/script><title>متجر/, p);
  }
  assert.deepEqual(JSON.parse((await get(`${url}data`)).text), { host: `localhost:${app.address().port}`, html: '<head>' });
  assert.equal((await get(`${url}go`, html)).headers.location, `${url}zip`, 'التحويل يبقى داخل المعاينة');
  assert.match((await get(`${url}__agent-lab/capture.js`)).text, /unhandledrejection/);
  assert.equal((await get(url, { host: 'evil.test' })).status, 403);

  await get(`${url}api/fail?token=secret`);
  const report = (body, headers = {}) => send('POST', `${url}__agent-lab/report`, headers, JSON.stringify(body));
  assert.equal((await report({ kind: 'error', title: 'TypeError: x', details: 'stack', page: '/cart', file: `${url}src/Cart.tsx?t=1`, line: 9 })).status, 204);
  await report({ kind: 'console', title: 'ResizeObserver loop limit exceeded' });
  assert.equal((await report({ title: 'x' }, { 'sec-fetch-site': 'cross-site' })).status, 403);
  const list = await until(() => w.issues.list('p').length === 2 && w.issues.list('p'), 'المشكلتين');
  assert.deepEqual(list.map((i) => [i.title, i.file, i.line, i.source.type]).sort(), [['GET /api/fail رجع 500', '', null, 'browser'], ['TypeError: x', 'src/Cart.tsx', 9, 'browser']]);

  await w.previews.stop('p', target);
  assert.deepEqual(await w.previews.list('p'), []);
  await assert.rejects(get(url));
  for (const bad of ['http://example.com', 'file:///x', 'nope', '']) await assert.rejects(w.previews.start('p', bad), code('INVALID_INPUT'), bad);
});

test('الصرف: كل رد ينحسب مرة، وبيومه وموديله ومكانه، والجديد ينضاف بدون قراءة من الأول', async () => {
  const claudeHome = fs.mkdtempSync(path.join(tmp, 'claude-'));
  const folder = path.join(tmp, 'My App_1');
  fs.mkdirSync(folder);
  const dir = path.join(claudeHome, 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(path.join(dir, 's1', 'subagents'), { recursive: true });
  const now = new Date(2026, 5, 10, 15).getTime();
  const DAY = 86_400_000;
  const line = (id, usage, { at = now, model = 'claude-opus-5-5', entrypoint = 'sdk-ts', cwd = folder } = {}) => `${JSON.stringify({ type: 'assistant', timestamp: new Date(at).toISOString(), cwd, entrypoint, message: { id, model, usage: { input_tokens: usage[0], output_tokens: usage[1], cache_creation_input_tokens: usage[2], cache_read_input_tokens: usage[3] }, content: [] } })}\n`;
  const put = (name, text) => fs.appendFileSync(path.join(dir, name), text);
  put('s1.jsonl', line('a', [1, 1, 10, 100]) + line('a', [1, 5, 10, 100]) + line('b', [2, 2, 0, 0], { at: now - DAY }) + line('old', [900, 900, 0, 0], { at: now - 60 * DAY }) + 'مو json\n');
  put(path.join('s1', 'subagents', 'agent-x.jsonl'), line('c', [3, 3, 0, 0], { model: 'claude-haiku-5-5' }));
  put('s2.jsonl', line('a', [1, 5, 10, 100]) + line('d', [4, 4, 0, 0])); // نسخة من s1 وبعدها رد جديد
  put('s3.jsonl', line('e', [5, 5, 0, 0], { entrypoint: 'cli' }));
  put('other.jsonl', line('z', [777, 0, 0, 0], { cwd: path.join(tmp, 'My-App-1') })); // مجلد ثاني بنفس الاسم
  const ledger = createLedger({
    projects: { get: () => ({ id: 'p', path: folder }) }, claudeHome, now: () => now,
    about: () => new Map([['s2', { kind: 'team', team: 't1', title: 'فريق', role: 'security' }]]),
    titles: async () => new Map([['s1', 'محادثة']]),
  });
  const r = await ledger.report('p', { days: 7 });
  assert.equal(r.days.length, 7);
  assert.deepEqual(r.total, { input: 15, output: 19, cacheWrite: 10, cacheRead: 100 });
  assert.deepEqual(r.today, { input: 13, output: 17, cacheWrite: 10, cacheRead: 100 });
  assert.deepEqual(r.days.at(-2), { day: '2026-06-09', input: 2, output: 2, cacheWrite: 0, cacheRead: 0 });
  assert.deepEqual(Object.fromEntries(r.places.map((p) => [p.place, p.input + p.output + p.cacheWrite])), { chat: 26, outside: 10, team: 8 });
  assert.deepEqual(r.models.map((m) => m.model), ['claude-opus-5-5', 'claude-haiku-5-5']);
  assert.deepEqual(r.roles.map((x) => x.role), ['security']);
  assert.deepEqual(r.sessions.map((s) => [s.id, s.kind, s.title]), [['s1', 'chat', 'محادثة'], ['s3', 'outside', ''], ['t1', 'team', 'فريق']]);

  put('s3.jsonl', line('f', [100, 0, 0, 0]).slice(0, 40)); // سطر بعده ينكتب
  assert.equal((await ledger.report('p', { days: 7 })).total.input, 15);
  put('s3.jsonl', line('f', [100, 0, 0, 0]).slice(40));
  assert.equal((await ledger.report('p', { days: 7 })).total.input, 115);
  assert.equal((await ledger.report('p', { days: 90 })).total.input, 1015);
});

test('المعاينة بمنافذ محددة (كونتينر): تعبر المشغول، وتقول إذا خلصت، والتوقيف يرجّع المنفذ', async () => {
  const w = make();
  const app = http.createServer((req, res) => res.end('ok')).listen(0, '127.0.0.1');
  const spare = http.createServer().listen(0, '127.0.0.1');
  await Promise.all([once(app, 'listening'), once(spare, 'listening')]);
  cleanups.push(() => app.close());
  const [busy, free] = [app.address().port, spare.address().port];
  spare.close();
  await once(spare, 'close');
  const previews = createPreviews({ issues: w.issues, hub: { publish() {} }, ports: [busy, free] });
  cleanups.push(() => previews.closeAll());
  const target = `http://localhost:${busy}/`;
  assert.equal((await previews.start('p', target)).url, `http://localhost:${free}/`);
  assert.equal((await get(`http://localhost:${free}/`)).text, 'ok');
  await assert.rejects(previews.start('p', `http://127.0.0.1:${busy}/`), code('NOT_READY'));
  await previews.stop('p', target);
  assert.equal((await previews.start('p', `http://127.0.0.1:${busy}/`)).url, `http://localhost:${free}/`);
});
