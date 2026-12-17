// كل أداة يستخدمها الـ Agent تصير هنا وصف صغير جاهز للعرض: نوعها، وعلى شنو اشتغلت، وشنو طلع منها.
// الواجهة ما تشوف شكل رسائل الـ SDK أبدًا، فإذا تغيّر شكلها نغيّر هذا الملف بس
const fs = require('fs');
const path = require('path');
const { displayPath, isInside } = require('./paths');
const { diffLines, countChanges, limitHunks } = require('./diff');
const { tr } = require('./language');

const MAX_OUTPUT = 16_000;
const MAX_ANSWER = 12_000; // جواب agent فرعي
const OUTPUT_CHUNK = 64 * 1024;
const MAX_LIST = 60;
const MAX_PREVIEW_FILE = 1024 * 1024;

// أدوات داخلية: تحديث قائمة المهام ينعرض بشريط المهام، والبقية ما تعني شي للمستخدم
const TASK_TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TaskGet', 'TaskList', 'TodoWrite']);
const HIDDEN_TOOLS = new Set([...TASK_TOOLS, 'ToolSearch']);

const str = (v) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : JSON.stringify(v));
const cut = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);
// المخرجات الطويلة: البداية والنهاية أهم من النص، لأن الخطأ عادةً بآخر الأسطر
// skipped: حروف انشالت من النص قبل ما يوصل هنا
function cutMiddle(text, max = MAX_OUTPUT, skipped = 0) {
  if (text.length <= max) return { text, truncated: skipped > 0 };
  const head = Math.floor(max * 0.3);
  return { text: tr(`${text.slice(0, head)}\n\n… (${text.length - max + skipped} حرف محذوف من العرض) …\n\n${text.slice(text.length - (max - head))}`, `${text.slice(0, head)}\n\n… (${text.length - max + skipped} characters left out of the view) …\n\n${text.slice(text.length - (max - head))}`), truncated: true };
}
// ألوان الترمينال (ANSI) وعلامات التحكم ما تنعرض بالمتصفح
// eslint-disable-next-line no-control-regex
const stripAnsi = (text) => text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

// المدخلات الطويلة تنقص للعرض. clipped: المستخدم لازم يعرف إن الباقي ما ينعرض قبل ما يوافق
const clip = (field, text, max) => ({ [field]: cut(text, max), ...(text.length > max && { clipped: true }) });
const clipJson = (value) => clip('input', value && typeof value === 'object' && Object.keys(value).length ? JSON.stringify(value, null, 2) : '', 4000);

function readCurrent(root, file) {
  try {
    const full = path.resolve(root, file);
    if (!isInside(root, full)) return null; // برا المشروع: ما نقرا محتواه للواجهة
    const stat = fs.statSync(full);
    if (!stat.isFile() || stat.size > MAX_PREVIEW_FILE) return null;
    return fs.readFileSync(full, 'utf8');
  } catch {
    return null;
  }
}

const withPatch = (view, hunks, change) => ({ ...view, change, ...countChanges(hunks), ...limitHunks(hunks) });
const fromText = (text) => diffLines('', text);

// الفرق من مدخلات الأداة نفسها. live: الملف بعده ما تغيّر (بطاقة الموافقة)، فنقدر نقرا الحالي ونطلع أرقام الأسطر الصحيحة
function editView(name, input, { root, live }) {
  const file = str(input.file_path ?? input.notebook_path);
  const view = { path: displayPath(root, file), fullPath: file };
  if (name === 'NotebookEdit') return withPatch({ ...view, cell: str(input.cell_id ?? input.cell_number) }, fromText(str(input.new_source)), input.edit_mode === 'insert' ? 'create' : 'update');
  const current = live ? readCurrent(root, file) : null;
  if (name === 'Write') {
    const content = str(input.content);
    return current === null ? withPatch(view, fromText(content), live ? 'create' : 'write') : withPatch(view, diffLines(current, content), 'update');
  }
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  if (current !== null) {
    let next = current;
    for (const e of edits) {
      const before = str(e.old_string);
      if (!before || !next.includes(before)) continue;
      next = e.replace_all ? next.split(before).join(str(e.new_string)) : next.replace(before, () => str(e.new_string));
    }
    if (next !== current) return withPatch(view, diffLines(current, next), 'update');
  }
  // من التاريخ: ما نعرف رقم السطر، فنعرض الفرق بدون أرقام
  const hunks = edits.flatMap((e) => diffLines(str(e.old_string), str(e.new_string)).map((h) => ({ ...h, oldStart: null, newStart: null })));
  return withPatch(view, hunks, 'update');
}

const questionView = (input) => ({
  questions: (Array.isArray(input.questions) ? input.questions : []).map((q) => ({
    question: str(q.question),
    header: str(q.header),
    multi: q.multiSelect === true,
    options: (Array.isArray(q.options) ? q.options : []).map((o) => ({ label: str(o.label), description: str(o.description), preview: o.preview ? str(o.preview) : undefined })),
  })),
});

// اسم الأداة ومدخلاتها ← { kind, view }
function describeTool(name, input, options) {
  const i = input && typeof input === 'object' ? input : {};
  const { root } = options;
  switch (name) {
    case 'Read':
      return { kind: 'read', view: { path: displayPath(root, str(i.file_path)), fullPath: str(i.file_path), from: i.offset, limit: i.limit, pages: i.pages } };
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'NotebookEdit':
      return { kind: 'edit', view: editView(name, i, options) };
    case 'Bash':
    case 'PowerShell':
      return { kind: 'command', view: { ...clip('command', str(i.command), 8000), title: str(i.description), background: i.run_in_background === true, shell: name === 'Bash' ? 'bash' : 'powershell' } };
    case 'Glob':
      return { kind: 'search', view: { mode: 'files', pattern: str(i.pattern), path: i.path ? displayPath(root, str(i.path)) : '' } };
    case 'Grep':
      return { kind: 'search', view: { mode: 'content', pattern: str(i.pattern), path: i.path ? displayPath(root, str(i.path)) : '', glob: str(i.glob ?? i.type) } };
    case 'WebSearch':
      return { kind: 'web', view: { query: str(i.query) } };
    case 'WebFetch':
      return { kind: 'web', view: { url: str(i.url), query: cut(str(i.prompt), 400) } };
    case 'Task':
    case 'Agent':
      return { kind: 'agent', view: { title: str(i.description), agent: str(i.subagent_type) || 'general-purpose', ...clip('prompt', str(i.prompt), 6000), background: i.run_in_background === true } };
    case 'AskUserQuestion':
      return { kind: 'question', view: questionView(i) };
    case 'ExitPlanMode':
      return { kind: 'plan', view: { plan: str(i.plan), file: str(i.planFilePath) } };
    case 'EnterPlanMode':
      return { kind: 'plan_start', view: {} };
    case 'Skill':
      return { kind: 'skill', view: { name: str(i.skill ?? i.command), args: cut(str(i.args), 400) } };
    case 'TaskStop':
    case 'KillShell':
    case 'TaskOutput':
    case 'BashOutput':
    case 'Monitor':
      return { kind: 'background', view: { action: name, title: cut(str(i.description ?? i.task_id ?? i.shell_id ?? i.bash_id), 200) } };
    default: {
      const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
      if (mcp?.[1] === 'team') return { kind: 'team', view: { action: mcp[2], input: i } };
      if (mcp?.[1] === 'issues') return { kind: 'issues', view: { action: mcp[2], input: { id: i.id, title: cut(str(i.title), 200), severity: str(i.severity), note: cut(str(i.note), 400), file: str(i.file), line: i.line } } };
      if (mcp) return { kind: 'mcp', view: { server: mcp[1].replace(/^claude_ai_/, '').replaceAll('_', ' '), tool: mcp[2], ...clipJson(i) } };
      return { kind: 'other', view: { tool: name, ...clipJson(i) } };
    }
  }
}

// محتوى tool_result: نص، أو قائمة بلوكات
function resultText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b.type === 'text' ? b.text : b.type === 'image' ? tr('[صورة]', '[image]') : '')).filter(Boolean).join('\n');
}

const countLines = (text) => (text ? text.replace(/\n$/, '').split('\n').length : 0);
// رسائل داخلية يضيفها Claude Code بآخر النتيجة للنموذج، مو للمستخدم
const stripReminders = (text) => text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trimEnd();

function searchResult(view, s, text, root) {
  if (s && Array.isArray(s.filenames)) {
    const files = s.filenames.map((f) => displayPath(root, f));
    if (s.mode === 'content' || (s.content && !files.length)) {
      const body = cutMiddle(stripReminders(str(s.content)));
      return { count: s.numLines ?? countLines(str(s.content)), unit: 'lines', text: body.text, truncated: body.truncated };
    }
    return { count: s.numMatches ?? s.numFiles ?? files.length, unit: s.numMatches === undefined ? 'files' : 'matches', files: files.slice(0, MAX_LIST), truncated: s.truncated === true || files.length > MAX_LIST };
  }
  if (/^No (files|matches) found/i.test(text)) return { count: 0, unit: 'files', files: [] };
  const lines = text.split('\n').filter((l) => l && !/^Found \d+ (file|line|match)/i.test(l));
  if (view.mode === 'files') return { count: lines.length, unit: 'files', files: lines.slice(0, MAX_LIST).map((f) => displayPath(root, f)) };
  return { count: lines.length, unit: 'lines', text: cutMiddle(text).text };
}

function webResult(view, s, text) {
  if (Array.isArray(s?.results)) {
    const links = s.results.flatMap((r) => (Array.isArray(r?.content) ? r.content : [])).filter((l) => /^https?:\/\//.test(l?.url ?? ''));
    return { links: links.slice(0, 12).map((l) => ({ title: cut(str(l.title), 160), url: l.url })), count: links.length };
  }
  if (s && typeof s === 'object' && s.result !== undefined) return { status: s.code, text: cutMiddle(str(s.result), 4000).text };
  const links = [...text.matchAll(/"title":"((?:[^"\\]|\\.)*)","url":"(https?:[^"]+)"/g)].map((m) => ({ title: cut(m[1], 160), url: m[2] }));
  return links.length ? { links: links.slice(0, 12), count: links.length } : { text: cutMiddle(text, 4000).text };
}

// الأمر راح للخلفية: سطر للنموذج بآخر النتيجة يكول وين تنكتب مخرجاته، وما ينعرض
const TO_BACKGROUND = /(?:^|\n)Command (?:running in background with ID: |[^\n]*moved to the background \(ID: )([\w-]+)[\s\S]*$/;
const AGENT_TO_BACKGROUND = /^Async agent launched/;
const CREATED = /^File created successfully/; // Write على ملف ما كان موجود. بالتاريخ النص هو الدليل الوحيد

// نتيجة الأداة ← وصف صغير. structured: tool_use_result (بالرسائل الحية بس، التاريخ المحفوظ ما بيه)
function describeResult(kind, view, { content, structured, root }) {
  const text = stripReminders(stripAnsi(resultText(content)));
  const s = structured && typeof structured === 'object' ? structured : null;
  switch (kind) {
    case 'read': {
      if (s?.file?.numLines !== undefined) return { lines: s.file.numLines, total: s.file.totalLines, from: s.file.startLine };
      if (s && s.type !== 'text') return { media: s.type };
      return Array.isArray(content) && content.some((b) => b.type === 'image') ? { media: 'image' } : { lines: countLines(text) };
    }
    case 'edit': {
      if (!s?.filePath) return CREATED.test(text) ? { change: 'create' } : {};
      const created = s.type === 'create';
      const hunks = s.structuredPatch?.length ? s.structuredPatch : created ? fromText(str(s.content)) : null;
      return hunks ? withPatch({}, hunks, created ? 'create' : 'update') : {};
    }
    case 'command': {
      const raw = stripAnsi(s && s.stdout !== undefined ? [s.stdout, s.stderr].filter(Boolean).join('\n') : text);
      const moved = !s || s.backgroundTaskId ? raw.match(TO_BACKGROUND) : null;
      const body = cutMiddle((moved ? raw.slice(0, moved.index) : raw).replace(/\s+$/, ''));
      const taskId = s?.backgroundTaskId ?? moved?.[1];
      return { output: body.text, truncated: body.truncated, interrupted: s?.interrupted === true, taskId, background: taskId ? true : undefined };
    }
    case 'search':
      return searchResult(view, s, text, root);
    case 'web':
      return webResult(view, s, text);
    case 'agent': {
      const background = s?.status === 'async_launched' || AGENT_TO_BACKGROUND.test(text); // بعده ما جاوب: النص كله للنموذج
      // الخادم يضيف بآخر الجواب رقم الـ agent وتعليمات للنموذج: ما تنعرض
      const answer = background ? '' : Array.isArray(s?.content) ? resultText(s.content) : text.replace(/\n*agentId: [\s\S]*$/, '').replace(/\n*<usage>[\s\S]*$/, '');
      return { text: cutMiddle(answer, MAX_ANSWER).text, tokens: s?.totalTokens, tools: s?.totalToolUseCount, ms: s?.totalDurationMs, agentId: s?.agentId ?? text.match(/\bagentId: ([\w-]+)/)?.[1], background };
    }
    case 'question': {
      const answers = s?.answers ?? Object.fromEntries([...text.matchAll(/"((?:[^"\\]|\\.)*)"="((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], m[2]]));
      return { answers: Object.fromEntries(Object.entries(answers).map(([q, a]) => [q, Array.isArray(a) ? a.join(tr('، ', ', ')) : str(a)])) };
    }
    case 'plan':
    case 'plan_start':
    case 'skill':
      return {};
    default: {
      const body = cutMiddle(text, 8000);
      return { text: body.text, truncated: body.truncated };
    }
  }
}

// مخرجات أمر بالخلفية موجودة بملف، وممكن تكون ضخمة: نقرا بدايتها ونهايتها بس. null: الملف ما ينقرا
function readOutput(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const { size } = fs.fstatSync(fd);
    const read = (from, length) => {
      const buffer = Buffer.alloc(length);
      return buffer.toString('utf8', 0, fs.readSync(fd, buffer, 0, length, from));
    };
    if (size <= 2 * OUTPUT_CHUNK) return { text: read(0, size), skipped: 0 };
    return { text: `${read(0, OUTPUT_CHUNK)}\n…\n${read(size - OUTPUT_CHUNK, OUTPUT_CHUNK)}`, skipped: size - 2 * OUTPUT_CHUNK };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// شغل بالخلفية خلص بعد ما رجعت أداته ← نفس وصف اللي خلص عادي. m: إشعار النهاية
function describeEnd({ kind, result = {}, ms }, m) {
  const status = m.status === 'completed' ? 'done' : m.status === 'failed' ? 'error' : 'stopped';
  const summary = stripReminders(stripAnsi(str(m.summary))).trim();
  const { background, ...launched } = result;
  if (kind === 'command') {
    const file = readOutput(m.output_file);
    const raw = stripAnsi(file?.text ?? '');
    const foot = raw.match(/\s*\[exited with code (-?\d+)\]\s*$/);
    const code = foot?.[1] ?? summary.match(/exit code (-?\d+)/)?.[1];
    const error = status === 'error' ? (code ? `Exit code ${code}` : summary) : undefined;
    const end = { status, error, ms: m.duration_ms ?? ms };
    if (!file) return { ...end, result };
    const body = cutMiddle((foot ? raw.slice(0, foot.index) : raw).replace(/\s+$/, ''), MAX_OUTPUT, file.skipped);
    return { ...end, result: { ...launched, output: [error, body.text].filter(Boolean).join('\n'), truncated: body.truncated } };
  }
  const error = status === 'error' ? summary : undefined;
  if (kind === 'agent') {
    const text = status === 'done' ? cutMiddle(summary, MAX_ANSWER).text : '';
    return { status, error, result: { ...launched, text, tokens: m.usage?.total_tokens, tools: m.usage?.tool_uses, ms: m.usage?.duration_ms } };
  }
  return { status, error, result: { ...launched, text: cutMiddle(summary, 8000).text || launched.text } };
}

module.exports = { describeTool, describeResult, describeEnd, resultText, stripAnsi, stripReminders, cutMiddle, cut, str, HIDDEN_TOOLS, TASK_TOOLS };
