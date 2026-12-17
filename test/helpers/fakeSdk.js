// SDK وهمي للاختبارات: نفس الدوال اللي نستخدمها من @anthropic-ai/claude-agent-sdk، بدون أي عملية ولا إنترنت.
// الاختبار يتحكم بالرسائل الراجعة: sdk.onMessage = (message, q) => q.reply('...')
const crypto = require('crypto');

class FakeQuery {
  constructor(sdk, prompt, options) {
    Object.assign(this, { sdk, options, received: [], replayed: new Set(), calls: [], closed: false, turn: false, out: [] });
    this.sessionId = options.resume ?? options.sessionId;
    this.readInput(prompt);
  }

  async readInput(prompt) {
    for await (const message of prompt) {
      this.received.push(message);
      const info = this.sdk.sessions.get(this.sessionId) ?? { sessionId: this.sessionId, cwd: this.options.cwd, summary: 'عنوان تلقائي', messages: [] };
      info.lastModified = Date.now();
      this.sdk.sessions.set(this.sessionId, info);
      await this.sdk.onMessage?.(message, this);
    }
    this.close(); // نهاية الإدخال: العملية الحقيقية تطلع لوحدها
  }

  // ---- للاختبار: رسائل من الـ SDK ----
  emit(...messages) {
    for (const m of messages) this.out.push({ session_id: this.sessionId, uuid: crypto.randomUUID(), parent_tool_use_id: null, ...m });
    this.wake?.();
  }

  // بداية جولة، بنفس ترتيب العملية الحقيقية. رسالة الفريق (isSynthetic) اللي تبدي جولة ما يرجع عليها replay
  begin(message) {
    if (this.turn) return this.replay(message); // بنص جولة: توصل بين الخطوات
    this.turn = true;
    this.replayed.add(message.uuid);
    this.emit(
      { type: 'system', subtype: 'session_state_changed', state: 'running' },
      { type: 'command_lifecycle', command_uuid: message.uuid, state: 'queued' },
      { type: 'command_lifecycle', command_uuid: message.uuid, state: 'started' },
      { type: 'system', subtype: 'init', model: 'claude-opus-5-5', permissionMode: this.options.permissionMode, mcp_servers: (this.sdk.servers ?? []).map(({ name }) => ({ name, status: 'pending' })) }
    );
    if (!message.isSynthetic) this.emit({ ...message, isReplay: true });
    return undefined;
  }

  // الرسالة انقرت
  replay(message) {
    if (message.isSynthetic && !this.turn) return this.begin(message);
    this.turn = true;
    this.replayed.add(message.uuid);
    this.emit({ ...message, isReplay: true });
    return undefined;
  }

  text(text, extra) {
    this.emit({ type: 'assistant', message: { id: `msg_${crypto.randomUUID()}`, role: 'assistant', content: [{ type: 'text', text }] }, ...extra });
  }

  tool(id, name, input, extra) {
    this.emit({ type: 'assistant', message: { id: `msg_${id}`, role: 'assistant', content: [{ type: 'tool_use', id, name, input }] }, ...extra });
  }

  toolResult(id, content, { error = false, structured, ...extra } = {}) {
    this.emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error: error }] }, tool_use_result: structured, ...extra });
  }

  result(extra = {}) {
    this.turn = false;
    this.sdk.spent += 0.01;
    this.emit({ type: 'result', subtype: 'success', is_error: false, duration_ms: 5, result: '', total_cost_usd: this.sdk.spent, ...extra });
  }

  // جولة كاملة: الرسالة وصلت، وجواب، ونهاية
  reply(message, text = 'تم') {
    this.begin(message);
    this.text(text);
    this.result({ result: text });
  }

  crash(message = 'Claude Code process exited with code 1') {
    this.error = new Error(message);
    this.wake?.();
  }

  // canUseTool مثل ما يستدعيها الـ SDK
  ask(name, input, opts = {}) {
    const controller = new AbortController();
    const requestId = crypto.randomUUID();
    const promise = this.options.canUseTool(name, input, { signal: controller.signal, toolUseID: opts.toolUseID ?? `toolu_${requestId}`, requestId, ...opts });
    return { promise, requestId, abort: () => controller.abort() };
  }

  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.out.length) yield this.out.shift();
      if (this.closed) return;
      if (this.error) throw this.error;
      await new Promise((resolve) => { this.wake = resolve; });
    }
  }

  // ---- نفس دوال Query ----
  async initializationResult() {
    if (this.sdk.initError) throw this.sdk.initError;
    return {
      commands: [{ name: 'compact', description: 'x', argumentHint: '' }, { name: 'clear', description: 'y', argumentHint: '' }],
      models: [{ value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default', description: 'Opus' }],
      agents: [],
      account: { email: 'x@y.test', subscriptionType: 'Claude Max' },
    };
  }

  call(name, ...args) {
    this.calls.push([name, ...args]);
  }

  async interrupt(options) {
    this.call('interrupt', options);
    const waiting = this.received.map((m) => m.uuid).filter((uuid) => !this.replayed.has(uuid));
    this.emit({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } });
    this.result({ subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_streaming', errors: ['aborted'] });
    return options?.cancelQueued ? { still_queued: [], cancelled: waiting } : { still_queued: waiting };
  }
  async setModel(m) { this.call('setModel', m); }
  async setPermissionMode(m) { this.call('setPermissionMode', m); }
  async applyFlagSettings(s) { this.call('applyFlagSettings', s); }
  async stopTask(id) { this.call('stopTask', id); }
  async getContextUsage() { return { totalTokens: 30000, maxTokens: 200000, percentage: 15, categories: [{ id: 'messages', name: 'Messages', kind: 'used', tokens: 100 }, { id: 'free_space', name: 'Free', kind: 'free', tokens: 5 }] }; }
  async mcpServerStatus() { return this.sdk.servers ?? []; }
  async rewindFiles(uuid, options) {
    this.call('rewindFiles', uuid, options);
    return this.sdk.rewind ?? { canRewind: true, filesChanged: ['a.js'], insertions: 1, deletions: 2 };
  }
  close() {
    this.closed = true;
    this.wake?.();
  }
}

function createFakeSdk() {
  const sdk = {
    queries: [],
    sessions: new Map(), // رقم الجلسة ← معلوماتها ورسائلها المحفوظة
    spent: 0,
    onMessage: null,
    query({ prompt, options }) {
      if (sdk.queryError) throw sdk.queryError;
      const q = new FakeQuery(sdk, prompt, options);
      sdk.queries.push(q);
      return q;
    },
    // الحقيقي ما يرجّع معلومات لجلسة موجودة إذا ما لكى ملخص بيها (noInfo)
    async getSessionInfo(id) { return sdk.sessions.get(id)?.noInfo ? undefined : sdk.sessions.get(id); },
    async getSessionMessages(id) { return sdk.sessions.get(id)?.messages ?? []; },
    async getSubagentMessages(id, agentId) { return sdk.sessions.get(id)?.agents?.[agentId] ?? []; },
    async listSessions({ dir } = {}) { return [...sdk.sessions.values()].filter((s) => !dir || s.cwd === dir).sort((a, b) => b.lastModified - a.lastModified); },
    async renameSession(id, title) { sdk.sessions.get(id).customTitle = title; },
    async deleteSession(id) { sdk.sessions.delete(id); },
    async forkSession(id, options) {
      const sessionId = crypto.randomUUID();
      sdk.sessions.set(sessionId, { ...sdk.sessions.get(id), sessionId, forkOptions: options });
      return { sessionId };
    },
    async resolveSettings() { return { effective: { enabledPlugins: { 'helper@market': true } } }; },
    createSdkMcpServer: (config) => ({ type: 'sdk', ...config }),
    tool: (name, description, schema, handler) => ({ name, description, schema, handler }),
  };
  return sdk;
}

// ينتظر لحد ما يتحقق الشرط، وإلا يفشل برسالة مفهومة
async function until(check, what = 'الشرط', ms = 2000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`ما تحقق بالوقت: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

module.exports = { createFakeSdk, until };
