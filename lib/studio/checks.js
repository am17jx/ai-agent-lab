// الفحوصات: كل فحص جلسة Claude لوحدها بخبرة موظف واحد، تقرا وما تعدّل، وكل شي تلكاه ينزل بقائمة المشاكل.
// السجل بمجلد .agent-lab/checks/، والكلام نفسه محفوظ بالجلسة.
// كتابة تقرير (reports.js) تمشي بنفس الطريق: نفس الدور، ونفس الإيقاف، بس نتيجتها وثيقة
const path = require('path');
const { z } = require('zod');
const { fail } = require('./errors');
const { tr } = require('./language');
const { roleOf } = require('./roles');
const { STUDIO_HOME, readJson, writeJson } = require('./store');
const { cut, str } = require('./toolView');

const MAX_RUNS = 80;
const PARALLEL = 2; // كل فحص عملية Claude كاملة: أكثر من هذا يثقل الجهاز ويصرف الحد بسرعة
const SCOPES = ['all', 'changes'];
const NO_EDITS = ['Edit', 'Write', 'NotebookEdit', 'EnterPlanMode', 'ExitPlanMode', 'AskUserQuestion'];

const CHECKS = [
  {
    id: 'security', get name() { return tr('الأمان', 'Security'); }, get note() { return tr('ثغرات، وصلاحيات ناقصة، وأسرار مكشوفة', 'Vulnerabilities, missing permissions and exposed secrets'); }, role: 'security', kind: 'security',
    look: `Trace untrusted input to where it has an effect: injection (SQL, command, template, path), cross-site scripting, unsafe deserialization, server-side requests to addresses the user controls, file uploads and downloads. Check that every endpoint has the authentication and the per-object authorization it needs. Look for secrets in the code and its configuration, weak or home-made crypto, unsafe session, cookie and CORS settings.
Leave these out, because they are rarely worth the user's time: denial of service and rate limits, missing hardening without a concrete attack, open redirects, outdated packages (another check covers them), and anything only an administrator could do.`,
  },
  {
    id: 'bugs', get name() { return tr('الأخطاء', 'Bugs'); }, get note() { return tr('أعطال حقيقية تصير بالاستخدام', 'Real failures that happen in use'); }, role: 'qa', kind: 'bug',
    look: 'Find bugs a user would hit: wrong conditions, unhandled null or empty values, errors that are swallowed, promises that are not awaited, races, state that gets out of sync, wrong dates, numbers or units, resources that are never released, and code paths that contradict each other or the documentation.',
  },
  {
    id: 'design', get name() { return tr('التصميم', 'Design'); }, get note() { return tr('الشكل وسهولة الاستخدام والوصول', 'Appearance, ease of use and accessibility'); }, role: 'design', kind: 'design',
    look: 'Review the interface code. Look for: missing loading, empty and error states; inconsistent spacing, colours, type or components compared with the rest of the project; layouts that break on a phone or with long text; wrong text direction; unclear wording; controls without a label, without keyboard access or with too little contrast; actions that can\'t be undone and don\'t ask. If the project has no interface, say so and report nothing.',
  },
  {
    id: 'performance', get name() { return tr('الأداء', 'Performance'); }, get note() { return tr('بطء، واستعلامات مكررة، وذاكرة', 'Slowness, repeated queries and memory'); }, role: 'performance', kind: 'performance',
    look: 'Look for queries inside loops, missing indexes for real queries, endpoints that return everything, work repeated on every render or request, large bundles or assets loaded up front, blocking calls on a hot path, and memory that keeps growing. Report only what grows with real use, and say how it grows.',
  },
  {
    id: 'tests', get name() { return tr('الاختبارات', 'Tests'); }, get note() { return tr('شنو مهم وما عليه اختبار، وشنو يفشل', 'What matters and has no test, and what fails'); }, role: 'tester', kind: 'tests',
    look: 'Find out how the project is tested and run its existing tests once. Report every failing test with its cause. Then name the important behaviour that has no test and would hurt if it broke, and tests that can\'t fail or that hide a bug. Group small gaps in the same file into one issue.',
  },
  {
    id: 'deps', get name() { return tr('المكتبات', 'Packages'); }, get note() { return tr('نسخ بيها ثغرات أو متروكة', 'Vulnerable or abandoned versions'); }, role: 'devops', kind: 'deps',
    look: 'Read the manifests and lock files. Run the package manager\'s own audit command if there is one (such as npm audit, pip-audit, dotnet list package --vulnerable); it only reads. Report packages with known vulnerabilities that this project really uses, packages that are abandoned or declared and never used, and mismatched versions. Say which version fixes it and whether the upgrade can break something. Don\'t install or upgrade anything.',
  },
  {
    id: 'quality', get name() { return tr('سهولة الصيانة', 'Maintainability'); }, get note() { return tr('تكرار، وتعقيد، وكود ميت', 'Duplication, complexity and dead code'); }, role: 'reviewer', kind: 'quality',
    look: 'Look for what will slow the next change down: duplicated logic that must be changed in several places, files or functions doing too many things, dead code, misleading names, configuration scattered or hard-coded, and documentation that is no longer true. Skip matters of taste and anything a formatter would fix.',
  },
];
// مو من القائمة اللي يختار منها المستخدم: يشتغل لوحده بعد التصليح (verify.js)
const VERIFY = { id: 'verify', get name() { return tr('التحقق من التصليح', 'Fix verification'); }, role: 'reviewer' };
const REPORT = { id: 'report', get name() { return tr('تقرير', 'Report'); }, role: 'docs' };
const checkOf = (id) => [VERIFY, REPORT, ...CHECKS].find((c) => c.id === id);
const isChoice = (id) => CHECKS.some((c) => c.id === id);

const VERIFY_PROMPT = `An earlier review of this project found the issues in the user's message, and they may have been fixed since, by another agent or by the user. Decide for each one whether the problem is really gone.

- You only read: you have no editing tools and no shell. Open the files and follow the code. If there is a note from a fixing agent, don't trust it, check it. If there is none, that says nothing about whether the issue was fixed: judge the code as it is now.
- The fix counts only if the cause is gone, not just the symptom, and the issue can't still happen another way through the same code.
- Judge only these issues. Don't review the rest of the project and don't report anything else.
- Call mcp__verify__verdict once for every issue, with a reason of one or two sentences in the language of the issue. If you can't tell from the code, answer fixed: false and say what is missing.
- End with one short sentence for the user. Read as little as you need.`;

const checkPrompt = (check, scope) => `You are doing one review of this project, called "${check.id}". The user started it from the app with one click, and the app shows what you report as a list of issues.

${roleOf(check.role).instructions}

What to look for:
${check.look}

Scope: ${scope === 'changes'
    ? 'only the uncommitted changes (git diff, git diff --staged and new files). Read the rest of the code as far as you need it to judge them. If there are no changes, or this isn\'t a git repository, say so and stop.'
    : 'the whole project. Get an overview first, then spend your time on the parts that matter most. Skip generated files, vendored code and build output.'}

How to work:
- You only read. You have no editing tools, and shell commands are for reading, for the project's own tests and for audits. Never change files, data or settings through the shell.
- The user has to approve each command, and the review stands still until they do. Use the file reading and search tools instead of the shell wherever they can answer the question, and don't write scripts to try things out: reason from the code.
- First call mcp__issues__list_issues with all set to true, and don't report something that is already there in other words.
- Verify each problem in the code before you report it: open the file and follow the path. Report what you are confident about. An issue that turns out to be wrong costs the user more than a missed small one.
- Report each problem with mcp__issues__report_issue, kind "${check.kind}" unless another kind fits clearly better, with the exact file and line. Most projects have few real problems. Stop at the 15 most important ones.
- End with a short summary for the user, in the language they write in: what you covered, the most important result, and what you could not check. Don't repeat the list.`;

const requestText = (check, scope) => tr(`فحص ${check.name}: ${scope === 'changes' ? 'التغييرات الأخيرة بس' : 'المشروع كله'}. كل مشكلة حقيقية سجلها بقائمة المشاكل، وبالأخير ملخص قصير.`, `${check.name} check: ${scope === 'changes' ? 'recent changes only' : 'the whole project'}. Add every real issue to the issues list, and end with a short summary.`);

function createChecks({ home = STUDIO_HOME, hub, chats, issues, reports, now = Date.now, log = () => {} }) {
  const typeOf = (id) => reports?.typeOf(id);
  const fileOf = (pid) => path.join(home, 'checks', `${pid}.json`);
  const books = new Map(); // رقم المشروع ← قائمة الفحوصات، الأحدث أول
  const waiting = []; // { pid, run, now }: ينتظر دوره. now: طلبها المستخدم وفتحها قدامه، فما تنتظر
  const active = new Map(); // رقم الجلسة ← { pid, run }

  function book(pid) {
    if (!books.has(pid)) {
      const data = readJson(fileOf(pid), null);
      const runs = Array.isArray(data?.runs) ? data.runs : [];
      // كان يشتغل لما انطفى البرنامج
      for (const r of runs) if (r.status === 'running' || r.status === 'queued') Object.assign(r, { status: 'stopped', endedAt: r.endedAt ?? now() });
      books.set(pid, runs);
    }
    return books.get(pid);
  }

  function changed(pid) {
    try {
      writeJson(fileOf(pid), { version: 1, runs: book(pid) });
    } catch (err) {
      log(`Checks of project ${pid} were not saved: ${err.message}`);
    }
    hub.publish('app', { op: 'checks', projectId: pid });
  }

  function checkTrust(pid) {
    const trust = chats.trustFor(pid);
    if (trust.needsTrust || !trust.safeGit) throw fail('NEEDS_TRUST', tr('هذا المشروع بيه إعدادات تشتغل لوحدها. راجعها ووافق عليها أول', 'This project has settings that run by themselves. Review and approve them first'));
  }

  // سجل جديد وجلسته، وياخذ دوره. fields: شنو يتغير بالسجل. settings و copy للجلسة. text: أول رسالة، وبدونها رسالة الفحص
  function add(pid, fields, { settings, copy, text, onDone, now: atOnce = false } = {}) {
    const run = { id: chats.newId(), scope: 'all', model: null, status: 'queued', at: now(), startedAt: null, endedAt: null, found: 0, known: 0, summary: '', error: '', usage: null, ...fields };
    book(pid).unshift(run); // قبل إنشاء الجلسة: هي تسأل setup() شنو ينضاف إلها
    try {
      chats.create(pid, { ...settings, mode: 'default', connectors: false, budget: null }, run.id, { copy });
    } catch (err) {
      book(pid).splice(book(pid).indexOf(run), 1);
      throw err;
    }
    waiting.push({ pid, run, text, onDone, now: atOnce });
    return run;
  }

  function launch(pid) {
    book(pid).splice(MAX_RUNS);
    changed(pid);
    pump();
  }

  const runOf = (pid, id) => book(pid).find((r) => r.id === id);

  function finish(pid, run, changes) {
    const entry = active.get(run.id);
    active.delete(run.id);
    Object.assign(run, { endedAt: now(), ...changes });
    changed(pid);
    entry?.onDone?.(run);
    pump();
  }

  function pump() {
    for (;;) {
      const at = waiting.findIndex((w) => w.now || active.size < PARALLEL);
      if (at === -1) return;
      const [entry] = waiting.splice(at, 1);
      const { pid, run } = entry;
      active.set(run.id, entry);
      Object.assign(run, { status: 'running', startedAt: now() });
      changed(pid);
      chats.send(pid, run.id, { text: entry.text ?? requestText(checkOf(run.check), run.scope) }, { remember: false })
        .catch((err) => finish(pid, run, { status: 'error', error: cut(err.message, 600) }));
    }
  }

  // أداة وحدة: الحكم على كل مشكلة
  const verdictServer = (sdk, pid, run) => sdk.createSdkMcpServer({
    name: 'verify',
    version: '1.0.0',
    alwaysLoad: true,
    tools: [
      sdk.tool('verdict', 'Say whether one issue is really fixed.', { id: z.number().int(), fixed: z.boolean(), reason: z.string().describe('What in the code shows it') }, async ({ id, fixed, reason }) => {
        if (!active.has(run.id) || !run.issues.includes(id)) return { content: [{ type: 'text', text: `#${id} is not one of the issues to judge now.` }], isError: true };
        run.verdicts = [...run.verdicts.filter((v) => v.id !== id), { id, fixed, reason: cut(str(reason).trim(), 1000) }];
        run.found = run.verdicts.filter((v) => !v.fixed).length;
        changed(pid);
        return { content: [{ type: 'text', text: 'Noted.' }] };
      }),
    ],
  });

  return {
    catalog: () => CHECKS.map(({ id, name, note }) => ({ id, name, note })),

    // بدون التقارير: إلها قسمها
    list: (pid) => book(pid).filter((r) => r.check !== REPORT.id),
    // تقارير تنكتب هسه أو تنتظر دورها، واللي وقفت قبل ما تنحفظ
    writing: (pid) => book(pid).filter((r) => r.check === REPORT.id && (r.status === 'queued' || r.status === 'running' || !reports.find(pid, r.id))),

    // جلسة فحص؟ ترجع شنو ينضاف لخيارات الجلسة، حتى لو انفتحت بعد إعادة التشغيل
    setup(pid, chatId) {
      const run = runOf(pid, chatId);
      // السجل القديم ينشال، والتقرير يبقى ويبقى يتعدل من جلسته
      const report = run?.check === REPORT.id ? run : reports?.find(pid, chatId);
      if (report) return reports.setup(pid, report);
      const check = run && checkOf(run.check);
      if (!check) return null;
      if (check === VERIFY) {
        return { check: check.id, append: VERIFY_PROMPT, disallowedTools: [...NO_EDITS, 'Bash', 'PowerShell'], source: { type: 'check', id: run.id, by: check.id }, servers: (sdk) => ({ verify: verdictServer(sdk, pid, run) }) };
      }
      return {
        check: check.id,
        append: checkPrompt(check, run.scope),
        disallowedTools: NO_EDITS,
        source: { type: 'check', id: run.id, by: check.id },
        onReport({ result }) {
          if (result === 'new' || result === 'reopened') run.found++;
          else if (result === 'again') run.known++;
          changed(pid);
        },
      };
    },

    start(pid, { checks, scope = 'all', model, effort } = {}) {
      const wanted = [...new Set(Array.isArray(checks) ? checks : [])];
      if (!wanted.length || !wanted.every(isChoice)) throw fail('INVALID_INPUT', tr('اختار فحص واحد على الأقل', 'Choose at least one check'));
      if (!SCOPES.includes(scope)) throw fail('INVALID_INPUT', tr(`النطاق لازم يكون واحد من: ${SCOPES.join(', ')}`, `The scope must be one of: ${SCOPES.join(', ')}`));
      checkTrust(pid);
      const busy = book(pid).filter((r) => r.status === 'running' || r.status === 'queued').map((r) => r.check);
      const fresh = wanted.filter((id) => !busy.includes(id));
      if (!fresh.length) throw fail('NOT_READY', tr('هذا الفحص يشتغل هسه', 'This check is already running'));
      const made = fresh.map((check) => add(pid, { check, scope, model: model ?? null }, { settings: { ...(model !== undefined && { model }), ...(effort !== undefined && { effort }) } }));
      launch(pid);
      return made;
    },

    // جلسة تقرا بس، تتأكد إن هاي المشاكل انحلت. text: المشاكل نفسها. onDone(run): run.verdicts بيها الأحكام
    verify(pid, { issues: ids, text, copy, model, now: atOnce, onDone }) {
      checkTrust(pid);
      const run = add(pid, { check: VERIFY.id, model: model ?? null, issues: ids, verdicts: [] }, { settings: { model: model ?? 'default', effort: null }, copy, text, onDone, now: atOnce });
      launch(pid);
      return run;
    },

    report(pid, { type, language, focus, model, effort } = {}) {
      const plan = reports.plan({ type, language, focus });
      checkTrust(pid);
      if (book(pid).some((r) => r.type === type && (r.status === 'running' || r.status === 'queued'))) throw fail('NOT_READY', tr('هذا التقرير ينكتب هسه', 'This report is already being written'));
      const run = add(pid, { check: REPORT.id, type, language: plan.language, model: model ?? null }, { settings: { ...(model !== undefined && { model }), ...(effort !== undefined && { effort }) }, text: plan.text });
      launch(pid);
      return run;
    },
    modelOf: (pid, id) => runOf(pid, id)?.model ?? undefined,

    async stop(pid, id) {
      const run = runOf(pid, id);
      if (!run) throw fail('CHAT_NOT_FOUND', tr('الفحص مو موجود', "The check doesn't exist"));
      const at = waiting.findIndex((w) => w.run === run);
      if (at !== -1) {
        const [entry] = waiting.splice(at, 1);
        Object.assign(run, { status: 'stopped', endedAt: now() });
        changed(pid);
        entry.onDone?.(run);
        return;
      }
      if (!active.has(id)) return;
      await (await chats.get(pid, id)).stop();
      if (active.has(id)) finish(pid, run, { status: 'stopped' });
    },

    // جولة خلصت بأي محادثة: إذا هي فحص، نسد سجله
    turnEnded(chat, { ok, stopped, text, error }) {
      const entry = active.get(chat.id);
      if (!entry) return;
      const lost = ok && !stopped && entry.run.check === REPORT.id && !reports.find(entry.pid, entry.run.id);
      const status = stopped ? 'stopped' : ok && !lost ? 'done' : 'error';
      finish(entry.pid, entry.run, { status, summary: cut(str(text).trim(), 4000), error: lost ? tr('خلص بدون ما يحفظ التقرير. افتح الجلسة وشوف شنو كال', 'It finished without saving the report. Open the session to see what it said') : ok || stopped ? '' : cut(str(error), 600), usage: chat.state.usage });
    },

    isVerify: (pid, id) => runOf(pid, id)?.check === VERIFY.id,
    checkOf: (pid, chatId) => runOf(pid, chatId)?.check ?? (reports?.find(pid, chatId) ? REPORT.id : null),

    // التقرير انحذف: سجله يروح وياه
    forget(pid, id) {
      const at = book(pid).findIndex((r) => r.id === id);
      if (at === -1) return;
      book(pid).splice(at, 1);
      changed(pid);
    },

    // للصرف: كل جلسة فحص شنو اسمها
    sessions: (pid) => new Map([
      ...(reports?.list(pid) ?? []).map((r) => [r.id, { kind: 'report', title: typeOf(r.type)?.name ?? r.title, role: typeOf(r.type)?.role }]),
      ...book(pid).map((r) => [r.id, r.check === REPORT.id
        ? { kind: 'report', title: typeOf(r.type)?.name ?? REPORT.name, role: typeOf(r.type)?.role }
        : { kind: 'check', title: checkOf(r.check)?.name ?? r.check, role: checkOf(r.check)?.role }]),
    ]),

    closeProject(pid) {
      for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].pid === pid) waiting.splice(i, 1);
      for (const [id, entry] of active) if (entry.pid === pid) active.delete(id);
      books.delete(pid);
    },
  };
}

module.exports = { createChecks, CHECKS, checkPrompt };
