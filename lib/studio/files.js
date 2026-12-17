// عرض ملفات المشروع: مجلد مجلد (مو الشجرة كلها مرة وحدة)، وقراءة ملف، والبحث بالأسماء. قراءة بس، ما تكتب شي
const fs = require('fs');
const path = require('path');
const { fail } = require('./errors');
const { resolveInside, toPosix } = require('./paths');
const { git } = require('./git');
const { tr } = require('./language');

const MAX_ENTRIES = 1000;
const MAX_TEXT = 512 * 1024;
const MAX_IMAGE = 20 * 1024 * 1024;
const MAX_INDEX = 20000;
const INDEX_TTL = 10_000;

// مجلدات كبيرة تتولد لوحدها: تنعرض باهتة، وما يفتش بيها البحث
const HEAVY = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt', '.turbo', '.cache', 'coverage', 'target',
  'vendor', '__pycache__', '.venv', 'venv', '.idea', '.gradle', 'bin', 'obj', 'Pods', '.dart_tool', '.agent-lab',
]);
const ALWAYS_HIDDEN = new Set(['.git', '.hg', '.svn', '.DS_Store', 'Thumbs.db', 'desktop.ini']);

const IMAGE_TYPES = new Map(Object.entries({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
}));
const extension = (name) => path.extname(name).slice(1).toLowerCase();
const imageType = (name) => IMAGE_TYPES.get(extension(name));

const compareNames = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

async function listDir(root, relative = '') {
  const dir = resolveInside(root, relative);
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch((err) => {
    if (err.code === 'ENOTDIR') throw fail('INVALID_INPUT', tr('هذا ملف، مو مجلد', 'This is a file, not a folder'));
    if (err.code === 'EPERM' || err.code === 'EACCES') throw fail('FORBIDDEN', tr('ما عندك صلاحية تفتح هذا المجلد', "You don't have permission to open this folder"));
    throw err;
  });
  const base = relative ? `${toPosix(path.normalize(relative)).replace(/\/$/, '')}/` : '';
  const items = [];
  for (const entry of entries) {
    if (ALWAYS_HIDDEN.has(entry.name)) continue;
    let isDir = entry.isDirectory();
    if (entry.isSymbolicLink()) {
      // رابط: نعرف نوعه من الهدف. المكسور واللي يأشر لبرا المشروع ما ينعرض
      try {
        isDir = fs.statSync(resolveInside(root, base + entry.name)).isDirectory();
      } catch {
        continue;
      }
    } else if (!isDir && !entry.isFile()) continue;
    items.push({ name: entry.name, path: base + entry.name, dir: isDir, muted: isDir && HEAVY.has(entry.name) });
  }
  items.sort((a, b) => Number(b.dir) - Number(a.dir) || compareNames(a.name, b.name));
  return { path: base.replace(/\/$/, ''), entries: items.slice(0, MAX_ENTRIES), truncated: items.length > MAX_ENTRIES };
}

function readStart(file, bytes) {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    let read = 0;
    while (read < bytes) {
      const n = fs.readSync(fd, buffer, read, bytes - read, read);
      if (!n) break;
      read += n;
    }
    return buffer.subarray(0, read);
  } finally {
    fs.closeSync(fd);
  }
}

// UTF-16 (شائع بملفات Windows) بيه أصفار، فنفحص الـ BOM قبل ما نحكم إن الملف مو نص
function decodeText(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2, buffer.length - (buffer.length % 2)).toString('utf16le');
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    return Buffer.from(buffer.subarray(2, buffer.length - (buffer.length % 2))).swap16().toString('utf16le');
  }
  if (buffer.subarray(0, 8000).includes(0)) return null;
  return buffer.toString('utf8').replace(/^﻿/, '');
}

function readFile(root, relative) {
  const file = resolveInside(root, relative);
  const stat = fs.statSync(file);
  if (stat.isDirectory()) throw fail('INVALID_INPUT', tr('هذا مجلد، مو ملف', 'This is a folder, not a file'));
  if (!stat.isFile()) throw fail('INVALID_INPUT', tr('هذا مو ملف عادي', "This isn't a regular file"));
  const info = { path: toPosix(path.normalize(relative)), name: path.basename(file), size: stat.size, modifiedAt: stat.mtimeMs };
  if (imageType(file) && extension(file) !== 'svg') return { ...info, kind: stat.size > MAX_IMAGE ? 'binary' : 'image' };
  const buffer = readStart(file, Math.min(stat.size, MAX_TEXT));
  const text = decodeText(buffer);
  if (text === null) return { ...info, kind: 'binary' };
  const truncated = stat.size > MAX_TEXT;
  // المقطوع نقصّه عند آخر سطر كامل، حتى ما ينعرض نص حرف
  return { ...info, kind: 'text', text: truncated ? text.slice(0, text.lastIndexOf('\n') + 1) : text, truncated, image: extension(file) === 'svg' };
}

// صورة للعرض: { file, type, size }. السيرفر يرسلها وية CSP يمنع أي سكربت داخل SVG
function imageFile(root, relative) {
  const file = resolveInside(root, relative);
  const type = imageType(file);
  const stat = fs.statSync(file);
  if (!type || !stat.isFile()) throw fail('NOT_AN_IMAGE', tr('هذا الملف مو صورة', "This file isn't an image"));
  if (stat.size > MAX_IMAGE) throw fail('FILE_TOO_LARGE', tr('الصورة أكبر من 20 ميغا', 'The image is larger than 20 MB'));
  return { file, type, size: stat.size };
}

// كل ملفات المشروع (أسماء بس). بمشروع git نسأل git حتى نحترم .gitignore، وإلا نمشي على المجلدات
async function walk(root) {
  const files = [];
  const queue = [''];
  while (queue.length && files.length < MAX_INDEX) {
    const rel = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!HEAVY.has(e.name)) queue.push(full);
      } else if (e.isFile() && !ALWAYS_HIDDEN.has(e.name)) files.push(full);
    }
  }
  return files.slice(0, MAX_INDEX);
}

async function buildIndex(root, useGit) {
  if (useGit) {
    try {
      const { stdout } = await git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.']);
      const files = [...new Set(stdout.split('\0').filter(Boolean))];
      if (files.length) return files.slice(0, MAX_INDEX);
    } catch {
      // مو مشروع git، أو git مو موجود بالجهاز
    }
  }
  return walk(root);
}

const indexes = new Map(); // root ← { at, files }
async function fileIndex(root, useGit) {
  const key = `${root}|${useGit}`;
  const cached = indexes.get(key);
  if (cached && Date.now() - cached.at < INDEX_TTL) return cached.files;
  const files = buildIndex(root, useGit);
  indexes.set(key, { at: Date.now(), files });
  if (indexes.size > 10) indexes.delete(indexes.keys().next().value);
  return files;
}

// نقاط التطابق: اسم الملف نفسه أهم من المسار، والبداية أهم من النص، والحروف المتفرقة بالترتيب آخر شي. 0 = ما يطابق
function score(file, query) {
  const text = file.toLowerCase();
  const name = text.slice(text.lastIndexOf('/') + 1);
  const short = 1 / (1 + file.length / 100); // عند التعادل الأقصر أولًا
  if (name === query) return 100 + short;
  if (name.startsWith(query)) return 80 + short;
  if (name.includes(query)) return 60 + short;
  if (text.includes(query)) return 40 + short;
  let at = -1;
  for (const ch of query) {
    at = text.indexOf(ch, at + 1);
    if (at === -1) return 0;
  }
  return 10 + short;
}

async function searchFiles(root, query, { limit = 30, useGit = true } = {}) {
  const files = await fileIndex(root, useGit);
  const wanted = String(query ?? '').trim().toLowerCase().replaceAll('\\', '/');
  if (!wanted) return files.slice().sort((a, b) => a.split('/').length - b.split('/').length || compareNames(a, b)).slice(0, limit);
  return files
    .map((file) => ({ file, points: score(file, wanted) }))
    .filter((m) => m.points > 0)
    .sort((a, b) => b.points - a.points || compareNames(a.file, b.file))
    .slice(0, limit)
    .map((m) => m.file);
}

module.exports = { listDir, readFile, imageFile, searchFiles, score };
