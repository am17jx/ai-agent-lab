// فريق واحد يشتغل على مشروع: قائد ولحد 5 أعضاء، وكل واحد جلسة Claude Code أو Codex كاملة.
// النماذج تقرر شنو الشغل ومنو يسويه، عن طريق أدوات الفريق (teamTools.js). والكود هنا يوزّع المهام الجاهزة، ويوصل الرسائل،
// وينبّه القائد، ويوقف الفريق إذا علّق أو طوّل. كل حدث ينتهي بـ settle()، وهي الوحيدة اللي تبدي جولات تلقائية
const crypto = require('crypto');
const { fail } = require('./errors');
const { tr } = require('./language');
const { leadPrompt, memberPrompt, taskText } = require('./teamPrompts');
const { createTeamServer, LEAD, BOARD } = require('./teamTools');
const { engineOf } = require('./sdk');
const { cut, str } = require('./toolView');
const { trackLimits, holdLimits, overBudget, checkLimit, spentOf } = require('./usage');

const MAX_LOG = 400;
const MAX_TEXT = 6000;
const TURN_LIMIT = 60; // بعد هذا العدد من الجولات التلقائية يوقف وينتظر المستخدم
const MAX_REMINDERS = 2;
const MAX_EDITS = 400;
const LEAD_DELAY = 400; // أخبار وصلت بنفس الوقت تنجمع للقائد برسالة وحدة

// الخطة والأسئلة للمستخدم تصير من القائد بس، والعضو ما يفتح agents فرعية: يزيد الصرف والمستخدم ما يدري
const NOT_IN_TEAM = ['EnterPlanMode', 'ExitPlanMode', 'SendMessage', 'Workflow'];
// القائد يخطط ويوزع ويراجع. بدون أدوات كتابة ما يكدر يسوي الشغل كله لوحده، والفريق يبقى فريق
const NOT_FOR_LEAD = [...NOT_IN_TEAM, 'Edit', 'Write', 'NotebookEdit'];
const NOT_FOR_MEMBERS = [...NOT_IN_TEAM, 'AskUserQuestion', 'Agent', 'Task'];

const newMember = (fields) => ({
  id: crypto.randomUUID(), // ونفسه رقم الجلسة
  role: '',
  instructions: '',
  kind: '', // نوعه من قائمة الموظفين (roles.js)
  model: null, // موديل يخصه. null: موديل الفريق. الموديل يحدد إذا يشتغل بـ Claude أو Codex
  lead: false,
  current: null, // المهمة اللي بيده
  open: false, // جولته بدت وبعدها ما خلصت طبيعي (شغالة، أو انقطعت بإيقاف)
  held: false, // المستخدم أوقفه: ما يرجع للشغل إلا بكلمة من المستخدم
  error: null,
  inbox: [], // رسائل بعدها ما انرسلتله
  context: null,
  cost: 0,
  usage: null, // التوكن اللي صرفه: { input, output, cacheWrite, cacheRead }
  ...fields,
});

// staff: أعضاء اختارهم المستخدم من البداية (checkStaff). null: القائد يختار
const newTeam = ({ projectId, goal, settings, staff = null, now = Date.now }) => ({
  id: crypto.randomUUID(),
  projectId,
  goal,
  settings, // { model, memberModel, effort, mode, size, budget }
  status: 'running', // running | paused (وقف لوحده وينتظر المستخدم) | stopped (المستخدم أوقفه) | done
  reason: null, // { code, member, text }
  createdAt: now(),
  updatedAt: now(),
  staffed: staff !== null,
  members: [newMember({ name: LEAD, lead: true }), ...(staff ?? []).map(newMember)],
  tasks: [],
  log: [],
  fyi: [], // أشياء القائد لازم يعرفها، بس ما تستاهل جولة لوحدها
  summary: '',
  turns: 0,
  turnLimit: TURN_LIMIT,
  reminders: 0,
  budgetFrom: 0, // شكد كان مصروف لما بدت هاي الدفعة: السقف ينحسب من هنا
  limits: [], // حدود الاشتراك: { id, used, resetsAt, rise } وشكد زادت خلال شغل الفريق
});

// حدود Codex تنحفظ باسم ثاني (codex_day)، حتى ما تختلط وية حدود Claude
const named = (limits) => (limits?.engine === 'codex' ? { ...limits, windows: limits.windows.map((w) => ({ ...w, id: `codex_${w.id}` })) } : limits);

class Team {
  // data: السجل المحفوظ (newTeam). makeChat(options): ينشئ Chat مربوط بقناة التحديث.
  // save(data): حفظ. publish(state): الحقول اللي تغيّرت، للواجهة
  constructor({ data, loadSdk, makeChat, save = () => {}, publish = () => {}, now = Date.now, leadDelay = LEAD_DELAY, limits = () => null, extra, codexModel = () => null }) {
    // limits(engine): آخر نسب لحد الاشتراك. codexModel(): موديل Codex اللي ينصح بيه الحساب، أو null إذا Codex مو جاهز
    Object.assign(this, { data, loadSdk, makeChat, save, publish, now, leadDelay, limits, extra, codexModel });
    this.chats = new Map(); // اسم العضو ← Chat
    this.marks = new Map(); // اسم العضو ← علامات وقتية ما تنحفظ: stopping, asked, replyTo, nudged
    this.sent = {};
  }

  // ---- القراءة ----
  member(name) {
    return this.data.members.find((m) => m.name === name);
  }

  // النموذج يكتب الاسم مثل ما يتذكره، فحجم الأحرف والمسافات ما تفرق
  findMember(name) {
    const key = str(name).trim().toLowerCase();
    return this.data.members.find((m) => m.name.toLowerCase() === key);
  }

  memberById(id) {
    const m = this.data.members.find((x) => x.id === id);
    if (!m) throw fail('INVALID_INPUT', tr('العضو مو موجود بالفريق', "The member isn't on the team"));
    return m;
  }

  task(id) {
    return this.data.tasks.find((t) => t.id === id);
  }

  mark(name) {
    if (!this.marks.has(name)) this.marks.set(name, {});
    return this.marks.get(name);
  }

  isBusy(name) {
    return this.chats.get(name)?.busy === true;
  }

  modelOf(m, settings = this.data.settings) {
    return m.model ?? (m.lead ? settings.model : settings.memberModel);
  }

  // Claude و Codex كل واحد بحد اشتراك لوحده. فريق مختلط نحسبله الاثنين
  allLimits() {
    const engines = [...new Set(this.data.members.map((m) => engineOf(this.modelOf(m))))];
    return engines.map((engine) => this.limits(engine)).filter(Boolean);
  }

  spent() {
    return this.data.members.reduce((n, m) => n + spentOf(m.usage), 0);
  }

  anyBusy() {
    return this.data.members.some((m) => this.isBusy(m.name));
  }

  isReady(task) {
    return task.status === 'pending' && task.dependsOn.every((id) => this.task(id)?.status === 'completed');
  }

  canStartTurn() {
    return this.data.status === 'running' && this.data.turns < this.data.turnLimit;
  }

  memberStatus(m) {
    if (this.chats.get(m.name)?.state.requests.length) return 'waiting';
    if (this.isBusy(m.name)) return 'working';
    if (m.error) return 'error';
    return m.held ? 'held' : 'idle';
  }

  snapshot() {
    const { fyi, reminders, updatedAt, members, ...data } = this.data;
    return {
      ...data,
      members: members.map((m) => ({
        id: m.id, name: m.name, role: m.role, kind: m.kind ?? '', model: this.modelOf(m), lead: m.lead, current: m.current, error: m.error, context: m.context, cost: m.cost, usage: m.usage ?? null,
        status: this.memberStatus(m),
      })),
      // طلبات كل الأعضاء بمكان واحد، وكل طلب وية صاحبه
      requests: members.flatMap((m) => (this.chats.get(m.name)?.state.requests ?? []).map((r) => ({ ...r, member: { id: m.id, name: m.name } }))),
    };
  }

  progress() {
    const { tasks, members } = this.data;
    const open = tasks.filter((t) => t.status !== 'completed').map((t) => `${t.id} ${t.status}`);
    const working = members.filter((m) => !m.lead && this.isBusy(m.name)).map((m) => (m.current ? `${m.name} (${m.current})` : m.name));
    return [
      `Board: ${tasks.length - open.length} of ${tasks.length} tasks completed.`,
      open.length && `Open: ${open.join(', ')}.`,
      working.length ? `Still working: ${working.join(', ')}.` : 'No other member is working right now.',
    ].filter(Boolean).join(' ');
  }

  // ---- التغيير ----
  changed() {
    this.data.updatedAt = this.now();
    this.save(this.data);
    const state = {};
    for (const [key, value] of Object.entries(this.snapshot())) {
      const json = JSON.stringify(value);
      if (this.sent[key] === json) continue;
      this.sent[key] = json;
      state[key] = value;
    }
    if (Object.keys(state).length) this.publish(state);
  }

  // سجل الفريق اللي يشوفه المستخدم: رسائل، ومهام تغيّرت، وأعضاء انضمّوا
  record(entry) {
    const { log } = this.data;
    log.push({ id: crypto.randomUUID(), at: this.now(), ...entry });
    if (log.length > MAX_LOG) log.splice(0, log.length - MAX_LOG);
  }

  setStatus(status, reason = null) {
    this.data.status = status;
    this.data.reason = reason;
    this.record({ kind: 'status', status, reason });
  }

  pause(code, extra) {
    this.setStatus('paused', { code, ...extra });
    this.changed();
  }

  // دفعة شغل جديدة بنفس السقف
  newChunk() {
    this.data.budgetFrom = this.spent();
    this.overBudget = false;
  }

  // الفريق وصل سقفه: يوقف كله وينتظر المستخدم. القائد يقول آخر كلمة بعد ما يعلن النهاية، وهذي نخليها تخلص
  checkBudget() {
    if (this.overBudget || this.data.status === 'done' || !this.anyBusy()) return;
    const spent = this.spent() - (this.data.budgetFrom ?? 0);
    const over = [null, ...this.allLimits()].map((limits) => overBudget(this.data.settings.budget, spent, limits, this.now())).find(Boolean);
    if (!over) return;
    this.overBudget = true;
    this.clearTimers();
    this.pause('budget', { budget: over });
    this.stopChats().then((failure) => failure && this.record({ kind: 'status', status: 'paused', reason: { code: 'stop_failed', text: failure.message } }));
  }

  checkLimit() {
    for (const limits of this.allLimits()) checkLimit(this.data.settings.budget, limits, this.now());
  }

  // يرجع للشغل بعد توقف أو بعد ما خلص
  goOn() {
    this.data.reminders = 0;
    this.newChunk();
    this.data.turnLimit = Math.max(this.data.turnLimit, this.data.turns + TURN_LIMIT);
    if (this.data.status === 'running') return;
    this.data.limits = this.allLimits().map(named).reduce(trackLimits, holdLimits(this.data.limits));
    this.setStatus('running');
  }

  setTask(task, status, { result, from } = {}) {
    task.status = status;
    if (result) task.result = cut(result, MAX_TEXT);
    if (status === 'in_progress') task.startedAt = this.now();
    if (status === 'completed') task.finishedAt = this.now();
    this.record({ kind: 'task', task: task.id, title: task.title, status, from, text: result ? cut(result, 600) : undefined });
  }

  join(fields) {
    const m = newMember(fields);
    this.data.members.push(m);
    this.record({ kind: 'joined', from: m.name, text: m.role });
    this.changed();
  }

  // ---- الإرسال ----
  // كل رسالة تمر بصندوق العضو، والصندوق ينحفظ: إذا الفريق متوقف أو السيرفر طفى، توصل لما يكمل.
  // auto: جواب انتقل تلقائيًا، وما ينتظر رد (حتى ما يبقون عضوين يردون على بعض للأبد)
  post(name, from, text, { auto } = {}) {
    const m = this.member(name);
    m.inbox.push(auto ? { from, text, auto } : { from, text });
    m.error = null;
    if (m.lead) this.leadTimer ??= setTimeout(() => { this.leadTimer = undefined; this.settle(); }, this.leadDelay);
    else this.settleSoon();
  }

  tellLeadLater(text) {
    this.data.fyi.push({ from: BOARD, text });
  }

  flush(m) {
    const mark = this.mark(m.name);
    if (!m.inbox.length || m.held || m.error || mark.stopping || (m.lead && this.leadTimer)) return;
    const busy = this.isBusy(m.name);
    if (!busy && !this.canStartTurn()) return;
    const messages = [...(m.lead ? this.data.fyi.splice(0) : []), ...m.inbox.splice(0)];
    if (!busy) {
      this.data.turns++;
      m.open = true;
      mark.asked = false;
      // جولة بدون مهمة، سببها رسالة من عضو: آخر كلام بيها يرجع لصاحب الرسالة
      mark.replyTo = m.lead || m.current ? null : messages.findLast((x) => x.from !== BOARD && !x.auto)?.from ?? null;
    }
    this.chat(m.name).sendTeam(messages.map(({ from, text }) => ({ from, text }))).catch((err) => {
      this.failed(m, err.message);
      this.changed();
      this.settle();
    });
    this.changed();
  }

  // بعد ما ترجع الأداة جوابها للنموذج، مو بنصها
  settleSoon() {
    this.settleTimer ??= setTimeout(() => { this.settleTimer = undefined; this.settle(); }, 0);
  }

  settle() {
    if (this.data.status !== 'running') return;
    if (this.canStartTurn()) {
      for (const m of this.data.members) {
        if (m.lead || m.held || m.error || m.current || this.isBusy(m.name)) continue;
        const task = this.data.tasks.find((t) => t.owner === m.name && this.isReady(t));
        if (task) this.startTask(m, task);
      }
    }
    for (const m of this.data.members) this.flush(m);
    if (!this.anyBusy() && !this.leadTimer) this.nobodyWorking();
  }

  startTask(m, task) {
    m.current = task.id;
    this.mark(m.name).nudged = false;
    this.setTask(task, 'in_progress', { from: m.name });
    this.post(m.name, BOARD, taskText(task, task.dependsOn.map((id) => this.task(id))));
  }

  // ما أحد يشتغل وما في شي ينرسل: عضو نسى يسد مهمته، أو القائد لازم يكمل، أو الفريق يحتاج المستخدم
  nobodyWorking() {
    const { data } = this;
    const lead = this.member(LEAD);
    const forgotten = data.members.filter((m) => !m.lead && !m.held && m.current && !m.error);
    const held = data.members.find((m) => m.held);
    if (data.turns >= data.turnLimit) this.pause('turn_limit');
    else if (lead.error) this.pause('member_error', { member: LEAD, text: lead.error });
    else if (forgotten.length) for (const m of forgotten) this.finishedTurn(m, '');
    else if (held) this.pause('user_stopped', { member: held.name });
    else if (data.reminders >= MAX_REMINDERS) this.pause('stalled');
    else {
      data.reminders++;
      this.post(LEAD, BOARD, `${this.progress()} The team is waiting for you. Hand out more work, write to a member, ask the user with AskUserQuestion if you need a decision, or call finish_team if the goal is met.`);
    }
  }

  // قد صرف العضو وقد امتلى سياقه. رقم الكلفة تراكمي للجلسة، حتى بعد ما تنفتح من جديد
  meter(m) {
    const state = this.chats.get(m.name)?.state;
    m.context = state?.context?.percent ?? m.context;
    m.cost = Math.max(m.cost, state?.cost ?? 0);
    m.usage = state?.usage ?? m.usage;
    this.checkBudget();
  }

  sawLimits(limits) {
    this.data.limits = trackLimits(this.data.limits, named(limits));
    this.checkBudget();
    this.changed();
  }

  // ---- نهاية جولة عضو ----
  turnEnded(name, { ok, stopped, text, error }) {
    const m = this.member(name);
    this.meter(m);
    // كلام القائد العادي موجّه للمستخدم: آخره بكل جولة يبين بالسجل، حتى ما يحتاج يفتح محادثته
    if (m.lead && ok && str(text).trim()) this.record({ kind: 'message', from: LEAD, to: 'user', text: cut(text.trim(), MAX_TEXT) });
    // رسالة ثانية بالطريق إله: نحاسب بعد آخر جولة
    if (!this.isBusy(name)) {
      if (!ok && !stopped) this.failed(m, error);
      else if (!stopped) {
        m.open = false;
        if (!m.lead && this.data.status === 'running') this.finishedTurn(m, str(text).trim());
      }
      // القائد أعلن النهاية وقال آخر كلمة: نسد العمليات
      if (this.data.status === 'done' && !this.anyBusy()) this.closeAll().catch(() => {});
    }
    this.changed();
    this.settle();
  }

  finishedTurn(m, text) {
    const mark = this.mark(m.name);
    const task = m.current && this.task(m.current);
    if (!task) {
      if (mark.replyTo && text) {
        this.record({ kind: 'message', from: m.name, to: mark.replyTo, text: cut(text, MAX_TEXT) });
        this.post(mark.replyTo, m.name, cut(text, MAX_TEXT), { auto: true });
      }
      mark.replyTo = null;
      return;
    }
    if (task.status === 'in_progress') {
      // سأل عضو ثاني وينتظر جوابه؟ الجواب يرجّعه للشغل
      const coming = this.anyBusy() || this.data.members.some((x) => x.inbox.length && !x.held && !x.error);
      if (!(mark.asked && coming)) this.closeTask(m, text);
      return;
    }
    m.current = null;
    const news = `${m.name}: ${task.id} (${task.title}) is ${task.status}.${task.result ? `\n${task.result}` : ''}`;
    const hasNext = task.status === 'completed' && this.data.tasks.some((t) => t.owner === m.name && this.isReady(t));
    if (hasNext) this.tellLeadLater(news);
    else this.post(LEAD, BOARD, `${news}\n\n${this.progress()}`);
  }

  // خلصت جولته والمهمة بعدها «شغالة»: نذكّره مرة، وبعدها تنحسب معلّقة والقائد يقرر
  closeTask(m, text) {
    const mark = this.mark(m.name);
    const task = this.task(m.current);
    if (!mark.nudged) {
      mark.nudged = true;
      this.post(m.name, BOARD, `Your turn ended, but ${task.id} (${task.title}) is still in progress. If it is done, call update_task with status "completed" and the result. If not, finish it, or use status "blocked" and say what you need.`);
      return;
    }
    this.setTask(task, 'blocked', { result: text || task.result || 'The member stopped without reporting a result.', from: m.name });
    this.finishedTurn(m, text);
  }

  failed(m, error) {
    m.error = cut(str(error).trim(), 1000) || 'error';
    m.open = false;
    if (m.lead) return; // nobodyWorking يوقف الفريق إذا ما وصلت أخبار جديدة ترجّع القائد للشغل
    const task = m.current && this.task(m.current);
    const interrupted = task?.status === 'in_progress';
    if (interrupted) this.setTask(task, 'blocked', { result: `${m.name} stopped with an error: ${m.error}`, from: m.name });
    m.current = null;
    const where = !task ? '' : interrupted ? ` while working on ${task.id} (${task.title}), which is now blocked` : ` after ${task.id} (${task.title}) was ${task.status}`;
    this.post(LEAD, BOARD, `${m.name} stopped with an error${where}: ${m.error}\nIts tasks wait until you assign one again or write to it.\n\n${this.progress()}`);
  }

  // ---- أوامر المستخدم ----
  async begin() {
    this.checkLimit();
    const lead = this.member(LEAD);
    lead.open = true;
    this.data.turns++;
    await this.chat(LEAD).send({ text: this.data.goal });
    this.changed();
  }

  async userMessage(memberId, message) {
    const m = this.memberById(memberId);
    const { data } = this;
    const wasBusy = this.isBusy(m.name);
    if (data.status !== 'running' && !this.anyBusy()) {
      this.checkLimit();
      this.newChunk(); // كلام المستخدم بعد توقف يبدي دفعة جديدة
    }
    await this.chat(m.name).send(message);
    if (!wasBusy) data.turns++;
    m.open = true;
    m.held = false;
    m.error = null;
    this.mark(m.name).replyTo = null;
    data.reminders = 0;
    const text = cut(str(message.text).trim(), MAX_TEXT);
    this.record({ kind: 'message', from: 'user', to: m.name, text });
    if (!m.lead) this.tellLeadLater(`The user wrote this to ${m.name} directly, in the app, and ${m.name} will act on it:\n${cut(text, 1500)}`);
    // «متوقف مؤقتًا» ينتظر كلمة من المستخدم، وهذي هي. أما اللي المستخدم أوقفه كله، يرجع بكلمة للقائد أو بزر «كمّل»
    if (data.status === 'paused' || (data.status === 'stopped' && m.lead)) {
      if (m.lead) this.handBackInterrupted();
      this.goOn();
    }
    this.changed();
    this.settle();
  }

  // المستخدم كتب للقائد بعد توقف: الشغل المقطوع ما يرجع لوحده، القائد يقرر شنو يكمل حسب كلام المستخدم
  handBackInterrupted() {
    const tasks = [];
    for (const m of this.data.members) {
      if (m.lead || m.held || this.isBusy(m.name)) continue;
      const task = m.current && this.task(m.current);
      if (task?.status === 'in_progress') {
        this.setTask(task, 'blocked', { result: 'Interrupted before it was finished.', from: m.name });
        tasks.push(`${task.id} (${m.name})`);
      }
      m.current = null;
      m.open = false;
    }
    if (tasks.length) this.post(LEAD, BOARD, `The team was stopped earlier, so these tasks were interrupted and are blocked now: ${tasks.join(', ')}. Use assign_task to start one again.`);
  }

  async stopMember(memberId) {
    const m = this.memberById(memberId);
    if (!this.isBusy(m.name)) return;
    m.held = true;
    if (!m.lead) this.tellLeadLater(`The user stopped ${m.name}${m.current ? ` while it was working on ${m.current}` : ''}. It continues when the user writes to it.`);
    this.changed();
    await this.chats.get(m.name).stop();
    this.changed();
    this.settle();
  }

  async stop() {
    if (this.data.status !== 'running') return;
    this.clearTimers();
    this.setStatus('stopped', { code: 'user' });
    this.changed();
    const failure = await this.stopChats();
    if (failure) throw failure;
  }

  // يوقف كل اللي يشتغلون. ترجع الخطأ إذا واحد ما وقف
  async stopChats() {
    const results = await Promise.allSettled([...this.chats.values()].filter((c) => c.busy).map((c) => c.stop()));
    this.changed();
    return results.find((r) => r.status === 'rejected')?.reason;
  }

  // «كمّل»: بعد إيقاف، أو حد الجولات، أو إعادة تشغيل السيرفر. كل واحد يرجع لشغله المقطوع
  resume() {
    const { data } = this;
    if (data.status === 'running') return;
    if (data.status === 'done') throw fail('NOT_READY', tr('الفريق خلص شغله. اكتب للقائد شنو تريد بعد', 'The team finished its work. Write to the lead what else you want'));
    this.checkLimit();
    this.goOn();
    for (const m of data.members) {
      m.held = false;
      m.error = null;
      if (this.isBusy(m.name)) continue;
      const task = m.current && this.task(m.current);
      if (task?.status === 'in_progress') {
        this.post(m.name, BOARD, `The team was interrupted and is running again. Continue your task; check first what is already done.\n\n${taskText(task, task.dependsOn.map((id) => this.task(id)))}`);
      } else {
        m.current = null;
        if (m.open) this.post(m.name, BOARD, 'The team was interrupted and is running again. Continue where you stopped.');
      }
    }
    const waiting = data.members.some((m) => m.inbox.length) || data.tasks.some((t) => this.isReady(t));
    if (!waiting && !this.anyBusy()) this.post(LEAD, BOARD, `The user asked the team to continue. ${this.progress()}`);
    this.changed();
    this.settleSoon();
  }

  decide(memberId, requestId, decision) {
    const chat = this.chats.get(this.memberById(memberId).name);
    if (!chat) throw fail('REQUEST_NOT_FOUND', tr('هذا الطلب انتهى أو انقرر من قبل', 'This request has ended or was already decided'));
    chat.decide(requestId, decision);
    this.changed();
  }

  // إعدادات الفريق تنطبق على الشغالين هسه وعلى اللي ينضمّون بعدين
  async configure(changes) {
    const next = { ...this.data.settings, ...changes };
    if (next.mode === 'bypassPermissions' && this.data.settings.mode !== next.mode && this.anyBusy()) throw fail('NOT_READY', tr('وقّف الفريق أول، وبعدها غيّر هذا الإعداد', 'Stop the team first, then change this setting'));
    // «تلقائي» يشتغل بـ Codex بصلاحيات تنعطى مع بداية الجولة، فما يتبدل بنصها
    if (next.mode !== this.data.settings.mode && [next.mode, this.data.settings.mode].includes('auto') && this.data.members.some((m) => this.isBusy(m.name) && engineOf(this.modelOf(m)) === 'codex')) throw fail('NOT_READY', tr('وقّف الفريق أول، وبعدها غيّر هذا الإعداد', 'Stop the team first, then change this setting'));
    // جلسة بدت ما تنتقل بين Claude و Codex: العضو يبقى على موديله، والجديد ياخذ الاختيار الجديد. والقائد ما ينتقل
    for (const m of this.data.members) {
      if (engineOf(this.modelOf(m, next)) === engineOf(this.modelOf(m)) || !(m.open || m.usage || this.chats.get(m.name)?.exists)) continue;
      if (m.lead) throw fail('NOT_READY', tr('القائد بدا شغله، فما ينتقل بين Claude و Codex. ابدي فريق جديد', "The lead has started, so it can't move between Claude and Codex. Start a new team"));
      m.model = this.modelOf(m);
    }
    for (const [name, chat] of this.chats) {
      await chat.configure({ model: this.modelOf(this.member(name), next), effort: next.effort, mode: next.mode });
    }
    this.data.settings = next;
    this.changed();
  }

  // ---- الجلسات ----
  chat(name) {
    if (this.chats.has(name)) return this.chats.get(name);
    const m = this.member(name);
    const { settings } = this.data;
    const chat = this.makeChat({
      id: m.id,
      settings: { model: this.modelOf(m), effort: settings.effort, mode: settings.mode, connectors: false },
      member: {
        append: m.lead ? leadPrompt(settings.size, this.data.staffed ? this.data.members.filter((x) => !x.lead) : null, { codex: this.codexModel() !== null }) : memberPrompt(m),
        disallowedTools: m.lead ? NOT_FOR_LEAD : NOT_FOR_MEMBERS,
        mcpServers: async () => ({ team: createTeamServer(await this.loadSdk(), this, name) }),
      },
      extra: this.extra?.(m),
      usage: m.usage,
      onTurn: (turn) => this.turnEnded(name, turn),
      onChange: (c) => {
        this.meter(m);
        this.changed();
        if (!c.busy) this.settleSoon(); // أي عضو يفضى، مهما كان السبب، الفريق يراجع شنو بعده
      },
      // رسائل ما وصلت (إيقاف أو عطل): ترجع للصندوق. رسائل اللوحة لا، لأنها تنكتب من جديد حسب حالة المهام وقتها
      onReturned: (messages) => m.inbox.unshift(...messages.filter((x) => x.from !== BOARD)),
    });
    this.chats.set(name, chat);
    return chat;
  }

  // كل تعديل سوّاه الفريق على الملفات، بترتيبه. من محادثات الأعضاء نفسها، فتغييرات المستخدم ما تختلط وياها
  async edits() {
    const lists = await Promise.all(this.data.members.map(async (m) => {
      const chat = this.chat(m.name);
      await chat.load();
      return [...chat.transcript.items.values()].filter((i) => i.type === 'tool' && i.kind === 'edit' && i.status === 'done');
    }));
    return lists.flat().sort((a, b) => a.at - b.at).slice(-MAX_EDITS);
  }

  clearTimers() {
    clearTimeout(this.leadTimer);
    clearTimeout(this.settleTimer);
    this.leadTimer = undefined;
    this.settleTimer = undefined;
  }

  async closeAll() {
    this.clearTimers();
    await Promise.all([...this.chats.values()].map((c) => c.close()));
  }
}

module.exports = { Team, newTeam, TURN_LIMIT };
