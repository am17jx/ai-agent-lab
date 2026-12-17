// السيرفر نفسه: الحماية من DNS rebinding، والواجهة المبنية. المسارات بـ studioRoutes.test.js
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createApp } = require('../server');
const { createStudio } = require('../lib/studio');
const { createFakeSdk } = require('./helpers/fakeSdk');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'server-test-'));
const cleanups = [];
after(async () => {
  for (const fn of cleanups) await fn();
  fs.rmSync(home, { recursive: true, force: true });
});

async function start() {
  const studio = createStudio({ home, userHome: home, claudeConfigDir: home, loadSdk: async () => createFakeSdk() });
  const server = createApp({ studio }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address();
  // http مباشرة: fetch ما يسمح نغيّر Host
  return (url, host) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: url, headers: { host } }, (res) => {
      res.resume();
      resolve(res);
    }).on('error', reject);
  });
}

test('Host مو من هذا الجهاز (DNS rebinding) يرجع 403، و localhost و 127.0.0.1 ينقبلون', async () => {
  const get = await start();
  for (const host of ['evil.test', 'evil.test:3002', '127.0.0.1.evil.test']) assert.equal((await get('/api/studio/ping', host)).statusCode, 403, host);
  for (const host of ['localhost:3002', '127.0.0.1:5173', '[::1]:3002']) assert.equal((await get('/api/studio/ping', host)).statusCode, 200, host);
});

test('المختبر القديم ما عاد موجود: مساراته ترجع 404', async () => {
  const get = await start();
  for (const url of ['/api/agents', '/api/workflows', '/api/runs', '/api/team']) assert.equal((await get(url, 'localhost')).statusCode, 404, url);
});

test('الصفحة الرئيسية: الواجهة المبنية بسياسة تمنع أي موقع ثاني، أو رسالة واضحة إذا ما انبنت', async () => {
  const get = await start();
  const res = await get('/', 'localhost');
  if (fs.existsSync(path.join(__dirname, '..', 'web', 'dist', 'index.html'))) {
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-security-policy'], /default-src 'self'/);
  } else assert.equal(res.statusCode, 404);
});
