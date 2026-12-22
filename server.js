// سيرفر البرنامج: الواجهة والـ API بمنفذ واحد. يسمع على 127.0.0.1 فقط (مو على الشبكة)، وبدون cors.
// AGENT_LAB_BIND يغيّر العنوان، وهو للكونتينر بس: هناك compose.yaml هو اللي يخلي المنفذ على جهازك وحده
// الاستخدام: npm start (start.js: البرنامج كامل)، أو node server.js للـ API وحده (المنفذ من PORT، الافتراضي 3000)
const path = require('path');
const express = require('express');
const { createStudio } = require('./lib/studio');
const { isFree, pickPort, running, claim } = require('./lib/instance');

const HOST = process.env.AGENT_LAB_BIND || '127.0.0.1';
const WEB_DIST = path.join(__dirname, 'web', 'dist'); // الواجهة بعد npm run build: يقدمها نفس السيرفر
// أسماء هذا الجهاز بس. الـ proxy مال Vite يمرر نفس الـ Host اللي فتحه المتصفح (localhost:5173 مثلًا)
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

// studio: المشاريع والمحادثات والفرق والفحوصات (lib/studio). الاختبارات تمرر واحد بـ SDK وهمي
function createApp({ studio = createStudio() } = {}) {
  const app = express();
  // DNS rebinding: موقع ثاني ممكن يخلي دومينه يشير لـ 127.0.0.1، والمتصفح يرسل الطلب لهنا بـ Host مالته.
  // فنقبل بس Host من أسماء هذا الجهاز، وأي Host ثاني 403 قبل أي شي
  app.use((req, res, next) => {
    const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
    if (!LOCAL_HOSTS.includes(host)) return res.status(403).json({ error: 'The request must come to 127.0.0.1 or localhost' });
    next();
  });
  app.use('/api/studio', studio.router);

  // الواجهة المبنية. السياسة تمنع أي طلب لموقع ثاني، فجواب من النموذج ما يقدر يسرّب شي برابط صورة مثلًا
  app.use(express.static(WEB_DIST, {
    setHeaders: (res) => res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    }),
  }));

  // الملفات الثابتة ما بيها صفحة رئيسية: الواجهة بعدها ما انبنت
  app.get('/', (req, res) => res.status(404).type('text/plain').send('The interface is not built yet. Run: npm start'));
  return app;
}

// port: منفذ معيّن، وبدونه أول منفذ فاضي. إذا البرنامج شغال من قبل على نفس البيانات، يرجع عنوانه بدل نسخة ثانية
async function start({ port } = {}) {
  const addressOf = (p) => `http://localhost:${p}`;
  const other = await running();
  if (other) return { url: addressOf(other.port), already: true };
  if (port && !(await isFree(port))) throw new Error(`Port ${port} is used by another program. Run npm start to pick a free one, or set another with PORT`);
  const chosen = port ?? (await pickPort());
  const studio = createStudio({ log: console.log, codexCommand: ['codex'] });
  await new Promise((resolve, reject) => {
    createApp({ studio }).listen(chosen, HOST, (err) => (err ? reject(err) : resolve()));
  });
  claim(chosen);
  // عمليات Claude ما تبقى شغالة بعد السيرفر، والفرق تنحفظ بآخر حالة
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => process.exit(0));
  process.on('exit', () => studio.kill());
  // خطأ ما انمسك بمحادثة وحدة ما لازم يوقف كل الـ Agents الشغالين
  process.on('unhandledRejection', (err) => console.error('Unexpected error:', err));
  return { url: addressOf(chosen), already: false };
}

if (require.main === module) {
  start({ port: Number(process.env.PORT) || 3000 }).then(
    ({ url, already }) => console.log(already ? `Already running on ${url}` : `Server listening on ${url}`),
    (err) => {
      console.error(err.message);
      process.exitCode = 1;
    },
  );
}

module.exports = { createApp, start };
