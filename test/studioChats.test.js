// الاستوديو: قائمة المحادثات، وقناة التحديث (SSE)
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const { Hub } = require('../lib/studio/hub');
const { chatTopic } = require('../lib/studio/chats');
const { until } = require('./helpers/fakeSdk');
const { makeWorld, cleanup } = require('./helpers/studioWorld');

after(cleanup);

const code = (c) => (err) => err.code === c;
const answer = (m, q) => q.reply(m, 'تم');
const idle = (chat) => until(() => chat.state.status === 'idle', 'المحادثة تصير فاضية');

test('محادثة جديدة: ما ينحفظ شي لحد أول رسالة، وبعدها تبين بالقائمة بعنوانها', async () => {
  const { chats, project, sdk } = makeWorld();
  sdk.onMessage = answer;
  const chat = chats.create(project.id);
  assert.deepEqual(await chats.list(project.id), []);
  await chats.send(project.id, chat.id, { text: 'مرحبا' });
  await idle(chat);
  const [listed] = await chats.list(project.id);
  assert.deepEqual([listed.id, listed.title, listed.status], [chat.id, 'عنوان تلقائي', 'idle']);
});

test('كتب المستخدم وما أرسل: العملية تشتغل مقدمًا، والمحادثة ما تبين بالقائمة', async () => {
  const { chats, project } = makeWorld();
  const chat = chats.create(project.id);
  await chats.warm(project.id, chat.id);
  assert.ok(chat.run);
  assert.deepEqual(await chats.list(project.id), []);
});

test('القائمة: محادثات هذا المجلد بس، والمؤرشفة ما تنعرض، والشغالة تبين حالتها قبل ما تنحفظ', async () => {
  const { chats, project, sdk, folder } = makeWorld();
  const session = (extra) => {
    const sessionId = crypto.randomUUID();
    sdk.sessions.set(sessionId, { sessionId, cwd: folder, summary: 's', lastModified: 1, messages: [], ...extra });
    return sessionId;
  };
  const mine = session({ customTitle: 'عنواني', gitBranch: 'dev' });
  session({ archived: true });
  sdk.listSessions = async () => [...sdk.sessions.values(), { sessionId: crypto.randomUUID(), cwd: `${folder}-other`, summary: 'غيره', lastModified: 2 }];
  assert.deepEqual((await chats.list(project.id)).map((c) => [c.id, c.title, c.branch, c.status]), [[mine, 'عنواني', 'dev', 'idle']]);

  sdk.onMessage = null;
  const busy = chats.create(project.id);
  sdk.sessions.set = () => sdk.sessions; // الجلسة بعدها ما انكتبت بالقرص
  await chats.send(project.id, busy.id, { text: 'شغل طويل' });
  const [first] = await chats.list(project.id);
  assert.deepEqual([first.id, first.title, first.status], [busy.id, 'شغل طويل', 'running']);
  assert.deepEqual(chats.active().map((c) => c.id), [busy.id]);
});

test('محادثة خلصت وما أحد يتابعها تتعلّم «جديدة» لحد ما تنفتح', async () => {
  const { chats, project, sdk, published } = makeWorld();
  sdk.onMessage = answer;
  const chat = chats.create(project.id);
  await chats.send(project.id, chat.id, { text: 'x' });
  await idle(chat);
  assert.equal((await chats.list(project.id))[0].unread, true);
  assert.equal(published.findLast((p) => p.topic === 'app' && p.op.op === 'chat').op.chat.unread, true);
  chats.seen(chat.id);
  assert.equal((await chats.list(project.id))[0].unread, false);
});

test('آخر إعدادات تصير بداية المحادثة الجاية، إلا «بدون أسئلة»', async () => {
  const { chats, project, sdk } = makeWorld();
  sdk.onMessage = answer;
  const first = chats.create(project.id, { model: 'sonnet', effort: 'high', mode: 'acceptEdits' });
  await chats.send(project.id, first.id, { text: 'x' });
  assert.deepEqual(chats.create(project.id).state.settings, { model: 'sonnet', effort: 'high', mode: 'acceptEdits', connectors: true, budget: null });
  const risky = chats.create(project.id, { mode: 'bypassPermissions' });
  await chats.send(project.id, risky.id, { text: 'x' });
  assert.equal(chats.create(project.id).state.settings.mode, 'default');
  assert.throws(() => chats.create(project.id, { mode: 'nope' }), code('INVALID_INPUT'));
});

test('تغيير العنوان والحذف والتفرع', async () => {
  const { chats, project, sdk } = makeWorld();
  sdk.onMessage = answer;
  const chat = chats.create(project.id);
  await assert.rejects(chats.rename(project.id, chat.id, 'x'), code('NOT_READY'));
  await chats.send(project.id, chat.id, { text: 'x' });
  await idle(chat);
  await chats.rename(project.id, chat.id, '  عنوان جديد ');
  assert.equal((await chats.list(project.id))[0].title, 'عنوان جديد');
  await assert.rejects(chats.rename(project.id, chat.id, ' '), code('INVALID_INPUT'));
  const copy = await chats.fork(project.id, chat.id);
  assert.deepEqual(sdk.sessions.get(copy).forkOptions, { dir: project.path, title: 'عنوان جديد (نسخة)' });
  assert.equal((await chats.list(project.id)).length, 2);

  sdk.onMessage = null;
  await chats.send(project.id, chat.id, { text: 'y' });
  await assert.rejects(chats.remove(project.id, chat.id), code('NOT_READY'));
  await chat.stop();
  await chats.remove(project.id, chat.id);
  assert.equal(sdk.sessions.has(chat.id), false);
  assert.deepEqual((await chats.list(project.id)).map((c) => c.id), [copy]);
});

test('تفرّع قبل رسالة: النسخة توقف باللي قبلها، وقبل أول رسالة ما في شي ينسخ', async () => {
  const { chats, project, sdk } = makeWorld();
  sdk.onMessage = answer;
  const chat = chats.create(project.id);
  await chats.send(project.id, chat.id, { text: 'x' });
  await idle(chat);
  sdk.sessions.get(chat.id).messages = ['u1', 'a1', 'u2', 'a2'].map((uuid) => ({ uuid, type: uuid[0] === 'u' ? 'user' : 'assistant', message: { content: uuid } }));
  const copy = await chats.fork(project.id, chat.id, 'u2');
  assert.equal(sdk.sessions.get(copy).forkOptions.upToMessageId, 'a1');
  assert.equal(await chats.fork(project.id, chat.id, 'u1'), null);
  await assert.rejects(chats.fork(project.id, chat.id, 'nope'), code('INVALID_INPUT'));
});

test('رقم غلط أو محادثة مشروع ثاني: مو موجودة', async () => {
  const { chats, project, projects, folder } = makeWorld();
  const other = projects.open(require('path').dirname(folder));
  const chat = chats.create(project.id);
  await assert.rejects(chats.get(project.id, '../../x'), code('CHAT_NOT_FOUND'));
  await assert.rejects(chats.get(other.id, chat.id), code('CHAT_NOT_FOUND'));
  await assert.rejects(chats.get('f'.repeat(16), chat.id), code('PROJECT_NOT_FOUND'));
});

test('عدد العمليات محدود: الفاضية الأقدم تنسد، والشغالة ما تنلمس', async () => {
  const { chats, project, sdk } = makeWorld();
  sdk.onMessage = answer;
  const list = [];
  for (let i = 0; i < 6; i++) {
    const chat = chats.create(project.id);
    list.push(chat);
    if (i === 0) sdk.onMessage = null; // الأولى تبقى شغالة
    await chats.send(project.id, chat.id, { text: 'x' });
    sdk.onMessage = answer;
    if (i) await idle(chat);
    await new Promise((r) => setTimeout(r, 3));
  }
  const extra = chats.create(project.id);
  await chats.send(project.id, extra.id, { text: 'x' });
  assert.deepEqual(list.map((c) => Boolean(c.run)), [true, false, true, true, true, true]);
  // المحادثة اللي انسدت عمليتها تكمل عادي
  await chats.send(project.id, list[1].id, { text: 'y' });
  assert.equal(sdk.queries.at(-1).options.resume, list[1].id);
});

// ---- قناة التحديث ----
function listen(hub, snapshots) {
  const server = http.createServer((req, res) => hub.connect(req, res, snapshots));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const events = [];
    const req = http.get({ port: server.address().port, host: '127.0.0.1' }, (res) => {
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        const parts = buffer.split('\n\n');
        buffer = parts.pop();
        for (const p of parts) if (p.startsWith('data: ')) events.push(JSON.parse(p.slice(6)));
      });
      resolve({ events, type: res.headers['content-type'], close: () => { req.destroy(); server.close(); } });
    });
    req.on('error', () => {});
  }));
}

test('القناة: لقطة أول شي، وبعدها تغييرات مواضيعها بس ومدموجة، والإغلاق يشيل المستمع', async () => {
  const hub = new Hub({ flushMs: 5 });
  hub.publish('a', { op: 'remove', id: 'قبل الاتصال' });
  const client = await listen(hub, [{ topic: 'a', snapshot: { items: [1] } }]);
  await until(() => client.events.length === 1);
  assert.match(client.type, /text\/event-stream/);
  assert.ok(hub.hasListeners('a') && !hub.hasListeners('b'));
  hub.publish('b', { op: 'remove', id: 'x' });
  hub.publish('a', { op: 'append', id: '1', field: 'text', text: 'مر' });
  hub.publish('a', { op: 'append', id: '1', field: 'text', text: 'حبا' });
  hub.publish('a', { op: 'files', projectId: 'p' });
  hub.publish('a', { op: 'files', projectId: 'p' });
  await until(() => client.events.length === 2);
  assert.deepEqual(client.events, [
    { topic: 'a', snapshot: { items: [1] } },
    { topic: 'a', ops: [{ op: 'append', id: '1', field: 'text', text: 'مرحبا' }, { op: 'files', projectId: 'p' }] },
  ]);
  client.close();
  await until(() => !hub.hasListeners('a'), 'المستمع انشال');
});

test('واحد يتصل بنص الكتابة: اللقطة والتغييرات بعدها تطلع نفس النتيجة', async () => {
  const { chats, project, sdk, hub } = makeWorld();
  const chat = chats.create(project.id);
  const topic = chatTopic(project.id, chat.id);
  const early = await listen(hub, [{ topic, snapshot: chat.snapshot() }]);
  await until(() => early.events.length === 1);
  await chats.send(project.id, chat.id, { text: 'x' });
  const q = sdk.queries[0];
  const stream = (event) => q.emit({ type: 'stream_event', event });
  q.replay(q.received[0] ?? (await until(() => q.received[0])));
  stream({ type: 'message_start', message: { id: 'm1' } });
  stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'أول ' } });
  await until(() => chat.transcript.items.get('m1:0')?.text === 'أول ');
  const late = await listen(hub, [{ topic, snapshot: chat.snapshot() }]);
  await until(() => late.events.length === 1);
  stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ثاني' } });
  q.result();
  await idle(chat);

  const replay = (events) => {
    const items = new Map();
    for (const e of events) {
      for (const item of e.snapshot?.items ?? []) items.set(item.id, item);
      for (const op of e.ops ?? []) {
        if (op.op === 'put') items.set(op.item.id, op.item);
        if (op.op === 'append') items.set(op.id, { ...items.get(op.id), [op.field]: items.get(op.id)[op.field] + op.text });
        if (op.op === 'remove') items.delete(op.id);
      }
    }
    return items.get('m1:0')?.text;
  };
  await until(() => replay(late.events) === 'أول ثاني' && replay(early.events) === 'أول ثاني', 'النتيجة نفسها للاثنين');
  early.close();
  late.close();
});
