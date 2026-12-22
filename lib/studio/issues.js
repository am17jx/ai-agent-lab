// مشاكل المشروع بمكان واحد: من الفحوصات، ومن أخطاء التشغيل، ومن الـ Agents وهم يشتغلون، ومن المستخدم.
// كل مشروع ملف JSON بمجلد .agent-lab/issues/. نفس المشكلة ما تنضاف مرتين: عدّادها يزيد، وإذا كانت محلولة تنفتح من جديد
const crypto = require('crypto');
const path = require('path');
const { fail } = require('./errors');
const { tr } = require('./language');
const { STUDIO_HOME, readJson, writeJson } = require('./store');
const { cut, str } = require('./toolView');

const KINDS = ['security', 'bug', 'design', 'performance', 'tests', 'deps', 'quality', 'runtime'];
const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const STATUSES = ['open', 'fixing', 'resolved', 'ignored']; // و verifying: الـ Agent قال انحلت، والبرنامج يتأكد (verify.js)
const MAX_ISSUES = 600;
const SAVE_DELAY = 300;
const NEAR = 3; // نفس الملف ونفس النوع وقريب من نفس السطر: نفس المشكلة، حتى لو انكتبت بكلام ثاني

const isOpen = (issue) => ['open', 'fixing', 'verifying'].includes(issue.status);

// الأرقام والمعرّفات تتغير كل مرة، ونص الخطأ نفسه
const normal = (text) => str(text).toLowerCase().replace(/0x[0-9a-f]+|[0-9a-f]{8}-[0-9a-f-]{27}|\d+/g, '#').replace(/["'`«»]/g, '').replace(/\s+/g, ' ').trim();
const fingerprint = ({ kind, file, title }) => crypto.createHash('sha1').update(`${kind}|${str(file).toLowerCase()}|${normal(title)}`).digest('hex').slice(0, 16);

const cleanFile = (file) => cut(str(file).trim().replaceAll('\\', '/').replace(/^\.\//, ''), 500);
const cleanLine = (line) => (Number.isInteger(line) && line > 0 ? line : null);

function clean(input) {
  const title = cut(str(input?.title).replace(/\s+/g, ' ').trim(), 200);
  if (!title) throw fail('INVALID_INPUT', tr('اكتب عنوان المشكلة', "Write the issue's title"));
  const kind = input.kind ?? 'bug';
  const severity = input.severity ?? 'medium';
  if (!KINDS.includes(kind)) throw fail('INVALID_INPUT', tr(`نوع المشكلة لازم يكون واحد من: ${KINDS.join(', ')}`, `The issue type must be one of: ${KINDS.join(', ')}`));
  if (!SEVERITIES.includes(severity)) throw fail('INVALID_INPUT', tr(`الخطورة لازم تكون وحدة من: ${SEVERITIES.join(', ')}`, `The severity must be one of: ${SEVERITIES.join(', ')}`));
  return {
    title, kind, severity,
    details: cut(str(input.details).trim(), 6000),
    suggestion: cut(str(input.suggestion).trim(), 3000),
    file: cleanFile(input.file),
    line: cleanLine(input.line),
  };
}

function createIssues({ home = STUDIO_HOME, hub, now = Date.now, log = () => {} } = {}) {
  const fileOf = (pid) => path.join(home, 'issues', `${pid}.json`);
  const books = new Map(); // رقم المشروع ← { seq, issues }
  const dirty = new Set();
  let timer;

  function book(pid) {
    if (!books.has(pid)) {
      const data = readJson(fileOf(pid), null);
      const issues = Array.isArray(data?.issues) ? data.issues : [];
      for (const i of issues) if (i.status === 'fixing' || i.status === 'verifying') Object.assign(i, { status: 'open', checking: null }); // الشغل عليها وقف وية البرنامج
      books.set(pid, { seq: data?.seq ?? issues.length, verify: data?.verify !== false, issues });
    }
    return books.get(pid);
  }

  function saveNow() {
    clearTimeout(timer);
    timer = undefined;
    for (const pid of dirty) {
      dirty.delete(pid);
      try {
        writeJson(fileOf(pid), { version: 1, ...book(pid) });
      } catch (err) {
        log(`Issues of project ${pid} were not saved: ${err.message}`);
      }
    }
  }

  function changed(pid) {
    dirty.add(pid);
    timer ??= setTimeout(saveNow, SAVE_DELAY);
    hub.publish('app', { op: 'issues', projectId: pid });
  }

  function get(pid, id) {
    const issue = book(pid).issues.find((i) => i.id === Number(id));
    if (!issue) throw fail('ISSUE_NOT_FOUND', tr('المشكلة مو موجودة', "The issue doesn't exist"));
    return issue;
  }

  const setStatus = (issue, status) => {
    issue.status = status;
    issue.checking = null;
    issue.updatedAt = now();
    issue.resolvedAt = status === 'resolved' ? now() : null;
  };

  // نفس الجلسة سجلت وحدتين قريبات من بعض: تعرفهن مختلفات، فما ندمجهن بس لأن السطر قريب
  function same(issues, next, key, source) {
    return issues.find((i) => i.key === key)
      ?? (next.kind !== 'runtime' && next.file && next.line
        ? issues.find((i) => i.kind === next.kind && !(source.id && i.source.id === source.id) && i.line && i.file.toLowerCase() === next.file.toLowerCase() && Math.abs(i.line - next.line) <= NEAR)
        : undefined);
  }

  return {
    get,
    list: (pid) => [...book(pid).issues].sort((a, b) => b.lastAt - a.lastAt),

    counts(pid) {
      const open = book(pid).issues.filter(isOpen);
      return { open: open.length, urgent: open.filter((i) => i.severity === 'critical' || i.severity === 'high').length };
    },

    // source: { type: 'check' | 'run' | 'browser' | 'chat' | 'team' | 'user', id, by }. يرجع { issue, result: 'new' | 'again' | 'reopened' | 'ignored' }
    report(pid, input, source = { type: 'user' }) {
      const next = clean(input);
      const data = book(pid);
      const key = fingerprint(next);
      const at = now();
      const old = same(data.issues, next, key, source);
      if (old) {
        old.count++;
        old.lastAt = at;
        let result = old.status === 'ignored' ? 'ignored' : 'again';
        if (old.status === 'resolved') {
          setStatus(old, 'open');
          old.reopened = true;
          old.verified = null;
          result = 'reopened';
        }
        if (next.details && next.kind === 'runtime') old.details = next.details; // آخر مرة صار بيها هي الأنفع
        changed(pid);
        return { issue: old, result };
      }
      const issue = { id: ++data.seq, key, ...next, source, status: 'open', count: 1, firstAt: at, lastAt: at, updatedAt: at, resolvedAt: null, note: '', work: null };
      data.issues.push(issue);
      if (data.issues.length > MAX_ISSUES) {
        const done = data.issues.findIndex((i) => !isOpen(i));
        data.issues.splice(done === -1 ? 0 : done, 1);
      }
      changed(pid);
      return { issue, result: 'new' };
    },

    update(pid, id, { status, severity, note } = {}) {
      const issue = get(pid, id);
      if (status !== undefined && !STATUSES.includes(status)) throw fail('INVALID_INPUT', tr(`الحالة لازم تكون وحدة من: ${STATUSES.join(', ')}`, `The status must be one of: ${STATUSES.join(', ')}`));
      if (severity !== undefined && !SEVERITIES.includes(severity)) throw fail('INVALID_INPUT', tr(`الخطورة لازم تكون وحدة من: ${SEVERITIES.join(', ')}`, `The severity must be one of: ${SEVERITIES.join(', ')}`));
      if (severity) issue.severity = severity;
      if (note !== undefined) issue.note = cut(str(note).trim(), 3000);
      if (status && status !== issue.status) setStatus(issue, status);
      changed(pid);
      return issue;
    },

    // بدا شغل على هذي المشاكل: work = { type: 'chat' | 'team', id }
    link(pid, ids, work) {
      for (const id of ids) {
        const issue = get(pid, id);
        issue.work = work;
        issue.verified = null;
        setStatus(issue, 'fixing');
      }
      changed(pid);
    },

    // verify: نتأكد لوحدنا بعد كل تصليح
    options: (pid) => ({ verify: book(pid).verify }),
    setOptions(pid, { verify } = {}) {
      if (typeof verify !== 'boolean') throw fail('INVALID_INPUT', tr('verify لازم تكون true أو false', 'verify must be true or false'));
      book(pid).verify = verify;
      changed(pid);
      return { verify };
    },

    // الـ Agent يقول انحلت: تنتظر التحقق. work: الجلسة اللي صلّحتها
    claim(pid, id, { note, work } = {}) {
      const issue = get(pid, id);
      if (note !== undefined) issue.note = cut(str(note).trim(), 3000);
      if (work) issue.work = work;
      issue.verified = null;
      setStatus(issue, 'verifying');
      changed(pid);
      return issue;
    },

    // جلسة تقرا الكود بدت تتحقق من هاي المشاكل: الواجهة تفتحها، وتبيّن إذا تنتظر موافقة
    checkedBy(pid, ids, run) {
      for (const id of ids) get(pid, id).checking = run;
      changed(pid);
    },

    // نتيجة التحقق: { ok, how: 'run' | 'check', text, copy, run }. إذا المستخدم غيّر حالتها بهذا الوقت، قراره يبقى
    verdict(pid, id, result) {
      const issue = book(pid).issues.find((i) => i.id === id);
      if (!issue || issue.status !== 'verifying') return;
      issue.verified = { ...result, text: cut(str(result.text).trim(), 1000), at: now() };
      setStatus(issue, result.ok ? 'resolved' : 'open');
      changed(pid);
    },

    // الشغل وقف أو خلص، واللي ما انحل يرجع مفتوح
    release(pid, workId) {
      const left = book(pid).issues.filter((i) => i.status === 'fixing' && i.work?.id === workId);
      for (const issue of left) setStatus(issue, 'open');
      if (left.length) changed(pid);
    },

    remove(pid, id) {
      const data = book(pid);
      data.issues.splice(data.issues.indexOf(get(pid, id)), 1);
      changed(pid);
    },

    close: saveNow,
  };
}

// المشاكل كنص لطلب التصليح. كلامها ممكن جاي من مخرجات برنامج أو صفحة، فينعطى كبيانات مو كتعليمات
function describeIssues(issues) {
  return issues.map((i) => {
    const where = i.file ? tr(`\nالمكان: ${i.file}${i.line ? `:${i.line}` : ''}`, `\nLocation: ${i.file}${i.line ? `:${i.line}` : ''}`) : '';
    const details = i.details ? tr(`\nالتفاصيل:\n${i.details}`, `\nDetails:\n${i.details}`) : '';
    const suggestion = i.suggestion ? tr(`\nاقتراح الحل: ${i.suggestion}`, `\nSuggested fix: ${i.suggestion}`) : '';
    return `<issue id="${i.id}">\n${i.title}${where}${details}${suggestion}`.replace(/<\/issue/gi, '&lt;/issue') + '\n</issue>';
  }).join('\n\n');
}

module.exports = { createIssues, describeIssues, isOpen, KINDS, SEVERITIES, STATUSES };
