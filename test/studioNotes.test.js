// الاستوديو: ملاحظات ومهام كل مشروع
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { createNotes } = require('../lib/studio/notes');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { createFakeSdk } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-notes-')));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const P = 'p1';
const code = (c) => (err) => err.code === c;
function make(home = fs.mkdtempSync(path.join(tmp, 'h-'))) {
  const published = [];
  let t = 1000;
  const notes = createNotes({ home, hub: { publish: (topic, op) => published.push([topic, op]) }, now: () => (t += 1) });
  return { notes, published, home };
}

test('ملاحظة ومهمة: تنضاف، تتعدّل، المهمة تخلص وترجع، وتنحذف', () => {
  const { notes, published } = make();
  const note = notes.add(P, { kind: 'note', text: '  فكرة: صفحة إعدادات  ' });
  const task = notes.add(P, { kind: 'task', text: 'أضيف زر تصدير' });
  assert.deepEqual([note.id, note.kind, note.text, note.done], [1, 'note', 'فكرة: صفحة إعدادات', false]);
  assert.deepEqual([task.id, task.kind], [2, 'task']);
  assert.deepEqual(published[0], ['app', { op: 'notes', projectId: P }]);
  assert.deepEqual(notes.counts(P), { tasks: 1, notes: 1 });

  notes.update(P, 2, { done: true });
  assert.equal(notes.get(P, 2).done, true);
  assert.ok(notes.get(P, 2).doneAt);
  assert.deepEqual(notes.counts(P), { tasks: 0, notes: 1 }, 'المهمة الخالصة ما تنحسب');
  notes.update(P, 2, { done: false, text: 'أضيف زر تصدير CSV' });
  assert.deepEqual([notes.get(P, 2).done, notes.get(P, 2).doneAt, notes.get(P, 2).text], [false, null, 'أضيف زر تصدير CSV']);

  notes.remove(P, 1);
  assert.deepEqual(notes.list(P).map((n) => n.id), [2]);
  assert.throws(() => notes.get(P, 1), code('NOTE_NOT_FOUND'));
});

test('المدخلات الغلط ترجع خطأ واضح', () => {
  const { notes } = make();
  assert.throws(() => notes.add(P, { kind: 'task', text: '   ' }), code('INVALID_INPUT'));
  assert.throws(() => notes.add(P, { kind: 'todo', text: 'x' }), code('INVALID_INPUT'));
  const n = notes.add(P, { text: 'بدون نوع تصير ملاحظة' });
  assert.equal(n.kind, 'note');
  assert.throws(() => notes.update(P, n.id, { text: '' }), code('INVALID_INPUT'));
  assert.throws(() => notes.update(P, n.id, { done: 'yes' }), code('INVALID_INPUT'));
});

test('تنحفظ بملف، وترجع بعد ما البرنامج ينطفي ويشتغل', () => {
  const first = make();
  first.notes.add(P, { kind: 'task', text: 'تبقى بعد الإطفاء' });
  first.notes.close();
  assert.ok(fs.existsSync(path.join(first.home, 'notes', `${P}.json`)));
  const again = make(first.home);
  assert.deepEqual(again.notes.list(P).map((n) => n.text), ['تبقى بعد الإطفاء']);
  assert.equal(again.notes.add(P, { text: 'التالية' }).id, 2, 'الترقيم يكمل');
});

test('الطرق: مشروع بالقائمة يقرا ويكتب، والمو موجود 404', async () => {
  const sdk = createFakeSdk();
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  const studio = createStudio({ home: fs.mkdtempSync(path.join(tmp, 'home-')), copiesHome: fs.mkdtempSync(path.join(tmp, 'copies-')), loadSdk: async () => sdk, userHome, claudeConfigDir: userHome, idleMs: 0 });
  const server = createApp({ studio, log() {} }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    await studio.closeAll();
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address();
  const api = (method, url, body) => new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, method, path: `/api/studio${url}`, headers: { ...(method !== 'GET' && { 'x-agent-lab': '1' }), ...(data !== undefined && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }) } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(data);
  });

  const project = (await api('POST', '/projects', { path: fs.mkdtempSync(path.join(tmp, 'app-')) })).body;
  const at = `/projects/${project.id}/notes`;
  assert.deepEqual((await api('GET', at)).body, { notes: [], counts: { tasks: 0, notes: 0 } });
  const made = await api('POST', at, { kind: 'task', text: 'أسوي صفحة دخول' });
  assert.equal(made.status, 201);
  assert.equal((await api('PATCH', `${at}/${made.body.id}`, { done: true })).body.done, true);
  assert.equal((await api('GET', at)).body.notes.length, 1);
  assert.equal((await api('DELETE', `${at}/${made.body.id}`)).status, 200);
  assert.deepEqual((await api('GET', at)).body.notes, []);
  assert.equal((await api('POST', at, { kind: 'task', text: '' })).status, 400);
  assert.equal((await api('GET', '/projects/nope/notes')).status, 404);
});
