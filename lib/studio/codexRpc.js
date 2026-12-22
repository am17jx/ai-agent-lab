// الاتصال بـ Codex: نشغّل «codex app-server» كعملية، ونتكلم وياه JSON سطر سطر عن طريق stdin و stdout.
// يستخدم تسجيل الدخول الموجود على الجهاز (codex login)، مثل ما نسوي وية Claude
const { spawn } = require('child_process');
const { tr } = require('./language');
const { isWindows } = require('./paths');

const VERSION = require('../../package.json').version;
const EXIT_LIMIT = 2000;
const STDIO = ['pipe', 'pipe', 'pipe'];

// cmd يقسم الأمر عند المسافات، فمسار مثل C:\Program Files\... لازم يكون بين علامتي تنصيص
const quote = (part) => (/[\s"&|<>^()]/.test(part) ? `"${part.replaceAll('"', '""')}"` : part);

// بـ Windows البرنامج ملف .cmd وما يشتغل بدون shell. الأمر ثابت من الكود، فما بيه خطر
function start(parts, options) {
  if (!isWindows) return spawn(parts[0], parts.slice(1), options);
  return spawn(parts.map(quote).join(' '), { ...options, shell: true });
}

// command: البرنامج ومعاملاته. onNotify(method, params): حدث. onRequest(method, params): سؤال ينتظر جواب.
// onExit(error): العملية انتهت، و error فارغ إذا إحنا سديناها
function connect({ command, cwd, env, onNotify = () => {}, onRequest, onExit = () => {}, stderr = () => {} }) {
  const child = start([...command, 'app-server'], { cwd, env, windowsHide: true, stdio: STDIO });
  const waiting = new Map(); // رقم الطلب ← { resolve, reject, onReply }
  const decoder = new TextDecoder();
  let rest = '';
  let count = 0;
  let closing = false;
  let over = null; // ليش انتهت العملية
  let heard = false; // رد علينا بأي شي

  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);

  function ended(error) {
    if (over) return;
    over = error ?? new Error('Codex was closed');
    for (const { reject } of waiting.values()) reject(over);
    waiting.clear();
    onExit(closing ? undefined : over);
  }

  async function answer({ id, method, params }) {
    let reply;
    try {
      reply = { id, result: await onRequest(method, params) };
    } catch (err) {
      reply = { id, error: { code: -32603, message: err.message } };
    }
    if (!over) send(reply);
  }

  function receive(line) {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return; // سطر مو من البروتوكول
    }
    if (m.method && m.id !== undefined) answer(m);
    else if (m.method) onNotify(m.method, m.params ?? {});
    else {
      const entry = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) entry?.reject(new Error(m.error.message ?? 'Codex refused the request'));
      else {
        entry?.onReply?.();
        entry?.resolve(m.result);
      }
    }
  }

  child.stdout.on('data', (chunk) => {
    heard = true;
    const lines = (rest + decoder.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop();
    for (const line of lines) if (line.trim()) receive(line);
  });
  child.stderr.on('data', (chunk) => stderr(chunk.toString()));
  child.stdin.on('error', () => {}); // العملية طلعت ونحن نكتب: حدث النهاية يوصل لوحده
  const missing = () => Object.assign(new Error(tr('Codex مو منصّب على هذا الجهاز', "Codex isn't installed on this computer")), { code: 'CODEX_MISSING' });
  child.on('error', (err) => ended(err.code === 'ENOENT' ? missing() : err));
  child.on('close', (code) => ended(isWindows && code && !heard ? missing() : new Error(`Codex exited with code ${code}`))); // بـ Windows الشل هو اللي يطلع بخطأ إذا البرنامج ناقص

  // onReply: ينشغل أول ما يوصل الجواب، قبل الأحداث اللي بعده. الـ await يكمل بعدها، والأحداث ممكن توصل وية الجواب بدفعة وحدة
  const call = (method, params = {}, onReply) => new Promise((resolve, reject) => {
    if (over) return reject(over);
    waiting.set(++count, { resolve, reject, onReply });
    return send({ id: count, method, params });
  });

  return {
    call,
    // أول شي بكل اتصال. experimentalApi: أدوات البرنامج نفسه (dynamicTools) بعدها بهذا القسم
    async hello() {
      await call('initialize', { clientInfo: { name: 'agent-lab', title: 'Agent Lab', version: VERSION }, capabilities: { experimentalApi: true, requestAttestation: false } });
      send({ method: 'initialized' });
    },
    // نهاية الإدخال: يكمل كتابة الجلسة ويطلع لوحده
    close() {
      if (over) return;
      closing = true;
      child.stdin.end();
      setTimeout(() => child.kill(), EXIT_LIMIT).unref();
    },
    kill() {
      closing = true;
      child.kill();
    },
  };
}

module.exports = { connect };
