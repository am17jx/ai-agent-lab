// اختبارات lib/prepare.js: شنو يتحمّل وشنو ينبني قبل التشغيل، بمجلدات مؤقتة وبدون npm حقيقي
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepare } = require('../lib/prepare');

const dirs = [];
after(() => dirs.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const HOUR = 3600;
const write = (file, text = '', agoSeconds = 0) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  const at = Date.now() / 1000 - agoSeconds;
  fs.utimesSync(file, at, at);
};

// مشروع جاهز: كل المكتبات محمّلة، والبناء أحدث من الملفات
function ready() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-prepare-'));
  dirs.push(root);
  write(path.join(root, 'package.json'), '{"dependencies":{"express":"1"}}', HOUR);
  write(path.join(root, 'node_modules', 'express', 'package.json'), '{}');
  write(path.join(root, 'web', 'package.json'), '{"dependencies":{"react":"1"},"devDependencies":{"@scope/tool":"1"}}', HOUR);
  for (const name of ['react', '@scope/tool']) write(path.join(root, 'web', 'node_modules', name, 'package.json'), '{}');
  write(path.join(root, 'web', 'src', 'deep', 'a.ts'), 'a', HOUR);
  for (const dir of ['src', path.join('src', 'deep')]) fs.utimesSync(path.join(root, 'web', dir), Date.now() / 1000 - HOUR, Date.now() / 1000 - HOUR);
  write(path.join(root, 'web', 'dist', 'index.html'), '<html>', 60);
  return root;
}

const run = (root) => {
  const done = [];
  prepare(root, { run: (command, cwd) => done.push(`${path.relative(root, cwd) || '.'}: ${command.split(' --')[0]}`), log() {} });
  return done;
};

test('كلشي جاهز: ما يشتغل شي', () => {
  assert.deepEqual(run(ready()), []);
});

test('أول مرة: مكتبات السيرفر، وبعدها مكتبات الواجهة، وبعدها البناء', () => {
  const root = ready();
  for (const dir of ['node_modules', 'web/node_modules', 'web/dist']) fs.rmSync(path.join(root, dir), { recursive: true });
  assert.deepEqual(run(root), ['.: install', 'web: install', 'web: run build']);
});

test('ملف بالواجهة تعدّل بعد آخر بناء: ينبني من جديد بس', () => {
  const root = ready();
  write(path.join(root, 'web', 'src', 'deep', 'a.ts'), 'b');
  assert.deepEqual(run(root), ['web: run build']);
});

test('مكتبة انضافت للسيرفر: تتحمّل، والواجهة ما تنلمس', () => {
  const root = ready();
  write(path.join(root, 'package.json'), '{"dependencies":{"express":"1","zod":"4"}}');
  assert.deepEqual(run(root), ['.: install']);
});
