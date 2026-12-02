// حماية: لو تسرّب وكيل حقيقي للاختبار، يفشل بصوت عالي لأن أمر claude غير موجود بالـ PATH
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { runWorkflow, resolveValue, validateWorkflow } = require('../lib/engine');
const realWorkflow = require('../workflow.json'); // نختبر ملف الـ workflow الحقيقي بوكلاء وهميين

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
    classifier: () => ({ category: 'مالية', summary: 'x', priority: 'عالية' }),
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

  test('دالة approve تستلم نص رد الـ responder', async () => {
    let received;
    await runWorkflow(realWorkflow, INPUT, {
      agents: makeAgents().agents, runsDir: tmpRunsDir(), log() {},
      approve: async (input) => { received = input; return { decision: 'approved' }; },
    });
    assert.equal(received, 'رد تجريبي');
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

  test('بدون دالة approve: يفشل قبل تشغيل أي وكيل', async () => {
    const { agents, calls } = makeAgents();
    await assert.rejects(
      runWorkflow(realWorkflow, INPUT, { agents, runsDir: tmpRunsDir(), log() {} }),
      /approve/
    );
    assert.equal(calls.length, 0);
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
    ['human_approval بدون input', { name: 't', steps: [{ id: 'a', type: 'human_approval' }] }, /human_approval لازم يكون بيها input/],
  ];

  for (const [title, def, pattern] of badDefinitions) {
    test(`يرفض: ${title}`, () => {
      assert.throws(() => validateWorkflow(def, agents), pattern);
    });
  }

  test('يقبل workflow.json الحقيقي', () => {
    assert.doesNotThrow(() => validateWorkflow(realWorkflow, agents));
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
