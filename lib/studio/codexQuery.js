// جلسة Codex وحدة، بنفس دوال query() مال Claude Agent SDK ونفس شكل رسائلها، فـ chat.js ما يحتاج يعرف منو يشتغل.
// رسالة المستخدم تبدي جولة (turn/start)، أو توصل بنص الجولة الشغالة (turn/steer)
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { z } = require('zod');
const { toolsOf, resultOf, commandText, errorText } = require('./codexEvents');
const { killsByName } = require('./killsByName');
const { tr } = require('./language');
const { isInside } = require('./paths');
const { str } = require('./toolView');

const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];
const PROTECTED = /(?:^|[\\/])\.(?:git|codex|claude|agents)(?:[\\/]|$)/i; // إعدادات تشغّل أشياء: تعديلها يحتاج موافقة دائمًا
const PLAN_NOTE = 'Plan mode is on: look into the request and change nothing. The sandbox is read-only. When you have a plan, call the ExitPlanMode tool with the whole plan in Markdown and wait for the answer. If the message is only a question, just answer it.';
const PLAN_APPROVED = 'The user approved the plan. Carry it out now.';

// أدوات يعرفها النموذج من Claude، ونعطيها لـ Codex بنفس الاسم: سؤال المستخدم، وعرض الخطة
const OWN_TOOLS = {
  AskUserQuestion: {
    description: 'Ask the user to choose, when a decision is really theirs and you can\'t settle it from the project. The app shows the options and the user can also write their own answer.',
    schema: {
      questions: z.array(z.object({
        question: z.string(),
        header: z.string().describe('One or two words'),
        multiSelect: z.boolean().optional(),
        options: z.array(z.object({ label: z.string(), description: z.string() })).min(2).max(4),
      })).min(1).max(4),
    },
  },
  ExitPlanMode: { description: 'Only in plan mode: show the user your finished plan and ask them to approve it.', schema: { plan: z.string().describe('The whole plan, in Markdown') } },
};

// شنو مسموح بكل وضع. القراءة محمية من نظام التشغيل نفسه (sandbox)، وأي شي يكتب أو يطلع للشبكة يحتاج موافقة
// blocked: أدوات مطفية بهاي الجلسة (قائد فريق، فحص، تقرير)
function policyOf(mode, blocked) {
  const read = { type: 'readOnly', networkAccess: false };
  if (mode === 'plan' || blocked.has('Bash')) return { approvalPolicy: 'never', approvalsReviewer: 'user', sandboxPolicy: read };
  if (mode === 'bypassPermissions') return { approvalPolicy: 'never', approvalsReviewer: 'user', sandboxPolicy: { type: 'dangerFullAccess' } };
  if (mode === 'auto') {
    return {
      approvalPolicy: 'on-request',
      approvalsReviewer: 'auto_review',
      sandboxPolicy: blocked.has('Edit') ? read : { type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
    };
  }
  return { approvalPolicy: 'on-request', approvalsReviewer: 'user', sandboxPolicy: read };
}
// تغيير الوضع والجولة شغالة: «اسألني» و «يعدّل لوحده» يفرقون بموافقتنا إحنا بس، والباقي يحتاج جولة جديدة
const samePolicy = (a, b) => a === b || [a, b].every((m) => m === 'default' || m === 'acceptEdits');

const schemaOf = (shape) => {
  const { $schema, ...schema } = z.toJSONSchema(z.object(shape));
  return schema;
};

// رابط داخل المشروع يأشر لبرا ما ينحسب داخله. الملف الجديد ينفحص بأقرب مجلد موجود
function reallyInside(root, file) {
  let at = path.resolve(root, file);
  while (!fs.lstatSync(at, { throwIfNoEntry: false }) && path.dirname(at) !== at) at = path.dirname(at);
  try {
    return isInside(fs.realpathSync.native(root), fs.realpathSync.native(at));
  } catch {
    return false;
  }
}

function inputOf(content) {
  const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content;
  return blocks.map((b) => (b.type === 'image' ? { type: 'image', url: `data:${b.source.media_type};base64,${b.source.data}` } : { type: 'text', text: b.text, text_elements: [] }));
}

class CodexQuery {
  // connect(handlers): اتصال جديد (codexRpc). session: { id, get(), save(changes), append(message) } بالقرص.
  // specsOf(server): أدوات سيرفر عملناه إحنا: [{ name, description, schema, handler }]
  constructor({ prompt, options, model, connect, session, specsOf }) {
    Object.assign(this, { options, model, session });
    this.mode = options.permissionMode;
    this.effort = options.effort ?? null;
    this.blocked = new Set(options.disallowedTools ?? []);
    this.rules = new Set(options.settings?.permissions?.allow ?? []);
    this.out = [];
    this.items = new Map(); // خطوات الجولة الحالية
    this.shown = new Map(); // أداة ← آخر مدخلات انعرضت
    this.servers = new Map(); // خدمات المستخدم الخارجية ← حالتها
    this.turn = null; // { id, done, finish }
    this.pending = null; // رسالة بعدها ما بدت: { uuid, cancelled }
    this.context = null;
    this.calls = 0;

    // اسم الأداة عند النموذج ما يقدر يبدي بـ mcp__ (محجوز عند Codex)، والواجهة تعرفها بيه
    this.tools = new Map(Object.entries(options.mcpServers ?? {}).flatMap(([server, config]) => (specsOf(config) ?? []).map((t) => [`${server}__${t.name}`, { ...t, shown: `mcp__${server}__${t.name}` }])));
    for (const [name, t] of Object.entries(OWN_TOOLS)) if (!this.blocked.has(name)) this.tools.set(name, { ...t, name, shown: name });

    this.rpc = connect({
      cwd: options.cwd,
      env: options.env,
      stderr: options.stderr,
      onNotify: (method, params) => this.notified(method, params),
      onRequest: (method, params) => this.asked(method, params),
      onExit: (error) => {
        this.error = error;
        this.closed = true;
        this.turn?.finish();
        this.wake?.();
      },
    });
    this.ready = this.hello();
    this.ready.catch(() => {}); // نفس الخطأ يوصل من نهاية العملية
    this.readInput(prompt);
  }

  // ---- الرسائل الطالعة ----
  emit(...messages) {
    for (const m of messages) this.out.push({ session_id: this.session.id, uuid: crypto.randomUUID(), parent_tool_use_id: null, ...m });
    this.wake?.();
  }

  // تنعرض، وتنحفظ بتاريخ الجلسة
  keep(message) {
    const entry = { uuid: crypto.randomUUID(), ...message };
    this.session.append(entry);
    this.emit(entry);
  }

  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.out.length) yield this.out.shift();
      if (this.error) throw this.error;
      if (this.closed) return;
      await new Promise((resolve) => { this.wake = resolve; });
    }
  }

  // ---- البداية ----
  async hello() {
    await this.rpc.hello();
    const { data } = await this.rpc.call('model/list');
    this.models = data;
    return { commands: [{ name: 'compact', description: tr('يلخّص المحادثة حتى يفضى مكان', 'Summarize the chat to free up space'), argumentHint: '' }], models: [], account: {} };
  }

  initializationResult() {
    return this.ready;
  }

  get info() {
    return this.models?.find((m) => m.id === this.model);
  }

  // المستوى المطلوب، أو أعلى واحد يدعمه الموديل تحته. بدون اختيار: اللي ينصح بيه الموديل
  effortNow() {
    const known = (this.info?.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort);
    if (!this.effort || !known.length) return this.effort ?? this.info?.defaultReasoningEffort;
    const allowed = EFFORT_ORDER.slice(0, EFFORT_ORDER.indexOf(this.effort) + 1).filter((e) => known.includes(e));
    return allowed.at(-1) ?? this.info.defaultReasoningEffort;
  }

  // إعدادات Codex لهاي الجلسة. عضو الفريق والفحص بدون خدمات المستخدم وإضافاته، مثل Claude
  async config() {
    const features = {};
    if (this.blocked.has('Agent')) features.multi_agent = false;
    if (!this.options.strictMcpConfig) return { features };
    const { config } = await this.rpc.call('config/read');
    const names = Object.keys(config?.mcp_servers ?? {});
    return { features: { ...features, plugins: false, apps: false }, mcp_servers: Object.fromEntries(names.map((name) => [name, { enabled: false }])) };
  }

  // الجلسة تنعمل عند Codex مع أول رسالة، مو لما يبدي المستخدم يكتب
  async openThread() {
    if (this.threadId) return;
    await this.ready;
    const saved = this.session.get()?.threadId;
    const common = {
      cwd: this.options.cwd,
      model: this.model,
      sandbox: 'read-only', // الصلاحيات الفعلية تروح وية كل جولة (policyOf)
      approvalPolicy: 'on-request',
      developerInstructions: str(this.options.systemPrompt?.append).replace(/\bmcp__(\w+?)__/g, '$1__'),
      config: await this.config(),
    };
    if (saved) {
      await this.rpc.call('thread/resume', { threadId: saved, excludeTurns: true, ...common });
      this.threadId = saved;
      return;
    }
    const dynamicTools = [...this.tools].map(([name, t]) => ({ type: 'function', name, description: t.description, inputSchema: schemaOf(t.schema) }));
    const { thread } = await this.rpc.call('thread/start', { ...common, dynamicTools });
    this.threadId = thread.id;
    this.session.save({ threadId: thread.id, model: this.model });
  }

  // ---- الإدخال ----
  async readInput(prompt) {
    for await (const message of prompt) {
      try {
        await this.take(message);
      } catch (err) {
        if (this.closed) break;
        this.failTurn(errorText(err));
      }
    }
    this.rpc.close();
  }

  async take(message) {
    const { content } = message.message;
    const entry = { uuid: message.uuid, cancelled: false };
    this.pending = entry;
    try {
      const compact = str(content).trim() === '/compact';
      // Codex يستلم الرسالة بين خطواته. إذا الجولة توها خلصت، أو ما تقبل (مثل التلخيص)، ننتظرها وتبدي وحدة جديدة
      while (this.turn && !entry.cancelled) {
        const { id, done } = this.turn;
        const steer = { threadId: this.threadId, expectedTurnId: id, input: inputOf(content) };
        const steered = id && !compact && (await this.rpc.call('turn/steer', steer, () => this.keep({ ...message, isReplay: true })).then(() => true, () => false));
        if (steered) return undefined;
        await done;
      }
      if (entry.cancelled || this.closed) return undefined;
      this.begin(message);
    } finally {
      this.pending = null;
    }
    return this.run(message.uuid, content);
  }

  // بداية جولة، بنفس ترتيب رسائل Claude. قبل الطلب نفسه: أول أحداثها ممكن توصل وية جوابه
  begin(message) {
    this.openTurn();
    this.emit(
      { type: 'system', subtype: 'session_state_changed', state: 'running' },
      { type: 'command_lifecycle', command_uuid: message.uuid, state: 'started' },
      { type: 'system', subtype: 'init', model: this.model, permissionMode: this.mode },
    );
    if (message.isSynthetic) this.session.append(message);
    else this.keep({ ...message, isReplay: true });
    this.session.save({ summary: this.session.get()?.summary || str(typeof message.message.content === 'string' ? message.message.content : message.message.content.find((b) => b.type === 'text')?.text).replace(/\s+/g, ' ').slice(0, 80) });
  }

  openTurn() {
    let finish;
    const done = new Promise((resolve) => { finish = resolve; });
    this.turn = { id: undefined, done, finish, at: Date.now(), text: '', over: new AbortController() }; // over: يسد بطاقات الموافقة اللي بقت
    this.items.clear();
    this.shown.clear();
  }

  async run(uuid, content) {
    await this.openThread();
    if (!this.turn || this.turn.stop) return this.turn && this.stopped();
    if (str(content).trim() === '/compact') {
      this.turn.compact = true;
      return this.rpc.call('thread/compact/start', { threadId: this.threadId });
    }
    const input = inputOf(content);
    if (this.mode === 'plan') input.push({ type: 'text', text: PLAN_NOTE, text_elements: [] });
    const { turn } = this;
    const reply = await this.rpc.call('turn/start', { threadId: this.threadId, input, model: this.model, effort: this.effortNow(), ...policyOf(this.mode, this.blocked) });
    turn.id ??= reply.turn.id;
    if (uuid) this.session.save({ model: this.model, turns: { ...this.session.get()?.turns, [uuid]: reply.turn.id } }); // نقطة التفرع
    if (turn.stop && this.turn === turn) await this.interruptTurn();
    return undefined;
  }

  // ---- الأحداث من Codex ----
  notified(method, params) {
    if (method === 'account/rateLimits/updated') {
      this.emit({ type: 'rate_limit_event', rate_limit_info: { engine: 'codex', ...params.rateLimits } });
      return;
    }
    if (method === 'mcpServer/startupStatus/updated') {
      this.servers.set(params.name, { starting: 'pending', ready: 'connected' }[params.status] ?? 'failed');
      return;
    }
    if (!this.turn) return;
    // شغل agent فرعي إله محادثته، وهنا ينعرض طلبه بس. ونتذكر خطوته لأن موافقتها توصل لهنا
    if (params.threadId !== this.threadId) {
      if (method === 'item/started') this.items.set(params.item.id, params.item);
      return;
    }
    switch (method) {
      case 'turn/started':
        this.turn.id = params.turn.id;
        return;
      case 'item/started':
        this.itemStarted(params.item);
        return;
      case 'item/agentMessage/delta':
        this.emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: params.delta } } });
        return;
      case 'item/completed':
        this.itemCompleted(params.item);
        return;
      case 'turn/plan/updated':
        this.planUpdated(params.plan);
        return;
      case 'thread/tokenUsage/updated':
        this.spent(params.tokenUsage);
        return;
      case 'error':
        if (params.willRetry) this.retrying(params.error);
        return;
      case 'turn/completed':
        this.turnCompleted(params.turn);
        return;
      default:
    }
  }

  itemStarted(item) {
    this.items.set(item.id, item);
    if (item.type === 'agentMessage') {
      this.emit(
        { type: 'stream_event', event: { type: 'message_start', message: { id: item.id } } },
        { type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text' } } },
      );
    } else if (item.type === 'contextCompaction') this.emit({ type: 'system', subtype: 'status', status: 'compacting' });
    else this.showTools(item);
  }

  toolsIn(item) {
    return toolsOf(item, (name) => this.tools.get(name)?.shown ?? name);
  }

  showTools(item) {
    const tools = this.toolsIn(item);
    for (const { id, name, input } of tools) {
      const now = JSON.stringify([name, input]);
      if (this.shown.get(id) === now) continue;
      this.shown.set(id, now);
      this.keep({ type: 'assistant', message: { id: `step_${id}`, role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
    }
    return tools;
  }

  itemCompleted(item) {
    this.items.set(item.id, item);
    if (item.type === 'agentMessage') {
      if (item.text.trim()) this.turn.text = item.text;
      this.keep({ type: 'assistant', message: { id: item.id, role: 'assistant', content: [{ type: 'text', text: item.text }] } });
      this.emit({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 } });
    } else if (item.type === 'reasoning') {
      const thinking = item.summary.join('\n\n').trim();
      if (thinking) this.keep({ type: 'assistant', message: { id: item.id, role: 'assistant', content: [{ type: 'thinking', thinking }] } });
    } else if (item.type === 'contextCompaction') {
      this.emit({ type: 'system', subtype: 'status', status: null });
      this.keep({ type: 'system', subtype: 'compact_boundary', compact_metadata: { trigger: this.turn.compact ? 'manual' : 'auto', pre_tokens: this.context?.totalTokens } });
    } else {
      const result = resultOf(item);
      for (const { id, structured } of this.showTools(item)) {
        this.keep({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: result.content, is_error: result.error === true }] }, ...(structured && !result.error && { tool_use_result: structured }) });
      }
    }
  }

  planUpdated(plan) {
    const id = `plan_${crypto.randomUUID()}`;
    const todos = plan.map((p) => ({ content: p.step, activeForm: p.step, status: p.status === 'inProgress' ? 'in_progress' : p.status }));
    this.keep({ type: 'assistant', message: { id: `step_${id}`, role: 'assistant', content: [{ type: 'tool_use', id, name: 'TodoWrite', input: { todos } }] } });
    this.keep({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', is_error: false }] } });
  }

  // أرقام كل رد. Codex يحسب المقروء من الذاكرة ضمن input، وإحنا نعرضه لوحده
  spent({ last, modelContextWindow: max }) {
    const { inputTokens = 0, cachedInputTokens: read = 0, cacheWriteInputTokens: write = 0, outputTokens = 0 } = last;
    const usage = { input_tokens: Math.max(0, inputTokens - read - write), output_tokens: outputTokens, cache_creation_input_tokens: write, cache_read_input_tokens: read };
    this.keep({ type: 'assistant', message: { id: `use_${this.turn.id}_${++this.calls}`, role: 'assistant', model: this.model, content: [], usage } });
    if (max) this.context = { totalTokens: last.totalTokens, maxTokens: max, percentage: Math.round((last.totalTokens / max) * 100), categories: [] };
  }

  retrying(error) {
    const [, attempt = 1, max = 5] = /(\d+)\s*\/\s*(\d+)/.exec(str(error?.message)) ?? [];
    this.emit({ type: 'system', subtype: 'api_retry', attempt: Number(attempt), max_retries: Number(max), retry_delay_ms: 0, error: 'codex' });
  }

  // ---- نهاية الجولة ----
  turnCompleted({ status, error, durationMs }) {
    if (status === 'interrupted') return this.stopped(durationMs);
    if (status === 'failed') return this.failTurn(error?.codexErrorInfo === 'unauthorized' ? tr('Codex مو مسجّل دخول. افتح الترمينال واكتب codex login', "Codex isn't signed in. Open a terminal and run codex login") : errorText(error), durationMs);
    if (this.approvedPlan) {
      // الخطة انقبلت: التنفيذ جولة ثانية بصلاحياتها الجديدة، والمستخدم يشوفها شغل واحد متواصل
      this.approvedPlan = false;
      const { at, finish } = this.turn;
      this.openTurn();
      this.turn.at = at;
      finish();
      return this.run(null, PLAN_APPROVED).catch((err) => this.failTurn(errorText(err)));
    }
    return this.finishTurn({ subtype: 'success', is_error: false, result: this.turn.text, duration_ms: durationMs });
  }

  finishTurn(result) {
    const { turn } = this;
    if (!turn) return;
    this.turn = null;
    this.approvedPlan = false;
    this.emit({ type: 'result', duration_ms: Date.now() - turn.at, ...result });
    turn.over.abort();
    turn.finish();
  }

  failTurn(message, ms) {
    this.finishTurn({ subtype: 'error_during_execution', is_error: true, errors: [message], ...(ms && { duration_ms: ms }) });
  }

  stopped(ms) {
    if (!this.turn) return;
    this.keep({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } });
    this.finishTurn({ subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', errors: ['aborted'], ...(ms && { duration_ms: ms }) });
  }

  // ---- الأسئلة من Codex ----
  asked(method, params) {
    switch (method) {
      case 'item/commandExecution/requestApproval':
        return this.approveCommand(params);
      case 'item/fileChange/requestApproval':
        return this.approveEdit(params);
      case 'item/tool/call':
        return this.toolCall(params);
      case 'mcpServer/elicitation/request':
        return this.approveService(params);
      case 'item/permissions/requestApproval': // صلاحية عامة لباقي الجولة: كل أمر ينسأل عنه لوحده أحسن
        return { permissions: {}, scope: 'turn' };
      default:
        throw new Error(`Agent Lab does not support ${method}`);
    }
  }

  askUser(name, input, { toolUseID, suggestions = [], signal, reason } = {}) {
    const signals = [signal, this.turn?.over.signal].filter(Boolean);
    return this.options.canUseTool(name, input, { signal: AbortSignal.any(signals), toolUseID, requestId: crypto.randomUUID(), suggestions, decisionReason: reason });
  }

  // رفض المستخدم. الرفض عند Codex بدون سبب، فكلام المستخدم يوصله كرسالة بنص الجولة
  refusal(result) {
    if (result.interrupt) return { decision: 'cancel' };
    const note = /the user said:\n([\s\S]+)/.exec(str(result.message))?.[1];
    if (note && this.turn?.id) this.rpc.call('turn/steer', { threadId: this.threadId, expectedTurnId: this.turn.id, input: inputOf(`I declined that step. ${note}`) }).catch(() => {});
    return { decision: 'decline' };
  }

  async approveCommand(params) {
    const { host, protocol } = params.networkApprovalContext ?? {};
    const command = commandText(params) || (host ? `${protocol}://${host}` : '');
    const rule = `Bash(${command})`;
    // «دائمًا» لنفس الأمر بالضبط. النجمة والأسطر الكثيرة إلها معنى أوسع بقواعد Claude، فما ننطيها
    // أمر بمجلد برا المشروع ينذكر مجلده بالبطاقة، وينسأل عنه كل مرة
    const outside = params.cwd && !reallyInside(this.options.cwd, params.cwd) ? tr(`يشتغل بمجلد برا المشروع: ${params.cwd}`, `Runs in a folder outside the project: ${params.cwd}`) : '';
    const exact = command && !outside && !/[*\r\n]/.test(command) && !killsByName(command);
    if (exact && this.rules.has(rule)) return { decision: 'accept' };
    const suggestions = exact ? [{ type: 'addRules', behavior: 'allow', destination: 'session', rules: [{ toolName: 'Bash', ruleContent: command }] }] : [];
    const result = await this.askUser('Bash', { command, description: str(params.reason) }, { toolUseID: params.itemId, suggestions, reason: outside });
    if (result.behavior !== 'allow') return this.refusal(result);
    if (result.updatedPermissions?.length) this.rules.add(rule);
    return { decision: 'accept' };
  }

  async approveEdit({ itemId, reason }) {
    const item = this.items.get(itemId);
    if (!item?.changes || this.blocked.has('Edit') || this.mode === 'plan') return { decision: 'decline' };
    const { cwd } = this.options;
    const inProject = item.changes.flatMap((c) => [c.path, c.kind.move_path]).filter(Boolean).every((p) => reallyInside(cwd, p) && !PROTECTED.test(path.relative(cwd, path.resolve(cwd, p))));
    if (inProject && this.mode === 'acceptEdits') return { decision: 'accept' };
    // كل ملف بطاقة. Codex يطبّق التعديل كله أو يتركه كله، فرفض واحد يسد الباقي
    const others = new AbortController();
    const suggestions = inProject ? [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }] : [];
    const results = await Promise.all(this.toolsIn(item).map(async ({ id, name, input }) => {
      const result = await this.askUser(name, input, { toolUseID: id, suggestions, signal: others.signal, reason });
      if (result.behavior !== 'allow') others.abort();
      return result;
    }));
    const no = results.find((r) => r.behavior !== 'allow' && r.message !== 'Cancelled.') ?? results.find((r) => r.behavior !== 'allow');
    if (no) return this.refusal(no);
    if (results.some((r) => r.updatedPermissions?.length)) this.mode = 'acceptEdits';
    return { decision: 'accept' };
  }

  // خدمة خارجية للمستخدم (MCP) تطلب موافقة قبل أداة. نموذج يحتاج تعبئة ما ندعمه
  async approveService({ serverName, message, mode, requestedSchema, _meta: meta }) {
    if (mode === 'url' || mode === 'openai/userVerification' || requestedSchema?.required?.length) return { action: 'decline', content: null, _meta: null };
    const result = await this.askUser(`mcp__${serverName}__${str(meta?.tool_name) || 'request'}`, { message });
    return { action: result.behavior === 'allow' ? 'accept' : 'decline', content: result.behavior === 'allow' ? {} : null, _meta: null };
  }

  // أداة من أدوات البرنامج نفسه: اللوحة، والمشاكل، وحفظ التقرير ...
  async toolCall({ tool, arguments: args, callId }) {
    const answer = (text, success = true) => ({ success, contentItems: [{ type: 'inputText', text }] });
    const known = this.tools.get(tool);
    if (!known) return answer(`There is no tool called ${tool} here.`, false);
    const input = z.object(known.schema).safeParse(args ?? {});
    if (!input.success) return answer(z.prettifyError(input.error), false);
    if (known.handler) {
      const result = await known.handler(input.data, {});
      return answer(result.content.map((c) => c.text ?? '').join('\n'), result.isError !== true);
    }
    if (tool === 'ExitPlanMode' && this.mode !== 'plan') return answer('Plan mode is off. Go on with the work.');
    const result = await this.askUser(tool, input.data, { toolUseID: callId });
    if (result.behavior !== 'allow') {
      if (result.interrupt) this.interruptTurn();
      return answer(result.message, false);
    }
    if (tool === 'AskUserQuestion') return answer(`The user answered: ${Object.entries(result.updatedInput.answers).map(([q, a]) => `${JSON.stringify(q)}=${JSON.stringify(a)}`).join(', ')}`);
    this.mode = result.updatedPermissions?.find((p) => p.type === 'setMode')?.mode ?? 'default';
    this.approvedPlan = true;
    return answer('The user approved the plan. End your turn now without writing anything else: the app starts the work in the next turn, with permission to change files.');
  }

  // ---- نفس دوال Query ----
  async interruptTurn() {
    const { turn } = this;
    if (!turn) return;
    turn.stop = true; // إذا طلب البداية بعده بالطريق، run توقفها أول ما يرجع
    this.approvedPlan = false;
    if (turn.id) await this.rpc.call('turn/interrupt', { threadId: this.threadId, turnId: turn.id }).catch((err) => { if (this.turn === turn) throw err; });
  }

  async interrupt() {
    const waiting = this.pending;
    if (waiting) waiting.cancelled = true;
    await this.interruptTurn();
    return { still_queued: [], cancelled: waiting ? [waiting.uuid] : [] };
  }

  async setModel(model) {
    this.model = model.replace(/^codex:/, '');
  }

  async applyFlagSettings({ effortLevel }) {
    this.effort = effortLevel;
  }

  async setPermissionMode(mode) {
    if (this.turn && !samePolicy(mode, this.mode)) throw new Error(tr('وقّف Codex أول، وبعدها غيّر الوضع', 'Stop Codex first, then change the mode'));
    this.mode = mode;
  }

  async getContextUsage() {
    if (!this.context) throw new Error('No usage yet');
    return this.context;
  }

  async mcpServerStatus() {
    return [...this.servers].map(([name, status]) => ({ name, status }));
  }

  close() {
    this.closed = true;
    this.rpc.kill();
    this.wake?.();
  }
}

module.exports = { CodexQuery, policyOf, samePolicy };
