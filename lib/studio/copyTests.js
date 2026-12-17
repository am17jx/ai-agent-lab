// اختبارات داخل نسخة معزولة قبل الدمج. النسخة ما بيها اللي يتجاهله git (node_modules و .env)، فنجهزها أول:
//   - المكتبات تنتصب داخل النسخة نفسها من ملف القفل. ما نربطها بمكتبات المشروع: الـ Agent يقدر يغيّرها وإحنا ما ندري
//   - ملفات .env تنسخ بس إذا المستخدم طلب، لأن بيها أسرار والـ Agent يقدر يقراها بالنسخة
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { detectCommands, packageManager, namesOf } = require('./commands');
const { fail } = require('./errors');
const { git } = require('./git');
const { tr } = require('./language');
const { resolveInside } = require('./paths');

const MARK = '.agent-lab'; // داخل node_modules: بصمة الملفات اللي انتصبت منها
const LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];
const ENV_FILE = /^\.env(\.[\w-]+)*$/;
const ENV_SAMPLE = /\.(example|sample|template|dist|defaults)$/;
const INSTALL = {
  npm: ['npm ci --no-audit --no-fund', 'npm install --no-package-lock --no-audit --no-fund'],
  pnpm: ['pnpm install --frozen-lockfile', 'pnpm install --no-lockfile'],
  yarn: ['yarn install --frozen-lockfile', 'yarn install --no-lockfile'],
  bun: ['bun install --frozen-lockfile', 'bun install --no-save'],
};

const nameSet = (dir) => new Set(namesOf(dir).map((e) => e.name));
function manifest(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8').replace(/^﻿/, ''));
  } catch {
    return null;
  }
}
const hasPackages = (m) => ['dependencies', 'devDependencies', 'optionalDependencies'].some((k) => m?.[k] && Object.keys(m[k]).length);

function stampOf(dir) {
  const hash = crypto.createHash('sha256');
  for (const name of ['package.json', ...LOCKS]) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) hash.update(name).update(fs.readFileSync(file));
  }
  return hash.digest('hex');
}

// شنو يحتاج تنصيب حتى يشتغل أمر بهذا المجلد. null: جاهز
function installFor(root, cwd) {
  const top = manifest(root);
  const shared = top?.workspaces || fs.existsSync(path.join(root, 'pnpm-workspace.yaml'));
  const folder = shared ? '' : cwd;
  const dir = path.join(root, folder);
  if (!shared && !hasPackages(manifest(dir))) return null;
  if (fs.existsSync(path.join(dir, '.pnp.cjs'))) return null; // yarn بدون node_modules
  const modules = path.join(dir, 'node_modules');
  if (fs.existsSync(modules)) {
    let mark = null;
    try {
      mark = fs.readFileSync(path.join(modules, MARK), 'utf8');
    } catch {
      return null; // الـ Agent نصبها بنفسه
    }
    if (mark === stampOf(dir)) return null;
  }
  const names = nameSet(dir);
  const [locked, free] = INSTALL[packageManager(names, nameSet(root))];
  return { cwd: folder, dir, command: LOCKS.some((l) => names.has(l)) ? locked : free };
}

// ملفات .env الموجودة بالمشروع وناقصة بالنسخة. الداخلة بـ git موجودة بالنسخة أصلًا
async function missingEnv(from, root, folders) {
  const files = [...new Set(['', ...folders])].flatMap((folder) => namesOf(path.join(from, folder))
    .filter((e) => e.isFile() && ENV_FILE.test(e.name) && !ENV_SAMPLE.test(e.name))
    .map((e) => (folder ? `${folder}/${e.name}` : e.name)))
    .filter((f) => fs.existsSync(path.join(root, path.dirname(f))) && !fs.existsSync(path.join(root, f)));
  return files.length ? ignoredOf(root, files) : [];
}
// اللي git يتجاهله بس: غيره يطلع بالتغييرات ويندمج بالمشروع
const ignoredOf = (root, files) => git(root, ['check-ignore', '--', ...files]).then(({ stdout }) => stdout.split(/\r?\n/).filter(Boolean), () => []);

function createCopyTests({ projects, copies, runner, hub, now = Date.now }) {
  const jobs = new Map(); // رقم النسخة ← آخر تشغيل

  const ready = (root) => detectCommands(root).filter((c) => !c.serves).sort((a, b) => b.name.startsWith('test') - a.name.startsWith('test'));
  const changed = (pid) => hub?.publish('app', { op: 'runs', projectId: pid });
  const toEnd = (pid, options, extra, onStart = () => {}) => new Promise((resolve, reject) => {
    try {
      onStart(runner.start(pid, options, { ...extra, serves: false, onEnd: resolve }));
    } catch (err) {
      reject(err);
    }
  });

  // ينصب المكتبات إذا ناقصة. يرجع التشغيل اللي ما نجح، أو null إذا كلشي جاهز
  async function prepare(pid, copy, cwd, onStart) {
    const root = copies.rootOf(pid, copy);
    const need = installFor(root, cwd);
    if (!need) return null;
    const modules = need.cwd ? `${need.cwd}/node_modules` : 'node_modules';
    if (!(await ignoredOf(root, [`${modules}/x`])).length) throw fail('NOT_READY', tr(`${modules} مو بـ .gitignore، فإذا نصبت المكتبات تطلع كلها ويه التغييرات. ضيفها لـ .gitignore أول`, `${modules} isn't in .gitignore, so installing the packages would add all of them to the changes. Add it to .gitignore first`));
    const done = await toEnd(pid, { command: need.command, cwd: need.cwd, copy }, { name: tr('تجهيز المكتبات', 'Preparing packages') }, onStart);
    if (done.status !== 'done') return done;
    if (fs.existsSync(path.join(need.dir, 'node_modules'))) fs.writeFileSync(path.join(need.dir, 'node_modules', MARK), stampOf(need.dir));
    return null;
  }

  async function work(pid, copy, command, job) {
    const started = (step) => (run) => {
      Object.assign(job, { step, run: run.id });
      changed(pid);
    };
    try {
      const done = (await prepare(pid, copy, command.cwd, started('install')))
        ?? (await toEnd(pid, { command: command.command, cwd: command.cwd, copy }, { name: command.name }, started('test')));
      Object.assign(job, { status: done.status, failures: done.failures });
    } catch (err) {
      Object.assign(job, { status: 'failed', error: err.message });
    }
    job.endedAt = now();
    changed(pid);
  }

  return {
    prepare,
    toEnd,

    async view(pid, copy) {
      const root = copies.rootOf(pid, copy);
      const commands = ready(root);
      return {
        commands: commands.map((c) => ({ id: c.id, name: c.name, command: c.command, cwd: c.cwd, install: Boolean(installFor(root, c.cwd)) })),
        env: await missingEnv(projects.get(pid).path, root, commands.map((c) => c.cwd)),
        job: jobs.get(copy) ?? null,
        touchedAt: await copies.touchedAt(pid, copy),
      };
    },

    // env: المستخدم وافق تنسخ ملفات .env للنسخة
    async start(pid, copy, { id, env = false } = {}) {
      if (projects.trustState(projects.get(pid)).needsTrust) throw fail('NEEDS_TRUST', tr('راجع إعدادات المشروع ووافق عليها أول', "Review and approve the project's settings first"));
      copies.checkIdle(pid, copy);
      const root = copies.rootOf(pid, copy);
      const commands = ready(root);
      const command = commands.find((c) => c.id === id);
      if (!command) throw fail('INVALID_INPUT', tr('هذا الأمر ما موجود بالنسخة', "This command doesn't exist in the copy"));
      if (jobs.get(copy)?.status === 'running') throw fail('NOT_READY', tr('في أمر يشتغل بهاي النسخة. انتظره أو وقّفه', 'A command is running in this copy. Wait for it or stop it'));
      const job = { command: command.name, commandId: command.id, status: 'running', step: 'install', run: null, failures: [], error: '', startedAt: now(), endedAt: null };
      jobs.set(copy, job);
      try {
        if (env === true) {
          const from = projects.get(pid).path;
          for (const file of await missingEnv(from, root, commands.map((c) => c.cwd))) fs.copyFileSync(resolveInside(from, file), path.join(resolveInside(root, path.dirname(file)), path.basename(file)), fs.constants.COPYFILE_EXCL);
        }
      } catch (err) {
        jobs.delete(copy);
        throw err;
      }
      work(pid, copy, command, job);
      return job;
    },

    forget: (copy) => jobs.delete(copy),
  };
}

module.exports = { createCopyTests, installFor, missingEnv };
