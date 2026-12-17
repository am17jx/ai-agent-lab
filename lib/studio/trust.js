// مجلد المشروع ممكن يجي وياه إعدادات تشغّل أوامر لوحدها: hooks، أو سيرفرات MCP، أو صلاحيات جاهزة، أو إعدادات git.
// الترمينال يسأل «تثق بهذا المجلد؟» قبل ما يحمّلها، والـ SDK ما يسأل. فنفحصها هنا ونعرضها، والقرار للمستخدم
const fs = require('fs');
const os = require('os');
const path = require('path');
const { toPosix } = require('./paths');

const MAX_FILE = 8 * 1024 * 1024;
const MAX_DETAILS = 12;

// إعدادات git بالمشروع نفسه تقدر تشغّل برنامج مع أوامر عادية مثل status و diff
const RISKY_GIT = /^\s*(?:fsmonitor|hookspath|sshcommand|textconv|external|clean|smudge|process|command|driver)\s*=\s*(.+)$/gim;
const GIT_INCLUDE = /^\s*\[include/im;
const SAFE_GIT_VALUE = /^(?:false|true)?\s*$/i;

function readSmall(file) {
  try {
    if (fs.statSync(file).size > MAX_FILE) return { tooLarge: true };
    return { text: fs.readFileSync(file, 'utf8') };
  } catch {
    return null;
  }
}

const parse = (text) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
};

const hookCommands = (hooks) =>
  Object.entries(hooks ?? {}).flatMap(([event, groups]) =>
    (Array.isArray(groups) ? groups : []).flatMap((g) =>
      (Array.isArray(g?.hooks) ? g.hooks : []).map((h) => `${event}: ${h?.command ?? h?.url ?? h?.prompt ?? h?.type ?? '?'}`)
    )
  );

const mcpServers = (servers) =>
  Object.entries(servers ?? {}).map(([name, s]) => `${name}: ${s?.command ? [s.command, ...(s.args ?? [])].join(' ') : s?.url ?? '?'}`);

// مفاتيح ثانية بملف settings تشغّل برنامج أو تغيّر وين ينرسل الشغل
const PROGRAM_KEYS = ['apiKeyHelper', 'awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh', 'otelHeadersHelper', 'statusLine', 'fileSuggestion', 'enabledPlugins', 'extraKnownMarketplaces'];

function settingsItems(file, label) {
  const found = readSmall(file);
  if (!found) return [];
  const settings = found.text === undefined ? null : parse(found.text);
  if (!settings) return [{ kind: 'unreadable', file: label, details: [] }];
  const items = [];
  const add = (kind, details) => details.length && items.push({ kind, file: label, details });
  add('hooks', hookCommands(settings.hooks));
  add('mcp', mcpServers(settings.mcpServers));
  add('permissions', [
    ...(settings.permissions?.allow ?? []).map(String),
    ...(settings.permissions?.defaultMode ? [`defaultMode: ${settings.permissions.defaultMode}`] : []),
    ...(settings.permissions?.additionalDirectories ?? []).map((d) => `+ ${d}`),
  ]);
  add('env', Object.keys(settings.env ?? {}));
  add('programs', PROGRAM_KEYS.filter((k) => settings[k] !== undefined));
  return items;
}

function gitItems(dir, label) {
  const found = readSmall(path.join(dir, '.git', 'config'));
  if (!found?.text) return [];
  const risky = [...found.text.matchAll(RISKY_GIT)].filter((m) => !SAFE_GIT_VALUE.test(m[1])).map((m) => m[0].trim());
  if (GIT_INCLUDE.test(found.text)) risky.push('include');
  return risky.length ? [{ kind: 'git', file: `${label}.git/config`, details: risky }] : [];
}

// المجلد نفسه وكل اللي فوقه لحد جذر القرص
function withParents(root) {
  const dirs = [];
  for (let dir = root; ; dir = path.dirname(dir)) {
    dirs.push(dir);
    if (path.dirname(dir) === dir) return dirs;
  }
}

// كل شي يشتغل لوحده إذا حمّلنا إعدادات هذا المجلد. قائمة فاضية = ما يحتاج سؤال.
// المصادر (من التوثيق ومن التجربة): settings من المجلد نفسه بس، و skills لحد جذر الـ repo، و .mcp.json من كل المجلدات الأب
function findAutoRun(root, home = os.homedir()) {
  const dirs = withParents(root);
  const repo = dirs.find((d) => fs.existsSync(path.join(d, '.git')));
  const homes = [home, os.homedir()];
  const isHome = (dir) => homes.some((h) => path.relative(h, dir) === ''); // ~/.claude إعدادات المستخدم نفسه
  const labelOf = (dir) => (dir === root ? '' : `${toPosix(path.relative(root, dir))}/`);
  const items = [];

  if (!isHome(root)) {
    for (const name of ['settings.json', 'settings.local.json']) items.push(...settingsItems(path.join(root, '.claude', name), `.claude/${name}`));
  }
  // الـ skills والأوامر والـ agents تقدر تعطي نفسها صلاحيات، أو تشغّل أوامر لما تنستدعى
  for (const dir of repo ? dirs.slice(0, dirs.indexOf(repo) + 1) : [root]) {
    const found = isHome(dir) ? [] : ['skills', 'commands', 'agents'].filter((d) => fs.existsSync(path.join(dir, '.claude', d)));
    if (found.length) items.push({ kind: 'skills', file: `${labelOf(dir)}.claude/`, details: found });
  }
  for (const dir of dirs) {
    const mcp = readSmall(path.join(dir, '.mcp.json'));
    if (!mcp) continue;
    const parsed = mcp.text === undefined ? null : parse(mcp.text);
    const servers = mcpServers(parsed?.mcpServers);
    if (!parsed) items.push({ kind: 'unreadable', file: `${labelOf(dir)}.mcp.json`, details: [] });
    else if (servers.length) items.push({ kind: 'mcp', file: `${labelOf(dir)}.mcp.json`, details: servers });
  }
  if (repo) items.push(...gitItems(repo, labelOf(repo)));
  return items.map((i) => ({ ...i, details: i.details.slice(0, MAX_DETAILS).map((d) => d.slice(0, 300)), total: i.details.length }));
}

// المستخدم وافق على هذا المجلد (أو الـ repo مالته) من قبل بـ Claude Code نفسه؟ نقرا علامة الثقة بس من ~/.claude.json
function trustedInClaude(root, configDir = process.env.CLAUDE_CONFIG_DIR || os.homedir()) {
  const found = readSmall(path.join(configDir, '.claude.json'));
  const projects = found?.text ? parse(found.text)?.projects : null;
  if (!projects) return false;
  const repo = withParents(root).find((d) => fs.existsSync(path.join(d, '.git')));
  const wanted = [root, repo].filter(Boolean);
  return Object.entries(projects).some(([key, value]) => value?.hasTrustDialogAccepted === true && path.isAbsolute(key) && wanted.some((d) => path.relative(d, key) === ''));
}

module.exports = { findAutoRun, trustedInClaude };
