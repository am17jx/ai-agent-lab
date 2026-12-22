// Codex كمحرك ثاني جنب Claude. نلف الـ SDK بنسخة تعرف الاثنين: الموديل اللي يبدي بـ codex: يشتغل بـ Codex، والباقي مثل ما هو.
// كلام جلسات Codex ينحفظ عندنا بنفس صيغة ملفات Claude (.agent-lab/codex/<المجلد>/<الجلسة>.jsonl)، فالتاريخ والصرف ينقرون بنفس الكود
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CodexQuery } = require('./codexQuery');
const { connect: open } = require('./codexRpc');
const { fail } = require('./errors');
const { tr } = require('./language');
const { folderName } = require('./ledger');
const { folderKey } = require('./projects');
const { childEnv, EFFORTS, CODEX, isCodex } = require('./sdk');
const { readJson, writeJson } = require('./store');
const { str } = require('./toolView');

const INFO_LIMIT = 15_000;

// ---- الجلسات بالقرص: <id>.json معلوماتها، و <id>.jsonl كلامها ----
function createSessions(base) {
  let index; // رقم الجلسة ← { file, info }

  function all() {
    if (index) return index;
    index = new Map();
    const dirs = fs.existsSync(base) ? fs.readdirSync(base, { withFileTypes: true }) : [];
    for (const dir of dirs.filter((d) => d.isDirectory())) {
      for (const name of fs.readdirSync(path.join(base, dir.name)).filter((n) => /^[\w-]+\.json$/.test(n))) {
        const file = path.join(base, dir.name, name.slice(0, -5));
        const info = readJson(`${file}.json`, null);
        if (info?.id && info.cwd) index.set(info.id, { file, info });
      }
    }
    return index;
  }

  function create(id, cwd, info = {}) {
    const name = folderName(cwd);
    const folder = name.length > 200 ? `${name.slice(0, 200)}-${crypto.createHash('sha1').update(cwd).digest('hex').slice(0, 8)}` : name;
    const entry = { file: path.join(base, folder, id), info: { id, cwd, ...info } };
    fs.mkdirSync(path.dirname(entry.file), { recursive: true });
    all().set(id, entry);
    return entry;
  }

  const write = ({ file, info }) => writeJson(`${file}.json`, info);

  return {
    get: (id) => all().get(id)?.info,
    list: () => [...all().values()].map(({ file, info }) => ({ ...info, at: fs.statSync(`${file}.jsonl`, { throwIfNoEntry: false })?.mtimeMs ?? 0 })),
    save(id, cwd, changes) {
      const entry = all().get(id) ?? create(id, cwd);
      Object.assign(entry.info, changes);
      write(entry);
    },
    append(id, cwd, message) {
      const { file } = all().get(id) ?? create(id, cwd);
      // cwd و entrypoint: يقراهم حساب الصرف (ledger.js)
      fs.appendFileSync(`${file}.jsonl`, `${JSON.stringify({ sessionId: id, cwd, entrypoint: 'sdk-ts', timestamp: new Date().toISOString(), ...message })}\n`);
    },
    read(id) {
      const entry = all().get(id);
      if (!entry || !fs.existsSync(`${entry.file}.jsonl`)) return [];
      return fs.readFileSync(`${entry.file}.jsonl`, 'utf8').split('\n').flatMap((line) => {
        try {
          return line ? [JSON.parse(line)] : [];
        } catch {
          return []; // سطر انقطع بنصه
        }
      });
    },
    copy(from, id, entries, changes) {
      const old = all().get(from).info;
      const entry = create(id, old.cwd, { ...old, ...changes, id });
      fs.writeFileSync(`${entry.file}.jsonl`, entries.map((e) => `${JSON.stringify({ ...e, sessionId: id })}\n`).join(''));
      write(entry);
    },
    remove(id) {
      const { file } = all().get(id);
      for (const end of ['.json', '.jsonl']) fs.rmSync(file + end, { force: true });
      all().delete(id);
    },
  };
}

const cleanModel = (m) => ({
  value: `${CODEX}${m.id}`,
  name: str(m.displayName) || m.id,
  description: str(m.description),
  resolved: m.id,
  older: false,
  efforts: (m.supportedReasoningEfforts ?? []).map((e) => e.reasoningEffort).filter((e) => EFFORTS.includes(e)),
  auto: true,
  engine: 'codex',
});

// loadSdk: Claude SDK. command: ['codex'] أو بديله بالاختبارات. isOn(): المستخدم فعّل الربط؟ إذا لا، ما تنفتح ولا عملية تخص Codex.
// ترجع loadSdk ثانية يستخدمها كل البرنامج
function withCodex(loadSdk, { home, command, env, isOn = () => true }) {
  const sessions = createSessions(path.join(home, 'codex'));
  const specs = new WeakMap(); // أداة أو سيرفر من الـ SDK ← تعريفه الأصلي
  let wrapped;

  // كل اتصال بـ Codex يمر من هنا
  function connect(options) {
    if (!isOn()) throw fail('NOT_READY', tr('ربط Codex مطفي. فعّله من صفحة المشاريع', 'The Codex connection is off. Turn it on from the projects page'));
    return open({ ...options, command });
  }

  const childOf = (extra) => {
    const { CLAUDE_AGENT_SDK_CLIENT_APP, CLAUDE_CODE_ENABLE_TODO_TOOLS, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS, ...rest } = extra ?? childEnv(env);
    return rest;
  };

  // اتصال قصير لشغلة وحدة، بدون جلسة
  async function brief(work, ms = INFO_LIMIT) {
    const rpc = connect({ cwd: os.tmpdir(), env: childOf(), onRequest: () => { throw new Error('not supported'); } });
    let timer;
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(tr('Codex ما جاوب بالوقت', "Codex didn't answer in time"))), ms); });
    try {
      return await Promise.race([rpc.hello().then(() => work(rpc)), late]);
    } finally {
      clearTimeout(timer);
      rpc.close();
    }
  }

  // حالة الربط: off (المستخدم ما فعّله) | ready | missing (مو منصّب) | login (يحتاج تسجيل دخول) | error. ما يصرف من الحساب شي
  async function codexInfo() {
    if (!isOn()) return { state: 'off', models: [] };
    try {
      return await brief(async (rpc) => {
        const { account, requiresOpenaiAuth } = await rpc.call('account/read');
        if (!account && requiresOpenaiAuth) return { state: 'login', models: [] };
        const [{ data }, limits] = await Promise.all([rpc.call('model/list'), rpc.call('account/rateLimits/read').catch(() => null)]);
        const models = data.filter((m) => !m.hidden);
        return {
          state: 'ready',
          plan: str(account?.planType) || (account ? 'API' : ''),
          models: models.map(cleanModel),
          main: models.length ? `${CODEX}${(models.find((m) => m.isDefault) ?? models[0]).id}` : null, // اللي ينصح بيه Codex لهذا الحساب
          limits: limits?.rateLimits ? { engine: 'codex', ...limits.rateLimits } : null,
        };
      });
    } catch (err) {
      return { state: err.code === 'CODEX_MISSING' ? 'missing' : 'error', error: err.message, models: [] };
    }
  }

  const describe = ({ id, cwd, summary, customTitle, model, at }) => ({ sessionId: id, cwd, summary, customTitle, firstPrompt: summary, lastModified: at, codexModel: `${CODEX}${model}` });
  const find = (id) => sessions.list().find((s) => s.id === id);

  function wrap(claude) {
    // الباقي كله (وأي دالة ما نذكرها) من Claude نفسه.
    // نعرّف الدوال ما نكتبها: الـ SDK حزمة ES، والكتابة على كائن مبني فوقها تفشل ببعض نسخ Node
    return Object.defineProperties(Object.create(claude), Object.getOwnPropertyDescriptors({
      codexInfo,

      tool(name, description, schema, handler, ...more) {
        const made = claude.tool(name, description, schema, handler, ...more);
        specs.set(made, { name, description, schema, handler });
        return made;
      },
      createSdkMcpServer(config) {
        const server = claude.createSdkMcpServer(config);
        specs.set(server, (config.tools ?? []).map((t) => specs.get(t)));
        return server;
      },

      query({ prompt, options }) {
        if (!isCodex(options.model)) return claude.query({ prompt, options });
        const id = options.resume ?? options.sessionId;
        return new CodexQuery({
          prompt,
          options,
          model: options.model.slice(CODEX.length),
          connect: (handlers) => connect({ ...handlers, env: childOf(options.env) }),
          session: { id, get: () => sessions.get(id), save: (changes) => sessions.save(id, options.cwd, changes), append: (message) => sessions.append(id, options.cwd, message) },
          specsOf: (server) => specs.get(server),
        });
      },

      async getSessionInfo(id, options) {
        return sessions.get(id) ? describe(find(id)) : claude.getSessionInfo(id, options);
      },
      async getSessionMessages(id, options) {
        return sessions.get(id) ? sessions.read(id).slice(0, options?.limit) : claude.getSessionMessages(id, options);
      },
      async getSubagentMessages(id, ...more) {
        return sessions.get(id) ? [] : claude.getSubagentMessages(id, ...more);
      },
      async listSessions(options = {}) {
        const list = await claude.listSessions(options);
        if (!options.dir) return list;
        const key = folderKey(options.dir);
        return [...list, ...sessions.list().filter((s) => folderKey(s.cwd) === key).map(describe)];
      },
      async renameSession(id, title, options) {
        if (!sessions.get(id)) return claude.renameSession(id, title, options);
        return sessions.save(id, null, { customTitle: title });
      },
      async deleteSession(id, options) {
        const info = sessions.get(id);
        if (!info) return claude.deleteSession(id, options);
        sessions.remove(id);
        // نسخة Codex نفسه. إذا ما قدرنا نوصله (أو الربط مطفي)، المحادثة راحت من عندنا بكل الأحوال
        if (info.threadId) await brief((rpc) => rpc.call('thread/delete', { threadId: info.threadId })).catch(() => {});
        return undefined;
      },
      async forkSession(id, options = {}) {
        const info = sessions.get(id);
        if (!info) return claude.forkSession(id, options);
        const entries = sessions.read(id);
        const until = options.upToMessageId ? entries.findIndex((e) => e.uuid === options.upToMessageId) + 1 : entries.length;
        // Codex يتفرع من بداية جولة. رسالة انرسلت وهو يشتغل ما إلها جولة لوحدها
        const next = entries[until];
        const beforeTurnId = next && info.turns?.[next.uuid];
        if (next && !beforeTurnId) throw fail('NOT_READY', tr('هاي الرسالة انرسلت وCodex يشتغل، فما نكدر نبدي من عندها. اختار رسالة قبلها', "This message was sent while Codex was working, so a copy can't start from it. Pick an earlier one"));
        const { thread } = await brief((rpc) => rpc.call('thread/fork', { threadId: info.threadId, excludeTurns: true, ...(beforeTurnId && { beforeTurnId }) }));
        const sessionId = crypto.randomUUID();
        sessions.copy(id, sessionId, entries.slice(0, until), { threadId: thread.id, customTitle: options.title ?? info.customTitle });
        return { sessionId };
      },
    }));
  }

  return async () => (wrapped ??= wrap(await loadSdk()));
}

module.exports = { withCodex };
