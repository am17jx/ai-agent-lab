// كل محادثات المشاريع: القائمة من تاريخ Claude Code نفسه، والشغالة هسه محفوظة هنا بالذاكرة
const crypto = require('crypto');
const { fail } = require('./errors');
const { Chat, checkSettings, DEFAULT_SETTINGS } = require('./chat');
const { tr } = require('./language');
const { folderKey } = require('./projects');

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_LIVE = 6; // فوق هذا العدد نسد أقدم عملية فاضية
const MAX_LIST = 100;

// بدون نسخ معزولة: كل الجلسات بمجلد المشروع
const NO_COPIES = { ofSession: () => undefined, idOf: () => null, folderOf: (project) => project.path, foldersOf: () => [], checkUsable() {}, attach() {}, async tidy() {} };

const chatTopic = (projectId, chatId) => `chat:${projectId}:${chatId}`;

// usable(model): الموديل نفسه، أو 'default' إذا هو لـ Codex والربط مطفي.
// hub: قناة التحديث. projects: قائمة المشاريع. isTeamSession: جلسات أعضاء الفرق ما تنعرض كمحادثات.
// checkOf(pid, id): نوع الفحص إذا الجلسة فحص. extraFor(pid, id): إضافات الجلسة. onTurn(chat, turn): خلصت جولة بأي محادثة
function createChats({ loadSdk, projects, hub, env, idleMs, log, isTeamSession = () => false, checkOf = () => null, extraFor = () => undefined, onTurn = () => {}, now = Date.now, onLimits = () => {}, limits = () => null, copies = NO_COPIES, skillsFor = () => ({}), usable = (model) => model }) {
  const open = new Map(); // رقم المحادثة ← Chat
  const used = new Map(); // رقم المحادثة ← آخر استخدام
  const unread = new Set(); // خلصت والمستخدم ما شافها

  const summary = (chat) => ({
    id: chat.id,
    projectId: chat.project.id,
    title: chat.state.title,
    status: chat.state.status,
    waiting: chat.state.requests.length,
    error: chat.state.error !== null,
    unread: unread.has(chat.id),
    copy: copies.idOf(chat.id),
    ...(checkOf(chat.project.id, chat.id) && { check: checkOf(chat.project.id, chat.id) }),
  });

  // sessionId: الجلسة اللي راح تشتغل. بنسخة معزولة، إعدادات النسخة هم تنفحص
  function trustFor(projectId, sessionId) {
    const project = projects.get(projectId);
    if (sessionId) copies.checkUsable(sessionId);
    return { ...projects.trustState(project, copies.folderOf(project, sessionId)), rules: project.rules ?? [], ...skillsFor(project) };
  }

  function addRules(projectId, rules) {
    const project = projects.get(projectId);
    projects.setRules(projectId, [...new Set([...(project.rules ?? []), ...rules])]);
    hub.publish('app', { op: 'projects' });
  }

  function build(project, id, settings) {
    const topic = chatTopic(project.id, id);
    const chat = new Chat({
      id,
      project: { ...project, path: copies.folderOf(project, id) },
      limits,
      settings: settings ?? project.settings,
      loadSdk,
      env,
      idleMs,
      log,
      now,
      trust: () => trustFor(project.id, id),
      emit: (op) => hub.publish(topic, op),
      onChange: () => hub.publish('app', { op: 'chat', chat: summary(chat) }),
      onRules: (rules) => addRules(project.id, rules),
      onFiles: () => hub.publish('app', { op: 'files', projectId: project.id }),
      extra: extraFor(project.id, id),
      onTurn: (turn) => {
        // الفحص إله مكانه اللي تبين بيه نتيجته
        if ((!turn.stopped || turn.budget) && !hub.hasListeners(topic) && !checkOf(project.id, id)) unread.add(id);
        hub.publish('app', { op: 'chat', chat: summary(chat) });
        onTurn(chat, turn);
      },
    });
    chat.onLimits = onLimits;
    open.set(id, chat);
    return chat;
  }

  // عملية خلصت شغلها وما أحد يستخدمها تنسد إذا زاد العدد. المحادثة نفسها تبقى
  async function makeRoom(except) {
    const live = [...open.values()].filter((c) => c.run && c !== except);
    if (live.length < MAX_LIVE) return;
    const idle = live.filter((c) => c.state.status === 'idle' && !c.state.background.length);
    idle.sort((a, b) => (used.get(a.id) ?? 0) - (used.get(b.id) ?? 0));
    await Promise.all(idle.slice(0, live.length - MAX_LIVE + 1).map((c) => c.close()));
  }

  async function get(projectId, chatId) {
    const project = projects.get(projectId);
    // جلسة عضو فريق ما تنفتح كمحادثة عادية: تصير عمليتين تكتب بنفس الجلسة
    if (typeof chatId !== 'string' || !ID_PATTERN.test(chatId) || isTeamSession(chatId)) throw fail('CHAT_NOT_FOUND', tr('المحادثة مو موجودة', "The chat doesn't exist"));
    const existing = open.get(chatId);
    if (existing) {
      if (existing.project.id !== projectId) throw fail('CHAT_NOT_FOUND', tr('المحادثة مو موجودة بهذا المشروع', "The chat isn't in this project"));
      await existing.load();
      return existing;
    }
    const chat = build(project, chatId);
    try {
      await chat.load();
    } catch (err) {
      open.delete(chatId);
      throw err;
    }
    return chat;
  }

  return {
    get,
    newId: () => crypto.randomUUID(),

    // محادثة جديدة: رقم بس. ما ينحفظ شي ولا تشتغل عملية لحد أول رسالة
    // copy: نسخة معزولة (copies.create) تشتغل بيها
    create(projectId, settings, id = crypto.randomUUID(), { copy } = {}) {
      const project = projects.get(projectId);
      const before = { ...DEFAULT_SETTINGS, ...project.settings };
      const checked = checkSettings({ ...before, model: usable(before.model) }, settings);
      if (copy) copies.attach(copy, id);
      return build(project, id, checked);
    },

    async list(projectId) {
      const project = projects.get(projectId);
      const sdk = await loadSdk();
      const folders = [project.path, ...copies.foldersOf(projectId)];
      const sessions = (await Promise.all(folders.map((dir) => sdk.listSessions({ dir, limit: MAX_LIST, includeWorktrees: false })))).flat().sort((a, b) => b.lastModified - a.lastModified);
      const keys = new Set(folders.map(folderKey));
      const list = sessions
        .filter((s) => !isTeamSession(s.sessionId) && !checkOf(projectId, s.sessionId) && !s.archived && (!s.cwd || keys.has(folderKey(s.cwd))))
        .map((s) => {
          const live = open.get(s.sessionId);
          return {
            id: s.sessionId,
            projectId,
            title: s.customTitle || s.summary || s.firstPrompt || '',
            updatedAt: s.lastModified,
            branch: copies.ofSession(s.sessionId) ? null : s.gitBranch || null,
            copy: copies.idOf(s.sessionId),
            ...(live ? { status: live.state.status, waiting: live.state.requests.length, error: live.state.error !== null } : { status: 'idle', waiting: 0, error: false }),
            unread: unread.has(s.sessionId),
          };
        });
      // محادثة بدت هسه وبعدها ما انكتبت بالقرص. وإذا ما بيها رسائل، فالمستخدم كتب وما أرسل
      const known = new Set(list.map((c) => c.id));
      for (const chat of open.values()) {
        if (chat.project.id === projectId && !known.has(chat.id) && !isTeamSession(chat.id) && !checkOf(projectId, chat.id) && chat.transcript.items.size) {
          list.unshift({ ...summary(chat), updatedAt: now(), branch: null });
        }
      }
      return list;
    },

    // remember: إعدادات هاي المحادثة تصير بداية اللي بعدها
    async send(projectId, chatId, message, { remember = true } = {}) {
      const chat = await get(projectId, chatId);
      used.set(chatId, now());
      await makeRoom(chat);
      const uuid = await chat.send(message);
      if (!remember || checkOf(projectId, chatId)) return uuid;
      // آخر إعدادات استخدمها المستخدم تصير بداية المحادثة الجاية. «بدون أسئلة» ما ينحفظ أبدًا
      const { mode, ...rest } = chat.state.settings;
      projects.update(projectId, { settings: { ...rest, mode: mode === 'bypassPermissions' ? 'default' : mode } });
      return uuid;
    },

    // المستخدم بدا يكتب: نشغّل العملية من هسه حتى ما ينتظر بعد الإرسال
    async warm(projectId, chatId) {
      const chat = await get(projectId, chatId);
      used.set(chatId, now());
      await makeRoom(chat);
      await chat.start();
      chat.refreshStatus();
    },

    async rename(projectId, chatId, title) {
      const clean = typeof title === 'string' ? title.trim() : '';
      if (!clean || clean.length > 120) throw fail('INVALID_INPUT', tr('العنوان لازم يكون من 1 إلى 120 حرف', 'The title must be 1 to 120 characters'));
      const chat = await get(projectId, chatId);
      if (!chat.exists) throw fail('NOT_READY', tr('أرسل أول رسالة قبل ما تغيّر العنوان', 'Send the first message before you change the title'));
      const sdk = await loadSdk();
      await sdk.renameSession(chatId, clean, { dir: chat.project.path });
      chat.set({ title: clean });
    },

    async remove(projectId, chatId) {
      const chat = await get(projectId, chatId);
      if (chat.busy) throw fail('NOT_READY', tr('وقّف الـ Agent قبل ما تحذف المحادثة', 'Stop the agent before you delete the chat'));
      await chat.close();
      open.delete(chatId);
      used.delete(chatId);
      unread.delete(chatId);
      if (chat.exists) {
        const sdk = await loadSdk();
        await sdk.deleteSession(chatId, { dir: chat.project.path });
      }
      await copies.tidy(chatId);
      hub.publish('app', { op: 'chats', projectId });
    },

    // محادثة جديدة بنفس الكلام، والأصلية تبقى مثل ما هي. before: رسالة من المستخدم، والنسخة توقف قبلها
    // حتى يكتبها بشكل ثاني. null: هي أول رسالة، فما في شي ينسخ
    async fork(projectId, chatId, before) {
      const chat = await get(projectId, chatId);
      if (!chat.exists) throw fail('NOT_READY', tr('المحادثة بعدها فاضية', 'The chat is still empty'));
      const sdk = await loadSdk();
      const dir = chat.project.path;
      let upToMessageId;
      if (before) {
        const entries = await sdk.getSessionMessages(chatId, { dir });
        const at = entries.findIndex((e) => e.uuid === before);
        if (at === -1) throw fail('INVALID_INPUT', tr('هاي الرسالة بعدها ما انحفظت بالمحادثة', "This message hasn't been saved in the chat yet"));
        if (at === 0) return null;
        upToMessageId = entries[at - 1].uuid;
      }
      const { sessionId } = await sdk.forkSession(chatId, { dir, ...(chat.state.title && { title: tr(`${chat.state.title} (نسخة)`, `${chat.state.title} (copy)`) }), ...(upToMessageId && { upToMessageId }) });
      const copy = copies.ofSession(chatId);
      if (copy) copies.attach(copy, sessionId); // نفس الملفات
      hub.publish('app', { op: 'chats', projectId });
      return sessionId;
    },

    seen(chatId) {
      if (!unread.delete(chatId)) return;
      const chat = open.get(chatId);
      if (chat) hub.publish('app', { op: 'chat', chat: summary(chat) });
    },

    // المحادثات الشغالة أو اللي تنتظر، بكل المشاريع (للعلامات بالقائمة الجانبية)
    active: () => [...open.values()].filter((c) => !isTeamSession(c.id) && (c.state.status !== 'idle' || unread.has(c.id) || c.state.error)).map(summary),

    makeRoom,
    isBusy: (id) => open.get(id)?.busy === true,
    opened: () => [...open.values()],
    close: (id) => open.get(id)?.close(),
    trustFor,
    addRules,

    async closeProject(projectId) {
      const list = [...open.values()].filter((c) => c.project.id === projectId);
      await Promise.all(list.map((c) => c.close()));
      for (const c of list) open.delete(c.id);
    },

    closeAll: () => Promise.all([...open.values()].map((c) => c.close())),

    kill() {
      for (const c of open.values()) c.kill();
    },
  };
}

module.exports = { createChats, chatTopic, ID_PATTERN };
