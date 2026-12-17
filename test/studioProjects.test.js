// الاستوديو: اختيار المجلد، وقائمة المشاريع، والثقة، والحفظ
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createProjects } = require('../lib/studio/projects');
const { listFolder, createFolder, cleanPath, places } = require('../lib/studio/folders');
const { findAutoRun, trustedInClaude } = require('../lib/studio/trust');
const { detectStack, readBranch } = require('../lib/studio/stack');
const { readJson, writeJson } = require('../lib/studio/store');

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-projects-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const isWindows = process.platform === 'win32';
let counter = 0;
// مجلد جديد بيه هاي الملفات: { 'a/b.js': 'محتوى' }
function makeFolder(files = {}, name = `p${++counter}`) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}
const makeProjects = () => createProjects({ home: path.join(tmp, `home${++counter}`), userHome: path.join(tmp, 'user'), claudeConfigDir: path.join(tmp, 'claude-config') });
const code = (c) => (err) => err.code === c;

test('فتح مجلد يضيفه للقائمة، وفتحه مرة ثانية ما يكرره', () => {
  const projects = makeProjects();
  const dir = makeFolder({ 'package.json': '{"dependencies":{"react":"19"},"devDependencies":{"vite":"8"}}' }, 'my-app');
  const first = projects.open(dir);
  const again = projects.open(`"${dir}"`); // علامات التنصيص مال «نسخ كمسار»
  assert.equal(first.id, again.id);
  assert.equal(projects.list().length, 1);
  const shown = projects.describe(projects.get(first.id));
  assert.equal(shown.name, 'my-app');
  assert.deepEqual(shown.stack, ['React', 'Vite']);
  assert.equal(shown.exists, true);
  assert.equal(shown.needsTrust, false);
});

test('القائمة تنحفظ بملف وتنقرا من جديد، وحذف المشروع ما يلمس المجلد', () => {
  const home = path.join(tmp, 'persist');
  const dir = makeFolder({ 'a.txt': 'x' });
  const { id } = createProjects({ home, userHome: path.join(tmp, 'user') }).open(dir);
  const reopened = createProjects({ home, userHome: path.join(tmp, 'user') });
  assert.equal(reopened.list()[0].path, dir);
  reopened.remove(id);
  assert.equal(reopened.list().length, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'x');
  assert.throws(() => reopened.get(id), code('PROJECT_NOT_FOUND'));
  assert.throws(() => reopened.remove(id), code('PROJECT_NOT_FOUND'));
});

test('المجلدات العامة والمو موجودة والملفات تنرفض', () => {
  const userHome = makeFolder({}, 'user');
  const projects = createProjects({ home: path.join(tmp, 'h'), userHome });
  const file = path.join(makeFolder({ 'f.txt': '1' }), 'f.txt');
  assert.throws(() => projects.open(userHome), code('INVALID_FOLDER')); // المجلد الرئيسي
  assert.throws(() => projects.open(tmp), code('INVALID_FOLDER')); // فوق المجلد الرئيسي
  assert.throws(() => projects.open(path.parse(tmp).root), code('INVALID_FOLDER'));
  assert.throws(() => projects.open(file), code('INVALID_FOLDER'));
  assert.throws(() => projects.open(path.join(tmp, 'nope')), code('FOLDER_NOT_FOUND'));
  assert.throws(() => projects.open('my-app'), code('INVALID_FOLDER'));
  assert.throws(() => projects.open(''), code('INVALID_FOLDER'));
  assert.throws(() => projects.open('\\\\server\\share'), code('INVALID_FOLDER'));
  assert.throws(() => projects.open('//server/share'), code('INVALID_FOLDER'));
  assert.equal(projects.list().length, 0);
});

test('المشروع اللي انحذف مجلده يبقى بالقائمة بعلامة exists: false', () => {
  const projects = makeProjects();
  const dir = makeFolder({});
  const { id } = projects.open(dir);
  fs.rmSync(dir, { recursive: true });
  assert.equal(projects.describe(projects.list()[0]).exists, false);
  assert.equal(projects.describe(projects.entry(id)).exists, false);
  assert.throws(() => projects.get(id), code('FOLDER_NOT_FOUND'));
});

test('إعدادات تشتغل لوحدها: ينعرض شنو بيها ونسأل مرة وحدة', () => {
  const projects = makeProjects();
  const dir = makeFolder({
    '.claude/settings.json': JSON.stringify({
      hooks: { PostToolUse: [{ matcher: 'Edit', hooks: [{ type: 'command', command: 'npm run lint' }] }] },
      permissions: { allow: ['Bash(rm:*)'] },
    }),
    '.mcp.json': JSON.stringify({ mcpServers: { db: { command: 'node', args: ['db.js'] } } }),
  });
  const { id } = projects.open(dir);
  const before = projects.describe(projects.get(id));
  assert.equal(before.needsTrust, true);
  assert.deepEqual(before.autoRun.map((i) => [i.kind, i.details[0]]), [
    ['hooks', 'PostToolUse: npm run lint'],
    ['permissions', 'Bash(rm:*)'],
    ['mcp', 'db: node db.js'],
  ]);
  assert.equal(projects.trustState(projects.get(id)).loadSettings, false);
  projects.update(id, { trusted: false });
  assert.equal(projects.describe(projects.get(id)).needsTrust, false);
  assert.equal(projects.trustState(projects.get(id)).loadSettings, false);
  projects.update(id, { trusted: true });
  assert.equal(projects.trustState(projects.get(id)).loadSettings, true);
  assert.throws(() => projects.update(id, { trusted: 'yes' }), code('INVALID_INPUT'));
});

test('إعدادات git اللي تشغّل برنامج تنحسب، والعادية لا', () => {
  const normal = makeFolder({ '.git/config': '[core]\n\trepositoryformatversion = 0\n\tfsmonitor = false\n[remote "origin"]\n\turl = https://x.y/z.git\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n' });
  const risky = makeFolder({ '.git/config': '[core]\n\tfsmonitor = ./run.sh\n[filter "x"]\n\tclean = evil\n' });
  const included = makeFolder({ '.git/config': '[include]\n\tpath = ../evil\n' });
  assert.deepEqual(findAutoRun(normal, tmp), []);
  assert.deepEqual(findAutoRun(risky, tmp)[0].details, ['fsmonitor = ./run.sh', 'clean = evil']);
  assert.equal(findAutoRun(included, tmp)[0].kind, 'git');
});

test('من المجلد الأب: .mcp.json تنحسب، و settings ما تنحسب (ما تنحمّل من هناك)، وإعدادات المستخدم نفسه لا', () => {
  const home = makeFolder({ '.claude/settings.json': '{"hooks":{"Stop":[{"hooks":[{"command":"mine"}]}]}}' }, 'home-user');
  const parent = makeFolder({ '.claude/settings.json': '{"env":{"A":"1"}}', '.mcp.json': '{"mcpServers":{"x":{"url":"https://x.test"}}}', 'app/a.js': '' }, path.join('home-user', 'work'));
  const items = findAutoRun(path.join(parent, 'app'), home);
  assert.deepEqual(items.map((i) => [i.kind, i.file]), [['mcp', '../.mcp.json']]);
});

test('skills من فوق تنحسب لحد جذر الـ repo بس', () => {
  const outer = makeFolder({ '.claude/skills/x/SKILL.md': '', 'repo/.git/HEAD': '', 'repo/.claude/commands/a.md': '', 'repo/app/a.js': '' });
  const items = findAutoRun(path.join(outer, 'repo', 'app'), tmp);
  assert.deepEqual(items.map((i) => [i.kind, i.file, i.details]), [['skills', '../.claude/', ['commands']]]);
});

test('موافقة سابقة بـ Claude Code على نفس المجلد تكفي، والمجلد الأب ما يكفي', () => {
  const config = makeFolder({});
  const repo = makeFolder({ '.git/HEAD': '', '.mcp.json': '{"mcpServers":{"x":{"command":"x"}}}', 'app/a.js': '' });
  const write = (projects) => fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ projects }));
  assert.equal(trustedInClaude(repo, config), false); // الملف مو موجود
  write({ [repo.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true }, [tmp]: { hasTrustDialogAccepted: true } });
  assert.equal(trustedInClaude(repo, config), true);
  assert.equal(trustedInClaude(path.join(repo, 'app'), config), true); // نفس الـ repo
  write({ [repo]: { hasTrustDialogAccepted: false }, [tmp]: { hasTrustDialogAccepted: true } });
  assert.equal(trustedInClaude(repo, config), false);
  const projects = createProjects({ home: path.join(tmp, 'trust-home'), userHome: path.join(tmp, 'user'), claudeConfigDir: config });
  const { id } = projects.open(repo);
  assert.equal(projects.describe(projects.get(id)).needsTrust, true);
  write({ [repo]: { hasTrustDialogAccepted: true } });
  assert.deepEqual([projects.describe(projects.get(id)).needsTrust, projects.describe(projects.get(id)).trusted], [false, true]);
});

test('ملف إعدادات مكسور ينحسب يحتاج سؤال، مو يتجاهل', () => {
  const dir = makeFolder({ '.claude/settings.json': '{oops' });
  assert.equal(findAutoRun(dir, tmp)[0].kind, 'unreadable');
});

test('اقتراحات: مجلدات من تاريخ Claude Code، موجودة، ومو بالقائمة', () => {
  // مجلدات المجلد المؤقت تنحذف، فنمثّل المجلد المؤقت بمكان ثاني
  const projects = makeProjects();
  const opened = makeFolder({});
  projects.open(opened);
  const originalTmp = os.tmpdir;
  const elsewhere = makeFolder({}, 'fake-tmp');
  os.tmpdir = () => elsewhere;
  try {
    const a = makeFolder({ 'go.mod': '' });
    const list = projects.suggest([
      { cwd: a, lastModified: 5 },
      { cwd: a, lastModified: 9 },
      { cwd: opened, lastModified: 20 },
      { cwd: path.join(elsewhere), lastModified: 30 },
      { cwd: path.join(tmp, 'gone'), lastModified: 40 },
      { cwd: undefined, lastModified: 50 },
    ]);
    assert.deepEqual(list, [{ path: a, chats: 2, lastActivity: 9, name: path.basename(a), stack: ['Go'] }]);
  } finally {
    os.tmpdir = originalTmp;
  }
});

test('تصفح المجلدات: مجلدات بس، والمشاريع معلّمة، والمخفي ما يبين', async () => {
  const dir = makeFolder({ 'app/package.json': '{}', 'notes/a.txt': '', '.hidden/x': '', 'node_modules/x/y': '', 'file.txt': '' });
  const { folders, parent, project } = await listFolder(dir, tmp);
  assert.deepEqual(folders.map((f) => [f.name, f.project]), [['app', true], ['notes', false]]);
  assert.equal(parent, tmp);
  assert.equal(project, false);
  await assert.rejects(listFolder(path.join(dir, 'file.txt'), tmp), code('INVALID_FOLDER'));
  await assert.rejects(listFolder(path.join(dir, 'zzz'), tmp), code('FOLDER_NOT_FOUND'));
});

test('مجلد جديد: الاسم ينفحص، والموجود ما ينكتب فوقه', async () => {
  const dir = makeFolder({});
  const made = await createFolder(dir, '  مشروع جديد ', tmp);
  assert.equal(fs.statSync(made.path).isDirectory(), true);
  assert.equal(made.name, 'مشروع جديد');
  await assert.rejects(createFolder(dir, 'مشروع جديد', tmp), code('FOLDER_EXISTS'));
  for (const bad of ['', '..', 'a/b', 'a\\b', 'x:y', 'nul', 'end.', '.git', 5]) {
    await assert.rejects(createFolder(dir, bad, tmp), code('INVALID_FOLDER'), String(bad));
  }
});

test('المسار: ~ يصير المجلد الرئيسي، والقرص لحاله يصير جذره', async () => {
  assert.equal(cleanPath('~', tmp), tmp);
  assert.equal(cleanPath('~/x', tmp), path.join(tmp, 'x'));
  if (isWindows) {
    assert.equal(cleanPath('c:', tmp).toLowerCase(), 'c:\\');
    assert.throws(() => cleanPath('\\Windows', tmp), code('INVALID_FOLDER')); // بدون قرص
  }
  assert.equal((await places(tmp)).places[0].path, tmp);
});

test('نوع المشروع والفرع ينعرفون من الملفات', () => {
  const dir = makeFolder({ 'pyproject.toml': '', 'Dockerfile': '', '.git/HEAD': 'ref: refs/heads/feature/x\n' });
  assert.deepEqual(detectStack(dir), ['Python', 'Docker']);
  assert.equal(readBranch(dir), 'feature/x');
  assert.deepEqual(detectStack(makeFolder({ 'package.json': '{broken' })), ['Node.js']);
  assert.equal(readBranch(makeFolder({})), null);
  const worktree = makeFolder({ '.git': `gitdir: ${path.join(dir, '.git')}\n` });
  assert.equal(readBranch(worktree), 'feature/x');
});

test('الحفظ: الملف التالف ينحفظ باسم ثاني وما يوقف التطبيق', () => {
  const dir = makeFolder({ 'x.json': '{bad' });
  assert.deepEqual(readJson(path.join(dir, 'x.json'), { ok: 1 }), { ok: 1 });
  assert.equal(fs.readdirSync(dir).some((f) => f.startsWith('x.json.broken-')), true);
  writeJson(path.join(dir, 'sub', 'y.json'), { a: 'ب' });
  assert.deepEqual(readJson(path.join(dir, 'sub', 'y.json')), { a: 'ب' });
  assert.deepEqual(fs.readdirSync(path.join(dir, 'sub')), ['y.json']);
});

test('المجلد الفاضي غير المشروع اللي ما انعرف نوعه', () => {
  const { isBlank } = require('../lib/studio/stack');
  const dir = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'studio-blank-'));
  const put = (name) => require('fs').writeFileSync(require('path').join(dir, name), '');
  assert.equal(isBlank(dir), true);
  put('.gitignore'); put('README.md');
  assert.equal(isBlank(dir), true);
  put('up.ps1');
  assert.equal(isBlank(dir), false);
  assert.equal(isBlank(`${dir}-none`), false);
});
