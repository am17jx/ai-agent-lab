// تشغيل المشروع نفسه: المستخدم يضغط على أمر، ومخرجاته تبين حية، والأخطاء اللي بيها تنزل بقائمة المشاكل لوحدها
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const path = require('path');
const { detectCommands } = require('./commands');
const { fail } = require('./errors');
const { tr } = require('./language');
const { isWindows, resolveInside } = require('./paths');
const { ErrorWatch } = require('./runErrors');
const { childEnv } = require('./sdk');
const { stripAnsi, str, cut } = require('./toolView');

const MAX_LINES = 3000;
const MAX_LINE = 2000;
const MAX_RUNNING = 12; // بكل المشاريع
const MAX_KEPT = 12; // تشغيلات خلصت، لكل مشروع
const MAX_FAILURES = 20; // تشغيل هادئ: أخطاؤه تبقى وياه
const MAX_PROBLEMS = 40; // لكل تشغيل: أكثر من هذا معناه نفس العطل يتكرر بأشكال
const FLUSH_MS = 80;
const LOCAL_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?(?:\/[^\s"'<>)\]]*)?/gi;

const runTopic = (projectId, id) => `run:${projectId}:${id}`;

// العملية وكل اللي فتحته. بـ Windows قتل الأب وحده يخلي السيرفر نفسه شغال
function killTree(child, { wait = false } = {}) {
  if (!child.pid || child.exitCode !== null) return;
  if (isWindows) {
    const args = ['/PID', String(child.pid), '/T', '/F'];
    if (wait) spawnSync('taskkill', args, { windowsHide: true, stdio: 'ignore', timeout: 5000 });
    else spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, wait ? 'SIGKILL' : 'SIGTERM');
  } catch {
    child.kill();
  }
}

function runEnv() {
  const { PORT, CLAUDE_AGENT_SDK_CLIENT_APP, CLAUDE_CODE_ENABLE_TODO_TOOLS, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS, ...env } = childEnv(); // PORT مالتنا، مو مال المشروع
  return { ...env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' };
}

function createRunner({ projects, issues, hub, copies, now = Date.now }) {
  const runs = new Map(); // رقم التشغيل ← { info, child, lines, ... }

  const ofProject = (pid) => [...runs.values()].filter((r) => r.info.projectId === pid);
  const describe = ({ info }) => ({ ...info });

  function changed(run) {
    const { info } = run;
    hub.publish(runTopic(info.projectId, info.id), { op: 'state', state: describe(run) });
    hub.publish('app', { op: 'runs', projectId: info.projectId });
  }

  function flush(run) {
    clearTimeout(run.timer);
    run.timer = undefined;
    if (run.fresh.length) hub.publish(runTopic(run.info.projectId, run.info.id), { op: 'lines', lines: run.fresh.splice(0) });
  }

  function push(run, stream, text) {
    const line = { n: ++run.count, s: stream, t: text.length > MAX_LINE ? `${text.slice(0, MAX_LINE)}…` : text };
    run.lines.push(line);
    if (run.lines.length > MAX_LINES) run.lines.splice(0, run.lines.length - MAX_LINES);
    run.fresh.push(line);
    run.timer ??= setTimeout(() => flush(run), FLUSH_MS);
  }

  function findUrls(run, text) {
    for (const [raw] of text.matchAll(LOCAL_URL)) {
      const url = raw.replace(/0\.0\.0\.0|\[::1?\]/, 'localhost').replace(/[.,;:]+$/, '');
      if (run.info.urls.includes(url) || run.info.urls.length >= 6) continue;
      run.info.urls.push(url);
      changed(run);
    }
  }

  function problem(run, { title, details, file, line, urgent, from }) {
    const { info } = run;
    if (run.seen >= MAX_PROBLEMS) return;
    run.seen++;
    if (run.quiet) {
      if (info.failures.length < MAX_FAILURES) info.failures.push({ title, file: file ?? '', line: line ?? null });
      return changed(run);
    }
    const { issue } = issues.report(info.projectId, {
      kind: info.serves ? 'runtime' : info.name.startsWith('test') ? 'tests' : 'bug',
      severity: urgent ? 'high' : 'medium',
      title, file, line,
      details: tr(`طلع وقت تشغيل: ${info.command}${info.cwd ? ` (بمجلد ${info.cwd})` : ''}${from ? `، من ${from}` : ''}\n\n\`\`\`text\n${details}\n\`\`\``, `It came up while running: ${info.command}${info.cwd ? ` (in folder ${info.cwd})` : ''}${from ? `, from ${from}` : ''}\n\n\`\`\`text\n${details}\n\`\`\``),
    }, { type: 'run', id: info.id, by: info.name, ...(!info.serves && { run: { command: info.command, cwd: info.cwd } }) }); // أمر ينتهي: ينعاد للتحقق بعد التصليح
    if (!info.issues.includes(issue.id)) info.issues.push(issue.id);
    return changed(run);
  }

  // اختبار أو بناء نجح: الأخطاء المطبوعة بيه متوقعة، فما تنحسب إلا إذا فشل
  function onProblem(run, found) {
    if (run.stopping) return;
    if (run.info.serves || run.info.status === 'failed') problem(run, found);
    else run.held.push(found);
  }

  function reader(run, stream) {
    const decoder = new TextDecoder();
    let rest = '';
    const take = (text) => {
      // شريط تقدم يكتب فوق نفسه بـ \r: آخر نسخة منه تكفي
      const clean = stripAnsi(text).replace(/\r$/, '').split('\r').at(-1);
      push(run, stream, clean);
      findUrls(run, clean);
      run.watch.line(clean);
    };
    return {
      data(chunk) {
        const parts = (rest + decoder.decode(chunk, { stream: true })).split('\n');
        rest = parts.pop();
        if (rest.length > 100_000) parts.push(rest.slice(0, MAX_LINE)), rest = '';
        parts.forEach(take);
      },
      end() {
        if (rest) take(rest);
        rest = '';
      },
    };
  }

  function ended(run, code, error) {
    const { info } = run;
    if (info.status !== 'running') return;
    for (const r of run.readers) r.end();
    info.code = code;
    info.endedAt = now();
    info.status = run.stopping ? 'stopped' : code === 0 ? 'done' : 'failed';
    run.watch.end();
    if (info.status === 'failed') {
      for (const found of run.held) problem(run, found);
      // آخر خطأ قبل ما يطفى السيرفر هو اللي طفّاه غالبًا: مهم، حتى لو شكله عادي
      const last = info.serves && info.issues.at(-1);
      const issue = last && issues.list(info.projectId).find((i) => i.id === last);
      if (issue && (issue.severity === 'medium' || issue.severity === 'low')) issues.update(info.projectId, last, { severity: 'high' });
      // وقف وما طبع خطأ نعرفه: آخر اللي كتبه هو الدليل
      if (!run.seen) {
        const tail = run.lines.slice(-25).map((l) => l.t).join('\n').trim();
        problem(run, { title: tr(`${info.command} وقف${code === null ? '' : ` برمز ${code}`}`, `${info.command} stopped${code === null ? '' : ` with code ${code}`}`), details: error || tail || tr('ما طبع شي', 'Nothing was printed'), urgent: true });
      }
    }
    flush(run);
    changed(run);
    const old = ofProject(info.projectId).filter((r) => r.info.status !== 'running');
    for (const r of old.slice(0, Math.max(0, old.length - MAX_KEPT))) runs.delete(r.info.id);
    run.onEnd?.(describe(run));
  }

  function get(pid, id) {
    const run = runs.get(id);
    if (!run || run.info.projectId !== pid) throw fail('RUN_NOT_FOUND', tr('التشغيل مو موجود', "The run doesn't exist"));
    return run;
  }

  return {
    commands: (pid) => detectCommands(projects.get(pid).path),
    list: (pid) => ofProject(pid).map(describe).reverse(),
    active: () => [...runs.values()].filter((r) => r.info.status === 'running').map(describe),
    snapshot(pid, id) {
      const run = get(pid, id);
      flush(run);
      return { ...describe(run), lines: [...run.lines] };
    },

    // id: أمر من القائمة، أو command و cwd يكتبهم المستخدم بنفسه. copy: داخل نسخة معزولة بدل المشروع
    // quiet: أخطاؤه ما تنزل بقائمة المشاكل (نسخة بعدها ما اندمجت، أو تحقق من تصليح)
    start(pid, { id, command, cwd, copy = null } = {}, { quiet = Boolean(copy), name, serves, onEnd } = {}) {
      const project = projects.get(pid);
      const root = copy ? copies.rootOf(pid, copy) : project.path;
      if (projects.trustState(project).needsTrust) throw fail('NEEDS_TRUST', tr('راجع إعدادات المشروع ووافق عليها قبل ما تشغّله', "Review and approve the project's settings before you run it"));
      const ready = id ? detectCommands(root).find((c) => c.id === id) : undefined;
      if (id && !ready) throw fail('INVALID_INPUT', tr('هذا الأمر ما عاد موجود بالمشروع', 'This command is no longer in the project'));
      const text = ready?.command ?? str(command).trim();
      if (!text || text.length > 1000 || /[\r\n\0]/.test(text)) throw fail('INVALID_INPUT', tr('اكتب أمر بسطر واحد', 'Write a command on one line'));
      const folder = ready?.cwd ?? str(cwd).trim();
      const dir = resolveInside(root, folder);
      if ([...runs.values()].some((r) => r.info.status === 'running' && r.info.projectId === pid && r.info.command === text && r.info.cwd === folder && r.info.copy === copy)) throw fail('NOT_READY', tr('هذا الأمر شغال هسه', 'This command is already running'));
      if ([...runs.values()].filter((r) => r.info.status === 'running').length >= MAX_RUNNING) throw fail('NOT_READY', tr(`أقصى عدد يشتغل سوا ${MAX_RUNNING}. وقّف واحد أول`, `At most ${MAX_RUNNING} can run at once. Stop one first`));

      const info = { id: crypto.randomUUID(), projectId: pid, copy, name: name ?? ready?.name ?? cut(text, 40), command: text, cwd: folder, serves: serves ?? ready?.serves ?? true, status: 'running', code: null, startedAt: now(), endedAt: null, urls: [], issues: [], failures: [] };
      const run = { info, quiet, onEnd, lines: [], fresh: [], held: [], count: 0, seen: 0, stopping: false };
      run.watch = new ErrorWatch({ root, cwd: dir, onProblem: (found) => onProblem(run, found) });
      const child = spawn(text, { cwd: dir, env: runEnv(), shell: true, windowsHide: true, detached: !isWindows, stdio: ['ignore', 'pipe', 'pipe'] });
      run.child = child;
      run.readers = [reader(run, 'out'), reader(run, 'err')];
      child.stdout.on('data', run.readers[0].data);
      child.stderr.on('data', run.readers[1].data);
      child.on('error', (err) => ended(run, null, err.message));
      child.on('close', (code) => ended(run, code));
      // برنامج فتحه الأمر وبقى ماسك المخرجات: الأمر نفسه خلص
      child.on('exit', (code) => setTimeout(() => ended(run, code), 1500).unref());
      runs.set(info.id, run);
      changed(run);
      return describe(run);
    },

    stop(pid, id) {
      const run = get(pid, id);
      if (run.info.status !== 'running') return;
      run.stopping = true;
      killTree(run.child);
    },

    // النسخة راح تنحذف: Windows ما يحذف مجلد بيه عملية، فننتظرها تنسد
    closeCopy(copyId) {
      for (const run of runs.values()) {
        if (run.info.copy !== copyId || run.info.status !== 'running') continue;
        run.stopping = true;
        killTree(run.child, { wait: true });
      }
    },

    closeProject(pid) {
      for (const run of ofProject(pid)) {
        run.stopping = true;
        killTree(run.child);
        runs.delete(run.info.id);
      }
    },

    kill() {
      for (const run of runs.values()) if (run.info.status === 'running') killTree(run.child, { wait: true });
    },
  };
}

module.exports = { createRunner, runTopic, runEnv };
