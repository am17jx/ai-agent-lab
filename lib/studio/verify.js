// إعادة التحقق بعد التصليح: الـ Agent يقول «انحلت»، والبرنامج يعيد نفس اللي لكى المشكلة، وما تنسد إلا إذا نجح.
//   - مشكلة طلعت من أمر ينتهي (اختبار أو بناء): ينعاد نفس الأمر
//   - مشكلة لكاها فحص: جلسة Claude صغيرة تقرا بس، وتحكم على هاي المشاكل وحدها. مشاكل نفس المهمة كلها بجلسة وحدة
//   - غيرها (سجلها المستخدم أو Agent، أو خطأ بسيرفر شغال): ما في شي ينعاد، فتنسد مثل قبل، والمستخدم يكدر يطلب التحقق بنفسه
// التحقق يبدي لما الشغل يخلص مو بنصه، وإذا المستخدم وقّف الشغل ما نصرف على جلسة جديدة
const { describeIssues } = require('./issues');
const { tr } = require('./language');

function createVerifier({ issues, checks, copies, copyTests, usable = (model) => model, log = () => {} }) {
  const going = new Set(); // "مشروع:مشكلة" اللي تحققها شغال
  const key = (pid, id) => `${pid}:${id}`;

  const methodOf = ({ source }) => (source.type === 'run' && source.run ? 'run' : source.type === 'check' ? 'check' : null);

  function judge(pid, id, result) {
    going.delete(key(pid, id));
    issues.verdict(pid, id, result);
  }

  async function byCommand(pid, list, { command, cwd }, copy) {
    const all = (ok, text, run) => list.forEach((i) => judge(pid, i.id, { ok, how: 'run', text, copy, run }));
    try {
      const broken = copy && (await copyTests.prepare(pid, copy, cwd));
      if (broken) return all(false, tr(`المكتبات ما انتصبت بالنسخة (${broken.command})، فالأمر ما انعاد.`, `The packages didn't install in the copy (${broken.command}), so the command wasn't run again.`), broken.id);
      const done = await copyTests.toEnd(pid, { command, cwd, copy }, { quiet: true, name: tr(`تحقق: ${command}`, `Verify: ${command}`) });
      if (done.status === 'done') return all(true, tr(`انعاد ${command} ونجح.`, `Ran ${command} again, and it passed.`), done.id);
      if (done.status === 'stopped') return all(false, tr(`وقف ${command} قبل ما يكمل، فما تأكدنا.`, `${command} stopped before it finished, so we couldn't confirm.`), done.id);
      for (const i of list) {
        const same = done.failures.some((f) => f.title === i.title);
        const other = done.failures[0]?.title;
        judge(pid, i.id, { ok: false, how: 'run', copy, run: done.id, text: same ? tr(`انعاد ${command} وطلع نفس الخطأ.`, `Ran ${command} again, and the same error came up.`) : tr(`انعاد ${command} وبعده يفشل${other ? `: ${other}` : ''}.`, `Ran ${command} again, and it still fails${other ? `: ${other}` : ''}.`) });
      }
    } catch (err) {
      all(false, tr(`ما انعاد ${command}: ${err.message}`, `Couldn't run ${command} again: ${err.message}`));
    }
    return undefined;
  }

  function byReading(pid, list, copy, now) {
    // بدون ملاحظة (مثلًا المستخدم صلّحها بنفسه) ما نذكر Agent، حتى ما ينفهم إن محد صلّح شي
    const notes = list.filter((i) => i.note).map((i) => `#${i.id}: ${i.note}`).join('\n');
    const text = tr(`تأكد من تصليح ${list.length === 1 ? 'هاي المشكلة' : 'هاي المشاكل'}:\n\n${describeIssues(list)}`, `Verify the fix for ${list.length === 1 ? 'this issue' : 'these issues'}:\n\n${describeIssues(list)}`)
      + (notes && tr(`\n\nكلام الـ Agent اللي صلّح (للمعلومة بس):\n${notes}`, `\n\nWhat the agent that fixed it said (for information only):\n${notes}`));
    const copyOf = copy && copies.get(pid, copy);
    try {
      const { id: run } = checks.verify(pid, {
        now,
        issues: list.map((i) => i.id),
        text,
        copy: copyOf ?? undefined,
        model: usable(checks.modelOf(pid, list[0].source.id)),
        onDone(run) {
          const none = run.status === 'done' ? tr('التحقق خلص بدون جواب واضح على هاي المشكلة.', 'Verification finished without a clear answer on this issue.') : run.status === 'stopped' ? tr('التحقق وقف قبل ما يكمل.', 'Verification stopped before it finished.') : tr(`التحقق ما اشتغل: ${run.error}`, `Verification didn't work: ${run.error}`);
          for (const i of list) {
            const v = run.verdicts.find((x) => x.id === i.id);
            judge(pid, i.id, { ok: v?.fixed === true, how: 'check', text: v?.reason ?? none, copy, run: run.id });
          }
        },
      });
      issues.checkedBy(pid, list.map((i) => i.id), run);
    } catch (err) {
      log(`Verification didn't start: ${err.message}`);
      for (const i of list) judge(pid, i.id, { ok: false, how: 'check', text: tr(`التحقق ما بدا: ${err.message}`, `Verification didn't start: ${err.message}`), copy });
    }
  }

  function launch(pid, list, copy, { reading = true, now = false } = {}) {
    for (const i of list) going.add(key(pid, i.id));
    const commands = new Map();
    const toRead = [];
    for (const i of list) {
      if (methodOf(i) !== 'run') toRead.push(i);
      else {
        const { command, cwd } = i.source.run;
        const at = `${cwd}|${command}`;
        if (!commands.has(at)) commands.set(at, { run: i.source.run, list: [] });
        commands.get(at).list.push(i);
      }
    }
    for (const c of commands.values()) byCommand(pid, c.list, c.run, copy);
    if (toRead.length && reading) byReading(pid, toRead, copy, now);
    else for (const i of toRead) judge(pid, i.id, { ok: false, how: 'check', copy, text: tr('الـ Agent قال انحلت، بس الشغل وقف قبل ما ينعاد الفحص.', "The agent said it's resolved, but the work stopped before the check could run again.") });
  }

  return {
    // من أداة resolve_issue. true: المشكلة تنتظر التحقق، وما تنسد هسه
    claim(pid, id, note, source) {
      const issue = issues.get(pid, id);
      if (!issues.options(pid).verify || !methodOf(issue) || source.type === 'check') return false;
      issues.claim(pid, id, { note, work: { type: source.type, id: source.id } });
      return true;
    },

    // الجلسة أو الفريق خلص: نتأكد من كل اللي قال عنها انحلت
    workEnded(pid, workId, { stopped = false } = {}) {
      const list = issues.list(pid).filter((i) => i.status === 'verifying' && i.work?.id === workId && !going.has(key(pid, i.id)));
      if (list.length) launch(pid, list, copies.idOf(workId), { reading: !stopped });
    },

    // بطلب المستخدم، لأي مشكلة. الواجهة تفتح جلسته (checking) قدامه، فتبدي هسه وما تنتظر دورها
    verify(pid, id) {
      const issue = issues.get(pid, id);
      if (going.has(key(pid, issue.id)) || issue.status === 'fixing') return issue;
      issues.claim(pid, issue.id);
      launch(pid, [issue], issue.work ? copies.idOf(issue.work.id) : null, { now: true });
      return issue;
    },
  };
}

module.exports = { createVerifier };
