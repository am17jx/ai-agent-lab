// النسخ المعزولة والدمج والـ commit، على git حقيقي بمجلدات مؤقتة
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCopies } = require('../lib/studio/copies');
const { commitFiles, status } = require('../lib/studio/git');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-copies-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const code = (c) => (err) => err.code === c;
let count = 0;
function world({ crlf = false, commit = true, sub = '' } = {}) {
  const dir = path.join(tmp, `w${++count}`);
  const top = path.join(dir, 'app');
  fs.mkdirSync(path.join(top, sub), { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: top, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q');
  git('config', 'user.name', 'Tester');
  git('config', 'user.email', 't@example.com');
  git('config', 'core.autocrlf', String(crlf));
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(top, name)), { recursive: true });
    fs.writeFileSync(path.join(top, name), text);
  };
  const read = (name) => (fs.existsSync(path.join(top, name)) ? fs.readFileSync(path.join(top, name), 'utf8') : null);
  write('a.txt', '1\n2\n3\n4\n5\n6\n7\n8\n9\n');
  write('b.txt', 'b\n');
  write('.gitignore', 'secret.env\n');
  if (commit) {
    git('add', '-A');
    git('commit', '-qm', 'first');
  }
  const state = { busy: false };
  const project = { id: 'p', path: path.join(top, sub) };
  const projects = { get: () => project, entry: () => project, trustState: () => ({ needsTrust: false, safeGit: true, ...state.trust }) };
  const options = { home: path.join(dir, 'home'), root: path.join(dir, 'copies'), projects, isBusy: () => state.busy };
  const copies = createCopies(options);
  const inCopy = (c, name, text) => {
    const full = path.join(c.path, name);
    if (text === null) fs.rmSync(full);
    else {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
    }
  };
  return { top, git, write, read, state, copies, options, inCopy };
}
const names = async (w, c) => (await w.copies.changes('p', c.id)).files.map((f) => `${f.status} ${f.path}`);

test('النسخة تاخذ التغييرات اللي بدون commit، وما تغيّر شي بمشروع المستخدم', async () => {
  const w = world();
  w.write('a.txt', 'changed\n');
  w.write('جديد.txt', 'new\n');
  w.write('secret.env', 'KEY=1');
  w.write('staged.txt', 's\n');
  w.git('add', 'staged.txt');
  const before = [w.git('status', '--porcelain'), w.git('rev-parse', 'HEAD'), w.git('branch', '--list')];
  const c = await w.copies.create('p');
  assert.equal(fs.readFileSync(path.join(c.path, 'a.txt'), 'utf8'), 'changed\n');
  assert.equal(fs.readFileSync(path.join(c.path, 'جديد.txt'), 'utf8'), 'new\n');
  assert.equal(fs.existsSync(path.join(c.path, 'secret.env')), false);
  assert.deepEqual(await names(w, c), []);
  assert.deepEqual([w.git('status', '--porcelain'), w.git('rev-parse', 'HEAD'), w.git('branch', '--list')], before);
});

test('الدمج: المختار بس يوصل للمشروع، والباقي يبقى بالنسخة، والتراجع يرجّع كل شي', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.inCopy(c, 'a.txt', 'agent\n');
  w.inCopy(c, 'b.txt', null);
  w.inCopy(c, 'src/[id].ts', 'x\n');
  assert.deepEqual(await names(w, c), ['modified a.txt', 'deleted b.txt', 'added src/[id].ts']);
  assert.equal(w.read('a.txt').startsWith('1'), true);

  const plan = await w.copies.merge('p', c.id, { paths: ['a.txt'], dryRun: true });
  assert.deepEqual([plan.merged, w.read('a.txt').startsWith('1')], [['a.txt'], true]);

  const done = await w.copies.merge('p', c.id, { paths: ['a.txt', 'src/[id].ts'] });
  assert.deepEqual(done, { merged: ['a.txt', 'src/[id].ts'], combined: [], conflicts: [] });
  assert.deepEqual([w.read('a.txt'), w.read('src/[id].ts'), w.read('b.txt')], ['agent\n', 'x\n', 'b\n']);
  assert.deepEqual(await names(w, c), ['deleted b.txt']);

  await w.copies.merge('p', c.id, { paths: ['b.txt'] });
  assert.equal(w.read('b.txt'), null);
  await w.copies.undo('p', c.id);
  assert.equal(w.read('b.txt'), 'b\n');
  await w.copies.undo('p', c.id);
  assert.deepEqual([w.read('a.txt').startsWith('1'), w.read('src/[id].ts')], [true, null]);
  assert.equal((await names(w, c)).length, 3);
  await assert.rejects(w.copies.undo('p', c.id), code('NOT_READY'));
});

test('المستخدم عدّل نفس الملف: مكان ثاني يندمج، ونفس المكان ما ينلمس إلا إذا هو اختار', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.inCopy(c, 'a.txt', '1\n2\n3\n4\n5\n6\n7\n8\nAGENT\n');
  w.inCopy(c, 'b.txt', 'agent\n');
  w.inCopy(c, 'same-name.txt', 'agent\n');
  w.write('a.txt', 'MINE\n2\n3\n4\n5\n6\n7\n8\n9\n');
  w.write('b.txt', 'mine\n');
  w.write('same-name.txt', 'mine\n');
  const done = await w.copies.merge('p', c.id, { paths: ['a.txt', 'b.txt', 'same-name.txt'] });
  assert.deepEqual(done, { merged: ['a.txt'], combined: ['a.txt'], conflicts: [{ path: 'b.txt', why: 'both' }, { path: 'same-name.txt', why: 'exists' }] });
  assert.equal(w.read('a.txt'), 'MINE\n2\n3\n4\n5\n6\n7\n8\nAGENT\n');
  assert.deepEqual([w.read('b.txt'), w.read('same-name.txt')], ['mine\n', 'mine\n']);

  await w.copies.merge('p', c.id, { paths: ['b.txt'], force: ['b.txt'] });
  assert.equal(w.read('b.txt'), 'agent\n');
  await w.copies.undo('p', c.id);
  assert.equal(w.read('b.txt'), 'mine\n'); // حتى اللي كان بدون commit يرجع
});

test('التراجع ما يمسح شغل صار بعد الدمج', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.inCopy(c, 'a.txt', 'agent\n');
  w.inCopy(c, 'b.txt', 'agent\n');
  await w.copies.merge('p', c.id, { paths: ['a.txt', 'b.txt'] });
  w.write('a.txt', 'agent + mine\n');
  await assert.rejects(w.copies.undo('p', c.id), code('NOT_READY'));
  assert.deepEqual([w.read('a.txt'), w.read('b.txt')], ['agent + mine\n', 'agent\n']);
});

test('نهايات الأسطر: ملف LF يبقى LF و CRLF يبقى CRLF، وترميز غير UTF-8 ما يخرب', async () => {
  const w = world({ crlf: true });
  fs.writeFileSync(path.join(w.top, 'old.txt'), Buffer.from([0xc7, 0xe1, 0x0a, 0x62, 0x0a]));
  w.write('crlf.txt', 'x\r\ny\r\n');
  const c = await w.copies.create('p');
  w.inCopy(c, 'a.txt', 'one\r\ntwo\r\n');
  w.inCopy(c, 'crlf.txt', 'x\nz\n');
  w.inCopy(c, 'old.txt', Buffer.from([0xc7, 0xe1, 0x0a, 0x63, 0x0a]));
  await w.copies.merge('p', c.id, { paths: ['a.txt', 'crlf.txt', 'old.txt'] });
  assert.deepEqual([w.read('a.txt'), w.read('crlf.txt')], ['one\ntwo\n', 'x\r\nz\r\n']);
  assert.deepEqual([...fs.readFileSync(path.join(w.top, 'old.txt'))], [0xc7, 0xe1, 0x0a, 0x63, 0x0a]);
});

test('الـ Agent سوّى commit داخل النسخة: شغله يبقى يبين ويندمج', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.inCopy(c, 'a.txt', 'agent\n');
  execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@x', 'commit', '-qam', 'wip'], { cwd: c.path });
  assert.deepEqual(await names(w, c), ['modified a.txt']);
  await w.copies.merge('p', c.id, { paths: ['a.txt'] });
  assert.deepEqual([w.read('a.txt'), await names(w, c)], ['agent\n', []]);
});

test('الرفض يرجّع الملف بالنسخة بس', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.inCopy(c, 'a.txt', 'agent\n');
  w.inCopy(c, 'new.txt', 'n\n');
  w.inCopy(c, 'b.txt', null);
  await w.copies.discard('p', c.id, ['a.txt', 'new.txt', 'b.txt']);
  assert.deepEqual(await names(w, c), []);
  assert.equal(fs.existsSync(path.join(c.path, 'new.txt')), false);
});

test('الحذف: يرفض إذا بيها شغل ما اندمج، وبعده ما يبقى أثر بـ git، وسجل الجلسة يبقى', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.copies.attach(c, 's1');
  w.inCopy(c, 'a.txt', 'agent\n');
  await assert.rejects(w.copies.remove('p', c.id), code('UNMERGED'));
  w.state.busy = true;
  await assert.rejects(w.copies.remove('p', c.id, { force: true }), code('NOT_READY'));
  await assert.rejects(w.copies.merge('p', c.id, { paths: ['a.txt'] }), code('NOT_READY'));
  w.state.busy = false;
  await w.copies.remove('p', c.id, { force: true });
  assert.equal(fs.existsSync(path.dirname(c.path)), false);
  assert.equal(w.git('worktree', 'list').trim().split('\n').length, 1);
  assert.equal(w.git('for-each-ref', 'refs/agent-lab').trim(), '');
  assert.deepEqual(await w.copies.list('p'), []);
  assert.throws(() => w.copies.checkUsable('s1'), code('NOT_READY'));
  const again = createCopies(w.options); // من القرص
  assert.equal(again.folderOf({ path: 'x' }, 's1'), c.cwd);
  again.detach('s1');
  assert.equal(again.folderOf({ path: 'x' }, 's1'), 'x');
});

test('مشروع داخل repo أكبر، ومشروع بدون أي commit، ومجلد مو git، ومشروع بعده ما انوثق بيه', async () => {
  const sub = world({ sub: 'packages/web' });
  const c = await sub.copies.create('p');
  assert.equal(path.relative(c.path, c.cwd), path.join('packages', 'web'));
  sub.inCopy(c, 'packages/web/x.ts', 'x\n');
  await sub.copies.merge('p', c.id, { paths: ['packages/web/x.ts'] });
  assert.equal(sub.read('packages/web/x.ts'), 'x\n');

  const fresh = world({ commit: false });
  const f = await fresh.copies.create('p');
  assert.equal(fs.existsSync(path.join(f.path, 'a.txt')), true);

  const plain = world();
  fs.rmSync(path.join(plain.top, '.git'), { recursive: true, force: true });
  await assert.rejects(plain.copies.create('p'), code('NOT_READY'));

  const shy = world();
  shy.state.trust = { safeGit: false };
  await assert.rejects(shy.copies.create('p'), code('NEEDS_TRUST'));
});

test('المسارات: بس من تغييرات النسخة، ومجلد مربوط ببرا ما ينكتب من خلاله', async () => {
  const w = world();
  const c = await w.copies.create('p');
  w.inCopy(c, 'out/x.txt', 'x\n');
  await assert.rejects(w.copies.merge('p', c.id, { paths: ['../x'] }), code('INVALID_INPUT'));
  const outside = fs.mkdtempSync(path.join(tmp, 'outside-'));
  fs.symlinkSync(outside, path.join(w.top, 'out'), 'junction');
  await assert.rejects(w.copies.merge('p', c.id, { paths: ['out/x.txt'] }), code('PATH_OUTSIDE'));
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('commit للمختار بس، والـ index مال المستخدم يبقى، وفشل الـ hook يوصل سببه', async () => {
  const w = world();
  w.write('a.txt', 'A\n');
  w.write('b.txt', 'B\n');
  w.write('new [1].txt', 'n\n');
  w.write('mine.txt', 'm\n');
  w.git('add', 'mine.txt');
  await assert.rejects(commitFiles(w.top, ['a.txt'], '  '), code('INVALID_INPUT'));
  await assert.rejects(commitFiles(w.top, ['nope.txt'], 'x'), code('INVALID_INPUT'));
  const done = await commitFiles(w.top, ['a.txt', 'new [1].txt'], 'وصف عربي\n\nتفاصيل');
  assert.equal(done.files, 2);
  assert.equal(w.git('log', '-1', '--format=%s').trim(), 'وصف عربي');
  assert.deepEqual((await status(w.top)).files.map((f) => [f.path, f.status]), [['b.txt', 'modified'], ['mine.txt', 'added']]);

  fs.writeFileSync(path.join(w.top, '.git/hooks/pre-commit'), '#!/bin/sh\necho "lint failed" >&2\nexit 1\n', { mode: 0o755 });
  w.write('late.txt', 'l\n');
  await assert.rejects(commitFiles(w.top, ['late.txt'], 'x'), (err) => err.code === 'NOT_READY' && err.message.includes('lint failed'));
  assert.equal((await status(w.top)).files.find((f) => f.path === 'late.txt').status, 'untracked');
});
