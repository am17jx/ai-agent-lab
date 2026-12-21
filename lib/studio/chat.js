// محادثة وحدة = جلسة Claude Code (أو Codex) وحدة بنفس الرقم. العملية تشتغل مع أول رسالة، وتبقى بين الرسائل،
// وتنام إذا ما انستخدمت، والرسالة الجاية تكمل نفس الجلسة
const crypto = require('crypto');
const { fail } = require('./errors');
const { tr } = require('./language');
const { Transcript } = require('./transcript');
const { createRequest, answerRequest } = require('./requests');
const { buildOptions, inputChannel, isSaved, isCodex, engineOf, ENGINES, MODES, EFFORTS } = require('./sdk');
const { stripAnsi, cut, str } = require('./toolView');
const { wrap } = require('./teamPrompts');
const { displayPath } = require('./paths');
const { UsageMeter, checkBudget, overBudget, checkLimit, spentOf } = require('./usage');

const IDLE_CLOSE = 10 * 60_000; // العملية الوحدة تاخذ تقريبًا 250 ميغا، فما نخليها شغالة بدون سبب
const PICKUP_LIMIT = 15_000; // رسالة انرسلت والـ Agent فاضي: لازم تنقرا خلال هذا الوقت
const STOP_LIMIT = 5000; // بعد الإيقاف ننتظر الجولة تنتهي فعلًا
const EXIT_LIMIT = 3000; // نطلب من العملية تطلع، وإذا ما طلعت خلال هذا الوقت نسدها
const SERVERS_EVERY = 3000; // أداة خارجية بعدها تتصل: كل شكد نسأل عليها
const MAX_IMAGES = 10;
const MAX_TEXT = 200_000;
const MAX_STDERR = 4000;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// أوامر تبدّل الجلسة أو تحتاج ترمينال: إلها أزرارها بالواجهة
const BLOCKED_COMMANDS = new Set(['clear', 'reset', 'new', 'resume', 'continue', 'exit', 'quit', 'login', 'logout', 'rewind', 'branch']);

const OWN_SERVERS = new Set(['team', 'issues']); // أدوات البرنامج، مو من خدمات المستخدم
const OWN_PLAN = /[\\/]\.claude[\\/]plans[\\/][^\\/]+\.md$/; // الخطة اللي يكتبها Claude لنفسه: ترجع وية التراجع، بس مو من ملفات المشروع
const isAbort = (reason) => /^aborted/.test(reason ?? '');

function checkSettings(current, changes = {}) {
  const next = { ...current };
  if (changes.model !== undefined) {
    if (typeof changes.model !== 'string' || !/^[\w.[\]:@/-]{1,100}$/.test(changes.model)) throw fail('INVALID_INPUT', tr('اسم الموديل مو صالح', "The model name isn't valid"));
    next.model = changes.model;
  }
  if (changes.effort !== undefined) {
    if (changes.effort !== null && !EFFORTS.includes(changes.effort)) throw fail('INVALID_INPUT', tr(`مستوى التفكير لازم يكون واحد من: ${EFFORTS.join(', ')}`, `The thinking level must be one of: ${EFFORTS.join(', ')}`));
    next.effort = changes.effort;
  }
  if (changes.mode !== undefined) {
    if (!MODES.includes(changes.mode)) throw fail('INVALID_INPUT', tr(`الوضع لازم يكون واحد من: ${MODES.join(', ')}`, `The mode must be one of: ${MODES.join(', ')}`));
    next.mode = changes.mode;
  }
  if (changes.connectors !== undefined) {
    if (typeof changes.connectors !== 'boolean') throw fail('INVALID_INPUT', tr('connectors لازم يكون true أو false', 'connectors must be true or false'));
    next.connectors = changes.connectors;
  }
  if (changes.budget !== undefined) next.budget = checkBudget(changes.budget);
  return next;
}

const DEFAULT_SETTINGS = { model: 'default', effort: null, mode: 'default', connectors: true, budget: null };

class Chat {
  // project: { id, path }. trust: دالة ترجع { needsTrust, loadSettings, safeGit, rules } وقت التشغيل.
  // emit(op): كل تغيير للواجهة. onChange(): تغيّر شي يهم القوائم (الحالة أو العنوان). onTurn({ result }): خلصت جولة.
  // onRules(rules): قواعد «دائمًا» جديدة. member و extra: إضافات الجلسة (شوف buildOptions).
  // usage: توكن انصرف بهذي الجلسة من قبل. onReturned(messages): رسائل فريق ما وصلت. onFiles(): ملفات المشروع ممكن تغيّرت.
  // limits(engine): آخر نسب لحد الاشتراك
  constructor({ id, project, settings, loadSdk, trust, emit = () => {}, onChange = () => {}, onTurn, onRules = () => {}, onReturned = () => {}, onFiles = () => {}, limits = () => null, member, extra, usage, env, idleMs = IDLE_CLOSE, pickupMs = PICKUP_LIMIT, now = Date.now, log = () => {} }) {
    Object.assign(this, { id, project, loadSdk, trust, emit, onChange, onTurn, onRules, onReturned, onFiles, limits, member, extra, env, idleMs, pickupMs, now, log });
    this.transcript = new Transcript({ root: project.path, emit, now });
    this.pending = new Map(); // رقم الطلب ← { request, resolve }
    this.undelivered = new Map(); // رسائل انرسلت وبعدها ما انقرت: رقمها ← 'sent' | 'queued' | 'started'
    this.sending = new Set(); // إرسال بنص الطريق (تحميل، تشغيل العملية)
    this.images = new Map(); // صور رسائل بعدها ما انحفظت بالجلسة: رقم الرسالة ← الصور
    this.running = false; // في جولة شغالة
    this.idleWaiters = new Set();
    this.query = null;
    this.usage = new UsageMeter(usage);
    this.overBudget = false; // وصل سقف الصرف والإيقاف بالطريق
    this.totalCost = 0; // الرقم من الـ SDK تراكمي لكل الجلسة
    this.state = {
      status: 'idle', // idle | starting | running | waiting
      title: '',
      settings: { ...DEFAULT_SETTINGS, ...settings },
      requests: [],
      tasks: [],
      background: [],
      context: null,
      commands: null,
      servers: null,
      retry: null,
      compacting: false,
      error: null,
      live: false,
      model: null, // الموديل الفعلي
      cost: 0,
      usage: this.usage.total, // { input, output, cacheWrite, cacheRead }
      budgetFrom: 0, // شكد كان مصروف لما بدت آخر رسالة: السقف ينحسب من هنا
    };
  }

  // مشغول = جولة شغالة، أو رسالة بالطريق. الـ SDK يقول «فاضي» لحظة بين نهاية جولة وبداية اللي بعدها،
  // واللي يعتمد على الحالة (مثل الفريق) ما لازم يشوفه فاضي وقتها
  get busy() {
    return this.running || this.sending.size > 0 || this.undelivered.size > 0;
  }

  // claude أو codex. الموديل المختار هو اللي يحدد، والجلسة اللي بدت ما تنتقل بينهم
  get engine() {
    return engineOf(this.state.settings.model);
  }

  set(changes) {
    const before = this.state;
    const keys = Object.keys(changes).filter((k) => before[k] !== changes[k]);
    if (!keys.length) return;
    this.state = { ...before, ...changes };
    this.emit({ op: 'state', state: Object.fromEntries(keys.map((k) => [k, this.state[k]])) });
    if (keys.some((k) => ['status', 'title', 'requests', 'error', 'context'].includes(k) || (k === 'usage' && this.member))) this.onChange(this);
  }

  // الحالة من مصدر واحد: في طلب ينتظر، أو جولة شغالة، أو فاضي
  refreshStatus() {
    const status = this.pending.size ? 'waiting' : this.busy ? (this.state.live ? 'running' : 'starting') : 'idle';
    this.set({ status });
    if (status !== 'idle') {
      clearTimeout(this.sleepTimer);
      return;
    }
    this.scheduleSleep();
    for (const done of this.idleWaiters) done();
  }

  // لحد ما يفضى، أو يخلص الوقت
  whenIdle(ms) {
    if (!this.busy) return Promise.resolve();
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.idleWaiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.idleWaiters.add(done);
    });
  }

  snapshot() {
    const { items, tasks } = this.transcript.snapshot();
    return { id: this.id, projectId: this.project.id, ...this.state, tasks, items };
  }

  // ---- التحميل من التاريخ ----
  load() {
    this.loading ??= this.readHistory().catch((err) => {
      this.loading = undefined;
      throw err;
    });
    return this.loading;
  }

  async readHistory() {
    const sdk = await this.loadSdk();
    const dir = this.project.path;
    const info = await sdk.getSessionInfo(this.id, { dir });
    const entries = await sdk.getSessionMessages(this.id, { dir, includeSystemMessages: true });
    if (!info && !entries.length) return; // بدون معلومات بس بيها رسائل: موجودة (isSaved)
    this.exists = true;
    this.state.title = info?.customTitle || info?.summary || info?.firstPrompt || '';
    // الإعدادات الافتراضية من آخر محادثة، وممكن تكون لمحرك ثاني
    if (engineOf(info?.codexModel) !== this.engine) this.state.settings = { ...this.state.settings, model: info?.codexModel ?? 'default' };
    this.transcript.loadHistory(entries);
  }

  // ---- العملية ----
  async start() {
    if (this.query) return;
    this.starting ??= this.launch().finally(() => { this.starting = undefined; });
    await this.starting;
  }

  async launch() {
    await this.load();
    await this.closing; // العملية القديمة بعدها تكتب بنفس ملف الجلسة
    const trust = this.trust();
    if (trust.needsTrust || !trust.safeGit) throw fail('NEEDS_TRUST', tr('هذا المشروع بيه إعدادات تشتغل لوحدها. راجعها ووافق عليها قبل ما يبدي الـ Agent', 'This project has settings that run by themselves. Review and approve them before the agent starts'));
    const sdk = await this.loadSdk();
    // الملف المحفوظ هو اللي يحدد: نكمل جلسة موجودة، أو ننشئ وحدة بهذا الرقم
    this.exists ||= await isSaved(sdk, this.id, this.project.path);
    const run = { channel: inputChannel(), stderr: '', rules: new Set(trust.rules), bypass: this.state.settings.mode === 'bypassPermissions', connectors: this.state.settings.connectors, skills: trust.skillsVersion };
    const options = await buildOptions(sdk, {
      id: this.id,
      cwd: this.project.path,
      resume: this.exists,
      loadSettings: trust.loadSettings,
      rules: trust.rules,
      skillOverrides: trust.skillOverrides,
      settings: this.state.settings,
      member: this.member,
      extra: this.extra,
      env: this.env,
      canUseTool: (name, input, opts) => this.ask(name, input, opts),
      stderr: (data) => { run.stderr = (run.stderr + data).slice(-MAX_STDERR); },
    });
    run.query = sdk.query({ prompt: run.channel, options });
    this.run = run;
    this.query = run.query;
    this.set({ error: null });
    run.done = this.pump(run);
    // المعلومات الأولية توصل بعد ثانية تقريبًا. ما ننتظرها حتى نرسل الرسالة
    run.ready = run.query.initializationResult().then(
      (init) => {
        if (this.run !== run) return;
        this.set({ live: true, commands: cleanCommands(init.commands) });
        this.refreshStatus();
        this.refreshServers();
      },
      () => {} // نفس الخطأ يوصل من pump
    );
  }

  async pump(run) {
    let error;
    try {
      for await (const message of run.query) if (this.run === run) this.receive(message);
    } catch (err) {
      error = err;
    }
    if (this.run === run) this.ended(run, error);
  }

  // العملية انتهت: إحنا سديناها، أو بعد إيقاف (الـ SDK يرمي خطأ وقتها وهذا طبيعي)، أو وقعت
  ended(run, error) {
    this.run = null;
    this.query = null;
    const wasBusy = this.busy;
    const expected = run.closing || (isAbort(this.lastReason) && !wasBusy);
    this.transcript.sessionEnded();
    this.usage.restart();
    for (const { resolve } of this.pending.values()) resolve({ behavior: 'deny', message: 'The session ended.' });
    this.pending.clear();
    this.running = false;
    this.failUndelivered();
    this.set({ live: false, requests: [], background: [], retry: null, compacting: false });
    if (!expected && (error || wasBusy)) {
      const detail = stripAnsi(run.stderr).trim() || str(error?.message);
      this.log(`Session ${this.id} stopped: ${detail}`);
      this.set({ error: { code: 'session_ended', text: cut(detail, 1500) } });
    }
    this.refreshStatus();
    if (wasBusy && !run.closing) this.onTurn?.({ ok: false, stopped: false, text: '', error: error?.message ?? 'session ended' });
  }

  // رسائل ما وصلت: تبقى بالمحادثة معلّمة، والمستخدم يقدر يرسلها من جديد
  failUndelivered(uuids = [...this.undelivered.keys()]) {
    for (const uuid of uuids) {
      if (!this.undelivered.delete(uuid)) continue;
      const item = this.transcript.items.get(uuid);
      if (item?.type === 'team') {
        this.transcript.remove(uuid);
        this.onReturned(item.messages);
      } else this.transcript.patch(uuid, { queued: false, failed: true });
    }
  }

  scheduleSleep() {
    clearTimeout(this.sleepTimer);
    if (!this.query || !this.idleMs) return;
    this.sleepTimer = setTimeout(() => {
      // شي شغال بالخلفية (مثل سيرفر تطوير) يموت وية العملية، فنخليها
      if (this.state.status === 'idle' && !this.state.background.length) this.close();
      else this.scheduleSleep();
    }, this.idleMs);
    this.sleepTimer.unref?.();
  }

  async close() {
    clearTimeout(this.sleepTimer);
    clearTimeout(this.pickupTimer);
    const run = this.run;
    if (run) {
      run.closing = true;
      run.channel.close(); // نهاية الإدخال: العملية تكمل كتابة الجلسة وتطلع لوحدها
      this.ended(run);
      const timer = setTimeout(() => run.query.close(), EXIT_LIMIT);
      this.closing = run.done.then(() => clearTimeout(timer));
    }
    await this.closing;
  }

  // السيرفر يطفي هسه: ما في وقت ننتظر
  kill() {
    this.run?.query.close();
  }

  // ---- الرسائل الجاية من الـ SDK ----
  receive(m) {
    if ((m.type === 'stream_event' || m.type === 'assistant') && this.usage.message(m)) {
      this.set({ usage: this.usage.total });
      this.checkBudget();
    }
    switch (m.type) {
      case 'stream_event':
        if (this.state.retry) this.set({ retry: null });
        this.transcript.apply(m);
        return;
      case 'assistant':
        if (this.state.retry) this.set({ retry: null });
        this.transcript.apply(m);
        return;
      case 'user':
        this.transcript.apply(m);
        if (m.isReplay) this.exists = true;
        if (m.isReplay && this.undelivered.delete(m.uuid)) this.setRunning(true); // انقرت، يعني في جولة شغالة عليها
        if (this.finishedTools(m).some((i) => i.kind === 'edit' || i.kind === 'command')) this.onFiles();
        return;
      case 'conversation_reset':
        this.transcript.apply(m);
        return;
      case 'command_lifecycle': // متى انقرت كل رسالة، ومتى انلغت
        if (!this.undelivered.has(m.command_uuid)) return;
        if (m.state === 'cancelled' || m.state === 'discarded') this.failUndelivered([m.command_uuid]);
        else if (m.state === 'completed') this.undelivered.delete(m.command_uuid);
        else this.undelivered.set(m.command_uuid, m.state);
        this.refreshStatus();
        return;
      case 'rate_limit_event':
        this.onLimits?.(m.rate_limit_info);
        this.checkBudget();
        return;
      case 'result':
        this.turnEnded(m);
        return;
      case 'system':
        this.system(m);
        return;
      default:
    }
  }

  // وصل السقف بنص الشغل: نوقف، والمستخدم يقرر. رسالته الجاية تبدي دفعة جديدة.
  // عضو الفريق ما عنده سقف لوحده، الفريق كله يحسب سوا (team.js)
  checkBudget() {
    if (this.overBudget || !this.running) return;
    const over = overBudget(this.state.settings.budget, spentOf(this.usage.total) - this.state.budgetFrom, this.limits(this.engine), this.now());
    if (!over) return;
    this.overBudget = true;
    this.transcript.notice('warn', '', { code: 'budget', budget: over });
    this.stop().catch((err) => this.log(`Session ${this.id} reached its cap but did not stop: ${err.message}`));
  }

  finishedTools(m) {
    const content = m.message?.content;
    return Array.isArray(content) ? content.filter((b) => b.type === 'tool_result').map((b) => this.transcript.items.get(b.tool_use_id)).filter(Boolean) : [];
  }

  system(m) {
    switch (m.subtype) {
      case 'init':
        this.turnStarted();
        this.set({ model: m.model });
        if (m.permissionMode) this.syncMode(m.permissionMode);
        return;
      case 'status':
        if (m.permissionMode) this.syncMode(m.permissionMode);
        this.set({ compacting: m.status === 'compacting' });
        if (m.compact_result === 'failed') this.transcript.notice('warn', str(m.compact_error), { code: 'compact_failed' });
        return;
      case 'session_state_changed':
        if (m.state !== 'requires_action') this.setRunning(m.state === 'running');
        return;
      case 'background_tasks_changed':
        this.set({ background: m.tasks.filter((t) => !t.ambient).map((t) => ({ id: t.task_id, type: t.task_type, title: cut(str(t.description), 200) })) });
        return;
      case 'api_retry':
        this.set({ retry: { attempt: m.attempt, max: m.max_retries, until: this.now() + (m.retry_delay_ms ?? 0), code: m.error } });
        return;
      case 'commands_changed':
        this.set({ commands: cleanCommands(m.commands) });
        return;
      default:
        this.transcript.apply(m);
    }
  }

  // بدت جولة جديدة، والرسالة اللي بدتها انقرت: مكانها قبل أول جواب. رسالة المستخدم يرجع عليها replay بعد لحظة،
  // بس رسالة الفريق لا، فبداية الجولة هي الدليل الوحيد. وإذا الإصدار ما يرسل command_lifecycle، فهي أقدم رسالة تنتظر
  turnStarted() {
    this.overBudget = false;
    this.exists = true;
    const waiting = [...this.undelivered];
    let read = waiting.filter(([, state]) => state === 'started');
    if (!read.length) read = waiting.slice(0, 1).filter(([, state]) => state === 'sent');
    for (const [uuid] of read) {
      this.transcript.delivered(uuid);
      this.undelivered.delete(uuid);
    }
    this.setRunning(true);
  }

  setRunning(running) {
    clearTimeout(this.pickupTimer);
    this.running = running;
    if (!running) this.set({ retry: null, compacting: false });
    if (!running && this.undelivered.size) {
      // الجولة الجاية على وشك تبدي. إذا ما بدت، ما نبقى «مشغول» للأبد
      this.pickupTimer = setTimeout(() => {
        this.failUndelivered();
        this.refreshStatus();
        this.onTurn?.({ ok: false, stopped: false, text: '', error: `${ENGINES[this.engine]} did not pick up the message.` });
      }, this.pickupMs);
      this.pickupTimer.unref?.();
    }
    this.refreshStatus();
  }

  syncMode(mode) {
    if (MODES.includes(mode) && mode !== this.state.settings.mode) this.set({ settings: { ...this.state.settings, mode } });
  }

  turnEnded(m) {
    this.lastReason = m.terminal_reason;
    this.transcript.apply(m);
    if (typeof m.total_cost_usd === 'number') {
      // التراكمي يبدي من جديد بكل عملية جديدة أحيانًا: إذا نقص نعتبره بداية جديدة
      const spent = m.total_cost_usd >= this.totalCost ? m.total_cost_usd - this.totalCost : m.total_cost_usd;
      this.totalCost = m.total_cost_usd;
      this.set({ cost: this.state.cost + spent });
    }
    this.usage.result(m.modelUsage);
    this.set({ usage: this.usage.total });
    if (!m.queued_turn_count) this.setRunning(false);
    // الرسائل اللي انقرت صارت بملف الجلسة، فصورها تنقرا منه
    for (const uuid of this.images.keys()) if (!this.undelivered.has(uuid) && !this.transcript.items.get(uuid)?.failed) this.images.delete(uuid);
    this.refreshContext();
    this.refreshServers();
    this.refreshTitle();
    const ok = m.subtype === 'success' && !m.is_error;
    this.onTurn?.({ ok, stopped: isAbort(m.terminal_reason), budget: this.overBudget, text: str(m.result), error: ok ? undefined : (m.errors ?? []).join('\n') || str(m.result) || m.subtype });
  }

  async refreshContext() {
    const run = this.run;
    if (!run) return;
    try {
      const u = await run.query.getContextUsage({ detail: 'summary' });
      if (this.run !== run) return;
      this.set({
        context: {
          used: u.totalTokens,
          max: u.maxTokens,
          percent: u.percentage,
          parts: u.categories.filter((c) => c.kind === 'used' && c.tokens > 0).map((c) => ({ id: c.id, name: c.name, tokens: c.tokens })),
        },
      });
    } catch {
      // معلومة إضافية: إذا ما وصلت ما يتأثر الشغل
    }
  }

  // الأدوات الخارجية تتصل على راحتها بعد البداية، فاللي بعده يتصل نسأل عليه مرة ثانية
  async refreshServers(tries = 6) {
    clearTimeout(this.serversTimer);
    const run = this.run;
    if (!run || this.member) return;
    try {
      const servers = (await run.query.mcpServerStatus()).map(({ name, status }) => ({ name: name.replace(/^claude\.ai /, ''), status })).filter((s) => !OWN_SERVERS.has(s.name));
      if (this.run !== run) return;
      if (JSON.stringify(servers) !== JSON.stringify(this.state.servers)) this.set({ servers });
      if (tries > 1 && servers.some((s) => s.status === 'pending')) {
        this.serversTimer = setTimeout(() => this.refreshServers(tries - 1), SERVERS_EVERY);
        this.serversTimer.unref?.();
      }
    } catch {
      // نفس الشي: معلومة إضافية
    }
  }

  async refreshTitle() {
    try {
      const sdk = await this.loadSdk();
      const info = await sdk.getSessionInfo(this.id, { dir: this.project.path });
      if (info) this.set({ title: info.customTitle || info.summary || info.firstPrompt || this.state.title });
    } catch {
      // العنوان يتحدث بالمرة الجاية
    }
  }

  // ---- أوامر المستخدم ----
  async send(message) {
    return this.whileSending(() => this.sendFromUser(message));
  }

  // رسائل من أعضاء الفريق أو من لوحة المهام: مو من المستخدم، ومعلّمة بهذا الشكل. messages: [{ from, text }]
  async sendTeam(messages) {
    return this.whileSending(() => this.deliver({ team: messages, message: { content: messages.map(wrap).join('\n\n'), isSynthetic: true, client_composed: true } }));
  }

  async whileSending(work) {
    const job = this.load().then(work);
    this.sending.add(job);
    try {
      return await job;
    } finally {
      this.sending.delete(job);
      this.refreshStatus();
    }
  }

  async sendFromUser({ text = '', images = [] } = {}) {
    if (typeof text !== 'string' || text.length > MAX_TEXT) throw fail('INVALID_INPUT', tr(`الرسالة لازم تكون نص، وأقل من ${MAX_TEXT} حرف`, `The message must be text, shorter than ${MAX_TEXT} characters`));
    if (!Array.isArray(images) || images.length > MAX_IMAGES) throw fail('INVALID_INPUT', tr(`أقصى عدد للصور ${MAX_IMAGES}`, `At most ${MAX_IMAGES} images`));
    for (const image of images) {
      if (!IMAGE_TYPES.includes(image?.type) || typeof image.data !== 'string' || !/^[A-Za-z0-9+/]+=*$/.test(image.data)) throw fail('INVALID_INPUT', tr('الصورة لازم تكون PNG أو JPEG أو GIF أو WebP', 'The image must be PNG, JPEG, GIF or WebP'));
    }
    const clean = text.trim();
    if (!clean && !images.length) throw fail('INVALID_INPUT', tr('اكتب رسالة', 'Write a message'));
    const command = /^\/([\w:-]+)/.exec(clean)?.[1];
    if (command && BLOCKED_COMMANDS.has(command)) throw fail('INVALID_INPUT', tr(`الأمر /${command} ما يشتغل هنا. استخدم أزرار المحادثات`, `The command /${command} doesn't work here. Use the chat buttons`));
    const content = images.length
      ? [...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.type, data: i.data } })), ...(clean ? [{ type: 'text', text: clean }] : [])]
      : clean;
    return this.deliver({ text: clean, images, message: { content, origin: { kind: 'human' } } });
  }

  // صورة من رسالة: من الذاكرة، أو من الجلسة المحفوظة. undefined: ما موجودة
  async image(uuid, index) {
    let images = this.images.get(uuid);
    if (!images) {
      const sdk = await this.loadSdk();
      const entries = await sdk.getSessionMessages(this.id, { dir: this.project.path });
      const content = entries.find((e) => e.uuid === uuid)?.message?.content;
      images = (Array.isArray(content) ? content : []).filter((b) => b.type === 'image').map((b) => ({ type: b.source?.media_type, data: b.source?.data }));
    }
    const image = images[index];
    return IMAGE_TYPES.includes(image?.type) && typeof image.data === 'string' ? image : undefined;
  }

  async deliver({ text, images, team, message }) {
    const uuid = crypto.randomUUID();
    const { content, ...extra } = message;
    const queued = this.running || this.undelivered.size > 0;
    if (!queued) {
      await this.refreshSkills();
      checkLimit(this.state.settings.budget, this.limits(this.engine), this.now());
      this.set({ budgetFrom: spentOf(this.usage.total) });
    }
    if (team) this.transcript.addTeam({ uuid, messages: team, queued });
    else this.transcript.addUser({ uuid, text, images: images.length, queued });
    if (images?.length) this.images.set(uuid, images);
    this.undelivered.set(uuid, 'sent');
    // عنوان مؤقت من أول رسالة. Claude يكتب عنوان أحسن بعد أول جولة (refreshTitle)
    this.set({ error: null, title: this.state.title || cut((text ?? '').replace(/\s+/g, ' '), 80) });
    this.refreshStatus();
    try {
      await this.start();
    } catch (err) {
      this.failUndelivered();
      throw err.code ? err : fail('AGENT_FAILED', tr(`ما قدرت أشغّل ${ENGINES[this.engine]}: ${err.message}`, `Couldn't start ${ENGINES[this.engine]}: ${err.message}`));
    }
    this.run.channel.push({
      type: 'user',
      uuid,
      session_id: this.id,
      parent_tool_use_id: null,
      message: { role: 'user', content },
      ...(queued && { priority: 'next' }), // توصل بين الخطوات، مو بعد ما تخلص الجولة كلها
      ...extra,
    });
    return uuid;
  }

  // المهارات تنقرا لما تبدي العملية. تغيّرت من بعدها: نسدها، وهاي الرسالة تفتح وحدة تكمل نفس الجلسة
  async refreshSkills() {
    if (!this.run || this.state.background.length) return;
    if (this.run.skills !== this.trust().skillsVersion) await this.close();
  }

  async stop() {
    await Promise.allSettled([...this.sending]); // إذا العملية بعدها تشتغل، ننتظر الرسالة تنرسل وبعدها نوقف
    if (!this.run) return;
    const { query } = this.run;
    for (const id of [...this.pending.keys()]) this.settleRequest(id, { behavior: 'deny', message: 'The user stopped the turn.', interrupt: true });
    let receipt;
    try {
      // «إيقاف» معناه كل شي: حتى الرسائل اللي تنتظر. المستخدم يشوفها معلّمة ويقدر يرسلها من جديد
      receipt = await query.interrupt({ cancelQueued: true });
    } catch (err) {
      throw fail('AGENT_FAILED', tr(`ما قدرت أوقف الـ Agent: ${err.message}`, `Couldn't stop the agent: ${err.message}`));
    }
    this.failUndelivered(receipt?.cancelled ?? []);
    this.refreshStatus();
    await this.whenIdle(STOP_LIMIT);
  }

  async stopBackground(taskId) {
    if (!this.state.background.some((t) => t.id === taskId)) throw fail('REQUEST_NOT_FOUND', tr('هذا الشغل خلص من قبل', 'This work has already finished'));
    await this.run.query.stopTask(taskId);
  }

  // ---- الموافقات والأسئلة ----
  ask(toolName, input, options) {
    return new Promise((resolve) => {
      const id = options.requestId ?? crypto.randomUUID();
      const request = createRequest({ id, toolName, input, options, root: this.project.path, from: this.agentName(options.agentID), now: this.now });
      if (this.approvedSinceStart(request.card)) {
        resolve(answerRequest(request, { action: 'allow', always: true }).result);
        return;
      }
      this.pending.set(id, { request, resolve });
      options.signal?.addEventListener('abort', () => this.settleRequest(id, { behavior: 'deny', message: 'Cancelled.' }), { once: true });
      this.syncRequests();
    });
  }

  // المستخدم وافق «دائمًا» على نفس القاعدة بمحادثة ثانية (أو عضو ثاني بالفريق) بعد ما بدت هذي العملية:
  // ما نسأله مرة ثانية. القاعدة اللي كانت معروفة عند البداية والـ SDK سأل رغمها، تنعرض عليه
  approvedSinceStart({ always }) {
    if (!always?.rules.length || always.mode || always.directories.length) return false;
    const known = this.run?.rules;
    const approved = new Set(this.trust().rules);
    if (!known || !always.rules.every((r) => approved.has(r)) || always.rules.every((r) => known.has(r))) return false;
    for (const r of always.rules) known.add(r);
    return true;
  }

  // الطلب جاي من agent فرعي؟ نعرض عنوان مهمته
  agentName(agentId) {
    if (!agentId) return undefined;
    const toolId = this.transcript.agents.get(agentId);
    const item = toolId && this.transcript.items.get(toolId);
    return item?.view?.title || tr('agent فرعي', 'subagent');
  }

  settleRequest(id, result) {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    entry.resolve(result);
    this.syncRequests();
  }

  syncRequests() {
    this.set({ requests: [...this.pending.values()].map((p) => p.request.card) });
    this.refreshStatus();
  }

  decide(id, decision) {
    const entry = this.pending.get(id);
    if (!entry) throw fail('REQUEST_NOT_FOUND', tr('هذا الطلب انتهى أو انقرر من قبل', 'This request has ended or was already decided'));
    const { result, rules, mode } = answerRequest(entry.request, decision);
    const { toolUseId } = entry.request.card;
    if (result.behavior === 'allow' && toolUseId) this.transcript.approved(toolUseId);
    if (result.behavior === 'deny') {
      if (toolUseId) this.transcript.patch(toolUseId, { status: 'denied', error: typeof decision.message === 'string' ? decision.message.trim() : '' });
    }
    if (rules?.length) {
      for (const r of rules) this.run?.rules.add(r);
      this.onRules(rules);
    }
    if (mode) this.syncMode(mode);
    this.settleRequest(id, result);
  }

  // ---- الإعدادات ----
  async configure(changes) {
    const before = this.state.settings;
    const next = checkSettings(before, changes);
    const run = this.run;
    const moved = engineOf(next.model) !== this.engine;
    if (moved && (this.exists || this.busy)) throw fail('NOT_READY', tr(`هاي المحادثة بدت وية ${ENGINES[this.engine]}. حتى تشتغل وية ${ENGINES[engineOf(next.model)]} افتح محادثة جديدة`, `This chat started with ${ENGINES[this.engine]}. To work with ${ENGINES[engineOf(next.model)]}, open a new chat`));
    if (run) {
      // هذي ما تتغير والعملية شغالة: نسدها، والرسالة الجاية تكمل بالإعداد الجديد
      const restart = moved || (next.mode === 'bypassPermissions' && !run.bypass) || next.connectors !== before.connectors;
      if (restart) {
        if (this.busy) throw fail('NOT_READY', tr('وقّف الـ Agent أول، وبعدها غيّر هذا الإعداد', 'Stop the agent first, then change this setting'));
        await this.close();
      } else {
        try {
          if (next.model !== before.model) await run.query.setModel(next.model === 'default' ? undefined : next.model);
          if (next.effort !== before.effort) await run.query.applyFlagSettings({ effortLevel: next.effort });
          if (next.mode !== before.mode) await run.query.setPermissionMode(next.mode);
        } catch (err) {
          throw fail('INVALID_INPUT', tr(`ما انقبل التغيير: ${err.message}`, `The change wasn't accepted: ${err.message}`));
        }
      }
    }
    this.set({ settings: next });
    return next;
  }

  // كلام agent فرعي من التاريخ المحفوظ (بالجلسة الحية يوصل وية المحادثة نفسها)
  async agentItems(agentId) {
    if (typeof agentId !== 'string' || !/^[\w-]{1,64}$/.test(agentId)) throw fail('INVALID_INPUT', tr('رقم الـ agent مو صالح', "The agent number isn't valid"));
    const sdk = await this.loadSdk();
    const entries = await sdk.getSubagentMessages(this.id, agentId, { dir: this.project.path });
    const transcript = new Transcript({ root: this.project.path, now: this.now });
    transcript.loadHistory(entries.map((e) => ({ ...e, parent_tool_use_id: null, isMeta: false })));
    const { items } = transcript.snapshot();
    return items[0]?.type === 'user' ? items.slice(1) : items; // أول رسالة هي نفس الطلب المعروض ببطاقته
  }

  // ---- التراجع ----
  // يرجّع ملفات المشروع لحالتها قبل رسالة معينة. dryRun: شنو راح يتغير، بدون ما يغيّر شي.
  // الـ SDK ما يرجّع أسماء الملفات بالتراجع الحقيقي، فنسأله بالأول
  async rewind(uuid, { dryRun = true } = {}) {
    const item = this.transcript.items.get(uuid);
    if (item?.type !== 'user') throw fail('INVALID_INPUT', tr('الرسالة مو موجودة بهاي المحادثة', "The message isn't in this chat"));
    if (isCodex(this.state.settings.model)) throw fail('NOT_READY', tr('التراجع عن الملفات يشتغل وية Claude بس. شوف تغييرات Codex بصفحة المراجعة', "Undoing file changes works with Claude only. See Codex's changes on the review page"));
    if (this.busy) throw fail('NOT_READY', tr('وقّف الـ Agent أول', 'Stop the agent first'));
    await this.start();
    const { query } = this.run;
    const plan = await query.rewindFiles(uuid, { dryRun: true });
    this.refreshStatus();
    if (!plan.canRewind) throw fail('NOT_READY', tr('ما في نسخة محفوظة لهاي الرسالة. التراجع يشتغل على التعديلات اللي صارت من هذا التطبيق', "There's no saved copy for this message. Undo works on edits made from this app"));
    const files = (plan.filesChanged ?? []).filter((f) => !OWN_PLAN.test(f)).map((f) => displayPath(this.project.path, f));
    if (!dryRun && files.length) {
      const result = await query.rewindFiles(uuid, { dryRun: false });
      if (!result.canRewind) throw fail('AGENT_FAILED', tr(`ما قدرت أرجّع الملفات: ${str(result.error) || 'سبب غير معروف'}`, `Couldn't restore the files: ${str(result.error) || 'unknown reason'}`));
      this.transcript.notice('info', '', { code: 'rewound', files });
      this.onFiles();
    }
    return { files };
  }
}

// الأوامر المتاحة للقائمة، بدون اللي تحتاج ترمينال
function cleanCommands(commands) {
  return (commands ?? []).filter((c) => !BLOCKED_COMMANDS.has(c.name)).map((c) => ({ name: c.name, description: cut(str(c.description), 200), hint: str(c.argumentHint) }));
}

module.exports = { Chat, checkSettings, cleanCommands, DEFAULT_SETTINGS };
