// المحادثة كقائمة عناصر جاهزة للعرض. نفس الكود للرسائل الحية (من query) وللتاريخ المحفوظ (getSessionMessages)،
// فالمحادثة تبين نفسها سواء تابعتها مباشرة أو فتحتها بعد يومين.
//
// العناصر:
//   user   رسالة المستخدم، uuid = نقطة التراجع          team  رسائل من أعضاء الفريق أو من لوحة المهام
//   text   جواب الـ Agent         note    ملاحظة قصيرة بين الخطوات
//   tool   استخدام أداة (parent: رقم الـ agent الفرعي اللي استخدمها)
//   notice تنبيه أو خطأ           compact تلخيص المحادثة          turn  نهاية جولة
//
// كل تغيير يطلع كعملية (op) وحدة: put (عنصر جديد أو محدّث)، append (نص يكمل)، remove، reset
const { describeTool, describeResult, describeEnd, resultText, stripAnsi, stripReminders, cutMiddle, cut, str, HIDDEN_TOOLS, TASK_TOOLS } = require('./toolView');
const { unwrap } = require('./teamPrompts');

const MAX_USER_TEXT = 60_000;
const DENIED = /^(?:The user doesn't want to|User (?:rejected|denied)|Permission to use .+ has been denied|The agent proposed a plan that was rejected)/i;
const INTERRUPTED = /^\[Request interrupted by user/;

// ملف الخطة يكتبه وضع الخطة لنفسه بمجلد المستخدم. الخطة تنعرض ببطاقتها، والملف ما يحتاج ينعرض
const PLAN_FILE = /[\\/]\.claude[\\/]plans[\\/][^\\/]+\.md$/;
const isPlanFile = (input) => PLAN_FILE.test(str(input?.file_path));

const tag = (text, name) => text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim();

// نص رسالة مستخدم مثل ما هي محفوظة ← شنو ينعرض منها. null: رسالة داخلية ما تنعرض
function readUserText(raw) {
  const text = raw.trim();
  if (!text) return null;
  if (INTERRUPTED.test(text)) return { notice: 'stopped' };
  const messages = unwrap(text);
  if (messages) return { messages };
  if (/^<command-(?:name|message)>/.test(text)) {
    const name = tag(text, 'command-name') ?? '';
    return { text: `${name.startsWith('/') ? name : `/${name}`} ${tag(text, 'command-args') ?? ''}`.trim(), command: true };
  }
  const local = tag(text, 'local-command-stdout') ?? tag(text, 'local-command-stderr');
  if (local !== undefined) return local ? { notice: 'output', text: stripAnsi(local) } : null;
  if (/^<(?:local-command-caveat|task-notification|bash-input|bash-stdout|user-prompt-submit-hook)>/.test(text)) return null;
  if (/^(?:Caveat: The messages below|This session is being continued from a previous conversation|Base directory for this skill:)/.test(text)) return null;
  const clean = stripReminders(text.replace(/<(ide_opened_file|ide_selection|ide_diagnostics)>[\s\S]*?<\/\1>/g, '')).trim();
  return clean ? { text: cut(clean, MAX_USER_TEXT) } : null;
}

const countImages = (content) => (Array.isArray(content) ? content.filter((b) => b.type === 'image').length : 0);

// أخطاء الـ API ← كود ثابت، والواجهة تختار النص والحل المناسب لكل كود
const API_ERRORS = new Set(['authentication_failed', 'oauth_org_not_allowed', 'billing_error', 'rate_limit', 'overloaded', 'invalid_request', 'model_not_found', 'server_error', 'max_output_tokens']);

class Transcript {
  // root: مجلد المشروع (المسارات تنعرض نسبية له). emit: تستلم كل عملية
  constructor({ root, emit = () => {}, now = Date.now }) {
    this.root = root;
    this.emit = emit;
    this.now = now;
    this.clear();
  }

  clear() {
    this.items = new Map();
    this.tasks = new Map(); // قائمة مهام الـ Agent نفسه
    this.open = new Map(); // البلوكات اللي بعدها تنكتب: parent ← { messageId, blocks: index ← {...} }
    this.hidden = new Map(); // أدوات ما تنعرض، نحتاج مدخلاتها لما توصل نتيجتها
    this.byMessage = new Map(); // uuid الرسالة ← عناصرها (للحذف إذا انسحبت الرسالة)
    this.agents = new Map(); // task_id ← رقم أداة الـ agent
    this.early = new Map(); // شغل بالخلفية خلص قبل ما توصل نتيجة أداته ← إشعار نهايته
    this.approvedAt = new Map(); // أداة انتظرت المستخدم ← متى وافق
    this.count = 0;
  }

  // ---- عمليات أساسية ----
  put(item) {
    this.items.set(item.id, item);
    this.emit({ op: 'put', item });
    return item;
  }

  patch(id, changes) {
    const item = this.items.get(id);
    if (!item) return undefined;
    return this.put({ ...item, ...changes });
  }

  append(id, field, text) {
    const item = this.items.get(id);
    if (!item || !text) return;
    // نسخة جديدة، ما نعدّل على القديمة: ممكن تكون بعدها بانتظار الإرسال بعملية put سابقة
    this.items.set(id, { ...item, [field]: (item[field] ?? '') + text });
    this.emit({ op: 'append', id, field, text });
  }

  remove(id) {
    if (this.items.delete(id)) this.emit({ op: 'remove', id });
  }

  nextId(prefix) {
    return `${prefix}-${++this.count}-${this.now().toString(36)}`;
  }

  notice(level, text, extra = {}) {
    return this.put({ id: this.nextId('notice'), type: 'notice', level, text, at: this.now(), ...extra });
  }

  // ---- رسائل المستخدم ----
  // نضيفها أول ما ينضغط إرسال. queued: الـ Agent مشغول وبعدها ما وصلته
  addUser({ uuid, text, images = 0, queued = false }) {
    return this.put({ id: uuid, type: 'user', uuid, text, images, queued, at: this.now() });
  }

  // messages: [{ from, text }] وصلت سوا
  addTeam({ uuid, messages, queued = false }) {
    return this.put({ id: uuid, type: 'team', uuid, messages, queued, at: this.now() });
  }

  // الرسالة وصلت للـ Agent فعلًا: مكانها الصحيح هو هنا، بعد كل شي صار قبلها. mid: وصلته بنص جولة شغالة
  delivered(uuid, { mid } = {}) {
    const item = this.items.get(uuid);
    if (!item?.queued && !item?.failed) return;
    const last = [...this.items.keys()].at(-1);
    if (last !== uuid) this.remove(uuid);
    this.put({ ...item, queued: false, failed: undefined, at: this.now(), ...(mid && { mid }) });
  }

  // المستخدم وافق على الأداة: مدتها تنحسب من هسه
  approved(id) {
    this.approvedAt.set(id, this.now());
  }

  // ---- رسالة وحدة من الـ SDK ----
  apply(m) {
    switch (m.type) {
      case 'stream_event':
        return this.streamEvent(m);
      case 'assistant':
        return this.assistant(m);
      case 'user':
        return this.user(m);
      case 'result':
        return this.result(m);
      case 'system':
        return this.system(m);
      case 'conversation_reset':
        this.clear();
        this.emit({ op: 'reset' });
        return undefined;
      default:
        return undefined;
    }
  }

  // الكتابة الحية: النص حرف حرف، واسم الأداة يبين قبل ما تكمل مدخلاتها
  streamEvent({ event, parent_tool_use_id: parent }) {
    const key = parent ?? '';
    if (event.type === 'message_start') {
      this.open.set(key, { messageId: event.message.id, blocks: new Map() });
      return;
    }
    const open = this.open.get(key);
    if (!open) return;
    if (event.type === 'content_block_start') {
      const block = { type: event.content_block.type, id: `${open.messageId}:${event.index}`, json: '' };
      open.blocks.set(event.index, block);
      if (block.type === 'tool_use') {
        block.id = event.content_block.id;
        block.name = event.content_block.name;
        this.startTool(block.id, block.name, undefined, parent);
      }
      return;
    }
    const block = open.blocks.get(event.index);
    if (!block) return;
    if (event.type === 'content_block_delta') this.delta(block, event.delta, parent);
    else if (event.type === 'content_block_stop') {
      // الرسالة الكاملة توصل قبل نهاية البلوك عادةً. إذا ما وصلت، نثبّت اللي انكتب
      const item = this.items.get(block.id);
      if (!block.done && item?.streaming) this.patch(block.id, { streaming: undefined });
      open.blocks.delete(event.index);
    }
  }

  delta(block, delta, parent) {
    const text = delta.type === 'text_delta' ? delta.text : delta.type === 'thinking_delta' ? delta.thinking : '';
    if (text) {
      if (this.items.has(block.id)) this.append(block.id, 'text', text);
      else this.put({ id: block.id, type: delta.type === 'text_delta' ? 'text' : 'note', text, streaming: true, parent: parent ?? undefined, at: this.now() });
      return;
    }
    if (delta.type !== 'input_json_delta' || block.peeked) return;
    // نلقط اسم الملف أو وصف الأمر أول ما يبين، حتى يعرف المستخدم على شنو يشتغل قبل ما يكمل ملف طويل
    block.json += delta.partial_json;
    const found = block.json.match(/"(?:file_path|notebook_path|description|pattern|query|url)"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (found) {
      block.peeked = true;
      let hint = found[1];
      try {
        hint = JSON.parse(`"${found[1]}"`);
      } catch {
        // نص مقطوع بنص رمز: نعرضه مثل ما هو
      }
      const item = this.items.get(block.id);
      if (item?.status === 'preparing') this.patch(block.id, { hint: /path"/.test(found[0]) ? describeTool('Read', { file_path: hint }, { root: this.root }).view.path : cut(hint, 160) });
    } else if (block.json.length > 4000) block.peeked = true;
  }

  // أداة بدت. input غير موجود = المدخلات بعدها تنكتب
  startTool(id, name, input, parent, at = this.now()) {
    if (HIDDEN_TOOLS.has(name)) {
      this.hidden.set(id, { name, input });
      return;
    }
    const known = this.items.get(id);
    if (input === undefined) {
      if (!known) this.put({ id, type: 'tool', name, kind: describeTool(name, {}, { root: this.root }).kind, view: null, status: 'preparing', parent: parent ?? undefined, at });
      return;
    }
    if (isPlanFile(input)) {
      this.remove(id);
      this.hidden.set(id, { name, input });
      return;
    }
    const { kind, view } = describeTool(name, input, { root: this.root });
    this.put({ ...known, id, type: 'tool', name, kind, view, hint: undefined, status: 'running', parent: parent ?? undefined, at: known?.at ?? at });
  }

  remember(uuid, id) {
    if (!uuid) return;
    if (!this.byMessage.has(uuid)) this.byMessage.set(uuid, []);
    this.byMessage.get(uuid).push(id);
  }

  assistant(m, at = this.now()) {
    for (const uuid of m.supersedes ?? []) this.retract(uuid);
    const parent = m.parent_tool_use_id ?? undefined;
    const blocks = Array.isArray(m.message?.content) ? m.message.content : [];
    if (m.error) {
      const text = blocks.map((b) => b.text ?? '').join('\n').trim();
      const item = this.notice('error', text || str(m.error), { code: API_ERRORS.has(m.error) ? m.error : 'unknown', at });
      this.remember(m.uuid, item.id);
      return;
    }
    const open = this.open.get(parent ?? '');
    const live = open?.messageId === m.message?.id ? [...open.blocks.values()] : [];
    blocks.forEach((b, i) => {
      if (b.type === 'tool_use' || b.type === 'server_tool_use') {
        const streaming = live.find((x) => x.id === b.id);
        if (streaming) streaming.done = true;
        this.startTool(b.id, b.name, b.input ?? {}, parent, at);
        this.remember(m.uuid, b.id);
        return;
      }
      const text = b.type === 'text' ? b.text : b.type === 'thinking' ? b.thinking : '';
      const streaming = live.find((x) => x.type === b.type && !x.done);
      if (streaming) streaming.done = true;
      if (!text?.trim()) return;
      const id = streaming?.id ?? `${m.uuid}:${i}`;
      this.put({ id, type: b.type === 'text' ? 'text' : 'note', text, parent, at: this.items.get(id)?.at ?? at });
      this.remember(m.uuid, id);
    });
  }

  retract(uuid) {
    for (const id of this.byMessage.get(uuid) ?? []) this.remove(id);
    this.byMessage.delete(uuid);
  }

  user(m, at = this.now()) {
    const content = m.message?.content;
    if (Array.isArray(content) && content.some((b) => b.type === 'tool_result')) {
      for (const b of content) if (b.type === 'tool_result') this.toolResult(b, m, at);
      return;
    }
    if (m.parent_tool_use_id) return; // الطلب المرسل للـ agent الفرعي: موجود بوصف الأداة
    const uuid = m.uuid;
    if (m.isReplay && this.items.has(uuid)) {
      this.delivered(uuid, { mid: true }); // رسالة تبدي جولة انقرت قبل هذا (turnStarted)
      return;
    }
    const read = readUserText(resultText(content));
    const images = countImages(content);
    if (!read && !images) return;
    if (read?.notice === 'stopped') {
      this.notice('info', '', { code: 'stopped', at });
      return;
    }
    if (read?.notice === 'output') {
      this.notice('info', cutMiddle(read.text).text, { code: 'output', at });
      return;
    }
    if (read?.messages) {
      this.put({ id: uuid, type: 'team', uuid, messages: read.messages, at });
      return;
    }
    // رسالة أضافها Claude Code نفسه (مو المستخدم ولا الفريق): ما تنعرض
    if (m.isSynthetic || m.isMeta) return;
    if (m.origin && !['human', 'unclassified'].includes(m.origin.kind)) return;
    // أمر محلي (مثل /context) من التاريخ: جوابه ما ينحفظ، والواجهة تكول هذا بدل ما تبين رسالة بدون جواب
    this.put({ id: uuid, type: 'user', uuid, text: read?.text ?? '', images, at, ...(m.isCompletedLocalCommand && { local: true }) });
  }

  toolResult(block, m, at) {
    const id = block.tool_use_id;
    const meta = (m.tool_result_meta ?? []).find((x) => x.id === id);
    const hidden = this.hidden.get(id);
    if (hidden) {
      this.hidden.delete(id);
      if (!block.is_error && !m.parent_tool_use_id) this.updateTasks(hidden, block, m.tool_use_result);
      return;
    }
    const item = this.items.get(id);
    if (!item) return;
    const result = describeResult(item.kind, item.view ?? {}, { content: block.content, structured: m.tool_use_result, root: this.root });
    const text = stripReminders(stripAnsi(resultText(block.content))).replace(/^<tool_use_error>([\s\S]*)<\/tool_use_error>$/, '$1').trim();
    let status = 'done';
    if (block.is_error) {
      if (meta?.non_execution_kind === 'cancelled' || text.startsWith('[Tool call skipped') || INTERRUPTED.test(text)) status = 'stopped';
      else if (item.status === 'denied' || meta?.permission_decision?.decision === 'reject' || DENIED.test(text)) status = 'denied';
      else status = 'error';
    }
    // بالتاريخ ما نعرف شكد من الوقت راح بانتظار الموافقة، فالمدة ما تنعرض
    const next = { ...item, status, ms: this.past ? undefined : Math.max(0, at - (this.approvedAt.get(id) ?? item.at)) };
    this.approvedAt.delete(id);
    if (status === 'done') {
      next.result = result;
      // الفرق الصحيح (بأرقام الأسطر) يجي وية النتيجة الحية، فيحل محل المحسوب من المدخلات
      if (item.kind === 'edit' && result.hunks) {
        next.view = { ...item.view, ...result };
        next.result = {};
      }
    } else if (status === 'error') {
      next.error = cutMiddle(text, 6000).text;
      if (item.kind === 'command') next.result = result;
    } else if (status === 'denied' && !item.error) {
      // سبب الرفض اللي كتبه المستخدم: ينعرض لوحده، بدون نص الـ SDK الطويل
      next.error = text.match(/the user said:\s*([\s\S]+?)(?:\n\nNote: |$)/i)?.[1]?.trim() ?? '';
    }
    this.put(next);
    const ended = this.early.get(id);
    if (ended) this.taskEnded(ended);
  }

  // ---- مهام الـ Agent ----
  updateTasks({ name, input = {} }, block, structured) {
    if (!TASK_TOOLS.has(name)) return;
    const s = structured && typeof structured === 'object' ? structured : {};
    if (name === 'TodoWrite') {
      this.tasks = new Map((Array.isArray(input.todos) ? input.todos : []).map((t, i) => [String(i + 1), { id: String(i + 1), title: str(t.content), active: str(t.activeForm), status: t.status }]));
    } else if (name === 'TaskCreate') {
      const id = str(s.task?.id ?? resultText(block.content).match(/Task #?(\S+?) created/i)?.[1]);
      if (!id) return;
      // قائمة جديدة بعد ما خلصت القديمة كلها: نبدي من جديد بدل ما تطول بدون نهاية
      if (this.tasks.size && [...this.tasks.values()].every((t) => t.status === 'completed')) this.tasks.clear();
      this.tasks.set(id, { id, title: str(input.subject), active: str(input.activeForm), status: 'pending' });
    } else if (name === 'TaskUpdate') {
      const id = str(input.taskId ?? input.id ?? input.task_id);
      const task = this.tasks.get(id);
      if (!task || s.success === false) return;
      if (input.status === 'deleted') this.tasks.delete(id);
      else this.tasks.set(id, { ...task, ...(input.status && { status: input.status }), ...(input.subject && { title: input.subject }), ...(input.activeForm && { active: input.activeForm }) });
    } else return;
    this.emit({ op: 'state', state: { tasks: this.taskList() } });
  }

  taskList() {
    return [...this.tasks.values()];
  }

  // ---- نهاية الجولة ----
  result(m, at = this.now()) {
    const stopped = /^aborted/.test(m.terminal_reason ?? '');
    const errors = (m.errors ?? []).map(str).filter(Boolean);
    const ok = m.subtype === 'success' && !m.is_error;
    this.settle(stopped || !ok ? 'stopped' : 'done');
    if (stopped) {
      // نفس الإيقاف يجي مرتين (رسالة ونتيجة): نخلي وحدة
      const last = [...this.items.values()].at(-1);
      if (last?.code === 'stopped') this.remove(last.id);
    }
    this.put({
      id: `turn:${m.uuid ?? this.nextId('turn')}`,
      type: 'turn',
      ok,
      stopped,
      reason: ok || stopped ? undefined : m.subtype,
      error: ok || stopped ? undefined : cut(errors.join('\n') || str(m.result), 2000),
      ms: m.duration_ms,
      at,
    });
  }

  // أي شي بقى «شغال» والجولة خلصت ما راح يكمل: نثبّت حالته. اللي راح للخلفية إله نهايته، هو وكل خطواته
  settle(status = 'stopped') {
    const inBackground = (id) => this.items.get(id)?.inBackground === true;
    for (const item of [...this.items.values()]) if (!item.inBackground && !inBackground(item.parent)) this.settleItem(item, status);
    for (const key of [...this.open.keys()]) if (!inBackground(key)) this.open.delete(key);
  }

  settleItem(item, status) {
    if (item.streaming) this.patch(item.id, { streaming: undefined });
    if (item.type === 'tool' && (item.status === 'running' || item.status === 'preparing')) this.patch(item.id, { status });
  }

  // العملية نفسها انتهت: اللي بالخلفية مات وياها
  sessionEnded() {
    for (const item of [...this.items.values()]) if (item.inBackground) this.patch(item.id, { inBackground: undefined, status: 'stopped' });
    this.early.clear();
    this.settle('stopped');
  }

  // ---- رسائل النظام ----
  system(m, at = this.now()) {
    switch (m.subtype) {
      case 'compact_boundary':
        this.put({ id: m.uuid, type: 'compact', auto: m.compact_metadata?.trigger === 'auto', before: m.compact_metadata?.pre_tokens, after: m.compact_metadata?.post_tokens, at });
        return;
      case 'local_command_output':
        if (m.content?.trim()) this.notice('info', cutMiddle(stripAnsi(m.content)).text, { code: 'output', at });
        return;
      case 'informational':
        if (m.level === 'warning' || m.level === 'suggestion') this.notice(m.level === 'warning' ? 'warn' : 'info', stripAnsi(str(m.content)), { at });
        return;
      case 'model_refusal_fallback':
      case 'model_refusal_no_fallback':
        for (const uuid of m.retracted_message_uuids ?? []) this.retract(uuid);
        this.notice('warn', str(m.content), { code: 'refusal', at });
        return;
      case 'permission_denied': {
        const item = this.items.get(m.tool_use_id);
        if (item) this.patch(m.tool_use_id, { status: 'denied', error: str(m.decision_reason) });
        return;
      }
      case 'task_started':
        if (m.tool_use_id && this.items.has(m.tool_use_id)) {
          this.agents.set(m.task_id, m.tool_use_id);
          this.patch(m.tool_use_id, { taskId: m.task_id, inBackground: m.is_backgrounded === true || undefined });
        }
        return;
      case 'task_progress':
        this.progress(m);
        return;
      case 'task_updated': {
        const id = this.agents.get(m.task_id);
        if (id && m.patch?.is_backgrounded) this.patch(id, { inBackground: true });
        return;
      }
      case 'task_notification':
        this.taskEnded(m);
        return;
      default:
    }
  }

  progress(m) {
    const id = m.tool_use_id ?? this.agents.get(m.task_id);
    const item = id && this.items.get(id);
    if (!item || item.kind !== 'agent') return;
    this.patch(id, { progress: { tokens: m.usage?.total_tokens, tools: m.usage?.tool_uses, ms: m.usage?.duration_ms, last: m.last_tool_name, summary: cut(str(m.summary), 200) } });
  }

  // شغل بالخلفية خلص: خطوته تصير مثل أي خطوة خلصت عادي
  taskEnded(m) {
    const id = m.tool_use_id ?? this.agents.get(m.task_id);
    const item = id && this.items.get(id);
    if (item?.inBackground && item.status === 'running') {
      this.early.set(id, m); // نتيجة الأداة بعدها ما وصلت، ولو كتبنا هسه تمسحه
      return;
    }
    this.agents.delete(m.task_id);
    this.early.delete(id);
    if (!item?.inBackground) return;
    const end = describeEnd(item, m);
    this.put({ ...item, inBackground: undefined, ...end });
    for (const kid of [...this.items.values()]) if (kid.parent === id) this.settleItem(kid, end.status === 'done' ? 'done' : 'stopped');
  }

  // ---- التاريخ المحفوظ ----
  loadHistory(entries) {
    const emit = this.emit;
    this.emit = () => {}; // المحادثة كلها توصل كلقطة وحدة، مو آلاف العمليات
    this.past = true;
    try {
      for (const e of entries) {
        const at = Date.parse(e.timestamp) || this.now();
        if (e.type === 'assistant') this.assistant(e, at);
        else if (e.type === 'user') this.user(e, at);
        else if (e.type === 'system') this.system(e, at);
      }
      // ما في رسالة result بالتاريخ: أي أداة بدون نتيجة معناها الجلسة انقطعت وقتها
      this.settle('stopped');
    } finally {
      this.past = false;
      this.emit = emit;
    }
  }

  snapshot() {
    return { items: [...this.items.values()], tasks: this.taskList() };
  }
}

module.exports = { Transcript, readUserText };
