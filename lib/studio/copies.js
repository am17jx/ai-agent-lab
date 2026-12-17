// النسخ المعزولة: كل مهمة ممكن تشتغل على نسخة من المشروع (git worktree)، وملفات المستخدم ما تنلمس لحد ما يدمج.
//   - النسخة تبدي من حالة المشروع مثل ما هي هسه، وية التغييرات اللي بعدها بدون commit. نسوي منها commit داخلي
//     (base) بدون ما نلمس فرع المستخدم ولا الـ index مالته، ومربوط بـ refs/agent-lab/ حتى git ما يمسحه
//   - شغل الـ Agent = الفرق بين base وملفات النسخة. سوّى commit داخلها أو لا، نفس الشي
//   - الدمج يكتب بملفات المشروع مباشرة: ملف ما تغيّر عند المستخدم ينكتب، وملف تغيّر ينجرب دمجه، والمتعارض ما ينلمس
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fail } = require('./errors');
const { git, changesSince, diffFile } = require('./git');
const { tr } = require('./language');
const { isInside, isWindows, resolveInside } = require('./paths');
const { STUDIO_HOME, readJson, writeJson } = require('./store');

// برا مجلد البرنامج: وإلا الـ Agent يشوف node_modules و CLAUDE.md مال البرنامج نفسه
const COPIES_HOME = process.env.AGENT_LAB_COPIES ? path.resolve(process.env.AGENT_LAB_COPIES) : path.join(os.homedir(), '.agent-lab', 'copies');
const MAX_NEW = 200 * 1024 * 1024; // ملفات جديدة بدون commit: تنحفظ داخل git، فما نخليها تكبّره
const MAX_UNDO = 10;
const SLOW = 5 * 60_000;
const ME = { GIT_AUTHOR_NAME: 'Agent Lab', GIT_AUTHOR_EMAIL: 'agent-lab@localhost', GIT_COMMITTER_NAME: 'Agent Lab', GIT_COMMITTER_EMAIL: 'agent-lab@localhost' };

const COPY_PROMPT = `You are working in an isolated copy of the user's project (a git worktree made for this task). The user reviews your changes in the app and merges the files they want, so leave the files in their final state. Don't commit, switch branches, or edit the original project folder. Files that git ignores, such as node_modules and .env, are not in this copy: install dependencies here if you need them, and never copy secrets into tracked files.`;

const refOf = (id) => `refs/agent-lab/${id}`;
const line = ({ stdout }) => stdout.trim();
const errorOf = (err) => String(err.stderr || err.message).trim().slice(-400);
const hashOf = (data) => crypto.createHash('sha256').update(data).digest('hex');

// latin1 يحفظ كل بايت مثل ما هو، مهما كان ترميز الملف
const lf = (data) => data.toString('latin1').replace(/\r\n/g, '\n');
const isBinary = (data) => data.subarray(0, 8000).includes(0);
const sameText = (a, b) => a.equals(b) || (!isBinary(a) && !isBinary(b) && lf(a) === lf(b));
// نفس نهايات الأسطر اللي بملف المستخدم، وإلا الملف كله يبين متغيّر
function likeMine(data, mine) {
  if (isBinary(data) || !mine.includes('\n')) return data;
  const text = lf(data);
  return Buffer.from(mine.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text, 'latin1');
}

// index مؤقت: نسخة من مال المستخدم (حتى git ما يقرا كل الملفات من جديد)، وملفه الأصلي ما يتغير
async function withIndex(top, work, { empty = false } = {}) {
  const tmp = path.join(os.tmpdir(), `agent-lab-index-${crypto.randomUUID()}`);
  try {
    if (!empty) {
      const real = path.resolve(top, line(await git(top, ['rev-parse', '--git-path', 'index'])));
      if (fs.existsSync(real)) fs.copyFileSync(real, tmp);
    }
    return await work({ GIT_INDEX_FILE: tmp });
  } finally {
    fs.rmSync(tmp, { force: true });
    fs.rmSync(`${tmp}.lock`, { force: true });
  }
}

const commitTree = async (top, tree, parent, text) => line(await git(top, ['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', text], { env: ME }));

// commit داخلي بحالة الملفات هسه
async function snapshot(top) {
  const head = await git(top, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(line, () => null);
  const { stdout: conflicts } = await git(top, ['ls-files', '--unmerged', '-z']);
  if (conflicts) throw fail('NOT_READY', tr('المشروع بنص دمج وبيه ملفات متعارضة. حلّها أول', 'The project is in the middle of a merge with conflicting files. Resolve them first'));
  const { stdout } = await git(top, ['ls-files', '--others', '--exclude-standard', '-z']);
  const size = stdout.split('\0').filter(Boolean).reduce((n, f) => n + (fs.statSync(path.join(top, f), { throwIfNoEntry: false })?.size ?? 0), 0);
  if (size > MAX_NEW) throw fail('NOT_READY', tr('بالمشروع ملفات جديدة كبيرة (أكثر من 200 ميغا) بعدها بدون commit. سوّيلها commit أو ضيفها لـ .gitignore، وبعدها جرّب', "The project has large new files (over 200 MB) that aren't committed. Commit them or add them to .gitignore, then try again"));
  return withIndex(top, async (env) => {
    await git(top, ['add', '-A'], { env, timeout: SLOW });
    const tree = line(await git(top, ['write-tree'], { env }));
    if (head && tree === line(await git(top, ['rev-parse', `${head}^{tree}`]))) return head;
    return commitTree(top, tree, head, 'Agent Lab: project state when the copy was made');
  });
}

// محتوى ملف بـ commit. null: ما موجود بيه
async function blobAt(top, commit, file) {
  const { stdout } = await git(top, ['ls-tree', '-z', commit, '--', file], { literal: true });
  const m = /^(\d+) (\w+) ([0-9a-f]+)\t/.exec(stdout);
  if (!m) return null;
  if (m[2] !== 'blob' || m[1] === '120000') return { special: true }; // رابط، أو مشروع git داخل المشروع
  // --filters: مثل ما ينكتب على القرص (نهايات الأسطر، و LFS)
  const { stdout: data } = await git(top, ['cat-file', '--filters', `--path=${file}`, m[3]], { encoding: 'buffer' });
  return { data };
}

function readPlain(root, file) {
  const full = path.join(root, file);
  const stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) return { special: true };
  return { data: fs.readFileSync(full), mode: stat.mode };
}

// أقرب مجلد موجود لازم يكون داخل المشروع فعلًا: رابط يأشر لبرا ما نكتب من خلاله
function targetIn(root, file) {
  const full = path.resolve(root, file);
  if (!isInside(root, full) || full === path.resolve(root)) throw fail('PATH_OUTSIDE', tr('المسار خارج المشروع', 'The path is outside the project'));
  let dir = path.dirname(full);
  while (!fs.existsSync(dir)) dir = path.dirname(dir);
  resolveInside(root, path.relative(root, dir));
  return full;
}

function put(root, file, data, mode) {
  const full = targetIn(root, file);
  if (data === null) {
    fs.rmSync(full, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, data);
  if (mode !== undefined && !isWindows) fs.chmodSync(full, mode & 0o777);
}

// دمج ثلاثي للنص: الأصل، ومال المستخدم، ومال الـ Agent. null: متعارض
async function mergeText(top, base, mine, theirs) {
  if ([base, mine, theirs].some(isBinary)) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-lab-merge-'));
  try {
    const at = (name, data) => {
      fs.writeFileSync(path.join(dir, name), lf(data), 'latin1');
      return path.join(dir, name);
    };
    const { stdout } = await git(top, ['merge-file', '-p', at('mine', mine), at('base', base), at('theirs', theirs)], { encoding: 'buffer' });
    return likeMine(stdout, mine);
  } catch (err) {
    if (typeof err.code === 'number' && err.code > 0 && err.code < 128) return null; // عدد التعارضات
    throw err;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// isHelper(pid, sessionId): جلسة تحقق، مو صاحبة النسخة. isBusy(copy): جلسة من جلساتها تشتغل. closeSessions(copy): يسد عملياتها (Windows ما يحذف مجلد بيه عملية)
function createCopies({ home = STUDIO_HOME, root = COPIES_HOME, hub, projects, isBusy = () => false, isHelper = () => false, closeSessions = async () => {}, log = () => {}, now = Date.now }) {
  const file = path.join(home, 'copies.json');
  const backups = path.join(home, 'before-merge');
  let list;
  const all = () => {
    if (!list) {
      const data = readJson(file, null);
      list = Array.isArray(data?.copies) ? data.copies : [];
    }
    return list;
  };
  const save = () => writeJson(file, { version: 1, copies: all() });
  const changed = (pid, { files = false } = {}) => {
    save();
    hub?.publish('app', { op: 'copies', projectId: pid });
    if (files) hub?.publish('app', { op: 'files', projectId: pid });
  };
  // دمجين بنفس الوقت على نفس المشروع يخربون بعض
  const lanes = new Map();
  const oneByOne = (pid, work) => {
    const job = (lanes.get(pid) ?? Promise.resolve()).then(work);
    lanes.set(pid, job.catch(() => {}));
    return job;
  };

  function checkTrust(project) {
    const trust = projects.trustState(project);
    if (trust.needsTrust || !trust.safeGit) throw fail('NEEDS_TRUST', tr('هذا المشروع بيه إعدادات تشتغل لوحدها. راجعها ووافق عليها أول', 'This project has settings that run by themselves. Review and approve them first'));
  }

  async function topOf(project) {
    try {
      return path.resolve(project.path, line(await git(project.path, ['rev-parse', '--show-toplevel'])));
    } catch {
      throw fail('NOT_READY', tr('النسخة المعزولة تحتاج المشروع يكون git. شغّل git init بيه، أو اشتغل على ملفاته مباشرة', 'An isolated copy needs the project to be a git repository. Run git init in it, or work directly on its files'));
    }
  }

  function get(pid, id) {
    const copy = all().find((c) => c.id === id && c.projectId === pid);
    if (!copy) throw fail('COPY_NOT_FOUND', tr('النسخة مو موجودة', "The copy doesn't exist"));
    return copy;
  }

  const gone = (copy) => copy.removed || !fs.existsSync(copy.path);
  function usable(pid, id) {
    const copy = get(pid, id);
    if (gone(copy)) throw fail('COPY_NOT_FOUND', tr('هاي النسخة انحذفت', 'This copy was deleted'));
    return copy;
  }

  const ownersOf = (copy) => copy.sessions.filter((s) => !isHelper(copy.projectId, s));
  const ofSession = (id) => all().find((c) => c.sessions.includes(id));
  const changesOf = (copy) => changesSince(copy.path, copy.base);

  function pick(files, paths) {
    if (!Array.isArray(paths) || !paths.length) throw fail('INVALID_INPUT', tr('اختار ملف واحد على الأقل', 'Choose at least one file'));
    const known = new Map(files.map((f) => [f.path, f]));
    const missing = paths.find((p) => !known.has(p));
    if (missing !== undefined) throw fail('INVALID_INPUT', tr(`هذا الملف مو من تغييرات النسخة: ${missing}`, `This file isn't one of the copy's changes: ${missing}`));
    return [...new Set(paths)].map((p) => known.get(p));
  }

  // شنو راح يصير بالملف، بدون ما نكتب شي. force: المستخدم اختار نسخة الـ Agent رغم التعارض
  async function planFile(copy, name, force) {
    const theirs = readPlain(copy.path, name);
    const mine = readPlain(copy.top, name);
    const before = await blobAt(copy.top, copy.base, name);
    if (theirs?.special || mine?.special || before?.special) return { path: name, conflict: 'special' };
    targetIn(copy.top, name);
    if (theirs === null ? mine === null : mine && sameText(mine.data, theirs.data)) return { path: name, same: true };
    const write = { path: name, data: theirs && (mine ? likeMine(theirs.data, mine.data) : theirs.data), mode: theirs?.mode };
    const untouched = before === null ? mine === null : mine !== null && sameText(mine.data, before.data);
    if (untouched || force) return write;
    if (!mine) return { path: name, conflict: 'deleted' }; // المستخدم حذفه والـ Agent عدّله
    if (!theirs) return { path: name, conflict: 'changed' }; // المستخدم عدّله والـ Agent حذفه
    if (!before) return { path: name, conflict: 'exists' }; // كل واحد سوّى ملف بنفس الاسم
    const merged = await mergeText(copy.top, before.data, mine.data, theirs.data);
    return merged ? { path: name, data: merged, combined: true } : { path: name, conflict: 'both' };
  }

  // الملفات اللي اندمجت تصير جزء من base، فما تبين بالتغييرات مرة ثانية
  async function advance(copy, paths) {
    const tree = await withIndex(copy.path, async (env) => {
      await git(copy.path, ['read-tree', copy.base], { env });
      for (let i = 0; i < paths.length; i += 50) await git(copy.path, ['add', '-A', '-f', '--', ...paths.slice(i, i + 50)], { env, literal: true });
      return line(await git(copy.path, ['write-tree'], { env }));
    }, { empty: true });
    copy.base = await commitTree(copy.top, tree, copy.base, 'Agent Lab: merged into the project');
    await git(copy.top, ['update-ref', refOf(copy.id), copy.base]);
    // و index النسخة هم يعرفها، وإلا الملف الجديد يبقى يبين متغيّر
    for (let i = 0; i < paths.length; i += 50) await git(copy.path, ['add', '-A', '-f', '--', ...paths.slice(i, i + 50)], { literal: true });
  }

  return {
    ofSession,
    // رقم نسخة الجلسة إذا بعدها موجودة
    idOf(sessionId) {
      const copy = ofSession(sessionId);
      return copy && !copy.removed ? copy.id : null;
    },
    isCopyPath: (p) => isInside(root, p),
    // مجلد شغل الجلسة: نسختها إذا معزولة، وإلا المشروع نفسه
    folderOf: (project, sessionId) => ofSession(sessionId)?.cwd ?? project.path,
    foldersOf: (pid) => all().filter((c) => c.projectId === pid).map((c) => c.cwd),
    rootOf: (pid, id) => usable(pid, id).cwd,
    ownersOf: (pid, id) => ownersOf(usable(pid, id)),
    checkIdle(pid, id) {
      if (isBusy(usable(pid, id))) throw fail('NOT_READY', tr('الـ Agent بعده يشتغل بهاي النسخة. انتظره أو وقّفه أول', 'The agent is still working in this copy. Wait for it or stop it first'));
    },
    checkUsable(sessionId) {
      const copy = ofSession(sessionId);
      if (copy && gone(copy)) throw fail('NOT_READY', tr('نسخة هاي المهمة انحذفت، فكلامها للقراءة بس. ابدي مهمة جديدة', "This task's copy was deleted, so its conversation is read-only. Start a new task"));
    },

    get: (pid, id) => get(pid, id),

    async create(pid) {
      const project = projects.get(pid);
      checkTrust(project);
      const top = await topOf(project);
      const id = crypto.randomBytes(4).toString('hex');
      const dir = path.join(root, id, path.basename(top));
      const base = await snapshot(top);
      await git(top, ['update-ref', refOf(id), base]);
      try {
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        await git(top, ['-c', 'core.longpaths=true', '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--detach', dir, base], { timeout: SLOW });
      } catch (err) {
        await git(top, ['worktree', 'remove', '--force', dir]).catch(() => {});
        await git(top, ['update-ref', '-d', refOf(id)]).catch(() => {});
        fs.rmSync(path.dirname(dir), { recursive: true, force: true });
        throw fail('AGENT_FAILED', tr(`ما قدرت أسوي النسخة: ${errorOf(err)}`, `Couldn't make the copy: ${errorOf(err)}`));
      }
      const real = fs.realpathSync.native(dir);
      const cwd = path.join(real, path.relative(fs.realpathSync.native(top), project.path));
      fs.mkdirSync(cwd, { recursive: true }); // المشروع مجلد فرعي وكل ملفاته متجاهلة
      const copy = { id, projectId: pid, path: real, cwd, top, base, sessions: [], createdAt: now(), merges: [] };
      all().push(copy);
      changed(pid);
      return copy;
    },

    attach(copy, sessionId) {
      copy.sessions.push(sessionId);
      changed(copy.projectId);
    },

    // الجلسة انحذفت: ما تبقى إلها صلة بالنسخة. سجل النسخة المحذوفة يبقى بس حتى كلام جلساتها ينقرا
    detach(sessionId) {
      const copy = ofSession(sessionId);
      if (!copy) return;
      copy.sessions = copy.sessions.filter((s) => s !== sessionId);
      if (copy.removed && !ownersOf(copy).length) list = all().filter((c) => c !== copy);
      changed(copy.projectId);
    },

    async list(pid) {
      projects.entry(pid);
      const live = all().filter((c) => c.projectId === pid && !c.removed).sort((a, b) => b.createdAt - a.createdAt);
      return Promise.all(live.map(async (c) => {
        const info = { id: c.id, sessions: c.sessions, createdAt: c.createdAt, path: c.cwd, busy: isBusy(c), undo: c.merges.at(-1)?.entries.length ?? 0, files: 0, added: 0, removed: 0 };
        if (gone(c)) return { ...info, error: tr('مجلد النسخة ما موجود', "The copy's folder doesn't exist") };
        try {
          checkTrust(projects.get(pid));
          const files = await changesOf(c);
          const sum = (key) => files.reduce((n, f) => n + (f[key] ?? 0), 0);
          return { ...info, files: files.length, added: sum('added'), removed: sum('removed') };
        } catch (err) {
          return { ...info, error: errorOf(err) };
        }
      }));
    },

    async changes(pid, id) {
      const copy = usable(pid, id);
      checkTrust(projects.get(pid));
      return { repo: true, branch: null, files: await changesOf(copy) };
    },

    // آخر مرة تغيّر بيها ملف من ملفات المراجعة (المحذوفة ما نعرف وقتها)
    async touchedAt(pid, id) {
      const copy = usable(pid, id);
      const times = (await changesOf(copy)).map((f) => fs.statSync(path.join(copy.path, f.path), { throwIfNoEntry: false })?.mtimeMs ?? 0);
      return Math.max(0, ...times);
    },

    // جلسة انحذفت: إذا ما بقى بنسختها شي ينفع، تروح وياها. وإلا تبقى بالمراجعة
    async tidy(sessionId) {
      const copy = ofSession(sessionId);
      if (!copy) return;
      if (ownersOf(copy).length === 1 && !copy.removed) {
        await this.remove(copy.projectId, copy.id).catch((err) => err.code !== 'UNMERGED' && log(`Copy ${copy.id} was left in place: ${err.message}`));
      }
      this.detach(sessionId);
    },

    async diff(pid, id, name) {
      const copy = usable(pid, id);
      checkTrust(projects.get(pid));
      return diffFile(copy.path, name, { base: copy.base });
    },

    // dryRun: الخطة بس. force: ملفات متعارضة المستخدم اختار بيها نسخة الـ Agent
    merge: (pid, id, { paths, force = [], dryRun = false } = {}) => oneByOne(pid, async () => {
      const copy = usable(pid, id);
      checkTrust(projects.get(pid));
      if (!Array.isArray(force)) throw fail('INVALID_INPUT', tr('force لازم تكون قائمة ملفات', 'force must be a list of files'));
      if (isBusy(copy)) throw fail('NOT_READY', tr('الـ Agent بعده يشتغل بهاي النسخة. انتظره أو وقّفه، وبعدها ادمج', 'The agent is still working in this copy. Wait for it or stop it, then merge'));
      const plans = [];
      for (const f of pick(await changesOf(copy), paths)) plans.push(await planFile(copy, f.path, force.includes(f.path)));
      const ready = plans.filter((p) => !p.conflict);
      const result = {
        merged: ready.map((p) => p.path),
        combined: ready.filter((p) => p.combined).map((p) => p.path), // بيها تعديلات من الطرفين
        conflicts: plans.filter((p) => p.conflict).map((p) => ({ path: p.path, why: p.conflict })),
      };
      if (dryRun || !ready.length) return result;

      // نحفظ كل الملفات مثل ما هي أول، وبعدها نكتب
      const writes = ready.filter((p) => !p.same);
      const record = { id: `${copy.id}-${now()}`, at: now(), base: copy.base, entries: [] };
      const kept = path.join(backups, record.id);
      fs.mkdirSync(kept, { recursive: true });
      writes.forEach((p, i) => {
        const mine = readPlain(copy.top, p.path);
        if (mine) fs.writeFileSync(path.join(kept, String(i)), mine.data);
        record.entries.push({ path: p.path, had: Boolean(mine), hash: p.data === null ? null : hashOf(p.data) });
      });
      copy.merges.push(record);
      for (const old of copy.merges.splice(0, Math.max(0, copy.merges.length - MAX_UNDO))) fs.rmSync(path.join(backups, old.id), { recursive: true, force: true });
      save();
      for (const p of writes) put(copy.top, p.path, p.data, p.mode);
      await advance(copy, result.merged);
      changed(pid, { files: true });
      return result;
    }),

    // يرجّع ملفات المشروع مثل ما كانت قبل آخر دمج. إذا المستخدم عدّل وحدة منها بعده، ما نلمس شي
    undo: (pid, id) => oneByOne(pid, async () => {
      const copy = usable(pid, id);
      const last = copy.merges.at(-1);
      if (!last) throw fail('NOT_READY', tr('ما في دمج نرجع عنه', "There's no merge to undo"));
      const kept = path.join(backups, last.id);
      const now = (e) => {
        const mine = readPlain(copy.top, e.path);
        return mine === null ? null : mine.special ? 'special' : hashOf(mine.data);
      };
      const touched = last.entries.filter((e) => now(e) !== e.hash).map((e) => e.path);
      if (touched.length) throw fail('NOT_READY', tr(`تغيّرت بعد الدمج، فما أرجّعها حتى ما يضيع شغلك: ${touched.slice(0, 5).join('، ')}`, `Changed after the merge, so they aren't restored and your work isn't lost: ${touched.slice(0, 5).join(', ')}`));
      last.entries.forEach((e, i) => put(copy.top, e.path, e.had ? fs.readFileSync(path.join(kept, String(i))) : null));
      copy.base = last.base;
      await git(copy.top, ['update-ref', refOf(copy.id), copy.base]);
      copy.merges.pop();
      fs.rmSync(kept, { recursive: true, force: true });
      changed(pid, { files: true });
      return { files: last.entries.map((e) => e.path) };
    }),

    // يلغي شغل الـ Agent بهاي الملفات، داخل النسخة بس
    discard: (pid, id, paths) => oneByOne(pid, async () => {
      const copy = usable(pid, id);
      if (isBusy(copy)) throw fail('NOT_READY', tr('الـ Agent بعده يشتغل بهاي النسخة', 'The agent is still working in this copy'));
      const files = pick(await changesOf(copy), paths).map((f) => f.path);
      const before = [];
      for (const name of files) before.push(await blobAt(copy.top, copy.base, name));
      const special = files.find((name, i) => before[i]?.special || readPlain(copy.path, name)?.special);
      if (special) throw fail('NOT_READY', tr(`هذا رابط أو مشروع داخلي، وما يرجع من هنا: ${special}`, `This is a link or a nested project, and can't be undone from here: ${special}`));
      files.forEach((name, i) => put(copy.path, name, before[i]?.data ?? null));
      changed(pid, { files: true });
      return { files };
    }),

    // force: المستخدم يدري إن بيها تغييرات ما اندمجت
    remove: (pid, id, { force = false } = {}) => oneByOne(pid, async () => {
      const copy = get(pid, id);
      if (copy.removed) return;
      if (isBusy(copy)) throw fail('NOT_READY', tr('وقّف الـ Agent قبل ما تحذف نسخته', 'Stop the agent before you delete its copy'));
      const there = fs.existsSync(copy.path);
      if (there && !force && (await changesOf(copy)).length) throw fail('UNMERGED', tr('بهاي النسخة تغييرات ما اندمجت، وتضيع إذا انحذفت', "This copy has changes that weren't merged, and they're lost if it's deleted"));
      // نحذف مجلد كامل: لازم يكون بالضبط المجلد اللي سويناه إحنا
      const folder = path.join(root, copy.id);
      if (!/^[0-9a-f]{8}$/.test(copy.id) || (there && fs.realpathSync.native(folder) !== path.dirname(copy.path))) throw fail('PATH_OUTSIDE', tr('مجلد النسخة مو بمكانه', "The copy's folder isn't in its place"));
      await closeSessions(copy);
      const unregister = () => git(copy.top, ['worktree', 'remove', '--force', copy.path], { timeout: SLOW }).catch((err) => log(`worktree ${copy.id}: ${errorOf(err)}`));
      if (there) await unregister();
      try {
        fs.rmSync(folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
      } catch (err) {
        throw fail('NOT_READY', tr(`ما انحذف مجلد النسخة، في برنامج يستخدمه: ${err.message}`, `The copy's folder wasn't deleted because a program is using it: ${err.message}`));
      }
      const { stdout } = await git(copy.top, ['worktree', 'list', '--porcelain', '-z']).catch(() => ({ stdout: '' }));
      if (stdout.split('\0').some((l) => l.startsWith('worktree ') && path.resolve(l.slice(9)) === path.resolve(copy.path))) await unregister();
      await git(copy.top, ['update-ref', '-d', refOf(copy.id)]).catch(() => {});
      for (const m of copy.merges) fs.rmSync(path.join(backups, m.id), { recursive: true, force: true });
      Object.assign(copy, { removed: true, merges: [] });
      if (!ownersOf(copy).length) list = all().filter((c) => c !== copy);
      changed(pid);
    }),
  };
}

module.exports = { createCopies, snapshot, COPY_PROMPT, COPIES_HOME };
