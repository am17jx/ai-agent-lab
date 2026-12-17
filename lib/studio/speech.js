// الكلام لنص، على هذا الجهاز. المكتبة (مجلد speech/) والنموذج يتنزلون مرة وحدة لما المستخدم يوافق،
// والنموذج يشتغل بعملية منفصلة تنفتح عند الحاجة وتنسد بعد فترة بدون استخدام
const { fork, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { childEnv } = require('./sdk');
const { RATE, segments, cleanText } = require('./speechAudio');

const LIBRARY = path.join(__dirname, '..', '..', 'speech');
const SPEECH_HOME = process.env.AGENT_LAB_SPEECH ? path.resolve(process.env.AGENT_LAB_SPEECH) : path.join(os.homedir(), '.agent-lab', 'speech');
const MODEL = {
  model: 'onnx-community/whisper-large-v3-turbo',
  revision: '360ebcde2559d60bb474678be3c1de9ef347d01a', // نسخة ثابتة: ملف جديد بالموقع ما ينزل لوحده
  dtype: 'q4f16',
};
const MODEL_BYTES = 566_000_000;
const LANGUAGES = { ar: 'arabic', en: 'english' };
const MAX_SECONDS = 5 * 60 + 5; // الواجهة توقف عند 5 دقايق
const IDLE_MS = 10 * 60_000;
const SEGMENT_MS = 3 * 60_000; // مقطع وحد ما ياخذ هيج وقت حتى بدون كرت شاشة: العملية علقت

function installLibrary() {
  return new Promise((resolve, reject) => {
    // أمر ثابت من هذا الملف، فما بي خطر وية shell (npm بـ Windows ملف .cmd)
    const child = spawn('npm ci --no-audit --no-fund', { cwd: LIBRARY, env: childEnv(), shell: true, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let errors = '';
    child.stderr.on('data', (d) => { errors = (errors + d).slice(-2000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(errors.trim().split('\n')[0] || tr(`npm ci وقف برمز ${code}`, `npm ci stopped with code ${code}`)))));
  });
}
const libraryInstalled = () => fs.existsSync(path.join(LIBRARY, 'node_modules', '.package-lock.json')); // npm يكتبه بعد ما يكمل

const startWorker = (options) => fork(path.join(LIBRARY, 'worker.mjs'), [JSON.stringify(options)], { env: childEnv(), serialization: 'advanced', windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });

function createSpeech({ home = SPEECH_HOME, install = installLibrary, hasLibrary = libraryInstalled, start = startWorker, log = () => {}, idleMs = IDLE_MS } = {}) {
  const marker = path.join(home, 'ready.json');
  let worker; // { child, ready: Promise, jobs, idle }
  let device = 'webgpu'; // كرت الشاشة، وإذا ما اشتغل ننتقل للمعالج
  let installing; // Promise
  let progress = null; // { step: 'library' | 'model', loaded, total }
  let error = null;
  let nextId = 1;

  const isReady = () => {
    try {
      return JSON.parse(fs.readFileSync(marker, 'utf8')).revision === MODEL.revision && hasLibrary();
    } catch {
      return false;
    }
  };

  function open(on, download) {
    const child = start({ home, ...MODEL, device: on, download });
    const w = { child, jobs: new Map(), idle: undefined };
    w.ready = new Promise((resolve, reject) => {
      const down = (message) => {
        if (worker === w) worker = undefined;
        clearTimeout(w.idle);
        const err = new Error(message);
        reject(err);
        for (const job of w.jobs.values()) job.reject(err);
        w.jobs.clear();
      };
      child.on('message', (m) => {
        if (m.op === 'ready') resolve();
        else if (m.op === 'failed') down(m.error);
        else if (m.op === 'progress') progress = { step: 'model', loaded: Math.min(m.loaded, MODEL_BYTES), total: MODEL_BYTES };
        else if (m.op === 'text') {
          const job = w.jobs.get(m.id);
          w.jobs.delete(m.id);
          if (m.error) job?.reject(new Error(m.error));
          else job?.resolve(m.text);
        }
      });
      child.on('error', (err) => down(err.message));
      child.on('exit', (code) => down(tr(`عملية الصوت انسدت (${code})`, `The speech process closed (${code})`)));
    });
    w.ready.catch(() => {}); // اللي ينتظرها يمسك الخطأ
    return w;
  }

  function close() {
    const w = worker;
    worker = undefined;
    if (!w) return;
    clearTimeout(w.idle);
    w.child.kill();
  }

  function rest(w) {
    clearTimeout(w.idle);
    w.idle = setTimeout(() => worker === w && !w.jobs.size && close(), idleMs);
    w.idle.unref();
  }

  async function model({ download = false } = {}) {
    for (;;) {
      const w = (worker ??= open(device, download));
      try {
        await w.ready;
        rest(w);
        return w;
      } catch (err) {
        if (worker === w) worker = undefined;
        if (device === 'cpu') throw err;
        log(`Speech: the graphics card did not work (${err.message}), using the processor`);
        device = 'cpu';
      }
    }
  }

  function ask(w, pcm, language) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => w.child.kill(), SEGMENT_MS); // exit يرفض كل الطلبات
      const done = (settle) => (value) => {
        clearTimeout(timer);
        settle(value);
      };
      w.jobs.set(id, { resolve: done(resolve), reject: done(reject) });
      w.child.send({ id, pcm, language }, (err) => err && w.jobs.get(id)?.reject(err));
    });
  }

  async function download() {
    if (!hasLibrary()) {
      progress = { step: 'library', loaded: 0, total: 0 };
      await install();
    }
    progress = { step: 'model', loaded: 0, total: MODEL_BYTES };
    fs.mkdirSync(home, { recursive: true });
    const w = await model({ download: true });
    // العملية اللي نزّلت عدها إذن الإنترنت. الكلام يروح لعملية جديدة بدونه،
    // وما نكول جاهز إلا لما هاي تشتغل من الملفات اللي نزلت
    if (worker === w) close();
    await model();
    fs.writeFileSync(marker, JSON.stringify({ revision: MODEL.revision }));
  }

  return {
    status: () => ({ state: installing ? 'installing' : isReady() ? 'ready' : 'missing', progress, error, slow: device === 'cpu' }),

    install() {
      if (installing || isReady()) return;
      error = null;
      installing = download()
        .catch((err) => {
          error = err.message;
          log(`Speech download: ${err.message}`);
          close();
        })
        .finally(() => {
          installing = undefined;
          progress = null;
        });
    },

    // المستخدم بدا يحچي: النموذج يتحمل بالذاكرة وهو يحچي، فما ينتظره بعدين
    warm() {
      if (!installing && isReady()) model().catch((err) => log(`Speech: ${err.message}`));
    },

    // audio: Buffer من عينات Int16. stopped: المستخدم سد الطلب، فما نكمل باقي المقاطع
    async transcribe(audio, language, { stopped = () => false } = {}) {
      if (!Object.hasOwn(LANGUAGES, language)) throw fail('INVALID_INPUT', tr('اللغة لازم تكون ar أو en', 'The language must be ar or en'));
      if (!Buffer.isBuffer(audio) || !audio.length || audio.length % 2) throw fail('INVALID_INPUT', tr('الصوت مو بالصيغة المطلوبة', "The audio isn't in the required format"));
      if (audio.length > MAX_SECONDS * RATE * 2) throw fail('FILE_TOO_LARGE', tr('التسجيل أطول من 5 دقايق', 'The recording is longer than 5 minutes'));
      if (installing || !isReady()) throw fail('NOT_READY', tr('نموذج الصوت بعده ما نازل', "The speech model hasn't been downloaded yet"));
      const samples = new Int16Array(audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.length));
      const texts = [];
      for (const part of segments(samples)) {
        if (stopped()) break;
        try {
          const w = await model();
          texts.push(cleanText(await ask(w, Buffer.from(part.buffer, part.byteOffset, part.byteLength), LANGUAGES[language])));
          rest(w);
        } catch (err) {
          log(`Speech: ${err.message}`);
          throw fail('SPEECH_FAILED', tr('ما كدرنا نحوّل الصوت لنص. جرب مرة ثانية', "We couldn't turn the speech into text. Try again"));
        }
      }
      return texts.filter(Boolean).join(' ');
    },

    kill: close,
  };
}

module.exports = { createSpeech, SPEECH_HOME };
