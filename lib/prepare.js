// قبل التشغيل: المكتبات محمّلة، والواجهة مبنية من آخر نسخة من ملفاتها
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SOURCES = ['src', 'public', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json'];

// npm بـ Windows ملف .cmd وما يشتغل بدون shell. الأوامر نصوص ثابتة من هذا الملف، فما بيها خطر
function npm(command, cwd) {
  const { status } = spawnSync(`npm ${command}`, { cwd, shell: true, stdio: 'inherit' });
  if (status !== 0) throw new Error(`Command failed: npm ${command} (in ${cwd})`);
}

function installed(dir) {
  const { dependencies, devDependencies } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  return Object.keys({ ...dependencies, ...devDependencies }).every((name) => fs.existsSync(path.join(dir, 'node_modules', name, 'package.json')));
}

// وقت آخر تعديل بملف، أو بمجلد وكل اللي بيه. وقت المجلد نفسه يتغير لما ينحذف منه ملف
function newest(target) {
  const stat = fs.statSync(target, { throwIfNoEntry: false });
  if (!stat) return 0;
  return stat.isDirectory() ? Math.max(stat.mtimeMs, ...fs.readdirSync(target).map((name) => newest(path.join(target, name)))) : stat.mtimeMs;
}

const built = (web) => newest(path.join(web, 'dist', 'index.html')) > Math.max(...SOURCES.map((name) => newest(path.join(web, name))));

function prepare(root, { run = npm, log = console.log } = {}) {
  const web = path.join(root, 'web');
  const install = (dir, what) => {
    if (installed(dir)) return;
    log(`Installing packages for the ${what}...`);
    run('install --no-audit --no-fund', dir);
  };
  install(root, 'server');
  if (built(web)) return;
  install(web, 'interface');
  log('Building the interface...');
  run('run build', web);
}

module.exports = { prepare };
