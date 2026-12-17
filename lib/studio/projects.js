// المشاريع المفتوحة: قائمة مجلدات محفوظة بـ projects.json. فتح مشروع ما يغيّر شي بمجلده،
// وحذفه من القائمة ما يحذف أي ملف
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { fail } = require('./errors');
const { isWindows, isInside, isNetworkPath } = require('./paths');
const { cleanPath } = require('./folders');
const { tr } = require('./language');
const { readJson, writeJson, STUDIO_HOME } = require('./store');
const { detectStack, isBlank, readBranch } = require('./stack');
const { findAutoRun, trustedInClaude } = require('./trust');

const ID_PATTERN = /^[0-9a-f]{16}$/;
const MAX_SUGGESTIONS = 8;

const folderKey = (p) => (isWindows ? p.toLowerCase() : p);
const projectId = (p) => crypto.createHash('sha256').update(folderKey(p)).digest('hex').slice(0, 16);

// مجلدات واسعة: لو اشتغل الـ Agent بيها صار كل الجهاز قدامه
function isTooBroad(dir, home) {
  if (path.parse(dir).root === dir || isInside(dir, home)) return true; // جذر القرص، أو المجلد الرئيسي واللي فوقه
  const system = isWindows
    ? [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData]
    : ['/etc', '/usr', '/bin', '/sbin', '/var', '/System', '/Library'];
  return system.filter(Boolean).some((s) => isInside(s, dir));
}

// claudeConfigDir: وين ملف ~/.claude.json (الاختبارات تمرر مجلد مؤقت)
// isHidden(path): مجلدات البرنامج نفسه (النسخ المعزولة) ما تنقترح كمشاريع
function createProjects({ home = STUDIO_HOME, userHome = os.homedir(), claudeConfigDir, isHidden = () => false } = {}) {
  const file = path.join(home, 'projects.json');
  const load = () => {
    const data = readJson(file, { projects: [] });
    return Array.isArray(data.projects) ? data.projects : [];
  };
  const save = (projects) => writeJson(file, { version: 1, projects });

  // المشروع بالقائمة، حتى لو مجلده اختفى من الجهاز
  function entry(id) {
    const project = typeof id === 'string' && ID_PATTERN.test(id) ? load().find((p) => p.id === id) : undefined;
    if (!project) throw fail('PROJECT_NOT_FOUND', tr('المشروع مو بالقائمة', "The project isn't on the list"));
    return project;
  }

  // مشروع نكدر نشتغل بيه: بالقائمة، ومجلده موجود
  function get(id) {
    const project = entry(id);
    if (!fs.existsSync(project.path)) throw fail('FOLDER_NOT_FOUND', tr(`مجلد المشروع ما عاد موجود: ${project.path}`, `The project folder no longer exists: ${project.path}`));
    return project;
  }

  // قرار المستخدم هنا، وإذا بعده ما قرر: موافقته السابقة على نفس المجلد بـ Claude Code
  const trustOf = (project) => project.trusted ?? (trustedInClaude(project.path, claudeConfigDir) ? true : null);

  // شلون نشغّل الـ Agent بهذا المجلد: needsTrust = بيه إعدادات تشتغل لوحدها والمستخدم بعده ما قرر.
  // loadSettings = نحمّل إعدادات المشروع. safeGit = أوامر git ما تشغّل برنامج من المشروع بدون إذن
  // dir: نسخة معزولة من المشروع. إعدادات انضافت بيها والمشروع بعده ما موثوق، ما تنحمّل
  function trustState(project, dir = project.path) {
    const autoRun = findAutoRun(project.path, userHome);
    const trusted = trustOf(project);
    return {
      autoRun,
      trusted,
      needsTrust: autoRun.length > 0 && trusted === null,
      loadSettings: trusted === true || (autoRun.length === 0 && (dir === project.path || findAutoRun(dir, userHome).length === 0)),
      safeGit: trusted === true || !autoRun.some((i) => i.kind === 'git'),
    };
  }

  function describe(project) {
    const exists = fs.existsSync(project.path);
    const trust = exists ? trustState(project) : { autoRun: [], trusted: null, needsTrust: false };
    return {
      id: project.id,
      name: project.name,
      path: project.path,
      addedAt: project.addedAt,
      openedAt: project.openedAt,
      exists,
      stack: exists ? detectStack(project.path) : [],
      blank: exists && isBlank(project.path),
      branch: exists ? readBranch(project.path) : null,
      trusted: trust.trusted,
      needsTrust: trust.needsTrust,
      autoRun: trust.autoRun,
      rules: project.rules ?? [],
      settings: project.settings ?? null,
    };
  }

  function resolveFolder(input) {
    const dir = cleanPath(input, userHome);
    let real;
    try {
      real = fs.realpathSync.native(dir);
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'ENOTDIR') throw fail('FOLDER_NOT_FOUND', tr(`المجلد مو موجود: ${dir}`, `The folder doesn't exist: ${dir}`));
      if (err.code === 'EPERM' || err.code === 'EACCES') throw fail('FORBIDDEN', tr(`ما عندك صلاحية تفتح هذا المجلد: ${dir}`, `You don't have permission to open this folder: ${dir}`));
      throw err;
    }
    if (isNetworkPath(real)) throw fail('INVALID_FOLDER', tr('مجلدات الشبكة مو مدعومة، اختار مجلد على جهازك', "Network folders aren't supported. Choose a folder on your computer"));
    if (!fs.statSync(real).isDirectory()) throw fail('INVALID_FOLDER', tr(`هذا ملف، مو مجلد: ${dir}`, `This is a file, not a folder: ${dir}`));
    if (isTooBroad(real, userHome)) throw fail('INVALID_FOLDER', tr('هذا مجلد عام بالجهاز. اختار مجلد المشروع نفسه', 'This is a general folder on the computer. Choose the project folder itself'));
    return real;
  }

  return {
    get,
    entry,
    describe,
    trustState,
    list: () => load().sort((a, b) => String(b.openedAt).localeCompare(String(a.openedAt))),

    // يفتح مجلد: إذا موجود بالقائمة يرجعه، وإلا يضيفه
    open(input) {
      const real = resolveFolder(input);
      const projects = load();
      const id = projectId(real);
      const now = new Date().toISOString();
      let project = projects.find((p) => p.id === id);
      if (!project) {
        project = { id, path: real, name: path.basename(real), addedAt: now, trusted: null };
        projects.push(project);
      }
      project.openedAt = now;
      save(projects);
      return project;
    },

    // التغييرات المسموحة بس: الاسم، والثقة، وآخر إعدادات للمحادثة، والمهارات المطفية
    update(id, { name, trusted, settings, skills } = {}) {
      const projects = load();
      const project = projects.find((p) => p.id === id);
      if (!project) throw fail('PROJECT_NOT_FOUND', tr('المشروع مو بالقائمة', "The project isn't on the list"));
      if (name !== undefined) {
        if (typeof name !== 'string' || !name.trim() || name.length > 80) throw fail('INVALID_INPUT', tr('الاسم لازم يكون من 1 إلى 80 حرف', 'The name must be 1 to 80 characters'));
        project.name = name.trim();
      }
      if (trusted !== undefined) {
        if (typeof trusted !== 'boolean') throw fail('INVALID_INPUT', tr('trusted لازم يكون true أو false', 'trusted must be true or false'));
        project.trusted = trusted;
      }
      if (settings !== undefined) project.settings = settings;
      if (skills !== undefined) project.skills = skills;
      save(projects);
      return project;
    },

    // أوامر وافق عليها المستخدم «دائمًا» بهذا المشروع، مثل Bash(npm test:*)
    setRules(id, rules) {
      const projects = load();
      const project = projects.find((p) => p.id === id);
      if (!project) throw fail('PROJECT_NOT_FOUND', tr('المشروع مو بالقائمة', "The project isn't on the list"));
      if (!Array.isArray(rules) || rules.length > 200 || !rules.every((r) => typeof r === 'string' && r && r.length <= 2000)) throw fail('INVALID_INPUT', tr('rules لازم تكون قائمة نصوص', 'rules must be a list of texts'));
      project.rules = rules;
      save(projects);
      return project;
    },

    remove(id) {
      const projects = load();
      const rest = projects.filter((p) => p.id !== id);
      if (rest.length === projects.length) throw fail('PROJECT_NOT_FOUND', tr('المشروع مو بالقائمة', "The project isn't on the list"));
      save(rest);
    },

    // مجلدات اشتغل بيها المستخدم وية Claude Code من قبل ومو بالقائمة. sessions: من listSessions مال الـ SDK
    suggest(sessions) {
      const known = new Set(load().map((p) => folderKey(p.path)));
      const temp = folderKey(fs.realpathSync.native(os.tmpdir()));
      const byFolder = new Map();
      for (const s of sessions) {
        if (!s.cwd || isNetworkPath(s.cwd) || !path.isAbsolute(s.cwd)) continue;
        const key = folderKey(path.resolve(s.cwd));
        const entry = byFolder.get(key) ?? { path: path.resolve(s.cwd), chats: 0, lastActivity: 0 };
        entry.chats++;
        entry.lastActivity = Math.max(entry.lastActivity, s.lastModified ?? 0);
        byFolder.set(key, entry);
      }
      return [...byFolder.entries()]
        .filter(([key, e]) => !known.has(key) && !isInside(temp, key) && !isHidden(e.path) && !isTooBroad(e.path, userHome) && fs.existsSync(e.path))
        .map(([, e]) => ({ ...e, name: path.basename(e.path), stack: detectStack(e.path) }))
        .sort((a, b) => b.lastActivity - a.lastActivity)
        .slice(0, MAX_SUGGESTIONS);
    },
  };
}

module.exports = { createProjects, folderKey, projectId };
