// وين يشتغل البرنامج: منفذ ما عليه أحد، ونسخة وحدة لكل مجلد بيانات (نسختين سوا تكتب وحدة فوق شغل الثانية).
// المنفذ ينحفظ حتى يبقى العنوان نفسه كل مرة: تفضيلات الواجهة محفوظة بالمتصفح حسب العنوان
const http = require('http');
const net = require('net');
const path = require('path');
const { STUDIO_HOME, readJson, writeJson } = require('./studio/store');

const FIRST_PORT = 3000;
const MAX_TRIES = 100;

const recordOf = (home) => path.join(home, 'server.json');

function answers(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(1000, () => done(false));
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
  });
}

// نسأل المنفذ بدل ما نجرّب نحجزه: Windows يخلينا نحجز 127.0.0.1 حتى لو برنامج مثل Docker حاجز نفس المنفذ على كل العناوين.
// و ::1 وياه، لأن المتصفح يجرّبه أول شي لـ localhost
async function isFree(port) {
  const busy = await Promise.all([answers('127.0.0.1', port), answers('::1', port)]);
  return !busy.includes(true);
}

async function pickPort({ home = STUDIO_HOME, from = FIRST_PORT } = {}) {
  const last = readJson(recordOf(home), {}).port;
  if (last && (await isFree(last))) return last;
  for (let port = from; port < from + MAX_TRIES; port++) if (await isFree(port)) return port;
  throw new Error(`All ports from ${from} to ${from + MAX_TRIES - 1} are in use. Set another one with PORT`);
}

// http العادي مو fetch: إذا انطفى البرنامج بعد fetch مباشرة، Node على Windows ينهار (Assertion failed بـ async.c)
const ping = (port) => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port, path: '/api/studio/ping', signal: AbortSignal.timeout(2000) }, (res) => {
    let text = '';
    res.setEncoding('utf8').on('data', (chunk) => { text += chunk; }).on('error', () => {}).on('close', () => resolve(text));
  });
  req.on('error', () => resolve(''));
});

// النسخة الشغالة هسه على نفس البيانات، أو null. الرقم بالجواب يأكد إنها هي، مو برنامج ثاني أخذ المنفذ بعدها
async function running(home = STUDIO_HOME) {
  const { port, pid } = readJson(recordOf(home), {});
  if (!port) return null;
  try {
    return JSON.parse(await ping(port)).pid === pid ? { port } : null;
  } catch {
    return null;
  }
}

const claim = (port, home = STUDIO_HOME) => writeJson(recordOf(home), { port, pid: process.pid });

module.exports = { isFree, pickPort, running, claim };
