// تصفح مجلدات الجهاز لاختيار مشروع. المتصفح ما يعطي المسار الكامل لأي مجلد يختاره المستخدم، فالسيرفر هو اللي يعرضها.
// أسماء مجلدات بس: ما ينقرا محتوى أي ملف من هنا
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { isWindows, isNetworkPath } = require('./paths');
const { looksLikeProject } = require('./stack');

const MAX_FOLDERS = 400;
// قرص شبكة مفصول أو مجلد OneDrive مو محمّل ممكن يعلّق: ما ننتظر أكثر من هذا
const PEEK_TIMEOUT = 600;
const HIDDEN = new Set(['node_modules', '$Recycle.Bin', 'System Volume Information', '$RECYCLE.BIN', 'Recovery', 'PerfLogs']);

const withTimeout = (promise, fallback, ms = PEEK_TIMEOUT) => {
  let timer;
  return Promise.race([
    promise.catch(() => fallback),
    new Promise((resolve) => { timer = setTimeout(resolve, ms, fallback); }),
  ]).finally(() => clearTimeout(timer));
};

const exists = (p) => withTimeout(fs.promises.access(p).then(() => true), false);

async function drives() {
  if (!isWindows) return [{ name: '/', path: '/', kind: 'drive' }];
  const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZAB'.split('').map((l) => `${l}:\\`);
  const found = await Promise.all(letters.map(exists));
  return letters.filter((_, i) => found[i]).map((p) => ({ name: p.slice(0, 2), path: p, kind: 'drive' }));
}

// نقطة البداية: المجلد الرئيسي، والأماكن اللي الناس تحفظ بيها مشاريعها، والأقراص
async function places(home = os.homedir()) {
  const candidates = [
    { name: path.basename(home), path: home, kind: 'home' },
    ...[home, process.env.OneDrive].filter(Boolean).flatMap((base) => [
      { name: 'Desktop', path: path.join(base, 'Desktop'), kind: 'desktop' },
      { name: 'Documents', path: path.join(base, 'Documents'), kind: 'documents' },
    ]),
    { name: 'Downloads', path: path.join(home, 'Downloads'), kind: 'downloads' },
    ...['source\\repos', 'Projects', 'projects', 'code', 'dev', 'repos', 'workspace'].map((d) => {
      const full = path.join(home, ...d.split('\\'));
      return { name: path.basename(full), path: full, kind: 'code' };
    }),
  ];
  const found = await Promise.all(candidates.map((c) => exists(c.path)));
  const seen = new Set();
  const list = candidates.filter((c, i) => {
    const key = isWindows ? c.path.toLowerCase() : c.path;
    if (!found[i] || seen.has(key)) return false;
    return seen.add(key);
  });
  return { places: list, drives: await drives() };
}

// المستخدم يلصق أحيانًا المسار وية علامات تنصيص (هيج ينسخه Windows)، أو يبدي بـ ~
function cleanPath(input, home = os.homedir()) {
  if (typeof input !== 'string' || !input.trim() || input.includes('\0')) throw fail('INVALID_FOLDER', tr('اكتب مسار المجلد', 'Write the folder path'));
  const text = input.trim().replace(/^(["'])(.*)\1$/, '$2');
  let full = text;
  if (text === '~') full = home;
  else if (/^~[\\/]/.test(text)) full = path.join(home, text.slice(2));
  else if (isWindows && /^[a-z]:$/i.test(text)) full = `${text}\\`; // "C:" لحالها تعني المجلد الحالي بالقرص، والمقصود جذره
  if (isNetworkPath(full)) throw fail('INVALID_FOLDER', tr('مجلدات الشبكة مو مدعومة، اختار مجلد على جهازك', "Network folders aren't supported. Choose a folder on your computer"));
  if (!path.isAbsolute(full) || (isWindows && !/^[a-z]:[\\/]/i.test(full))) {
    throw fail('INVALID_FOLDER', isWindows ? tr('المسار لازم يكون كامل، مثل C:\\Users\\name\\my-app', 'The path must be complete, such as C:\\Users\\name\\my-app') : tr('المسار لازم يكون كامل، مثل /home/name/my-app', 'The path must be complete, such as /home/name/my-app'));
  }
  return path.resolve(full);
}

async function readFolder(dir) {
  try {
    return await fs.promises.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') throw fail('FOLDER_NOT_FOUND', tr(`المجلد مو موجود: ${dir}`, `The folder doesn't exist: ${dir}`));
    if (err.code === 'ENOTDIR') throw fail('INVALID_FOLDER', tr(`هذا ملف، مو مجلد: ${dir}`, `This is a file, not a folder: ${dir}`));
    if (err.code === 'EPERM' || err.code === 'EACCES') throw fail('FORBIDDEN', tr(`ما عندك صلاحية تفتح هذا المجلد: ${dir}`, `You don't have permission to open this folder: ${dir}`));
    throw err;
  }
}

// المجلدات داخل dir، وكل واحد وية علامة إذا يبين إنه مشروع
async function listFolder(input, home = os.homedir()) {
  const dir = cleanPath(input, home);
  const entries = await readFolder(dir);
  const names = entries
    .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.') && !HIDDEN.has(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const folders = await Promise.all(
    names.slice(0, MAX_FOLDERS).map(async (name) => {
      const full = path.join(dir, name);
      // null: مو مجلد أو ما ينفتح. القائمة الفاضية: ما رد بالوقت، نعرضه بدون علامة
      const inside = await withTimeout(fs.promises.readdir(full), null);
      return inside === null ? { name, path: full, locked: true } : { name, path: full, project: looksLikeProject(inside) };
    })
  );
  const parent = path.dirname(dir);
  return {
    path: dir,
    name: path.basename(dir) || dir,
    parent: parent === dir ? null : parent,
    project: looksLikeProject(entries.map((e) => e.name)),
    folders,
    truncated: names.length > MAX_FOLDERS,
  };
}

const BAD_NAME = /[<>:"/\\|?*\u0000-\u001f]/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

async function createFolder(parent, name, home = os.homedir()) {
  const dir = cleanPath(parent, home);
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!clean || clean.length > 100 || clean.startsWith('.') || clean.endsWith('.') || BAD_NAME.test(clean) || RESERVED.test(clean)) {
    throw fail('INVALID_FOLDER', tr('اسم المجلد مو صالح. استخدم حروف وأرقام ومسافات و - و _', "The folder name isn't valid. Use letters, numbers, spaces, - and _"));
  }
  const full = path.join(dir, clean);
  try {
    await fs.promises.mkdir(full);
  } catch (err) {
    if (err.code === 'EEXIST') throw fail('FOLDER_EXISTS', tr(`المجلد موجود من قبل: ${clean}`, `The folder already exists: ${clean}`));
    if (err.code === 'ENOENT') throw fail('FOLDER_NOT_FOUND', tr(`المجلد مو موجود: ${dir}`, `The folder doesn't exist: ${dir}`));
    if (err.code === 'EPERM' || err.code === 'EACCES') throw fail('FORBIDDEN', tr('ما عندك صلاحية تسوي مجلد هنا', "You don't have permission to create a folder here"));
    throw err;
  }
  return { path: full, name: clean };
}

module.exports = { places, listFolder, createFolder, cleanPath };
