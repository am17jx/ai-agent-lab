// الاستوديو: عرض ملفات المشروع و git، والحماية من المسارات اللي تطلع برا المشروع
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { listDir, readFile, imageFile, searchFiles, score } = require('../lib/studio/files');
const { resolveInside, displayPath } = require('../lib/studio/paths');
const gitInfo = require('../lib/studio/git');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-files-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

let counter = 0;
function makeFolder(files = {}) {
  const dir = path.join(tmp, `p${++counter}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}
const code = (c) => (err) => err.code === c;
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'init.defaultBranch=main', ...args], { cwd, stdio: 'pipe' });

test('أي مسار يطلع برا المشروع ينرفض', () => {
  const root = makeFolder({ 'src/a.js': '1' });
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'secret');
  assert.equal(resolveInside(root, 'src/a.js'), path.join(root, 'src', 'a.js'));
  for (const bad of ['../secret.txt', 'src/../../secret.txt', '..', path.join(tmp, 'secret.txt'), '\\\\server\\x', '//server/x']) {
    assert.throws(() => resolveInside(root, bad), code('PATH_OUTSIDE'), bad);
  }
  if (process.platform === 'win32') {
    assert.throws(() => resolveInside(root, 'src/a.js:hidden'), code('PATH_OUTSIDE'));
    assert.throws(() => resolveInside(root, 'C:secret.txt'), code('PATH_OUTSIDE'));
  }
  assert.throws(() => resolveInside(root, 'a\0b'), code('INVALID_INPUT'));
  assert.throws(() => resolveInside(root, 5), code('INVALID_INPUT'));
  assert.throws(() => resolveInside(root, 'nope.js'), code('FILE_NOT_FOUND'));
});

test('مجلد اسمه يبدي بنفس اسم المشروع مو داخله', () => {
  const root = makeFolder({ a: '1' });
  fs.mkdirSync(`${root}-other`);
  assert.throws(() => resolveInside(root, `../${path.basename(root)}-other`), code('PATH_OUTSIDE'));
});

test('رابط يأشر لبرا المشروع ما ينقرا وما ينعرض', async () => {
  const outside = makeFolder({ 'secret.txt': 'secret' });
  const root = makeFolder({ 'a.txt': '1', 'real/b.txt': '2' });
  // junction ما تحتاج صلاحية مدير على Windows
  fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
  fs.symlinkSync(path.join(root, 'real'), path.join(root, 'inner'), 'junction');
  assert.throws(() => readFile(root, 'link/secret.txt'), code('PATH_OUTSIDE'));
  const { entries } = await listDir(root);
  assert.deepEqual(entries.map((e) => [e.name, e.dir]), [['inner', true], ['real', true], ['a.txt', false]]);
  assert.equal(readFile(root, 'inner/b.txt').text, '2');
});

test('المجلدات أولًا، والترتيب طبيعي، والمجلدات المتولدة باهتة', async () => {
  const root = makeFolder({ 'b10.js': '', 'b2.js': '', 'src/x/y.js': '', 'node_modules/z/i.js': '', '.git/HEAD': '', '.env': 'A=1' });
  const { entries } = await listDir(root);
  assert.deepEqual(entries.map((e) => e.name), ['node_modules', 'src', '.env', 'b2.js', 'b10.js']);
  assert.equal(entries[0].muted, true);
  const inner = await listDir(root, 'src/x/');
  assert.deepEqual([inner.path, inner.entries[0].path], ['src/x', 'src/x/y.js']);
  await assert.rejects(listDir(root, 'b2.js'), code('INVALID_INPUT'));
});

test('قراءة ملف: نص عربي، و UTF-16، وثنائي، وكبير', () => {
  const root = makeFolder({
    'ar.md': '\uFEFFمرحبا',
    'u16.txt': Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('هلا', 'utf16le')]),
    'data.bin': Buffer.from([1, 0, 2, 3]),
    'big.txt': 'سطر طويل\n'.repeat(60000),
    'empty.txt': '',
  });
  assert.equal(readFile(root, 'ar.md').text, 'مرحبا');
  assert.equal(readFile(root, 'u16.txt').text, 'هلا');
  assert.deepEqual([readFile(root, 'data.bin').kind, readFile(root, 'data.bin').text], ['binary', undefined]);
  const big = readFile(root, 'big.txt');
  assert.equal(big.truncated, true);
  assert.equal(big.text.endsWith('سطر طويل\n'), true);
  assert.equal(readFile(root, 'empty.txt').text, '');
  assert.throws(() => readFile(root, ''), code('INVALID_INPUT'));
});

test('الصور: الأنواع المعروفة بس', () => {
  const root = makeFolder({ 'a.png': Buffer.from([0x89, 0x50]), 'x.svg': '<svg/>', 'a.html': '<b>' });
  assert.equal(readFile(root, 'a.png').kind, 'image');
  assert.equal(imageFile(root, 'a.png').type, 'image/png');
  assert.deepEqual([readFile(root, 'x.svg').kind, readFile(root, 'x.svg').image], ['text', true]);
  assert.throws(() => imageFile(root, 'a.html'), code('NOT_AN_IMAGE'));
  fs.writeFileSync(path.join(root, 'x.constructor'), 'نص');
  assert.equal(readFile(root, 'x.constructor').kind, 'text');
  assert.throws(() => imageFile(root, 'x.constructor'), code('NOT_AN_IMAGE'));
});

test('البحث: اسم الملف قبل المسار، وما يفتش بـ node_modules', async () => {
  const root = makeFolder({ 'src/app.tsx': '', 'src/app/button.tsx': '', 'lib/wrapper.js': '', 'node_modules/app/app.js': '' });
  assert.deepEqual(await searchFiles(root, 'app'), ['src/app.tsx', 'lib/wrapper.js', 'src/app/button.tsx']);
  assert.deepEqual(await searchFiles(root, 'sbt'), ['src/app/button.tsx']); // حروف متفرقة
  assert.deepEqual(await searchFiles(root, 'zzz'), []);
  assert.equal((await searchFiles(root, '')).length, 3);
  assert.ok(score('src/app.tsx', 'app.tsx') > score('src/my-app.tsx', 'app.tsx'));
});

test('مسار العرض: نسبي داخل المشروع، وكامل برا', () => {
  const root = path.join(tmp, 'root');
  assert.equal(displayPath(root, path.join(root, 'src', 'a.js')), 'src/a.js');
  assert.equal(displayPath(root, path.join(tmp, 'other.js')), path.join(tmp, 'other.js'));
  assert.equal(displayPath(root, 'src/a.js'), 'src/a.js');
  assert.equal(displayPath(root, undefined), '');
});

test('git: المتغير والجديد والمحذوف والمنقول، وية عدد الأسطر', async () => {
  const root = makeFolder({ 'a.txt': 'one\ntwo\nthree\n', 'gone.txt': 'x\n', 'old.txt': 'same content here\nline 2\nline 3\n', 'ملف.txt': 'أ\n', '[id].tsx': '1\n' });
  git(root, 'init');
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'first');
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\nTWO\nthree\nfour\n');
  fs.rmSync(path.join(root, 'gone.txt'));
  git(root, 'mv', 'old.txt', 'new.txt');
  fs.writeFileSync(path.join(root, 'ملف.txt'), 'أ\nب\n');
  fs.writeFileSync(path.join(root, '[id].tsx'), '2\n');
  fs.mkdirSync(path.join(root, 'sub'));
  fs.writeFileSync(path.join(root, 'sub', 'fresh.txt'), '1\n2\n');

  const info = await gitInfo.status(root);
  assert.equal(info.repo, true);
  assert.equal(info.branch, 'main');
  const byPath = Object.fromEntries(info.files.map((f) => [f.path, f]));
  assert.deepEqual(byPath['a.txt'], { path: 'a.txt', status: 'modified', added: 2, removed: 1 });
  assert.equal(byPath['gone.txt'].status, 'deleted');
  assert.deepEqual([byPath['new.txt'].status, byPath['new.txt'].from], ['renamed', 'old.txt']);
  assert.deepEqual([byPath['ملف.txt'].status, byPath['ملف.txt'].added], ['modified', 1]);
  assert.deepEqual(byPath['sub/fresh.txt'], { path: 'sub/fresh.txt', status: 'untracked', added: 2, removed: 0 });

  const diff = await gitInfo.diffFile(root, 'a.txt');
  assert.deepEqual(diff.hunks, [{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 4, lines: [' one', '-two', '+TWO', ' three', '+four'] }]);
  assert.deepEqual((await gitInfo.diffFile(root, 'sub/fresh.txt')).hunks[0].lines, ['+1', '+2']);
  assert.deepEqual((await gitInfo.diffFile(root, '[id].tsx')).hunks[0].lines, ['-1', '+2']);
  await assert.rejects(gitInfo.diffFile(root, '../x'), code('PATH_OUTSIDE'));
});

test('git: مشروع داخل مجلد فرعي من الـ repo، و repo بدون commit، ومجلد مو git', async () => {
  const repo = makeFolder({ 'apps/web/a.txt': '1\n', 'other/b.txt': '1\n' });
  git(repo, 'init');
  const web = path.join(repo, 'apps', 'web');
  git(repo, 'add', 'apps/web/a.txt');
  const fresh = await gitInfo.status(web);
  assert.deepEqual(fresh.files.map((f) => [f.path, f.status]), [['a.txt', 'added']]);
  assert.deepEqual((await gitInfo.diffFile(web, 'a.txt')).hunks[0].lines, ['+1']);
  git(repo, 'commit', '-m', 'x');
  fs.writeFileSync(path.join(web, 'a.txt'), '2\n');
  fs.writeFileSync(path.join(repo, 'other', 'b.txt'), '2\n');
  assert.deepEqual((await gitInfo.status(web)).files, [{ path: 'a.txt', status: 'modified', added: 1, removed: 1 }]);
  assert.deepEqual(await searchFiles(web, '', { useGit: true }), ['a.txt']);
  // GIT_CEILING_DIRECTORIES حتى ما يلكي git مجلد .git فوق المجلد المؤقت
  process.env.GIT_CEILING_DIRECTORIES = tmp;
  assert.deepEqual(await gitInfo.status(makeFolder({ a: '1' })), { repo: false, branch: null, files: [] });
  delete process.env.GIT_CEILING_DIRECTORIES;
});
