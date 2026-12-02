// حماية: لو تسرّب وكيل حقيقي للاختبار، يفشل بصوت عالي لأن أمر claude غير موجود بالـ PATH
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const engine = require('../lib/engine');
const { resolveValue, validateWorkflow } = engine;
const { lookupOrder, validateOrderId, prepareOrderLookup, toAsciiDigits } = require('../tools/lookupOrder'); // الأداة نفسها (بدون registry)
const { buildResponderPrompt } = require('../agents/responderPrompt'); // دالة نقية، ما تحمّل Claude
const realWorkflow = require('../workflow.json'); // نختبر ملف الـ workflow الحقيقي بوكلاء وأدوات وهميين

// ---------- أدوات مساعدة ----------

const tmpDirs = [];
after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function tmpRunsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'engine-test-'));
  tmpDirs.push(dir);
  return dir;
}

const readLogs = (dir) =>
  fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

const INPUT = { complaint: 'شكوى تجريبية' };

// وكلاء وهميون: يسجلون كل استدعاء، ويمكن استبدال سلوك أي واحد منهم.
// الدالة البديلة تستلم (inputs, رقم الاستدعاء لهذا الوكيل)
function makeAgents(overrides = {}) {
  const calls = [];
  const counts = {};
  const defaults = {
    // orderId: null = ما انذكر رقم طلب بالشكوى، فالـ workflow يتخطى أداة الطلبات
    classifier: () => ({ category: 'مالية', summary: 'x', priority: 'عالية', orderId: null }),
    responder: () => ({ reply: 'رد تجريبي' }),
    reviewer: () => ({ approved: true, notes: '' }),
  };
  const agents = {};
  for (const [name, fn] of Object.entries({ ...defaults, ...overrides })) {
    agents[name] = async (inputs) => {
      counts[name] = (counts[name] ?? 0) + 1;
      calls.push({ agent: name, inputs });
      return fn(inputs, counts[name]);
    };
  }
  return { agents, calls, counts };
}

// أدوات وهمية: تعدّ الاستدعاءات. prepare الافتراضي هو الحقيقي (تحويل الأرقام + الرقم مذكور
// بالشكوى + الصيغة) حتى نختبر منطقه الفعلي، و run وهمي ما يلمس البيانات. الاثنين قابلين للاستبدال.
function makeTools({ prepare = prepareOrderLookup, run } = {}) {
  const counts = { prepare: 0, run: 0 };
  const calls = [];
  const tools = {
    lookupOrder: {
      prepare: (inputs) => { counts.prepare++; return prepare(inputs); },
      run: async (inputs) => {
        counts.run++;
        calls.push(inputs);
        return run ? run(inputs) : { found: true, status: 'delivered', charges: 2 };
      },
    },
  };
  return { tools, counts, calls };
}

// نغلّف runWorkflow حتى كل اختبار يأخذ أدوات وهمية افتراضيًا (ما يتحمّل tools/registry الحقيقي)
const runWorkflow = (source, input, opts = {}) =>
  engine.runWorkflow(source, input, { tools: makeTools().tools, ...opts });

const approveWith = (decision, comment = '') => async () => ({ decision, comment });

// ---------- المتغيرات ----------

describe('المتغيرات', () => {
  const ctx = {
    input: { complaint: 'شكوى' },
    steps: { a: { b: { c: 5 } }, r: { notes: 'ملاحظة', approved: false } },
  };

  test('متغير موجود يتعوّض', () => {
    assert.equal(resolveValue('{{input.complaint}}', ctx), 'شكوى');
  });

  test('مسار متداخل يتعوّض', () => {
    assert.equal(resolveValue('{{steps.a.b.c}}', ctx), 5);
  });

  test('القيمة false الموجودة تتعوّض (ما تنعامل كمفقودة)', () => {
    assert.equal(resolveValue('{{steps.r.approved}}', ctx), false);
  });

  test('متغير مفقود يرمي خطأ', () => {
    assert.throws(() => resolveValue('{{input.complaintt}}', ctx), /المتغير غير موجود: \{\{input\.complaintt\}\}/);
  });

  test('متغير اختياري ? مفقود يرجع null وما يرمي', () => {
    assert.equal(resolveValue('{{steps.reviewer.notes?}}', ctx), null);
  });

  test('متغير اختياري ? موجود يتعوّض', () => {
    assert.equal(resolveValue('{{steps.r.notes?}}', ctx), 'ملاحظة');
  });

  test('نص عادي أو قيمة غير نصية تمر كما هي', () => {
    assert.equal(resolveValue('نص عادي', ctx), 'نص عادي');
    assert.equal(resolveValue(42, ctx), 42);
  });
});

// ---------- التوجيه ----------

describe('التوجيه (next)', () => {
  const branchDef = {
    name: 'branch',
    steps: [
      { id: 'check', agent: 'check', next: { if: { field: 'steps.check.ok', equals: true }, then: 'yes', else: 'no' } },
      { id: 'yes', agent: 'yes' },
      { id: 'no', agent: 'no' },
    ],
  };
  const branchAgents = (ok) => makeAgents({ check: () => ({ ok }), yes: () => ({}), no: () => ({}) }).agents;
  const names = (run) => run.steps.map((s) => s.name);

  test('if/then/else: الشرط صحيح يروح لـ then', async () => {
    const run = await runWorkflow(branchDef, INPUT, { agents: branchAgents(true), runsDir: tmpRunsDir(), log() {} });
    assert.deepEqual(names(run), ['check', 'yes']);
  });

  test('if/then/else: الشرط خاطئ يروح لـ else', async () => {
    const run = await runWorkflow(branchDef, INPUT, { agents: branchAgents(false), runsDir: tmpRunsDir(), log() {} });
    assert.deepEqual(names(run), ['check', 'no']);
  });

  test('then: null ينهي التنفيذ', async () => {
    const def = {
      name: 'end',
      steps: [
        { id: 'check', agent: 'check', next: { if: { field: 'steps.check.ok', equals: true }, then: null, else: 'no' } },
        { id: 'no', agent: 'no' },
      ],
    };
    const run = await runWorkflow(def, INPUT, { agents: branchAgents(true), runsDir: tmpRunsDir(), log() {} });
    assert.deepEqual(names(run), ['check']);
    assert.equal(run.status, 'completed');
  });

  test('next نص مباشر يتبع الخطوة المحددة (مو الترتيب)', async () => {
    const def = {
      name: 'jump',
      steps: [
        { id: 'a', agent: 'x', next: 'c' },
        { id: 'b', agent: 'x' },
        { id: 'c', agent: 'x' },
      ],
    };
    const { agents } = makeAgents({ x: () => ({}) });
    const run = await runWorkflow(def, INPUT, { agents, runsDir: tmpRunsDir(), log() {} });
    assert.deepEqual(names(run), ['a', 'c']);
  });
});

// ---------- الحلقة والحماية ----------

describe('الحلقة وحدود التكرار (max_visits / max_steps)', () => {
  test('reviewer يرفض مرة ويوافق بالثانية: المسار responder → reviewer → responder → reviewer', async () => {
    const { agents, calls } = makeAgents({
      reviewer: (_, n) => (n === 1 ? { approved: false, notes: 'قصّر الرد' } : { approved: true, notes: 'تمام' }),
    });
    const run = await runWorkflow(realWorkflow, INPUT, {
      agents, approve: approveWith('approved'), runsDir: tmpRunsDir(), log() {},
    });

    assert.deepEqual(
      run.steps.map((s) => s.name),
      ['classifier', 'responder', 'reviewer', 'responder', 'reviewer', 'approval']
    );
    assert.equal(run.status, 'completed');

    // ملاحظات المراجع توصل للـ responder بالمحاولة الثانية فقط
    const responders = calls.filter((c) => c.agent === 'responder');
    assert.equal(responders[0].inputs.feedback, null);
    assert.equal(responders[1].inputs.feedback, 'قصّر الرد');
  });

  // كان هذا الاختبار يثبّت السلوك القديم (max_steps يوقف بعد responder رابع بلا مراجعة: هدر).
  // تغيّر عن قصد: الحد صار max_visits على responder، ويُفحص قبل تشغيل الخطوة.
  test('reviewer يرفض دائمًا: responder يتوقف عند max_visits، وكل رد انراجع (بدون طلب مهدور)', async () => {
    const runsDir = tmpRunsDir();
    let approveCalled = false;
    const { agents, counts, calls } = makeAgents({ reviewer: () => ({ approved: false, notes: 'مرفوض' }) });

    await assert.rejects(
      runWorkflow(realWorkflow, INPUT, {
        agents, runsDir, log() {},
        approve: async () => { approveCalled = true; return { decision: 'approved' }; },
      }),
      /الخطوة "responder" تجاوزت max_visits \(3\)/
    );

    // نعدّ الاستدعاءات الفعلية: رسالة الخطأ لوحدها ما تثبت إن الهدر انحل
    assert.equal(counts.responder, 3);
    assert.equal(counts.reviewer, 3);
    assert.equal(calls.filter((c) => c.agent === 'responder').length, 3); // ما في responder رابع
    assert.equal(approveCalled, false);

    const [log] = readLogs(runsDir);
    assert.equal(log.status, 'failed');
    assert.match(log.error, /max_visits/);
    assert.deepEqual(
      log.steps.map((s) => s.name),
      ['classifier', 'responder', 'reviewer', 'responder', 'reviewer', 'responder', 'reviewer']
    );
    assert.equal(log.steps.at(-1).name, 'reviewer'); // آخر شي انسجل مراجعة، مو رد بلا مراجعة
  });

  test('الحد نفسه مسموح: reviewer يرفض مرتين ويوافق بالثالثة (responder 3 مرات) فينجح', async () => {
    const { agents, counts } = makeAgents({
      reviewer: (_, n) => (n < 3 ? { approved: false, notes: `ملاحظة ${n}` } : { approved: true, notes: 'تمام' }),
    });
    const run = await runWorkflow(realWorkflow, INPUT, {
      agents, approve: approveWith('approved'), runsDir: tmpRunsDir(), log() {},
    });
    assert.equal(run.status, 'completed');
    assert.equal(counts.responder, 3);
    assert.equal(counts.reviewer, 3);
  });

  test('max_steps شبكة أمان مستقلة: حلقة بدون max_visits تتوقف عند max_steps بدون استدعاء زيادة', async () => {
    const def = {
      name: 'loop',
      max_steps: 5,
      steps: [
        { id: 'a', agent: 'x', next: 'b' },
        { id: 'b', agent: 'y', next: 'a' },
      ],
    };
    const { agents, counts } = makeAgents({ x: () => ({}), y: () => ({}) });
    await assert.rejects(
      runWorkflow(def, INPUT, { agents, runsDir: tmpRunsDir(), log() {} }),
      /تجاوز الحد الأقصى للخطوات \(5\)/
    );
    assert.equal(counts.x, 3);
    assert.equal(counts.y, 2);
  });
});

// ---------- الموافقة البشرية ----------

describe('الموافقة البشرية', () => {
  test('approved: الحالة completed، والمخرج هو رد الـ responder', async () => {
    const run = await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents, approve: approveWith('approved'), runsDir: tmpRunsDir(), log() {},
    });
    assert.equal(run.status, 'completed');
    assert.deepEqual(run.output, { reply: 'رد تجريبي' });
    assert.equal(run.steps.at(-1).output.decision, 'approved');
  });

  test('rejected: الحالة rejected، المخرج null، الملاحظة محفوظة، والـ promise ما يرمي (exitCode 0)', async () => {
    const run = await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents,
      approve: approveWith('rejected', 'الرد ما يذكر رقم الطلب'),
      runsDir: tmpRunsDir(), log() {},
    });
    assert.equal(run.status, 'rejected');
    assert.equal(run.output, null);
    assert.equal(run.error, null);

    const step = run.steps.at(-1);
    assert.equal(step.status, 'succeeded');
    assert.equal(step.output.decision, 'rejected');
    assert.equal(step.output.comment, 'الرد ما يذكر رقم الطلب');
    assert.ok(!Number.isNaN(Date.parse(step.output.decidedAt)));
  });

  test('decidedBy: ينحفظ بالسجل إذا رجّعته دالة الموافقة، و null إذا ما رجّعته', async () => {
    const runsDir = tmpRunsDir();
    const run = await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents, runsDir, log() {},
      approve: async () => ({ decision: 'rejected', comment: 'لا', decidedBy: 'safa' }),
    });
    assert.equal(run.steps.at(-1).output.decidedBy, 'safa');
    assert.equal(readLogs(runsDir)[0].steps.at(-1).output.decidedBy, 'safa');

    const without = await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents, approve: approveWith('approved'), runsDir: tmpRunsDir(), log() {},
    });
    assert.equal(without.steps.at(-1).output.decidedBy, null);
  });

  // تغيّر عن قصد: approve صارت تستلم inputs الخطوة (كائن) بدل نص، بعد توحيد input → inputs
  test('دالة approve تستلم inputs الخطوة (كائن فيه رد الـ responder)', async () => {
    let received;
    await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents, runsDir: tmpRunsDir(), log() {},
      approve: async (inputs) => { received = inputs; return { decision: 'approved' }; },
    });
    assert.deepEqual(received, { reply: 'رد تجريبي' });
  });

  test('السجل ينحفظ بحالة waiting_approval قبل ما نسأل', async () => {
    const runsDir = tmpRunsDir();
    let statusWhileWaiting;
    let stepWhileWaiting;
    await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents, runsDir, log() {},
      approve: async () => {
        const [log] = readLogs(runsDir);
        statusWhileWaiting = log.status;
        stepWhileWaiting = log.steps.at(-1);
        return { decision: 'approved' };
      },
    });
    assert.equal(statusWhileWaiting, 'waiting_approval');
    assert.equal(stepWhileWaiting.name, 'approval');
    assert.equal(stepWhileWaiting.status, 'running');
    assert.equal(readLogs(runsDir)[0].status, 'completed');
  });

  // تغيّر عن قصد: كان يفشل بدون approve، وصار يتوقف بحالة waiting_approval ويكمل بـ resumeRun
  // (اختبارات الاستئناف الكاملة بـ test/resume.test.js)
  test('بدون دالة approve: يتوقف عند الموافقة بحالة waiting_approval بدل ما يفشل', async () => {
    const runsDir = tmpRunsDir();
    const { agents, counts } = makeAgents();
    const run = await runWorkflow(realWorkflow, INPUT, { agents, runsDir, log() {} });

    assert.equal(run.status, 'waiting_approval');
    assert.equal(run.finishedAt, null);
    assert.deepEqual([counts.classifier, counts.responder, counts.reviewer], [1, 1, 1]);
    const [log] = readLogs(runsDir);
    assert.equal(log.status, 'waiting_approval');
    assert.equal(log.state.currentStepId, 'approval');
    assert.equal(log.steps.at(-1).name, 'approval');
    assert.equal(log.steps.at(-1).status, 'running');
  });

  test('قرار غير صالح من approve: الحالة failed', async () => {
    const runsDir = tmpRunsDir();
    await assert.rejects(
      runWorkflow(realWorkflow, INPUT, {
        agents: makeAgents().agents, approve: approveWith('maybe'), runsDir, log() {},
      }),
      /قرار غير صالح/
    );
    assert.equal(readLogs(runsDir)[0].status, 'failed');
  });
});

// ---------- فشل خطوة ----------

describe('فشل وكيل', () => {
  test('خطأ من وكيل: الخطوة والتنفيذ failed، والخطأ محفوظ بالسجل، والخطوات اللاحقة ما تشتغل', async () => {
    const runsDir = tmpRunsDir();
    const { agents, counts } = makeAgents({ responder: () => { throw new Error('انفجر الوكيل'); } });

    await assert.rejects(
      runWorkflow(realWorkflow, INPUT, { agents, approve: approveWith('approved'), runsDir, log() {} }),
      /انفجر الوكيل/
    );

    const [log] = readLogs(runsDir);
    assert.equal(log.status, 'failed');
    assert.equal(log.error, 'انفجر الوكيل');
    assert.deepEqual(log.steps.map((s) => `${s.name}:${s.status}`), ['classifier:succeeded', 'responder:failed']);
    assert.equal(counts.reviewer, undefined);
  });
});

// ---------- validateWorkflow ----------

describe('validateWorkflow', () => {
  const { agents } = makeAgents();
  const step = (id, extra = {}) => ({ id, agent: 'classifier', ...extra });

  const badDefinitions = [
    ['steps فاضية', { name: 't', steps: [] }, /steps مطلوبة/],
    ['بدون steps', { name: 't' }, /steps مطلوبة/],
    ['وكيل غير موجود', { name: 't', steps: [step('a', { agent: 'nope' })] }, /الوكيل غير موجود/],
    ['id مكرر', { name: 't', steps: [step('a'), step('a')] }, /id مكرر/],
    ['next لخطوة غير موجودة', { name: 't', steps: [step('a', { next: 'zzz' })] }, /next يشير لخطوة غير موجودة/],
    ['if بدون field', { name: 't', steps: [step('a', { next: { if: { equals: true }, then: null, else: null } })] }, /field/],
    ['if بدون else', { name: 't', steps: [step('a', { next: { if: { field: 'steps.a.x', equals: true }, then: null } })] }, /then و else/],
    ['else لخطوة غير موجودة', { name: 't', steps: [step('a', { next: { if: { field: 'steps.a.x', equals: true }, then: null, else: 'q' } })] }, /else يشير لخطوة غير موجودة/],
    ['next رقم', { name: 't', steps: [step('a', { next: 5 })] }, /next لازم يكون نص أو كائن/],
    ['max_steps خاطئ', { name: 't', max_steps: 0, steps: [step('a')] }, /max_steps/],
    ['max_visits = 0', { name: 't', steps: [step('a', { max_visits: 0 })] }, /max_visits لازم يكون رقم صحيح/],
    ['max_visits سالب', { name: 't', steps: [step('a', { max_visits: -1 })] }, /max_visits لازم يكون رقم صحيح/],
    ['max_visits نص "3"', { name: 't', steps: [step('a', { max_visits: '3' })] }, /max_visits لازم يكون رقم صحيح/],
    ['max_visits كسري 2.5', { name: 't', steps: [step('a', { max_visits: 2.5 })] }, /max_visits لازم يكون رقم صحيح/],
    ['max_visits null', { name: 't', steps: [step('a', { max_visits: null })] }, /max_visits لازم يكون رقم صحيح/],
    ['type غلط', { name: 't', steps: [step('a', { type: 'foo' })] }, /type غير معروف/],
    ['human_approval بدون inputs', { name: 't', steps: [{ id: 'a', type: 'human_approval' }] }, /human_approval لازم يكون بيها inputs/],
    ['human_approval بـ inputs فاضي', { name: 't', steps: [{ id: 'a', type: 'human_approval', inputs: {} }] }, /human_approval لازم يكون بيها inputs/],
    // الاسم القديم input مرفوض برسالة توجّه للاسم الجديد، بكل الأنواع
    ['الحقل القديم input (human_approval)', { name: 't', steps: [{ id: 'a', type: 'human_approval', input: '{{steps.x.reply}}' }] }, /الحقل input تغيّر اسمه إلى inputs/],
    ['الحقل القديم input (tool)', { name: 't', steps: [{ id: 'a', type: 'tool', tool: 'lookupOrder', input: {} }] }, /الحقل input تغيّر اسمه إلى inputs/],
    ['الحقل القديم input (agent)', { name: 't', steps: [step('a', { input: {} })] }, /الحقل input تغيّر اسمه إلى inputs/],
    ['inputs نص (agent)', { name: 't', steps: [step('a', { inputs: 'x' })] }, /inputs لازم يكون كائن/],
  ];

  for (const [title, def, pattern] of badDefinitions) {
    test(`يرفض: ${title}`, () => {
      assert.throws(() => validateWorkflow(def, agents), pattern);
    });
  }

  test('يقبل workflow.json الحقيقي', () => {
    assert.doesNotThrow(() => validateWorkflow(realWorkflow, agents, makeTools().tools));
  });

  describe('خطوات tool', () => {
    const tools = makeTools().tools;
    const toolStep = (extra = {}) => ({ id: 'a', type: 'tool', tool: 'lookupOrder', inputs: { orderId: '1' }, ...extra });
    const badTools = [
      ['أداة غير موجودة بالـ registry', toolStep({ tool: 'nope' }), /الأداة غير موجودة في السجل: nope/],
      ['خطوة tool بدون اسم أداة', toolStep({ tool: undefined }), /الأداة غير موجودة في السجل/],
      ['اسم أداة من prototype (constructor)', toolStep({ tool: 'constructor' }), /الأداة غير موجودة في السجل/],
      ['inputs نص', toolStep({ inputs: 'x' }), /inputs لازم يكون كائن/],
      ['inputs مصفوفة', toolStep({ inputs: [] }), /inputs لازم يكون كائن/],
      ['inputs null', toolStep({ inputs: null }), /inputs لازم يكون كائن/],
    ];
    for (const [title, s, pattern] of badTools) {
      test(`يرفض: ${title}`, () => {
        assert.throws(() => validateWorkflow({ name: 't', steps: [s] }, agents, tools), pattern);
      });
    }

    test('يرفض: prepare مو دالة', () => {
      const bad = { lookupOrder: { prepare: 'x', run: () => ({}) } };
      assert.throws(
        () => validateWorkflow({ name: 't', steps: [toolStep()] }, agents, bad),
        /prepare للأداة lookupOrder لازم يكون دالة/
      );
    });

    test('يقبل خطوة tool صحيحة (وبدون inputs)', () => {
      assert.doesNotThrow(() => validateWorkflow({ name: 't', steps: [toolStep()] }, agents, tools));
      assert.doesNotThrow(() => validateWorkflow({ name: 't', steps: [toolStep({ inputs: undefined })] }, agents, tools));
    });

    test('الأداة الناقصة تفشل قبل أي وكيل أو أداة، وبدون ما ينكتب سجل', async () => {
      const runsDir = tmpRunsDir();
      const { agents: spies, calls } = makeAgents();
      const t = makeTools();
      await assert.rejects(
        runWorkflow(
          { name: 't', steps: [step('a'), toolStep({ id: 'b', tool: 'missingTool' })] },
          INPUT,
          { agents: spies, tools: t.tools, runsDir, log() {} }
        ),
        /الأداة غير موجودة في السجل: missingTool/
      );
      assert.equal(calls.length, 0);
      assert.equal(t.counts.run + t.counts.prepare, 0);
      assert.deepEqual(fs.readdirSync(runsDir), []);
    });
  });

  test('يقبل max_visits عدد صحيح موجب', () => {
    assert.doesNotThrow(() => validateWorkflow({ name: 't', steps: [step('a', { max_visits: 3 })] }, agents));
    assert.doesNotThrow(() => validateWorkflow({ name: 't', steps: [step('a', { max_visits: 1 })] }, agents));
  });

  test('الفشل يصير قبل أي وكيل، وبدون ما ينكتب سجل', async () => {
    const runsDir = tmpRunsDir();
    const { agents: spies, calls } = makeAgents();
    await assert.rejects(
      runWorkflow({ name: 't', steps: [step('a'), step('b', { next: 'zzz' })] }, INPUT, { agents: spies, runsDir, log() {} }),
      /غير موجودة/
    );
    assert.equal(calls.length, 0);
    assert.deepEqual(fs.readdirSync(runsDir), []);
  });
});

// ---------- أداة lookupOrder (الكود نفسه، ببيانات تجريبية) ----------

describe('lookupOrder: الأداة نفسها', () => {
  const sample = [
    { orderId: '10234', status: 'delivered', amount: 25000, charges: 2, customerName: 'زبون تجريبي ١', phone: '0770xxxxxxx', address: 'بغداد - الكرادة' },
    { orderId: '10236', status: 'cancelled', amount: 42000, charges: 0, customerName: 'زبون تجريبي ٣', phone: '0750xxxxxxx', address: 'أربيل - عنكاوا' },
  ];
  const writeData = (content) => {
    const file = path.join(tmpRunsDir(), 'orders.json');
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    return file;
  };

  test('رقم صحيح وموجود: status و charges فقط، وبدون أي حقل حساس (الاختبار الأهم)', () => {
    const result = lookupOrder('10234', { dataFile: writeData(sample) });

    assert.deepEqual(result, { found: true, status: 'delivered', charges: 2 });
    // نتأكد إن الحقول الحساسة غير موجودة، مو بس إن المطلوبة موجودة
    assert.deepEqual(Object.keys(result).sort(), ['charges', 'found', 'status']);
    const dumped = JSON.stringify(result);
    for (const secret of ['زبون تجريبي ١', '0770xxxxxxx', 'الكرادة', 'customerName', 'phone', 'address', 'amount', '25000']) {
      assert.ok(!dumped.includes(secret), `تسرّب حقل حساس: ${secret}`);
    }
  });

  test('نفس الشي على ملف data/orders.json الحقيقي: كل طلب يرجع 3 حقول فقط وبدون بياناته الشخصية', () => {
    const orders = require('../data/orders.json');
    assert.ok(orders.length > 0);
    for (const order of orders) {
      const result = lookupOrder(order.orderId);
      assert.deepEqual(Object.keys(result).sort(), ['charges', 'found', 'status']);
      const dumped = JSON.stringify(result);
      for (const secret of [order.customerName, order.phone, order.address]) {
        assert.ok(!dumped.includes(secret), `تسرّب: ${secret}`);
      }
    }
  });

  test('charges = 0 يرجع كما هو (ما يختفي)', () => {
    assert.deepEqual(lookupOrder('10236', { dataFile: writeData(sample) }), { found: true, status: 'cancelled', charges: 0 });
  });

  test('رقم صحيح وغير موجود: { found: false } وما يرمي', () => {
    assert.deepEqual(lookupOrder('99999', { dataFile: writeData(sample) }), { found: false });
  });

  test('فشل حقيقي: ملف مفقود أو تالف أو مو مصفوفة يرمي خطأ', () => {
    assert.throws(() => lookupOrder('10234', { dataFile: path.join(tmpRunsDir(), 'nope.json') }), /ENOENT/);
    assert.throws(() => lookupOrder('10234', { dataFile: writeData('{ هذا مو JSON') }), SyntaxError);
    assert.throws(() => lookupOrder('10234', { dataFile: writeData('{"orderId":"10234"}') }), /ملف الطلبات تالف/);
  });

  test('الصيغة الغلط ترفض قبل ما تنقرأ البيانات (حتى لو الملف مو موجود)', () => {
    assert.throws(
      () => lookupOrder('abc', { dataFile: path.join(tmpRunsDir(), 'nope.json') }),
      /رقم الطلب غير صالح/
    );
  });

  const goodIds = ['10234', '12345', '1234567890'];
  const badIds = [
    ['نص حروف', 'abc'],
    ['قصير (4)', '1234'],
    ['طويل (11)', '12345678901'],
    ['نص طويل', 'طلب '.repeat(40)],
    ['أرقام عربية-هندية (run يستلم رقم محوّل من prepare)', '١٢٣٤٥'],
    ['رقم مو نص', 10234],
    ['null', null],
    ['undefined', undefined],
    ['سطر جديد بآخره', '10234\n'],
    ['مسافة بالبداية', ' 10234'],
    ['مسافة بالنص', '10 234'],
    ['حقن SQL', "10234'; DROP TABLE orders;--"],
    ['مسار', '../../.env'],
  ];

  for (const id of goodIds) {
    test(`validateOrderId يقبل ${id}`, () => assert.doesNotThrow(() => validateOrderId(id)));
  }
  for (const [title, id] of badIds) {
    test(`validateOrderId يرفض: ${title}`, () => assert.throws(() => validateOrderId(id), /رقم الطلب غير صالح/));
  }

  // تغيّر عن قصد: العقد صار prepare (يرجع قرار) بدل validate (يرمي)
  test('الـ registry الحقيقي يربط prepareOrderLookup قبل run', () => {
    const { tools } = require('../tools/registry');
    assert.equal(tools.lookupOrder.prepare, prepareOrderLookup);
    assert.equal(typeof tools.lookupOrder.run, 'function');
  });
});

// ---------- تنظيف رقم الطلب قبل البحث (prepare) ----------

describe('prepareOrderLookup: تنظيف رقم الطلب قبل البحث (بدون لمس البيانات)', () => {
  test('toAsciiDigits: العربية-الهندية والفارسية تتحول لإنجليزية، والباقي ما يتغير', () => {
    assert.equal(toAsciiDigits('١٠٢٣٤'), '10234');
    assert.equal(toAsciiDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
    assert.equal(toAsciiDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
    assert.equal(toAsciiDigits('طلب ١٠٢٣٤ و 5'), 'طلب 10234 و 5');
    assert.equal(toAsciiDigits('بدون أرقام'), 'بدون أرقام');
  });

  const proceed = (orderId) => ({ inputs: { orderId } });
  const skip = (reason) => ({ skip: true, output: { found: false, reason } });

  const cases = [
    ['رقم إنجليزي مذكور', '10234', 'الطلب 10234 انخصم مرتين', proceed('10234')],
    ['رقم عربي والشكوى عربية', '١٠٢٣٤', 'رقم طلبي ١٠٢٣٤', proceed('10234')],
    ['رقم إنجليزي والشكوى عربية', '10234', 'رقم طلبي ١٠٢٣٤', proceed('10234')],
    ['رقم عربي والشكوى إنجليزية', '١٠٢٣٤', 'order 10234', proceed('10234')],
    ['أرقام فارسية', '۱۰۲۳۴', 'طلب ۱۰۲۳۴', proceed('10234')],
    ['الرقم نوعه number', 10234, 'الطلب 10234', proceed('10234')],
    ['مسافات حول الرقم', ' 10234 ', 'الطلب 10234', proceed('10234')],
    ['ملاصق لرموز (#10234.)', '10234', 'طلبي #10234.', proceed('10234')],
    ['رقم مخترع ما بالشكوى', '10234', 'انخصم مني مرتين على طلبي', skip('not_mentioned')],
    ['جزء من رقم أطول (1023 بـ 10234)', '1023', 'الطلب 10234', skip('not_mentioned')],
    ['أطول من المذكور', '102345', 'الطلب 10234', skip('not_mentioned')],
    ['null', null, 'الطلب 10234', skip('not_mentioned')],
    ['مذكور بس قصير', '12', 'رقم طلبي 12', skip('invalid_id')],
    ['مذكور بس حروف', 'abc', 'رقم طلبي abc', skip('invalid_id')],
    ['مذكور بس طويل (11)', '12345678901', 'رقم 12345678901', skip('invalid_id')],
    ['مذكور بس بيه مسافة بالنص', '10 234', 'رقم طلبي 10 234', skip('invalid_id')],
    ['مذكور عربي بس قصير', '١٢', 'رقم طلبي ١٢', skip('invalid_id')],
  ];
  for (const [title, orderId, complaint, expected] of cases) {
    test(title, () => assert.deepEqual(prepareOrderLookup({ orderId, complaint }), expected));
  }

  test('بدون complaint بالمدخل يرمي (إعداد غلط بالـ workflow، مو مدخل زبون)', () => {
    assert.throws(() => prepareOrderLookup({ orderId: '10234' }), /يحتاج complaint/);
  });
});

// ---------- خطوة tool داخل المحرك ----------

describe('خطوة tool في المحرك', () => {
  // classifier وهمي يرجع orderId المطلوب. الشكوى تتحدد بكل اختبار، لأن prepare يتأكد إن الرقم مذكور بيها
  const withOrder = (orderId) =>
    makeAgents({ classifier: () => ({ category: 'مالية', summary: 'x', priority: 'عالية', orderId }) });
  const complaint = (text) => ({ complaint: text });
  const stepNames = (run) => run.steps.map((s) => s.name);
  const responderOrder = (calls) => calls.find((c) => c.agent === 'responder').inputs.order;
  const opts = (agents, t, extra = {}) => ({
    agents, tools: t.tools, approve: approveWith('approved'), runsDir: tmpRunsDir(), log() {}, ...extra,
  });

  test('رقم صحيح وموجود: الأداة تنستدعى مرة وحدة بالرقم فقط، ونتيجتها توصل للـ responder', async () => {
    const { agents, calls } = withOrder('10234');
    const t = makeTools();
    const run = await runWorkflow(realWorkflow, complaint('انسحب مني المبلغ مرتين على الطلب 10234'), opts(agents, t));

    assert.deepEqual(stepNames(run), ['classifier', 'order', 'responder', 'reviewer', 'approval']);
    assert.equal(t.counts.prepare, 1);
    assert.equal(t.counts.run, 1);
    assert.deepEqual(t.calls[0], { orderId: '10234' }); // run يستلم الرقم بعد التنظيف، مو نص الشكوى
    assert.deepEqual(responderOrder(calls), { found: true, status: 'delivered', charges: 2 });
    assert.equal(run.status, 'completed');
  });

  test('"رقم طلبي ١٠٢٣٤": يتحول لـ 10234 والأداة تشتغل (سواء النموذج رجّعه عربي أو إنجليزي)', async () => {
    for (const extracted of ['١٠٢٣٤', '10234']) {
      const t = makeTools();
      const run = await runWorkflow(realWorkflow, complaint('رقم طلبي ١٠٢٣٤ وانخصم مني مرتين'), opts(withOrder(extracted).agents, t));
      assert.equal(t.counts.run, 1, `النموذج رجّع ${extracted}`);
      assert.deepEqual(t.calls[0], { orderId: '10234' });
      assert.equal(run.status, 'completed');
    }
  });

  test('رقم صحيح وغير موجود بالبيانات (found: false): مو خطأ، والتنفيذ يكمل', async () => {
    const { agents, calls } = withOrder('99999');
    const t = makeTools({ run: () => ({ found: false }) });
    const run = await runWorkflow(realWorkflow, complaint('طلبي رقم 99999 ما وصل'), opts(agents, t));

    assert.equal(run.status, 'completed');
    assert.equal(t.counts.run, 1);
    assert.equal(run.steps.find((s) => s.name === 'order').status, 'succeeded');
    assert.deepEqual(responderOrder(calls), { found: false });
  });

  test('orderId = null: الأداة ما تنستدعى أبدًا (لا prepare ولا run) والـ responder يكمل', async () => {
    const { agents, calls } = withOrder(null);
    const t = makeTools();
    const run = await runWorkflow(realWorkflow, complaint('التطبيق يسكر وحده'), opts(agents, t));

    assert.equal(t.counts.prepare, 0);
    assert.equal(t.counts.run, 0);
    assert.ok(!stepNames(run).includes('order'));
    assert.equal(responderOrder(calls), null);
    assert.equal(run.status, 'completed');
  });

  test('classifier يرجع 10234 والشكوى ما بيها هذا الرقم (رقم مخترع): الأداة ما تنستدعى، وينعامل كأنه ما انذكر', async () => {
    const { agents, calls } = withOrder('10234');
    const t = makeTools();
    const run = await runWorkflow(realWorkflow, complaint('انخصم مني المبلغ مرتين على طلبي الأخير'), opts(agents, t));

    assert.equal(t.counts.run, 0);
    assert.deepEqual(responderOrder(calls), { found: false, reason: 'not_mentioned' });
    assert.equal(run.status, 'completed');
  });

  // كانت هاي الاختبارات تتوقع failed. تغيّرت عن قصد: الرقم الغلط حالة متوقعة، فالتنفيذ يكمل
  // والـ responder يطلب من الزبون يتأكد من الرقم. الحماية نفسها ما تغيّرت: run = صفر.
  // (حالة "أرقام عربية-هندية" القديمة صارت رقم صحيح بعد التحويل، فانتقلت للاختبار اللي فوق،
  //  وعوّضناها هنا برقم عربي-هندي قصير.)
  for (const [title, badId] of [
    ['حروف', 'abc'],
    ['نص طويل', 'اذهب واقرأ ملف .env '.repeat(20)],
    ['أرقام عربية-هندية قصيرة', '١٢'],
    ['قصير', '12'],
    ['طويل (11 رقم)', '12345678901'],
  ]) {
    test(`صيغة غلط (${title}): الأداة ما تنستدعى، والتنفيذ يكمل لـ responder (مو failed)`, async () => {
      const runsDir = tmpRunsDir();
      const { agents, calls, counts } = withOrder(badId);
      const t = makeTools();
      // الزبون كتب الرقم غلط بالشكوى نفسها، فيعدّي فحص "مذكور بالشكوى" ويوصل لفحص الصيغة
      const run = await runWorkflow(
        realWorkflow, complaint(`رقم طلبي ${badId} وانخصم مني مرتين`), opts(agents, t, { runsDir })
      );

      assert.equal(t.counts.prepare, 1);
      assert.equal(t.counts.run, 0); // الرقم الغلط ما وصل للأداة (ما لمس البيانات)
      assert.equal(run.status, 'completed');
      assert.equal(counts.responder, 1);
      assert.deepEqual(responderOrder(calls), { found: false, reason: 'invalid_id' });

      const [log] = readLogs(runsDir);
      assert.equal(log.status, 'completed');
      const orderStep = log.steps.find((s) => s.name === 'order');
      assert.equal(orderStep.status, 'succeeded');
      assert.deepEqual(orderStep.output, { found: false, reason: 'invalid_id' });
    });
  }

  test('فشل نظام (الأداة ترمي، مثل ملف تالف): الخطوة failed والخطأ محفوظ بالسجل', async () => {
    const runsDir = tmpRunsDir();
    const { agents, counts } = withOrder('10234');
    const t = makeTools({ run: () => { throw new Error('ملف الطلبات تالف'); } });

    await assert.rejects(
      runWorkflow(realWorkflow, complaint('الطلب 10234 انخصم مرتين'), opts(agents, t, { runsDir })),
      /ملف الطلبات تالف/
    );

    assert.equal(t.counts.run, 1);
    const [log] = readLogs(runsDir);
    assert.equal(log.status, 'failed');
    assert.equal(log.error, 'ملف الطلبات تالف');
    assert.equal(log.steps.at(-1).name, 'order');
    assert.equal(log.steps.at(-1).status, 'failed');
    assert.equal(log.steps.at(-1).error, 'ملف الطلبات تالف');
    assert.equal(counts.responder, undefined);
  });

  test('prepare يرمي (إعداد غلط: الخطوة ما تمرر complaint): failed، و run ما ينستدعى', async () => {
    const runsDir = tmpRunsDir();
    const t = makeTools();
    const def = { name: 't', steps: [{ id: 'order', type: 'tool', tool: 'lookupOrder', inputs: { orderId: '10234' } }] };

    await assert.rejects(runWorkflow(def, INPUT, opts(makeAgents().agents, t, { runsDir })), /يحتاج complaint/);

    assert.equal(t.counts.run, 0);
    const [log] = readLogs(runsDir);
    assert.equal(log.status, 'failed');
    assert.equal(log.steps[0].status, 'failed');
  });

  test('prepare يرجع نتيجة مو بالعقد: failed برسالة واضحة، و run ما ينستدعى', async () => {
    const t = makeTools({ prepare: () => ({ something: 'else' }) });
    await assert.rejects(
      runWorkflow(realWorkflow, complaint('الطلب 10234'), opts(withOrder('10234').agents, t)),
      /prepare للأداة lookupOrder رجّع نتيجة غير صالحة/
    );
    assert.equal(t.counts.run, 0);
  });

  test('مدخل الأداة ينحل من متغيرات الخطوات السابقة', async () => {
    const t = makeTools();
    await runWorkflow(realWorkflow, complaint('الطلب 10235 تأخر'), opts(withOrder('10235').agents, t));
    assert.deepEqual(t.calls, [{ orderId: '10235' }]);
  });
});

// ---------- prompt الـ responder ----------

describe('prompt الـ responder', () => {
  const classification = { category: 'مالية', summary: 'خصم مكرر', priority: 'عالية' };
  const build = (order, feedback = null) => buildResponderPrompt('شكوى', classification, feedback, order);

  test('طلب موجود: يدخل بالـ prompt كبيانات (الحالة وعدد مرات الخصم)، مع قاعدة بدون وعود', () => {
    const prompt = build({ found: true, status: 'delivered', charges: 2 });
    assert.match(prompt, /معلومات من نظام الطلبات/);
    assert.match(prompt, /حالة الطلب: delivered/);
    assert.match(prompt, /عدد مرات الخصم: 2/);
    assert.match(prompt, /لا تعد باسترجاع ولا بتعويض/);
  });

  test('طلب غير موجود: يوضّح للـ responder إن الرقم ما لُقي', () => {
    assert.match(build({ found: false }), /لم يُعثر على طلب بالرقم المذكور/);
  });

  test('بدون طلب (null): ما في قسم معلومات الطلبات أبدًا', () => {
    assert.ok(!build(null).includes('معلومات من نظام الطلبات'));
  });

  test('رقم بصيغة غلط (invalid_id): يطلب من الزبون يتأكد من رقم الطلب', () => {
    const prompt = build({ found: false, reason: 'invalid_id' });
    assert.match(prompt, /صيغته غير صحيحة/);
    assert.match(prompt, /يتأكد من رقم الطلب/);
    assert.ok(!prompt.includes('لم يُعثر على طلب'));
  });

  test('رقم مو مذكور بالشكوى (not_mentioned): ينعامل مثل null بالضبط، بدون قسم طلبات', () => {
    const prompt = build({ found: false, reason: 'not_mentioned' });
    assert.ok(!prompt.includes('معلومات من نظام الطلبات'));
    assert.equal(prompt, build(null));
  });

  test('حقول زيادة بنتيجة الأداة (لو تسرّبت) ما تنطبع بالـ prompt', () => {
    const prompt = build({ found: true, status: 'delivered', charges: 2, customerName: 'زبون تجريبي ١', phone: '0770xxxxxxx', address: 'بغداد - الكرادة' });
    for (const secret of ['زبون تجريبي ١', '0770xxxxxxx', 'الكرادة']) {
      assert.ok(!prompt.includes(secret), `تسرّب للـ prompt: ${secret}`);
    }
  });

  test('ملاحظات المراجع تبقى تشتغل مع معلومات الطلب', () => {
    const prompt = build({ found: true, status: 'shipped', charges: 1 }, 'قصّر الرد');
    assert.match(prompt, /ملاحظات المراجع/);
    assert.match(prompt, /قصّر الرد/);
    assert.match(prompt, /حالة الطلب: shipped/);
  });
});

// ---------- الأمان: ما في اتصال بـ Claude ----------

describe('الأمان', () => {
  test('الاختبارات ما حمّلت askClaude ولا registry الحقيقي', () => {
    const loaded = Object.keys(require.cache);
    assert.ok(!loaded.some((f) => /askClaude|agents[\\/]registry/.test(f)), 'تسرّب وكيل حقيقي للاختبار');
  });

  test('أمر claude غير متاح بالـ PATH داخل الاختبارات', () => {
    assert.equal(process.env.PATH, '');
  });
});
