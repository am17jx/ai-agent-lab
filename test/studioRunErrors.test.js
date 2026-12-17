// الاستوديو: قراءة أخطاء المشروع من مخرجاته، وأوامر تشغيله
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ErrorWatch } = require('../lib/studio/runErrors');
const { detectCommands } = require('../lib/studio/commands');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-errors-')));
after(() => fs.rmSync(root, { recursive: true, force: true }));

function read(text, options = {}) {
  const found = [];
  const watch = new ErrorWatch({ root, quietMs: 10_000, onProblem: (p) => found.push(p), ...options });
  for (const line of text.split('\n')) watch.line(line);
  watch.end();
  return found;
}
const inRoot = (p) => path.join(root, p);
const brief = (list) => list.map((p) => [p.title, p.file, p.line]);

test('JavaScript: العنوان، وأول سطر من كود المشروع، والمكتبات تنتخطى', () => {
  const found = read(`Server on 3000
TypeError: Cannot read properties of undefined (reading 'id')
    at Object.run (${inRoot('node_modules/lib/index.js')}:1:2)
    at handler (${inRoot('src/orders.js')}:42:17)
    at node:internal/process/task_queues:95:5
GET /ok 200`);
  assert.deepEqual(brief(found), [["TypeError: Cannot read properties of undefined (reading 'id')", 'src/orders.js', 42]]);
  assert.match(found[0].details, /orders\.js/);
  assert.doesNotMatch(found[0].details, /GET \/ok/);
});

test('Python: الخطأ آخر سطر، والمكان الأقرب إله', () => {
  const found = read(`Traceback (most recent call last):
  File "${inRoot('app.py')}", line 3, in <module>
    main()
  File "${inRoot('core/db.py')}", line 9, in main
    raise ValueError("bad")
ValueError: bad
after`);
  assert.deepEqual(brief(found), [['ValueError: bad', 'core/db.py', 9]]);
});

test('TypeScript و .NET و Vite و Go و Rust و webpack', () => {
  assert.deepEqual(brief(read(`src/a.ts(5,3): error TS2322: Type 'x' is not assignable.\nsrc/b.tsx:7:1 - error TS1005: ';' expected.`)), [["TS2322: Type 'x' is not assignable.", 'src/a.ts', 5], ["TS1005: ';' expected.", 'src/b.tsx', 7]]);
  assert.deepEqual(brief(read(`${inRoot('Api/Program.cs')}(12,9): error CS1002: ; expected [${inRoot('Api/Api.csproj')}]`)), [['CS1002: ; expected', 'Api/Program.cs', 12]]);
  assert.deepEqual(brief(read(`Unhandled exception. System.InvalidOperationException: boom\n   at App.Run() in ${inRoot('Run.cs')}:line 8`)), [['System.InvalidOperationException: boom', 'Run.cs', 8]]);
  const vite = read(`[vite] Internal server error: Failed to resolve import "./x"\n  File: ${inRoot('src/main.tsx')}:1:10`);
  assert.equal(vite[0].title, 'Failed to resolve import "./x"');
  assert.equal(vite[0].urgent, true);
  assert.equal(read('panic: runtime error: index out of range')[0].title, 'panic: runtime error: index out of range');
  assert.equal(read("thread 'main' panicked at src/main.rs:2:5:\nboom").length, 1);
  assert.equal(read("Module not found: Error: Can't resolve './y'").length, 1);
});

test('أكثر من برنامج بنفس النافذة: كل واحد خطأه لوحده حتى لو تداخلوا', () => {
  const found = read(`[BFF] TypeError: a is null
[WEB] ready
[BFF]     at f (${inRoot('bff/x.js')}:3:1)
web-1  | Error: no database
web-1  |     at g (${inRoot('web/y.js')}:4:1)`);
  assert.deepEqual(found.map((p) => [p.from, p.title, p.file]).sort(), [['BFF', 'TypeError: a is null', 'bff/x.js'], ['web-1', 'Error: no database', 'web/y.js']]);
});

test('اللي مو خطأ ينترك', () => {
  const quiet = ['0 errors', 'Error handling enabled', '✓ 12 passed', 'warning: unused variable', 'Error: read ECONNRESET', '(node:1) ExperimentalWarning: x', 'GET /error 200', 'errors: 0', 'no error'];
  for (const line of quiet) assert.deepEqual(brief(read(line)), [], line);
});

test('أوامر المشروع: السكربتات بترتيب الأهم، ومدير الحزم الصحيح، والمجلدات الداخلية، وملفات التشغيل', () => {
  const put = (file, text = '') => {
    fs.mkdirSync(path.dirname(inRoot(file)), { recursive: true });
    fs.writeFileSync(inRoot(file), text);
  };
  put('package.json', JSON.stringify({ scripts: { build: 'x', postinstall: 'x', dev: 'x', test: 'x', 'bad name; rm': 'x' } }));
  put('pnpm-lock.yaml');
  put('api/manage.py');
  put('node_modules/x/package.json', '{"scripts":{"dev":"x"}}');
  put('apps/web/package.json', '{"scripts":{"start":"x"}}');
  put('Start-All.bat');
  put('Stop-All.bat');
  put('broken/package.json', '{');
  const list = detectCommands(root);
  assert.deepEqual(list.filter((c) => !/start-all/i.test(c.name)).map((c) => [c.command, c.cwd, c.serves]), [
    ['pnpm run dev', '', true], ['pnpm run test', '', false], ['pnpm run build', '', false],
    ['python manage.py runserver', 'api', true], ['python manage.py test', 'api', false],
    ['pnpm run start', 'apps/web', true],
  ]);
  assert.equal(list.some((c) => c.name === 'Start-All.bat'), process.platform === 'win32');
  assert.equal(list.some((c) => /stop/i.test(c.name)), false);
});
