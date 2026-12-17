// اختبارات lib/instance.js: منفذ ما عليه أحد، ونسخة وحدة من البرنامج لكل مجلد بيانات
const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { isFree, pickPort, running, claim } = require('../lib/instance');

const servers = [];
const homes = [];
after(() => {
  for (const s of servers) s.close();
  for (const dir of homes) fs.rmSync(dir, { recursive: true, force: true });
});

const tmpHome = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-instance-'));
  homes.push(dir);
  return dir;
};
const listen = (server, host = '127.0.0.1') =>
  new Promise((resolve, reject) => {
    servers.push(server);
    server.on('error', reject);
    server.listen(0, host, () => resolve(server.address().port));
  });
const ping = (body) => http.createServer((req, res) => res.end(req.url === '/api/studio/ping' ? JSON.stringify(body) : ''));

describe('المنفذ', () => {
  test('مشغول على 127.0.0.1 أو على ::1 ما ينحسب فاضي', async (t) => {
    assert.equal(await isFree(await listen(net.createServer())), false);
    let port;
    try {
      port = await listen(net.createServer(), '::1');
    } catch {
      return t.diagnostic('هذا الجهاز بدون IPv6');
    }
    assert.equal(await isFree(port), false);
  });

  test('المشغول ينعبر للي بعده', async () => {
    const busy = await listen(net.createServer());
    const port = await pickPort({ home: tmpHome(), from: busy });
    assert.ok(port > busy);
    assert.equal(await isFree(port), true);
  });

  test('منفذ آخر مرة ينختار أول شي، حتى يبقى العنوان نفسه. وإذا انشغل ننتقل لغيره', async () => {
    const home = tmpHome();
    const free = await pickPort({ home, from: 42_000 });
    claim(free, home);
    assert.equal(await pickPort({ home, from: 43_000 }), free);
    claim(await listen(net.createServer()), home);
    assert.ok((await pickPort({ home, from: 43_000 })) >= 43_000);
  });
});

describe('نسخة وحدة لكل مجلد بيانات', () => {
  test('ما اشتغل من قبل، أو اشتغل وانطفى: ماكو نسخة شغالة', async () => {
    const home = tmpHome();
    assert.equal(await running(home), null);
    claim(await pickPort({ home, from: 42_000 }), home);
    assert.equal(await running(home), null);
  });

  test('نسخة شغالة تنعرف من جوابها', async () => {
    const home = tmpHome();
    const port = await listen(ping({ pid: process.pid }));
    claim(port, home);
    assert.deepEqual(await running(home), { port });
  });

  test('برنامج ثاني أخذ نفس المنفذ بعدها: ما ينحسب نسختنا', async () => {
    const home = tmpHome();
    claim(await listen(ping({ pid: process.pid + 1 })), home);
    assert.equal(await running(home), null);
    claim(await listen(http.createServer((req, res) => res.end('<html>'))), home);
    assert.equal(await running(home), null);
  });
});
