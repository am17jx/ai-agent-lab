// git: الفرع، والملفات المتغيرة، والفروقات. الشي الوحيد اللي يغيّر هنا هو commitFiles، وما يصير إلا بطلب المستخدم
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { resolveInside, isInside } = require('./paths');

const TIMEOUT = 15_000;
const COMMIT_TIMEOUT = 5 * 60_000; // فحوصات المشروع قبل الـ commit ممكن تطوّل
const MAX_OUTPUT = 16 * 1024 * 1024;
const MAX_UNTRACKED_READ = 512 * 1024;
const MAX_DIFF_LINES = 4000;
// فرع جديد بدون أي commit: نقارن وية الشجرة الفاضية (رقمها ثابت بكل git)
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

// execFile بدون shell. الإعدادات: الأسماء العربية تطلع مثل ما هي، وما ينشتغل fsmonitor ولا يتغير ملف الـ index
// literal: المسارات أسماء مو أنماط، مثل ملف اسمه [id].tsx
function git(cwd, args, { env, timeout = TIMEOUT, literal = false, encoding = 'utf8', input } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      ['--no-optional-locks', ...(literal ? ['--literal-pathspecs'] : []), '-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', ...args],
      { cwd, timeout, maxBuffer: MAX_OUTPUT, windowsHide: true, encoding, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...env } },
      (err, stdout, stderr) => (err ? reject(Object.assign(err, { stdout: String(stdout), stderr: String(stderr) })) : resolve({ stdout, stderr }))
    );
    if (input !== undefined) {
      child.stdin.on('error', () => {}); // git طلع قبل ما يقرا كل الإدخال: السبب يجي من نتيجته
      child.stdin.end(input);
    }
  });
}

// null: مو مشروع git (أو git مو منصّب)
async function repoInfo(root) {
  try {
    const { stdout } = await git(root, ['rev-parse', '--show-prefix']);
    return { prefix: stdout.replace(/\r?\n$/, '') }; // مسار المشروع داخل الـ repo إذا كان مجلد فرعي منه
  } catch {
    return null;
  }
}

const hasCommits = (root) => git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(() => true, () => false);

const STATUS_NAMES = { M: 'modified', T: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'added' };

// porcelain v2 بـ -z: كل سجل ينتهي بـ NUL، والمنقول بعده سجل ثاني بالاسم القديم
function parseStatus(text, prefix = '') {
  const info = { branch: null, ahead: 0, behind: 0, files: [] };
  const strip = (p) => (prefix && p.startsWith(prefix) ? p.slice(prefix.length) : p);
  const records = text.split('\0');
  for (let i = 0; i < records.length; i++) {
    const line = records[i];
    if (line.startsWith('# branch.head ')) {
      const name = line.slice('# branch.head '.length);
      info.branch = name === '(detached)' ? null : name;
    } else if (line.startsWith('# branch.oid ')) {
      info.commit = line.slice('# branch.oid '.length, '# branch.oid '.length + 7);
    } else if (line.startsWith('# branch.ab ')) {
      const [, ahead, behind] = line.match(/\+(\d+) -(\d+)/) ?? [];
      info.ahead = Number(ahead ?? 0);
      info.behind = Number(behind ?? 0);
    } else if (line.startsWith('? ')) {
      info.files.push({ path: strip(line.slice(2)), status: 'untracked' });
    } else if (line.startsWith('u ')) {
      info.files.push({ path: strip(line.split(' ').slice(10).join(' ')), status: 'conflict' });
    } else if (line.startsWith('1 ') || line.startsWith('2 ')) {
      const parts = line.split(' ');
      const [x, y] = parts[1];
      const renamed = line.startsWith('2 ');
      const file = { path: strip(parts.slice(renamed ? 9 : 8).join(' ')), status: STATUS_NAMES[x !== '.' ? x : y] ?? 'modified' };
      if (y === 'D') file.status = 'deleted';
      if (renamed) file.from = strip(records[++i]);
      info.files.push(file);
    }
  }
  return info;
}

function parseNumstat(text, prefix = '') {
  const counts = new Map();
  const strip = (p) => (prefix && p.startsWith(prefix) ? p.slice(prefix.length) : p);
  const records = text.split('\0');
  for (let i = 0; i < records.length; i++) {
    const m = records[i].match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/);
    if (!m) continue;
    // المنقول: الاسم فاضي، وبعده سجلين: القديم ثم الجديد
    const name = m[3] || records[(i += 2)];
    counts.set(strip(name), m[1] === '-' ? { binary: true } : { added: Number(m[1]), removed: Number(m[2]) });
  }
  return counts;
}

function readUntracked(root, file) {
  try {
    const full = resolveInside(root, file);
    const stat = fs.statSync(full);
    if (!stat.isFile() || stat.size > MAX_UNTRACKED_READ) return null;
    const buffer = fs.readFileSync(full);
    return buffer.subarray(0, 8000).includes(0) ? null : buffer.toString('utf8');
  } catch {
    return null;
  }
}

const splitLines = (text) => {
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.map((l) => l.replace(/\r$/, ''));
};

async function status(root) {
  const repo = await repoInfo(root);
  if (!repo) return { repo: false, branch: null, files: [] };
  const base = (await hasCommits(root)) ? 'HEAD' : EMPTY_TREE;
  const [list, stat] = await Promise.all([
    git(root, ['status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all', '--', '.']),
    git(root, ['diff', '--no-ext-diff', '--no-textconv', '--numstat', '-z', base, '--', '.']),
  ]);
  const info = parseStatus(list.stdout, repo.prefix);
  const counts = parseNumstat(stat.stdout, repo.prefix);
  let budget = 200; // ما نقرا مئات الملفات الجديدة حتى نعد أسطرها
  for (const file of info.files) {
    if (file.status === 'untracked') {
      const text = budget-- > 0 ? readUntracked(root, file.path) : null;
      if (text !== null) Object.assign(file, { added: splitLines(text).length, removed: 0 });
    } else Object.assign(file, counts.get(file.path));
  }
  info.files.sort((a, b) => a.path.localeCompare(b.path));
  return { repo: true, ...info };
}

// نفس شكل structuredPatch اللي يرجعه الـ SDK: { oldStart, oldLines, newStart, newLines, lines: [' ..', '-..', '+..'] }
function parsePatch(text) {
  const hunks = [];
  let hunk;
  let total = 0;
  let truncated = false;
  for (const line of text.split('\n')) {
    const head = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (head) {
      hunk = { oldStart: Number(head[1]), oldLines: Number(head[2] ?? 1), newStart: Number(head[3]), newLines: Number(head[4] ?? 1), lines: [] };
      hunks.push(hunk);
    } else if (hunk && /^[ +-]/.test(line)) {
      if (++total > MAX_DIFF_LINES) truncated = true;
      else hunk.lines.push(line.replace(/\r$/, ''));
    }
  }
  return { hunks: hunks.filter((h) => h.lines.length), truncated };
}

// كل شي تغيّر بملفات المجلد عن commit معين، حتى لو صارت بينهم commits
async function changesSince(root, base) {
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '-z'];
  const [names, stat, fresh] = await Promise.all([
    git(root, [...diff, '--name-status', base]),
    git(root, [...diff, '--numstat', base]),
    git(root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const counts = parseNumstat(stat.stdout);
  const files = new Map();
  const records = names.stdout.split('\0');
  for (let i = 0; i + 1 < records.length; i += 2) files.set(records[i + 1], { path: records[i + 1], status: STATUS_NAMES[records[i][0]] ?? 'modified', ...counts.get(records[i + 1]) });
  let budget = 200;
  for (const name of fresh.stdout.split('\0').filter(Boolean)) {
    if (files.has(name)) {
      files.set(name, { path: name, status: 'modified' }); // انشال من الـ index والملف بعده موجود
      continue;
    }
    const text = budget-- > 0 ? readUntracked(root, name) : null;
    files.set(name, { path: name, status: 'added', ...(text !== null && { added: splitLines(text).length, removed: 0 }) });
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
}

// base: نقارن وية commit معين بدل آخر commit
async function diffFile(root, file, { base: from } = {}) {
  if (typeof file !== 'string' || !file || file.includes('\0') || path.isAbsolute(file) || !isInside(root, path.resolve(root, file))) {
    throw fail('PATH_OUTSIDE', tr('المسار خارج المشروع', 'The path is outside the project'));
  }
  const repo = await repoInfo(root);
  if (!repo) throw fail('INVALID_INPUT', tr('هذا المجلد مو مشروع git', "This folder isn't a git repository"));
  const base = from ?? ((await hasCommits(root)) ? 'HEAD' : EMPTY_TREE);
  // :(literal) حتى ما ينفهم الاسم كنمط، مثل ملف اسمه [id].tsx
  const spec = `:(literal)${file}`;
  const { stdout } = await git(root, ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', base, '--', spec]);
  if (stdout) {
    const binary = /^Binary files /m.test(stdout) && !/^@@ /m.test(stdout);
    return { path: file, binary, ...parsePatch(stdout) };
  }
  const tracked = await git(root, ['ls-files', '-z', '--', spec]);
  if (tracked.stdout) return { path: file, binary: false, hunks: [], truncated: false };
  const text = readUntracked(root, file);
  if (text === null) return { path: file, binary: true, hunks: [], truncated: false };
  const lines = splitLines(text);
  return {
    path: file,
    binary: false,
    hunks: lines.length ? [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, lines: lines.slice(0, MAX_DIFF_LINES).map((l) => `+${l}`) }] : [],
    truncated: lines.length > MAX_DIFF_LINES,
  };
}

// commit للملفات المختارة بس. اللي المستخدم حاطه بالـ index من قبل يبقى مثل ما هو
async function commitFiles(root, paths, message) {
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text || text.length > 5000) throw fail('INVALID_INPUT', tr('اكتب وصف الـ commit', 'Write a commit message'));
  const { files, repo } = await status(root);
  if (!repo) throw fail('INVALID_INPUT', tr('هذا المجلد مو مشروع git', "This folder isn't a git repository"));
  const known = new Map(files.map((f) => [f.path, f]));
  if (!Array.isArray(paths) || !paths.length || !paths.every((p) => known.has(p))) throw fail('INVALID_INPUT', tr('اختار من الملفات المتغيّرة', 'Choose from the changed files'));
  const picked = [...new Set(paths)].map((p) => known.get(p));
  if (picked.some((f) => f.status === 'conflict')) throw fail('NOT_READY', tr('في ملفات متعارضة. حلّها أول', 'There are conflicting files. Resolve them first'));
  const list = ['--pathspec-from-file=-', '--pathspec-file-nul'];
  const names = picked.flatMap((f) => (f.from ? [f.path, f.from] : [f.path])).join('\0'); // المنقول: الاسمين سوا
  const fresh = picked.filter((f) => f.status === 'untracked').map((f) => f.path).join('\0');
  try {
    if (fresh) await git(root, ['add', '-N', ...list], { literal: true, input: fresh });
    // الـ hooks مال المشروع تشتغل مثل الترمينال
    await git(root, ['commit', '--only', '-m', text, ...list], { literal: true, input: names, timeout: COMMIT_TIMEOUT });
  } catch (err) {
    if (fresh) await git(root, ['reset', '-q', ...list], { literal: true, input: fresh }).catch(() => {});
    throw fail('NOT_READY', tr(`ما صار الـ commit: ${String(err.stderr || err.stdout || err.message).trim().slice(-800)}`, `The commit failed: ${String(err.stderr || err.stdout || err.message).trim().slice(-800)}`));
  }
  const { stdout } = await git(root, ['rev-parse', '--short', 'HEAD']);
  return { commit: stdout.trim(), files: picked.length };
}

module.exports = { git, changesSince, commitFiles, status, diffFile, parseStatus, parseNumstat, parsePatch };
