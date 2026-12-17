// الكلام لنص: تجهيز الصوت، ودورة حياة عملية النموذج (بعملية وهمية، بدون تنزيل)
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { createSpeech } = require('../lib/studio/speech');
const { RATE, segments, cleanText } = require('../lib/studio/speechAudio');
const { createFakeSdk, until } = require('./helpers/fakeSdk');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-speech-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const tone = (seconds, level = 8000) => Int16Array.from({ length: Math.round(seconds * RATE) }, (_, i) => level * Math.sin(i / 5));
const join = (...parts) => {
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) out.set(p, at), at += p.length;
  return out;
};
const bytes = (samples) => Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);

// عملية وهمية. answer: نص أو خطأ لكل مقطع. fails: أجهزة ما تشتغل عليها
function fakeStart({ answer = () => 'هلا', fails = [] } = {}) {
  const opened = [];
  const start = (options) => {
    const child = new EventEmitter();
    child.options = options;
    child.heard = [];
    child.send = (message, done) => {
      child.heard.push(message);
      done?.(null);
      setImmediate(async () => {
        const text = await answer(message, child);
        if (text !== undefined) child.emit('message', { op: 'text', id: message.id, text });
      });
    };
    child.kill = () => {
      if (child.killed) return;
      child.killed = true;
      setImmediate(() => child.emit('exit', null));
    };
    opened.push(child);
    setImmediate(() => child.emit('message', fails.includes(options.device) ? { op: 'failed', error: 'no gpu' } : { op: 'ready' }));
    return child;
  };
  return { start, opened };
}

async function installed(options = {}) {
  const fake = fakeStart(options);
  const speech = createSpeech({ home: fs.mkdtempSync(path.join(tmp, 'home-')), start: fake.start, hasLibrary: () => true, ...options.speech });
  speech.install();
  await until(() => speech.status().state === 'ready', 'نزل');
  return { speech, opened: fake.opened };
}

test('الصوت الطويل ينقسم عند السكتة، وما تضيع منه عينة', () => {
  const samples = join(tone(22), new Int16Array(RATE / 2), tone(20));
  const parts = segments(samples);
  assert.equal(parts.length, 2);
  assert.equal(parts[0].length + parts[1].length, samples.length);
  const cut = parts[0].length / RATE;
  assert.ok(cut >= 22 && cut <= 22.5, `القطع عند ${cut}`);
  assert.ok(segments(tone(100)).every((p) => p.length <= 28 * RATE));
});

test('السكوت وضوضاء الغرفة ما يوصلون للنموذج', () => {
  assert.deepEqual(segments(new Int16Array(RATE * 3)), []);
  assert.deepEqual(segments(tone(3, 150)), []);
  assert.deepEqual(segments(join(new Int16Array(RATE), tone(0.05), new Int16Array(RATE))), []);
  assert.equal(segments(join(new Int16Array(RATE), tone(0.5, 1500), new Int16Array(RATE))).length, 1);
});

test('الجمل اللي يخترعها النموذج تنشال إذا كانت كل النص بس', () => {
  for (const text of [' ترجمة نانسي قنقر', 'اشتركوا في القناة!', 'شكراً للمشاهدة.', 'Thanks for watching!']) assert.equal(cleanText(text), '', text);
  assert.equal(cleanText('  ضيف زر\n اشتركوا في القناة بالصفحة '), 'ضيف زر اشتركوا في القناة بالصفحة');
  assert.equal(cleanText('شكرا'), 'شكرا');
});

test('التنزيل: المكتبة أول، وبعدها النموذج، والكلام يروح لعملية بدون إذن إنترنت', async () => {
  const fake = fakeStart();
  let library = false;
  let finish;
  const speech = createSpeech({ home: path.join(tmp, 'fresh'), start: fake.start, hasLibrary: () => library, install: () => new Promise((resolve) => { finish = () => { library = true; resolve(); }; }) });
  assert.equal(speech.status().state, 'missing');
  await assert.rejects(speech.transcribe(bytes(tone(1)), 'ar'), { code: 'NOT_READY' });
  speech.install();
  speech.install(); // ضغطتين
  assert.deepEqual([speech.status().state, speech.status().progress.step], ['installing', 'library']);
  finish();
  await until(() => speech.status().state === 'ready', 'نزل');
  assert.equal(await speech.transcribe(bytes(tone(1)), 'ar'), 'هلا');
  assert.deepEqual(fake.opened.map((c) => c.options.download), [true, false]);
  assert.equal(fake.opened[0].killed, true);
  assert.equal(fake.opened[1].heard[0].language, 'arabic');
  speech.kill();
});

test('التنزيل انقطع: السبب يبين، والمحاولة الثانية تشتغل', async () => {
  let online = false;
  let library = false;
  const speech = createSpeech({ home: path.join(tmp, 'offline'), start: fakeStart().start, hasLibrary: () => library, install: async () => { if (!online) throw new Error('ENOTFOUND'); library = true; } });
  speech.install();
  await until(() => speech.status().error, 'فشل');
  assert.deepEqual([speech.status().state, speech.status().error], ['missing', 'ENOTFOUND']);
  online = true;
  speech.install();
  await until(() => speech.status().state === 'ready', 'نزل');
  assert.equal(speech.status().error, null);
});

test('كرت الشاشة ما يشتغل: ينتقل للمعالج لوحده', async () => {
  const { speech, opened } = await installed({ fails: ['webgpu'] });
  assert.deepEqual(opened.map((c) => c.options.device), ['webgpu', 'cpu', 'cpu']);
  assert.equal(speech.status().slow, true);
  assert.equal(await speech.transcribe(bytes(tone(1)), 'en'), 'هلا');
  speech.kill();
});

test('نزل بس ما يشتغل بدون إنترنت: ما نكول جاهز', async () => {
  const fake = fakeStart();
  const start = (options) => {
    if (options.download) return fake.start(options);
    const child = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => child.emit('message', { op: 'failed', error: 'ملف ناقص' }));
    return child;
  };
  const speech = createSpeech({ home: path.join(tmp, 'broken'), start, hasLibrary: () => true });
  speech.install();
  await until(() => speech.status().error, 'فشل');
  assert.deepEqual([speech.status().state, speech.status().error], ['missing', 'ملف ناقص']);
});

test('مقاطع التسجيل ترجع بترتيبها، والعملية تنسد بعد فترة بدون استخدام', async () => {
  let n = 0;
  const { speech, opened } = await installed({ answer: () => `جزء${++n}`, speech: { idleMs: 20 } });
  assert.equal(await speech.transcribe(bytes(join(tone(22), new Int16Array(RATE), tone(20))), 'ar'), 'جزء1 جزء2');
  await until(() => opened.at(-1).killed, 'انسدت');
  assert.equal(await speech.transcribe(bytes(tone(1)), 'ar'), 'جزء3');
  speech.kill();
});

test('العملية طاحت بنص الشغل: خطأ مفهوم، واللي بعده يفتح وحدة جديدة', async () => {
  let crash = true;
  const { speech } = await installed({ answer: (_, child) => { if (!crash) return 'رجع'; crash = false; child.emit('exit', 134); return undefined; } });
  await assert.rejects(speech.transcribe(bytes(tone(1)), 'ar'), { code: 'SPEECH_FAILED' });
  assert.equal(await speech.transcribe(bytes(tone(1)), 'ar'), 'رجع');
  speech.kill();
});

test('المسارات: الصوت يوصل كما هو، والمدخلات الغلط تنرفض', async () => {
  const { speech, opened } = await installed();
  const studio = createStudio({ home: fs.mkdtempSync(path.join(tmp, 's-')), copiesHome: path.join(tmp, 'copies'), loadSdk: async () => createFakeSdk(), userHome: tmp, claudeConfigDir: tmp, speech });
  const server = createApp({ studio }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/studio/speech`;
  const post = async (url, body, headers = { 'x-agent-lab': '1', 'content-type': 'application/octet-stream' }) => {
    const res = await fetch(base + url, { method: 'POST', headers, body });
    return { status: res.status, body: await res.json() };
  };
  try {
    assert.equal((await (await fetch(base)).json()).state, 'ready');
    const audio = bytes(tone(1));
    assert.deepEqual(await post('?language=ar', audio), { status: 200, body: { text: 'هلا' } });
    assert.deepEqual(Buffer.from(opened.at(-1).heard[0].pcm), audio);
    assert.deepEqual((await post('?language=ar', bytes(new Int16Array(RATE)))).body, { text: '' });
    assert.equal((await post('?language=xx', audio)).status, 400);
    assert.equal((await post('?language=ar', Buffer.alloc(3))).status, 400);
    assert.equal((await post('?language=ar', undefined)).status, 400);
    assert.equal((await post('?language=ar', Buffer.alloc(11_000_000))).status, 413);
    assert.equal((await post('?language=ar', audio, { 'content-type': 'application/octet-stream' })).status, 403);
  } finally {
    await studio.closeAll();
    server.closeAllConnections();
    server.close();
  }
  assert.equal(opened.at(-1).killed, true);
});
