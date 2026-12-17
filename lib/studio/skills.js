// المهارات (skills): مجلد بيه SKILL.md، وهو تعليمات جاهزة لنوع شغل. Claude يقرا أسماءها وأوصافها، ويحمّل وحدة لما يحتاجها،
// أو المستخدم يستدعيها بـ /اسمها. هنا نعرض كل اللي يشوفه Claude بالمشروع، ونطفي وحدة لهذا المشروع، وننشئ جديدة.
// الأسماء والمفاتيح مأخوذة من تجربة Claude Code نفسه:
//   مشروع ومستخدم: /name من SKILL.md (وإذا بيه مسافة، اسم المجلد)، وتنطفي باسم المجلد
//   claude.ai (مجلد synced): ‏/anthropic-skills:المجلد دائمًا يشتغل، وتنطفي بنفس الاسم
//   إضافة: ‏/plugin:name، وما تنطفي وحدة وحدة
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { folderKey } = require('./projects');
const { isInside, toPosix, resolveInside, makeInside } = require('./paths');

const MAX_FILE = 512 * 1024;
const MAX_FILES = 100; // ملفات مهارة وحدة بالعرض
const MAX_BODY = 50_000;
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CLOUD = 'anthropic-skills';

// ---- قراءة SKILL.md ----
const unquote = (value) => {
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value);
    } catch {
      return value.replace(/^"|"$/g, '');
    }
  }
  if (value.startsWith("'")) return value.replace(/^'|'$/g, '').replace(/''/g, "'");
  return value.replace(/\s+#.*$/, '');
};

// الجزء اللي نحتاجه من YAML بس: مفاتيح بأول السطر، ونص على أكثر من سطر (عادي، أو > ، أو |)
function parseSkill(text) {
  const match = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  const body = (match ? text.slice(match[0].length) : text).trim();
  const data = {};
  const lines = match ? match[1].split(/\r?\n/) : [];
  for (let i = 0; i < lines.length; i++) {
    const [, key, first] = /^([\w-]+):[ \t]*(.*)$/.exec(lines[i]) ?? [];
    if (!key) continue;
    const more = [];
    while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) more.push(lines[++i].trim());
    const block = /^[>|][+-]?\d?$/.exec(first.trim());
    data[key] = block ? more.join(first[0] === '|' ? '\n' : ' ').trim() : unquote([first.trim(), ...more].join(' ').trim());
  }
  return { data, body };
}

function readText(file) {
  try {
    if (fs.statSync(file).size > MAX_FILE) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function readObject(file) {
  try {
    const value = JSON.parse(readText(file));
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

// مجلدات بيها SKILL.md. اللي اسمه يبدي بنقطة (سلة المحذوفات، ونسخ قديمة) مو مهارة
function skillFolders(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => !n.startsWith('.') && fs.existsSync(path.join(dir, n, 'SKILL.md'))).sort();
}

function filesOf(dir) {
  const found = [];
  const walk = (at, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(at, { withFileTypes: true });
    } catch {
      // مجلد ما ينقرا: الباقي يبقى
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= MAX_FILES) return;
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(at, e.name);
      if (e.isDirectory() && depth < 5) walk(full, depth + 1);
      else if (e.isFile() && full !== path.join(dir, 'SKILL.md')) found.push(toPosix(path.relative(dir, full)));
    }
  };
  walk(dir, 0);
  return found;
}

// claudeHome: مجلد ~/.claude (الاختبارات تمرر مجلد مؤقت)
function createSkills({ projects, hub, userHome = os.homedir(), claudeHome = process.env.CLAUDE_CONFIG_DIR || path.join(userHome, '.claude') }) {
  const userDir = path.join(claudeHome, 'skills');
  const versions = new Map(); // المشروع ← كم مرة تغيّرت مهاراته من هنا
  let shared = 0;

  // مجلد المشروع، واللي فوقه لحد جذر الـ repo، بنفس اللي يقراه Claude. مجلد المستخدم إله قسمه
  function projectDirs(root) {
    const dirs = [];
    for (let dir = root; ; dir = path.dirname(dir)) {
      dirs.push(dir);
      if (fs.existsSync(path.join(dir, '.git'))) break;
      if (path.dirname(dir) === dir) return [root]; // مو repo
    }
    return dirs.filter((dir) => path.relative(userHome, dir) !== '');
  }

  function plugins(project) {
    const enabled = readObject(path.join(claudeHome, 'settings.json')).enabledPlugins ?? {};
    const installed = readObject(path.join(claudeHome, 'plugins', 'installed_plugins.json')).plugins ?? {};
    return Object.entries(installed).flatMap(([key, entries]) => {
      if (enabled[key] !== true || !Array.isArray(entries)) return [];
      const entry = entries.find((e) => typeof e?.installPath === 'string' && (!e.projectPath || folderKey(path.resolve(e.projectPath)) === folderKey(project.path)));
      return entry ? [{ plugin: key.split('@')[0], dir: path.join(entry.installPath, 'skills') }] : [];
    });
  }

  function places(project) {
    const own = projectDirs(project.path).map((root) => ({ source: 'project', root, dir: path.join(root, '.claude', 'skills') }));
    let synced = [];
    try {
      synced = fs.readdirSync(path.join(userDir, 'synced')).filter((n) => !n.startsWith('.')).map((n) => ({ source: 'claude', dir: path.join(userDir, 'synced', n) }));
    } catch {
      // ما مربوطة مهارات claude.ai
    }
    return [...own, { source: 'user', dir: userDir }, ...synced, ...plugins(project).map((p) => ({ source: 'plugin', ...p }))];
  }

  function describe(project, { source, root, dir, plugin }, folder) {
    const full = path.join(dir, folder);
    let file = path.join(full, 'SKILL.md');
    // مجلد المشروع ممكن يجي من غيرنا: رابط بيه يأشر لملف برا ما نقراه
    if (root) {
      try {
        file = resolveInside(root, toPosix(path.relative(root, file)));
      } catch {
        return null;
      }
    }
    const text = readText(file);
    if (text === null) return null;
    const { data, body } = parseSkill(text);
    const name = data.name && !/\s/.test(data.name) ? data.name : folder;
    const key = source === 'claude' ? `${CLOUD}:${folder}` : plugin ? `${plugin}:${folder}` : folder;
    const own = project.skills?.[key];
    return {
      id: `${source}:${key}`,
      key,
      source,
      plugin: plugin ?? null,
      name,
      command: data['user-invocable'] === 'false' ? null : source === 'claude' ? key : plugin ? `${plugin}:${name}` : name,
      description: data.description || body.split(/\r?\n\s*\r?\n/)[0].replace(/^#+\s*/, '').slice(0, 1024),
      hint: data['argument-hint'] ?? '',
      auto: data['disable-model-invocation'] !== 'true', // Claude يستخدمها لوحده لما تنفع
      // مهارة المستخدم المطفية تطفي وياها اللي بنفس اسمها من claude.ai، إلا إذا هاي مكتوبة on
      on: own ? own !== 'off' : !(source === 'claude' && project.skills?.[folder] === 'off'),
      switchable: source !== 'plugin',
      path: root && isInside(project.path, full) ? toPosix(path.relative(project.path, path.join(full, 'SKILL.md'))) : null, // ينفتح بلوحة الملفات
      location: path.join(full, 'SKILL.md'),
      body,
      folder: full,
    };
  }

  function all(project) {
    const found = new Map();
    for (const place of places(project)) {
      for (const folder of skillFolders(place.dir)) {
        const skill = describe(project, place, folder);
        if (skill && !found.has(skill.id)) found.set(skill.id, skill); // الأقرب للمشروع أول
      }
    }
    return [...found.values()];
  }

  function find(project, id) {
    const skill = all(project).find((s) => s.id === id);
    if (!skill) throw fail('SKILL_NOT_FOUND', tr('هاي المهارة ما عادت موجودة', 'This skill no longer exists'));
    return skill;
  }

  const brief = ({ body, folder, key, ...skill }) => skill;

  function changed(pid, everywhere = false) {
    if (everywhere) shared++;
    versions.set(pid, (versions.get(pid) ?? 0) + 1);
    hub?.publish('app', { op: 'skills', projectId: pid });
  }

  return {
    // loaded: مهارات المشروع نفسه تنحمّل. لا: المستخدم بعده ما وافق على إعداداته
    list(pid) {
      const project = projects.get(pid);
      return { skills: all(project).map(brief), loaded: projects.trustState(project).loadSettings };
    },

    get(pid, id) {
      const skill = find(projects.get(pid), id);
      return { ...brief(skill), body: skill.body, files: filesOf(skill.folder) };
    },

    setOn(pid, id, on) {
      if (typeof on !== 'boolean') throw fail('INVALID_INPUT', tr('on لازم يكون true أو false', 'on must be true or false'));
      const project = projects.get(pid);
      const skill = find(project, id);
      if (!skill.switchable) throw fail('INVALID_INPUT', tr('مهارة الإضافة ما تنطفي وحدها. طفّي الإضافة كلها من Claude', "A plugin's skill can't be turned off on its own. Turn off the whole plugin from Claude"));
      const next = { ...project.skills };
      const twins = all(project).filter((s) => s.source === 'claude' && s.key === `${CLOUD}:${skill.key}`);
      for (const twin of twins) next[twin.key] = twin.on ? 'on' : 'off'; // تبقى مثل ما هي
      next[skill.key] = on ? 'on' : 'off';
      // on بس إذا أكو سبب يطفيها
      for (const key of Object.keys(next)) if (next[key] === 'on' && next[key.slice(CLOUD.length + 1)] !== 'off') delete next[key];
      projects.update(pid, { skills: next });
      changed(pid);
      return brief(find(projects.get(pid), id));
    },

    // scope: project (تنحفظ بملفاته وتروح وياه)، أو user (بكل مشاريع هذا الجهاز)
    create(pid, { name, description, body, scope } = {}) {
      const project = projects.get(pid);
      if (typeof name !== 'string' || name.length > 64 || !NAME.test(name)) throw fail('INVALID_INPUT', tr('الاسم بأحرف إنكليزية صغيرة وأرقام، وبينهم شرطة: مثل api-style', 'The name uses small English letters and numbers, separated by hyphens: such as api-style'));
      if (typeof description !== 'string' || !description.trim() || description.length > 1024) throw fail('INVALID_INPUT', tr('اكتب متى تنفع المهارة، بأقل من 1024 حرف', 'Write when the skill is useful, in fewer than 1024 characters'));
      if (typeof body !== 'string' || !body.trim() || body.length > MAX_BODY) throw fail('INVALID_INPUT', tr(`اكتب التعليمات، بأقل من ${MAX_BODY} حرف`, `Write the instructions, in fewer than ${MAX_BODY} characters`));
      if (scope !== 'project' && scope !== 'user') throw fail('INVALID_INPUT', tr('scope لازم يكون project أو user', 'scope must be project or user'));
      const dir = scope === 'user' ? userDir : makeInside(project.path, '.claude/skills');
      fs.mkdirSync(dir, { recursive: true });
      const folder = path.join(dir, name);
      try {
        fs.mkdirSync(folder);
      } catch (err) {
        if (err.code === 'EEXIST') throw fail('FOLDER_EXISTS', tr(`أكو مهارة اسمها ${name} بهذا المكان`, `There's already a skill called ${name} in this place`));
        throw err;
      }
      // نص JSON هو نص YAML صحيح بين علامتي اقتباس
      fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${JSON.stringify(description.trim().replace(/\s+/g, ' '))}\n---\n\n${body.trim()}\n`, 'utf8');
      changed(pid, scope === 'user');
      return brief(find(projects.get(pid), `${scope}:${name}`));
    },

    // للجلسات: شنو مطفي، ورقم يتغير وية كل تغيير حتى العملية المفتوحة تعرف إنها قديمة
    forSession: (project) => ({ skillOverrides: project.skills ?? {}, skillsVersion: `${shared}:${versions.get(project.id) ?? 0}` }),
  };
}

module.exports = { createSkills, parseSkill };
