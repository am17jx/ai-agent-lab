// اختبارات الإيقاف والاستئناف. ما في أي اتصال بـ Claude:
// وكلاء وهميين، والـ PATH فاضي، والأوامر (pending/decide) تشتغل بعمليات منفصلة على workflow
// خطوة الموافقة بيه هي الأخيرة، فما يتبقى أي وكيل يشتغل بعد القرار.
process.env.PATH = '';

const { test, describe, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { runWorkflow, resumeRun } = require('../lib/engine');
const runLogger = require('../lib/runLogger');
const realWorkflow = require('../workflows/complaint.json');

// ---------- أدوات مساعدة ----------

const tmpDirs = [];
after(() => tmpDirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmpDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resume-test-'));
  tmpDirs.push(dir);
  return dir;
};
const readRun = (dir, id) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
const quiet = { log() {} };

// ينتظر لحد ما يطبع الـ child نص معيّن. يرجع أول ما يظهر (بدون انتظار ثابت)،
// ويفشل برسالة واضحة إذا العملية انتهت قبله، أو ما ظهر خلال الحد الأقصى
function waitForOutput(child, text, limitMs = 5000) {
  return new Promise((resolve, reject) => {
    let out = '';
    const done = (err) => {
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.off('close', onClose);
      if (err) reject(err); else resolve(out);
    };
    const onData = (d) => { out += d; if (out.includes(text)) done(); };
    const onClose = (code) => done(new Error(`العملية انتهت (رمز ${code}) قبل ما تطبع: ${text}\n${out}`));
    const timer = setTimeout(() => done(new Error(`ما انطبع خلال ${limitMs}ms: ${text}\n${out}`)), limitMs);
    child.stdout.setEncoding('utf8'); // الحرف العربي ما يتقطع بين دفعتين
    child.stdout.on('data', onData);
    child.on('close', onClose);
  });
}

// workflow صغير: مسودة ← موافقة ← إشعار. فيه خطوة بعد الموافقة حتى نشوف الاستئناف يكمل منها
const WF = {
  name: 'resume-test',
  max_steps: 20,
  output: '{{steps.notify}}',
  steps: [
    { id: 'draft', agent: 'draft', inputs: { text: '{{input.text}}' }, next: 'approval' },
    { id: 'approval', type: 'human_approval', inputs: { reply: '{{steps.draft.reply}}' }, next: 'notify' },
    { id: 'notify', agent: 'notify', inputs: { decision: '{{steps.approval.decision}}' } },
  ],
};
const INPUT = { text: 'شكوى تجريبية' };

function makeAgents(overrides = {}) {
  const counts = {};
  const calls = [];
  const defaults = {
    draft: () => ({ reply: 'مسودة الرد' }),
    notify: (inputs) => ({ sent: true, decision: inputs.decision }),
    other: () => ({ other: true }),
  };
  const agents = {};
  for (const [name, fn] of Object.entries({ ...defaults, ...overrides })) {
    agents[name] = async (inputs) => {
      counts[name] = (counts[name] ?? 0) + 1;
      calls.push({ agent: name, inputs });
      return fn(inputs, counts[name]);
    };
  }
  return { agents, counts, calls };
}

const decision = (d, extra = {}) => ({ decision: d, comment: '', decidedBy: 'tester', ...extra });

// البصمة محسوبة هنا بشكل مستقل عن المحرك، مثل ما يحسبها أي أحد: أول 8 حروف من SHA-256 للرد المعروض
const sha8 = (value) => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 8);
// بصمة الرد اللي ينتظر قرار حاليًا (مدخل خطوة الموافقة المفتوحة بالسجل)
const shownHash = (runsDir, runId) =>
  sha8(readRun(runsDir, runId).steps.findLast((s) => s.status === 'running').input);
// للاختبارات اللي لازم ترفض قبل ما توصل لفحص البصمة (تنفيذ غير موجود، رقم غلط، حالة منتهية)
const ANY_HASH = '00000000';

// يشغّل workflow بدون approve لحد ما يوقف عند الموافقة
async function pause(def = WF, { agents = makeAgents().agents, runsDir = tmpDir() } = {}) {
  const run = await runWorkflow(def, INPUT, { agents, runsDir, ...quiet });
  assert.equal(run.status, 'waiting_approval');
  return { runId: run.id, runsDir };
}

function runNode(args, { env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end();
  });
}

// ---------- الإيقاف ----------

describe('الإيقاف بدون approve', () => {
  test('يحفظ الحالة كاملة ونسخة التعريف، ويوقف قبل الخطوة اللي بعد الموافقة', async () => {
    const runsDir = tmpDir();
    const { agents, counts } = makeAgents();
    const run = await runWorkflow(WF, INPUT, { agents, runsDir, ...quiet });

    assert.equal(run.status, 'waiting_approval');
    assert.equal(counts.notify, undefined);

    const saved = readRun(runsDir, run.id);
    assert.equal(saved.status, 'waiting_approval');
    assert.equal(saved.finishedAt, null);
    assert.deepEqual(saved.state, {
      currentStepId: 'approval',
      stepOutputs: { draft: { reply: 'مسودة الرد' } },
      visits: { draft: 1, approval: 1 },
      stepCount: 2,
    });
    assert.deepEqual(saved.definition, WF);
    assert.deepEqual(saved.steps.map((s) => `${s.name}:${s.status}`), ['draft:succeeded', 'approval:running']);
    assert.deepEqual(saved.steps[1].input, { reply: 'مسودة الرد' });
  });
});

// ---------- الاستئناف ----------

describe('الاستئناف', () => {
  test('بالموافقة: يسجّل القرار ويكمل من الخطوة اللي بعدها، بدون ما يعيد اللي قبلها', async () => {
    const { agents, counts, calls } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });

    const run = await resumeRun(runId, decision('approved', { comment: 'تمام', hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet });

    assert.equal(run.status, 'completed');
    assert.equal(counts.draft, 1);
    assert.equal(counts.notify, 1);
    assert.equal(calls.find((c) => c.agent === 'notify').inputs.decision, 'approved');

    const saved = readRun(runsDir, runId);
    assert.equal(saved.status, 'completed');
    assert.ok(saved.finishedAt);
    assert.deepEqual(saved.output, { sent: true, decision: 'approved' });
    const approval = saved.steps.find((s) => s.name === 'approval');
    assert.equal(approval.status, 'succeeded');
    assert.equal(approval.output.decision, 'approved');
    assert.equal(approval.output.comment, 'تمام');
    assert.equal(approval.output.decidedBy, 'tester');
  });

  test('بالرفض: الحالة rejected، والخطوة اللي بعد الموافقة ما تشتغل، والملاحظة محفوظة', async () => {
    const { agents, counts } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });

    const run = await resumeRun(runId, decision('rejected', { comment: 'الرد عام', hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet });

    assert.equal(run.status, 'rejected');
    assert.equal(counts.notify, undefined);
    const saved = readRun(runsDir, runId);
    assert.equal(saved.status, 'rejected');
    assert.equal(saved.output, null);
    assert.ok(saved.finishedAt);
    assert.equal(saved.state.currentStepId, null);
    assert.equal(saved.steps.find((s) => s.name === 'approval').output.comment, 'الرد عام');
  });

  test('من instance جديد للمحرك (عملية منفصلة): الاستئناف ما يعتمد على شي بالذاكرة', async () => {
    const { runId, runsDir } = await pause();
    const script = `
      const { resumeRun } = require(${JSON.stringify(path.join(ROOT, 'lib', 'engine.js'))});
      const agents = {
        draft: async () => { throw new Error('draft ما لازم ينعاد'); },
        notify: async (i) => ({ sent: true, decision: i.decision }),
      };
      resumeRun(process.argv[1], { decision: 'approved', decidedBy: 'child', hash: process.argv[3] }, { agents, runsDir: process.argv[2], log() {} })
        .then((r) => console.log('RESULT:' + JSON.stringify({ status: r.status, output: r.output })))
        .catch((e) => { console.log('ERROR:' + e.message); process.exitCode = 1; });
    `;
    const { code, stdout } = await runNode(['-e', script, runId, runsDir, shownHash(runsDir, runId)]);

    assert.equal(code, 0, stdout);
    assert.deepEqual(JSON.parse(stdout.match(/RESULT:(.*)/)[1]), {
      status: 'completed',
      output: { sent: true, decision: 'approved' },
    });
    assert.equal(readRun(runsDir, runId).steps.find((s) => s.name === 'approval').output.decidedBy, 'child');
  });

  test('تنفيذ انقطع بـ Ctrl+C أثناء الموافقة بالترمينال يكمل بـ resumeRun', async () => {
    const runsDir = tmpDir();
    const script = `
      const { runWorkflow } = require(${JSON.stringify(path.join(ROOT, 'lib', 'engine.js'))});
      const { requestApproval } = require(${JSON.stringify(path.join(ROOT, 'lib', 'approval.js'))});
      const agents = { draft: async () => ({ reply: 'مسودة الرد' }), notify: async (i) => ({ sent: true, decision: i.decision }) };
      runWorkflow(${JSON.stringify(WF)}, { text: 'x' }, { agents, approve: requestApproval, runsDir: ${JSON.stringify(runsDir)}, log() {} });
    `;
    const child = spawn(process.execPath, ['-e', script]); // stdin يبقى مفتوح: الترمينال ينتظر جواب
    const exited = new Promise((resolve) => child.on('close', resolve));

    try {
      // ننتظر السؤال نفسه، مو حالة السجل: المحرك يحفظ waiting_approval قبل ما يستدعي requestApproval،
      // ومعالج Ctrl+C ينركّب بعدها. لو بعثنا الإشارة أول ما تبين الحالة بالسجل، ممكن توصل قبل المعالج
      // فتموت العملية بالإشارة نفسها (كان يصير أحيانًا). السؤال ينطبع بعد تركيب المعالج، فظهوره يضمنه.
      await waitForOutput(child, 'هل توافق على الرد؟');
      child.kill('SIGINT');
      assert.equal(await exited, 130);
    } finally {
      // إذا فشل الاختبار قبل الـ SIGINT، العملية تبقى تنتظر stdin للأبد وتعلّق مشغّل الاختبارات
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
    const waiting = runLogger.listRuns(runsDir).runs.filter((r) => r.status === 'waiting_approval');
    assert.equal(waiting.length, 1);
    const runId = waiting[0].id;

    const { agents, counts } = makeAgents();
    const run = await resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet });
    assert.equal(run.status, 'completed');
    assert.equal(counts.notify, 1);
    assert.equal(counts.draft, undefined);
  });
});

// ---------- القرار مرة وحدة ----------

describe('القرار مرة وحدة فقط', () => {
  for (const first of ['approved', 'rejected']) {
    test(`قرار ثاني بعد ${first} يرفض، والسجل والخطوات ما تتغير`, async () => {
      const { agents, counts } = makeAgents();
      const { runId, runsDir } = await pause(WF, { agents });
      const hash = shownHash(runsDir, runId); // نفس البصمة الصحيحة للقرارين: الثاني يرفض لأنه ثاني، مو بسبب البصمة
      await resumeRun(runId, decision(first, { comment: 'الأول', hash }), { agents, runsDir, ...quiet });
      const before = fs.readFileSync(path.join(runsDir, `${runId}.json`), 'utf8');
      const notifyBefore = counts.notify;

      const second = first === 'approved' ? 'rejected' : 'approved';
      await assert.rejects(
        resumeRun(runId, decision(second, { comment: 'الثاني', hash }), { agents, runsDir, ...quiet }),
        /مو بانتظار موافقة/
      );

      assert.equal(fs.readFileSync(path.join(runsDir, `${runId}.json`), 'utf8'), before);
      assert.equal(counts.notify, notifyBefore);
    });
  }

  test('قرار بقيمة غلط يرفض قبل ما يستهلك الموافقة: التنفيذ يبقى بانتظار قرار صحيح', async () => {
    const { agents } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });

    const hash = shownHash(runsDir, runId);
    await assert.rejects(resumeRun(runId, { decision: 'maybe', hash }, { agents, runsDir, ...quiet }), /قرار غير صالح/);
    assert.equal(readRun(runsDir, runId).status, 'waiting_approval');

    const run = await resumeRun(runId, decision('approved', { hash }), { agents, runsDir, ...quiet });
    assert.equal(run.status, 'completed');
  });

  test('وكيل انحذف من الـ registry من وقت الإيقاف: يرفض قبل ما يستهلك الموافقة', async () => {
    const { runId, runsDir } = await pause();
    const { agents } = makeAgents();
    delete agents.notify;

    await assert.rejects(
      resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet }),
      /الوكيل غير موجود/
    );
    assert.equal(readRun(runsDir, runId).status, 'waiting_approval');
  });

  test('تنفيذ غير موجود يرفض', async () => {
    await assert.rejects(
      resumeRun(crypto.randomUUID(), decision('approved', { hash: ANY_HASH }), { agents: makeAgents().agents, runsDir: tmpDir(), ...quiet }),
      /التنفيذ غير موجود/
    );
  });

  for (const badId of ['../../etc/passwd', '', 'abc', `${crypto.randomUUID()}/../x`]) {
    test(`رقم تنفيذ غير صالح يرفض قبل ما يبني أي مسار: ${JSON.stringify(badId)}`, async () => {
      await assert.rejects(
        resumeRun(badId, decision('approved', { hash: ANY_HASH }), { agents: makeAgents().agents, runsDir: tmpDir(), ...quiet }),
        /رقم التنفيذ غير صالح/
      );
    });
  }

  test('تنفيذ منتهي (completed بدون توقف) يرفض', async () => {
    const runsDir = tmpDir();
    const { agents } = makeAgents();
    const run = await runWorkflow(WF, INPUT, {
      agents, runsDir, approve: async () => ({ decision: 'approved' }), ...quiet,
    });
    assert.equal(run.status, 'completed');
    await assert.rejects(
      resumeRun(run.id, decision('approved', { hash: ANY_HASH }), { agents, runsDir, ...quiet }),
      /مو بانتظار موافقة \(الحالة الحالية: completed\)/
    );
  });

  test('تنفيذ فاشل يرفض', async () => {
    const runsDir = tmpDir();
    const { agents } = makeAgents({ draft: () => { throw new Error('انفجر'); } });
    await assert.rejects(runWorkflow(WF, INPUT, { agents, runsDir, ...quiet }), /انفجر/);
    const [file] = fs.readdirSync(runsDir);
    await assert.rejects(
      resumeRun(file.replace('.json', ''), decision('approved', { hash: ANY_HASH }), { agents, runsDir, ...quiet }),
      /مو بانتظار موافقة \(الحالة الحالية: failed\)/
    );
  });
});

// ---------- بصمة الرد ----------

describe('بصمة الرد: القرار يخص الرد اللي انعرض', () => {
  const runFile = (runsDir, runId) => path.join(runsDir, `${runId}.json`);

  test('بصمة صحيحة (أول 8 حروف من SHA-256 للرد) توافق، وتنحفظ داخل القرار', async () => {
    const { agents } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });
    const hash = sha8({ reply: 'مسودة الرد' }); // محسوبة من النص مباشرة، بدون أي شي من المحرك
    assert.match(hash, /^[0-9a-f]{8}$/);

    const run = await resumeRun(runId, decision('approved', { hash }), { agents, runsDir, ...quiet });

    assert.equal(run.status, 'completed');
    assert.equal(readRun(runsDir, runId).steps.find((s) => s.name === 'approval').output.replyHash, hash);
  });

  test('بصمة غلط (من تنفيذ ثاني ورده مختلف) ترفض بدون ما تستهلك القرار', async () => {
    const { agents, counts } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });
    const other = await pause(WF, { agents: makeAgents({ draft: () => ({ reply: 'رد تنفيذ ثاني' }) }).agents, runsDir });
    const otherHash = shownHash(runsDir, other.runId);
    assert.notEqual(otherHash, shownHash(runsDir, runId));
    const before = fs.readFileSync(runFile(runsDir, runId), 'utf8');

    await assert.rejects(
      resumeRun(runId, decision('approved', { hash: otherHash }), { agents, runsDir, ...quiet }),
      /البصمة ما تطابق الرد الحالي/
    );

    assert.equal(fs.readFileSync(runFile(runsDir, runId), 'utf8'), before); // السجل ما تغيّر: لا قرار ولا حالة
    assert.equal(readRun(runsDir, runId).status, 'waiting_approval');
    assert.equal(counts.notify, undefined);

    const run = await resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet });
    assert.equal(run.status, 'completed'); // الموافقة بقت معلّقة، فالقرار الصحيح بعدها يمشي
  });

  for (const missing of [undefined, '']) {
    test(`بدون بصمة (${JSON.stringify(missing)}) يرفض، والتنفيذ يبقى waiting_approval`, async () => {
      const { agents, counts } = makeAgents();
      const { runId, runsDir } = await pause(WF, { agents });
      const before = fs.readFileSync(runFile(runsDir, runId), 'utf8');

      await assert.rejects(
        resumeRun(runId, decision('approved', { hash: missing }), { agents, runsDir, ...quiet }),
        /بصمة الرد مطلوبة/
      );
      assert.equal(fs.readFileSync(runFile(runsDir, runId), 'utf8'), before);
      assert.equal(counts.notify, undefined);
    });
  }

  test('تعديل الرد بالسجل بعد العرض يخلي البصمة القديمة ترفض', async () => {
    const { agents, counts } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });
    const shown = shownHash(runsDir, runId); // الموافق شاف الرد وأخذ بصمته

    // بعد العرض: أحد يعدّل الرد بنسخة state (هي اللي يكمل منها التنفيذ)، ويخلي نسخة سجل الخطوة مثل ما هي
    const saved = readRun(runsDir, runId);
    saved.state.stepOutputs.draft.reply = 'رد معدّل بعد العرض';
    fs.writeFileSync(runFile(runsDir, runId), JSON.stringify(saved, null, 2));

    await assert.rejects(
      resumeRun(runId, decision('approved', { hash: shown }), { agents, runsDir, ...quiet }),
      /البصمة ما تطابق الرد الحالي/
    );
    assert.equal(readRun(runsDir, runId).status, 'waiting_approval');
    assert.equal(counts.notify, undefined);

    // بصمة الرد الجديد (لازم أحد يعرضه ويشوفه أول) هي اللي تنقبل
    const run = await resumeRun(runId, decision('approved', { hash: sha8({ reply: 'رد معدّل بعد العرض' }) }), { agents, runsDir, ...quiet });
    assert.equal(run.status, 'completed');
  });
});

// ---------- نسخة التعريف المحفوظة ----------

describe('نسخة التعريف المحفوظة بالسجل', () => {
  test('الاستئناف يستخدم النسخة المحفوظة، مو ملف الـ workflow بعد ما تعدّل', async () => {
    const file = path.join(tmpDir(), 'workflow.json');
    fs.writeFileSync(file, JSON.stringify(WF));
    const runsDir = tmpDir();
    const { agents, counts } = makeAgents();
    const paused = await runWorkflow(file, INPUT, { agents, runsDir, ...quiet });
    assert.equal(readRun(runsDir, paused.id).workflowFile, file);

    // نعدّل الملف: بعد الموافقة يروح لـ other بدل notify
    const modified = structuredClone(WF);
    modified.steps[1].next = 'other';
    modified.steps.push({ id: 'other', agent: 'other' });
    modified.output = '{{steps.other}}';
    fs.writeFileSync(file, JSON.stringify(modified));

    const run = await resumeRun(paused.id, decision('approved', { hash: shownHash(runsDir, paused.id) }), { agents, runsDir, ...quiet });
    assert.equal(counts.notify, 1);
    assert.equal(counts.other, undefined);
    assert.deepEqual(run.output, { sent: true, decision: 'approved' });
  });

  test('الاستئناف ما يحتاج ملف الـ workflow أصلًا (حتى لو انحذف)', async () => {
    const file = path.join(tmpDir(), 'workflow.json');
    fs.writeFileSync(file, JSON.stringify(WF));
    const runsDir = tmpDir();
    const { agents } = makeAgents();
    const paused = await runWorkflow(file, INPUT, { agents, runsDir, ...quiet });
    fs.rmSync(file);

    const run = await resumeRun(paused.id, decision('approved', { hash: shownHash(runsDir, paused.id) }), { agents, runsDir, ...quiet });
    assert.equal(run.status, 'completed');
  });
});

// ---------- العدّادات تستمر ----------

describe('العدّادات تستمر بين الاستئنافات', () => {
  // حلقة: مسودة ← موافقة ← مسودة ← ... (كل موافقة ترجع للمسودة)
  const loop = (extra = {}, draftExtra = {}) => ({
    name: 'loop',
    max_steps: 50,
    ...extra,
    steps: [
      { id: 'draft', agent: 'draft', next: 'approval', ...draftExtra },
      { id: 'approval', type: 'human_approval', inputs: { reply: '{{steps.draft.reply}}' }, next: 'draft' },
    ],
  });

  test('max_visits: المسودة (حدها 2) تتوقف بعد استئنافين، لأن العدّاد محفوظ بالسجل', async () => {
    const { agents, counts } = makeAgents();
    const { runId, runsDir } = await pause(loop({}, { max_visits: 2 }), { agents });

    const second = await resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet });
    assert.equal(second.status, 'waiting_approval');
    assert.equal(readRun(runsDir, runId).state.visits.draft, 2);

    await assert.rejects(
      resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet }),
      /الخطوة "draft" تجاوزت max_visits \(2\)/
    );
    assert.equal(counts.draft, 2);
    assert.equal(readRun(runsDir, runId).status, 'failed');
  });

  test('max_steps: عدد الخطوات يكمل من حيث وقف، مو من الصفر', async () => {
    const { agents, counts } = makeAgents();
    const { runId, runsDir } = await pause(loop({ max_steps: 4 }), { agents });
    assert.equal(readRun(runsDir, runId).state.stepCount, 2);

    await resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet }); // خطوة 3 و4 ثم توقف
    assert.equal(readRun(runsDir, runId).state.stepCount, 4);

    await assert.rejects(
      resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet }),
      /تجاوز الحد الأقصى للخطوات \(4\)/
    );
    assert.equal(counts.draft, 2);
  });
});

// ---------- الكتابة الذرية ----------

describe('كتابة السجل الذرية', () => {
  test('ما يبقى أي ملف مؤقت بعد الإيقاف والاستئناف', async () => {
    const { agents } = makeAgents();
    const { runId, runsDir } = await pause(WF, { agents });
    await resumeRun(runId, decision('approved', { hash: shownHash(runsDir, runId) }), { agents, runsDir, ...quiet });
    assert.deepEqual(fs.readdirSync(runsDir), [`${runId}.json`]);
  });

  test('انقطاع بنص الكتابة: الملف القديم يبقى سليم وكامل، والملف المؤقت ينحذف', () => {
    const dir = tmpDir();
    const run = runLogger.createRun('atomic', {}, { version: 1 });
    runLogger.saveRun(run, dir);

    // نحاكي انقطاع: الكتابة تكتب نص البيانات ثم تفشل
    const realWrite = fs.writeFileSync;
    fs.writeFileSync = (file, data, ...rest) => {
      realWrite(file, String(data).slice(0, 15), ...rest);
      throw new Error('انقطاع بنص الكتابة');
    };
    try {
      run.version = 2;
      assert.throws(() => runLogger.saveRun(run, dir), /انقطاع بنص الكتابة/);
    } finally {
      fs.writeFileSync = realWrite;
    }

    assert.equal(readRun(dir, run.id).version, 1); // ينقرأ كـ JSON سليم = النسخة القديمة كاملة
    assert.deepEqual(fs.readdirSync(dir), [`${run.id}.json`]);
  });

  test('listRuns يتجاهل الملفات المؤقتة وغير السجلات، ويعدّ الملفات التالفة بدل ما يوقف', () => {
    const dir = tmpDir();
    const run = runLogger.createRun('x', {});
    runLogger.saveRun(run, dir);
    fs.writeFileSync(path.join(dir, `.${run.id}.123.tmp`), '{');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    fs.writeFileSync(path.join(dir, `${crypto.randomUUID()}.json`), '{ تالف');

    const { runs, unreadable } = runLogger.listRuns(dir);
    assert.deepEqual(runs.map((r) => r.id), [run.id]);
    assert.equal(unreadable, 1);
  });
});

// ---------- الأوامر ----------

describe('الأوامر: pending.js و decide.js', () => {
  // workflows/complaint.json الحقيقي بوكلاء وهميين: الموافقة آخر خطوة، فـ decide.js ما يشغّل أي وكيل حقيقي
  const fakeAgents = (overrides = {}) =>
    makeAgents({
      classifier: () => ({ category: 'مالية', summary: 'x', priority: 'عالية', orderId: null }),
      router: () => ({ agent: 'general_responder', reason: '' }),
      billing_responder: () => ({ reply: 'رد للموافقة من الاختبار' }),
      technical_responder: () => ({ reply: 'رد للموافقة من الاختبار' }),
      general_responder: () => ({ reply: 'رد للموافقة من الاختبار' }),
      reviewer: () => ({ approved: true, notes: '' }),
      ...overrides,
    }).agents;

  async function pausedReal(overrides) {
    const runsDir = tmpDir();
    const run = await runWorkflow(realWorkflow, { complaint: 'شكوى للاختبار' }, { agents: fakeAgents(overrides), runsDir, ...quiet });
    assert.equal(run.status, 'waiting_approval');
    return { runId: run.id, runsDir };
  }
  const cli = (script, args, runsDir) => runNode([path.join(ROOT, script), ...args], { env: { RUNS_DIR: runsDir } });
  const osUser = (() => { try { return os.userInfo().username; } catch { return null; } })();
  const hashIn = (pendingStdout) => pendingStdout.match(/البصمة: ([0-9a-f]{8})/)?.[1];
  const REPLY_HASH = sha8({ reply: 'رد للموافقة من الاختبار' });

  test('pending.js يعرض التنفيذ المتوقف، ورده، وبصمته، وأمر القرار بالبصمة', async () => {
    const { runId, runsDir } = await pausedReal();
    const { code, stdout } = await cli('pending.js', [], runsDir);
    assert.equal(code, 0);
    assert.match(stdout, new RegExp(runId));
    assert.match(stdout, /reply: رد للموافقة من الاختبار/);
    assert.equal(hashIn(stdout), REPLY_HASH);
    assert.match(stdout, new RegExp(`node decide.js ${runId} approve\\|reject --hash ${REPLY_HASH}`));
  });

  test('pending.js يعرض الرد كامل بدون قص، لأن البصمة تغطي النص كله', async () => {
    const longReply = `بداية الرد ${'كلام '.repeat(120)}نهاية الرد`;
    const { runsDir } = await pausedReal({ general_responder: () => ({ reply: longReply }) });
    const { stdout } = await cli('pending.js', [], runsDir);
    assert.ok(stdout.includes(`reply: ${longReply}\n`), 'الرد لازم ينعرض كامل');
    assert.equal(hashIn(stdout), sha8({ reply: longReply }));
  });

  test('pending.js بدون تنفيذات متوقفة', async () => {
    const { stdout } = await cli('pending.js', [], tmpDir());
    assert.match(stdout, /لا توجد تنفيذات بانتظار موافقة/);
  });

  test('decide.js approve بالبصمة من pending.js: يكمّل التنفيذ، ويحفظ البصمة والملاحظة واسم مستخدم النظام', async () => {
    const { runId, runsDir } = await pausedReal();
    const hash = hashIn((await cli('pending.js', [], runsDir)).stdout); // نفس اللي يسويه الموافق
    const { code, stdout, stderr } = await cli('decide.js', [runId, 'approve', '--hash', hash, 'تمام'], runsDir);

    assert.equal(code, 0, stderr);
    assert.match(stdout, /الحالة: completed/);
    const approval = readRun(runsDir, runId).steps.find((s) => s.name === 'approval');
    assert.deepEqual(
      { decision: approval.output.decision, comment: approval.output.comment, decidedBy: approval.output.decidedBy, replyHash: approval.output.replyHash },
      { decision: 'approved', comment: 'تمام', decidedBy: osUser, replyHash: REPLY_HASH }
    );
    assert.doesNotMatch((await cli('pending.js', [], runsDir)).stdout, new RegExp(runId));
  });

  test('decide.js مرة ثانية على نفس التنفيذ: خطأ ورمز خروج 1', async () => {
    const { runId, runsDir } = await pausedReal();
    await cli('decide.js', [runId, 'reject', '--hash', REPLY_HASH, 'لا'], runsDir);
    const { code, stderr } = await cli('decide.js', [runId, 'approve', '--hash', REPLY_HASH], runsDir);
    assert.equal(code, 1);
    assert.match(stderr, /مو بانتظار موافقة/);
    assert.equal(readRun(runsDir, runId).status, 'rejected');
  });

  test('decide.js reject: الحالة rejected ورمز خروج 0', async () => {
    const { runId, runsDir } = await pausedReal();
    const { code, stdout } = await cli('decide.js', [runId, 'reject', '--hash', REPLY_HASH, 'الرد عام'], runsDir);
    assert.equal(code, 0);
    assert.match(stdout, /الحالة: rejected/);
  });

  test('decide.js باستخدام غلط أو تنفيذ غير موجود: رمز خروج 1 ورسالة واضحة', async () => {
    const { runId, runsDir } = await pausedReal();
    const badAction = await cli('decide.js', [runId, 'maybe', '--hash', REPLY_HASH], runsDir);
    assert.equal(badAction.code, 1);
    assert.match(badAction.stderr, /الاستخدام/);
    assert.equal(readRun(runsDir, runId).status, 'waiting_approval');

    const missing = await cli('decide.js', [crypto.randomUUID(), 'approve', '--hash', ANY_HASH], runsDir);
    assert.equal(missing.code, 1);
    assert.match(missing.stderr, /التنفيذ غير موجود/);
  });

  for (const [label, args] of [['بدون --hash', []], ['--hash بدون قيمة', ['--hash']]]) {
    test(`decide.js ${label}: خطأ استخدام ورمز خروج 1، والتنفيذ يبقى waiting_approval`, async () => {
      const { runId, runsDir } = await pausedReal();
      const { code, stderr } = await cli('decide.js', [runId, 'approve', ...args], runsDir);
      assert.equal(code, 1);
      assert.match(stderr, /الاستخدام: .*--hash <البصمة>/);
      assert.equal(readRun(runsDir, runId).status, 'waiting_approval');
    });
  }

  test('الرد تعدّل بالسجل بعد pending.js: decide.js بالبصمة القديمة يرفض، وpending يعرض الرد الجديد ببصمة جديدة', async () => {
    const { runId, runsDir } = await pausedReal();
    const oldHash = hashIn((await cli('pending.js', [], runsDir)).stdout);

    const saved = readRun(runsDir, runId);
    saved.state.stepOutputs.responder.reply = 'رد بديل ما شافه الموافق';
    fs.writeFileSync(path.join(runsDir, `${runId}.json`), JSON.stringify(saved, null, 2));

    const stale = await cli('decide.js', [runId, 'approve', '--hash', oldHash], runsDir);
    assert.equal(stale.code, 1);
    assert.match(stale.stderr, /البصمة ما تطابق الرد الحالي/);
    assert.equal(readRun(runsDir, runId).status, 'waiting_approval');

    // العرض الجديد يبيّن الرد اللي راح يُعتمد فعلًا، مو النسخة القديمة
    const shown = (await cli('pending.js', [], runsDir)).stdout;
    assert.match(shown, /reply: رد بديل ما شافه الموافق/);
    const newHash = hashIn(shown);
    assert.notEqual(newHash, oldHash);

    const ok = await cli('decide.js', [runId, 'approve', '--hash', newHash], runsDir);
    assert.equal(ok.code, 0, ok.stderr);
    assert.deepEqual(readRun(runsDir, runId).output, { reply: 'رد بديل ما شافه الموافق' }); // المعتمد = المعروض
  });
});
