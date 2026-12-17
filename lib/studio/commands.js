// شلون يشتغل المشروع: نقرا ملفاته ونطلع أوامر التشغيل الجاهزة. ما نشغّل شي هنا
const fs = require('fs');
const path = require('path');
const { isWindows, toPosix } = require('./paths');

const MAX_MANIFEST = 512 * 1024;
const MAX_COMMANDS = 60;
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'bin', 'obj', 'target', '.git', '.venv', 'venv']);
// أهم السكربتات أول، والباقي بترتيبه
const ORDER = ['dev', 'start', 'start:dev', 'serve', 'preview', 'storybook', 'test', 'build', 'lint', 'typecheck'];
const SERVES = /^(dev|start|serve|preview|storybook|watch)\b/;
const STARTS = /(^|[-_ .])(start|run|up|dev|serve)([-_ .]|$)/i;

const read = (file) => {
  try {
    return fs.statSync(file).size > MAX_MANIFEST ? '' : fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};
const namesOf = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

function packageManager(names, parent) {
  for (const list of [names, parent]) {
    if (list.has('pnpm-lock.yaml')) return 'pnpm';
    if (list.has('yarn.lock')) return 'yarn';
    if (list.has('bun.lock') || list.has('bun.lockb')) return 'bun';
    if (list.has('package-lock.json')) return 'npm';
  }
  return 'npm';
}

const rank = (name) => {
  const i = ORDER.indexOf(name);
  return i === -1 ? ORDER.length : i;
};

function commandsIn(dir, names, parent) {
  const list = [];
  const add = (name, command, serves = true) => list.push({ name, command, serves });
  if (names.has('package.json')) {
    let scripts = {};
    try {
      scripts = JSON.parse(read(path.join(dir, 'package.json')).replace(/^﻿/, '')).scripts ?? {};
    } catch {
      // ملف مكسور: الباقي يبقى يشتغل
    }
    const tool = packageManager(names, parent);
    const keys = Object.keys(scripts).filter((k) => /^[\w:.-]+$/.test(k) && !/no test specified/.test(scripts[k]) && !/^(pre|post)(install|publish|pack|version|build|test|start)|^prepare$/.test(k));
    for (const key of keys.sort((a, b) => rank(a) - rank(b))) add(key, `${tool} run ${key}`, SERVES.test(key));
  }
  if (names.has('manage.py')) {
    add('Django', 'python manage.py runserver');
    add('test Django', 'python manage.py test', false);
  } else if (names.has('pytest.ini') || names.has('conftest.py')) add('test pytest', 'python -m pytest', false);
  if (['docker-compose.yml', 'docker-compose.yaml', 'compose.yaml', 'compose.yml'].some((n) => names.has(n))) add('Docker Compose', 'docker compose up');
  const csproj = [...names].find((n) => /\.csproj$/i.test(n));
  if (csproj) {
    if (/tests?\.csproj$/i.test(csproj)) add('test .NET', 'dotnet test', false);
    else add('.NET', 'dotnet run');
  }
  if (names.has('go.mod')) {
    if (names.has('main.go')) add('Go', 'go run .');
    add('test Go', 'go test ./...', false);
  }
  if (names.has('Cargo.toml')) {
    add('Rust', 'cargo run');
    add('test Rust', 'cargo test', false);
  }
  if (names.has('artisan')) add('Laravel', 'php artisan serve');
  if (names.has('pubspec.yaml')) add('Flutter', 'flutter run');
  // ملفات تشغيل جاهزة كتبها صاحب المشروع، مثل Start-All.bat
  for (const name of names) {
    if (!/^[\w. -]+$/.test(name) || !STARTS.test(name.replace(/\.\w+$/, ''))) continue;
    if (isWindows && /\.(bat|cmd)$/i.test(name)) add(name, `"${name}"`);
    if (isWindows && /\.ps1$/i.test(name)) add(name, `powershell -NoProfile -ExecutionPolicy Bypass -File "${name}"`);
    if (!isWindows && /\.sh$/i.test(name)) add(name, `sh "${name}"`);
  }
  return list;
}

// المجلد الرئيسي، والمجلدات اللي داخله مباشرة (مثل web و api)، واللي داخل apps و packages
function detectCommands(root) {
  const rootEntries = namesOf(root);
  const rootNames = new Set(rootEntries.map((e) => e.name));
  const inner = (dir, entries) => entries.filter((e) => e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')).map((e) => path.join(dir, e.name));
  const folders = inner(root, rootEntries);
  const nested = folders.filter((f) => ['apps', 'packages', 'services'].includes(path.basename(f))).flatMap((f) => inner(f, namesOf(f)));
  const out = commandsIn(root, rootNames, rootNames).map((c) => ({ ...c, cwd: '' }));
  for (const dir of [...folders, ...nested].slice(0, 60)) {
    const names = new Set(namesOf(dir).map((e) => e.name));
    for (const c of commandsIn(dir, names, rootNames)) out.push({ ...c, cwd: toPosix(path.relative(root, dir)) });
  }
  return out.map((c) => ({ id: `${c.cwd}|${c.command}`, ...c })).slice(0, MAX_COMMANDS);
}

module.exports = { detectCommands, packageManager, namesOf };
