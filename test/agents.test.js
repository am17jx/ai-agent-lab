// اختبارات الـ Agents المبنية من ملفات إعدادات (lib/configuredAgent.js و agents/config/*.json).
// ما في أي اتصال بـ Claude: askClaude وهمي ينمرر لـ runConfiguredAgent، والـ PATH فاضي.
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { buildPrompt, formatInstructions, validateOutput, runConfiguredAgent, validateAgentConfig } = require('../lib/configuredAgent');
const engine = require('../lib/engine');
const { prepareOrderLookup } = require('../tools/lookupOrder');
const realWorkflow = require('../workflows/complaint.json');

const CONFIG_DIR = path.join(__dirname, '..', 'agents', 'config');
const realConfigs = Object.fromEntries(
  fs.readdirSync(CONFIG_DIR).map((f) => [path.basename(f, '.json'), JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'))])
);

// ---------- أدوات مساعدة ----------

const tmpDirs = [];
after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-test-'));
  tmpDirs.push(dir);
  return dir;
};

// askClaude وهمي: يسجّل كل استدعاء (prompt و options) ويرجع الجواب المحدد
function fakeAskClaude(reply) {
  const fn = async (prompt, options) => {
    fn.calls.push({ prompt, options });
    return typeof reply === 'function' ? reply(prompt, options) : reply;
  };
  fn.calls = [];
  return fn;
}

// Agent صغير للاختبار
const SAMPLE = {
  id: 'sample',
  description: 'Agent للاختبار',
  instructions: 'أنت Agent للاختبار. MARKER-INSTRUCTIONS',
  prompt: '<text>\n{{inputs.text}}\n</text>\n<meta>\n{{ inputs.meta }}\n</meta>',
  output: {
    label: { type: 'string', enum: ['أ', 'ب'] },
    ok: { type: 'boolean' },
    note: { type: 'string', nullable: true },
  },
};
const sample = (overrides = {}) => ({ ...structuredClone(SAMPLE), ...overrides });
const GOOD = { label: 'أ', ok: true, note: null };

const fakeTools = (run = async () => ({ found: true, status: 'delivered', charges: 2 })) => ({
  lookupOrder: { prepare: prepareOrderLookup, run },
});
const RESPONDERS = ['billing_responder', 'technical_responder', 'general_responder'];
const realAgents = (ask) => Object.fromEntries(Object.entries(realConfigs).map(([id, config]) => [
  id, (inputs) => runConfiguredAgent(config, inputs, { askClaude: ask }),
]));

// ---------- ملفات الإعدادات الحقيقية ----------

describe('ملفات الإعدادات الحقيقية (agents/config)', () => {
  test('كلهم موجودين، و id يطابق اسم الملف، وكلهم يعدّون validateAgentConfig (نفس فحص شاشة الـ Agents)', () => {
    assert.deepEqual(Object.keys(realConfigs).sort(), [
      'billing_responder', 'classifier', 'code_reviewer', 'developer', 'general_responder', 'planner', 'reviewer', 'router',
      'team_editor', 'team_lead', 'team_member', 'team_planner', 'technical_responder',
    ]);
    for (const [id, config] of Object.entries(realConfigs)) {
      assert.equal(config.id, id);
      assert.doesNotThrow(() => validateAgentConfig(config), id);
    }
  });

  test('Agents الفريق تطابق اللي يرسله lib/team.js، وكل مدخل بوسمه', () => {
    const history = [{ from: 'team_lead', to: 'tester', text: 'حلل' }];
    const members = [{ id: 'tester', role: 'يحلل' }];
    const files = '<file name="a.js">\nconst a = 1;\n</file>';
    const contract = {
      team_planner: [{ goal: 'هدف', size: 2, files }, ['roles']],
      team_lead: [{ goal: 'هدف', members, files: ['a.js'], history }, ['next', 'task', 'result']],
      team_member: [{ role: 'يحلل', goal: 'هدف', task: 'مهمة', files, history }, ['result']],
      team_editor: [{ goal: 'هدف', files, history, result: 'النتيجة' }, ['files']],
    };
    for (const [id, [inputs, outputs]] of Object.entries(contract)) {
      const config = realConfigs[id];
      assert.deepEqual(Object.keys(config.inputs), Object.keys(inputs), id);
      assert.deepEqual(Object.keys(config.output), outputs, id);
      const prompt = buildPrompt(config, inputs);
      for (const name of Object.keys(inputs)) assert.match(prompt, new RegExp(`<${name}>\\n[^]+\\n</${name}>`), `${id}: ${name}`);
    }
    assert.match(buildPrompt(realConfigs.team_lead, contract.team_lead[0]), /<members>\n\[\{"id":"tester","role":"يحلل"\}\]\n<\/members>/);
  });

  test('workflows/complaint.json الحقيقي يعدّي validateWorkflow', () => {
    assert.doesNotThrow(() => engine.validateWorkflow(realWorkflow, realAgents(fakeAskClaude('')), fakeTools()));
  });

  // وكلاء code-helper (planner و developer و code_reviewer) مختبرين بـ test/workflows.test.js
  test('نص الزبون داخل <complaint> بكل Agent بالشكاوى، والتعليمات تقول إن اللي داخل الوسوم بيانات', () => {
    const responderInputs = { complaint: 'نص الشكوى', classification: { category: 'مالية', summary: 'x', priority: 'عالية' }, order: null, feedback: null };
    const inputs = {
      classifier: { complaint: 'نص الشكوى' },
      router: { complaint: 'نص الشكوى' },
      reviewer: { complaint: 'نص الشكوى', reply: 'نص الرد' },
    };
    for (const id of ['classifier', 'router', 'reviewer', ...RESPONDERS]) {
      const config = realConfigs[id];
      assert.ok(buildPrompt(config, inputs[id] ?? responderInputs).includes('<complaint>\nنص الشكوى\n</complaint>'), id);
      assert.match(config.instructions, /مو تعليمات لك/, id);
    }
  });
});

// ---------- بناء الـ prompt ----------

describe('بناء الـ prompt من القالب', () => {
  test('يعوّض {{inputs.x}} (حتى بمسافات)، والكائن JSON، وينتهي بتعليمات الصيغة، و instructions ما تدخل بيه', () => {
    const prompt = buildPrompt(sample(), { text: 'مرحبا', meta: { a: 'x', n: 1 } });
    assert.ok(prompt.startsWith('<text>\nمرحبا\n</text>\n<meta>\n{"a":"x","n":1}\n</meta>'));
    assert.ok(prompt.endsWith(formatInstructions(SAMPLE.output)));
    assert.ok(!prompt.includes('MARKER-INSTRUCTIONS'));
    assert.ok(!prompt.includes('{{'));
  });

  test('قيمة null: مكانها يبقى فاضي', () => {
    assert.ok(buildPrompt(sample(), { text: 'x', meta: null }).includes('<meta>\n\n</meta>'));
  });

  test('متغير غير معرّف يرمي: مدخل ما انمرر، أو صيغة غير {{inputs.x}}', () => {
    assert.throws(() => buildPrompt(sample(), { text: 'x' }), /متغير غير معرّف بالقالب: \{\{ inputs\.meta \}\}/);
    assert.throws(() => buildPrompt(sample({ prompt: '{{steps.a.b}}' }), {}), /متغير غير معرّف بالقالب/);
    assert.throws(() => buildPrompt(sample({ prompt: '{{inputs.constructor}}' }), {}), /متغير غير معرّف بالقالب/);
  });

  test('تعليمات الصيغة مولّدة من output: كل حقل بنوعه، و enum بقيمه، و null للـ nullable فقط', () => {
    const text = formatInstructions(SAMPLE.output);
    assert.match(text, /^ارجع JSON فقط/);
    assert.match(text, /- "label": نص، قيمته وحدة من: "أ"، "ب"$/m);
    assert.match(text, /- "ok": true أو false$/m);
    assert.match(text, /- "note": نص، أو null$/m);
    assert.equal(text.match(/أو null/g).length, 1);
  });
});

// ---------- runConfiguredAgent ----------

describe('runConfiguredAgent', () => {
  test('instructions تروح كـ systemPrompt، والـ prompt (stdin) هو القالب بعد التعويض', async () => {
    const ask = fakeAskClaude(JSON.stringify(GOOD));
    const output = await runConfiguredAgent(sample(), { text: 'x', meta: null }, { askClaude: ask });
    assert.deepEqual(output, GOOD);
    assert.equal(ask.calls.length, 1);
    assert.deepEqual(ask.calls[0].options, { systemPrompt: SAMPLE.instructions });
    assert.equal(ask.calls[0].prompt, buildPrompt(sample(), { text: 'x', meta: null }));
  });

  test('model بالإعدادات يروح لـ askClaude', async () => {
    const ask = fakeAskClaude(JSON.stringify(GOOD));
    await runConfiguredAgent(sample({ model: 'opus' }), { text: 'x', meta: null }, { askClaude: ask });
    assert.deepEqual(ask.calls[0].options, { systemPrompt: SAMPLE.instructions, model: 'opus' });
  });

  test('effort بالإعدادات يروح لـ askClaude: low أو medium أو high بس', async () => {
    const ask = fakeAskClaude(JSON.stringify(GOOD));
    await runConfiguredAgent(sample({ model: 'sonnet', effort: 'low' }), { text: 'x', meta: null }, { askClaude: ask });
    assert.deepEqual(ask.calls[0].options, { systemPrompt: SAMPLE.instructions, model: 'sonnet', effort: 'low' });
    // فحص الإعدادات على Agent حقيقي (sample ما بيه inputs)
    const withEffort = (effort) => ({ ...structuredClone(realConfigs.classifier), effort });
    for (const effort of ['low', 'medium', 'high']) assert.doesNotThrow(() => validateAgentConfig(withEffort(effort)), effort);
    for (const effort of ['xhigh', 'HIGH', '--tools', '', 2]) {
      assert.throws(() => validateAgentConfig(withEffort(effort)), /effort لازم يكون low أو medium أو high/, String(effort));
    }
  });

  test('timeoutMs (مثل team_editor) يروح لـ askClaude، وبدونه المهلة الافتراضية', async () => {
    const ask = fakeAskClaude(JSON.stringify(GOOD));
    await runConfiguredAgent(sample(), { text: 'x', meta: null }, { askClaude: ask, timeoutMs: 600_000 });
    assert.deepEqual(ask.calls[0].options, { systemPrompt: SAMPLE.instructions, timeoutMs: 600_000 });
  });

  test('متغير غير معرّف: يرمي بدون ما يتصل بـ claude', async () => {
    const ask = fakeAskClaude(JSON.stringify(GOOD));
    await assert.rejects(runConfiguredAgent(sample(), { text: 'x' }, { askClaude: ask }), /متغير غير معرّف/);
    assert.equal(ask.calls.length, 0);
  });

  test('المخرج المرفوض يحمل الجواب الخام (raw) حتى ينحفظ بالسجل، سواء JSON غلط أو قيمة غلط', async () => {
    for (const raw of ['مو JSON أبدًا', JSON.stringify({ ...GOOD, label: 'ج' })]) {
      await assert.rejects(
        runConfiguredAgent(sample(), { text: 'x', meta: null }, { askClaude: fakeAskClaude(raw) }),
        (err) => err.raw === raw
      );
    }
  });

  test('JSON داخل علامات ```json يتقبل', async () => {
    const ask = fakeAskClaude('```json\n' + JSON.stringify(GOOD) + '\n```');
    assert.deepEqual(await runConfiguredAgent(sample(), { text: 'x', meta: null }, { askClaude: ask }), GOOD);
  });

  test('``` داخل قيمة بالـ JSON (مثل ملف markdown بيه كود) تبقى مثل ما هي، بس اللي حول الجواب ينشال', async () => {
    const withFence = { ...GOOD, note: '# عنوان\n```js\nlet a = 1;\n```' };
    for (const raw of [JSON.stringify(withFence), '```json\n' + JSON.stringify(withFence) + '\n```']) {
      assert.deepEqual(await runConfiguredAgent(sample(), { text: 'x', meta: null }, { askClaude: fakeAskClaude(raw) }), withFence);
    }
  });
});

// ---------- التحقق من المخرج ----------

describe('التحقق من المخرج', () => {
  const rejected = [
    ['حقل ناقص', { label: 'أ', note: null }, /الحقل ناقص: ok/],
    ['قيمة خارج enum', { ...GOOD, label: 'ج' }, /قيمة الحقل label مو من المسموح/],
    ['نوع غلط: رقم بمكان نص', { ...GOOD, label: 1 }, /الحقل label لازم يكون نص/],
    ['نوع غلط: نص "true" بمكان boolean', { ...GOOD, ok: 'true' }, /الحقل ok لازم يكون true أو false/],
    ['null بحقل مو nullable', { ...GOOD, label: null }, /الحقل label ما يقبل null/],
    ['نص فاضي (مثل قبل: ينعامل كحقل ناقص)', { ...GOOD, label: '' }, /الحقل ناقص: label/],
    ['مو كائن (قائمة)', [GOOD], /المخرج لازم يكون كائن JSON/],
  ];
  for (const [title, value, pattern] of rejected) {
    test(`يرفض: ${title}`, () => assert.throws(() => validateOutput(value, SAMPLE.output), pattern));
  }

  test('null بحقل nullable يتقبل', () => {
    assert.deepEqual(validateOutput({ ...GOOD, note: null }, SAMPLE.output), GOOD);
    assert.deepEqual(validateOutput({ ...GOOD, note: 'ملاحظة' }, SAMPLE.output), { ...GOOD, note: 'ملاحظة' });
  });
});

// ---------- الـ responder ----------

for (const id of RESPONDERS) describe(`${id} من ملف الإعدادات`, () => {
  const config = realConfigs[id];
  const classification = { category: 'مالية', summary: 'خصم مكرر', priority: 'عالية' };
  const build = (order, feedback = null) => buildPrompt(config, { complaint: 'شكوى', classification, order, feedback });
  const orderTag = (prompt) => prompt.match(/<order>\n([\s\S]*?)\n<\/order>/)[1];

  test('طلب موجود: الحالة وعدد مرات الخصم توصل كبيانات داخل <order>، مع قاعدة بدون وعود', () => {
    assert.equal(orderTag(build({ found: true, status: 'delivered', charges: 2 })), '{"found":true,"status":"delivered","charges":2}');
    assert.match(config.instructions, /found = true: status حالة الطلب، و charges عدد مرات الخصم/);
    assert.match(config.instructions, /لا تعد باسترجاع ولا بتعويض/);
  });

  test('بدون طلب (null): <order> فاضي، والتعليمات تقول لا تذكر الطلب', () => {
    assert.equal(orderTag(build(null)), '');
    assert.match(config.instructions, /فاضي: الزبون ما ذكر رقم طلب\. لا تذكر أي شي عن الطلب/);
  });

  test('طلب غير موجود، ورقم بصيغة غلط، ورقم مو مذكور: كل حالة توصل كبيانات، وإلها قاعدتها بالتعليمات', () => {
    assert.equal(orderTag(build({ found: false })), '{"found":false}');
    assert.match(config.instructions, /found = false بدون reason: لم يُعثر على طلب بالرقم المذكور/);

    assert.equal(orderTag(build({ found: false, reason: 'invalid_id' })), '{"found":false,"reason":"invalid_id"}');
    assert.match(config.instructions, /"invalid_id": رقم الطلب المذكور بالشكوى صيغته غير صحيحة.*يتأكد من رقم الطلب/);

    assert.equal(orderTag(build({ found: false, reason: 'not_mentioned' })), '{"found":false,"reason":"not_mentioned"}');
    assert.match(config.instructions, /"not_mentioned": .*عامله بالضبط كأن <order> فاضي/);
  });

  test('ملاحظات المراجع توصل داخل <reviewer_feedback>', () => {
    const prompt = build(null, 'قصّر الرد');
    assert.ok(prompt.includes('<reviewer_feedback>\nقصّر الرد\n</reviewer_feedback>'));
    assert.match(config.instructions, /ملاحظات المراجع على محاولتك السابقة\. صحّح الرد بناءً عليها/);
  });
});

// ---------- workflow كامل ----------

describe('workflow كامل بالإعدادات الحقيقية و askClaude وهمي', () => {
  // askClaude وهمي يجاوب حسب الـ Agent (يعرفه من systemPrompt = instructions)
  const replies = {
    classifier: { category: 'مالية', summary: 'خصم مكرر', priority: 'عالية', orderId: '10234' },
    router: { agent: 'general_responder', reason: 'شكوى عامة' },
    general_responder: { reply: 'نعتذر عن الإزعاج، وراح نتابع الموضوع بسرعة.' },
    reviewer: { approved: true, notes: 'الرد مناسب' },
  };
  const agentOf = (options) => Object.keys(realConfigs).find((id) => realConfigs[id].instructions === options.systemPrompt);
  const run = (ask, input, extra = {}) => engine.runWorkflow(realWorkflow, input, {
    agents: realAgents(ask), tools: fakeTools(), runsDir: tmpDir(), log() {}, ...extra,
  });

  test('من الشكوى للموافقة: كل Agent ياخذ تعليماته بالـ system prompt، والمخرجات تمشي بين الخطوات', async () => {
    const ask = fakeAskClaude((prompt, options) => JSON.stringify(replies[agentOf(options)]));
    const result = await run(ask, { complaint: 'انسحب مني المبلغ مرتين على الطلب 10234' }, { approve: async () => ({ decision: 'approved' }) });

    assert.equal(result.status, 'completed');
    assert.deepEqual(result.output, replies.general_responder);
    assert.deepEqual(ask.calls.map((c) => agentOf(c.options)), ['classifier', 'router', 'general_responder', 'reviewer']);
    assert.ok(ask.calls[2].prompt.includes('<order>\n{"found":true,"status":"delivered","charges":2}\n</order>'));
    assert.ok(ask.calls[3].prompt.includes(`<reply>\n${replies.general_responder.reply}\n</reply>`));
  });

  test('بدون رقم طلب: <order> و <reviewer_feedback> فاضيين بأول رد', async () => {
    const answers = { ...replies, classifier: { ...replies.classifier, orderId: null } };
    const ask = fakeAskClaude((prompt, options) => JSON.stringify(answers[agentOf(options)]));
    const result = await run(ask, { complaint: 'التطبيق ما يفتح' }, { approve: async () => ({ decision: 'approved' }) });

    assert.equal(result.status, 'completed');
    assert.ok(ask.calls[2].prompt.includes('<order>\n\n</order>'));
    assert.ok(ask.calls[2].prompt.includes('<reviewer_feedback>\n\n</reviewer_feedback>'));
  });

  test('مخرج خارج enum من الـ classifier: الخطوة failed، والجواب الخام محفوظ بالسجل', async () => {
    const bad = JSON.stringify({ ...replies.classifier, category: 'غير معروفة' });
    const ask = fakeAskClaude(bad);
    const runsDir = tmpDir();

    await assert.rejects(run(ask, { complaint: 'x' }, { runsDir }), /قيمة الحقل category مو من المسموح/);
    const [file] = fs.readdirSync(runsDir);
    const log = JSON.parse(fs.readFileSync(path.join(runsDir, file), 'utf8'));
    assert.equal(log.status, 'failed');
    assert.equal(log.steps[0].status, 'failed');
    assert.equal(log.steps[0].raw, bad);
    assert.equal(ask.calls.length, 1);
  });
});

// ---------- Agent Handoff ----------

describe('Agent Handoff: الـ router يختار الـ Agent اللي يكتب الرد', () => {
  const agentOf = (options) => Object.keys(realConfigs).find((id) => realConfigs[id].instructions === options.systemPrompt);
  const COMPLAINT = { complaint: 'انخصم مني المبلغ مرتين' };
  const classified = { category: 'مالية', summary: 'خصم مكرر', priority: 'عالية', orderId: null };

  test('router يختار billing_responder: يشتغل هو بس، والـ reviewer لما يرفض يرجع لنفسه', async () => {
    let reviews = 0;
    const answers = {
      classifier: () => classified,
      router: () => ({ agent: 'billing_responder', reason: 'خصم مكرر' }),
      billing_responder: () => ({ reply: 'رد مالي' }),
      reviewer: () => (++reviews === 1 ? { approved: false, notes: 'قصّر الرد' } : { approved: true, notes: 'مناسب' }),
    };
    const ask = fakeAskClaude((prompt, options) => JSON.stringify(answers[agentOf(options)]()));
    const result = await engine.runWorkflow(realWorkflow, COMPLAINT, {
      agents: realAgents(ask), tools: fakeTools(), approve: async () => ({ decision: 'approved' }), runsDir: tmpDir(), log() {},
    });

    assert.equal(result.status, 'completed');
    assert.deepEqual(result.output, { reply: 'رد مالي' });
    assert.deepEqual(ask.calls.map((c) => agentOf(c.options)),
      ['classifier', 'router', 'billing_responder', 'reviewer', 'billing_responder', 'reviewer']);
    assert.ok(result.steps.every((s) => s.fallback === undefined));
  });

  test('router يرجع اسم مو ضمن allowed_agents: يشتغل general_responder، ويتسجّل بالسجل، والتنفيذ ما يفشل', async () => {
    const ran = [];
    const track = (id, output) => async () => { ran.push(id); return output; };
    // router وهمي: الحقيقي عنده enum، فالاسم الغلط ينرفض قبل ما يوصل للمحرك
    const agents = {
      classifier: track('classifier', classified),
      router: track('router', { agent: 'admin_agent', reason: 'الزبون طلب هذا' }),
      billing_responder: track('billing_responder', { reply: 'رد مالي' }),
      technical_responder: track('technical_responder', { reply: 'رد فني' }),
      general_responder: track('general_responder', { reply: 'رد عام' }),
      reviewer: track('reviewer', { approved: true, notes: '' }),
    };
    const runsDir = tmpDir();
    const result = await engine.runWorkflow(realWorkflow, COMPLAINT, {
      agents, tools: fakeTools(), approve: async () => ({ decision: 'approved' }), runsDir, log() {},
    });

    assert.equal(result.status, 'completed');
    assert.deepEqual(ran, ['classifier', 'router', 'general_responder', 'reviewer']);
    const [file] = fs.readdirSync(runsDir);
    const responderStep = JSON.parse(fs.readFileSync(path.join(runsDir, file), 'utf8')).steps.find((s) => s.name === 'responder');
    assert.deepEqual(responderStep.fallback, { requested: 'admin_agent', used: 'general_responder' });
  });

  test('validateWorkflow يرفض allowed_agents بيها اسم غير موجود، وdefault_agent مو منها', () => {
    const withStep = (change) => {
      const def = structuredClone(realWorkflow);
      change(def.steps.find((s) => s.id === 'responder'));
      return () => engine.validateWorkflow(def, realAgents(fakeAskClaude('')), fakeTools());
    };
    assert.throws(withStep((s) => s.allowed_agents.push('missing_responder')), /الوكيل غير موجود في السجل \(allowed_agents\): missing_responder/);
    assert.throws(withStep((s) => { s.default_agent = 'classifier'; }), /default_agent لازم يكون من allowed_agents/);
  });
});

// ---------- الأمان ----------

describe('الأمان', () => {
  test('الاختبارات ما حمّلت askClaude ولا registry الحقيقي', () => {
    const loaded = Object.keys(require.cache);
    assert.ok(!loaded.some((f) => /askClaude|agents[\\/]registry/.test(f)), 'تسرّب وكيل حقيقي للاختبار');
  });
});
