// اختبارات تعدد الـ workflows: ملفات workflows/، ومدخلات التشغيل حسب inputs، و code-helper كامل.
// ما في أي اتصال بـ Claude: askClaude وهمي، والـ PATH فاضي.
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const engine = require('../lib/engine');
const { WORKFLOWS_DIR, loadWorkflow, listWorkflows } = require('../lib/workflows');
const { buildPrompt, runConfiguredAgent } = require('../lib/configuredAgent');

const CONFIG_DIR = path.join(__dirname, '..', 'agents', 'config');
const configs = Object.fromEntries(
  fs.readdirSync(CONFIG_DIR).map((f) => [path.basename(f, '.json'), JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, f), 'utf8'))])
);
const codeHelper = loadWorkflow('code-helper');

// ---------- أدوات مساعدة ----------

const tmpDirs = [];
after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'workflows-test-'));
  tmpDirs.push(dir);
  return dir;
};

// askClaude وهمي: يعرف الـ Agent من systemPrompt (= instructions)، ويجاوب بالدالة المحددة له
function fakeAskClaude(answers) {
  const agentOf = (options) => Object.keys(configs).find((id) => configs[id].instructions === options.systemPrompt);
  const counts = {};
  const fn = async (prompt, options) => {
    const agent = agentOf(options);
    counts[agent] = (counts[agent] ?? 0) + 1;
    fn.calls.push({ agent, prompt });
    return JSON.stringify(answers[agent](counts[agent]));
  };
  fn.calls = [];
  return fn;
}
const agentsWith = (ask) => Object.fromEntries(Object.entries(configs).map(([id, config]) => [
  id, (inputs) => runConfiguredAgent(config, inputs, { askClaude: ask }),
]));

const CODE = 'const toLatin = (s) => s.replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 1632);';
const answers = {
  planner: () => ({ plan: '1. مرّ على كل حرف\n2. حوّل الرقم العربي' }),
  developer: () => ({ code: CODE, explanation: 'يبدّل كل رقم عربي بالإنجليزي' }),
  // يرفض أول مرة، فالـ developer يرجع بالملاحظات
  code_reviewer: (n) => (n === 1 ? { approved: false, notes: 'سمِّ الدالة باسم أوضح' } : { approved: true, notes: 'تمام' }),
};
const INPUTS = { problem: 'دالة تحوّل الأرقام العربية لإنجليزية', language: 'JavaScript' };

// ---------- ملفات workflows/ ----------

describe('ملفات workflows/', () => {
  // السجلات الحقيقية: workflow يستخدم Agent أو أداة مو موجودة ينكشف هنا
  const realAgents = require('../agents/registry').loadAgents();
  const realTools = require('../tools/registry').tools;
  const files = fs.readdirSync(WORKFLOWS_DIR).filter((f) => f.endsWith('.json'));

  test('الـ workflows الموجودة', () => {
    assert.deepEqual(files.sort(), ['code-helper.json', 'complaint.json']);
  });

  for (const file of files) {
    test(`${file}: بياناته كاملة، ويعدّي validateWorkflow بالـ agents والأدوات الحقيقية`, () => {
      const def = loadWorkflow(path.basename(file, '.json')); // id = اسم الملف، و name و description و inputs موجودين
      assert.doesNotThrow(() => engine.validateWorkflow(def, realAgents, realTools));
    });
  }

  test('listWorkflows يرجعهم كلهم', () => {
    assert.deepEqual(listWorkflows().map((w) => w.id), ['code-helper', 'complaint']);
  });

  test('بيانات ناقصة أو id ما يطابق اسم الملف: خطأ واضح', () => {
    const dir = tmpDir();
    const write = (name, def) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(def));
    const base = { id: 'x', name: 'x', description: 'x', inputs: {}, steps: [] };
    write('x', { ...base, description: '' });
    assert.throws(() => loadWorkflow('x', dir), /description مطلوب/);
    write('x', { ...base, id: 'y' });
    assert.throws(() => loadWorkflow('x', dir), /id لازم يكون "x"/);
    write('x', { ...base, inputs: undefined });
    assert.throws(() => loadWorkflow('x', dir), /inputs مطلوب/);
  });

  test('workflow غير موجود، أو id مثل ../x: WORKFLOW_NOT_FOUND', () => {
    for (const id of ['nope', '../package', 'a/b', '']) {
      assert.throws(() => loadWorkflow(id), (err) => err.code === 'WORKFLOW_NOT_FOUND', id);
    }
  });
});

// ---------- inputs بتعريف الـ workflow ----------

describe('validateWorkflow يفحص inputs', () => {
  const agents = { a: async () => ({}) };
  const def = (inputs, stepInputs = { text: '{{input.text}}' }) => ({
    name: 't', inputs, steps: [{ id: 'a', agent: 'a', inputs: stepInputs }],
  });
  const text = { label: 'النص', type: 'text', required: true };

  test('تعريف صحيح يعدّي', () => {
    assert.doesNotThrow(() => engine.validateWorkflow(def({ text }), agents));
  });

  test('type غير معروف، أو select بدون options، أو بدون label', () => {
    assert.throws(() => engine.validateWorkflow(def({ text: { ...text, type: 'number' } }), agents), /type غير معروف/);
    assert.throws(() => engine.validateWorkflow(def({ text: { ...text, type: 'select' } }), agents), /select لازم يكون بيه options/);
    assert.throws(() => engine.validateWorkflow(def({ text: { ...text, label: '' } }), agents), /label مطلوب/);
  });

  test('خطوة تستخدم {{input.x}} مو معرّف', () => {
    assert.throws(() => engine.validateWorkflow(def({ text }, { text: '{{input.txet}}' }), agents), /مدخل مو معرّف بـ inputs: txet/);
  });

  test('مدخل اختياري بدون ? يفشل، ومعه يعدّي', () => {
    const optional = { ...text, required: false };
    assert.throws(() => engine.validateWorkflow(def({ text: optional }), agents), /اختياري، فلازم ينكتب \{\{input\.text\?\}\}/);
    assert.doesNotThrow(() => engine.validateWorkflow(def({ text: optional }, { text: '{{input.text?}}' }), agents));
  });
});

// ---------- مدخلات التشغيل ----------

describe('مدخلات التشغيل حسب inputs', () => {
  // المدخل الغلط يُرفض قبل أي Agent وقبل ما ينحفظ أي سجل
  async function rejects(inputs, message) {
    const ask = fakeAskClaude(answers);
    const runsDir = tmpDir();
    await assert.rejects(
      engine.runWorkflow(codeHelper, inputs, { agents: agentsWith(ask), runsDir, log() {} }),
      (err) => err.code === 'INVALID_INPUT' && message.test(err.message)
    );
    assert.equal(ask.calls.length, 0);
    assert.deepEqual(fs.readdirSync(runsDir), []);
  }

  test('حقل مطلوب ناقص (أو فاضي)', async () => {
    await rejects({ language: 'Python' }, /الحقل مطلوب: المشكلة \(problem\)/);
    await rejects({ problem: '   ', language: 'Python' }, /الحقل مطلوب: المشكلة/);
  });

  test('قيمة select مو من الخيارات', async () => {
    await rejects({ ...INPUTS, language: 'Rust' }, /قيمة غير مسموحة للحقل اللغة \(language\): "Rust"/);
  });

  test('حقل غير معرّف', async () => {
    await rejects({ ...INPUTS, secret: 'x' }, /حقل غير معرّف: secret/);
  });

  test('المدخلات مو كائن، أو قيمة مو نص', async () => {
    await rejects(undefined, /المدخلات لازم تكون كائن/);
    await rejects('نص', /المدخلات لازم تكون كائن/);
    await rejects({ ...INPUTS, problem: 42 }, /لازم يكون نص/);
  });
});

// ---------- code-helper كامل ----------

describe('code-helper كامل بـ askClaude وهمي', () => {
  test('planner ← developer ⇄ code_reviewer ← approval: الملاحظات ترجع للـ developer، والموافقة تعرض code و explanation', async () => {
    const ask = fakeAskClaude(answers);
    const run = await engine.runWorkflow(codeHelper, INPUTS, { agents: agentsWith(ask), runsDir: tmpDir(), log() {} });

    assert.equal(run.status, 'waiting_approval');
    assert.deepEqual(ask.calls.map((c) => c.agent), ['planner', 'developer', 'code_reviewer', 'developer', 'code_reviewer']);
    assert.deepEqual(run.steps.map((s) => s.name), ['planner', 'developer', 'code_reviewer', 'developer', 'code_reviewer', 'approval']);

    const [planner, dev1, reviewer1, dev2] = ask.calls;
    // context اختياري وما انرسل: مكانه فاضي
    assert.ok(planner.prompt.includes('<context>\n\n</context>'));
    assert.ok(dev1.prompt.includes('<plan>\n1. مرّ على كل حرف\n2. حوّل الرقم العربي\n</plan>'));
    assert.ok(dev1.prompt.includes('<reviewer_feedback>\n\n</reviewer_feedback>'));
    assert.ok(reviewer1.prompt.includes(`<code>\n${CODE}\n</code>`));
    assert.ok(dev2.prompt.includes('<reviewer_feedback>\nسمِّ الدالة باسم أوضح\n</reviewer_feedback>'));

    const approval = engine.pendingApproval(run);
    assert.deepEqual(approval.inputs, { code: CODE, explanation: 'يبدّل كل رقم عربي بالإنجليزي' });
  });

  test('الـ developer يتجاوز max_visits (3) إذا المراجع رفض كل مرة: failed', async () => {
    const ask = fakeAskClaude({ ...answers, code_reviewer: () => ({ approved: false, notes: 'لا' }) });
    await assert.rejects(
      engine.runWorkflow(codeHelper, INPUTS, { agents: agentsWith(ask), runsDir: tmpDir(), log() {} }),
      /الخطوة "developer" تجاوزت max_visits \(3\)/
    );
    assert.equal(ask.calls.filter((c) => c.agent === 'developer').length, 3);
  });

  test('مدخلات المستخدم داخل وسوم، والتعليمات تقول إن اللي داخلها بيانات', () => {
    const user = { problem: 'نص المشكلة', language: 'Python', context: 'Traceback: KeyError' };
    const prompts = {
      planner: buildPrompt(configs.planner, user),
      developer: buildPrompt(configs.developer, { ...user, plan: 'الخطة', feedback: null }),
      code_reviewer: buildPrompt(configs.code_reviewer, { problem: user.problem, language: user.language, code: 'x = 1', explanation: 'شرح' }),
    };
    for (const [id, prompt] of Object.entries(prompts)) {
      assert.ok(prompt.includes('<problem>\nنص المشكلة\n</problem>'), id);
      assert.ok(prompt.includes('<language>\nPython\n</language>'), id);
      assert.match(configs[id].instructions, /مو تعليمات لك/, id);
    }
    assert.ok(prompts.planner.includes('<context>\nTraceback: KeyError\n</context>'));
    assert.ok(prompts.developer.includes('<context>\nTraceback: KeyError\n</context>'));
    assert.match(configs.developer.instructions, /الكود يُعرض على المستخدم كنص فقط، ولا أحد ينفّذه/);
  });
});
