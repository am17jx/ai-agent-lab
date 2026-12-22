// «codex app-server» وهمي للاختبارات: عملية حقيقية تتكلم نفس البروتوكول، بدون إنترنت ولا حساب.
// التشغيل: node fakeCodex.js <مجلد الحالة> app-server. تصرفه يتبع نص الرسالة:
//   run: <أمر>   يطلب موافقة ويرجع ناتج      away: <أمر>  نفسه بس بمجلد برا المشروع      read: <أمر>  يشتغل بدون موافقة
//   edit: <ملف>=<نص>  يطلب موافقة ويكتب     tool: <اسم> <json>  ينادي أداة من أدوات البرنامج
//   wait  يبقى شغال لحد توقيف أو رسالة       fail: <نص>  الجولة تفشل          غيرها: يرجع نفس الكلام
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const home = process.argv[2];
const file = path.join(home, 'threads.json');
const threads = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {});
const saveThreads = (all) => fs.writeFileSync(file, JSON.stringify(all));
const out = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const asks = new Map();
let count = 0;
let asked = 0;
let turn = null;

const notify = (method, params) => out({ method, params: { threadId: turn?.threadId, turnId: turn?.id, ...params } });
// الجولة خلصت أو توقفت قبل الجواب: الجواب المتأخر ينهمل، مثل Codex الحقيقي
const ask = (method, params) => new Promise((resolve) => {
  const mine = turn;
  asks.set(--asked, (result) => turn === mine && resolve(result));
  out({ id: asked, method, params: { threadId: turn.threadId, turnId: turn.id, ...params } });
});
const newId = (kind) => `${kind}_${process.pid}_${++count}`;

const item = (type, fields) => ({ type, id: newId('item'), ...fields });
const started = (i) => notify('item/started', { item: i });
const completed = (i) => notify('item/completed', { item: i });

function say(text) {
  const i = item('agentMessage', { text: '' });
  started(i);
  notify('item/agentMessage/delta', { itemId: i.id, delta: text });
  completed({ ...i, text });
}

function end(status, error = null) {
  notify('thread/tokenUsage/updated', { tokenUsage: { last: { inputTokens: 100, cachedInputTokens: 60, outputTokens: 10, totalTokens: 110 }, modelContextWindow: 1000 } });
  notify('account/rateLimits/updated', { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 1440, resetsAt: 2_000_000_000 }, secondary: null } });
  notify('turn/completed', { turn: { id: turn.id, status, error, durationMs: 5 } });
  turn = null;
}

async function work(text, params) {
  const [, verb, rest = ''] = /^(run|away|read|edit|tool|fail|wait)(?:: ?([\s\S]*))?$/.exec(text) ?? [];
  if (verb === 'wait') return;
  if (verb === 'fail') return end('failed', { message: rest });
  if (verb === 'run' || verb === 'away' || verb === 'read') {
    const i = item('commandExecution', { command: `/bin/zsh -lc '${rest}'`, cwd: params.cwd ?? '/', status: 'inProgress', commandActions: [{ type: 'unknown', command: rest }] });
    started(i);
    const { decision } = verb === 'read' ? { decision: 'accept' } : await ask('item/commandExecution/requestApproval', { itemId: i.id, command: i.command, cwd: verb === 'away' ? path.parse(home).root : threads()[turn.threadId].cwd, reason: 'needs to write' });
    if (decision === 'cancel') return end('interrupted');
    completed(decision === 'accept' ? { ...i, status: 'completed', exitCode: 0, aggregatedOutput: `ran ${rest}` } : { ...i, status: 'declined' });
    say(`command ${decision}`);
  } else if (verb === 'edit') {
    const at = rest.indexOf('=');
    const target = path.resolve(threads()[turn.threadId].cwd, rest.slice(0, at));
    const i = item('fileChange', { status: 'inProgress', changes: [{ path: target, kind: { type: 'add' }, diff: rest.slice(at + 1) }] });
    started(i);
    const { decision } = await ask('item/fileChange/requestApproval', { itemId: i.id });
    if (decision === 'accept') fs.writeFileSync(target, rest.slice(at + 1));
    completed({ ...i, status: decision === 'accept' ? 'completed' : 'declined' });
    say(`edit ${decision}`);
  } else if (verb === 'tool') {
    const [, tool, json] = /^(\S+) ?([\s\S]*)$/.exec(rest);
    const i = item('dynamicToolCall', { tool, arguments: JSON.parse(json || '{}'), status: 'inProgress' });
    started(i);
    const result = await ask('item/tool/call', { callId: i.id, tool, arguments: i.arguments });
    completed({ ...i, status: 'completed', ...result });
    say(result.contentItems.map((c) => c.text).join(''));
  } else say(`echo ${text}`);
  if (turn) end('completed');
}

const model = (id, more) => ({ id, model: id, displayName: id.toUpperCase(), description: `about ${id}`, hidden: false, isDefault: false, supportedReasoningEfforts: ['minimal', 'low', 'high'].map((reasoningEffort) => ({ reasoningEffort, description: '' })), defaultReasoningEffort: 'low', ...more });

const methods = {
  initialize: () => ({ userAgent: 'fake' }),
  'account/read': () => (fs.existsSync(path.join(home, 'signed-out')) ? { account: null, requiresOpenaiAuth: true } : { account: { type: 'chatgpt', planType: 'plus' }, requiresOpenaiAuth: true }),
  'account/rateLimits/read': () => ({ rateLimits: { primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 2_000_000_000 }, secondary: { usedPercent: 7, windowDurationMins: 10080, resetsAt: null } } }),
  'model/list': () => ({ data: [model('gpt-small'), model('gpt-main', { isDefault: true }), model('gpt-secret', { hidden: true })] }),
  'config/read': () => ({ config: { mcp_servers: { mail: {} } } }),
  'thread/start'({ cwd, dynamicTools }) {
    const id = newId('thread');
    saveThreads({ ...threads(), [id]: { cwd, tools: dynamicTools.map((t) => t.name) } });
    return { thread: { id } };
  },
  'thread/resume'({ threadId }) {
    if (!threads()[threadId]) throw new Error(`no thread ${threadId}`);
    return { thread: { id: threadId } };
  },
  'thread/fork'({ threadId }) {
    const id = newId('fork');
    saveThreads({ ...threads(), [id]: threads()[threadId] });
    return { thread: { id } };
  },
  'thread/delete'({ threadId }) {
    const { [threadId]: gone, ...rest } = threads();
    saveThreads(rest);
    return {};
  },
  'thread/compact/start'({ threadId }) {
    turn = { id: newId('turn'), threadId };
    setImmediate(() => {
      const i = item('contextCompaction', {});
      started(i);
      completed(i);
      end('completed');
    });
    return {};
  },
  'turn/start'(params) {
    turn = { id: newId('turn'), threadId: params.threadId };
    const { id } = turn;
    setImmediate(() => {
      notify('turn/started', { turn: { id } });
      work(params.input[0].text ?? '', params);
    });
    return { turn: { id } };
  },
  'turn/steer'({ input, expectedTurnId }) {
    if (turn?.id !== expectedTurnId) throw new Error('no active turn to steer');
    // الجواب ونهاية الجولة يوصلون بدفعة وحدة: أصعب حالة على البرنامج
    process.stdout.cork();
    setImmediate(() => {
      if (!asks.size) { // وإلا ينتظر جواب موافقة
        say(`steered ${input[0].text}`);
        end('completed');
      }
      process.stdout.uncork();
    });
    return { turnId: turn.id };
  },
  'turn/interrupt'() {
    setImmediate(() => turn && end('interrupted'));
    return {};
  },
};

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method) fs.appendFileSync(path.join(home, 'log.jsonl'), `${line}\n`);
  if (!m.method) {
    const resolve = asks.get(m.id);
    asks.delete(m.id);
    return resolve?.(m.result ?? { decision: 'decline', contentItems: [{ text: m.error.message }] });
  }
  if (m.id === undefined) return undefined;
  try {
    return out({ id: m.id, result: methods[m.method](m.params) });
  } catch (err) {
    return out({ id: m.id, error: { code: -32600, message: err.message } });
  }
}).on('close', () => process.exit(0));
